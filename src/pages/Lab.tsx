import { useCallback, useEffect, useRef, useState } from 'react';
import { utf8ByteLength } from '../../shared/bytes';
import { LAB_PAYLOAD_BYTES, buildLabPayload } from '../../shared/labPayload';
import { card, filledButton, outlinedButton, pageTitle, panel } from '../ui';

/** How long to wait for the read-back event after a write before calling it a failure. */
const VERIFY_TIMEOUT_MS = 10_000;

type Phase = 'unsupported' | 'idle' | 'scanning' | 'writing' | 'verifying';

type LogEntry = {
  key: number;
  label: string;
  detail: string;
  ms: number | null;
  status: 'info' | 'pass' | 'fail';
};

const PHASE_TEXT: Record<Phase, string> = {
  unsupported: 'Web NFC is not available in this browser.',
  idle: 'Not scanning.',
  scanning: 'Scanning. Hold a tag against the back of the phone.',
  writing: 'Writing. Keep the tag still.',
  verifying: 'Written. Keep holding the tag, or tap it again, to read it back.',
};

function messageByteSize(message: NDEFMessage): number {
  let total = 0;
  for (const record of message.records) {
    if (record.data) total += record.data.byteLength;
  }
  return total;
}

function firstTextRecord(message: NDEFMessage): string | null {
  for (const record of message.records) {
    if (record.recordType === 'text' && record.data) {
      return new TextDecoder(record.encoding ?? 'utf-8').decode(record.data);
    }
  }
  return null;
}

const RESULT_STYLE: Record<LogEntry['status'], string> = {
  info: '',
  pass: 'rounded-md bg-success-container px-2 py-0.5 font-medium text-success',
  fail: 'rounded-md bg-error-container px-2 py-0.5 font-medium text-error',
};

