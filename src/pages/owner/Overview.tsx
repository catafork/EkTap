import { useState } from 'react';
import { Link } from 'react-router';
import type { BriefingResponse, Figures, OwnerOperator, OwnerSummary } from '../../../shared/api';
import { addDays, nepalDay } from '../../../shared/nepalTime';
import { listOf, useApi, useLoad } from '@/api';
import { BarChart } from '@/components/BarChart';
import {
  Cell,
  Empty,
  LoadFailed,
  Loading,
  Notice,
  PageHeader,
  Panel,
  Plate,
  Select,
  Stat,
  Stats,
  Table,
} from '@/components/kit';
import { count, dateTime, dayOf, rupees } from '@/format';

const RANGES = [
  [1, 'Today'],
  [7, 'Last 7 days'],
  [14, 'Last 14 days'],
  [30, 'Last 30 days'],
  [90, 'Last 90 days'],
] as const;

const loadOperators = () => listOf<OwnerOperator>('/owner/operators');

function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

function Ranking({
  title,
  rows,
  isPlate = false,
}: {
  title: string;
  rows: ({ id: string; name: string } & Figures)[];
  /** The names are number plates. */
  isPlate?: boolean;
}) {
  return (
    <Panel title={title}>
      {rows.length === 0 ? (
        <Empty>No paid trips in these days.</Empty>
      ) : (
        <Table head={['', 'Trips', 'Fares', 'Your share']}>
          {rows.map((row) => (
            <tr key={row.id}>
              <Cell className="font-medium">{isPlate ? <Plate>{row.name}</Plate> : row.name}</Cell>
              <Cell className="tabular-nums">{row.trips}</Cell>
              <Cell className="tabular-nums">{rupees(row.earningsPaisa)}</Cell>
              <Cell className="font-medium tabular-nums">{rupees(row.ownerPaisa)}</Cell>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}

export function Overview() {
  const [days, setDays] = useState(14);
  const today = nepalDay(new Date());
  const {
    data: summary,
    failed,
    reload,
  } = useApi<OwnerSummary>(`/owner/summary?from=${addDays(today, 1 - days)}&to=${today}`);
  const { data: briefing } = useApi<BriefingResponse>(`/owner/briefing?date=${today}`);
  const { data: operators } = useLoad(loadOperators);

  if (summary === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  if (operators?.length === 0) {
    return (
      <>
        <PageHeader title="Overview" />
        <Notice>
          No bus company is set up for this account yet. EkTap’s admin adds it. Then you add your buses
          and drivers here.
        </Notice>
      </>
    );
  }
  const { totals } = summary;
  const isPending = operators?.filter((operator) => operator.status === 'PENDING') ?? [];
  return (
    <>
      <PageHeader
        title="Overview"
        actions={
          <Select
            aria-label="Days"
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="w-40"
          >
            {RANGES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        }
      />

      {isPending.map((operator) => (
        <Notice key={operator.id} tone="warning">
          {operator.name} is waiting for EkTap’s approval. You can add buses and drivers, but drivers
          cannot start a shift yet.
        </Notice>
      ))}
      {summary.silentPhones.map((phone) => (
        <Notice key={phone.id} tone="warning">
          <Link to="/owner/drivers" className="font-medium underline underline-offset-4">
            {phone.driver.name}’s phone
          </Link>{' '}
          on {phone.vehicle.plate} has been silent for {count(Math.round(phone.silentMinutes / 60), 'hour')}
          {phone.lastSyncAt !== null && `, since ${dateTime(phone.lastSyncAt)}`}.
          {phone.openTrips > 0 && ` ${count(phone.openTrips, 'passenger')} had not tapped out.`}
        </Notice>
      ))}

      {briefing !== null && (
        <p lang="ne" className="max-w-3xl text-xl leading-relaxed font-semibold text-balance sm:text-2xl sm:leading-relaxed">
          {briefing.text}
        </p>
      )}

      <Stats>
        <Stat
          label="Your share"
          value={rupees(totals.ownerPaisa)}
          note={`of ${rupees(totals.earningsPaisa)} in fares`}
        />
        <Stat label="Drivers’ share" value={rupees(totals.driverPaisa)} />
        <Stat
          label="Trips"
          value={totals.trips.toLocaleString('en-IN')}
          note={count(totals.riders, 'rider')}
        />
        <Stat
          label="Student and senior discounts"
          value={rupees(totals.discountPaisa)}
          note="Not part of the fares"
        />
      </Stats>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        {days > 1 && (
          <Panel title="Your share each day">
            <BarChart
              caption="Your share each day"
              format={rupees}
              bars={summary.byDay.map((entry) => ({
                key: entry.day,
                label: dayOf(entry.day),
                value: entry.ownerPaisa,
              }))}
            />
          </Panel>
        )}
        <Panel title="Trips by hour" hint="When people ride, all these days together.">
          <BarChart
            caption="Trips by hour"
            format={(trips) => count(trips, 'trip')}
            bars={summary.byHour.map((entry) => ({
              key: String(entry.hour),
              label: hourLabel(entry.hour),
              value: entry.trips,
            }))}
          />
        </Panel>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Ranking
          title="By bus"
          isPlate
          rows={summary.byVehicle.map(({ plate, ...row }) => ({ ...row, name: plate }))}
        />
        <Ranking title="By driver" rows={summary.byDriver} />
      </div>
    </>
  );
}
