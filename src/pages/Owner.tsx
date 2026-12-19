import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type {
  OwnerDriver,
  OwnerOperator,
  OwnerPhone,
  OwnerRoute,
  OwnerSummary,
  OwnerVehicle,
  Page,
  TripRecord,
  VehicleKind,
} from '../../shared/api';
import { addDays, nepalDay } from '../../shared/nepalTime';
import { api, listOf, post, useAction, useLoad } from '../api';
import { dateTime, day, km, rupees } from '../format';
import { card, compactField, filledButton, outlinedButton, pageTitle } from '../ui';

const CHART_DAYS = 14;
const RECENT_TRIPS = 25;

async function loadOwner() {
  const today = nepalDay(new Date());
  const [operators, summary, todays, vehicles, drivers, phones, routes, trips] = await Promise.all([
    listOf<OwnerOperator>('/owner/operators'),
    api<OwnerSummary>(`/owner/summary?from=${addDays(today, 1 - CHART_DAYS)}&to=${today}`),
    api<OwnerSummary>(`/owner/summary?from=${today}&to=${today}`),
    listOf<OwnerVehicle>('/owner/vehicles'),
    listOf<OwnerDriver>('/owner/drivers'),
    listOf<OwnerPhone>('/owner/phones'),
    listOf<OwnerRoute>('/owner/routes'),
    api<Page<TripRecord>>(`/owner/trips?limit=${RECENT_TRIPS}`),
  ]);
  return { operators, summary, todays, vehicles, drivers, phones, routes, trips: trips.items };
}

type OwnerData = Awaited<ReturnType<typeof loadOwner>>;
type Reload = () => Promise<void>;

