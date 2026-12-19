import { useCallback, useEffect, useRef, useState } from 'react';
import { utf8ByteLength } from '../../shared/bytes';
import { LAB_PAYLOAD_BYTES, buildLabPayload } from '../../shared/labPayload';
import { formatNumber, useLang, type Lang } from '@/i18n/lang';
import { Button } from '@/components/Button';

const SHEET = 'rounded-2xl bg-card p-5';

const VERIFY_TIMEOUT_MS = 10_000;

type Phase = 'unsupported' | 'idle' | 'scanning' | 'writing' | 'verifying';

type LogEntry = {
  key: number;
  label: string;
  detail: string;
  ms: number | null;
  status: 'info' | 'pass' | 'fail';
};

const PHASE_TEXT_EN: Record<Phase, string> = {
  unsupported: 'Web NFC is not available in this browser.',
  idle: 'Not scanning.',
  scanning: 'Scanning. Hold a tag against the back of the phone.',
  writing: 'Writing. Keep the tag still.',
  verifying: 'Written. Keep holding the tag, or tap it again, to read it back.',
};

const PHASE_TEXT_NE: Record<Phase, string> = {
  unsupported: 'यो ब्राउजरमा वेब एनएफसी उपलब्ध छैन।',
  idle: 'स्क्यान भइरहेको छैन।',
  scanning: 'स्क्यान भइरहेको छ। कार्ड फोनको पछाडि राख्नुहोस्।',
  writing: 'लेख्दै छ। ट्याग नहल्लाउनुहोस्।',
  verifying: 'लेखियो। फेरि पढ्न ट्याग राखिरहनुहोस् वा पुनः छुवाउनुहोस्।',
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
  pass: 'rounded-md bg-accent px-2 py-0.5 font-medium text-accent-foreground',
  fail: 'rounded-md bg-destructive/10 px-2 py-0.5 font-medium text-destructive',
};

