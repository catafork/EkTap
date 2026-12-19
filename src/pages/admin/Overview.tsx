import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Flag, GraduationCap, PlayCircle, Wallet } from 'lucide-react';
import type { ClearingResponse, DailyJobResponse } from '../../../shared/api';
import { post, useApi } from '@/api';
import { Button } from '@/components/Button';
import { SeverityTag } from '@/components/severity';
import {
  ActionDialog,
  Board,
  Empty,
  LoadFailed,
  Loading,
  Notice,
  PageHeader,
  Panel,
} from '@/components/kit';
import { count, dateTime, dayOf, rupees } from '@/format';
import type { Waiting } from './index';

function jobReport(result: DailyJobResponse): string {
  const parts = [
    result.closedTrips !== null && `closed ${count(result.closedTrips, 'forgotten trip')}`,
    result.topUps !== null && `checked ${count(result.topUps.checked, 'pending top-up')}`,
    result.payouts !== null &&
      `sent ${count(result.payouts.sent, 'payout')} for ${dayOf(result.payouts.day)}`,
    result.movedBalances !== null && `moved ${count(result.movedBalances, 'lost card balance')}`,
  ].filter((part) => part !== false);
  return `Done: ${parts.join(', ')}.`;
}

const owed = (rows: { owedPaisa: number }[]) => rows.reduce((sum, row) => sum + row.owedPaisa, 0);

export function Overview({
  waiting,
  failed: waitingFailed,
  onRetry,
}: {
  waiting: Waiting | null;
  /** What waits for someone could not be counted. */
  failed: boolean;
  onRetry: () => void;
}) {
  const { data, failed, reload } = useApi<ClearingResponse>('/admin/clearing?limit=1');
  const [job, setJob] = useState<DailyJobResponse | null>(null);
  if (data === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;

  const { totals, ledger } = data;
  const held: [string, number][] = [
    ['Passengers, on cards', totals.cardMoneyPaisa],
    ['Passengers, on hold', totals.heldTopUpsPaisa],
    ['Bus owners', owed(totals.operators)],
    ['Drivers', owed(totals.drivers)],
  ];
  const largest = Math.max(...held.map(([, paisa]) => paisa));
  const todo = [
    {
      to: '/admin/anomalies',
      icon: Flag,
      label: 'Anomalies to look at',
      number: waiting?.anomalies.length,
    },
    {
      to: '/admin/applications',
      icon: GraduationCap,
      label: 'Student and senior applications',
      number: waiting?.applications,
    },
    { to: '/admin/topups', icon: Wallet, label: 'Top-ups to look at', number: waiting?.topUps },
  ];

  return (
    <>
      <PageHeader
        title="Overview"
        actions={
          <ActionDialog
            trigger={
              <Button variant="outline" size="lg">
                <PlayCircle />
                Run the daily job
              </Button>
            }
            title="Run the daily job now?"
            description="It runs by itself just after midnight: closes forgotten trips, checks pending top-ups, pays out yesterday and moves the balances of lost cards. Running it twice does nothing twice."
            submit="Run it"
            onSubmit={async () => {
              setJob(await post<DailyJobResponse>('/admin/daily-job'));
              await reload();
            }}
          />
        }
      >
        Where the money is right now, and what needs a person.
      </PageHeader>

      {job !== null && <Notice tone="good">{jobReport(job)}</Notice>}
      {job !== null && job.failedSteps.length > 0 && (
        <Notice tone="bad">These steps failed and can be run again: {job.failedSteps.join(', ')}.</Notice>
      )}
      {!ledger.balanced && (
        <Notice tone="bad">
          The ledger is off by {rupees(ledger.sumPaisa)}. It must always add up to zero. Stop paying out
          and find out why.
        </Notice>
      )}

      {waiting === null && waitingFailed && (
        <LoadFailed what="Could not count what needs a person." onRetry={onRetry} />
      )}

      <Board label="EkTap holds" value={rupees(held.reduce((sum, [, paisa]) => sum + paisa, 0))}>
        {ledger.balanced && <p>It belongs to the people below, and the ledger adds up.</p>}
      </Board>

      <Panel title="Whose it is">
        <dl className="space-y-4">
          {held.map(([label, paisa]) => (
            <div key={label} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[12rem_1fr_7rem]">
              <dt>{label}</dt>
              <dd className="text-right font-bold tabular-nums sm:order-last">{rupees(paisa)}</dd>
              <dd aria-hidden="true" className="col-span-2 h-2.5 overflow-hidden rounded-md bg-secondary sm:col-span-1">
                <div
                  className="h-full rounded-md bg-foreground"
                  style={{ width: `${largest === 0 ? 0 : (Math.max(0, paisa) / largest) * 100}%` }}
                />
              </dd>
            </div>
          ))}
        </dl>
      </Panel>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel title="Needs a person">
          <ul className="divide-y divide-border/60">
            {todo.map(({ to, icon: Icon, label, number }) => (
              <li key={to}>
                <Link to={to} className="flex min-h-11 items-center gap-3 py-3 hover:text-primary">
                  <Icon className="size-5 text-muted-foreground" />
                  <span className="flex-1 font-semibold">{label}</span>
                  <span className="text-lg font-semibold tabular-nums">{number ?? (waitingFailed ? '?' : '…')}</span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Latest anomalies">
          {waiting === null ? (
            <Empty>{waitingFailed ? 'Not loaded.' : 'Loading…'}</Empty>
          ) : waiting.anomalies.length === 0 ? (
            <Empty>Nothing unusual.</Empty>
          ) : (
            <ul className="divide-y divide-border/60">
              {waiting.anomalies.slice(0, 4).map((anomaly) => (
                <li key={anomaly.id} className="space-y-1 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <SeverityTag severity={anomaly.severity} />
                    <span className="text-xs text-muted-foreground">{dateTime(anomaly.createdAt)}</span>
                  </div>
                  <p className="text-sm">{anomaly.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Owed right now" hint="Paid out tonight, for trips up to the end of today.">
        {totals.operators.length === 0 ? (
          <Empty>No companies yet.</Empty>
        ) : (
          <ul className="divide-y divide-border/60">
            {totals.operators.map((operator) => (
              <li key={operator.id} className="py-3">
                <div className="flex justify-between gap-3 font-medium">
                  <span>{operator.name}</span>
                  <span className="tabular-nums">{rupees(operator.owedPaisa)}</span>
                </div>
                {totals.drivers
                  .filter((driver) => driver.operatorId === operator.id && driver.owedPaisa !== 0)
                  .map((driver) => (
                    <div
                      key={driver.id}
                      className="mt-1 flex justify-between gap-3 text-sm text-muted-foreground"
                    >
                      <span>{driver.name}</span>
                      <span className="tabular-nums">{rupees(driver.owedPaisa)}</span>
                    </div>
                  ))}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
