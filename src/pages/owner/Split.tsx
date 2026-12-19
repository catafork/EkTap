import { useState } from 'react';
import { Plus } from 'lucide-react';
import type {
  LeaseComparison,
  LeaseComparisonResponse,
  OwnerOperator,
  OwnerVehicle,
  SplitRuleVersion,
} from '../../../shared/api';
import { nepalDay, nepalDayStart } from '../../../shared/nepalTime';
import { listOf, post, useApi, useList, useLoad } from '@/api';
import { Button } from '@/components/ui/button';
import {
  ActionDialog,
  Cell,
  Empty,
  Field,
  ListBody,
  PageHeader,
  Panel,
  Select,
  Table,
  TextInput,
  textOf,
} from '@/components/kit';
import { count, dateTime, paisaFrom, rupees } from '@/format';

async function loadChoices() {
  const [operators, vehicles] = await Promise.all([
    listOf<OwnerOperator>('/owner/operators'),
    listOf<OwnerVehicle>('/owner/vehicles'),
  ]);
  return { operators, vehicles: vehicles.filter((vehicle) => vehicle.status === 'ACTIVE') };
}

type Choices = Awaited<ReturnType<typeof loadChoices>>;

/** A new split: for a whole company, or for one bus ("vehicle:<id>"). */
function NewSplit({ choices, reload }: { choices: Choices; reload: () => Promise<void> }) {
  const { operators, vehicles } = choices;
  const [target, setTarget] = useState('');
  const [percent, setPercent] = useState(70);
  const [useDefault, setUseDefault] = useState(false);
  const vehicle = vehicles.find((row) => row.id === target);
  const followsDefault = useDefault && vehicle !== undefined;

  return (
    <ActionDialog
      trigger={
        <Button size="lg" disabled={operators.length === 0}>
          <Plus />
          New split
        </Button>
      }
      title="New split"
      description="It is for trips that begin from then on. Earlier trips keep the split they began with."
      submit="Save"
      onSubmit={async (form) => {
        const start = textOf(form, 'startsOn');
        await post('/owner/split-rules', {
          operatorId: vehicle?.operatorId ?? (target || operators[0].id),
          vehicleId: vehicle?.id ?? null,
          startsAt: start === '' ? undefined : nepalDayStart(start)?.toISOString(),
          ...(followsDefault
            ? { useOperatorDefault: true }
            : {
                ownerPercent: percent,
                driverPercent: 100 - percent,
                dailyFuelPaisa: paisaFrom(textOf(form, 'fuel') || '0'),
              }),
        });
        await reload();
      }}
    >
      <Field label="For">
        <Select value={target} onChange={(event) => setTarget(event.target.value)}>
          {operators.map((operator, index) => (
            <option key={operator.id} value={index === 0 ? '' : operator.id}>
              All buses of {operator.name}
            </option>
          ))}
          {vehicles.map((row) => (
            <option key={row.id} value={row.id}>
              Only {row.plate}
            </option>
          ))}
        </Select>
      </Field>
      {vehicle !== undefined && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={useDefault}
            onChange={(event) => setUseDefault(event.target.checked)}
            className="size-4 accent-primary"
          />
          Go back to the company’s split for this bus
        </label>
      )}
      {!followsDefault && (
        <>
          <Field label={`You ${percent}%, the driver ${100 - percent}%`}>
            <input
              type="range"
              min={0}
              max={100}
              value={percent}
              onChange={(event) => setPercent(Number(event.target.value))}
              className="w-full accent-primary"
            />
          </Field>
          <Field
            label="Fuel each day, in rupees"
            hint="Taken for you from each bus’s first fares of the day, before the split. 0 for none."
          >
            <TextInput name="fuel" type="number" min={0} step={1} defaultValue={0} />
          </Field>
        </>
      )}
      <Field label="Starts" hint="Leave empty to start now.">
        <TextInput name="startsOn" type="date" min={nepalDay(new Date(Date.now() + 86_400_000))} />
      </Field>
    </ActionDialog>
  );
}

