import { useEffect, useRef, useState } from 'react';
import type { OwnerVehicle, SplitRuleVersion } from '../../../shared/api';
import type { Point } from '../../../shared/distance';
import { api, listOf, useLoad } from '@/api';
import { Bus } from 'lucide-react';
import { Empty, LoadFailed, Loading, Notice, PageHeader, Panel } from '@/components/kit';
import { RideDemo } from '@/components/RideDemo';
import { DEMO_ROUTE_STOPS } from '@/demoRoute';
import { useLocale } from '@/i18n/lang';
import { cn } from '@/lib/utils';

/** How often the bus's place goes to the server while it is dragged: once a second. */
const SEND_EVERY_MS = 1000;

/** Used when no split has been set: the server's own default. */
const DEFAULT_OWNER_PERCENT = 70;

/** The owner's part of a fare on this bus now: its own split, else the company's. */
function ownerPercentFor(vehicle: OwnerVehicle, rules: SplitRuleVersion[]): number {
  const now = Date.now();
  const latest = (forVehicle: string | null) =>
    rules
      .filter(
        (rule) =>
          rule.operatorId === vehicle.operatorId &&
          (rule.vehicle?.id ?? null) === forVehicle &&
          Date.parse(rule.startsAt) <= now,
      )
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt))[0];
  return latest(vehicle.id)?.ownerPercent ?? latest(null)?.ownerPercent ?? DEFAULT_OWNER_PERCENT;
}

async function load() {
  const [vehicles, rules] = await Promise.all([
    listOf<OwnerVehicle>('/owner/vehicles'),
    listOf<SplitRuleVersion>('/owner/split-rules'),
  ]);
  return { vehicles: vehicles.filter((vehicle) => vehicle.status === 'ACTIVE'), rules };
}

/**
 * One of the owner's buses on a map, to show people how a fare is worked out: drag
 * it along its route and tap the demo cards on and off.
 */
export function Demo() {
  const { t } = useLocale();
  const { data, failed, reload } = useLoad(load);
  const [chosen, setChosen] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader title={t('Move a bus', 'बस सार्नुहोस्')}>
        {t(
          'Pick one of your buses and drag it on the map. Its place changes as you drag, and the fare of everyone on board changes with the distance.',
          'आफ्नो बस छानेर नक्सामा तान्नुहोस्। तान्दै जाँदा बसको ठाउँ बदलिन्छ, र दूरीअनुसार चढेका सबैको भाडा बदलिन्छ।',
        )}
      </PageHeader>
      {failed ? (
        <LoadFailed what={t('your buses', 'तपाईंका बसहरू')} onRetry={reload} />
      ) : data === null ? (
        <Loading />
      ) : data.vehicles.length === 0 ? (
        <Empty>{t('Add a bus first, under Buses.', 'पहिले ‘बसहरू’ मा बस थप्नुहोस्।')}</Empty>
      ) : (
        <DemoFor vehicles={data.vehicles} rules={data.rules} chosen={chosen} onChoose={setChosen} />
      )}
    </div>
  );
}

/**
 * Sends where the bus is, at most once a second and only when it moved, so the
 * conductor phone on this bus can drive there in demo mode.
 */
