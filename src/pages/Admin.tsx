import { useCallback, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type {
  AdminCard,
  AdminOperator,
  ClaimCodeResponse,
  ClearingResponse,
  Person,
} from '../../shared/api';
import { TIERS } from '../../shared/cardRecord';
import { rupeesToPaisa } from '../../shared/money';
import { api, listOf, post, ShownError, useAction, useLoad } from '../api';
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

async function loadAdmin() {
  const [clearing, operators] = await Promise.all([
    api<ClearingResponse>('/admin/clearing?limit=1'),
    listOf<AdminOperator>('/admin/operators'),
  ]);
  return { totals: clearing.totals, balanced: clearing.ledger.balanced, operators };
}

type AdminData = Awaited<ReturnType<typeof loadAdmin>>;
type Reload = () => Promise<void>;

/** Make someone an owner, by the email they signed up with. */
async function makeOwner(email: string): Promise<string> {
  const found = await listOf<Person>(`/admin/profiles?search=${encodeURIComponent(email)}`);
  const person = found.find((row) => row.email?.toLowerCase() === email.toLowerCase());
  if (person === undefined) {
    throw new ShownError('No account has that email. The owner signs up on this website first.');
  }
  if (person.role === 'ADMIN') throw new ShownError('That account is an admin.');
  if (person.role !== 'OWNER') {
    await api(`/admin/profiles/${person.id}`, 'PATCH', { role: 'OWNER' });
  }
  return person.id;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={card}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-3xl font-medium tabular-nums">{value}</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Status({ children }: { children: string }) {
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {children}
    </p>
  );
}

function CompanyCard({
  company,
  owedPaisa,
  reload,
}: {
  company: AdminOperator;
  owedPaisa: number;
  reload: Reload;
}) {
  const { busy, message, run } = useAction(reload);
  const [percent, setPercent] = useState(String(company.ownerPercent));

  function saveSplit(event: FormEvent) {
    event.preventDefault();
    void run(
      () => api(`/admin/operators/${company.id}`, 'PATCH', { ownerPercent: Number(percent) }),
      'Split saved, for trips from now on.',
    );
  }

  return (
    <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-xl font-medium">{company.name}</h3>
          <p className="text-muted-foreground">{company.ownerEmail ?? (company.ownerId === null ? 'No owner yet' : 'Owner email unknown')}</p>
        </div>
        <div className="text-right">
          <p className="text-sm text-muted-foreground">Owner’s share, not paid out</p>
          <p className="text-2xl font-medium tabular-nums">{rupees(owedPaisa)}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form onSubmit={saveSplit} className="flex items-end gap-2">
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
        {company.status === 'PENDING' && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(() => post(`/admin/operators/${company.id}/approve`), 'Approved.')
            }
            className={filledButton}
          >
            Approve, so its drivers can start
          </button>
        )}
      </div>
      <Status>{message}</Status>
    </section>
  );
}

function NewCompany({ reload }: { reload: Reload }) {
  const { busy, message, run } = useAction(reload);
  const [ownerEmail, setOwnerEmail] = useState('');
  const [name, setName] = useState('');
  const [percent, setPercent] = useState('70');

  async function submit(event: FormEvent) {
    event.preventDefault();
    const ok = await run(async () => {
      const profileId = await makeOwner(ownerEmail.trim());
      const { id } = await post<AdminOperator>('/admin/operators', {
        name,
        ownerPercent: Number(percent),
      });
      await api(`/admin/operators/${id}/owner`, 'PUT', { profileId });
      await post(`/admin/operators/${id}/approve`);
    }, `${name} is set up. Its owner can now add buses and drivers on the My buses page.`);
    if (ok) {
      setOwnerEmail('');
      setName('');
    }
  }

  return (
    <form onSubmit={submit} className={`${card} space-y-4`}>
      <div>
        <h3 className="text-xl font-medium">Add a bus company</h3>
        <p className="text-muted-foreground">
          The owner creates an account on this website first. Their account becomes an owner account.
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
        <Status>{message}</Status>
        <button type="submit" disabled={busy} className={filledButton}>
          Add company
        </button>
      </div>
    </form>
  );
}

