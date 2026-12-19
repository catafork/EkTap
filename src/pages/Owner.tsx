import { useState } from 'react';
import { ApiError, post, useApi } from '../api';
import { dateTime, day, km, rupees } from '../format';
import { card, outlinedButton, pageTitle } from '../ui';

type Operator = {
  id: string;
  name: string;
  pairingCode: string | null;
  split: { ownerPercent: number; driverPercent: number } | null;
  earnings: { todayPaisa: number; last7DaysPaisa: number; totalPaisa: number; unpaidPaisa: number };
  daily: { day: string; paisa: number }[];
  buses: { id: string; routeName: string; tripsToday: number; faresTodayPaisa: number }[];
  conductors: {
    id: string;
    name: string;
    busId: string;
    active: boolean;
    earnedPaisa: number;
    lastTripAt: string | null;
  }[];
  recentTrips: {
    id: string;
    busId: string;
    routeName: string;
    conductor: string;
    status: string;
    startedAt: string;
    distanceMetres: number | null;
    farePaisa: number | null;
  }[];
};

function Stat({ label, paisa, note }: { label: string; paisa: number; note?: string }) {
  return (
    <div className={card}>
      <p className="text-sm text-on-surface-variant">{label}</p>
      <p className="mt-1 text-3xl font-medium tabular-nums">{rupees(paisa)}</p>
      {note && <p className="mt-1 text-xs text-on-surface-variant">{note}</p>}
    </div>
  );
}

