import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import { ShieldCheck } from 'lucide-react';
import type { ApplyRequest, Verification, WalletCard } from '../../../shared/api';
import { TIER_DISCOUNT_PERCENT } from '../../../shared/fares';
import { listOf, post, useAction, useList, useLoad } from '@/api';
import { Button } from '@/components/Button';
import { Field, ListBody, Notice, PageHeader, Panel, Select, Tag, textOf, TextInput } from '@/components/kit';
import type { Tone } from '@/components/kit';
import { cardNumber, fullDate, lastDay, tierName } from '@/format';
import { shrinkPhoto } from '@/photo';

const STATUS: Record<Verification['status'], [Tone, string]> = {
  PENDING: ['info', 'Waiting for a decision'],
  APPROVED: ['good', 'Approved'],
  REJECTED: ['bad', 'Not approved'],
};

const loadCards = () => listOf<WalletCard>('/wallet/cards');

function Apply({ cards, reload }: { cards: WalletCard[]; reload: () => Promise<void> }) {
  const [type, setType] = useState<ApplyRequest['type']>('STUDENT');
  const [preview, setPreview] = useState('');
  const { busy, message, run } = useAction(reload);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const input: ApplyRequest = {
      cardUid: textOf(form, 'cardUid'),
      type,
      institution: type === 'STUDENT' ? textOf(form, 'institution') : null,
      idNumber: textOf(form, 'idNumber'),
      photo: preview,
    };
    if (await run(() => post('/wallet/verifications', input), 'Sent. An admin will look at it.')) {
      element.reset();
      setPreview('');
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Card">
        <Select name="cardUid" required>
          {cards.map((card) => (
            <option key={card.uid} value={card.uid}>
              {cardNumber(card.uid)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="I am a">
        <Select value={type} onChange={(event) => setType(event.target.value as ApplyRequest['type'])}>
          <option value="STUDENT">Student ({TIER_DISCOUNT_PERCENT.STUDENT}% off)</option>
          <option value="SENIOR">Senior citizen ({TIER_DISCOUNT_PERCENT.SENIOR}% off)</option>
        </Select>
      </Field>
      {type === 'STUDENT' && (
        <Field label="School or college">
          <TextInput name="institution" required maxLength={100} />
        </Field>
      )}
      <Field label="ID number" hint="Only its last 4 characters are kept.">
        <TextInput name="idNumber" required minLength={5} maxLength={30} autoComplete="off" />
      </Field>
      <div className="sm:col-span-2">
        <Field label="Photo of your ID card" hint="Everything on it should be easy to read.">
          <TextInput
            type="file"
            accept="image/*"
            required={preview === ''}
            className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1 file:text-sm file:font-medium"
            onChange={(event) => {
              const file = event.target.files?.[0];
              setPreview('');
              if (file) void run(async () => setPreview(await shrinkPhoto(file)));
            }}
          />
        </Field>
        {preview !== '' && (
          <img
            src={preview}
            alt="The photo you chose"
            className="mt-3 max-h-56 rounded-xl border object-contain"
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
        <Button type="submit" size="lg" disabled={busy || preview === ''}>
          Apply
        </Button>
        <span role="status" className="text-sm text-muted-foreground">
          {message}
        </span>
      </div>
      <p className="flex gap-2 text-sm text-muted-foreground sm:col-span-2">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-accent-foreground" />
        Your photo is stored privately and deleted as soon as an admin has decided.
      </p>
    </form>
  );
}

export function Discount() {
  const { data: cards } = useLoad(loadCards);
  const list = useList<Verification>('/wallet/verifications');
  const usable = (cards ?? []).filter((card) => card.status === 'ACTIVE');
  return (
    <>
      <PageHeader title="Student and senior fares">
        Show your ID once, and every ride on that card is cheaper.
      </PageHeader>
      <Panel title="Apply">
        {cards !== null && usable.length === 0 ? (
          <Notice>
            Add a card first, under <Link to="/wallet" className="font-medium underline">My cards</Link>.
          </Notice>
        ) : (
          <Apply cards={usable} reload={list.reload} />
        )}
      </Panel>
      <Panel title="Your applications">
        <ListBody list={list} empty="None yet.">
          {(items) => (
            <ul className="divide-y divide-border/60">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3.5">
                  <div>
                    <p className="font-medium">
                      {tierName(item.type)}
                      {item.institution && `, ${item.institution}`}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      <span className="font-mono">{cardNumber(item.cardUid)}</span> · ID ending{' '}
                      {item.idLast4} · sent {fullDate(item.createdAt)}
                    </p>
                    {item.rejectReason && <p className="mt-1 text-sm">{item.rejectReason}</p>}
                  </div>
                  <div className="text-right">
                    <Tag tone={STATUS[item.status][0]}>{STATUS[item.status][1]}</Tag>
                    {item.tierExpiry && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        until {lastDay(item.tierExpiry)}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