function Cards({ reloadTotals }: { reloadTotals: Reload }) {
  const [search, setSearch] = useState('');
  const load = useCallback(
    () => listOf<AdminCard>(`/admin/cards?search=${encodeURIComponent(search)}`),
    [search],
  );
  const { data: cards, failed, reload } = useLoad(load);
  const { busy, message, run } = useAction(async () => {
    await Promise.all([reload(), reloadTotals()]);
  });
  const [number, setNumber] = useState('');
  const [tier, setTier] = useState<string>('REGULAR');
  const [cash, setCash] = useState('0');
  const [code, setCode] = useState<ClaimCodeResponse | null>(null);

  async function issue(event: FormEvent) {
    event.preventDefault();
    const input = { uid: number, tier, openingBalancePaisa: rupeesToPaisa(Number(cash)) };
    if (await run(() => post('/admin/cards', input), 'Card issued.')) {
      setNumber('');
      setCash('0');
    }
  }

  function changeStatus(row: AdminCard) {
    const action = row.status === 'ACTIVE' ? 'block' : 'unblock';
    const reason = window.prompt(`Why ${action} ${cardNumber(row.uid)}?`);
    if (reason) void run(() => post(`/admin/cards/${row.uid}/${action}`, { reason }));
  }

  function makeCode(row: AdminCard) {
    setCode(null);
    void run(async () => setCode(await post(`/admin/cards/${row.uid}/claim-code`)));
  }

  return (
    <section className={`${card} space-y-5`}>
      <h2 className="text-2xl font-semibold tracking-tight">Cards</h2>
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
        <Field label="Cash paid (Rs)">
          <input
            type="number"
            min={0}
            step={1}
            required
            value={cash}
            onChange={(event) => setCash(event.target.value)}
            className={`${compactField} w-28`}
          />
        </Field>
        <button type="submit" disabled={busy} className={filledButton}>
          Issue card
        </button>
      </form>
      <Status>{message}</Status>
      {code !== null && (
        <p className="rounded-2xl bg-accent px-5 py-3 text-accent-foreground">
          Linking code for {cardNumber(code.uid)}:{' '}
          <span className="font-mono text-xl font-medium tracking-widest">{code.code}</span>. It works
          once, for 24 hours, and is not shown again.
        </p>
      )}
      <Field label="Find a card">
        <input
          type="search"
          placeholder="Any part of its number"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className={`${compactField} font-mono uppercase placeholder:normal-case`}
        />
      </Field>
      {failed && <p role="alert">Could not load the cards.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              {['Card', 'Type', 'Passenger'].map((heading) => (
                <th key={heading} scope="col" className="py-2 pr-4 font-medium">
                  {heading}
                </th>
              ))}
              <th scope="col" className="py-2 pr-4 text-right font-medium">
                Balance
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {(cards ?? []).map((row) => (
              <tr key={row.uid} className="border-b border-border/50 last:border-0">
                <td className="py-2.5 pr-4 font-mono whitespace-nowrap">{cardNumber(row.uid)}</td>
                <td className="py-2.5 pr-4">{tierName(row.tier)}</td>
                <td className="py-2.5 pr-4 text-muted-foreground">
                  {row.linked ? (
                    'Linked'
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => makeCode(row)}
                      className={`${outlinedButton} h-8 px-3`}
                    >
                      Linking code
                    </button>
                  )}
                </td>
                <td className="py-2.5 pr-4 text-right font-medium tabular-nums">
                  {rupees(row.balancePaisa)}
                </td>
                <td className="py-2.5 text-right">
                  <button
                    type="button"
                    disabled={busy}
                    title={row.statusReason ?? undefined}
                    onClick={() => changeStatus(row)}
                    className={`${outlinedButton} h-8 px-4 ${row.status === 'BLOCKED' ? 'text-destructive' : ''}`}
                  >
                    {row.status === 'BLOCKED' ? 'Blocked · Unblock' : 'Block'}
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

function Totals({ data }: { data: AdminData }) {
  const { totals } = data;
  const owed = (rows: { owedPaisa: number }[]) =>
    rupees(rows.reduce((sum, row) => sum + row.owedPaisa, 0));
  return (
    <div className="space-y-4">
      {!data.balanced && (
        <p role="alert" className="rounded-2xl bg-destructive/10 px-5 py-4">
          The ledger does not add up to zero. Stop paying out and find out why.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Money on cards" value={rupees(totals.cardMoneyPaisa)} />
        <Stat label="Top-ups on hold" value={rupees(totals.heldTopUpsPaisa)} />
        <Stat label="Owed to owners" value={owed(totals.operators)} />
        <Stat label="Owed to drivers" value={owed(totals.drivers)} />
      </div>
    </div>
  );
}

export function Admin() {
  const { data, failed, reload } = useLoad(loadAdmin);

  if (data === null) {
    return failed ? (
      <p role="alert">Could not load the admin console. Check your connection and reload.</p>
    ) : (
      <p className="text-muted-foreground">Loading…</p>
    );
  }

  return (
    <div className="space-y-10">
      <div>
        <h1 className={pageTitle}>Admin</h1>
        <p className="mt-1 text-muted-foreground">
          Bus companies and passenger cards. Owners add their own buses and drivers.
        </p>
      </div>

      <Totals data={data} />

      <section className="space-y-4">
        <h2 className="text-2xl font-semibold tracking-tight">Bus companies</h2>
        {data.operators.map((company) => (
          <CompanyCard
            key={company.id}
            company={company}
            owedPaisa={data.totals.operators.find((row) => row.id === company.id)?.owedPaisa ?? 0}
            reload={reload}
          />
        ))}
        <NewCompany reload={reload} />
      </section>

      <Cards reloadTotals={reload} />
    </div>
  );
}