function describeError(error: unknown): string {
  if (error instanceof DOMException) return `${error.name}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

export function Lab() {
  const supported = 'NDEFReader' in window;

  const [phase, setPhase] = useState<Phase>(supported ? 'idle' : 'unsupported');
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [passed, setPassed] = useState(0);
  const [failed, setFailed] = useState(0);
  const [tag, setTag] = useState<{
    serialNumber: string;
    byteSize: number;
  } | null>(null);

  const phaseRef = useRef<Phase>(supported ? 'idle' : 'unsupported');
  const readerRef = useRef<NDEFReader | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const verifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const markRef = useRef(0);
  const expectedRef = useRef('');
  const cycleRef = useRef(0);
  const keyRef = useRef(0);

  const movePhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const append = useCallback(
    (label: string, ms: number | null, detail: string, status: LogEntry['status']) => {
      keyRef.current += 1;
      const entry: LogEntry = {
        key: keyRef.current,
        label,
        ms,
        detail,
        status,
      };
      setEntries((previous) => [entry, ...previous]);
    },
    [],
  );

  const clearVerifyTimer = useCallback(() => {
    if (verifyTimerRef.current !== null) {
      clearTimeout(verifyTimerRef.current);
      verifyTimerRef.current = null;
    }
  }, []);

  const writeAndVerify = useCallback(async () => {
    const reader = readerRef.current;
    const abort = abortRef.current;
    if (!reader || !abort) return;

    cycleRef.current += 1;
    const payload = buildLabPayload(`${cycleRef.current}-${Date.now()}`);
    expectedRef.current = payload;
    movePhase('writing');

    const startedAt = performance.now();
    try {
      await reader.write(
        { records: [{ recordType: 'text', lang: 'en', data: payload }] },
        { overwrite: true, signal: abort.signal },
      );
    } catch (error) {
      const now = performance.now();
      append('Write failed', now - startedAt, describeError(error), 'fail');
      setFailed((n) => n + 1);
      markRef.current = now;
      movePhase('scanning');
      return;
    }

    const wroteAt = performance.now();
    append(
      'Write',
      wroteAt - startedAt,
      `${LAB_PAYLOAD_BYTES}-byte JSON text record written.`,
      'info',
    );
    markRef.current = wroteAt;
    movePhase('verifying');

    verifyTimerRef.current = setTimeout(() => {
      verifyTimerRef.current = null;
      append(
        'Verify timed out',
        VERIFY_TIMEOUT_MS,
        'No read event arrived after the write. Lift the tag and tap it again.',
        'fail',
      );
      setFailed((n) => n + 1);
      markRef.current = performance.now();
      movePhase('scanning');
    }, VERIFY_TIMEOUT_MS);
  }, [append, movePhase]);

  const handleReading = useCallback(
    (event: NDEFReadingEvent) => {
      const now = performance.now();

      if (phaseRef.current === 'writing') {
        append('Read event ignored', null, 'A write is still running.', 'info');
        return;
      }

      if (phaseRef.current === 'verifying') {
        clearVerifyTimer();
        const readBack = firstTextRecord(event.message);
        const matched = readBack === expectedRef.current;
        append(
          matched ? 'Verify read: match' : 'Verify read: mismatch',
          now - markRef.current,
          matched
            ? `${messageByteSize(event.message)} bytes read back, byte-for-byte identical.`
            : readBack === null
              ? 'No text record found on the tag.'
              : `Read back ${utf8ByteLength(readBack)} bytes that differ from what was written.`,
          matched ? 'pass' : 'fail',
        );
        if (matched) setPassed((n) => n + 1);
        else setFailed((n) => n + 1);
        markRef.current = now;
        movePhase('scanning');
        return;
      }

      if (phaseRef.current !== 'scanning') return;

      const byteSize = messageByteSize(event.message);
      setTag({ serialNumber: event.serialNumber, byteSize });
      append(
        'Tag read',
        now - markRef.current,
        `Serial ${event.serialNumber || '(none reported)'}, ${byteSize} bytes already on the tag.`,
        'info',
      );
      markRef.current = now;
      void writeAndVerify();
    },
    [append, clearVerifyTimer, movePhase, writeAndVerify],
  );

  const start = useCallback(async () => {
    const ReaderConstructor = window.NDEFReader;
    if (!ReaderConstructor || phaseRef.current !== 'idle') return;

    const reader = new ReaderConstructor();
    const abort = new AbortController();
    readerRef.current = reader;
    abortRef.current = abort;
    reader.addEventListener('reading', handleReading);
    reader.addEventListener('readingerror', () => {
      append('Read error', null, 'The tag could not be read. Try again.', 'fail');
    });

    movePhase('scanning');
    markRef.current = performance.now();
    append('Scan started', null, 'Waiting for a tag.', 'info');

    try {
      await reader.scan({ signal: abort.signal });
    } catch (error) {
      readerRef.current = null;
      abortRef.current = null;
      append('Scan failed', null, describeError(error), 'fail');
      movePhase('idle');
    }
  }, [append, handleReading, movePhase]);

  const stop = useCallback(() => {
    clearVerifyTimer();
    abortRef.current?.abort();
    abortRef.current = null;
    readerRef.current = null;
    movePhase('idle');
    append('Scan stopped', null, '', 'info');
  }, [append, clearVerifyTimer, movePhase]);

  useEffect(() => {
    return () => {
      if (verifyTimerRef.current !== null) clearTimeout(verifyTimerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  if (!supported) {
    return (
      <article className="space-y-6">
        <h1 className={pageTitle}>NFC lab</h1>
        <div className={`${panel} space-y-3 bg-warning-container`}>
          <h2 className="text-xl font-medium">Web NFC is not available</h2>
          <p className="max-w-3xl">
            This browser does not expose <code className="font-mono">NDEFReader</code>, so the lab
            cannot run. Web NFC needs Chrome for Android 89 or later, on a phone with NFC switched
            on, over HTTPS or localhost. It does not exist on desktop Chrome, Firefox, Safari or
            iOS.
          </p>
        </div>
      </article>
    );
  }

  const active = phase !== 'idle';

  return (
    <article className="space-y-6">
      <div className="space-y-3">
        <h1 className={pageTitle}>NFC lab</h1>
        <p className="max-w-3xl text-on-surface-variant">
          Reads a tag, writes a {LAB_PAYLOAD_BYTES}-byte JSON text record to that same tag, then
          reads it back and compares it byte for byte.
        </p>
        <p className="max-w-3xl text-sm text-on-surface-variant">
          {LAB_PAYLOAD_BYTES} bytes needs NTAG215 (504 B) or larger. An NTAG213 holds 144 B and the
          write will fail on it.
        </p>
      </div>

      <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-3">
          <span
            className={`size-3 rounded-full ${active ? 'animate-pulse bg-primary' : 'bg-outline'}`}
            aria-hidden="true"
          />
          <div>
            <h2 className="text-sm font-medium text-on-surface-variant">Status</h2>
            <p aria-live="polite" className="text-lg">
              {PHASE_TEXT[phase]}
            </p>
          </div>
        </div>
        <p className="flex gap-3">
          <button
            type="button"
            onClick={() => void start()}
            disabled={phase !== 'idle'}
            className={filledButton}
          >
            Start
          </button>
          <button
            type="button"
            onClick={stop}
            disabled={phase === 'idle'}
            className={outlinedButton}
          >
            Stop
          </button>
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className={card}>
          <h2 className="text-lg font-medium">Round trips</h2>
          <ul className="mt-4 grid grid-cols-2 gap-3">
            <li className="rounded-2xl bg-success-container p-4 text-success">
              <span className="block text-sm font-medium">Passed: </span>
              <span className="text-4xl font-medium">{passed}</span>
            </li>
            <li className="rounded-2xl bg-error-container p-4 text-error">
              <span className="block text-sm font-medium">Failed: </span>
              <span className="text-4xl font-medium">{failed}</span>
            </li>
          </ul>
        </section>

        <section className={card}>
          <h2 className="text-lg font-medium">Last tag</h2>
          {tag === null ? (
            <p className="mt-4 text-on-surface-variant">No tag read yet.</p>
          ) : (
            <ul className="mt-4 space-y-2">
              <li>
                Serial number:{' '}
                <span className="font-mono font-medium">
                  {tag.serialNumber || '(none reported)'}
                </span>
              </li>
              <li>
                Bytes on tag when read: <span className="font-medium">{tag.byteSize}</span>
              </li>
            </ul>
          )}
        </section>
      </div>

      <section className={card}>
        <h2 className="text-lg font-medium">Steps</h2>
        {entries.length === 0 ? (
          <p className="mt-4 text-on-surface-variant">Nothing logged yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-outline-variant text-on-surface-variant">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Step
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Time
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Result
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Detail
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.key} className="border-b border-outline-variant/50 align-top">
                    <td className="py-2.5 pr-4 font-medium whitespace-nowrap">{entry.label}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap tabular-nums">
                      {entry.ms === null ? '' : `${Math.round(entry.ms)} ms`}
                    </td>
                    <td className="py-2.5 pr-4">
                      {entry.status === 'info' ? (
                        ''
                      ) : (
                        <span className={RESULT_STYLE[entry.status]}>{entry.status}</span>
                      )}
                    </td>
                    <td className="py-2.5 text-on-surface-variant">{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </article>
  );
}
