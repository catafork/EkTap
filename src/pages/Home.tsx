import { useState } from 'react';
import { Link } from 'react-router';
import {
  discountedFarePaisa,
  KATHMANDU_VALLEY_DIESEL_PETROL,
  TIER_DISCOUNT_PERCENT,
} from '../../shared/fares';
import { splitFare } from '../../shared/split';
import { useAccount } from '@/auth/useRole';
import { Button } from '@/components/Button';
import { HOME } from '@/components/PublicLayout';
import { fareOf, FIRST_RIDE, RouteFare } from '@/components/RouteFare';
import type { Ride } from '@/components/RouteFare';
import { rupees } from '@/format';

/** For the example only. A new company starts with the same. */
const OWNER_PERCENT = 70;

/** Where the fare of the ride above goes. */
function WhereItGoes({ ride }: { ride: Ride }) {
  const fare = fareOf(ride) ?? (fareOf(FIRST_RIDE) as number);
  const rule = { ownerPercent: OWNER_PERCENT, dailyFuelPaisa: 0 };
  const { ownerPaisa, driverPaisa } = splitFare(fare, rule, 0);
  return (
    <section className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <div className="space-y-4">
        <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
          Everyone sees the same {rupees(fare)}
        </h2>
        <p className="max-w-lg text-muted-foreground">
          The moment you tap off, the fare leaves your card and is shared between the bus owner and the
          driver. Nobody has to count notes at the end of the day, and nobody has to take anyone’s word
          for it.
        </p>
      </div>
      <div>
        <div className="flex h-24 gap-1 text-sm font-medium" aria-hidden="true">
          <div
            className="flex items-end rounded-l-2xl bg-primary p-4 text-primary-foreground transition-[flex-grow]"
            style={{ flexGrow: ownerPaisa }}
          >
            Owner
          </div>
          <div
            className="flex items-end rounded-r-2xl bg-accent p-4 text-accent-foreground transition-[flex-grow]"
            style={{ flexGrow: driverPaisa }}
          >
            Driver
          </div>
        </div>
        <dl className="mt-4 divide-y">
          {(
            [
              ['Off your card', -fare],
              [`To the owner, ${OWNER_PERCENT}%`, ownerPaisa],
              [`To the driver, ${100 - OWNER_PERCENT}%`, driverPaisa],
            ] as const
          ).map(([label, paisa]) => (
            <div key={label} className="flex justify-between py-3">
              <dt>{label}</dt>
              <dd className="font-semibold tabular-nums">
                {paisa > 0 && '+'}
                {rupees(paisa)}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-sm text-muted-foreground">
          An example. Each owner sets the split, and can take the day’s fuel out first.
        </p>
      </div>
    </section>
  );
}

const PROMISES = [
  [
    'No signal on the road?',
    'The bus keeps taking fares all day without internet, and sends them when it is back in range.',
  ],
  [
    'Forgot to tap off?',
    'You are charged the longest fare, and it is put right when the real tap arrives.',
  ],
  [
    'Lost your card?',
    'Block it from your phone. Your balance is kept, and moves to a new card two days later.',
  ],
  [
    'Student or senior?',
    `Show your ID once and ride for ${100 - TIER_DISCOUNT_PERCENT.STUDENT}% or ${100 - TIER_DISCOUNT_PERCENT.SENIOR}% of the fare. The photo is deleted as soon as it is checked.`,
  ],
] as const;

const fares = KATHMANDU_VALLEY_DIESEL_PETROL;

export function Home() {
  const account = useAccount();
  const [ride, setRide] = useState(FIRST_RIDE);

  return (
    <div className="space-y-24 sm:space-y-32">
      <title>EkTap · Pay for the distance you ride</title>
      <section className="grid items-center gap-10 pt-6 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pt-10">
        <div className="space-y-6">
          <h1 className="text-[clamp(3rem,11vw,5.25rem)] leading-[0.95] font-extrabold tracking-tight text-balance">
            <span className="block">Tap on.</span>
            <span className="block">Tap off.</span> Pay for the road between.
          </h1>
          <p className="max-w-md text-lg text-muted-foreground">
            One card for buses and tempos. No change to find, and no arguing over the fare.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-12 px-7 text-base md:h-12">
              <Link to={account ? HOME[account.role].path : '/login?mode=signup'}>
                {account ? `Open ${HOME[account.role].label.toLowerCase()}` : 'Get your card'}
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 px-7 text-base md:h-12">
              <Link to="/reader">I drive a bus</Link>
            </Button>
          </div>
        </div>
        <RouteFare ride={ride} onChange={setRide} />
      </section>

      <WhereItGoes ride={ride} />

      <section className="grid gap-x-16 gap-y-10 sm:grid-cols-2">
        {PROMISES.map(([question, answer]) => (
          <div key={question} className="max-w-md">
            <h2 className="text-xl font-bold">{question}</h2>
            <p className="mt-2 text-muted-foreground">{answer}</p>
          </div>
        ))}
      </section>

      <section className="space-y-6">
        <div className="max-w-xl space-y-2">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">What a ride costs</h2>
          <p className="text-muted-foreground">
            The Kathmandu Valley fares the system starts with. The full fare depends only on the distance.
          </p>
        </div>
        <div className="rounded-2xl bg-card p-5">
          <table className="w-full text-left max-sm:text-sm">
            <thead>
              <tr className="border-b text-sm text-muted-foreground">
                <th scope="col" className="pb-2 font-medium">
                  Distance
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  Full
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  Student
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  Senior
                </th>
              </tr>
            </thead>
            <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0">
              {[
                ...fares.slabs.map((slab) => [`Up to ${slab.upToKm} km`, slab.farePaisa] as const),
                ['Any further', fares.aboveTopSlabPaisa] as const,
              ].map(([label, farePaisa]) => (
                <tr key={label}>
                  <th scope="row" className="py-3 font-medium">
                    {label}
                  </th>
                  {(['REGULAR', 'STUDENT', 'SENIOR'] as const).map((tier) => (
                    <td key={tier} className="py-3 text-right tabular-nums">
                      {rupees(discountedFarePaisa(farePaisa, tier))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-[2rem] bg-[#0a5c42] p-8 text-white ring-1 ring-transparent sm:p-12 dark:ring-white/10">
        <h2 className="max-w-xl text-3xl font-bold tracking-tight text-balance sm:text-4xl">
          Own a bus? Know what it earned before it is back.
        </h2>
        <p className="mt-3 max-w-xl text-white/90">
          See each trip as it is charged, pay drivers their share every night, and compare it with the
          daily lease you charge now.
        </p>
        <Button asChild size="lg" className="mt-6 h-12 bg-white px-7 text-base text-[#07513a] hover:bg-white/90 md:h-12">
          <Link to={account ? HOME[account.role].path : '/login?mode=signup'}>Start with one bus</Link>
        </Button>
      </section>
    </div>
  );
}