function describeError(error: unknown): string {
  if (error instanceof DOMException) return `${error.name}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

function statusLabel(status: LogEntry['status'], lang: Lang): string {
  if (status === 'info') return '';
  if (lang === 'ne') return status === 'pass' ? 'सफल' : 'असफल';
  return status;
}

export function Lab() {
  const lang = useLang();
  const ne = lang === 'ne';
  const langRef = useRef<Lang>(lang);
  langRef.current = lang;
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
      append(
        langRef.current === 'ne' ? 'लेख्न असफल' : 'Write failed',
        now - startedAt,
        describeError(error),
        'fail',
      );
      setFailed((n) => n + 1);
      markRef.current = now;
      movePhase('scanning');
      return;
    }

    const wroteAt = performance.now();
    const isNe = langRef.current === 'ne';
    append(
      isNe ? 'लेखियो' : 'Write',
      wroteAt - startedAt,
      isNe
        ? `${formatNumber(LAB_PAYLOAD_BYTES, 'ne')}-बाइट JSON टेक्स्ट रेकर्ड लेखियो।`
        : `${LAB_PAYLOAD_BYTES}-byte JSON text record written.`,
      'info',
    );
    markRef.current = wroteAt;
    movePhase('verifying');

    verifyTimerRef.current = setTimeout(() => {
      verifyTimerRef.current = null;
      const timeoutNe = langRef.current === 'ne';
      append(
        timeoutNe ? 'जाँच समय सकियो' : 'Verify timed out',
        VERIFY_TIMEOUT_MS,
        timeoutNe
          ? 'लेखेपछि पढ्ने घटना प्राप्त भएन। ट्याग उठाएर फेरि छुवाउनुहोस्।'
          : 'No read event arrived after the write. Lift the tag and tap it again.',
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
      const isNe = langRef.current === 'ne';

      if (phaseRef.current === 'writing') {
        append(
          isNe ? 'पढ्ने घटना बेवास्ता गरियो' : 'Read event ignored',
          null,
          isNe ? 'लेख्ने काम अझै चलिरहेको छ।' : 'A write is still running.',
          'info',
        );
        return;
      }

      if (phaseRef.current === 'verifying') {
        clearVerifyTimer();
        const readBack = firstTextRecord(event.message);
        const matched = readBack === expectedRef.current;
        const size = messageByteSize(event.message);
        append(
          matched
            ? isNe
              ? 'जाँच पढाइ: मिल्यो'
              : 'Verify read: match'
            : isNe
              ? 'जाँच पढाइ: मिलेन'
              : 'Verify read: mismatch',
          now - markRef.current,
          matched
            ? isNe
              ? `${formatNumber(size, 'ne')} बाइट फेरि पढियो, अक्षरशः समान छ।`
              : `${size} bytes read back, byte-for-byte identical.`
            : readBack === null
              ? isNe
                ? 'ट्यागमा कुनै टेक्स्ट रेकर्ड फेला परेन।'
                : 'No text record found on the tag.'
              : isNe
                ? `लेखिएकोभन्दा फरक ${formatNumber(utf8ByteLength(readBack), 'ne')} बाइट पढियो।`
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
      const serial = event.serialNumber || (isNe ? '(रिपोर्ट नभएको)' : '(none reported)');
      append(
        isNe ? 'ट्याग पढियो' : 'Tag read',
        now - markRef.current,
        isNe
          ? `सिरियल ${serial}, ट्यागमा पहिले नै ${formatNumber(byteSize, 'ne')} बाइट छ।`
          : `Serial ${serial}, ${byteSize} bytes already on the tag.`,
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
      const isNe = langRef.current === 'ne';
      append(
        isNe ? 'पढ्ने त्रुटि' : 'Read error',
        null,
        isNe ? 'ट्याग पढ्न सकिएन। फेरि प्रयास गर्नुहोस्।' : 'The tag could not be read. Try again.',
        'fail',
      );
    });

    movePhase('scanning');
    markRef.current = performance.now();
    const isNe = langRef.current === 'ne';
    append(
      isNe ? 'स्क्यान सुरु भयो' : 'Scan started',
      null,
      isNe ? 'ट्यागको प्रतीक्षा गर्दै।' : 'Waiting for a tag.',
      'info',
    );

    try {
      await reader.scan({ signal: abort.signal });
    } catch (error) {
      readerRef.current = null;
      abortRef.current = null;
      append(
        langRef.current === 'ne' ? 'स्क्यान असफल' : 'Scan failed',
        null,
        describeError(error),
        'fail',
      );
      movePhase('idle');
    }
  }, [append, handleReading, movePhase]);

  const stop = useCallback(() => {
    clearVerifyTimer();
    abortRef.current?.abort();
    abortRef.current = null;
    readerRef.current = null;
    movePhase('idle');
    append(langRef.current === 'ne' ? 'स्क्यान रोकियो' : 'Scan stopped', null, '', 'info');
  }, [append, clearVerifyTimer, movePhase]);

  useEffect(() => {
    return () => {
      if (verifyTimerRef.current !== null) clearTimeout(verifyTimerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const payloadBytesText = formatNumber(LAB_PAYLOAD_BYTES, lang);

  if (!supported) {
    return (
      <article className="space-y-6 py-8">
        <title>{ne ? 'एनएफसी ल्याब · EkTap' : 'NFC lab · EkTap'}</title>
        <h1 className="sign lettering-title w-fit px-6 py-3.5 ne:py-2">{ne ? 'एनएफसी ल्याब' : 'NFC lab'}</h1>
        <div className="space-y-3 rounded-2xl bg-warning p-5 text-warning-foreground">
          <h2 className="text-xl font-medium">
            {ne ? 'वेब एनएफसी उपलब्ध छैन' : 'Web NFC is not available'}
          </h2>
          {ne ? (
            <p className="max-w-3xl">
              यो ब्राउजरले <code className="font-mono">NDEFReader</code> समर्थन गर्दैन, त्यसैले ल्याब
              चल्न सक्दैन। वेब एनएफसीका लागि एनएफसी अन भएको एन्ड्रोइड फोनमा क्रोम ८९ वा नयाँ, अनि
              HTTPS वा localhost आवश्यक पर्छ। यो डेस्कटप क्रोम, फायरफक्स, सफारी वा iOS मा हुँदैन।
            </p>
          ) : (
            <p className="max-w-3xl">
              This browser does not expose <code className="font-mono">NDEFReader</code>, so the lab
              cannot run. Web NFC needs Chrome for Android 89 or later, on a phone with NFC switched
              on, over HTTPS or localhost. It does not exist on desktop Chrome, Firefox, Safari or
              iOS.
            </p>
          )}
        </div>
      </article>
    );
  }

  const active = phase !== 'idle';
  const phaseText = ne ? PHASE_TEXT_NE[phase] : PHASE_TEXT_EN[phase];

  return (
    <article className="space-y-6 py-8">
      <title>{ne ? 'एनएफसी ल्याब · EkTap' : 'NFC lab · EkTap'}</title>
      <div className="space-y-3">
        <h1 className="sign lettering-title w-fit px-6 py-3.5 ne:py-2">{ne ? 'एनएफसी ल्याब' : 'NFC lab'}</h1>
        <p className="max-w-3xl text-muted-foreground">
          {ne
            ? `ट्याग पढ्छ, त्यही ट्यागमा ${payloadBytesText}-बाइटको JSON टेक्स्ट रेकर्ड लेख्छ, अनि फेरि पढेर बाइट-बाइट दाँज्छ।`
            : `Reads a tag, writes a ${payloadBytesText}-byte JSON text record to that same tag, then reads it back and compares it byte for byte.`}
        </p>
        <p className="max-w-3xl text-sm text-muted-foreground">
          {ne
            ? `${payloadBytesText} बाइटका लागि NTAG215 (${formatNumber(504, lang)} B) वा ठूलो ट्याग चाहिन्छ। NTAG213 मा ${formatNumber(144, lang)} B मात्र अटाउँछ र लेख्न असफल हुन्छ।`
            : `${payloadBytesText} bytes needs NTAG215 (504 B) or larger. An NTAG213 holds 144 B and the write will fail on it.`}
        </p>
      </div>

      <div className={`${SHEET} flex flex-wrap items-center justify-between gap-4`}>
        <div className="flex items-center gap-3">
          <span
            className={`size-3 rounded-full ${active ? 'animate-pulse bg-primary' : 'bg-border'}`}
            aria-hidden="true"
          />
          <div>
            <h2 className="text-sm font-medium text-muted-foreground">
              {ne ? 'अवस्था' : 'Status'}
            </h2>
            <p aria-live="polite" className="text-lg">
              {phaseText}
            </p>
          </div>
        </div>
        <p className="flex gap-3">
          <Button
            type="button"
            onClick={() => void start()}
            disabled={phase !== 'idle'}
            size="lg"
          >
            {ne ? 'सुरु' : 'Start'}
          </Button>
          <Button
            type="button"
            onClick={stop}
            disabled={phase === 'idle'}
            size="lg"
            variant="outline"
          >
            {ne ? 'रोक्नुहोस्' : 'Stop'}
          </Button>
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className={SHEET}>
          <h2 className="text-lg font-medium">{ne ? 'राउन्ड ट्रिप' : 'Round trips'}</h2>
          <ul className="mt-4 grid grid-cols-2 gap-3">
            <li className="rounded-2xl bg-accent p-4 text-accent-foreground">
              <span className="block text-sm font-medium">{ne ? 'सफल: ' : 'Passed: '}</span>
              <span className="text-4xl font-medium">{formatNumber(passed, lang)}</span>
            </li>
            <li className="rounded-2xl bg-destructive/10 p-4 text-destructive">
              <span className="block text-sm font-medium">{ne ? 'असफल: ' : 'Failed: '}</span>
              <span className="text-4xl font-medium">{formatNumber(failed, lang)}</span>
            </li>
          </ul>
        </section>

        <section className={SHEET}>
          <h2 className="text-lg font-medium">{ne ? 'पछिल्लो ट्याग' : 'Last tag'}</h2>
          {tag === null ? (
            <p className="mt-4 text-muted-foreground">
              {ne ? 'अहिलेसम्म कुनै ट्याग पढिएको छैन।' : 'No tag read yet.'}
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              <li>
                {ne ? 'सिरियल नम्बर: ' : 'Serial number: '}
                <span className="font-mono font-medium">
                  {tag.serialNumber || (ne ? '(रिपोर्ट नभएको)' : '(none reported)')}
                </span>
              </li>
              <li>
                {ne ? 'पढ्दा ट्यागमा भएका बाइट: ' : 'Bytes on tag when read: '}
                <span className="font-medium">{formatNumber(tag.byteSize, lang)}</span>
              </li>
            </ul>
          )}
        </section>
      </div>

      <section className={SHEET}>
        <h2 className="text-lg font-medium">{ne ? 'चरणहरू' : 'Steps'}</h2>
        {entries.length === 0 ? (
          <p className="mt-4 text-muted-foreground">
            {ne ? 'अहिलेसम्म केही दर्ता भएको छैन।' : 'Nothing logged yet.'}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    {ne ? 'चरण' : 'Step'}
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    {ne ? 'समय' : 'Time'}
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    {ne ? 'नतिजा' : 'Result'}
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    {ne ? 'विवरण' : 'Detail'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr key={entry.key} className="border-b border-border/50 align-top">
                    <td className="py-2.5 pr-4 font-medium whitespace-nowrap">{entry.label}</td>
                    <td className="py-2.5 pr-4 whitespace-nowrap tabular-nums">
                      {entry.ms === null
                        ? ''
                        : ne
                          ? `${formatNumber(Math.round(entry.ms), lang)} मि.से.`
                          : `${Math.round(entry.ms)} ms`}
                    </td>
                    <td className="py-2.5 pr-4">
                      {entry.status === 'info' ? (
                        ''
                      ) : (
                        <span className={RESULT_STYLE[entry.status]}>
                          {statusLabel(entry.status, lang)}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-muted-foreground">{entry.detail}</td>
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
