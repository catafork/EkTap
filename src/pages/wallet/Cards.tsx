import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Plus, Smartphone } from 'lucide-react';
import type {
  Checkout,
  OnlineProvider,
  StartTopUpResponse,
  TopUp,
  WalletOverview,
} from '../../../shared/api';
import { PAISA_PER_RUPEE } from '../../../shared/money';
import { errorText, post, useAction, useApi, useList } from '@/api';
import { PASSENGER_APP_DOWNLOAD_URL } from '@/appDownload';
import { Button } from '@/components/ui/button';
import {
  ActionDialog,
  Empty,
  Field,
  ListBody,
  LoadFailed,
  Loading,
  Notice,
  PageHeader,
  Panel,
  Select,
  Tag,
  TextInput,
  textOf,
} from '@/components/kit';
import type { Tone } from '@/components/kit';
import { TripStatus } from '@/components/trips';
import { cardNumber, dateTime, km, lastDay, paisaFrom, rupees, tierName } from '@/format';
import { Logo } from '@/Logo';

type Card = WalletOverview['cards'][number];
type Reload = () => Promise<void>;

/** Quick top-up amounts, in rupees. */
const QUICK_AMOUNTS = [100, 200, 500, 1000];

const PROVIDER_NAME: Record<OnlineProvider, string> = {
  MOCK: 'Demo, no payment',
  ESEWA: 'eSewa (test shop)',
};

/** Leave for the provider's payment page, the way a form would. */
function goToCheckout({ url, method, fields }: Checkout) {
  const form = document.createElement('form');
  form.action = url;
  form.method = method;
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  form.submit();
}

/** What became of a top-up, for someone back from the payment page. */
function outcome(topUp: TopUp): string {
  if (topUp.held) {
    return 'Your payment arrived, but the card is full. EkTap has the money and will add it for you.';
  }
  return {
    PAID: `${rupees(topUp.amountPaisa)} is on your card.`,
    PENDING: 'The payment is not confirmed yet. Use Check again under Top-ups in a minute.',
    FAILED: 'The payment did not go through. Nothing was added.',
  }[topUp.status];
}