/** Your share per day as bars, one hue, newest on the right. */
function EarningsChart({ daily }: { daily: Operator['daily'] }) {
  const max = Math.max(...daily.map((entry) => entry.paisa), 0);
  return (
    <section className={card}>
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-lg font-medium">Your share, last {daily.length} days</h3>
        {max > 0 && <span className="text-sm text-on-surface-variant">Best day {rupees(max)}</span>}
      </div>
      <div
        className="mt-6 flex h-44 items-end gap-[2px] border-b border-outline-variant"
        aria-hidden="true"
      >
        {daily.map((entry) => (
          <div key={entry.day} className="group relative flex h-full flex-1 items-end">
            <div
              className="w-full rounded-t-[4px] bg-primary transition group-hover:brightness-125"
              style={{ height: max === 0 ? 0 : `${(entry.paisa / max) * 100}%` }}
            />
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-on-surface px-3 py-1.5 text-xs text-surface shadow-lg group-hover:block">
              {day(`${entry.day}T12:00:00+05:45`)}: {rupees(entry.paisa)}
            </div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-on-surface-variant" aria-hidden="true">
        <span>{day(`${daily[0].day}T12:00:00+05:45`)}</span>
        <span>Today</span>
      </div>
      <table className="sr-only">
        <caption>Your share per day</caption>
        <tbody>
          {daily.map((entry) => (
            <tr key={entry.day}>
              <th scope="row">{entry.day}</th>
              <td>{rupees(entry.paisa)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Conductors({
  conductors,
  onChange,
}: {
  conductors: Operator['conductors'];
  onChange: () => Promise<void>;
}) {
  const [message, setMessage] = useState('');

  async function revoke(id: string, name: string) {
    if (
      !window.confirm(
        `Sign ${name}'s phone out? It will stop taking fares until it is paired again.`,
      )
    ) {
      return;
    }
    setMessage('');
    try {
      await post(`/owner/devices/${id}/revoke`, {});
      await onChange();
    } catch (error) {
      setMessage(
        error instanceof ApiError
          ? 'Could not sign that phone out.'
          : 'Could not reach the server.',
      );
    }
  }

  return (
    <section className={card}>
      <h3 className="text-lg font-medium">Conductor phones</h3>
      {conductors.length === 0 ? (
        <p className="mt-4 text-on-surface-variant">
          No phones yet. A conductor signs in on the EkTap app with your code.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-outline-variant/60">
          {conductors.map((conductor) => (
            <li
              key={conductor.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span>
                <span className="flex items-center gap-2 font-medium">
                  {conductor.name}
                  <span
                    className={`rounded-md px-2 py-0.5 text-xs ${
                      conductor.active
                        ? 'bg-success-container text-success'
                        : 'bg-surface-container-high text-on-surface-variant'
                    }`}
                  >
                    {conductor.active ? 'Active' : 'Signed out'}
                  </span>
                </span>
                <span className="block text-sm text-on-surface-variant">
                  {conductor.busId} · earned {rupees(conductor.earnedPaisa)}
                  {conductor.lastTripAt && ` · last fare ${dateTime(conductor.lastTripAt)}`}
                </span>
              </span>
              {conductor.active && (
                <button
                  type="button"
                  onClick={() => void revoke(conductor.id, conductor.name)}
                  className={outlinedButton}
                >
                  Sign out phone
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="text-sm text-error">
        {message}
      </p>
    </section>
  );
}

const TRIP_STATUS: Record<string, string> = {
  OPEN: 'On board',
  CLOSED: 'Completed',
  AUTO_CLOSED: 'No tap-off',
  DISPUTED: 'Under review',
};

function OperatorView({ operator, reload }: { operator: Operator; reload: () => Promise<void> }) {
  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-normal">{operator.name}</h2>
          {operator.split && (
            <p className="text-on-surface-variant">
              You keep {operator.split.ownerPercent}% of each fare, the driver{' '}
              {operator.split.driverPercent}%.
            </p>
          )}
        </div>
        {operator.pairingCode && (
          <div className="rounded-2xl bg-primary-container px-5 py-3 text-on-primary-container">
            <p className="text-xs">Conductor sign-in code</p>
            <p className="font-mono text-2xl font-medium tracking-widest">{operator.pairingCode}</p>
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Today" paisa={operator.earnings.todayPaisa} />
        <Stat label="Last 7 days" paisa={operator.earnings.last7DaysPaisa} />
        <Stat label="All time" paisa={operator.earnings.totalPaisa} />
        <Stat
          label="Not paid out yet"
          paisa={operator.earnings.unpaidPaisa}
          note="Your share still with EkTap"
        />
      </div>

      <EarningsChart daily={operator.daily} />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={card}>
          <h3 className="text-lg font-medium">Buses today</h3>
          <table className="mt-4 w-full text-left">
            <thead>
              <tr className="border-b border-outline-variant text-sm text-on-surface-variant">
                <th scope="col" className="py-2 font-medium">
                  Bus
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Rides
                </th>
                <th scope="col" className="py-2 text-right font-medium">
                  Fares
                </th>
              </tr>
            </thead>
            <tbody>
              {operator.buses.map((bus) => (
                <tr key={bus.id} className="border-b border-outline-variant/50 last:border-0">
                  <td className="py-3">
                    <span className="block font-medium">{bus.id}</span>
                    <span className="block text-sm text-on-surface-variant">{bus.routeName}</span>
                  </td>
                  <td className="py-3 text-right tabular-nums">{bus.tripsToday}</td>
                  <td className="py-3 text-right font-medium tabular-nums">
                    {rupees(bus.faresTodayPaisa)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <Conductors conductors={operator.conductors} onChange={reload} />
      </div>

      <section className={card}>
        <h3 className="text-lg font-medium">Recent rides</h3>
        {operator.recentTrips.length === 0 ? (
          <p className="mt-4 text-on-surface-variant">No rides yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-outline-variant text-on-surface-variant">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    When
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Bus
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Conductor
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Distance
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Status
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Fare
                  </th>
                </tr>
              </thead>
              <tbody>
                {operator.recentTrips.map((trip) => (
                  <tr key={trip.id} className="border-b border-outline-variant/50 last:border-0">
                    <td className="py-2.5 pr-4 whitespace-nowrap">{dateTime(trip.startedAt)}</td>
                    <td className="py-2.5 pr-4">{trip.busId}</td>
                    <td className="py-2.5 pr-4">{trip.conductor}</td>
                    <td className="py-2.5 pr-4 tabular-nums">{km(trip.distanceMetres)}</td>
                    <td className="py-2.5 pr-4">{TRIP_STATUS[trip.status] ?? trip.status}</td>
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
    </section>
  );
}

export function Owner() {
  const { data, failed, reload } = useApi<{ operators: Operator[] }>('/owner');

  if (data === null) {
    return failed ? (
      <p role="alert">Could not load your buses. Check your connection and reload.</p>
    ) : (
      <p className="text-on-surface-variant">Loading…</p>
    );
  }

  return (
    <div className="space-y-10">
      <div>
        <h1 className={pageTitle}>Your buses</h1>
        <p className="mt-1 text-on-surface-variant">
          What your buses earned, and the conductor phones taking fares for you.
        </p>
      </div>
      {data.operators.length === 0 ? (
        <p className={`${card} text-on-surface-variant`}>
          No bus company is set up for this account yet. EkTap’s admin adds your company and buses.
        </p>
      ) : (
        data.operators.map((operator) => (
          <OperatorView key={operator.id} operator={operator} reload={reload} />
        ))
      )}
    </div>
  );
}
