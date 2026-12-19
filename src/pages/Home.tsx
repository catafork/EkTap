import { Link } from 'react-router';
import {
  ArrowRight,
  BarChart3,
  Bus,
  Check,
  Download,
  Nfc,
  Smartphone,
  Wallet as WalletIcon,
  WifiOff,
} from 'lucide-react';
import type { Role } from '../../shared/roles';
import { KATHMANDU_VALLEY_DIESEL_PETROL, TIER_DISCOUNT_PERCENT } from '../../shared/fares';
import { APP_DOWNLOAD_URL } from '@/appDownload';
import { useRole } from '@/auth/useRole';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { rupees } from '@/format';
import { Logo } from '@/Logo';

const HOME_PAGE: Record<Role, { path: string; label: string }> = {
  PASSENGER: { path: '/wallet', label: 'Open my wallet' },
  OWNER: { path: '/owner', label: 'Open my buses' },
  ADMIN: { path: '/admin', label: 'Open admin' },
};

const STEPS = [
  {
    icon: Nfc,
    title: 'Tap to start',
    text: 'Passengers tap their card on the conductor’s phone when they board. Nothing is charged yet.',
  },
  {
    icon: Bus,
    title: 'Ride',
    text: 'The phone measures the distance, even with no signal on the road.',
  },
  {
    icon: WalletIcon,
    title: 'Tap to stop',
    text: 'The fare for that distance comes off the card, with student and senior discounts, and the owner and driver get their shares.',
  },
];

const TRUST = [
  { icon: WifiOff, label: 'Works with no signal' },
  { icon: Nfc, label: 'Any NFC card' },
  { icon: Check, label: 'Student and senior discounts' },
];

const AUDIENCES = [
  {
    icon: Smartphone,
    title: 'Passengers',
    text: 'Make any new NFC card your bus card, top it up online, and just tap on the bus. Students and seniors apply once and pay less.',
    to: '/login?mode=signup',
    action: 'Create an account',
  },
  {
    icon: Nfc,
    title: 'Conductors and drivers',
    text: 'The EkTap Conductor app turns an Android phone into the fare reader, and shows the day’s fares and your share.',
    to: '/reader',
    action: 'About the conductor app',
  },
  {
    icon: BarChart3,
    title: 'Bus owners',
    text: 'See what every bus and driver earned, set how fares are shared, compare it with a daily lease, and get a statement for every payout.',
    to: '/owner',
    action: 'Open my buses',
  },
];

/** The hero picture: the EkTap app on a phone, built from the page's own parts. */
function PhoneMockup() {
  return (
    <div className="relative mx-auto w-full max-w-sm">
      <div
        aria-hidden="true"
        className="absolute -inset-10 -z-10 rounded-full bg-primary/25 blur-3xl dark:bg-primary/15"
      />
      <div className="mx-auto w-72 rounded-[2.75rem] border-[10px] border-foreground/90 bg-background p-4 shadow-2xl">
        <div className="mx-auto mb-4 h-1.5 w-16 rounded-full bg-foreground/15" />
        <div className="flex items-center gap-2 pb-3">
          <span className="flex size-7 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground">
            S
          </span>
          <span className="text-sm font-semibold">EkTap</span>
        </div>
        <div className="relative overflow-hidden rounded-2xl bg-linear-135 from-[#0b57d0] to-[#4c8df6] p-4 text-white shadow-lg">
          <div className="absolute -top-10 -right-10 size-32 rounded-full bg-white/10" />
          <div className="flex items-center justify-between text-xs font-medium">
            EkTap card <Logo tone="onBrand" className="size-6" />
          </div>
          <p className="mt-6 text-[11px] text-white/80">Balance</p>
          <p className="text-3xl font-semibold tracking-tight">Rs 467</p>
          <p className="mt-3 font-mono text-[11px] tracking-wider text-white/85">A1B2 C3D4</p>
        </div>
        <p className="mt-4 text-xs font-medium">Add money</p>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {['100', '200', '500', '1000'].map((amount) => (
            <span
              key={amount}
              className={
                'rounded-lg py-2 text-center text-[11px] font-medium ' +
                (amount === '200' ? 'bg-accent text-accent-foreground' : 'bg-muted')
              }
            >
              {amount}
            </span>
          ))}
        </div>
        <span className="mt-3 block rounded-lg bg-primary py-2.5 text-center text-xs font-medium text-primary-foreground">
          Add Rs 200
        </span>
        <p className="mt-4 text-xs font-medium">Activity</p>
        {[
          ['Koshi Fleet · 7 km', '−Rs 33'],
          ['Top-up', '+Rs 200'],
        ].map(([title, amount]) => (
          <div key={title} className="flex items-center justify-between py-2 text-[11px]">
            <span className="text-muted-foreground">{title}</span>
            <span className={amount.startsWith('+') ? 'font-medium text-success' : 'font-medium'}>
              {amount}
            </span>
          </div>
        ))}
      </div>
      <div className="absolute top-56 -left-2 flex items-center gap-2 rounded-xl border bg-card px-3 py-2 text-sm shadow-lg sm:-left-10">
        <span className="flex size-7 items-center justify-center rounded-full bg-success/15 text-success">
          <Check className="size-4" />
        </span>
        <span>
          <span className="block text-xs text-muted-foreground">Card tapped</span>
          <span className="font-medium">Added Rs 200</span>
        </span>
      </div>
    </div>
  );
}

