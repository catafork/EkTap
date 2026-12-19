import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Download } from 'lucide-react';
import type { Payout, PayoutLine } from '../../shared/api';
import { download, post, useAction, useApi, useList } from '@/api';
import { Button } from '@/components/Button';
import {
  ActionDialog,
  Cell,
  Field,
  ListBody,
  LoadFailed,
  Loading,
  Notice,
  PageHeader,
  Panel,
  Plate,
  Stat,
  Stats,
  Table,
  Tag,
  TextInput,
  textOf,
} from '@/components/kit';
import type { Tone } from '@/components/kit';
import { dateTime, dayOf, fullDate, km, rupees } from '@/format';

/** Whose payouts: an owner sees their own, an admin everyone's. */
type Area = 'owner' | 'admin';

const STATUS: Record<Payout['status'], [Tone, string]> = {
  SENT: ['good', 'Sent'],
  PENDING: ['warning', 'Waiting'],
  FAILED: ['bad', 'Failed'],
};

function PayoutStatus({ payout }: { payout: Payout }) {
  return <Tag tone={STATUS[payout.status][0]}>{STATUS[payout.status][1]}</Tag>;
}

const payeeKind = (payout: Payout) => (payout.payee.type === 'OWNER' ? 'Owner' : 'Driver');

function Simulated() {
  return (
    <Notice tone="warning">
      Payouts are simulated. The amounts are real sums from the fares, but no money is sent to a bank
      yet.
    </Notice>
  );
}

export function PayoutList({ area }: { area: Area }) {
  const list = useList<Payout>(`/${area}/payouts`);
  return (
    <>
      <PageHeader title="Payouts">
        Every night, just after midnight, each owner and driver is paid what the day’s fares earned
        them.
      </PageHeader>
      <Simulated />
      <Panel>
        <ListBody list={list} empty="None yet. The first one comes the night after the first paid trip.">
          {(payouts) => (
            <Table head={['Day', 'Paid to', 'Amount', 'Status', '']}>
              {payouts.map((payout) => (
                <tr key={payout.id}>
                  <Cell className="whitespace-nowrap">{dayOf(payout.day)}</Cell>
                  <Cell>
                    <span className="block font-medium">{payout.payee.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {payeeKind(payout)}
                      {payout.payee.type === 'DRIVER' && ` · ${payout.operator.name}`}
                    </span>
                  </Cell>
                  <Cell className="font-medium tabular-nums">{rupees(payout.amountPaisa)}</Cell>
                  <Cell>
                    <PayoutStatus payout={payout} />
                  </Cell>
                  <Cell className="text-right">
                    <Link
                      to={`/${area}/payouts/${payout.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      Statement
                    </Link>
                  </Cell>
                </tr>
              ))}
            </Table>
          )}
        </ListBody>
      </Panel>
    </>
  );
}

export function PayoutStatement({ area }: { area: Area }) {
  const { id = '' } = useParams();
  const path = `/${area}/payouts/${encodeURIComponent(id)}`;
  const { data: payout, failed, reload } = useApi<Payout>(path);
  const lines = useList<PayoutLine>(`${path}/trips`);
  const { busy, message, run } = useAction(async () => {});
  const [markedFailed, setMarkedFailed] = useState(false);

  if (payout === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  return (
    <>
      <Link
        to={`/${area}/payouts`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        All payouts
      </Link>
      <PageHeader
        title={payout.payee.name}
        actions={
          <>
            {area === 'admin' && payout.status !== 'FAILED' && (
              <ActionDialog
                trigger={
                  <Button variant="outline" size="lg">
                    It did not arrive
                  </Button>
                }
                title="Mark this payout as failed?"
                description="The money is owed again and goes into the next payout."
                submit="Mark as failed"
                danger
                onSubmit={async (form) => {
                  await post(`${path}/fail`, { reason: textOf(form, 'reason') });
                  setMarkedFailed(true);
                  await reload();
                }}
              >
                <Field label="What happened?">
                  <TextInput name="reason" required maxLength={200} placeholder="Bank returned it: account closed" />
                </Field>
              </ActionDialog>
            )}
            <Button
              size="lg"
              disabled={busy}
              onClick={() =>
                void run(() => download(`${path}/csv`, `ektap-payout-${payout.day}-${payout.payee.name}.csv`))
              }
            >
              <Download />
              Download CSV
            </Button>
          </>
        }
      >
        {payeeKind(payout)} payout for trips up to {fullDate(`${payout.day}T12:00:00+05:45`)}.
      </PageHeader>
      <Simulated />
      {markedFailed && <Notice>It will be in the next payout.</Notice>}
      {message !== '' && <Notice tone="bad">{message}</Notice>}
      <Stats>
        <Stat label="Amount" value={rupees(payout.amountPaisa)} />
        <Stat
          label="Status"
          value={<PayoutStatus payout={payout} />}
          note={payout.failureReason ?? (payout.sentAt && dateTime(payout.sentAt))}
        />
        <Stat
          label="Reference"
          value={
            <span className="font-mono text-base break-all">{payout.transferReference ?? '—'}</span>
          }
        />
      </Stats>
      <Panel title="What it pays for" hint="The shares add up to the amount.">
        <ListBody list={lines} empty="Nothing.">
          {(items) => (
            <Table head={['Trip', 'Bus', 'Distance', 'Fare', 'Share']}>
              {items.map((line, index) => (
                <tr key={`${line.tripId}-${index}`}>
                  <Cell className="whitespace-nowrap">
                    {area === 'admin' && line.tripId !== null ? (
                      <Link to={`/admin/trips/${line.tripId}`} className="text-primary hover:underline">
                        {dateTime(line.startedAt)}
                      </Link>
                    ) : (
                      dateTime(line.startedAt)
                    )}
                  </Cell>
                  <Cell>
                    <span className="md:block">{line.plate === null ? '—' : <Plate>{line.plate}</Plate>}</span>
                    <span className="block text-xs text-muted-foreground">{line.routeName}</span>
                  </Cell>
                  <Cell className="tabular-nums">{km(line.distanceMetres)}</Cell>
                  <Cell className="tabular-nums">
                    {line.farePaisa === null ? '—' : rupees(line.farePaisa)}
                  </Cell>
                  <Cell className="font-medium tabular-nums">{rupees(line.sharePaisa)}</Cell>
                </tr>
              ))}
            </Table>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
