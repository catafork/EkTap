import { useState } from 'react';
import type { FormEvent } from 'react';
import { rupeesToPaisa } from '../../shared/money';
import { ApiError, post, useApi } from '../api';
import { cardNumber, dateTime, km, rupees, tierName } from '../format';
import { PASSENGER_APP_DOWNLOAD_URL } from '../appDownload';
import { card, compactField, field, filledButton, pageTitle, tonalButton } from '../ui';

type WalletCard = {
  id: string;
  number: string;
  tier: string;
  blocked: boolean;
  balancePaisa: number;
};

type Wallet = {
  topUpLimits: { minPaisa: number; maxPaisa: number };
  cards: WalletCard[];
  trips: {
    id: string;
    cardId: string;
    status: string;
    startedAt: string;
    distanceMetres: number | null;
    farePaisa: number | null;
    busId: string;
    routeName: string;
    operatorName: string;
  }[];
  topUps: { cardId: string; amountPaisa: number; at: string }[];
};

/** Quick top-up amounts, in rupees. */
const QUICK_AMOUNTS = [100, 200, 500, 1000];

const ERRORS: Record<string, string> = {
  BAD_CARD_NUMBER:
    'That does not look like a card number. It is the letters and digits printed on the card.',
  CARD_TAKEN: 'That card is already linked to another account.',
  CARD_BLOCKED: 'This card is blocked, so it cannot be topped up.',
  BAD_TOP_UP: 'Enter an amount between the minimum and maximum top-up.',
};

function errorText(error: unknown): string {
  return error instanceof ApiError
    ? (ERRORS[error.code] ?? 'Something went wrong. Try again.')
    : 'Could not reach the server.';
}

const TRIP_STATUS: Record<string, string> = {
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
        </div>
        <p className="font-mono tracking-wider text-white/85">{cardNumber(walletCard.number)}</p>
      </div>
    </div>
  );
}

function TopUp({
  walletCard,
  limits,
  onDone,
}: {
  walletCard: WalletCard;
  limits: Wallet['topUpLimits'];
  onDone: () => Promise<void>;
}) {
  const [rupeesText, setRupeesText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function topUp(amountRupees: number) {
    setBusy(true);
    setMessage('');
    try {
      await post('/wallet/topups', {
        cardId: walletCard.id,
        amountPaisa: rupeesToPaisa(amountRupees),
        requestId: crypto.randomUUID(),
      });
      await onDone();
      setRupeesText('');
      setMessage(`Added ${rupees(rupeesToPaisa(amountRupees))}.`);
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void topUp(Number(rupeesText));
  }

  if (walletCard.blocked) {
    return <p className="text-sm text-on-surface-variant">{ERRORS.CARD_BLOCKED}</p>;
  }
  return (
    <div className="space-y-3">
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
        <label className="sr-only" htmlFor={`amount-${walletCard.id}`}>
          Other amount in rupees
        </label>
        <input
          id={`amount-${walletCard.id}`}
          type="number"
          inputMode="decimal"
          min={limits.minPaisa / 100}
          max={limits.maxPaisa / 100}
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
      <p role="status" className="text-sm text-on-surface-variant">
        {message}
      </p>
    </div>
  );
}

function LinkCard({ onDone, first }: { onDone: () => Promise<void>; first: boolean }) {
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await post('/wallet/cards', { number });
      await onDone();
      setNumber('');
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className={`${card} space-y-4`}>
      <div>
        <h2 className="text-xl font-medium">
          {first ? 'Add your EkTap card' : 'Use a different card'}
        </h2>
        <p className="mt-1 text-on-surface-variant">
          {first
            ? 'Easiest: tap any NFC card on your phone in the EkTap app. Or type its number here.'
            : 'One card per account: a new card replaces this one, which keeps its balance.'}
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
        <button type="submit" disabled={busy} className={`${filledButton} h-14 sm:w-40`}>
          Add card
        </button>
      </div>
      <p role="status" className="text-sm text-error">
        {message}
      </p>
    </form>
  );
}

export function Wallet() {
  const { data, failed, reload } = useApi<Wallet>('/wallet');

  if (data === null) {
    return failed ? (
      <p role="alert">Could not load your wallet. Check your connection and reload.</p>
    ) : (
      <p className="text-on-surface-variant">Loading…</p>
    );
  }

  const total = data.cards.reduce((sum, walletCard) => sum + walletCard.balancePaisa, 0);
  const numberOf = new Map(data.cards.map((walletCard) => [walletCard.id, walletCard.number]));

  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className={pageTitle}>Wallet</h1>
          <p className="mt-1 text-on-surface-variant">
            Top up here, then tap your card on the conductor’s phone when you ride.
          </p>
        </div>
        {data.cards.length > 1 && (
          <p className="text-right">
            <span className="block text-sm text-on-surface-variant">All cards</span>
            <span className="text-3xl font-medium">{rupees(total)}</span>
          </p>
        )}
      </div>

      <p className="rounded-2xl bg-warning-container px-5 py-3 text-sm text-on-surface">
        Demo mode: top-ups add balance without a real payment.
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
            <section key={walletCard.id} className={`${card} space-y-5`}>
              <CardFace walletCard={walletCard} />
              <TopUp walletCard={walletCard} limits={data.topUpLimits} onDone={reload} />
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
              <p className="mt-4 text-on-surface-variant">
                No trips yet. Tap your card on the conductor’s phone when you board.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-outline-variant/60">
                {data.trips.map((trip) => (
                  <li key={trip.id} className="flex items-center justify-between gap-4 py-3">
                    <span>
                      <span className="block font-medium">{trip.routeName}</span>
                      <span className="block text-sm text-on-surface-variant">
                        {dateTime(trip.startedAt)} · {trip.operatorName} · {km(trip.distanceMetres)}
                        {data.cards.length > 1 &&
                          ` · ${cardNumber(numberOf.get(trip.cardId) ?? '')}`}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-medium">
                        {trip.farePaisa === null ? '—' : `− ${rupees(trip.farePaisa)}`}
                      </span>
                      <span className="block text-sm text-on-surface-variant">
                        {TRIP_STATUS[trip.status] ?? trip.status}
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
              <p className="mt-4 text-on-surface-variant">No top-ups yet.</p>
            ) : (
              <ul className="mt-4 divide-y divide-outline-variant/60">
                {data.topUps.map((topUp, index) => (
                  <li key={index} className="flex justify-between gap-4 py-3">
                    <span className="text-sm text-on-surface-variant">{dateTime(topUp.at)}</span>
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
