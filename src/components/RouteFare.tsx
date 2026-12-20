import type { Tier } from '../../shared/cardRecord';
import { metresAlongRoute } from '../../shared/distance';
import { KATHMANDU_VALLEY_DIESEL_PETROL, passengerFarePaisa } from '../../shared/fares';
import { Segmented } from '@/components/kit';
import { formatDistance, formatMoney, useLang } from '@/i18n/lang';
import { cn } from '@/lib/utils';

const STOPS = [
  { name: 'Kalanki', nameNe: 'कलंकी', lat: 27.6934, lng: 85.2811 },
  { name: 'Balkhu', nameNe: 'बल्खु', lat: 27.6845, lng: 85.2966 },
  { name: 'Ekantakuna', nameNe: 'एकान्तकुना', lat: 27.6683, lng: 85.3077 },
  { name: 'Satdobato', nameNe: 'सातदोबाटो', lat: 27.6589, lng: 85.3243 },
  { name: 'Gwarko', nameNe: 'ग्वार्को', lat: 27.6669, lng: 85.333 },
  { name: 'Koteshwor', nameNe: 'कोटेश्वर', lat: 27.6788, lng: 85.3496 },
  { name: 'Tinkune', nameNe: 'तीनकुने', lat: 27.6866, lng: 85.3466 },
  { name: 'Baneshwor', nameNe: 'बानेश्वर', lat: 27.6889, lng: 85.336 },
  { name: 'Maitighar', nameNe: 'माइतीघर', lat: 27.6946, lng: 85.32 },
  { name: 'Ratnapark', nameNe: 'रत्नपार्क', lat: 27.7056, lng: 85.3149 },
];
const METRES = metresAlongRoute(STOPS.map((stop) => ({ ...stop, manualMetres: null })));

const RIDERS_EN = [
  ['REGULAR', 'Regular'],
  ['STUDENT', 'Student'],
  ['SENIOR', 'Senior'],
] as const satisfies readonly (readonly [Tier, string])[];

const RIDERS_NE = [
  ['REGULAR', 'साधारण'],
  ['STUDENT', 'विद्यार्थी'],
  ['SENIOR', 'ज्येष्ठ नागरिक'],
] as const satisfies readonly (readonly [Tier, string])[];

export type Ride = { on: number; off: number | null; tier: Tier };

export const FIRST_RIDE: Ride = { on: 1, off: 6, tier: 'REGULAR' };

/** What a ride on this route costs, from the same fares a bus charges. Null while still on board. */
export function fareOf({ on, off, tier }: Ride): number | null {
  if (off === null) return null;
  return passengerFarePaisa(
    KATHMANDU_VALLEY_DIESEL_PETROL,
    tier,
    Math.abs(METRES[off] - METRES[on]),
  );
}

/**
 * The route as it hangs on the wall of a bus. Tap a stop to get on and another to get
 * off, as with a card, and it says the fare.
 */
export function RouteFare({ ride, onChange }: { ride: Ride; onChange: (ride: Ride) => void }) {
  const lang = useLang();
  const ne = lang === 'ne';
  const { on, off, tier } = ride;
  const [from, to] = off === null ? [on, on] : [Math.min(on, off), Math.max(on, off)];
  const fare = fareOf(ride);
  const full = fareOf({ ...ride, tier: 'REGULAR' });
  const riders = ne ? RIDERS_NE : RIDERS_EN;

  function tap(stop: number) {
    if (off === null && stop !== on) onChange({ ...ride, off: stop });
    else onChange({ ...ride, on: stop, off: null });
  }

  return (
    <div className="rounded-2xl border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {off === null
            ? ne
              ? 'अब ओर्लिने बिसौनी छान्नुहोस्'
              : 'Now tap where you get off'
            : ne
              ? 'चढ्ने बिसौनी छान्नुहोस्'
              : 'Tap where you get on'}
        </h2>
        <Segmented
          label={ne ? 'यात्रुको प्रकार' : 'Who is riding'}
          options={riders}
          value={tier as (typeof RIDERS_EN)[number][0]}
          onChange={(value) => onChange({ ...ride, tier: value })}
        />
      </div>

      <ol className="relative mt-4">
        {STOPS.map((stop, index) => {
          const isEnd = index === on || index === off;
          const isInside = index >= from && index <= to;
          const stopName = ne ? stop.nameNe : stop.name;
          const endName = index === on ? (ne ? 'चढ्ने' : 'Tap on') : ne ? 'ओर्लिने' : 'Tap off';
          return (
            <li key={stop.name} className="relative">
              {index > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1/2 left-[1.0625rem] h-full w-1.5 overflow-hidden bg-secondary"
                >
                  <span
                    className={cn(
                      'block size-full bg-primary transition-transform duration-300 ease-out',
                      index <= on ? 'origin-bottom' : 'origin-top',
                      isInside && index > from ? 'scale-y-100' : 'scale-y-0',
                    )}
                  />
                </span>
              )}
              <button
                type="button"
                onClick={() => tap(index)}
                className="relative flex h-10.5 w-full items-center gap-4 rounded-xl pr-3 pl-2 text-left hover:bg-muted"
              >
                <span
                  className={cn(
                    'z-10 flex size-6 shrink-0 items-center justify-center rounded-full border-4 transition-colors',
                    index === on
                      ? 'border-primary bg-primary'
                      : index === off
                        ? 'border-primary bg-card'
                        : isInside
                          ? 'scale-60 border-primary bg-primary'
                          : 'scale-60 border-input bg-card',
                  )}
                />
                <span className={isEnd ? 'font-medium' : isInside ? '' : 'text-muted-foreground'}>
                  {stopName}
                  <span className="sr-only">
                    {off === null ? (ne ? ', यहाँ ओर्लिनुहोस्' : ', get off here') : ne ? ', यहाँ चढ्नुहोस्' : ', get on here'}
                  </span>{' '}
                </span>
                {isEnd && (
                  <span className="ml-auto text-sm text-muted-foreground">
                    {endName}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>

      <div aria-live="polite" className="sign mt-4 flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
        {off === null || fare === null || full === null ? (
          <p className="flex min-h-18 items-center text-muted-foreground">
            {ne ? 'यात्रामा हुनुहुन्छ। अहिले कुनै भाडा काटिएको छैन।' : 'On board. Nothing is charged yet.'}
          </p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {formatDistance(METRES[to] - METRES[from], lang)}
              {fare < full && (
                <>
                  <br />
                  {ne ? `पूरा भाडा ${formatMoney(full, lang)}` : `Full fare ${formatMoney(full, lang)}`}
                </>
              )}
            </p>
            <p key={fare} className="lettering-figure min-h-18 animate-flip content-center">
              {formatMoney(fare, lang)}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
