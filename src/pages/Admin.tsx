import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { TIERS } from '../../shared/cardRecord';
import { api, ApiError, post, useApi } from '../api';
import { cardNumber, rupees, tierName } from '../format';
import {
  card,
  compactField,
  field,
  filledButton,
  outlinedButton,
  pageTitle,
  tonalButton,
} from '../ui';

type Company = {
  id: string;
  name: string;
  isDemo: boolean;
  ownerEmail: string | null;
  pairingCode: string | null;
  ownerPercent: number | null;
  driverPercent: number | null;
  earnedPaisa: number;
  unpaidPaisa: number;
  buses: { id: string; routeName: string; kind: string }[];
};

type Overview = {
  totals: {
    cardBalancesPaisa: number;
    ridesToday: number;
    faresTodayPaisa: number;
    activePhones: number;
  };
  companies: Company[];
  routes: { id: string; name: string }[];
  cards: {
    id: string;
    number: string;
    tier: string;
    blocked: boolean;
    balancePaisa: number;
    holderEmail: string | null;
  }[];
};

const ERRORS: Record<string, string> = {
  NO_SUCH_USER: 'No account has that email. The owner signs up on this website first.',
  BUS_EXISTS: 'A bus with that number plate is already registered.',
  CARD_EXISTS: 'A card with that number is already issued.',
  BAD_PERCENT: 'The owner’s share is a whole number from 0 to 100.',
  BAD_REQUEST: 'Check the details and try again.',
};

function errorText(error: unknown): string {
  return error instanceof ApiError
    ? (ERRORS[error.code] ?? 'Something went wrong. Try again.')
    : 'Could not reach the server.';
}

