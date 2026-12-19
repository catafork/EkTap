import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import type {
  AdminCard,
  AdminTopUp,
  AuditEntry,
  CardReplacement,
  ClaimCodeResponse,
} from '../../../shared/api';
import { TIERS } from '../../../shared/cardRecord';
import { addDays, nepalDay } from '../../../shared/nepalTime';
import { api, post, useApi, useList } from '@/api';
import { Button } from '@/components/ui/button';
import {
  ActionDialog,
  Field,
  ListBody,
  LoadFailed,
  Loading,
  Notice,
  PageHeader,
  Panel,
  Select,
  Stat,
  Tag,
  textOf,
  TextInput,
} from '@/components/kit';
import { cardNumber, dateTime, endOfDay, lastDay, paisaFrom, rupees, tierName } from '@/format';
import { AuditItem } from './Audit';

export function CardDetail() {
  const { uid = '' } = useParams();
  const navigate = useNavigate();
  const path = `/admin/cards/${encodeURIComponent(uid)}`;
  const { data: card, failed, reload: reloadCard } = useApi<AdminCard>(path);
  const history = useList<AuditEntry>(`/admin/audit?target=${encodeURIComponent(uid)}&limit=20`);
  const [claim, setClaim] = useState<ClaimCodeResponse | null>(null);
  const [receipt, setReceipt] = useState<AdminTopUp | null>(null);
  // Made once for each top-up, so that sending the same one twice adds the money once.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const reload = async () => {
    await Promise.all([reloadCard(), history.reload()]);
  };

  if (card === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  const isBlocked = card.status === 'BLOCKED';
  const tomorrow = addDays(nepalDay(new Date()), 1);

  return (
    <>
      <Link
        to="/admin/cards"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        All cards
      </Link>
      <PageHeader
        title={cardNumber(card.uid)}
        actions={
          !isBlocked && (
            <ActionDialog
              trigger={<Button size="lg">Cash top-up</Button>}
              title="Top up with cash"
              description="Take the cash first. You get a receipt number for the passenger."
              submit="Add the money"
              onSubmit={async (form) => {
                const amountPaisa = paisaFrom(textOf(form, 'amount'));
                setReceipt(await post<AdminTopUp>(`${path}/cash-top-up`, { amountPaisa, requestId }));
                setRequestId(crypto.randomUUID());
                await reload();
              }}
            >
              <Field label="Amount in rupees">
                <TextInput name="amount" type="number" min={10} max={2000} step={1} required />
              </Field>
            </ActionDialog>
          )
        }
      />
      {receipt && (
        <Notice tone="good">
          Added {rupees(receipt.amountPaisa)}. Receipt number{' '}
          <span className="font-mono font-medium">{receipt.receiptNumber}</span>.
        </Notice>
      )}
      {claim && (
        <Notice>
          Linking code:{' '}
          <span className="font-mono text-lg font-semibold tracking-widest">{claim.code}</span>. Give it to
          the passenger. It works once, until {dateTime(claim.expiresAt)}, and is not shown again.
        </Notice>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Balance" value={rupees(card.balancePaisa)} />
        <Stat
          label="Type"
          value={tierName(card.tier)}
          note={card.tier === 'REGULAR' ? undefined : `until ${lastDay(card.tierExpiry)}, then Regular`}
        />
        <Stat
          label="Status"
          value={<Tag tone={isBlocked ? 'bad' : 'good'}>{isBlocked ? 'Blocked' : 'Active'}</Tag>}
          note={card.statusReason}
        />
      </div>

      <Panel title="What you can do">
        <div className="flex flex-wrap gap-2">
          <ActionDialog
            trigger={<Button variant="outline">Change the type</Button>}
            title="Change the type"
            description="Phones get it at their next sync. A trip that is open keeps the type it began with."
            submit="Save"
            onSubmit={async (form) => {
              await api(`${path}/tier`, 'PATCH', {
                tier: textOf(form, 'tier'),
                tierExpiry: endOfDay(textOf(form, 'until')),
              });
              await reload();
            }}
          >
            <Field label="Type">
              <Select name="tier" defaultValue={card.tier}>
                {TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {tierName(tier)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Valid until" hint="After that day the card is Regular again.">
              <TextInput name="until" type="date" required min={tomorrow} defaultValue={addDays(tomorrow, 364)} />
            </Field>
          </ActionDialog>

          {card.linked ? (
            <ActionDialog
              trigger={<Button variant="outline">Unlink from its passenger</Button>}
              title="Unlink this card?"
              description="The balance stays on the card. The next passenger sees none of the earlier trips."
              submit="Unlink"
              danger
              onSubmit={async () => {
                await post(`${path}/unlink`);
                await reload();
              }}
            />
          ) : (
            <ActionDialog
              trigger={<Button variant="outline">Make a linking code</Button>}
              title="Make a linking code?"
              description="The passenger types it on the website to link this card. It replaces any earlier code."
              submit="Make a code"
              onSubmit={async () => {
                setClaim(await post<ClaimCodeResponse>(`${path}/claim-code`));
                await reload();
              }}
            />
          )}

          <ActionDialog
            key={card.status}
            trigger={<Button variant="outline">{isBlocked ? 'Unblock' : 'Block'}</Button>}
            title={isBlocked ? 'Unblock this card?' : 'Block this card?'}
            description={
              isBlocked ? 'It works again after phones sync.' : 'Phones refuse it after their next sync.'
            }
            submit={isBlocked ? 'Unblock' : 'Block'}
            danger={!isBlocked}
            onSubmit={async (form) => {
              await post(`${path}/${isBlocked ? 'unblock' : 'block'}`, { reason: textOf(form, 'reason') });
              await reload();
            }}
          >
            <Field label="Reason">
              <TextInput name="reason" required maxLength={200} autoComplete="off" />
            </Field>
          </ActionDialog>

          <ActionDialog
            trigger={<Button variant="destructive">It is lost: replace it</Button>}
            title="Replace this card?"
            description="This card is blocked for good. The new one gets the same passenger and type now, and the balance after 48 hours, when every bus has had time to sync."
            submit="Replace it"
            danger
            onSubmit={async (form) => {
              const made = await post<CardReplacement>(`${path}/replace`, {
                newCardUid: textOf(form, 'newCardUid'),
              });
              navigate(`/admin/cards/${made.newUid}`);
            }}
          >
            <Field label="Number of the new card" hint="One that is not registered yet.">
              <TextInput name="newCardUid" required autoComplete="off" className="font-mono uppercase" />
            </Field>
          </ActionDialog>
        </div>
      </Panel>

      <Panel title="What was done to it" hint="By admins. From the audit log.">
        <ListBody list={history} empty="Nothing yet.">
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
