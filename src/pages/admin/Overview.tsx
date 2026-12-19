import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Flag, GraduationCap, PlayCircle, Wallet } from 'lucide-react';
import type { ClearingResponse, DailyJobResponse } from '../../../shared/api';
import { post, useApi } from '@/api';
import { Button } from '@/components/ui/button';
import { SeverityTag } from '@/components/severity';
import { ActionDialog, Empty, LoadFailed, Loading, Notice, PageHeader, Panel, Stat } from '@/components/kit';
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

export function Overview({ waiting }: { waiting: Waiting | null }) {
  const { data, failed, reload } = useApi<ClearingResponse>('/admin/clearing?limit=1');
  const [job, setJob] = useState<DailyJobResponse | null>(null);
  if (data === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;

  const { totals, ledger } = data;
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="On passengers’ cards" value={rupees(totals.cardMoneyPaisa)} />
        <Stat label="Owed to owners" value={rupees(owed(totals.operators))} />
        <Stat label="Owed to drivers" value={rupees(owed(totals.drivers))} />
        <Stat
          label="Ledger"
          value={ledger.balanced ? 'Balanced' : 'Off'}
          note={
            totals.heldTopUpsPaisa > 0
              ? `${rupees(totals.heldTopUpsPaisa)} held in top-ups`
              : 'Every rupee is accounted for'
          }
        />
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Panel title="Needs a person">
          <ul className="divide-y divide-border/60">
            {todo.map(({ to, icon: Icon, label, number }) => (
              <li key={to}>
                <Link to={to} className="flex items-center gap-3 py-3.5 hover:text-primary">
                  <Icon className="size-5 text-muted-foreground" />
                  <span className="flex-1 font-medium">{label}</span>
                  <span className="text-lg font-semibold tabular-nums">{number ?? '…'}</span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Latest anomalies">
          {waiting === null || waiting.anomalies.length === 0 ? (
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
