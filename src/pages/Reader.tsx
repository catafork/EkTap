import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { APP_DOWNLOAD_URL, APP_VERSION } from '@/appDownload';
import { Button } from '@/components/Button';
import { formatNumber, useLang } from '@/i18n/lang';

function Address() {
  const lang = useLang();
  const ne = lang === 'ne';
  const address = `${window.location.origin}/api`;
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title={copied ? (ne ? 'कपी भयो' : 'Copied') : ne ? 'कपी गर्नुहोस्' : 'Copy'}
      onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true))}
      className="mt-3 inline-flex min-h-11 max-w-full items-center gap-3 rounded-xl bg-accent px-4 py-2 text-left font-mono text-sm break-all text-accent-foreground"
    >
      {address}
      {copied ? <Check className="size-4 shrink-0" /> : <Copy className="size-4 shrink-0" />}
    </button>
  );
}

const STEPS_EN = [
  [
    'Put the app on your phone',
    'Download it on an Android phone with NFC and open the file. Android may ask you to allow installs from your browser.',
  ],
  ['Type this server address', 'In the app, under Server address. Only the first time.'],
  ['Type your code', 'The bus owner finds it on their page, next to your name. Then choose your bus.'],
  [
    'Start the trip',
    'Passengers hold their card to the back of the phone when they get on, and again when they get off. The fare shows on your screen.',
  ],
] as const;

const STEPS_NE = [
  [
    'फोनमा एप राख्नुहोस्',
    'एनएफसी भएको एन्ड्रोइड फोनमा डाउनलोड गरी फाइल खोल्नुहोस्। एन्ड्रोइडले ब्राउजरबाट इन्स्टल गर्न अनुमति माग्न सक्छ।',
  ],
  ['यो सर्भर ठेगाना लेख्नुहोस्', 'एपभित्र ‘सर्भर ठेगाना’ (Server address) मा। पहिलो पटक मात्र।'],
  [
    'आफ्नो कोड लेख्नुहोस्',
    'बस मालिकले आफ्नो पेजमा तपाईंको नामसँगै कोड भेट्नुहुन्छ। त्यसपछि आफ्नो बस छान्नुहोस्।',
  ],
  [
    'यात्रा सुरु गर्नुहोस्',
    'यात्रुहरूले चढ्दा र ओर्लिंदा कार्ड फोनको पछाडि छुवाउँछन्। भाडा तपाईंको स्क्रिनमा देखिन्छ।',
  ],
] as const;

export function Reader() {
  const lang = useLang();
  const ne = lang === 'ne';
  const steps = ne ? STEPS_NE : STEPS_EN;
  const version = formatNumber(APP_VERSION.slice(1), lang);

  return (
    <div className="grid gap-10 pt-3 lg:grid-cols-[1fr_1.1fr] lg:gap-16 lg:pt-6">
      <title>{ne ? 'चालकका लागि · EkTap' : 'For drivers · EkTap'}</title>
      <div className="sign space-y-6 px-6 py-8 sm:p-10 lg:sticky lg:top-22 lg:self-start">
        <h1 className="lettering-hero text-balance">
          {ne ? 'तपाईंको फोनले भाडा लिन्छ' : 'Your phone takes the fares'}
        </h1>
        <p className="max-w-md text-lg text-muted-foreground">
          {ne
            ? 'यसले बाटोको दूरी नाप्छ, प्रत्येक भाडा हिसाब गर्छ, र नेटवर्कबिना पनि दिनभर चल्छ। कमाउँदै जाँदा तपाईंको हिस्सा देखिन्छ।'
            : 'It measures the road, works out each fare, and keeps going all day without signal. Your share shows as you earn it.'}
        </p>
        <div>
          <Button asChild size="xl">
            <a href={APP_DOWNLOAD_URL}>
              <Download />
              {ne ? 'एप डाउनलोड गर्नुहोस्' : 'Download the app'}
            </a>
          </Button>
          <p className="mt-3 text-sm text-muted-foreground">
            {ne
              ? `संस्करण ${version}। एनएफसी भएको एन्ड्रोइड ८ वा नयाँ।`
              : `Version ${version}. Android 8 or newer, with NFC.`}
          </p>
        </div>
      </div>

      <ol className="relative">
        {steps.map(([title, text], index) => (
          <li key={title} className="relative flex gap-5 pb-10 last:pb-0">
            {index < steps.length - 1 && (
              <span aria-hidden="true" className="absolute top-5 bottom-0 left-[1.1875rem] w-0.5 bg-foreground" />
            )}
            <span className="z-10 flex size-10 shrink-0 items-center justify-center rounded-xl bg-foreground font-display text-xl font-extrabold text-background">
              {formatNumber(index + 1, lang)}
            </span>
            <div className="min-w-0 pt-1.5">
              <h2 className="text-xl font-bold">{title}</h2>
              <p className="mt-1 max-w-md text-muted-foreground">{text}</p>
              {index === 1 && <Address />}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