function useSendPosition(vehicleId: string) {
  const waiting = useRef<{ point: Point; odometerMetres: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    waiting.current = null;
    let busy = false;
    const timer = window.setInterval(async () => {
      const next = waiting.current;
      if (next === null || busy) return;
      waiting.current = null;
      busy = true;
      try {
        await api(`/owner/vehicles/${encodeURIComponent(vehicleId)}/demo-position`, 'PUT', {
          ...next.point,
          odometerMetres: next.odometerMetres,
        });
        setFailed(false);
        setSent(true);
      } catch {
        setFailed(true);
      } finally {
        busy = false;
      }
    }, SEND_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [vehicleId]);

  return {
    failed,
    sent,
    send: (point: Point, odometerMetres: number) => {
      waiting.current = { point, odometerMetres };
    },
  };
}

function DemoFor({
  vehicles,
  rules,
  chosen,
  onChoose,
}: {
  vehicles: OwnerVehicle[];
  rules: SplitRuleVersion[];
  chosen: string | null;
  onChoose: (id: string) => void;
}) {
  const { t } = useLocale();
  const vehicle = vehicles.find((one) => one.id === chosen) ?? vehicles[0];
  // A route named from the far end runs the other way.
  const phone = useSendPosition(vehicle.id);
  const reversed = vehicle.routeName.startsWith(DEMO_ROUTE_STOPS[DEMO_ROUTE_STOPS.length - 1].name);
  return (
    <>
      <section aria-labelledby="pick-bus" className="space-y-3">
        <h2 id="pick-bus" className="font-display text-lg font-semibold">
          {t('1. Pick a bus', '१. बस छान्नुहोस्')}
        </h2>
        <div role="radiogroup" aria-labelledby="pick-bus" className="flex flex-wrap gap-2">
          {vehicles.map((one) => {
            const picked = one.id === vehicle.id;
            return (
              <button
                key={one.id}
                type="button"
                role="radio"
                aria-checked={picked}
                onClick={() => onChoose(one.id)}
                className={cn(
                  'flex min-h-11 items-center gap-3 rounded-xl border px-4 py-2 text-left transition-colors',
                  picked ? 'border-primary bg-accent' : 'bg-card hover:bg-secondary',
                )}
              >
                <Bus className={cn('size-5 shrink-0', picked ? 'text-primary' : 'text-muted-foreground')} />
                <span>
                  <span className="block font-mono text-sm font-medium">{one.plate}</span>
                  <span className="block text-xs text-muted-foreground">{one.routeName}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
      <h2 className="font-display text-lg font-semibold">
        {t(
          `2. Drag ${vehicle.plate} on the map, and tap cards on and off`,
          `२. ${vehicle.plate} लाई नक्सामा तान्नुहोस्, र कार्ड ट्याप अन र अफ गर्नुहोस्`,
        )}
      </h2>
      <RideDemo
        key={vehicle.id}
        plate={vehicle.plate}
        reversed={reversed}
        ownerPercent={ownerPercentFor(vehicle, rules)}
        onMove={phone.send}
      />
      <Panel title={t('Charge real cards from this map', 'यो नक्साबाट वास्तविक कार्डमा भाडा')}>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>
            {t(
              `Open EkTap Conductor on the phone of ${vehicle.plate} and start a shift.`,
              `${vehicle.plate} को फोनमा EkTap Conductor खोलेर सिफ्ट सुरु गर्नुहोस्।`,
            )}
          </li>
          <li>{t('Turn on Demo on the trip screen.', 'यात्रा स्क्रिनमा डेमो खोल्नुहोस्।')}</li>
          <li>
            {t(
              'Tap a linked card on the phone, drag the bus here, then tap the card again.',
              'फोनमा लिङ्क गरिएको कार्ड ट्याप गर्नुहोस्, यहाँ बस तान्नुहोस्, अनि कार्ड फेरि ट्याप गर्नुहोस्।',
            )}
          </li>
        </ol>
        <p className="mt-3 text-sm text-muted-foreground">
          {t(
            'The phone drives where you drag the bus, and the fare for that distance is taken from the card. The passenger sees it in the EkTap app.',
            'तपाईंले बस तानेको ठाउँमा फोन पुग्छ, र त्यति दूरीको भाडा कार्डबाट काटिन्छ। यात्रुले EkTap एपमा देख्छन्।',
          )}
        </p>
        {phone.sent && !phone.failed && (
          <p className="mt-3 text-sm font-medium text-primary">
            {t('The phone can see where the bus is.', 'बस कहाँ छ, फोनले देख्न सक्छ।')}
          </p>
        )}
        {phone.failed && (
          <Notice tone="bad">
            {t(
              'Could not send the bus’s place. Check the internet; the map keeps working.',
              'बसको ठाउँ पठाउन सकिएन। इन्टरनेट जाँच्नुहोस्; नक्सा चलिरहन्छ।',
            )}
          </Notice>
        )}
      </Panel>
    </>
  );
}
