import { useState } from 'react';
import type { AuditEntry } from '../../../shared/api';
import { normaliseCardId } from '../../../shared/cardId';
import { useList, withQuery } from '@/api';
import { Field, ListBody, PageHeader, Panel, TextInput } from '@/components/kit';
import { dateTime } from '@/format';

/** What each action did, in words. An action that is missing here shows its own name. */
const ACTIONS: Record<string, string> = {
  'card.register': 'registered the card',
  'card.changeTier': 'changed the type of the card',
  'card.block': 'blocked the card',
  'card.unblock': 'unblocked the card',
  'card.claimCode': 'made a linking code for the card',
  'card.unlink': 'unlinked the card',
  'card.cashTopUp': 'added cash to the card',
  'card.replace': 'replaced the lost card',
  'replacement.moveBalance': 'moved the balance of the lost card',
  'verification.approve': 'approved the application',
  'verification.reject': 'rejected the application',
  'anomaly.dismiss': 'dismissed the anomaly',
  'anomaly.blockCard': 'blocked the card because of an anomaly',
  'anomaly.revokePhone': 'signed out the phone because of an anomaly',
  'topUp.release': 'released the held top-up',
  'payout.fail': 'marked the payout as failed',
  'operator.create': 'created the bus company',
  'operator.edit': 'changed the bus company',
  'operator.approve': 'approved the bus company',
  'operator.setOwner': 'set the owner of the bus company',
  'route.create': 'created the route',
  'route.edit': 'changed the route',
  'route.replaceStops': 'changed the stops of the route',
  'profile.changeRole': 'changed the role of the person',
  'fareTable.create': 'added the fare table',
  'fareTable.edit': 'changed the fare table',
  'vehicle.add': 'added the bus',
  'vehicle.edit': 'changed the bus',
  'vehicle.retire': 'retired the bus',
  'vehicle.setLease': 'set the daily lease of the bus',
  'splitRule.add': 'set a new split for',
  'driver.add': 'added the driver',
  'driver.newCode': 'made a new code for the driver',
  'driver.disable': 'disabled the driver',
  'phone.revoke': 'signed out the phone',
  'job.daily': 'ran the daily job',
  'job.checkPendingTopUps': 'checked the pending top-ups',
  'job.closeForgottenTrips': 'closed the forgotten trips',
};

function Json({ label, value }: { label: string; value: unknown }) {
  if (value === null || JSON.stringify(value) === '{}') return null;
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <pre className="mt-1 overflow-x-auto rounded-lg bg-muted/60 p-3 text-xs">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}

export function AuditItem({ entry }: { entry: AuditEntry }) {
  const isJob = entry.action.startsWith('job.');
  return (
    <li className="py-3">
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="min-w-0 flex-1">
            <span className="font-semibold">
              {entry.actor === null ? 'The command line' : (entry.actor.email ?? 'Someone')}
            </span>{' '}
            {ACTIONS[entry.action] ?? entry.action}{' '}
            {!isJob && <span className="font-mono text-sm break-all">{entry.target}</span>}
          </span>
          <span className="text-xs text-muted-foreground">
            {entry.role.toLowerCase()} · {dateTime(entry.at)}
          </span>
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Json label="Before" value={entry.before} />
          <Json label="Asked for" value={entry.input} />
        </div>
      </details>
    </li>
  );
}

export function Audit() {
  const [target, setTarget] = useState('');
  // A card's id is in capitals without spaces, however it is typed. Other ids are as they are.
  const isCard = /^\s*([0-9a-f]{2}[\s:]*){4,10}$/i.test(target);
  const list = useList<AuditEntry>(
    withQuery('/admin/audit', { target: isCard ? normaliseCardId(target) : target.trim() }),
  );
  return (
    <>
      <PageHeader title="Audit log">
        Every change an admin or an owner made, written down in the same moment. The database refuses to
        change or delete a line.
      </PageHeader>
      <Panel>
        <div className="mb-4 max-w-sm">
          <Field label="Only what was done to" hint="The full number of a card, or the id of anything else.">
            <TextInput type="search" value={target} onChange={(event) => setTarget(event.target.value)} />
          </Field>
        </div>
        <ListBody list={list} empty="Nothing.">
          {(entries) => (
            <ul className="divide-y divide-border/60">
              {entries.map((entry) => (
                <AuditItem key={entry.id} entry={entry} />
              ))}
            </ul>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
