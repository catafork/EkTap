import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import type { ClearingResponse, TapType, TripDetail, TripRecord } from '../../../shared/api';
import { api, errorText, useApi } from '@/api';
import {
  Cell,
  Empty,
  LoadFailed,
  Loading,
  Notice,
  PageHeader,
  Panel,
  Stat,
  Stats,
  Table,
  Tag,
} from '@/components/kit';
import { RideLine } from '@/components/RideLine';
import { TripStatus, TripTable } from '@/components/trips';
import { cardNumber, dateTime, rupees, tierName } from '@/format';

/** How often the page asks for trips that were charged since it last asked. */
const REFRESH_MS = 8_000;
/** How many trips stay on the page. */
const KEPT = 100;

/** Trips as they are charged, the newest first. Asks the server only for what is new. */
export function Trips() {
  const [trips, setTrips] = useState<TripRecord[] | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let after: string | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let isGone = false;
    async function ask() {
      try {
        const path = after === null ? '/admin/clearing?limit=50' : `/admin/clearing?limit=100&after=${after}`;
        const { trips: fresh, nextAfter } = await api<ClearingResponse>(path);
        if (isGone) return;
        after = nextAfter;
        setProblem('');
        setTrips((shown) => {
          // A corrected trip is sent again, and takes the place of the old one.
          const ids = new Set(fresh.map((trip) => trip.id));
          return [...fresh, ...(shown ?? []).filter((trip) => !ids.has(trip.id))].slice(0, KEPT);
        });
      } catch (error) {
        if (!isGone) setProblem(errorText(error));
      }
      if (!isGone) timer = setTimeout(() => void ask(), REFRESH_MS);
    }
    void ask();
    return () => {
      isGone = true;
      clearTimeout(timer);
    };
  }, []);

  return (
    <>
      <PageHeader
        title="Live trips"
        actions={
          <Tag tone={problem === '' ? 'info' : 'warning'}>
            <span className={`size-1.5 rounded-full bg-current ${problem === '' ? 'animate-pulse' : ''}`} />
            {problem === '' ? 'Live' : 'Trying again'}
          </Tag>
        }
      >
        Every trip from every bus, the moment it is charged. Open one to see its taps and where the
        money went.
      </PageHeader>
      {problem !== '' && <Notice tone="warning">{problem}</Notice>}
      <Panel>
        {trips === null ? (
          <div className="h-40 animate-pulse rounded-xl bg-muted" />
        ) : trips.length === 0 ? (
          <Empty>No trips yet. They show up here by themselves.</Empty>
        ) : (
          <TripTable trips={trips} link={(id) => `/admin/trips/${id}`} />
        )}
      </Panel>
    </>
  );
}

const TAP: Record<TapType, string> = {
  ON: 'Tapped on',
  OFF: 'Tapped off',
  END: 'Driver ended the trip',
  CANCEL: 'Cancelled',
};

const ACCOUNT = {
  CARD_FLOAT: 'Card',
  OPERATOR_PAYABLE: 'Owner',
  DRIVER_PAYABLE: 'Driver',
};

export function TripPage() {
  const { id = '' } = useParams();
  const { data: trip, failed, reload } = useApi<TripDetail>(`/admin/trips/${encodeURIComponent(id)}`);
  if (trip === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  return (
    <>
      <Link
        to="/admin/trips"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Live trips
      </Link>
      <PageHeader title={trip.route.name} actions={<TripStatus status={trip.status} />}>
        {dateTime(trip.startedAt)}, {trip.vehicle.plate}, with {trip.driver.name} of {trip.operator.name}.
      </PageHeader>
      <Stats>
        <Stat
          label="Fare paid"
          value={trip.farePaisa === null ? '—' : rupees(trip.farePaisa)}
          note={
            (trip.discountPaisa ?? 0) > 0
              ? `${rupees(trip.discountPaisa ?? 0)} off ${rupees(trip.fullFarePaisa ?? 0)}`
              : undefined
          }
        />
        <Stat label="Ride" value={<RideLine metres={trip.distanceMetres} />} />
        <Stat
          label="Owner"
          value={trip.ownerPaisa === null ? '—' : rupees(trip.ownerPaisa)}
          note={
            trip.fuelPaisa > 0
              ? `${rupees(trip.fuelPaisa)} of fuel first, then ${trip.ownerPercent}%`
              : `${trip.ownerPercent}%`
          }
        />
        <Stat
          label="Driver"
          value={trip.driverPaisa === null ? '—' : rupees(trip.driverPaisa)}
          note={`${100 - trip.ownerPercent}%`}
        />
      </Stats>
      <Panel
        title="Taps"
        hint={
          <>
            Card{' '}
            <Link to={`/admin/cards/${trip.cardUid}`} className="font-mono text-primary hover:underline">
              {cardNumber(trip.cardUid)}
            </Link>
            , charged as {tierName(trip.tier)}.
          </>
        }
      >
        <Table head={['What', 'When', 'Reached the server', 'Odometer', 'Where']}>
          {trip.taps.map((tap) => (
            <tr key={tap.clientId}>
              <Cell className="font-medium">{TAP[tap.type]}</Cell>
              <Cell className="whitespace-nowrap">
                {dateTime(tap.tappedAt)} {tap.clockWrong && <Tag tone="warning">Clock wrong</Tag>}
              </Cell>
              <Cell className="whitespace-nowrap">
                {dateTime(tap.receivedAt)} {tap.needsReview && <Tag tone="warning">Signed-out phone</Tag>}
              </Cell>
              <Cell className="tabular-nums">{tap.odometerKm.toFixed(1)} km</Cell>
              <Cell>
                {tap.lat === null || tap.lng === null ? (
                  'Unknown'
                ) : (
                  <a
                    href={`https://www.openstreetmap.org/?mlat=${tap.lat}&mlon=${tap.lng}#map=15/${tap.lat}/${tap.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary hover:underline"
                  >
                    Map
                  </a>
                )}
              </Cell>
            </tr>
          ))}
        </Table>
      </Panel>
      <Panel title="Ledger" hint="Each entry adds up to zero. A correction never changes one: it adds another.">
        {trip.ledger.length === 0 ? (
          <Empty>Nothing was charged.</Empty>
        ) : (
          <div className="space-y-4">
            {trip.ledger.map((transaction) => (
              <div key={transaction.id}>
                <p className="mb-1 flex items-center gap-2 text-sm">
                  <Tag tone={transaction.kind === 'FARE' ? 'info' : 'warning'}>
                    {transaction.kind === 'FARE' ? 'Fare' : 'Taken back'}
                  </Tag>
                  <span className="text-muted-foreground">{dateTime(transaction.createdAt)}</span>
                </p>
                <Table head={['Account', 'Whose', 'Amount']}>
                  {transaction.entries.map((entry, index) => (
                    <tr key={index}>
                      <Cell>{ACCOUNT[entry.account]}</Cell>
                      <Cell className="break-all">{entry.holder}</Cell>
                      <Cell className="font-medium tabular-nums">
                        {entry.amountPaisa > 0 && '+'}
                        {rupees(entry.amountPaisa)}
                      </Cell>
                    </tr>
                  ))}
                </Table>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}
