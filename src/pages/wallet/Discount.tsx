import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router';
import { Loader2, ShieldCheck } from 'lucide-react';
import type { ApplyRequest, Verification, WalletCard } from '../../../shared/api';
import { TIER_DISCOUNT_PERCENT } from '../../../shared/fares';
import { listOf, post, ShownError, useAction, useList, useLoad } from '@/api';
import { Button } from '@/components/Button';
import {
  Field,
  ListBody,
  LoadFailed,
  Notice,
  Outcome,
  PageHeader,
  Panel,
  Select,
  Tag,
  textOf,
  TextInput,
} from '@/components/kit';
import type { Tone } from '@/components/kit';
import { cardNumber } from '@/format';
import { useLocale } from '@/i18n/lang';
import type { Lang } from '@/i18n/lang';
import { shrinkPhoto } from '@/photo';

const STATUS: Record<Verification['status'], [Tone, Record<Lang, string>]> = {
  PENDING: ['info', { en: 'Waiting for a decision', ne: 'निर्णय हुन बाँकी' }],
  APPROVED: ['good', { en: 'Approved', ne: 'स्वीकृत' }],
  REJECTED: ['bad', { en: 'Not approved', ne: 'स्वीकृत भएन' }],
};

const loadCards = () => listOf<WalletCard>('/wallet/cards');

function Apply({ cards, reload }: { cards: WalletCard[]; reload: () => Promise<void> }) {
  const { t, number } = useLocale();
  const [type, setType] = useState<ApplyRequest['type']>('STUDENT');
  const [preview, setPreview] = useState('');
  const { busy, result, run } = useAction(reload);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const sent = await run(
      async () => {
        // A file can be chosen and still be one that could not be read.
        if (preview === '') {
          throw new ShownError(
            t('Choose another photo of your ID card first.', 'पहिले परिचयपत्रको अर्को फोटो छान्नुहोस्।'),
          );
        }
        const input: ApplyRequest = {
          cardUid: textOf(form, 'cardUid'),
          type,
          institution: type === 'STUDENT' ? textOf(form, 'institution') : null,
          idNumber: textOf(form, 'idNumber'),
          photo: preview,
        };
        await post('/wallet/verifications', input);
      },
      t('Sent. An admin will look at it.', 'पठाइयो। एडमिनले हेर्नेछन्।'),
    );
    if (sent) {
      element.reset();
      setPreview('');
    }
  }

  const student = number(TIER_DISCOUNT_PERCENT.STUDENT);
  const senior = number(TIER_DISCOUNT_PERCENT.SENIOR);
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label={t('Card', 'कार्ड')}>
        <Select name="cardUid" required>
          {cards.map((card) => (
            <option key={card.uid} value={card.uid}>
              {cardNumber(card.uid)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('I am a', 'म')}>
        <Select value={type} onChange={(event) => setType(event.target.value as ApplyRequest['type'])}>
          <option value="STUDENT">
            {t(`Student (${student}% off)`, `विद्यार्थी (${student}% छुट)`)}
          </option>
          <option value="SENIOR">
            {t(`Senior citizen (${senior}% off)`, `ज्येष्ठ नागरिक (${senior}% छुट)`)}
          </option>
        </Select>
      </Field>
      {type === 'STUDENT' && (
        <Field label={t('School or college', 'विद्यालय वा कलेज')}>
          <TextInput name="institution" required maxLength={100} />
        </Field>
      )}
      <Field
        label={t('ID number', 'परिचयपत्र नम्बर')}
        hint={t('Only its last 4 characters are kept.', 'अन्तिम ४ अक्षर मात्र राखिन्छ।')}
      >
        <TextInput name="idNumber" required minLength={5} maxLength={30} autoComplete="off" />
      </Field>
      <div className="sm:col-span-2">
        <Field
          label={t('Photo of your ID card', 'परिचयपत्रको फोटो')}
          hint={t('Everything on it should be easy to read.', 'त्यसमा भएको सबै कुरा सजिलै पढिनुपर्छ।')}
        >
          <TextInput
            type="file"
            accept="image/*"
            required={preview === ''}
            className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-1 file:text-sm file:font-semibold file:text-accent-foreground md:h-auto"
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
            alt={t('The photo you chose', 'तपाईंले छानेको फोटो')}
            className="mt-3 max-h-56 rounded-xl border object-contain"
          />
        )}
      </div>
      <div className="space-y-3 sm:col-span-2">
        <Outcome result={result} />
        <Button type="submit" size="lg" disabled={busy} className="max-sm:w-full">
          {busy && <Loader2 className="animate-spin" />}
          {t('Apply', 'आवेदन दिनुहोस्')}
        </Button>
        <p className="flex gap-2 text-sm text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          {t(
            'Your photo is stored privately and deleted as soon as an admin has decided.',
            'तपाईंको फोटो गोप्य राखिन्छ, र एडमिनले निर्णय गर्नेबित्तिकै मेटिन्छ।',
          )}
        </p>
      </div>
    </form>
  );
}

