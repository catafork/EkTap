import { Link } from 'react-router';
import { ArrowRight, Download, Plus } from 'lucide-react';
import { metresAlongRoute } from '../../shared/distance';
import {
  discountedFarePaisa,
  KATHMANDU_VALLEY_DIESEL_PETROL,
  passengerFarePaisa,
  TIER_DISCOUNT_PERCENT,
} from '../../shared/fares';
import { splitFare } from '../../shared/split';
import { PASSENGER_APP_DOWNLOAD_URL, PASSENGER_APP_VERSION } from '@/appDownload';
import { useAccount } from '@/auth/useRole';
import { Button } from '@/components/Button';
import { CardFace } from '@/components/CardFace';
import { HOME } from '@/components/PublicLayout';
import { RideDemo } from '@/components/RideDemo';
import { DEMO_ROUTE_STOPS } from '@/demoRoute';
import { formatMoney, formatNumber, useLang, type Lang } from '@/i18n/lang';
import { cn } from '@/lib/utils';

const OWNER_PERCENT = 70;

const fares = KATHMANDU_VALLEY_DIESEL_PETROL;

/** Balkhu to Tinkune on the demo route, the ride the previews show. */
const ROUTE_METRES = metresAlongRoute(DEMO_ROUTE_STOPS.map((stop) => ({ ...stop, manualMetres: null })));
const SAMPLE_FARE = passengerFarePaisa(fares, 'REGULAR', ROUTE_METRES[6] - ROUTE_METRES[1]);

/** Large headings on this page: Anek at a medium weight, tight only where it is big. */
const HEADING = 'font-display font-semibold tracking-tight text-balance ne:tracking-normal';
const SECTION_TITLE = `${HEADING} text-3xl leading-tight sm:text-5xl ne:leading-snug`;
const EYEBROW = 'font-mono text-xs text-primary';

/**
 * The valley at first light: the Himalaya behind, the hills, and the ring road with
 * its stops, drawn so the headline sits in the open sky.
 */
function Scene() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1440 760"
      preserveAspectRatio="xMidYMax slice"
      className="scene absolute inset-0 size-full"
    >
      <defs>
        <linearGradient id="scene-sky" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--scene-sky-top)" />
          <stop offset="1" stopColor="var(--scene-sky-low)" />
        </linearGradient>
        <linearGradient id="scene-fade" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0.55" stopColor="var(--background)" stopOpacity="0" />
          <stop offset="1" stopColor="var(--background)" />
        </linearGradient>
      </defs>
      <rect width="1440" height="760" fill="url(#scene-sky)" />
      <circle cx="1120" cy="250" r="54" fill="var(--scene-sun)" />
      <path
        d="M0 470 L90 410 L150 436 L240 340 L300 386 L360 306 L430 362 L520 258 L580 314 L650 280 L720 346 L800 236 L860 302 L930 266 L1010 334 L1090 246 L1160 304 L1240 276 L1320 342 L1440 296 V760 H0Z"
        fill="var(--scene-peak)"
      />
      <path
        d="M492 290 L520 258 L548 292 L534 286 L521 298 L506 285Z M772 270 L800 236 L830 272 L815 266 L801 280 L786 266Z M1062 280 L1090 246 L1118 282 L1103 276 L1090 290 L1076 276Z M336 334 L360 306 L384 336 L371 331 L360 341 L348 330Z"
        fill="var(--scene-snow)"
      />
      <path d="M0 520 Q 180 452 360 500 T 720 482 T 1080 502 T 1440 466 V760 H0Z" fill="var(--scene-hill-far)" />
      <path d="M0 604 Q 240 540 480 590 T 960 566 T 1440 598 V760 H0Z" fill="var(--scene-hill-near)" />
      <path
        d="M80 760 C 300 690 520 690 640 646 S 900 590 1040 602 S 1300 646 1440 612"
        fill="none"
        stroke="var(--scene-road)"
        strokeWidth="16"
        strokeLinecap="round"
      />
      <path
        d="M80 760 C 300 690 520 690 640 646 S 900 590 1040 602 S 1300 646 1440 612"
        fill="none"
        stroke="var(--primary)"
        strokeWidth="4"
        strokeLinecap="round"
      />
      {[
        [262, 712],
        [640, 646],
        [1040, 602],
        [1330, 628],
      ].map(([x, y]) => (
        <circle key={x} cx={x} cy={y} r="8" fill="var(--card)" stroke="var(--primary)" strokeWidth="4" />
      ))}
      <rect width="1440" height="760" fill="url(#scene-fade)" />
    </svg>
  );
}

