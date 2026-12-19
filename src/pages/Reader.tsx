import { Link } from 'react-router';
import { card, filledButton, pageTitle } from '../ui';

const SETUP = [
  [
    'Install the EkTap Conductor app',
    'On an Android phone with NFC. Your bus company gives you the app.',
  ],
  [
    'Enter the conductor code',
    'Your owner sees it on their EkTap page. Then pick your bus and type your name.',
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
        <p className="text-lg text-on-surface-variant">
          Fares are taken on the conductor’s or driver’s Android phone with the EkTap Conductor app.
          Passengers tap their EkTap card on it to start and stop a ride.
        </p>
      </div>

      <section className="space-y-4">
        <h2 className="text-2xl font-normal">Set up a phone</h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {SETUP.map(([title, text], index) => (
            <li key={title} className={card}>
              <span className="flex size-10 items-center justify-center rounded-full bg-primary-container font-medium text-on-primary-container">
                {index + 1}
              </span>
              <h3 className="mt-4 text-lg font-medium">{title}</h3>
              <p className="mt-1 text-on-surface-variant">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className={`${card} grid gap-6 md:grid-cols-3`}>
        {FEATURES.map(([title, text]) => (
          <div key={title}>
            <h3 className="font-medium">{title}</h3>
            <p className="mt-1 text-on-surface-variant">{text}</p>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap items-center gap-4">
        <Link to="/owner" className={filledButton}>
          Find your conductor code
        </Link>
        <span className="text-on-surface-variant">Bus owners: sign in to see it.</span>
      </div>
    </div>
  );
}
