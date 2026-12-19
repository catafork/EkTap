import { useCallback, useEffect, useRef, useState } from 'react';
import { utf8ByteLength } from '../../shared/bytes';
import { LAB_PAYLOAD_BYTES, buildLabPayload } from '../../shared/labPayload';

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
  const [tag, setTag] = useState<{ serialNumber: string; byteSize: number } | null>(null);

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
      const entry: LogEntry = { key: keyRef.current, label, ms, detail, status };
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
    append('Write', wroteAt - startedAt, `${LAB_PAYLOAD_BYTES}-byte JSON text record written.`, 'info');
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
      <article>
        <h1>NFC lab</h1>
        <h2>Web NFC is not available</h2>
        <p>
          This browser does not expose <code>NDEFReader</code>, so the lab cannot run. Web NFC
          needs Chrome for Android 89 or later, on a phone with NFC switched on, over HTTPS or
          localhost. It does not exist on desktop Chrome, Firefox, Safari or iOS.
        </p>
      </article>
    );
  }

  return (
    <article>
      <h1>NFC lab</h1>
      <p>
        Reads a tag, writes a {LAB_PAYLOAD_BYTES}-byte JSON text record to that same tag, then
        reads it back and compares it byte for byte.
      </p>
      <p>
        {LAB_PAYLOAD_BYTES} bytes needs NTAG215 (504 B) or larger. An NTAG213 holds 144 B and the
        write will fail on it.
      </p>

      <p>
        <button type="button" onClick={() => void start()} disabled={phase !== 'idle'}>
          Start
        </button>
        <button type="button" onClick={stop} disabled={phase === 'idle'}>
          Stop
        </button>
      </p>

      <h2>Status</h2>
      <p aria-live="polite">{PHASE_TEXT[phase]}</p>

      <h2>Round trips</h2>
      <ul>
        <li>Passed: {passed}</li>
        <li>Failed: {failed}</li>
      </ul>

      <h2>Last tag</h2>
      {tag === null ? (
        <p>No tag read yet.</p>
      ) : (
        <ul>
          <li>Serial number: {tag.serialNumber || '(none reported)'}</li>
          <li>Bytes on tag when read: {tag.byteSize}</li>
        </ul>
      )}

      <h2>Steps</h2>
      {entries.length === 0 ? (
        <p>Nothing logged yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col">Time</th>
              <th scope="col">Result</th>
              <th scope="col">Detail</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.key}>
                <td>{entry.label}</td>
                <td>{entry.ms === null ? '' : `${Math.round(entry.ms)} ms`}</td>
                <td>{entry.status === 'info' ? '' : entry.status}</td>
                <td>{entry.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </article>
  );
}