/** The EkTap app as a passenger sees it. */
function AppPreview({ lang }: { lang: Lang }) {
  const ne = lang === 'ne';
  const ride = SAMPLE_FARE;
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

/** What an owner's page shows for one bus on one day. Made up, at the usual split. */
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

export function Home() {
  const account = useAccount();
  const lang = useLang();
  const ne = lang === 'ne';

  const studentPayPct = formatNumber(100 - TIER_DISCOUNT_PERCENT.STUDENT, lang);
  const seniorPayPct = formatNumber(100 - TIER_DISCOUNT_PERCENT.SENIOR, lang);

  const start = account ? HOME[account.role].path : '/login?mode=signup';
  const startLabel = account
    ? ne
      ? `${HOME[account.role].label.ne} खोल्नुहोस्`
      : `Open ${HOME[account.role].label.en.toLowerCase()}`
    : ne
      ? 'कार्ड लिनुहोस्'
      : 'Get your card';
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
    <div className="space-y-28 sm:space-y-40">
      <title>{ne ? 'EkTap · जति यात्रा, त्यति भाडा' : 'EkTap · Pay for the distance you ride'}</title>

      <section className="relative">
        {/* The scene runs edge to edge, behind the floating menu. */}
        <div className="absolute inset-x-0 -top-24 h-[44rem] sm:h-[48rem]">
          <div className="absolute inset-y-0 left-1/2 w-screen -translate-x-1/2 overflow-hidden">
            <Scene />
          </div>
        </div>
        <div className="relative mx-auto max-w-3xl pt-14 text-center sm:pt-24">
          <p className={EYEBROW}>{ne ? 'काठमाडौं उपत्यकाका बस र टेम्पो' : 'Buses and tempos in the Kathmandu Valley'}</p>
          <h1 className={`${HEADING} mt-5 text-5xl leading-[1.02] sm:text-7xl lg:text-[5.5rem] ne:leading-tight`}>
            {ne ? 'ट्याप अन। ट्याप अफ।' : 'Tap on. Tap off.'}
            <span className="block text-muted-foreground">
              {ne ? 'जति बाटो, त्यति भाडा।' : 'Pay for the road between.'}
            </span>
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg text-muted-foreground">
            {ne
              ? 'बस र टेम्पोका लागि एउटै कार्ड। खुद्रा खोज्नु पर्दैन, भाडामा विवाद पनि हुँदैन।'
              : 'One card for buses and tempos. No change to find, and no arguing over the fare.'}
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Button asChild size="xl">
              <Link to={start}>{startLabel}</Link>
            </Button>
            <Button asChild size="xl" variant="secondary">
              <a href="#demo">
                {ne ? 'नमुना चलाउनुहोस्' : 'Try the live demo'}
                <ArrowRight />
              </a>
            </Button>
          </div>
        </div>
        <div id="demo" className="relative mt-20 scroll-mt-24 sm:mt-28">
          <RideDemo plate={ne ? 'बा ० ख २००१' : 'Ba 0 Kha 2001'} ownerPercent={OWNER_PERCENT} />
          <p className="mt-4 text-center text-sm text-muted-foreground">
            {ne ? 'बस मालिक हो? ' : 'Own a bus? '}
            <Link to="/owner/demo" className="font-medium text-foreground underline underline-offset-4">
              {ne ? 'साइन इन गरेर आफ्नै बस सार्नुहोस्' : 'Sign in and move your own buses'}
            </Link>
          </p>
        </div>
      </section>

      <section className="grid items-center gap-12 lg:grid-cols-2 lg:gap-20">
        <div className="space-y-6">
          <p className={EYEBROW}>{ne ? 'यात्रुका लागि' : 'For passengers'}</p>
          <h2 className={SECTION_TITLE}>
            {ne ? 'तपाईंको कार्ड, तपाईंको खल्तीमा' : 'Your card, in your pocket'}
          </h2>
          <p className="max-w-md text-lg text-muted-foreground">
            {ne
              ? 'EkTap एपमा ब्यालेन्स हेर्नुहोस्, eSewa वा Khalti बाट रकम थप्नुहोस्, र हरेक यात्राको भाडा हेर्नुहोस्।'
              : 'See your balance in the EkTap app, add money with eSewa or Khalti, and see what every ride cost.'}
          </p>
          <div className="space-y-3">
            <Button asChild size="xl">
              <a href={PASSENGER_APP_DOWNLOAD_URL}>
                <Download />
                {ne ? 'एप डाउनलोड गर्नुहोस्' : 'Download the app'}
              </a>
            </Button>
            <p className="font-mono text-xs text-muted-foreground">
              {ne
                ? `एन्ड्रोइड ८ वा नयाँ · संस्करण ${formatNumber(PASSENGER_APP_VERSION.slice(1), lang)}`
                : `Android 8 or newer · version ${PASSENGER_APP_VERSION.slice(1)}`}
            </p>
          </div>
        </div>
        <AppPreview lang={lang} />
      </section>

      <section className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div className="space-y-4">
          <p className={EYEBROW}>{ne ? 'विश्वास' : 'Trust'}</p>
          <h2 className={SECTION_TITLE}>{ne ? 'बाटोमा जे पनि हुन सक्छ' : 'When the road goes wrong'}</h2>
        </div>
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
          <p className={EYEBROW}>{ne ? 'भाडा' : 'Fares'}</p>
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

      <section className="grid items-center gap-12 rounded-[2rem] border bg-card p-6 sm:p-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <p className={EYEBROW}>{ne ? 'बस मालिकका लागि' : 'For bus owners'}</p>
          <h2 className={`${SECTION_TITLE} mt-4`}>
            {ne
              ? 'बस फर्कनुअघि नै आम्दानी थाहा पाउनुहोस्'
              : 'Know what your bus earned before it is back'}
          </h2>
          <p className="mt-4 max-w-lg text-muted-foreground">
            {ne
              ? 'प्रत्येक यात्राको भाडा तुरुन्तै हेर्नुहोस्, हरेक साँझ चालकलाई उनको हिस्सा दिनुहोस्, र अहिलेको दैनिक भाडा (ठेक्का) सँग तुलना गर्नुहोस्।'
              : 'See each trip as it is charged, pay drivers their share every night, and compare it with the daily lease you charge now.'}
          </p>
          <ol className="mt-8">
            {ownerSteps.map((step, index) => (
              <li key={step} className="relative flex items-center gap-4 pb-5 last:pb-0">
                {index < ownerSteps.length - 1 && (
                  <span aria-hidden="true" className="absolute top-3 bottom-0 left-[0.6875rem] w-0.5 bg-primary/30" />
                )}
                <span className="z-10 flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-primary bg-card font-mono text-xs text-primary">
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
