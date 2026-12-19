import { useState } from 'react';
import { Link } from 'react-router';
import type { AdminVerification, AdminVerificationDetail } from '../../../shared/api';
import { addDays, nepalDay } from '../../../shared/nepalTime';
import { post, useApi, useList, withQuery } from '@/api';
import { Button } from '@/components/ui/button';
import {
  ActionDialog,
  Field,
  ListBody,
  LoadFailed,
  Notice,
  PageHeader,
  Panel,
  Select,
  Tag,
  textOf,
  TextInput,
} from '@/components/kit';
import { cardNumber, dateTime, endOfDay, lastDay, tierName } from '@/format';

/** The photo, fetched only when someone opens an application: its link works for 5 minutes. */
function Photo({ id }: { id: string }) {
  const { data, failed, reload } = useApi<AdminVerificationDetail>(`/admin/verifications/${id}`);
  if (failed) return <LoadFailed onRetry={() => void reload()} />;
  if (data === null) return <div className="h-56 animate-pulse rounded-xl bg-muted" />;
  if (data.photoUrl === null) return <Notice>The photo has been deleted.</Notice>;
  return (
    <a href={data.photoUrl} target="_blank" rel="noreferrer" title="Open it larger">
      <img
        src={data.photoUrl}
        alt="The ID card this person sent"
        className="max-h-96 w-full rounded-xl border bg-muted object-contain"
      />
    </a>
  );
}

function Application({ item, reload }: { item: AdminVerification; reload: () => Promise<void> }) {
  const [showPhoto, setShowPhoto] = useState(false);
  const path = `/admin/verifications/${item.id}`;
  const tomorrow = addDays(nepalDay(new Date()), 1);
  return (
    <li className="space-y-3 py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">
            {tierName(item.type)}
            {item.institution && `, ${item.institution}`}
          </p>
          <p className="text-sm text-muted-foreground">
            {item.applicantEmail ?? 'No email'} · ID ending {item.idLast4} ·{' '}
            <Link to={`/admin/cards/${item.cardUid}`} className="font-mono hover:text-primary">
              {cardNumber(item.cardUid)}
            </Link>{' '}
            (now {tierName(item.currentTier)})
          </p>
        </div>
        <span className="text-xs text-muted-foreground">{dateTime(item.createdAt)}</span>
      </div>
      {item.status === 'PENDING' ? (
        <>
          {showPhoto && <Photo id={item.id} />}
          <div className="flex flex-wrap gap-2">
            {!showPhoto && (
              <Button variant="outline" onClick={() => setShowPhoto(true)}>
                Show the ID photo
              </Button>
            )}
            <ActionDialog
              trigger={<Button>Approve</Button>}
              title={`Give this card the ${tierName(item.type).toLowerCase()} fare?`}
              description="Phones get it at their next sync. The photo is deleted."
              submit="Approve"
              onSubmit={async (form) => {
                await post(`${path}/approve`, { tierExpiry: endOfDay(textOf(form, 'until')) });
                await reload();
              }}
            >
              <Field label="Valid until" hint="Usually the date on the ID card. The last day included.">
                <TextInput name="until" type="date" required min={tomorrow} defaultValue={addDays(tomorrow, 364)} />
              </Field>
            </ActionDialog>
            <ActionDialog
              trigger={<Button variant="destructive">Reject</Button>}
              title="Reject this application?"
              description="The passenger sees the reason and can apply again. The photo is deleted."
              submit="Reject"
              danger
              onSubmit={async (form) => {
                await post(`${path}/reject`, { reason: textOf(form, 'reason') });
                await reload();
              }}
            >
              <Field label="Reason">
                <TextInput name="reason" required maxLength={200} placeholder="The photo is blurred" />
              </Field>
            </ActionDialog>
          </div>
        </>
      ) : (
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {item.status === 'APPROVED' ? <Tag tone="good">Approved</Tag> : <Tag tone="bad">Rejected</Tag>}
          {item.tierExpiry && `until ${lastDay(item.tierExpiry)}`}
          {item.rejectReason}
        </p>
      )}
    </li>
  );
}

export function Applications() {
  const [status, setStatus] = useState('PENDING');
  const list = useList<AdminVerification>(withQuery('/admin/verifications', { status }));
  return (
    <>
      <PageHeader title="Student and senior applications">
        Compare the photo with what they wrote. It is deleted as soon as you decide, and only the last 4
        characters of the ID number are ever kept.
      </PageHeader>
      <Panel
        actions={
          <Select
            aria-label="Status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="w-44"
          >
            <option value="PENDING">Waiting</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </Select>
        }
      >
        <ListBody list={list} empty={status === 'PENDING' ? 'Nobody is waiting.' : 'None.'}>
          {(items) => (
            <ul className="divide-y divide-border/60">
              {items.map((item) => (
                <Application key={item.id} item={item} reload={list.reload} />
              ))}
            </ul>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
