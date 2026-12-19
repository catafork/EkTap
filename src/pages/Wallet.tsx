import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import type {
  Checkout,
  OnlineProvider,
  StartTopUpResponse,
  TopUp,
  TripRecord,
  WalletOverview,
} from '../../shared/api';
import { PAISA_PER_RUPEE, rupeesToPaisa } from '../../shared/money';
import { api, errorText, post, useAction, useLoad } from '../api';
import { cardNumber, dateTime, km, rupees, tierName } from '../format';
import { PASSENGER_APP_DOWNLOAD_URL } from '../appDownload';
import { card, compactField, field, filledButton, pageTitle, tonalButton } from '../ui';

type WalletCard = WalletOverview['cards'][number];

const loadWallet = () => api<WalletOverview>('/wallet');

/** Quick top-up amounts, in rupees. */
const QUICK_AMOUNTS = [100, 200, 500, 1000];

const PROVIDER_NAME: Record<OnlineProvider, string> = {
  MOCK: 'Demo, no payment',
  ESEWA: 'eSewa (test)',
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
    PAID: `Added ${rupees(topUp.amountPaisa)}.`,
    PENDING: 'The payment is not confirmed yet. Reload this page in a minute.',
    FAILED: 'The payment did not go through. Nothing was added.',
  }[topUp.status];
}

const TRIP_STATUS: Record<TripRecord['status'], string> = {
  OPEN: 'On board',
  CLOSED: 'Completed',
  AUTO_CLOSED: 'No tap-off',
  DISPUTED: 'Under review',
};

function CardFace({ walletCard }: { walletCard: WalletCard }) {
  return (
    <div className="relative overflow-hidden rounded-3xl bg-linear-135 from-[#0b57d0] to-[#1a73e8] p-6 text-white shadow-xl shadow-[#0b57d0]/25">
      <div className="absolute -right-14 -top-14 size-44 rounded-full bg-white/10" />
      <div className="relative space-y-6">
        <div className="flex items-center justify-between">
          <span className="font-medium">EkTap card</span>
          <span className="flex gap-2">
            <span className="rounded-full bg-white/20 px-3 py-0.5 text-sm">
              {tierName(walletCard.tier)}
            </span>
            {walletCard.blocked && (
              <span className="rounded-full bg-[#b3261e] px-3 py-0.5 text-sm">Blocked</span>
            )}
          </span>
        </div>
        <div>
          <p className="text-sm text-white/85">Balance</p>
          <p className="text-4xl font-medium">{rupees(walletCard.balancePaisa)}</p>
          <p className="mt-1 text-xs text-white/85">
            {walletCard.balanceUpdatedAt === null
              ? 'No money on it yet.'
              : `As of ${dateTime(walletCard.balanceUpdatedAt)}. A ride on a bus without internet shows up later.`}
          </p>
        </div>
        <p className="font-mono tracking-wider text-white/85">{cardNumber(walletCard.uid)}</p>
      </div>
    </div>
  );
}