export function Home() {
  const role = useRole();
  const fares = KATHMANDU_VALLEY_DIESEL_PETROL;
  const topKm = fares.slabs.at(-1)?.upToKm;
  const primary =
    role === null || role === undefined
      ? { path: '/login?mode=signup', label: 'Get started free' }
      : HOME_PAGE[role];

  return (
    <div className="space-y-24 pb-8 sm:space-y-32">
      <section className="grid items-center gap-14 pt-4 lg:grid-cols-[1.15fr_1fr] lg:pt-10">
        <div className="space-y-7">
          <Badge variant="secondary" className="gap-1.5 rounded-full px-3 py-1 text-xs">
            <span className="size-1.5 rounded-full bg-success" />
            Cashless fares for Nepal’s buses
          </Badge>
          <h1 className="text-5xl font-semibold tracking-tighter text-balance sm:text-6xl lg:text-7xl">
            One tap.{' '}
            <span className="bg-linear-135 from-[#0b57d0] to-[#4c8df6] bg-clip-text text-transparent dark:from-[#7aa7ff] dark:to-[#b6ccff]">
              Fair fare.
            </span>
          </h1>
          <p className="max-w-xl text-lg text-pretty text-muted-foreground">
            Passengers tap to start and tap to stop, and pay only for the distance they rode. Bus
            owners see every rupee their buses earn. No cash, no change, no arguments.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-12 px-6 text-base">
              <Link to={primary.path}>
                {primary.label}
                <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 px-6 text-base">
              <a href={APP_DOWNLOAD_URL}>
                <Download />
                Get the conductor app
              </a>
            </Button>
          </div>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
            {TRUST.map((point) => (
              <li key={point.label} className="flex items-center gap-1.5">
                <point.icon className="size-4 text-primary" />
                {point.label}
              </li>
            ))}
          </ul>
        </div>
        <PhoneMockup />
      </section>

      <section className="space-y-10">
        <div className="mx-auto max-w-2xl space-y-3 text-center">
          <p className="text-sm font-medium text-primary">How a ride works</p>
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Three taps of a card. That’s it.
          </h2>
        </div>
        <ol className="grid gap-4 md:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title}>
              <Card className="h-full">
                <CardContent className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="flex size-11 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                      <step.icon className="size-5" />
                    </span>
                    <span className="text-sm font-medium text-muted-foreground">0{index + 1}</span>
                  </div>
                  <h3 className="text-lg font-semibold">{step.title}</h3>
                  <p className="text-muted-foreground">{step.text}</p>
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-10">
        <div className="mx-auto max-w-2xl space-y-3 text-center">
          <p className="text-sm font-medium text-primary">For everyone on board</p>
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            One system for the whole bus
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {AUDIENCES.map((audience) => (
            <Link key={audience.title} to={audience.to} className="group">
              <Card className="h-full transition group-hover:-translate-y-0.5 group-hover:shadow-md">
                <CardContent className="flex h-full flex-col gap-4">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <audience.icon className="size-5" />
                  </span>
                  <h3 className="text-lg font-semibold">{audience.title}</h3>
                  <p className="flex-1 text-muted-foreground">{audience.text}</p>
                  <span className="flex items-center gap-1 text-sm font-medium text-primary">
                    {audience.action}
                    <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
                  </span>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      <section className="grid items-start gap-10 lg:grid-cols-[1fr_1.1fr]">
        <div className="space-y-4">
          <p className="text-sm font-medium text-primary">Fares</p>
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Pay for the distance, not a guess
          </h2>
          <p className="text-lg text-muted-foreground">
            The government fare table for the Kathmandu Valley, worked out to the kilometre by the
            conductor’s phone. Discounts apply on their own.
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary" className="rounded-full px-3 py-1">
              Students {TIER_DISCOUNT_PERCENT.STUDENT}% off
            </Badge>
            <Badge variant="secondary" className="rounded-full px-3 py-1">
              Seniors {TIER_DISCOUNT_PERCENT.SENIOR}% off
            </Badge>
          </div>
        </div>
        <Card className="py-2">
          <CardContent>
            <table className="w-full text-left">
              <caption className="sr-only">Fare by distance</caption>
              <thead>
                <tr className="border-b text-sm text-muted-foreground">
                  <th scope="col" className="py-3 font-medium">
                    Distance
                  </th>
                  <th scope="col" className="py-3 text-right font-medium">
                    Fare
                  </th>
                </tr>
              </thead>
              <tbody>
                {fares.slabs.map((slab, index) => (
                  <tr key={slab.upToKm} className="border-b last:border-0">
                    <td className="py-3.5">
                      {index === 0 ? 0 : fares.slabs[index - 1].upToKm}–{slab.upToKm} km
                    </td>
                    <td className="py-3.5 text-right font-semibold tabular-nums">
                      {rupees(slab.farePaisa)}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="py-3.5">Over {topKm} km</td>
                  <td className="py-3.5 text-right font-semibold tabular-nums">
                    {rupees(fares.aboveTopSlabPaisa)}
                  </td>
                </tr>
              </tbody>
            </table>
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="relative overflow-hidden rounded-3xl bg-linear-135 from-[#0b57d0] to-[#4c8df6] p-8 text-white">
          <div className="absolute -right-12 -bottom-12 size-48 rounded-full bg-white/10" />
          <Smartphone className="size-8" />
          <h3 className="mt-6 text-2xl font-semibold">Your wallet</h3>
          <p className="mt-2 max-w-sm text-white/85">
            For passengers: top up your card, see every ride, and block it if you lose it. Works in
            the browser of any phone.
          </p>
          <Button
            asChild
            size="lg"
            className="mt-6 h-11 bg-white px-5 text-[#0b57d0] hover:bg-white/90"
          >
            <Link to={primary.path}>
              {primary.label}
              <ArrowRight />
            </Link>
          </Button>
        </div>
        <div className="relative overflow-hidden rounded-3xl border bg-card p-8">
          <div className="absolute -right-12 -bottom-12 size-48 rounded-full bg-accent" />
          <Nfc className="relative size-8 text-primary" />
          <h3 className="relative mt-6 text-2xl font-semibold">EkTap Conductor</h3>
          <p className="relative mt-2 max-w-sm text-muted-foreground">
            For conductors and drivers: the fare reader. Works all day with no signal.
          </p>
          <Button asChild size="lg" className="relative mt-6 h-11 px-5">
            <a href={APP_DOWNLOAD_URL}>
              <Download />
              Download for Android
            </a>
          </Button>
        </div>
      </section>

      <footer className="flex flex-col items-center justify-between gap-4 border-t pt-8 text-sm text-muted-foreground sm:flex-row">
        <span className="flex items-center gap-2 font-medium text-foreground">
          <Logo className="size-6" />
          EkTap
        </span>
        <nav aria-label="Footer" className="flex gap-5">
          <Link to="/reader" className="hover:text-foreground">
            Conductor app
          </Link>
          <Link to="/login" className="hover:text-foreground">
            Log in
          </Link>
          <Link to="/login?mode=signup" className="hover:text-foreground">
            Create account
          </Link>
        </nav>
      </footer>
    </div>
  );
}
