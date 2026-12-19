import { useState } from 'react';
import { Link } from 'react-router';
import { RefreshCw } from 'lucide-react';
import type { AdminTopUp, CheckPendingResponse } from '../../../shared/api';
import { post, useAction, useList, withQuery } from '@/api';
import { Button } from '@/components/ui/button';
import {
  ActionDialog,
  Cell,
  ListBody,
  Notice,
  PageHeader,
  Panel,
  Select,
  Table,
  Tag,
} from '@/components/kit';
import type { Tone } from '@/components/kit';
import { cardNumber, count, dateTime, rupees } from '@/format';

const STATUS: Record<AdminTopUp['status'], [Tone, string]> = {
  PAID: ['good', 'Paid'],
  PENDING: ['warning', 'Not confirmed'],
  FAILED: ['neutral', 'Not paid'],
};

const REVIEW: Record<NonNullable<AdminTopUp['review']>, string> = {
  OVER_LIMIT: 'Paid, but the card was full. Release it once there is room.',
  AMOUNT_DIFFERS: 'The provider reports another amount. Nothing was added.',
  UNCLEAR: 'The provider reports something unusual. Nothing was added.',
};

const PROVIDER = { CASH: 'Cash', ESEWA: 'eSewa', MOCK: 'Demo' };

export function TopUps() {
  const [review, setReview] = useState('');
  const list = useList<AdminTopUp>(withQuery('/admin/topups', { review }));
  const [checked, setChecked] = useState<CheckPendingResponse | null>(null);
  const { busy, message, run } = useAction(list.reload);
  return (
    <>
      <PageHeader
        title="Top-ups"
        actions={
          <Button
            variant="outline"
            size="lg"
            disabled={busy}
            onClick={() => void run(async () => setChecked(await post('/admin/topups/check-pending')))}
          >
            <RefreshCw />
            Check unconfirmed ones
          </Button>
        }
      >
        Money goes on a card only after the payment provider itself confirms it. To take cash, open the
        card.
      </PageHeader>
      {message !== '' && <Notice tone="bad">{message}</Notice>}
      {checked && (
        <Notice tone={checked.notAnswered > 0 ? 'warning' : 'good'}>
          Asked about {count(checked.checked, 'top-up')}: {checked.paid} paid, {checked.failed} not paid
          {checked.notAnswered > 0 && `, and the provider did not answer about ${checked.notAnswered}`}.
        </Notice>
      )}
      <Panel
        actions={
          <Select
            aria-label="Which"
            value={review}
            onChange={(event) => setReview(event.target.value)}
            className="w-52"
          >
            <option value="">All</option>
            <option value="true">Only those to look at</option>
          </Select>
        }
      >
        <ListBody list={list} empty={review ? 'Nothing to look at.' : 'None yet.'}>
          {(topUps) => (
            <Table head={['When', 'Card', 'By', 'How', 'Amount', 'Status']}>
              {topUps.map((topUp) => (
                <tr key={topUp.id}>
                  <Cell className="whitespace-nowrap">{dateTime(topUp.createdAt)}</Cell>
                  <Cell className="whitespace-nowrap">
                    <Link
                      to={`/admin/cards/${topUp.cardUid}`}
                      className="font-mono text-primary hover:underline"
                    >
                      {cardNumber(topUp.cardUid)}
                    </Link>
                  </Cell>
                  <Cell className="break-all text-muted-foreground">{topUp.createdByEmail ?? '—'}</Cell>
                  <Cell>
                    <span className="block">{PROVIDER[topUp.provider]}</span>
                    <span className="block font-mono text-xs text-muted-foreground">
                      {topUp.receiptNumber ?? topUp.providerReference}
                    </span>
                  </Cell>
                  <Cell className="font-medium tabular-nums">{rupees(topUp.amountPaisa)}</Cell>
                  <Cell>
                    <Tag tone={topUp.review ? 'warning' : STATUS[topUp.status][0]}>
                      {topUp.held ? 'On hold' : topUp.review ? 'Look at it' : STATUS[topUp.status][1]}
                    </Tag>
                    {topUp.review && (
                      <span className="mt-1 block max-w-xs text-xs text-muted-foreground">
                        {REVIEW[topUp.review]}
                      </span>
                    )}
                    {topUp.review === 'OVER_LIMIT' && (
                      <span className="mt-2 block">
                        <ActionDialog
                          trigger={<Button variant="outline">Release</Button>}
                          title={`Put ${rupees(topUp.amountPaisa)} on the card?`}
                          description="It works once the card has room for it: a card holds up to Rs 2,000."
                          submit="Release it"
                          onSubmit={async () => {
                            await post(`/admin/topups/${topUp.id}/release`);
                            await list.reload();
                          }}
                        />
                      </span>
                    )}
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