function TopUpForm({
  walletCard,
  limits,
  providers,
  onDone,
}: {
  walletCard: WalletCard;
  limits: WalletOverview['topUpLimits'];
  providers: OnlineProvider[];
  onDone: () => Promise<void>;
}) {
  const [rupeesText, setRupeesText] = useState('');
  const [provider, setProvider] = useState<OnlineProvider>(
    providers.includes('MOCK') ? 'MOCK' : 'ESEWA',
  );
  const { busy, message, run } = useAction(onDone);

  async function topUp(amountRupees: number) {
    const amountPaisa = rupeesToPaisa(amountRupees);
    const added = await run(async () => {
      const { topUp: started, checkout } = await post<StartTopUpResponse>('/wallet/topups', {
        cardUid: walletCard.uid,
        amountPaisa,
        provider,
      });
      // The demo provider has no page to go to: it says "paid" as soon as it is asked.
      if (provider === 'MOCK') await post(`/wallet/topups/${started.id}/check`);
      else goToCheckout(checkout);
    }, provider === 'MOCK' ? `Added ${rupees(amountPaisa)}.` : 'Opening eSewa…');
    if (added) setRupeesText('');
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void topUp(Number(rupeesText));
  }

  if (walletCard.blocked) {
    return (
      <p className="text-sm text-muted-foreground">
        This card is blocked, so it cannot be topped up.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {providers.length > 1 && (
        <label className="flex items-center gap-3 text-sm text-muted-foreground">
          <span className="shrink-0">Pay with</span>
          <select
            value={provider}
            onChange={(event) => setProvider(event.target.value as OnlineProvider)}
            className={compactField}
          >
            {providers.map((name) => (
              <option key={name} value={name}>
                {PROVIDER_NAME[name]}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {QUICK_AMOUNTS.map((amount) => (
          <button
            key={amount}
            type="button"
            disabled={busy}
            onClick={() => void topUp(amount)}
            className={tonalButton}
          >
            + {rupees(rupeesToPaisa(amount))}
          </button>
        ))}
      </div>
      <form onSubmit={submit} className="flex gap-2">
        <label className="sr-only" htmlFor={`amount-${walletCard.uid}`}>
          Other amount in rupees
        </label>
        <input
          id={`amount-${walletCard.uid}`}
          type="number"
          inputMode="decimal"
          min={limits.minPaisa / PAISA_PER_RUPEE}
          max={limits.maxPaisa / PAISA_PER_RUPEE}
          step="1"
          required
          placeholder={`Other amount (${rupees(limits.minPaisa)} – ${rupees(limits.maxPaisa)})`}
          value={rupeesText}
          onChange={(event) => setRupeesText(event.target.value)}
          className={compactField}
        />
        <button type="submit" disabled={busy} className={filledButton}>
          Top up
        </button>
      </form>
      {walletCard.pendingTopUpsPaisa > 0 && (
        <p className="text-sm text-muted-foreground">
          {rupees(walletCard.pendingTopUpsPaisa)} is waiting for a payment to be confirmed.
        </p>
      )}
      <p role="status" className="text-sm text-muted-foreground">
        {message}
      </p>
    </div>
  );
}

function LinkCard({ onDone, first }: { onDone: () => Promise<void>; first: boolean }) {
  const [number, setNumber] = useState('');
  const [code, setCode] = useState('');
  const { busy, message, run } = useAction(onDone);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await run(() => post('/wallet/cards', { cardUid: number, code }))) {
      setNumber('');
      setCode('');
    }
  }

  return (
    <form onSubmit={submit} className={`${card} space-y-4`}>
      <div>
        <h2 className="text-xl font-medium">
          {first ? 'Add your EkTap card' : 'Add another card'}
        </h2>
        <p className="mt-1 text-muted-foreground">
          Easiest: tap any new NFC card on your phone in the EkTap app, or type its number here. A
          card that has been used before also needs the linking code from EkTap.
        </p>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="sr-only" htmlFor="card-number">
          Card number
        </label>
        <input
          id="card-number"
          required
          autoComplete="off"
          placeholder="e.g. 04DE 0000 0000 0001"
          value={number}
          onChange={(event) => setNumber(event.target.value)}
          className={`${field} font-mono uppercase placeholder:normal-case`}
        />
        <label className="sr-only" htmlFor="card-code">
          Linking code, if the card has been used before
        </label>
        <input
          id="card-code"
          autoComplete="off"
          placeholder="Code, if used before"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          className={`${field} font-mono uppercase placeholder:normal-case sm:w-64`}
        />
        <button type="submit" disabled={busy} className={`${filledButton} h-11 sm:w-40`}>
          Add card
        </button>
      </div>
      <p role="status" className="text-sm text-destructive">
        {message}
      </p>
    </form>
  );
}

export function Wallet() {
  const { data, failed, reload } = useLoad(loadWallet);
  const [params, setParams] = useSearchParams();
  const [returned, setReturned] = useState('');

  // Back from the payment page: /wallet?topup=<id>.
  const topUpId = params.get('topup');
  useEffect(() => {
    if (topUpId === null) return;
    setReturned('Checking your payment…');
    post<TopUp>(`/wallet/topups/${encodeURIComponent(topUpId)}/check`)
      .then(outcome, errorText)
      .then((text) => {
        setReturned(text);
        setParams({}, { replace: true });
        return reload();
      });
  }, [topUpId, setParams, reload]);

  if (data === null) {
    return failed ? (
      <p role="alert">Could not load your wallet. Check your connection and reload.</p>
    ) : (
      <p className="text-muted-foreground">Loading…</p>
    );
  }

  const total = data.cards.reduce((sum, walletCard) => sum + walletCard.balancePaisa, 0);

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>Wallet</h1>
          <p className="mt-1 text-muted-foreground">
            Top up here, then tap your card on the conductor’s phone when you ride.
          </p>
        </div>
        {data.cards.length > 1 && (
          <p className="text-right">
            <span className="block text-sm text-muted-foreground">All cards</span>
            <span className="text-3xl font-medium">{rupees(total)}</span>
          </p>
        )}
      </div>

      {returned !== '' && (
        <p role="status" className="rounded-2xl bg-accent px-5 py-3 text-accent-foreground">
          {returned}
        </p>
      )}

      <p className="rounded-2xl bg-warning text-warning-foreground px-5 py-3 text-sm">
        {data.providers.includes('MOCK')
          ? 'Demo mode: top-ups add balance without a real payment.'
          : 'Top-ups go through eSewa’s test shop. No real money is taken.'}
      </p>

      <section className="flex flex-col gap-4 rounded-3xl bg-linear-135 from-[#0b57d0] to-[#1a73e8] p-6 text-white sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-medium">Top up from your phone</h2>
          <p className="text-white/85">
            The EkTap app for Android: sign in with this email and add money in one tap.
          </p>
        </div>
        <a
          href={PASSENGER_APP_DOWNLOAD_URL}
          className="inline-flex h-12 shrink-0 items-center justify-center rounded-full bg-white px-6 font-medium whitespace-nowrap text-[#0b57d0] transition hover:bg-white/90"
        >
          Get the EkTap app
        </a>
      </section>

      {data.cards.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-2">
          {data.cards.map((walletCard) => (
            <section key={walletCard.uid} className={`${card} space-y-5`}>
              <CardFace walletCard={walletCard} />
              <TopUpForm
                walletCard={walletCard}
                limits={data.topUpLimits}
                providers={data.providers}
                onDone={reload}
              />
            </section>
          ))}
        </div>
      )}

      <LinkCard onDone={reload} first={data.cards.length === 0} />

      {data.cards.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <section className={card}>
            <h2 className="text-xl font-medium">Recent trips</h2>
            {data.trips.length === 0 ? (
              <p className="mt-4 text-muted-foreground">
                No trips yet. Tap your card on the conductor’s phone when you board.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-border/60">
                {data.trips.map((trip) => (
                  <li key={trip.id} className="flex items-center justify-between gap-4 py-3">
                    <span>
                      <span className="block font-medium">{trip.route.name}</span>
                      <span className="block text-sm text-muted-foreground">
                        {dateTime(trip.startedAt)} · {trip.operatorName} · {km(trip.distanceMetres)}
                        {data.cards.length > 1 && ` · ${cardNumber(trip.cardUid)}`}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-medium">
                        {trip.farePaisa === null ? '—' : `− ${rupees(trip.farePaisa)}`}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {TRIP_STATUS[trip.status]}
                        {(trip.discountPaisa ?? 0) > 0 &&
                          ` · saved ${rupees(trip.discountPaisa ?? 0)}`}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className={card}>
            <h2 className="text-xl font-medium">Top-ups</h2>
            {data.topUps.length === 0 ? (
              <p className="mt-4 text-muted-foreground">No top-ups yet.</p>
            ) : (
              <ul className="mt-4 divide-y divide-border/60">
                {data.topUps.map((topUp) => (
                  <li key={topUp.id} className="flex justify-between gap-4 py-3">
                    <span className="text-sm text-muted-foreground">{dateTime(topUp.paidAt ?? topUp.createdAt)}</span>
                    <span className="font-medium text-success">+ {rupees(topUp.amountPaisa)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
