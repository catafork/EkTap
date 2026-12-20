import { useState } from 'react';
import type { OwnerVehicle, SplitRuleVersion } from '../../../shared/api';
import { listOf, useLoad } from '@/api';
import { Empty, Field, LoadFailed, Loading, PageHeader, Select } from '@/components/kit';
import { RideDemo } from '@/components/RideDemo';
import { DEMO_ROUTE_STOPS } from '@/demoRoute';
import { useLocale } from '@/i18n/lang';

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
      <PageHeader title={t('Live demo', 'प्रत्यक्ष नमुना')}>
        {t(
          'Drag one of your buses along its route and tap cards on and off. The fare follows the distance, and your split shares it out. No real card is charged.',
          'आफ्नो बसलाई रुटमा तान्नुहोस् र कार्ड ट्याप अन र अफ गर्नुहोस्। भाडा दूरीअनुसार बढ्छ, र तपाईंको बाँडफाँटले बाँड्छ। कुनै वास्तविक कार्डबाट रकम काटिँदैन।',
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
  const reversed = vehicle.routeName.startsWith(DEMO_ROUTE_STOPS[DEMO_ROUTE_STOPS.length - 1].name);
  return (
    <>
      {vehicles.length > 1 && (
        <div className="max-w-sm">
          <Field label={t('Bus', 'बस')}>
            <Select value={vehicle.id} onChange={(event) => onChoose(event.target.value)}>
              {vehicles.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.plate} · {one.routeName}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      <RideDemo
        key={vehicle.id}
        plate={vehicle.plate}
        reversed={reversed}
        ownerPercent={ownerPercentFor(vehicle, rules)}
      />
    </>
  );
}
