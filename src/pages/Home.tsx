import { useState } from 'react';
import { Link } from 'react-router';
import { Download } from 'lucide-react';
import {
  discountedFarePaisa,
  KATHMANDU_VALLEY_DIESEL_PETROL,
  TIER_DISCOUNT_PERCENT,
} from '../../shared/fares';
import { splitFare } from '../../shared/split';
import { PASSENGER_APP_DOWNLOAD_URL, PASSENGER_APP_VERSION } from '@/appDownload';
import { useAccount } from '@/auth/useRole';
import { Button } from '@/components/Button';
import { HOME } from '@/components/PublicLayout';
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
    <section className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
      <div className="space-y-4">
        <h2 className="lettering-section text-balance">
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
        <div className="flex h-24 gap-1 text-sm font-bold" aria-hidden="true">
          <div
            className="flex items-end rounded-l-2xl border-2 border-foreground bg-foreground p-4 text-background transition-[flex-grow] duration-300"
            style={{ flexGrow: ownerPaisa }}
          >
            {ne ? 'मालिक' : 'Owner'}
          </div>
          <div
            className="flex items-end rounded-r-2xl border-2 border-foreground bg-card p-4 transition-[flex-grow] duration-300"
            style={{ flexGrow: driverPaisa }}
          >
            {ne ? 'चालक' : 'Driver'}
          </div>
        </div>
        <dl className="mt-4 divide-y">
          {rows.map(([label, paisa]) => (
            <div key={label} className="flex justify-between py-3">
              <dt>{label}</dt>
              <dd className="font-display text-lg font-bold tabular-nums">
                {paisa > 0 && '+'}
                {formatMoney(paisa, lang)}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-muted-foreground">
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

  const start = account ? HOME[account.role].path : '/login?mode=signup';
  const ownerSteps = ne
    ? ['खाता बनाउनुहोस्', 'EkTap लाई आफ्नो कम्पनी सेटअप गर्न भन्नुहोस्', 'आफ्ना बस र चालक थप्नुहोस्']
    : ['Make an account', 'Ask EkTap to set up your company', 'Add your buses and drivers'];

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
    <div className="space-y-16 sm:space-y-24">
      <title>{ne ? 'EkTap · जति यात्रा, त्यति भाडा' : 'EkTap · Pay for the distance you ride'}</title>
      <section className="grid grid-cols-1 items-stretch gap-4 pt-3 lg:grid-cols-[1.05fr_1fr] lg:gap-6 lg:pt-6">
        <div className="sign flex flex-col justify-between gap-8 px-6 py-8 sm:p-10">
          <h1 className="lettering-hero text-balance">
            <span className="block">{ne ? 'ट्याप अन।' : 'Tap on.'}</span>
            <span className="block">{ne ? 'ट्याप अफ।' : 'Tap off.'}</span>{' '}
            {ne ? 'जति बाटो चढ्यो, त्यति मात्र भाडा।' : 'Pay for the road between.'}
          </h1>
          <div className="space-y-6">
            <p className="max-w-md text-lg text-muted-foreground">
              {ne
                ? 'बस र टेम्पोका लागि एउटै कार्ड। खुद्रा खोज्नु पर्दैन, भाडामा विवाद पनि हुँदैन।'
                : 'One card for buses and tempos. No change to find, and no arguing over the fare.'}
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild size="xl">
                <Link to={start}>
                  {account
                    ? ne
                      ? `${HOME[account.role].label.ne} खोल्नुहोस्`
                      : `Open ${HOME[account.role].label.en.toLowerCase()}`
                    : ne
                      ? 'कार्ड लिनुहोस्'
                      : 'Get your card'}
                </Link>
              </Button>
              <Button asChild size="xl" variant="secondary">
                <Link to="/reader">{ne ? 'म बस चालक हुँ' : 'I drive a bus'}</Link>
              </Button>
            </div>
            <div>
              <Button asChild size="xl" variant="outline">
                <a href={PASSENGER_APP_DOWNLOAD_URL}>
                  <Download />
                  {ne ? 'EkTap एप डाउनलोड गर्नुहोस्' : 'Download the EkTap app'}
                </a>
              </Button>
              <p className="mt-2 text-sm text-muted-foreground">
                {ne
                  ? `संस्करण ${formatNumber(PASSENGER_APP_VERSION.slice(1), lang)}। एन्ड्रोइड ८ वा नयाँ।`
                  : `Version ${PASSENGER_APP_VERSION.slice(1)}. Android 8 or newer.`}
              </p>
            </div>
          </div>
        </div>
        <RouteFare ride={ride} onChange={setRide} />
      </section>

      <WhereItGoes ride={ride} lang={lang} />

      <section>
        <h2 className="lettering-section">
          {ne ? 'बाटोमा जे पनि हुन सक्छ' : 'When the road goes wrong'}
        </h2>
        <dl className="mt-6 border-t-2 border-foreground">
          {promises.map(([question, answer]) => (
            <div
              key={question}
              className="grid gap-x-16 gap-y-1 border-b py-5 sm:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
            >
              <dt className="font-display text-xl font-bold">{question}</dt>
              <dd className="text-muted-foreground">{answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="grid items-start gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-3">
          <h2 className="lettering-section">{ne ? 'यात्राको भाडादर' : 'What a ride costs'}</h2>
          <p className="text-muted-foreground">
            {ne
              ? 'प्रणाली सुरु हुँदाका काठमाडौं उपत्यकाका भाडादरहरू। पूरा भाडा दूरीमा मात्र भर पर्छ।'
              : 'The Kathmandu Valley fares the system starts with. The full fare depends only on the distance.'}
          </p>
        </div>
        <div className="rounded-2xl bg-card p-4 sm:p-5">
          <table className="w-full text-left max-sm:text-sm">
            <thead>
              <tr className="border-b-2 border-foreground text-sm">
                <th scope="col" className="pb-2 font-semibold">
                  {ne ? 'दूरी' : 'Distance'}
                </th>
                <th scope="col" className="pb-2 text-right font-semibold">
                  {ne ? 'पूरा' : 'Full'}
                </th>
                <th scope="col" className="pb-2 text-right font-semibold">
                  {ne ? 'विद्यार्थी' : 'Student'}
                </th>
                <th scope="col" className="pb-2 text-right font-semibold">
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
                  <th scope="row" className="py-2.5 font-semibold">
                    {label}
                  </th>
                  {(['REGULAR', 'STUDENT', 'SENIOR'] as const).map((tier) => (
                    <td key={tier} className="py-2.5 text-right tabular-nums">
                      {formatMoney(discountedFarePaisa(farePaisa, tier), lang)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="sign grid gap-x-16 gap-y-8 px-6 py-8 sm:p-12 lg:grid-cols-2">
        <div>
          <h2 className="lettering-section text-balance">
            {ne
              ? 'बस मालिक हुनुहुन्छ? बस फर्कनुअघि नै आम्दानी थाहा पाउनुहोस्।'
              : 'Own a bus? Know what it earned before it is back.'}
          </h2>
          <p className="mt-4 text-muted-foreground">
            {ne
              ? 'प्रत्येक यात्राको भाडा तुरुन्तै हेर्नुहोस्, हरेक साँझ चालकलाई उनको हिस्सा दिनुहोस्, र अहिलेको दैनिक भाडा (ठेक्का) सँग तुलना गर्नुहोस्।'
              : 'See each trip as it is charged, pay drivers their share every night, and compare it with the daily lease you charge now.'}
          </p>
          <Button asChild size="xl" className="mt-6">
            <Link to={start}>{ne ? 'एउटा बसबाट सुरु गर्नुहोस्' : 'Start with one bus'}</Link>
          </Button>
        </div>
        <ol className="self-center divide-y">
          {ownerSteps.map((step, index) => (
            <li key={step} className="flex items-baseline gap-5 py-4 first:pt-0 last:pb-0">
              <span className="lettering-section w-8 shrink-0">{formatNumber(index + 1, lang)}</span>
              <span className="text-lg font-semibold">{step}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
