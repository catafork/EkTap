import { useState } from 'react';
import { Link } from 'react-router';
import { Download, Plus } from 'lucide-react';
import {
  discountedFarePaisa,
  KATHMANDU_VALLEY_DIESEL_PETROL,
  TIER_DISCOUNT_PERCENT,
} from '../../shared/fares';
import { splitFare } from '../../shared/split';
import { PASSENGER_APP_DOWNLOAD_URL, PASSENGER_APP_VERSION } from '@/appDownload';
import { useAccount } from '@/auth/useRole';
import { Button } from '@/components/Button';
import { CardFace } from '@/components/CardFace';
import { HOME } from '@/components/PublicLayout';
import { fareOf, FIRST_RIDE, RouteFare } from '@/components/RouteFare';
import type { Ride } from '@/components/RouteFare';
import { formatMoney, formatNumber, useLang, type Lang } from '@/i18n/lang';
import { cn } from '@/lib/utils';

const OWNER_PERCENT = 70;

/** Large headings on this page: Anek at a medium weight, tight only where it is big. */
const HEADING = 'font-display font-semibold tracking-tight text-balance ne:tracking-normal';
const SECTION_TITLE = `${HEADING} text-3xl leading-tight sm:text-4xl ne:leading-snug`;

/** The fare of the ride on the board above, shared out as a bus does it. */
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
    <div className="flex flex-col justify-center gap-8">
      <div className="space-y-4">
        <h2 className={SECTION_TITLE}>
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
        <div className="flex h-3 gap-1 overflow-hidden rounded-full" aria-hidden="true">
          <div className="bg-primary transition-[flex-grow] duration-300 ease-out" style={{ flexGrow: ownerPaisa }} />
          <div className="bg-muted-foreground/40 transition-[flex-grow] duration-300 ease-out" style={{ flexGrow: driverPaisa }} />
        </div>
        <dl className="mt-4 divide-y">
          {rows.map(([label, paisa], index) => (
            <div key={label} className="flex items-center justify-between gap-4 py-3">
              <dt className="flex items-center gap-2.5 text-muted-foreground">
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-2 rounded-full',
                    index === 0 ? 'bg-foreground' : index === 1 ? 'bg-primary' : 'bg-muted-foreground/40',
                  )}
                />
                {label}
              </dt>
              <dd className="font-medium tabular-nums">
                {paisa > 0 && '+'}
                {formatMoney(paisa, lang)}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">
          {ne
            ? 'यो एउटा उदाहरण हो। प्रत्येक मालिकले हिस्सा आफैं तोक्न सक्छन् र पहिले दिनको इन्धन खर्च कटाउन सक्छन्।'
            : 'An example. Each owner sets the split, and can take the day’s fuel out first.'}
        </p>
      </div>
    </div>
  );
}

