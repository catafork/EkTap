import { Link } from 'react-router';
import type { Role } from '../../shared/roles';
import { APP_DOWNLOAD_URL, PASSENGER_APP_DOWNLOAD_URL } from '../appDownload';
import { useRole } from '../auth/useRole';
import { KATHMANDU_VALLEY_DIESEL_PETROL, TIER_DISCOUNT_PERCENT } from '../../shared/fares';
import { PAISA_PER_RUPEE } from '../../shared/money';
import { Logo } from '../Logo';
import { card, filledButton, outlinedButton, panel } from '../ui';

const HOME_PAGE: Record<Role, { path: string; label: string }> = {
  PASSENGER: { path: '/wallet', label: 'Open my wallet' },
  OWNER: { path: '/owner', label: 'Open my buses' },
  ADMIN: { path: '/admin', label: 'Open admin' },
};

const AUDIENCES = [
  {
    title: 'Bus owners',
    text: 'See what every bus earned today, this week and in total, and which conductor took each fare.',
    to: '/owner',
    action: 'Open my buses',
  },
  {
    title: 'Conductors and drivers',
    text: 'The EkTap phone app is the fare reader. Passengers tap on when they board and tap off when they get down.',
    to: '/reader',
    action: 'About the app',
  },
  {
    title: 'Passengers',
    text: 'Top up your card on the website or the EkTap app, then just tap it on the conductor’s phone. No change needed.',
    to: '/wallet',
    action: 'Open my wallet',
  },
];

const STEPS = [
  [
    'Tap to start',
    'The passenger taps their card on the conductor’s phone when they board. Nothing is charged yet.',
  ],
  ['Ride', 'The phone keeps the distance travelled, even with no signal.'],
  [
    'Tap to stop',
    'The fare for that distance comes off the card, with any student or senior discount, and the owner and driver get their shares.',
  ],
] as const;

function rupees(paisa: number): string {
  return `Rs ${paisa / PAISA_PER_RUPEE}`;
}

export function Home() {
  const role = useRole();
  const fares = KATHMANDU_VALLEY_DIESEL_PETROL;
  const topKm = fares.slabs.at(-1)?.upToKm;

  return (
    <div className="space-y-16">
      <section className="grid items-center gap-10 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          <p className="inline-flex items-center gap-2 rounded-full bg-primary-container px-4 py-1.5 text-sm font-medium text-on-primary-container">
            Cashless fares for Nepal’s buses
          </p>
          <h1 className="text-4xl font-normal leading-tight tracking-tight sm:text-6xl">
            One tap. <span className="text-primary">Fair fare.</span>
          </h1>
          <p className="max-w-xl text-lg text-on-surface-variant">
            EkTap gives your conductor a phone that takes card fares. Passengers tap to start and
            tap to stop, pay for the distance they rode, and you see every rupee your buses earn.
          </p>
          <div className="flex flex-wrap gap-3">
            {role === null || role === undefined ? (
              <Link to="/login" className={filledButton}>
                Log in
              </Link>
            ) : (
              <Link to={HOME_PAGE[role].path} className={filledButton}>
                {HOME_PAGE[role].label}
              </Link>
            )}
            <a href={PASSENGER_APP_DOWNLOAD_URL} className={outlinedButton}>
              Get the EkTap app
            </a>
            <a href={APP_DOWNLOAD_URL} className={outlinedButton}>
              Download conductor app
            </a>
            <Link to="/reader" className={outlinedButton}>
              How it works on the bus
            </Link>
          </div>
        </div>

        <div
          className={`${panel} relative overflow-hidden bg-linear-135 from-[#0b57d0] to-[#1a73e8] text-white shadow-xl shadow-[#0b57d0]/30 ring-1 ring-white/10`}
        >
          <div className="absolute -right-16 -top-16 size-56 rounded-full bg-white/10" />
          <div className="absolute -bottom-20 -left-10 size-48 rounded-full bg-white/5" />
          <div className="relative space-y-10">
            <div className="flex items-center justify-between">
              <span className="text-lg font-medium">EkTap card</span>
              <span className="flex size-10 items-center justify-center rounded-full bg-white/15 ring-1 ring-white/25">
                <Logo className="size-10" tone="onBrand" />
              </span>
            </div>
            <div>
              <p className="text-sm text-white/85">Fares from</p>
              <p className="text-5xl font-medium">{rupees(fares.slabs[0].farePaisa)}</p>
            </div>
            <p className="text-sm text-white/85">No name, no number. Just tap.</p>
          </div>
        </div>
      </section>

      <section className="space-y-6">
        <h2 className="text-2xl font-normal">How a ride works</h2>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map(([title, text], index) => (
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

      <section className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <div className={card}>
          <h2 className="text-2xl font-normal">Fares</h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Kathmandu Valley, diesel and petrol buses
          </p>
          <table className="mt-6 w-full text-left">
            <thead>
              <tr className="border-b border-outline-variant text-sm text-on-surface-variant">
                <th scope="col" className="py-2 font-medium">
                  Distance
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Fare
                </th>
              </tr>
            </thead>
            <tbody>
              {fares.slabs.map((slab, index) => (
                <tr key={slab.upToKm} className="border-b border-outline-variant/50">
                  <td className="py-3">
                    {index === 0 ? 0 : fares.slabs[index - 1].upToKm}–{slab.upToKm} km
                  </td>
                  <td className="py-3 text-right font-medium">{rupees(slab.farePaisa)}</td>
                </tr>
              ))}
              <tr>
                <td className="py-3">Over {topKm} km</td>
                <td className="py-3 text-right font-medium">{rupees(fares.aboveTopSlabPaisa)}</td>
              </tr>
            </tbody>
          </table>
          <div className="mt-6 flex flex-wrap gap-2 text-sm">
            <span className="rounded-lg bg-success-container px-3 py-1.5 font-medium text-success">
              Students {TIER_DISCOUNT_PERCENT.STUDENT}% off
            </span>
            <span className="rounded-lg bg-success-container px-3 py-1.5 font-medium text-success">
              Seniors {TIER_DISCOUNT_PERCENT.SENIOR}% off
            </span>
          </div>
        </div>

        <div className="space-y-4">
          <h2 className="text-2xl font-normal">For everyone on board</h2>
          {AUDIENCES.map((audience) => (
            <Link
              key={audience.to}
              to={audience.to}
              className={`${card} block transition hover:bg-surface-container`}
            >
              <span className="block text-lg font-medium">{audience.title}</span>
              <span className="mt-1 block text-on-surface-variant">{audience.text}</span>
              <span className="mt-3 block text-sm font-medium text-primary">
                {audience.action} →
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
