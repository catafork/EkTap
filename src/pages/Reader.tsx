import { Link } from 'react-router';
import { APP_DOWNLOAD_URL, APP_VERSION } from '../appDownload';
import { card, filledButton, pageTitle } from '../ui';

const SETUP = [
  [
    'Install the EkTap Conductor app',
    'Download it above on an Android phone with NFC, then open the file to install it.',
  ],
  [
    'Enter this server and your code',
    `Under Server address type ${window.location.origin}/api. Then type the code your owner gave you and pick your bus.`,
  ],
  [
    'Start the trip',
    'Keep the phone on the bus. Passengers tap to start and tap to stop; the fare is taken on tap-off.',
  ],
] as const;

const FEATURES = [
  ['Works with no signal', 'Taps are kept on the phone and sent when it is back online.'],
  [
    'Check balance',
    'Tap a card in Check balance mode to see its balance and number without charging it.',
  ],
  ['Today’s earnings', 'The conductor sees the fares taken and their share for the day.'],
] as const;

/** The fare reader is the Android app. The browser never reads a card. */
export function Reader() {
  return (
    <div className="space-y-10">
      <div className="max-w-3xl space-y-3">
        <h1 className={pageTitle}>Conductor app</h1>
        <p className="text-lg text-muted-foreground">
          Fares are taken on the conductor’s or driver’s Android phone with the EkTap Conductor app.
          Passengers tap their EkTap card on it to start and stop a ride.
        </p>
      </div>

      <section className="flex flex-col gap-6 rounded-3xl bg-linear-135 from-[#0b57d0] to-[#1a73e8] p-6 text-white sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="space-y-1">
          <h2 className="text-2xl font-medium">Download EkTap Conductor</h2>
          <p className="text-white/85">
            Android 8 or newer, with NFC · version {APP_VERSION.slice(1)} · about 20 MB
          </p>
          <p className="text-sm text-white/85">
            Android may ask you to allow installs from your browser the first time.
          </p>
        </div>
        <a
          href={APP_DOWNLOAD_URL}
          className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-white px-6 font-medium whitespace-nowrap text-[#0b57d0] transition hover:bg-white/90"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 fill-current">
            <path d="M5 20h14v-2H5v2Zm7-3 6-6-1.41-1.41L13 13.17V4h-2v9.17L7.41 9.59 6 11l6 6Z" />
          </svg>
          Download the app
        </a>
      </section>

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Set up a phone</h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {SETUP.map(([title, text], index) => (
            <li key={title} className={card}>
              <span className="flex size-10 items-center justify-center rounded-full bg-accent font-medium text-accent-foreground">
                {index + 1}
              </span>
              <h3 className="mt-4 text-lg font-medium">{title}</h3>
              <p className="mt-1 text-muted-foreground">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className={`${card} grid gap-6 md:grid-cols-3`}>
        {FEATURES.map(([title, text]) => (
          <div key={title}>
            <h3 className="font-medium">{title}</h3>
            <p className="mt-1 text-muted-foreground">{text}</p>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <Link to="/owner" className={filledButton}>
          Find your conductor code
        </Link>
        <span className="text-muted-foreground">Bus owners: sign in to see it.</span>
      </div>
    </div>
  );
}
