import type { Tier } from '../../shared/cardRecord';
import { metresAlongRoute } from '../../shared/distance';
import { KATHMANDU_VALLEY_DIESEL_PETROL, passengerFarePaisa } from '../../shared/fares';
import { Segmented } from '@/components/kit';
import { km, rupees } from '@/format';
import { cn } from '@/lib/utils';

/** Stops on Kathmandu's Ring Road and into the centre, in order. */
const STOPS = [
  { name: 'Kalanki', lat: 27.6934, lng: 85.2811 },
  { name: 'Balkhu', lat: 27.6845, lng: 85.2966 },
  { name: 'Ekantakuna', lat: 27.6683, lng: 85.3077 },
  { name: 'Satdobato', lat: 27.6589, lng: 85.3243 },
  { name: 'Gwarko', lat: 27.6669, lng: 85.333 },
  { name: 'Koteshwor', lat: 27.6788, lng: 85.3496 },
  { name: 'Tinkune', lat: 27.6866, lng: 85.3466 },
  { name: 'Baneshwor', lat: 27.6889, lng: 85.336 },
  { name: 'Maitighar', lat: 27.6946, lng: 85.32 },
  { name: 'Ratnapark', lat: 27.7056, lng: 85.3149 },
];
const METRES = metresAlongRoute(STOPS.map((stop) => ({ ...stop, manualMetres: null })));

const RIDERS = [
  ['REGULAR', 'Regular'],
  ['STUDENT', 'Student'],
  ['SENIOR', 'Senior'],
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
  const { on, off, tier } = ride;
  const [from, to] = off === null ? [on, on] : [Math.min(on, off), Math.max(on, off)];
  const fare = fareOf(ride);
  const full = fareOf({ ...ride, tier: 'REGULAR' });

  function tap(stop: number) {
    if (off === null && stop !== on) onChange({ ...ride, off: stop });
    else onChange({ ...ride, on: stop, off: null });
  }

  return (
    <div className="rounded-[2rem] bg-card p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {off === null ? 'Now tap where you get off' : 'Tap where you get on'}
        </h2>
        <Segmented
          label="Who is riding"
          options={RIDERS}
          value={tier as (typeof RIDERS)[number][0]}
          onChange={(value) => onChange({ ...ride, tier: value })}
        />
      </div>

      <ol className="relative mt-4">
        {STOPS.map((stop, index) => {
          const isEnd = index === on || index === off;
          const isInside = index >= from && index <= to;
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
                aria-label={`${off === null ? 'Get off at' : 'Get on at'} ${stop.name}`}
                className="relative flex h-11 w-full items-center gap-4 rounded-xl pr-3 pl-2 text-left hover:bg-muted"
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
                <span className={isEnd ? 'font-semibold' : isInside ? '' : 'text-muted-foreground'}>
                  {stop.name}
                </span>
                {isEnd && (
                  <span className="ml-auto text-sm text-muted-foreground">
                    {index === on ? 'Tap on' : 'Tap off'}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>

      <div aria-live="polite" className="mt-4 flex items-end justify-between gap-4 border-t pt-4">
        {off === null || fare === null || full === null ? (
          <p className="flex h-14 items-center text-muted-foreground">On board. Nothing is charged yet.</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {km(METRES[to] - METRES[from])}
              {fare < full && (
                <>
                  <br />
                  Full fare {rupees(full)}
                </>
              )}
            </p>
            <p className="font-display text-5xl leading-14 font-bold tabular-nums">{rupees(fare)}</p>
          </>
        )}
      </div>
    </div>
  );
}
