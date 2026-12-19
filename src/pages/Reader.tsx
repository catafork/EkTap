import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { APP_DOWNLOAD_URL, APP_VERSION } from '@/appDownload';
import { Button } from '@/components/Button';

function Address() {
  const address = `${window.location.origin}/api`;
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title="Copy"
      onClick={() => void navigator.clipboard.writeText(address).then(() => setCopied(true))}
      className="mt-3 inline-flex min-h-11 max-w-full items-center gap-3 rounded-xl bg-accent px-4 py-2 text-left font-mono text-sm break-all text-accent-foreground"
    >
      {address}
      {copied ? <Check className="size-4 shrink-0" /> : <Copy className="size-4 shrink-0" />}
    </button>
  );
}

/** In the order a driver does them, so they are numbered. */
const STEPS = [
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

/** The fare reader is the Android app. The browser never reads a card. */
export function Reader() {
  return (
    <div className="grid gap-12 pt-6 lg:grid-cols-[1fr_1.2fr] lg:gap-20 lg:pt-10">
      <title>For drivers · EkTap</title>
      <div className="space-y-6 lg:sticky lg:top-24 lg:self-start">
        <h1 className="text-[clamp(2.5rem,8vw,4rem)] leading-none font-extrabold tracking-tight text-balance">
          Your phone takes the fares
        </h1>
        <p className="max-w-md text-lg text-muted-foreground">
          It measures the road, works out each fare, and keeps going all day without signal. Your share
          shows as you earn it.
        </p>
        <div>
          <Button asChild size="lg" className="h-12 px-7 text-base md:h-12">
            <a href={APP_DOWNLOAD_URL}>
              <Download />
              Download the app
            </a>
          </Button>
          <p className="mt-3 text-sm text-muted-foreground">
            Version {APP_VERSION.slice(1)}. Android 8 or newer, with NFC.
          </p>
        </div>
      </div>

      <ol className="relative">
        {STEPS.map(([title, text], index) => (
          <li key={title} className="relative flex gap-5 pb-10 last:pb-0">
            {index < STEPS.length - 1 && (
              <span aria-hidden="true" className="absolute top-5 bottom-0 left-[1.0625rem] w-1.5 bg-accent" />
            )}
            <span className="z-10 flex size-10 shrink-0 items-center justify-center rounded-full bg-primary font-display text-lg font-bold text-primary-foreground">
              {index + 1}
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