/** Runs one change, shows its error if it fails, and reloads the page's data when it succeeds. */
function useAction(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(action: () => Promise<unknown>, done?: string): Promise<boolean> {
    setBusy(true);
    setMessage('');
    try {
      await action();
      await reload();
      setMessage(done ?? '');
      return true;
    } catch (error) {
      setMessage(errorText(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, run };
}

function patch(path: string, body: unknown) {
  return api(path, { method: 'PATCH', body: JSON.stringify(body) });
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={card}>
      <p className="text-sm text-on-surface-variant">{label}</p>
      <p className="mt-1 text-3xl font-medium tabular-nums">{value}</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-on-surface-variant">{label}</span>
      {children}
    </label>
  );
}

function CompanyCard({
  company,
  routes,
  reload,
}: {
  company: Company;
  routes: Overview['routes'];
  reload: () => Promise<void>;
}) {
  const { busy, message, run } = useAction(reload);
  const [percent, setPercent] = useState(String(company.ownerPercent ?? ''));
  const [plate, setPlate] = useState('');
  const [routeId, setRouteId] = useState(routes[0]?.id ?? '');

  function saveSplit(event: FormEvent) {
    event.preventDefault();
    void run(
      () => patch(`/admin/operators/${company.id}`, { ownerPercent: Number(percent) }),
      'Split saved.',
    );
  }

  async function addBus(event: FormEvent) {
    event.preventDefault();
    if (
      await run(
        () => post(`/admin/operators/${company.id}/buses`, { plate, routeId }),
        'Bus added.',
      )
    ) {
      setPlate('');
    }
  }

  function newCode() {
    if (
      window.confirm(
        `Give ${company.name} a new conductor code? The old one stops working for new phones.`,
      )
    ) {
      void run(
        () => patch(`/admin/operators/${company.id}`, { newPairingCode: true }),
        'New code issued.',
      );
    }
  }

  return (
    <section className={`${card} space-y-5`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="flex items-center gap-2 text-xl font-medium">
            {company.name}
            {company.isDemo && (
              <span className="rounded-md bg-surface-container-high px-2 py-0.5 text-xs font-normal text-on-surface-variant">
                Demo
              </span>
            )}
          </h3>
          <p className="text-on-surface-variant">{company.ownerEmail ?? 'Owner email unknown'}</p>
        </div>
        <div className="text-right">
          <p className="text-sm text-on-surface-variant">Owner’s share earned</p>
          <p className="text-2xl font-medium tabular-nums">{rupees(company.earnedPaisa)}</p>
          <p className="text-xs text-on-surface-variant">
            {rupees(company.unpaidPaisa)} not paid out
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <span className="rounded-2xl bg-primary-container px-4 py-2 text-on-primary-container">
          <span className="block text-xs">Conductor code</span>
          <span className="font-mono text-xl font-medium tracking-widest">
            {company.pairingCode ?? 'None'}
          </span>
        </span>
        <button type="button" disabled={busy} onClick={newCode} className={outlinedButton}>
          New code
        </button>
        <form onSubmit={saveSplit} className="ml-auto flex items-end gap-2">
          <Field label="Owner’s share %">
            <input
              type="number"
              min={0}
              max={100}
              required
              value={percent}
              onChange={(event) => setPercent(event.target.value)}
              className={`${compactField} w-24`}
            />
          </Field>
          <button type="submit" disabled={busy} className={tonalButton}>
            Save
          </button>
        </form>
      </div>

      <div>
        <p className="text-sm font-medium text-on-surface-variant">Buses</p>
        <ul className="mt-2 flex flex-wrap gap-2">
          {company.buses.length === 0 && <li className="text-on-surface-variant">None yet.</li>}
          {company.buses.map((bus) => (
            <li key={bus.id} className="rounded-lg bg-surface-container-high px-3 py-1.5 text-sm">
              <span className="font-medium">{bus.id}</span>{' '}
              <span className="text-on-surface-variant">· {bus.routeName}</span>
            </li>
          ))}
        </ul>
      </div>

      <form onSubmit={addBus} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Number plate">
          <input
            required
            placeholder="e.g. Ba 2 Kha 4567"
            value={plate}
            onChange={(event) => setPlate(event.target.value)}
            className={compactField}
          />
        </Field>
        <Field label="Route">
          <select
            required
            value={routeId}
            onChange={(event) => setRouteId(event.target.value)}
            className={compactField}
          >
            {routes.map((route) => (
              <option key={route.id} value={route.id}>
                {route.name}
              </option>
            ))}
          </select>
        </Field>
        <button type="submit" disabled={busy} className={filledButton}>
          Add bus
        </button>
      </form>
      <p role="status" className="text-sm text-on-surface-variant">
        {message}
      </p>
    </section>
  );
}

function NewCompany({ reload }: { reload: () => Promise<void> }) {
  const { busy, message, run } = useAction(reload);
  const [ownerEmail, setOwnerEmail] = useState('');
  const [name, setName] = useState('');
  const [percent, setPercent] = useState('70');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await run(
      () => post('/admin/operators', { ownerEmail, name, ownerPercent: Number(percent) }),
      `${name} is set up. Its owner can now open the Owner page.`,
    );
    if (ok) {
      setOwnerEmail('');
      setName('');
    }
  }

  return (
    <form onSubmit={submit} className={`${card} space-y-4`}>
      <div>
        <h3 className="text-xl font-medium">Add a bus company</h3>
        <p className="text-on-surface-variant">
          The owner creates an account on this website first. Their account becomes an owner
          account.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr]">
        <Field label="Owner’s email">
          <input
            type="email"
            required
            value={ownerEmail}
            onChange={(event) => setOwnerEmail(event.target.value)}
            className={field}
          />
        </Field>
        <Field label="Company name">
          <input
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={field}
          />
        </Field>
        <Field label="Owner’s share %">
          <input
            type="number"
            min={0}
            max={100}
            required
            value={percent}
            onChange={(event) => setPercent(event.target.value)}
            className={field}
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm text-on-surface-variant">
          {message}
        </p>
        <button type="submit" disabled={busy} className={filledButton}>
          Add company
        </button>
      </div>
    </form>
  );
}

function Cards({ cards, reload }: { cards: Overview['cards']; reload: () => Promise<void> }) {
  const { busy, message, run } = useAction(reload);
  const [number, setNumber] = useState('');
  const [tier, setTier] = useState<string>('REGULAR');

  async function issue(event: FormEvent) {
    event.preventDefault();
    if (await run(() => post('/admin/cards', { number, tier }), 'Card issued.')) setNumber('');
  }

  return (
    <section className={`${card} space-y-5`}>
      <h2 className="text-2xl font-normal">Cards</h2>
      <form onSubmit={issue} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Field label="Card number (tap it on the conductor app to see it)">
          <input
            required
            placeholder="e.g. 04A1 B2C3 D4E5 F6"
            value={number}
            onChange={(event) => setNumber(event.target.value)}
            className={`${compactField} font-mono uppercase placeholder:normal-case`}
          />
        </Field>
        <Field label="Type">
          <select
            value={tier}
            onChange={(event) => setTier(event.target.value)}
            className={compactField}
          >
            {TIERS.map((value) => (
              <option key={value} value={value}>
                {tierName(value)}
              </option>
            ))}
          </select>
        </Field>
        <button type="submit" disabled={busy} className={filledButton}>
          Issue card
        </button>
      </form>
      <p role="status" className="text-sm text-on-surface-variant">
        {message}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-outline-variant text-on-surface-variant">
              <th scope="col" className="py-2 pr-4 font-medium">
                Card
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Type
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">
                Passenger
              </th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">
                Balance
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {cards.map((row) => (
              <tr key={row.id} className="border-b border-outline-variant/50 last:border-0">
                <td className="py-2.5 pr-4 font-mono whitespace-nowrap">
                  {cardNumber(row.number)}
                </td>
                <td className="py-2.5 pr-4">{tierName(row.tier)}</td>
                <td className="py-2.5 pr-4 text-on-surface-variant">
                  {row.holderEmail ?? 'Not linked'}
                </td>
                <td className="py-2.5 pr-4 text-right font-medium tabular-nums">
                  {rupees(row.balancePaisa)}
                </td>
                <td className="py-2.5 text-right">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(() => patch(`/admin/cards/${row.id}`, { blocked: !row.blocked }))
                    }
                    className={`${outlinedButton} h-8 px-4 ${row.blocked ? 'text-error' : ''}`}
                  >
                    {row.blocked ? 'Blocked · Unblock' : 'Block'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function Admin() {
  const { data, failed, reload } = useApi<Overview>('/admin');

  if (data === null) {
    return failed ? (
      <p role="alert">Could not load the admin console. Check your connection and reload.</p>
    ) : (
      <p className="text-on-surface-variant">Loading…</p>
    );
  }

  return (
    <div className="space-y-10">
      <div>
        <h1 className={pageTitle}>Admin</h1>
        <p className="mt-1 text-on-surface-variant">
          Bus companies, their buses, and passenger cards.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Money on cards" value={rupees(data.totals.cardBalancesPaisa)} />
        <Stat label="Rides today" value={String(data.totals.ridesToday)} />
        <Stat label="Fares today" value={rupees(data.totals.faresTodayPaisa)} />
        <Stat label="Conductor phones on" value={String(data.totals.activePhones)} />
      </div>

      <section className="space-y-4">
        <h2 className="text-2xl font-normal">Bus companies</h2>
        {data.companies.map((company) => (
          <CompanyCard key={company.id} company={company} routes={data.routes} reload={reload} />
        ))}
        <NewCompany reload={reload} />
      </section>

      <Cards cards={data.cards} reload={reload} />
    </div>
  );
}