export function Discount() {
  const { lang, t, fullDate, lastDay, tierName } = useLocale();
  const { data: cards, failed, reload: reloadCards } = useLoad(loadCards);
  const list = useList<Verification>('/wallet/verifications');
  const usable = (cards ?? []).filter((card) => card.status === 'ACTIVE');
  return (
    <>
      <PageHeader title={t('Student and senior fares', 'विद्यार्थी र ज्येष्ठ नागरिक भाडा')}>
        {t(
          'Show your ID once, and every ride on that card is cheaper.',
          'एक पटक परिचयपत्र देखाउनुहोस्, त्यसपछि त्यो कार्डका सबै यात्रा सस्तो हुन्छन्।',
        )}
      </PageHeader>
      <Panel title={t('Apply', 'आवेदन')}>
        {cards === null ? (
          failed ? (
            <LoadFailed onRetry={() => void reloadCards()} />
          ) : (
            <div className="h-72 animate-pulse rounded-xl bg-muted" />
          )
        ) : usable.length === 0 ? (
          <Notice>
            {t('Add a card first, under', 'पहिले कार्ड थप्नुहोस्:')}{' '}
            <Link to="/wallet" className="font-bold underline underline-offset-4">
              {t('My cards', 'मेरा कार्डहरू')}
            </Link>
          </Notice>
        ) : (
          <Apply cards={usable} reload={list.reload} />
        )}
      </Panel>
      <Panel title={t('Your applications', 'तपाईंका आवेदन')}>
        <ListBody
          list={list}
          empty={t(
            'None yet. The decision shows here once you have applied.',
            'अहिलेसम्म छैन। आवेदन दिएपछि निर्णय यहाँ देखिन्छ।',
          )}
        >
          {(items) => (
            <ul className="divide-y">
              {items.map((item) => (
                <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3.5">
                  <div>
                    <p className="font-semibold">
                      {tierName(item.type)}
                      {item.institution && `, ${item.institution}`}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      <span className="font-mono">{cardNumber(item.cardUid)}</span> ·{' '}
                      {t(`ID ending ${item.idLast4}`, `परिचयपत्रको अन्त्य ${item.idLast4}`)} ·{' '}
                      {t(`sent ${fullDate(item.createdAt)}`, `${fullDate(item.createdAt)} मा पठाइएको`)}
                    </p>
                    {item.rejectReason && <p className="mt-1 text-sm">{item.rejectReason}</p>}
                  </div>
                  <div className="text-right">
                    <Tag tone={STATUS[item.status][0]}>{STATUS[item.status][1][lang]}</Tag>
                    {item.tierExpiry && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        {t(`until ${lastDay(item.tierExpiry)}`, `${lastDay(item.tierExpiry)} सम्म`)}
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