/** The EkTap app as a passenger sees it, with the ride from the board as today's first. */
function AppPreview({ lang }: { lang: Lang }) {
  const ne = lang === 'ne';
  const ride = fareOf(FIRST_RIDE) as number;
  const activity = [
    [ne ? 'बल्खु → तीनकुने' : 'Balkhu → Tinkune', ne ? 'आज, ८:१२' : 'Today, 8:12', -ride],
    [ne ? 'eSewa बाट थपियो' : 'Added with eSewa', ne ? 'आज, ७:५८' : 'Today, 7:58', 50_000],
    [ne ? 'तीनकुने → बल्खु' : 'Tinkune → Balkhu', ne ? 'हिजो, १८:४०' : 'Yesterday, 18:40', -ride],
  ] as const;
  return (
    <div
      aria-hidden="true"
      className="mx-auto w-full max-w-[22rem] rounded-[2.75rem] bg-[#0b0d0c] p-2.5 shadow-2xl shadow-black/25 ring-1 ring-black/10"
    >
      <div className="overflow-hidden rounded-[2.25rem] bg-[#121413] px-4 pt-3 pb-6 text-[#f5f6f6]">
        <div className="flex items-center justify-between px-2 font-mono text-xs text-[#b4bbb9]">
          <span>9:41</span>
          <span className="h-5 w-20 rounded-full bg-black" />
          <span>4G</span>
        </div>
        {/* The wallet's own card, with its figure sized for a phone. */}
        <div className="mt-5 [&_.lettering-figure]:text-4xl!">
          <CardFace
            uid="04DE000000000001"
            tier="REGULAR"
            tierExpiry="2027-12-31T00:00:00.000Z"
            balancePaisa={41_250}
            blocked={false}
          />
        </div>
        <div className="mt-3 flex h-11 items-center justify-center gap-2 rounded-xl bg-[#4fc794] text-sm font-medium text-[#00261a]">
          <Plus className="size-4" />
          {ne ? 'रकम थप्नुहोस्' : 'Add money'}
        </div>
        <ul className="mt-4 divide-y divide-white/8">
          {activity.map(([title, when, paisa]) => (
            <li key={title} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div>
                <p>{title}</p>
                <p className="text-xs text-[#b4bbb9]">{when}</p>
              </div>
              <p className={cn('tabular-nums', paisa > 0 && 'text-[#96e6c3]')}>
                {paisa > 0 && '+'}
                {formatMoney(paisa, lang)}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** What an owner's page shows for one bus on one day. Made up, to the same split as above. */
function OwnerPreview({ lang }: { lang: Lang }) {
  const ne = lang === 'ne';
  const taken = 684_000;
  const { ownerPaisa, driverPaisa } = splitFare(taken, { ownerPercent: OWNER_PERCENT, dailyFuelPaisa: 0 }, 0);
  const rows = [
    [ne ? 'यात्रा' : 'Trips', formatNumber(212, lang)],
    [ne ? 'लिइएको भाडा' : 'Fares taken', formatMoney(taken, lang)],
    [ne ? 'चालकको हिस्सा' : 'Driver’s share', formatMoney(driverPaisa, lang)],
  ] as const;
  return (
    <div aria-hidden="true" className="rounded-2xl border bg-card p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium">{ne ? 'बा २ ख ४५६७' : 'Ba 2 Kha 4567'}</span>
        <span className="flex items-center gap-2 text-muted-foreground">
          <span className="size-2 rounded-full bg-primary" />
          {ne ? 'आज, बाटोमा' : 'Today, on the road'}
        </span>
      </div>
      <p className="mt-6 text-sm text-muted-foreground">{ne ? 'तपाईंको हिस्सा' : 'Your share'}</p>
      <p className="mt-1 font-display text-5xl font-semibold tracking-tight tabular-nums">
        {formatMoney(ownerPaisa, lang)}
      </p>
      <dl className="mt-6 divide-y border-t">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between py-3 text-sm">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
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
    <div className="space-y-24 sm:space-y-32">
      <title>{ne ? 'EkTap · जति यात्रा, त्यति भाडा' : 'EkTap · Pay for the distance you ride'}</title>
      <section className="grid items-center gap-12 pt-8 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:pt-16">
        <div className="space-y-8">
          <h1 className={`${HEADING} text-5xl leading-[1.02] sm:text-6xl lg:text-7xl ne:leading-tight`}>
            <span className="block">{ne ? 'ट्याप अन।' : 'Tap on.'}</span>
            <span className="block">{ne ? 'ट्याप अफ।' : 'Tap off.'}</span>{' '}
            <span className="text-muted-foreground">
              {ne ? 'जति बाटो चढ्यो, त्यति मात्र भाडा।' : 'Pay for the road between.'}
            </span>
          </h1>
          <p className="max-w-md text-lg text-muted-foreground">
            {ne
              ? 'काठमाडौं उपत्यकाका बस र टेम्पोका लागि एउटै कार्ड। खुद्रा खोज्नु पर्दैन, भाडामा विवाद पनि हुँदैन।'
              : 'One card for buses and tempos in the Kathmandu Valley. No change to find, and no arguing over the fare.'}
          </p>
          <div className="space-y-3">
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
                <a href={PASSENGER_APP_DOWNLOAD_URL}>
                  <Download />
                  {ne ? 'एप डाउनलोड गर्नुहोस्' : 'Download the app'}
                </a>
              </Button>
            </div>
            <p className="font-mono text-xs text-muted-foreground">
              {ne
                ? `एन्ड्रोइड ८ वा नयाँ · संस्करण ${formatNumber(PASSENGER_APP_VERSION.slice(1), lang)}`
                : `Android 8 or newer · version ${PASSENGER_APP_VERSION.slice(1)}`}
            </p>
          </div>
        </div>
        <AppPreview lang={lang} />
      </section>

      <section className="grid items-stretch gap-12 lg:grid-cols-2 lg:gap-16">
        <RouteFare ride={ride} onChange={setRide} />
        <WhereItGoes ride={ride} lang={lang} />
      </section>

      <section className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <h2 className={SECTION_TITLE}>{ne ? 'बाटोमा जे पनि हुन सक्छ' : 'When the road goes wrong'}</h2>
        <dl className="grid gap-x-12 sm:grid-cols-2">
          {promises.map(([question, answer]) => (
            <div key={question} className="border-t py-6">
              <dt className="font-medium">{question}</dt>
              <dd className="mt-2 text-muted-foreground">{answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div className="space-y-4">
          <h2 className={SECTION_TITLE}>{ne ? 'यात्राको भाडादर' : 'What a ride costs'}</h2>
          <p className="text-muted-foreground">
            {ne
              ? 'प्रणाली सुरु हुँदाका काठमाडौं उपत्यकाका भाडादरहरू। पूरा भाडा दूरीमा मात्र भर पर्छ।'
              : 'The Kathmandu Valley fares the system starts with. The full fare depends only on the distance.'}
          </p>
        </div>
        <div className="rounded-2xl border bg-card px-6 py-2">
          <table className="w-full text-left max-sm:text-sm">
            <thead>
              <tr className="border-b text-sm text-muted-foreground">
                <th scope="col" className="py-3 font-medium">
                  {ne ? 'दूरी' : 'Distance'}
                </th>
                <th scope="col" className="py-3 text-right font-medium">
                  {ne ? 'पूरा' : 'Full'}
                </th>
                <th scope="col" className="py-3 text-right font-medium">
                  {ne ? 'विद्यार्थी' : 'Student'}
                </th>
                <th scope="col" className="py-3 text-right font-medium">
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
                  <th scope="row" className="py-3 font-normal">
                    {label}
                  </th>
                  {(['REGULAR', 'STUDENT', 'SENIOR'] as const).map((tier) => (
                    <td
                      key={tier}
                      className={cn('py-3 text-right tabular-nums', tier === 'REGULAR' && 'font-medium')}
                    >
                      {formatMoney(discountedFarePaisa(farePaisa, tier), lang)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid items-center gap-12 rounded-3xl bg-muted p-6 sm:p-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <h2 className={SECTION_TITLE}>
            {ne
              ? 'बस मालिक हुनुहुन्छ? बस फर्कनुअघि नै आम्दानी थाहा पाउनुहोस्।'
              : 'Own a bus? Know what it earned before it is back'}
          </h2>
          <p className="mt-4 max-w-lg text-muted-foreground">
            {ne
              ? 'प्रत्येक यात्राको भाडा तुरुन्तै हेर्नुहोस्, EkTap ले प्रत्येक चालकको हिस्सा हिसाब गर्छ, र अहिलेको दैनिक भाडा (ठेक्का) सँग तुलना गर्नुहोस्।'
              : 'See each trip as it is charged, EkTap works out each driver’s share, and compare it with the daily lease you charge now.'}
          </p>
          <ol className="mt-8">
            {ownerSteps.map((step, index) => (
              <li key={step} className="relative flex items-center gap-4 pb-5 last:pb-0">
                {index < ownerSteps.length - 1 && (
                  <span aria-hidden="true" className="absolute top-3 bottom-0 left-[0.6875rem] w-0.5 bg-primary/30" />
                )}
                <span className="z-10 flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-primary bg-muted font-mono text-xs text-primary">
                  {formatNumber(index + 1, lang)}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <Button asChild size="xl" className="mt-8">
            <Link to={start}>{ne ? 'एउटा बसबाट सुरु गर्नुहोस्' : 'Start with one bus'}</Link>
          </Button>
        </div>
        <OwnerPreview lang={lang} />
      </section>
    </div>
  );
}
