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
import { HOME, roleHomeLabel } from '@/components/PublicLayout';
import { fareOf, FIRST_RIDE, RouteFare } from '@/components/RouteFare';
import type { Ride } from '@/components/RouteFare';
import { formatMoney, formatNumber, useLang, type Lang } from '@/i18n/lang';

const OWNER_PERCENT = 70;

function WhereItGoes({ ride, lang }: { ride: Ride; lang: Lang }) {
  const ne = lang === 'ne';
  const fare = fareOf(ride) ?? (fareOf(FIRST_RIDE) as number);
  const rule = { ownerPercent: OWNER_PERCENT, dailyFuelPaisa: 0 };
  const { ownerPaisa, driverPaisa } = splitFare(fare, rule, 0);
  const ownerPct = formatNumber(OWNER_PERCENT, lang);
  const driverPct = formatNumber(100 - OWNER_PERCENT, lang);
  const rows = ne
    ? ([
        ['तपाईंको कार्डबाट', -fare],
        [`मालिकको हिस्सा, ${ownerPct}%`, ownerPaisa],
        [`चालकको हिस्सा, ${driverPct}%`, driverPaisa],
      ] as const)
    : ([
        ['Off your card', -fare],
        [`To the owner, ${ownerPct}%`, ownerPaisa],
        [`To the driver, ${driverPct}%`, driverPaisa],
      ] as const);

  return (
    <section className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
      <div className="space-y-4">
        <h2 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">
          {ne
            ? `सबैले एउटै ${formatMoney(fare, lang)} देख्छन्`
            : `Everyone sees the same ${formatMoney(fare, lang)}`}
        </h2>
        <p className="max-w-lg text-muted-foreground">
          {ne
            ? 'ट्याप अफ गर्नेबित्तिकै भाडा तपाईंको कार्डबाट काटिन्छ र बस मालिक र चालकबीच बाँडिन्छ। दिनको अन्त्यमा नोट गन्नु पर्दैन, कसैको कुराको भर पर्न पनि पर्दैन।'
            : 'The moment you tap off, the fare leaves your card and is shared between the bus owner and the driver. Nobody has to count notes at the end of the day, and nobody has to take anyone’s word for it.'}
        </p>
      </div>
      <div>
        <div className="flex h-24 gap-1 text-sm font-medium" aria-hidden="true">
          <div
            className="flex items-end rounded-l-2xl bg-primary p-4 text-primary-foreground transition-[flex-grow]"
            style={{ flexGrow: ownerPaisa }}
          >
            {ne ? 'मालिक' : 'Owner'}
          </div>
          <div
            className="flex items-end rounded-r-2xl bg-accent p-4 text-accent-foreground transition-[flex-grow]"
            style={{ flexGrow: driverPaisa }}
          >
            {ne ? 'चालक' : 'Driver'}
          </div>
        </div>
        <dl className="mt-4 divide-y">
          {rows.map(([label, paisa]) => (
            <div key={label} className="flex justify-between py-3">
              <dt>{label}</dt>
              <dd className="font-semibold tabular-nums">
                {paisa > 0 && '+'}
                {formatMoney(paisa, lang)}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-sm text-muted-foreground">
          {ne
            ? 'यो एउटा उदाहरण हो। प्रत्येक मालिकले हिस्सा आफैं तोक्न सक्छन् र पहिले दिनको इन्धन खर्च कटाउन सक्छन्।'
            : 'An example. Each owner sets the split, and can take the day’s fuel out first.'}
        </p>
      </div>
    </section>
  );
}

const fares = KATHMANDU_VALLEY_DIESEL_PETROL;

export function Home() {
  const account = useAccount();
  const lang = useLang();
  const ne = lang === 'ne';
  const [ride, setRide] = useState(FIRST_RIDE);

  const studentPayPct = formatNumber(100 - TIER_DISCOUNT_PERCENT.STUDENT, lang);
  const seniorPayPct = formatNumber(100 - TIER_DISCOUNT_PERCENT.SENIOR, lang);

  const promises = ne
    ? ([
        [
          'बाटोमा नेटवर्क नभए के हुन्छ?',
          'इन्टरनेट नभए पनि बसले दिनभर भाडा लिइरहन्छ, र नेटवर्क आएपछि सबै पठाउँछ।',
        ],
        [
          'ट्याप अफ गर्न बिर्सनुभयो?',
          'तपाईंलाई सबैभन्दा लामो दूरीको भाडा काटिन्छ, र वास्तविक ट्याप प्राप्त भएपछि त्यो मिलान हुन्छ।',
        ],
        [
          'कार्ड हरायो?',
          'फोनबाटै कार्ड ब्लक गर्नुहोस्। तपाईंको ब्यालेन्स सुरक्षित रहन्छ र दुई दिनपछि नयाँ कार्डमा सर्छ।',
        ],
        [
          'विद्यार्थी वा ज्येष्ठ नागरिक?',
          `एक पटक आफ्नो परिचयपत्र देखाउनुहोस् र भाडाको ${studentPayPct}% वा ${seniorPayPct}% मात्र तिरेर यात्रा गर्नुहोस्। जाँच सकिनेबित्तिकै फोटो मेटिन्छ।`,
        ],
      ] as const)
    : ([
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
          `Show your ID once and ride for ${studentPayPct}% or ${seniorPayPct}% of the fare. The photo is deleted as soon as it is checked.`,
        ],
      ] as const);

  return (
    <div className="space-y-24 sm:space-y-32">
      <title>{ne ? 'EkTap · जति यात्रा, त्यति भाडा' : 'EkTap · Pay for the distance you ride'}</title>
      <section className="grid items-center gap-10 pt-6 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pt-10">
        <div className="space-y-6">
          <h1 className="text-[clamp(3rem,11vw,5.25rem)] leading-[0.95] font-extrabold tracking-tight text-balance">
            <span className="block">{ne ? 'ट्याप अन।' : 'Tap on.'}</span>
            <span className="block">{ne ? 'ट्याप अफ।' : 'Tap off.'}</span>{' '}
            {ne ? 'जति बाटो चढ्यो, त्यति मात्र भाडा।' : 'Pay for the road between.'}
          </h1>
          <p className="max-w-md text-lg text-muted-foreground">
            {ne
              ? 'बस र टेम्पोका लागि एउटै कार्ड। खुद्रा खोज्नु पर्दैन, भाडामा विवाद पनि हुँदैन।'
              : 'One card for buses and tempos. No change to find, and no arguing over the fare.'}
          </p>
          <div className="flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-12 px-7 text-base md:h-12">
              <Link to={account ? HOME[account.role].path : '/login?mode=signup'}>
                {account
                  ? ne
                    ? `${roleHomeLabel(account.role, lang)} खोल्नुहोस्`
                    : `Open ${HOME[account.role].label.toLowerCase()}`
                  : ne
                    ? 'कार्ड लिनुहोस्'
                    : 'Get your card'}
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 px-7 text-base md:h-12">
              <Link to="/reader">{ne ? 'म बस चालक हुँ' : 'I drive a bus'}</Link>
            </Button>
          </div>
        </div>
        <RouteFare ride={ride} onChange={setRide} />
      </section>

      <WhereItGoes ride={ride} lang={lang} />

      <section className="grid gap-x-16 gap-y-10 sm:grid-cols-2">
        {promises.map(([question, answer]) => (
          <div key={question} className="max-w-md">
            <h2 className="text-xl font-bold">{question}</h2>
            <p className="mt-2 text-muted-foreground">{answer}</p>
          </div>
        ))}
      </section>

      <section className="space-y-6">
        <div className="max-w-xl space-y-2">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {ne ? 'यात्राको भाडादर' : 'What a ride costs'}
          </h2>
          <p className="text-muted-foreground">
            {ne
              ? 'प्रणाली सुरु हुँदाका काठमाडौं उपत्यकाका भाडादरहरू। पूरा भाडा दूरीमा मात्र भर पर्छ।'
              : 'The Kathmandu Valley fares the system starts with. The full fare depends only on the distance.'}
          </p>
          <p className="text-sm">
            <Link to="/fare-check" className="font-medium text-primary underline underline-offset-4">
              {ne ? 'लाइभ DoTM भाडा र GPS जाँच खोल्नुहोस्' : 'Open live DoTM fare and GPS check'}
            </Link>
          </p>
        </div>
        <div className="rounded-2xl bg-card p-5">
          <table className="w-full text-left max-sm:text-sm">
            <thead>
              <tr className="border-b text-sm text-muted-foreground">
                <th scope="col" className="pb-2 font-medium">
                  {ne ? 'दूरी' : 'Distance'}
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  {ne ? 'पूरा' : 'Full'}
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  {ne ? 'विद्यार्थी' : 'Student'}
                </th>
                <th scope="col" className="pb-2 text-right font-medium">
                  {ne ? 'ज्येष्ठ नागरिक' : 'Senior'}
                </th>
              </tr>
            </thead>
            <tbody className="[&>tr]:border-b [&>tr:last-child]:border-0">
              {[
                ...fares.slabs.map(
                  (slab) =>
                    [
                      ne
                        ? `${formatNumber(slab.upToKm, lang)} कि.मि. सम्म`
                        : `Up to ${slab.upToKm} km`,
                      slab.farePaisa,
                    ] as const,
                ),
                [ne ? 'त्योभन्दा बढी' : 'Any further', fares.aboveTopSlabPaisa] as const,
              ].map(([label, farePaisa]) => (
                <tr key={label}>
                  <th scope="row" className="py-3 font-medium">
                    {label}
                  </th>
                  {(['REGULAR', 'STUDENT', 'SENIOR'] as const).map((tier) => (
                    <td key={tier} className="py-3 text-right tabular-nums">
                      {formatMoney(discountedFarePaisa(farePaisa, tier), lang)}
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
          {ne
            ? 'बस मालिक हुनुहुन्छ? बस फर्कनुअघि नै आम्दानी थाहा पाउनुहोस्।'
            : 'Own a bus? Know what it earned before it is back.'}
        </h2>
        <p className="mt-3 max-w-xl text-white/90">
          {ne
            ? 'प्रत्येक यात्राको भाडा तुरुन्तै हेर्नुहोस्, हरेक साँझ चालकलाई उनको हिस्सा दिनुहोस्, र अहिलेको दैनिक भाडा (ठेक्का) सँग तुलना गर्नुहोस्।'
            : 'See each trip as it is charged, pay drivers their share every night, and compare it with the daily lease you charge now.'}
        </p>
        <Button asChild size="lg" className="mt-6 h-12 bg-white px-7 text-base text-[#07513a] hover:bg-white/90 md:h-12">
          <Link to={account ? HOME[account.role].path : '/login?mode=signup'}>
            {ne ? 'एउटा बसबाट सुरु गर्नुहोस्' : 'Start with one bus'}
          </Link>
        </Button>
      </section>
    </div>
  );
}