function CardFace({ card }: { card: Card }) {
  const hasDiscount = card.tier === 'STUDENT' || card.tier === 'SENIOR';
  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-linear-135 p-5 text-white shadow-lg ${
        card.blocked ? 'from-[#5f6368] to-[#80868b]' : 'from-[#0b57d0] to-[#2b7bf3] shadow-[#0b57d0]/20'
      }`}
    >
      <div className="absolute -top-14 -right-14 size-44 rounded-full bg-white/10" />
      <div className="relative flex min-h-40 flex-col justify-between gap-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 font-medium">
            <Logo tone="onBrand" className="size-6" />
            EkTap
          </span>
          <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-medium">
            {card.blocked ? 'Blocked' : tierName(card.tier)}
          </span>
        </div>
        <div>
          <p className="text-xs text-white/85">Balance</p>
          <p className="text-3xl font-semibold tracking-tight tabular-nums">
            {rupees(card.balancePaisa)}
          </p>
        </div>
        <div className="flex flex-wrap justify-between gap-x-4 text-xs text-white/85">
          <span className="font-mono text-sm tracking-wider">{cardNumber(card.uid)}</span>
          {hasDiscount && <span>{tierName(card.tier)} fare until {lastDay(card.tierExpiry)}</span>}
        </div>
      </div>
    </div>
  );
}

function TopUpForm({ card, wallet, reload }: { card: Card; wallet: WalletOverview; reload: Reload }) {
  const { providers, topUpLimits: limits } = wallet;
  const [amount, setAmount] = useState('');
  const [provider, setProvider] = useState<OnlineProvider>(
    providers.includes('MOCK') ? 'MOCK' : 'ESEWA',
  );
  const { busy, message, run } = useAction(reload);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const amountPaisa = paisaFrom(amount);
    const added = await run(
      async () => {
        const { topUp, checkout } = await post<StartTopUpResponse>('/wallet/topups', {
          cardUid: card.uid,
          amountPaisa,
          provider,
        });
        // The demo provider has no page to go to: it says "paid" as soon as it is asked.
        if (provider === 'MOCK') await post(`/wallet/topups/${topUp.id}/check`);
        else goToCheckout(checkout);
      },
      provider === 'MOCK' ? `Added ${rupees(amountPaisa)}.` : 'Opening eSewa…',
    );
    if (added) setAmount('');
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-4 gap-2">
        {QUICK_AMOUNTS.map((quick) => (
          <button
            key={quick}
            type="button"
            aria-pressed={amount === String(quick)}
            onClick={() => setAmount(String(quick))}
            className="h-9 rounded-lg border text-sm font-medium tabular-nums transition-colors hover:bg-muted aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground"
          >
            {quick}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <TextInput
          type="number"
          inputMode="numeric"
          aria-label="Amount in rupees"
          min={limits.minPaisa / PAISA_PER_RUPEE}
          max={limits.maxPaisa / PAISA_PER_RUPEE}
          step={1}
          required
          placeholder="Amount in rupees"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        {providers.length > 1 && (
          <Select
            aria-label="Pay with"
            value={provider}
            onChange={(event) => setProvider(event.target.value as OnlineProvider)}
            className="sm:w-44"
          >
            {providers.map((name) => (
              <option key={name} value={name}>
                {PROVIDER_NAME[name]}
              </option>
            ))}
          </Select>
        )}
      </div>
      <Button type="submit" size="lg" disabled={busy} className="h-10 w-full">
        Top up{amount !== '' && ` Rs ${amount}`}
      </Button>
      <p role="status" className="text-sm text-muted-foreground">
        {message}
        {message === '' &&
          card.pendingTopUpsPaisa > 0 &&
          `${rupees(card.pendingTopUpsPaisa)} is waiting for a payment to be confirmed.`}
      </p>
    </form>
  );
}

function CardPanel({ card, wallet, reload }: { card: Card; wallet: WalletOverview; reload: Reload }) {
  return (
    <section className="space-y-4 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
      <CardFace card={card} />
      <p className="text-xs text-muted-foreground">
        {card.balanceUpdatedAt === null
          ? 'No money on it yet.'
          : `As of ${dateTime(card.balanceUpdatedAt)}. A ride on a bus without internet is taken off later.`}
      </p>
      {card.blocked ? (
        <Notice tone="warning">
          This card is blocked. Your balance is safe. Ask EkTap to unblock it, or for a new card that
          gets the balance.
        </Notice>
      ) : (
        <TopUpForm card={card} wallet={wallet} reload={reload} />
      )}
      <div className="flex gap-2 border-t pt-3">
        {!card.blocked && (
          <ActionDialog
            trigger={<Button variant="ghost">I lost this card</Button>}
            title="Block this card?"
            description="Nobody can ride on it any more. Buses without internet find out when they are back online. Your balance is kept, and EkTap can move it to a new card."
            submit="Block it"
            danger
            onSubmit={async () => {
              await post(`/wallet/cards/${card.uid}/report-lost`);
              await reload();
            }}
          />
        )}
        <ActionDialog
          trigger={<Button variant="ghost">Remove</Button>}
          title="Remove this card from your account?"
          description="The balance stays on the card. To add it again you need a linking code from EkTap."
          submit="Remove it"
          danger
          onSubmit={async () => {
            await post(`/wallet/cards/${card.uid}/unlink`);
            await reload();
          }}
        />
      </div>
    </section>
  );
}

function AddCard({ reload }: { reload: Reload }) {
  return (
    <ActionDialog
      trigger={
        <Button size="lg">
          <Plus />
          Add a card
        </Button>
      }
      title="Add a card"
      description="Any new NFC card works. Easiest is to tap it on your phone in the EkTap app."
      submit="Add card"
      onSubmit={async (form) => {
        await post('/wallet/cards', { cardUid: textOf(form, 'number'), code: textOf(form, 'code') });
        await reload();
      }}
    >
      <Field label="Card number">
        <TextInput
          name="number"
          required
          autoComplete="off"
          placeholder="04DE 0000 0000 0001"
          className="font-mono uppercase placeholder:normal-case"
        />
      </Field>
      <Field label="Linking code" hint="Only for a card that has been used before. EkTap gives it to you.">
        <TextInput name="code" autoComplete="off" className="font-mono uppercase" />
      </Field>
    </ActionDialog>
  );
}

const TOP_UP_STATUS: Record<TopUp['status'], [Tone, string]> = {
  PAID: ['good', 'Paid'],
  PENDING: ['warning', 'Not confirmed'],
  FAILED: ['neutral', 'Not paid'],
};

function TopUps({ list, reload }: { list: ReturnType<typeof useList<TopUp>>; reload: Reload }) {
  const { busy, message, run } = useAction(reload);
  return (
    <Panel title="Top-ups">
      <ListBody list={list} empty="No top-ups yet.">
        {(topUps) => (
          <ul className="divide-y divide-border/60">
            {topUps.map((topUp) => (
              <li key={topUp.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-medium tabular-nums">{rupees(topUp.amountPaisa)}</p>
                  <p className="text-xs text-muted-foreground">
                    {dateTime(topUp.createdAt)}
                    {topUp.receiptNumber && ` · receipt ${topUp.receiptNumber}`}
                  </p>
                </div>
                {topUp.status === 'PENDING' ? (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => void run(() => post(`/wallet/topups/${topUp.id}/check`))}
                  >
                    Check again
                  </Button>
                ) : (
                  <Tag tone={topUp.held ? 'warning' : TOP_UP_STATUS[topUp.status][0]}>
                    {topUp.held ? 'Held by EkTap' : TOP_UP_STATUS[topUp.status][1]}
                  </Tag>
                )}
              </li>
            ))}
          </ul>
        )}
      </ListBody>
      <p role="status" className="text-sm text-destructive">
        {message}
      </p>
    </Panel>
  );
}

export function Cards() {
  const { data: wallet, failed, reload: reloadWallet } = useApi<WalletOverview>('/wallet');
  const topUps = useList<TopUp>('/wallet/topups?limit=10');
  const [params, setParams] = useSearchParams();
  const [returned, setReturned] = useState('');
  const reloadTopUps = topUps.reload;
  const reload = async () => {
    await Promise.all([reloadWallet(), reloadTopUps()]);
  };

  // Back from the payment page: /wallet?topup=<id>.
  const topUpId = params.get('topup');
  useEffect(() => {
    if (topUpId === null) return;
    setReturned('Checking your payment…');
    post<TopUp>(`/wallet/topups/${encodeURIComponent(topUpId)}/check`)
      .then(outcome, errorText)
      .then(async (text) => {
        setReturned(text);
        setParams({}, { replace: true });
        await Promise.all([reloadWallet(), reloadTopUps()]);
      });
  }, [topUpId, setParams, reloadWallet, reloadTopUps]);

  if (wallet === null) {
    return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  }
  return (
    <>
      <PageHeader title="My cards" actions={<AddCard reload={reload} />}>
        Top up here, then tap your card on the conductor’s phone when you get on and off.
      </PageHeader>
      {returned !== '' && <Notice>{returned}</Notice>}
      <Notice tone="warning">
        {wallet.providers.includes('MOCK')
          ? 'Demo mode: top-ups add balance without a real payment.'
          : 'Top-ups go through eSewa’s test shop. No real money is taken.'}
      </Notice>
      {wallet.cards.length === 0 ? (
        <Panel>
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-6 text-center">
            <Logo className="size-12" />
            <h2 className="text-lg font-semibold">Add your first card</h2>
            <p className="text-muted-foreground">
              Use the EkTap app to tap any new NFC card, or type its number here. It becomes your bus
              card straight away.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <AddCard reload={reload} />
              <Button asChild variant="outline" size="lg">
                <a href={PASSENGER_APP_DOWNLOAD_URL}>
                  <Smartphone />
                  Get the app
                </a>
              </Button>
            </div>
          </div>
        </Panel>
      ) : (
        <>
          <div className="grid items-start gap-6 xl:grid-cols-2">
            {wallet.cards.map((card) => (
              <CardPanel key={card.uid} card={card} wallet={wallet} reload={reload} />
            ))}
          </div>
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <Panel
              title="Latest trips"
              actions={
                <Link to="/wallet/trips" className="text-sm font-medium text-primary hover:underline">
                  See all
                </Link>
              }
            >
              {wallet.trips.length === 0 ? (
                <Empty>No trips yet.</Empty>
              ) : (
                <ul className="divide-y divide-border/60">
                  {wallet.trips.slice(0, 5).map((trip) => (
                    <li key={trip.id} className="flex items-center justify-between gap-3 py-3">
                      <div>
                        <p className="font-medium">{trip.route.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {dateTime(trip.startedAt)} · {km(trip.distanceMetres)}
                        </p>
                      </div>
                      {trip.farePaisa === null ? (
                        <TripStatus status={trip.status} />
                      ) : (
                        <span className="font-medium tabular-nums">{rupees(trip.farePaisa)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <TopUps list={topUps} reload={reload} />
          </div>
        </>
      )}
    </>
  );
}
