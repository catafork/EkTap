import { useState } from 'react';
import { Link } from 'react-router';
import { Download } from 'lucide-react';
import type { AdminOperator, ConcessionsResponse, ConcessionTrip } from '../../../shared/api';
import { nepalDay } from '../../../shared/nepalTime';
import { download, listOf, useAction, useApi, useList, useLoad, withQuery } from '@/api';
import { Button } from '@/components/Button';
import {
  Cell,
  Empty,
  Field,
  ListBody,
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
  TextInput,
} from '@/components/kit';
import { count, dateTime, km, monthOf, rupees, tierName } from '@/format';

type Filters = { from: string; to: string; operatorId: string; tier: string };

const loadOperators = () => listOf<AdminOperator>('/admin/operators');

function RowTrips({ filters }: { filters: Filters }) {
  const list = useList<ConcessionTrip>(withQuery('/admin/concessions/trips', filters));
  return (
    <ListBody list={list} empty="No trips.">
      {(trips) => (
        <Table head={['Began', 'Bus', 'Distance', 'Full fare', 'Discount', 'Paid']}>
          {trips.map((trip) => (
            <tr key={trip.tripId}>
              <Cell className="whitespace-nowrap">
                <Link to={`/admin/trips/${trip.tripId}`} className="text-primary hover:underline">
                  {dateTime(trip.startedAt)}
                </Link>
              </Cell>
              <Cell>
                <span className="md:block">
                  <Plate>{trip.plate}</Plate>
                </span>
                <span className="block text-xs text-muted-foreground">{trip.routeName}</span>
              </Cell>
              <Cell className="tabular-nums">{km(trip.distanceMetres)}</Cell>
              <Cell className="tabular-nums">{rupees(trip.fullFarePaisa)}</Cell>
              <Cell className="font-medium tabular-nums">{rupees(trip.discountPaisa)}</Cell>
              <Cell className="tabular-nums">{rupees(trip.farePaisa)}</Cell>
            </tr>
          ))}
        </Table>
      )}
    </ListBody>
  );
}

export function Concessions() {
  const thisMonth = nepalDay(new Date()).slice(0, 7);
  const [filters, setFilters] = useState<Filters>({
    from: thisMonth,
    to: thisMonth,
    operatorId: '',
    tier: '',
  });
  const set = (change: Partial<Filters>) => setFilters({ ...filters, ...change });
  const { data: operators } = useLoad(loadOperators);
  const { data, failed, reload } = useApi<ConcessionsResponse>(
    withQuery('/admin/concessions', filters),
  );
  const { busy, message, run } = useAction(async () => {});
  const [openRow, setOpenRow] = useState('');

  if (data === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  const trips = data.rows.reduce((sum, row) => sum + row.trips, 0);
  return (
    <>
      <PageHeader
        title={data.title}
        actions={
          <Button
            size="lg"
            disabled={busy || data.rows.length === 0}
            onClick={() =>
              void run(() =>
                download(
                  withQuery('/admin/concessions/csv', filters),
                  `ektap-concession-record-${filters.from}-to-${filters.to}.csv`,
                ),
              )
            }
          >
            <Download />
            Download CSV
          </Button>
        }
      >
        {data.note}
      </PageHeader>
      {message !== '' && <Notice tone="bad">{message}</Notice>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="From">
          <TextInput
            type="month"
            max={filters.to}
            value={filters.from}
            onChange={(event) => event.target.value && set({ from: event.target.value })}
          />
        </Field>
        <Field label="To">
          <TextInput
            type="month"
            min={filters.from}
            max={thisMonth}
            value={filters.to}
            onChange={(event) => event.target.value && set({ to: event.target.value })}
          />
        </Field>
        <Field label="Company">
          <Select value={filters.operatorId} onChange={(event) => set({ operatorId: event.target.value })}>
            <option value="">All</option>
            {operators?.map((operator) => (
              <option key={operator.id} value={operator.id}>
                {operator.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Type">
          <Select value={filters.tier} onChange={(event) => set({ tier: event.target.value })}>
            <option value="">Students and seniors</option>
            <option value="STUDENT">Students</option>
            <option value="SENIOR">Seniors</option>
          </Select>
        </Field>
      </div>
      <Stats>
        <Stat label="Discounts given" value={rupees(data.totalDiscountPaisa)} />
        <Stat label="On" value={count(trips, 'trip')} />
      </Stats>
      <Panel title="By month, company and type" hint="Open a row to see the trips behind it.">
        {data.rows.length === 0 ? (
          <Empty>No discounted trips in these months.</Empty>
        ) : (
          <Table head={['Month', 'Company', 'Type', 'Trips', 'Full fares', 'Discount', 'Paid', '']}>
            {data.rows.flatMap((row) => {
              const key = `${row.month} ${row.operator.id} ${row.tier}`;
              const isOpen = key === openRow;
              return [
                <tr key={key}>
                  <Cell className="whitespace-nowrap">{monthOf(row.month)}</Cell>
                  <Cell className="font-medium">{row.operator.name}</Cell>
                  <Cell>{tierName(row.tier)}</Cell>
                  <Cell className="tabular-nums">{row.trips}</Cell>
                  <Cell className="tabular-nums">{rupees(row.fullFarePaisa)}</Cell>
                  <Cell className="font-medium tabular-nums">{rupees(row.discountPaisa)}</Cell>
                  <Cell className="tabular-nums">{rupees(row.farePaisa)}</Cell>
                  <Cell className="text-right">
                    <Button
                      variant="ghost"
                      aria-expanded={isOpen}
                      onClick={() => setOpenRow(isOpen ? '' : key)}
                    >
                      {isOpen ? 'Hide' : 'Trips'}
                    </Button>
                  </Cell>
                </tr>,
                isOpen && (
                  <tr key={`${key} trips`}>
                    <td colSpan={8} className="bg-muted/40 p-4">
                      <RowTrips
                        filters={{
                          from: row.month,
                          to: row.month,
                          operatorId: row.operator.id,
                          tier: row.tier,
                        }}
                      />
                    </td>
                  </tr>
                ),
              ];
            })}
          </Table>
        )}
      </Panel>
    </>
  );
}