function Comparison({ period }: { period: LeaseComparison }) {
  const { totals } = period;
  const better = totals.ektap.ownerPaisa - totals.lease.ownerPaisa;
  return (
    <Panel
      title={`Last ${period.days} days`}
      hint={
        period.vehicles.length === 0
          ? undefined
          : better >= 0
            ? `EkTap earned you ${rupees(better)} more than the lease would have.`
            : `The lease would have earned you ${rupees(-better)} more than EkTap.`
      }
    >
      {period.vehicles.length === 0 ? (
        <Empty>Set a daily lease on a bus to see the two side by side.</Empty>
      ) : (
        <Table head={['Bus', 'Days with fares', 'You: lease', 'You: EkTap', 'Driver: lease', 'Driver: EkTap']}>
          {period.vehicles.map((vehicle) => (
            <tr key={vehicle.id}>
              <Cell className="whitespace-nowrap">
                <span className="block font-medium">{vehicle.plate}</span>
                <span className="block text-xs text-muted-foreground">
                  {rupees(vehicle.dailyLeasePaisa)} a day
                </span>
              </Cell>
              <Cell>{count(vehicle.daysWithData, 'day')}</Cell>
              <Cell className="tabular-nums">{rupees(vehicle.lease.ownerPaisa)}</Cell>
              <Cell className="font-medium tabular-nums">{rupees(vehicle.ektap.ownerPaisa)}</Cell>
              <Cell className="tabular-nums">{rupees(vehicle.lease.driverPaisa)}</Cell>
              <Cell className="font-medium tabular-nums">{rupees(vehicle.ektap.driverPaisa)}</Cell>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

export function Split() {
  const { data: choices } = useLoad(loadChoices);
  const rules = useList<SplitRuleVersion>('/owner/split-rules');
  const { data: comparison } = useApi<LeaseComparisonResponse>('/owner/lease-comparison');
  const nameOf = new Map(choices?.operators.map((operator) => [operator.id, operator.name]));
  return (
    <>
      <PageHeader
        title="Split and lease"
        actions={choices && <NewSplit choices={choices} reload={rules.reload} />}
      >
        How each fare is shared between you and the driver, and how that compares with a daily lease.
      </PageHeader>
      <Panel title="Splits" hint="The latest first. An old one is never changed.">
        <ListBody list={rules} empty="None.">
          {(items) => (
            <Table head={['For', 'You', 'Driver', 'Fuel first', 'From']}>
              {items.map((rule) => (
                <tr key={rule.id}>
                  <Cell className="font-medium">
                    {rule.vehicle?.plate ?? `All of ${nameOf.get(rule.operatorId) ?? 'your buses'}`}
                  </Cell>
                  {rule.ownerPercent === null ? (
                    <Cell colSpan={3} className="text-muted-foreground">
                      The company’s split again
                    </Cell>
                  ) : (
                    <>
                      <Cell className="tabular-nums">{rule.ownerPercent}%</Cell>
                      <Cell className="tabular-nums">{rule.driverPercent}%</Cell>
                      <Cell className="tabular-nums">
                        {rule.dailyFuelPaisa === 0 ? '—' : `${rupees(rule.dailyFuelPaisa)} a day`}
                      </Cell>
                    </>
                  )}
                  <Cell className="whitespace-nowrap">
                    {/* An operator's first split starts in 2000: before any trip there is. */}
                    {rule.startsAt < '2001' ? 'The start' : dateTime(rule.startsAt)}
                  </Cell>
                </tr>
              ))}
            </Table>
          )}
        </ListBody>
      </Panel>
      {comparison?.periods.map((period) => <Comparison key={period.days} period={period} />)}
      <p className="text-sm text-muted-foreground">
        The comparison counts only days a bus took fares on. Under a lease the driver buys the fuel, and
        with EkTap you do.
      </p>
    </>
  );
}
