import { useState } from 'react';
import { useParams } from 'react-router';
import { Download } from 'lucide-react';
import type { Payout, PayoutLine } from '../../shared/api';
import { download, post, useAction, useApi, useList } from '@/api';
import { Button } from '@/components/Button';
import {
  ActionDialog,
  BackLink,
  Board,
  Cell,
  Field,
  ListBody,
  LoadFailed,
  Loading,
  Notice,
  Outcome,
  PageHeader,
  Panel,
  Plate,
  Table,
  Tag,
  TextInput,
  TextLink,
  textOf,
} from '@/components/kit';
import type { Tone } from '@/components/kit';
import { useLocale } from '@/i18n/lang';
import type { Lang } from '@/i18n/lang';

/** Whose payouts: an owner sees their own, an admin everyone's. */
type Area = 'owner' | 'admin';

const STATUS: Record<Payout['status'], [Tone, Record<Lang, string>]> = {
  SENT: ['good', { en: 'Sent', ne: 'पठाइयो' }],
  PENDING: ['warning', { en: 'Waiting', ne: 'बाँकी' }],
  FAILED: ['bad', { en: 'Failed', ne: 'असफल' }],
};

function PayoutStatus({ payout }: { payout: Payout }) {
  const { lang } = useLocale();
  return <Tag tone={STATUS[payout.status][0]}>{STATUS[payout.status][1][lang]}</Tag>;
}

function Simulated() {
  const { t } = useLocale();
  return (
    <Notice tone="warning">
      {t(
        'Payouts are simulated. The amounts are real sums from the fares, but no money is sent to a bank yet.',
        'भुक्तानी परीक्षण मात्र हो। रकम भाडाकै साँचो हिसाब हो, तर अहिले बैंकमा पैसा पठाइँदैन।',
      )}
    </Notice>
  );
}

export function PayoutList({ area }: { area: Area }) {
  const { t, money, dayOf } = useLocale();
  const list = useList<Payout>(`/${area}/payouts`);
  return (
    <>
      <PageHeader title={t('Payouts', 'भुक्तानी')}>
        {t(
          'Every night, just after midnight, EkTap works out each owner’s and driver’s share from the day’s fares.',
          'हरेक रात १२ बजेपछि EkTap ले त्यो दिनको भाडाबाट मालिक र चालकको हिस्सा हिसाब गर्छ।',
        )}
      </PageHeader>
      <Simulated />
      <Panel>
        <ListBody list={list} empty={t(
            'None yet. The first one comes the night after the first paid trip.',
            'अहिलेसम्म छैन। पहिलो यात्राको भाडा उठेको राति पहिलो भुक्तानी हुन्छ।',
          )}>
          {(payouts) => (
            <Table
              numeric={[2]}
              head={[
                t('Day', 'दिन'),
                t('Paid to', 'कसलाई'),
                t('Amount', 'रकम'),
                t('Status', 'अवस्था'),
                '',
              ]}
            >
              {payouts.map((payout) => (
                <tr key={payout.id}>
                  <Cell className="whitespace-nowrap">{dayOf(payout.day)}</Cell>
                  <Cell>
                    <span className="block font-semibold">{payout.payee.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {payout.payee.type === 'OWNER' ? t('Owner', 'मालिक') : t('Driver', 'चालक')}
                      {payout.payee.type === 'DRIVER' && ` · ${payout.operator.name}`}
                    </span>
                  </Cell>
                  <Cell className="font-bold">{money(payout.amountPaisa)}</Cell>
                  <Cell>
                    <PayoutStatus payout={payout} />
                  </Cell>
                  <Cell className="text-right">
                    <TextLink to={`/${area}/payouts/${payout.id}`}>
                      {t('Statement', 'विवरण')}
                    </TextLink>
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
  const { t, money, distance, dateTime, fullDate } = useLocale();
  const { busy, result, run } = useAction();
  const [markedFailed, setMarkedFailed] = useState(false);

  if (payout === null) return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  const upTo = fullDate(`${payout.day}T12:00:00+05:45`);
  return (
    <>
      <BackLink to={`/${area}/payouts`}>{t('All payouts', 'सबै भुक्तानी')}</BackLink>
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
              {t('Download CSV', 'CSV डाउनलोड')}
            </Button>
          </>
        }
      >
        {payout.payee.type === 'OWNER'
          ? t(`Owner payout for trips up to ${upTo}.`, `${upTo} सम्मका यात्राको मालिकको भुक्तानी।`)
          : t(`Driver payout for trips up to ${upTo}.`, `${upTo} सम्मका यात्राको चालकको भुक्तानी।`)}
      </PageHeader>
      <Simulated />
      {markedFailed && <Notice>It will be in the next payout.</Notice>}
      <Outcome result={result} />
      <Board label={t('Amount', 'रकम')} value={money(payout.amountPaisa)}>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <PayoutStatus payout={payout} />
          {payout.failureReason ?? (payout.sentAt && dateTime(payout.sentAt))}
        </p>
        {payout.transferReference && (
          <p className="text-sm">
            {t('Reference', 'सन्दर्भ नम्बर')}{' '}
            <span className="font-mono break-all">{payout.transferReference}</span>
          </p>
        )}
      </Board>
      <Panel
        title={t('What it pays for', 'केका लागि')}
        hint={t('The shares add up to the amount.', 'सबै हिस्सा जोड्दा यही रकम हुन्छ।')}
      >
        <ListBody list={lines} empty={t('Nothing.', 'केही छैन।')}>
          {(items) => (
            <Table
              numeric={[2, 3, 4]}
              head={[
                t('Trip', 'यात्रा'),
                t('Bus', 'बस'),
                t('Distance', 'दूरी'),
                t('Fare', 'भाडा'),
                t('Share', 'हिस्सा'),
              ]}
            >
              {items.map((line, index) => (
                <tr key={`${line.tripId}-${index}`}>
                  <Cell className="whitespace-nowrap">
                    {area === 'admin' && line.tripId !== null ? (
                      <TextLink to={`/admin/trips/${line.tripId}`}>
                        {dateTime(line.startedAt)}
                      </TextLink>
                    ) : (
                      dateTime(line.startedAt)
                    )}
                  </Cell>
                  <Cell>
                    <span className="md:block">{line.plate === null ? '—' : <Plate>{line.plate}</Plate>}</span>
                    <span className="block text-xs text-muted-foreground">{line.routeName}</span>
                  </Cell>
                  <Cell>{distance(line.distanceMetres)}</Cell>
                  <Cell>
                    {line.farePaisa === null ? '—' : money(line.farePaisa)}
                  </Cell>
                  <Cell className="font-bold">{money(line.sharePaisa)}</Cell>
                </tr>
              ))}
            </Table>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