function Stat({ label, paisa, note }: { label: string; paisa: number; note?: string }) {
  return (
    <div className={card}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-3xl font-medium tabular-nums">{rupees(paisa)}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

/** Your share per day as bars, one hue, newest on the right. */
function EarningsChart({ daily }: { daily: OwnerSummary['byDay'] }) {
  const max = Math.max(...daily.map((entry) => entry.ownerPaisa), 0);
  return (
    <section className={card}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-lg font-medium">Your share, last {daily.length} days</h2>
        {max > 0 && <span className="text-sm text-muted-foreground">Best day {rupees(max)}</span>}
      </div>
      <div className="mt-6 flex h-44 items-end gap-[2px] border-b border-border" aria-hidden="true">
        {daily.map((entry) => (
          <div key={entry.day} className="group relative flex h-full flex-1 items-end">
            <div
              className="w-full rounded-t-[4px] bg-primary transition group-hover:brightness-125"
              style={{ height: max === 0 ? 0 : `${(entry.ownerPaisa / max) * 100}%` }}
            />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-foreground px-3 py-1.5 text-xs text-background shadow-lg group-hover:block">
              {day(`${entry.day}T12:00:00+05:45`)}: {rupees(entry.ownerPaisa)}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
        <span>{day(`${daily[0].day}T12:00:00+05:45`)}</span>
        <span>Today</span>
      </div>
      <table className="sr-only">
        <caption>Your share per day</caption>
        <tbody>
          {daily.map((entry) => (
            <tr key={entry.day}>
              <th scope="row">{entry.day}</th>
              <td>{rupees(entry.ownerPaisa)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Badge({ good, children }: { good: boolean; children: ReactNode }) {
  return (
    <span
      className={`rounded-md px-2 py-0.5 text-xs ${
        good ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'
      }`}
    >
      {children}
    </span>
  );
}

/** Which of the owner's operators a new driver or vehicle is for. Most owners have one. */
function OperatorChoice({
  operators,
  value,
  onChange,
}: {
  operators: OwnerOperator[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (operators.length < 2) return null;
  return (
    <select
      aria-label="Company"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={compactField}
    >
      {operators.map((operator) => (
        <option key={operator.id} value={operator.id}>
          {operator.name}
        </option>
      ))}
    </select>
  );
}

function Buses({ data, reload }: { data: OwnerData; reload: Reload }) {
  const { operators, vehicles, routes, todays } = data;
  const { busy, message, run } = useAction(reload);
  const [plate, setPlate] = useState('');
  const [kind, setKind] = useState<VehicleKind>('BUS');
  const [routeId, setRouteId] = useState(routes[0]?.id ?? '');
  const [operatorId, setOperatorId] = useState(operators[0].id);

  async function add(event: FormEvent) {
    event.preventDefault();
    const vehicle = { operatorId, plate, kind, routeId };
    if (await run(() => post('/owner/vehicles', vehicle), 'Added.')) setPlate('');
  }

  function retire({ id, plate: name }: OwnerVehicle) {
    if (window.confirm(`Retire ${name}? No phone can start a shift on it any more.`)) {
      void run(() => post(`/owner/vehicles/${id}/retire`));
    }
  }

  return (
    <section className={`${card} space-y-4`}>
      <h2 className="text-lg font-medium">Buses today</h2>
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-border text-sm text-muted-foreground">
            <th scope="col" className="py-2 font-medium">
              Bus
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Rides
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Fares
            </th>
            <th scope="col">
              <span className="sr-only">Retire</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {vehicles
            .filter((vehicle) => vehicle.status === 'ACTIVE')
            .map((vehicle) => {
              const figures = todays.byVehicle.find((row) => row.id === vehicle.id);
              return (
                <tr key={vehicle.id} className="border-b border-border/50 last:border-0">
                  <td className="py-3">
                    <span className="block font-medium">{vehicle.plate}</span>
                    <span className="block text-sm text-muted-foreground">{vehicle.routeName}</span>
                  </td>
                  <td className="py-3 text-right tabular-nums">{figures?.trips ?? 0}</td>
                  <td className="py-3 text-right font-medium tabular-nums">
                    {rupees(figures?.earningsPaisa ?? 0)}
                  </td>
                  <td className="py-3 pl-3 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => retire(vehicle)}
                      className={`${outlinedButton} h-8 px-3`}
                    >
                      Retire
                    </button>
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
      <form onSubmit={add} className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <OperatorChoice operators={operators} value={operatorId} onChange={setOperatorId} />
        <input
          required
          aria-label="Number plate"
          placeholder="Plate, e.g. Ba 2 Kha 4567"
          value={plate}
          onChange={(event) => setPlate(event.target.value)}
          className={compactField}
        />
        <select
          aria-label="Kind"
          value={kind}
          onChange={(event) => setKind(event.target.value as VehicleKind)}
          className={`${compactField} sm:w-32`}
        >
          <option value="BUS">Bus</option>
          <option value="TEMPO">Tempo</option>
        </select>
        <select
          required
          aria-label="Route"
          value={routeId}
          onChange={(event) => setRouteId(event.target.value)}
          className={`${compactField} sm:w-auto sm:flex-1`}
        >
          {routes.map((route) => (
            <option key={route.id} value={route.id}>
              {route.name}
            </option>
          ))}
        </select>
        <button type="submit" disabled={busy} className={filledButton}>
          Add bus
        </button>
      </form>
      <p role="status" className="text-sm text-muted-foreground">
        {message}
      </p>
    </section>
  );
}

function Drivers({ data, reload }: { data: OwnerData; reload: Reload }) {
  const { operators, drivers } = data;
  const { busy, message, run } = useAction(reload);
  const [name, setName] = useState('');
  const [operatorId, setOperatorId] = useState(operators[0].id);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (await run(() => post('/owner/drivers', { operatorId, name }), 'Added.')) setName('');
  }

  function newCode(driver: OwnerDriver) {
    if (window.confirm(`Give ${driver.name} a new code? The old one stops working.`)) {
      void run(() => post(`/owner/drivers/${driver.id}/new-code`));
    }
  }

  function disable(driver: OwnerDriver) {
    if (window.confirm(`Disable ${driver.name}? Their code stops working for good.`)) {
      void run(() => post(`/owner/drivers/${driver.id}/disable`));
    }
  }

  return (
    <section className={`${card} space-y-4`}>
      <div>
        <h2 className="text-lg font-medium">Drivers and their sign-in codes</h2>
        <p className="text-sm text-muted-foreground">
          A driver or conductor types their own code into the EkTap Conductor app.
        </p>
      </div>
      <ul className="divide-y divide-border/60">
        {drivers.map((driver) => (
          <li key={driver.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <span className="block font-medium">{driver.name}</span>
              {driver.status === 'ACTIVE' ? (
                <span className="font-mono text-lg tracking-widest">{driver.code}</span>
              ) : (
                <Badge good={false}>Disabled</Badge>
              )}
            </span>
            {driver.status === 'ACTIVE' && (
              <span className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => newCode(driver)}
                  className={`${outlinedButton} h-8 px-3`}
                >
                  New code
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => disable(driver)}
                  className={`${outlinedButton} h-8 px-3`}
                >
                  Disable
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-col gap-3 sm:flex-row">
        <OperatorChoice operators={operators} value={operatorId} onChange={setOperatorId} />
        <input
          required
          aria-label="Driver’s name"
          placeholder="Driver’s name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className={compactField}
        />
        <button type="submit" disabled={busy} className={filledButton}>
          Add driver
        </button>
      </form>
      <p role="status" className="text-sm text-muted-foreground">
        {message}
      </p>
    </section>
  );
}

function Phones({ phones, reload }: { phones: OwnerPhone[]; reload: Reload }) {
  const { busy, message, run } = useAction(reload);

  function revoke({ id, driver }: OwnerPhone) {
    if (
      window.confirm(
        `Sign ${driver.name}'s phone out? It will stop taking fares until it is paired again.`,
      )
    ) {
      void run(() => post(`/owner/phones/${id}/revoke`));
    }
  }

  return (
    <section className={card}>
      <h2 className="text-lg font-medium">Conductor phones</h2>
      {phones.length === 0 ? (
        <p className="mt-4 text-muted-foreground">
          No phones yet. A driver signs in on the EkTap Conductor app with their code.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-border/60">
          {phones.map((phone) => (
            <li key={phone.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span>
                <span className="flex items-center gap-2 font-medium">
                  {phone.driver.name}
                  <Badge good={phone.status === 'ACTIVE'}>
                    {phone.status === 'ACTIVE' ? 'Active' : 'Signed out'}
                  </Badge>
                </span>
                <span className="block text-sm text-muted-foreground">
                  {phone.vehicle.plate} ·{' '}
                  {phone.lastSyncAt === null
                    ? 'has not synced yet'
                    : `last synced ${dateTime(phone.lastSyncAt)}`}
                </span>
              </span>
              {phone.status === 'ACTIVE' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => revoke(phone)}
                  className={outlinedButton}
                >
                  Sign out phone
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="text-sm text-destructive">
        {message}
      </p>
    </section>
  );
}

const TRIP_STATUS: Record<TripRecord['status'], string> = {
  OPEN: 'On board',
  CLOSED: 'Completed',
  AUTO_CLOSED: 'No tap-off',
  DISPUTED: 'Under review',
};

function RecentRides({ trips }: { trips: TripRecord[] }) {
  return (
    <section className={card}>
      <h2 className="text-lg font-medium">Recent rides</h2>
      {trips.length === 0 ? (
        <p className="mt-4 text-muted-foreground">No rides yet.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                {['When', 'Bus', 'Driver', 'Distance', 'Status'].map((heading) => (
                  <th key={heading} scope="col" className="py-2 pr-4 font-medium">
                    {heading}
                  </th>
                ))}
                <th scope="col" className="py-2 text-right font-medium">
                  Fare
                </th>
              </tr>
            </thead>
            <tbody>
              {trips.map((trip) => (
                <tr key={trip.id} className="border-b border-border/50 last:border-0">
                  <td className="py-2.5 pr-4 whitespace-nowrap">{dateTime(trip.startedAt)}</td>
                  <td className="py-2.5 pr-4">{trip.vehicle.plate}</td>
                  <td className="py-2.5 pr-4">{trip.driver.name}</td>
                  <td className="py-2.5 pr-4 tabular-nums">{km(trip.distanceMetres)}</td>
                  <td className="py-2.5 pr-4">{TRIP_STATUS[trip.status]}</td>
                  <td className="py-2.5 text-right font-medium tabular-nums">
                    {trip.farePaisa === null ? '—' : rupees(trip.farePaisa)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function Owner() {
  const { data, failed, reload } = useLoad(loadOwner);

  if (data === null) {
    return failed ? (
      <p role="alert">Could not load your buses. Check your connection and reload.</p>
    ) : (
      <p className="text-muted-foreground">Loading…</p>
    );
  }

  const { operators, summary, todays } = data;
  const lastWeek = summary.byDay.slice(-7).reduce((sum, entry) => sum + entry.ownerPaisa, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className={pageTitle}>Your buses</h1>
        <p className="mt-1 text-muted-foreground">
          What your buses earned, and the conductor phones taking fares for you.
        </p>
      </div>
      {operators.length === 0 ? (
        <p className={`${card} text-muted-foreground`}>
          No bus company is set up for this account yet. EkTap’s admin adds your company. Then you add
          your buses and drivers here.
        </p>
      ) : (
        <>
          {operators.map((operator) => (
            <p key={operator.id} className="text-muted-foreground">
              <span className="font-medium text-foreground">{operator.name}</span>: you keep{' '}
              {operator.ownerPercent}% of each fare, the driver {100 - operator.ownerPercent}%.
              {operator.status === 'PENDING' &&
                ' Waiting for EkTap’s approval: drivers cannot start a shift yet.'}
            </p>
          ))}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Your share today" paisa={todays.totals.ownerPaisa} />
            <Stat label="Last 7 days" paisa={lastWeek} />
            <Stat label={`Last ${CHART_DAYS} days`} paisa={summary.totals.ownerPaisa} />
            <Stat
              label="Drivers’ share"
              paisa={summary.totals.driverPaisa}
              note={`Last ${CHART_DAYS} days`}
            />
          </div>
          <EarningsChart daily={summary.byDay} />
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <Buses data={data} reload={reload} />
            <Drivers data={data} reload={reload} />
          </div>
          <Phones phones={data.phones} reload={reload} />
          <RecentRides trips={data.trips} />
        </>
      )}
    </div>
  );
}
