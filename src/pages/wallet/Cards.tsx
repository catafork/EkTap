import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { Loader2, Plus } from 'lucide-react';
import type {
  Checkout,
  OnlineProvider,
  StartTopUpResponse,
  TopUp,
  WalletOverview,
} from '../../../shared/api';
import { PAISA_PER_RUPEE } from '../../../shared/money';
import { errorText, post, useAction, useApi, useList } from '@/api';
import { Button } from '@/components/Button';
import { CardFace } from '@/components/CardFace';
import {
  ActionDialog,
  Empty,
  Field,
  ListBody,
  LoadFailed,
  Loading,
  Notice,
  Outcome,
  PageHeader,
  Panel,
  Select,
  Tag,
  TextInput,
  TextLink,
  textOf,
} from '@/components/kit';
import type { Tone } from '@/components/kit';
import { RideLine } from '@/components/RideLine';
import { TripStatus } from '@/components/trips';
import { paisaFrom } from '@/format';
import { useLocale } from '@/i18n/lang';
import type { Lang } from '@/i18n/lang';
import { Logo } from '@/Logo';

type Locale = ReturnType<typeof useLocale>;
type Card = WalletOverview['cards'][number];
type Reload = () => Promise<void>;

/** Quick top-up amounts, in rupees. */
const QUICK_AMOUNTS = [100, 200, 500, 1000];

const PROVIDER_NAME: Record<OnlineProvider, Record<Lang, string>> = {
  MOCK: { en: 'Demo, no payment', ne: 'डेमो, भुक्तानी हुँदैन' },
  ESEWA: { en: 'eSewa (test shop)', ne: 'eSewa (परीक्षण पसल)' },
  KHALTI: { en: 'Khalti (test shop)', ne: 'Khalti (परीक्षण पसल)' },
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
function outcome(topUp: TopUp, { t, money }: Locale): [Tone, string] {
  if (topUp.held) {
    return [
      'warning',
      t(
        'Your payment arrived, but the card is full. EkTap has the money and will add it for you.',
        'तपाईंको भुक्तानी आइपुग्यो, तर कार्ड भरिएको छ। रकम EkTap सँग छ, र पछि कार्डमा थपिनेछ।',
      ),
    ];
  }
  const amount = money(topUp.amountPaisa);
  const said: Record<TopUp['status'], [Tone, string]> = {
    PAID: ['good', t(`${amount} is on your card.`, `${amount} तपाईंको कार्डमा थपियो।`)],
    PENDING: [
      'warning',
      t(
        'The payment is not confirmed yet. Use Check again under Top-ups in a minute.',
        'भुक्तानी अझै पक्का भएको छैन। एक मिनेटपछि ‘थपिएको रकम’ मा गएर फेरि जाँच्नुहोस्।',
      ),
    ],
    FAILED: [
      'bad',
      t(
        'The payment did not go through. Nothing was added.',
        'भुक्तानी भएन। कार्डमा केही थपिएको छैन।',
      ),
    ],
  };
  return said[topUp.status];
}

function TopUpForm({ card, wallet, reload }: { card: Card; wallet: WalletOverview; reload: Reload }) {
  const { lang, t, money, number } = useLocale();
  const { providers, topUpLimits: limits } = wallet;
  const [amount, setAmount] = useState('');
  const [provider, setProvider] = useState<OnlineProvider>(
    providers.includes('MOCK') ? 'MOCK' : 'ESEWA',
  );
  const { busy, result, run } = useAction(reload);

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
      provider === 'MOCK'
        ? t(`Added ${money(amountPaisa)}.`, `${money(amountPaisa)} थपियो।`)
        : t('Opening eSewa…', 'eSewa खुल्दैछ…'),
    );
    if (added) setAmount('');
  }

  return (
    <form onSubmit={submit} className="space-y-2.5">
      <h2 className="text-xl font-bold">{t('Top up', 'रकम थप्नुहोस्')}</h2>
      <div className="grid grid-cols-4 gap-2">
        {QUICK_AMOUNTS.map((quick) => (
          <button
            key={quick}
            type="button"
            aria-pressed={amount === String(quick)}
            onClick={() => setAmount(String(quick))}
            className="h-11 rounded-xl bg-accent font-display font-bold text-accent-foreground tabular-nums transition-colors hover:bg-accent/70 aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          >
            {number(quick)}
          </button>
        ))}
      </div>
      <TextInput
        type="number"
        inputMode="numeric"
        aria-label={t('Amount in rupees', 'रकम, रुपैयाँमा')}
        min={limits.minPaisa / PAISA_PER_RUPEE}
        max={limits.maxPaisa / PAISA_PER_RUPEE}
        step={1}
        required
        placeholder={t('Or another amount in rupees', 'वा अर्को रकम, रुपैयाँमा')}
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        className="md:h-11"
      />
      {providers.length > 1 && (
        <Select
          aria-label={t('Pay with', 'भुक्तानीको तरिका')}
          value={provider}
          onChange={(event) => setProvider(event.target.value as OnlineProvider)}
          className="md:h-11"
        >
          {providers.map((name) => (
            <option key={name} value={name}>
              {PROVIDER_NAME[name][lang]}
            </option>
          ))}
        </Select>
      )}
      <Button type="submit" size="lg" disabled={busy} className="w-full text-base md:h-11">
        {busy && <Loader2 className="animate-spin" />}
        {amount === ''
          ? t('Top up', 'रकम थप्नुहोस्')
          : t(`Top up Rs ${amount}`, `रु. ${number(amount)} थप्नुहोस्`)}
      </Button>
      <Outcome result={result} />
      <p className="text-sm text-muted-foreground">
        {providers.includes('MOCK')
          ? t(
              'Demo mode: top-ups add balance without a real payment.',
              'डेमो मोड: साँचो भुक्तानी बिना नै रकम थपिन्छ।',
            )
          : t(
              'Top-ups go through eSewa’s test shop. No real money is taken.',
              'रकम eSewa को परीक्षण पसलबाट थपिन्छ। साँचो पैसा काटिँदैन।',
            )}
      </p>
      {card.pendingTopUpsPaisa > 0 && (
        <Notice tone="warning">
          {t(
            `${money(card.pendingTopUpsPaisa)} is waiting for a payment to be confirmed.`,
            `${money(card.pendingTopUpsPaisa)} को भुक्तानी पक्का हुन बाँकी छ।`,
          )}
        </Notice>
      )}
    </form>
  );
}

/** Every card as a small plate, to change between them. */
function CardChoice({
  cards,
  value,
  onChange,
}: {
  cards: Card[];
  value: string;
  onChange: (uid: string) => void;
}) {
  const { t, money } = useLocale();
  return (
    <div
      role="group"
      aria-label={t('Which card', 'कुन कार्ड')}
      className="flex max-w-md gap-2 overflow-x-auto [scrollbar-width:none]"
    >
      {cards.map((card) => (
        <button
          key={card.uid}
          type="button"
          aria-pressed={card.uid === value}
          onClick={() => onChange(card.uid)}
          className="flex min-h-11 flex-1 items-center justify-between gap-3 rounded-xl border-2 border-transparent bg-card px-3 text-sm whitespace-nowrap transition-colors hover:bg-secondary aria-pressed:border-primary"
        >
          <span className="font-mono">···{card.uid.slice(-4)}</span>
          <span className="font-bold tabular-nums">{money(card.balancePaisa)}</span>
        </button>
      ))}
    </div>
  );
}

function CardActions({ card, reload }: { card: Card; reload: Reload }) {
  const { t } = useLocale();
  return (
    <div className="-mx-3.5 flex flex-wrap gap-1">
      {!card.blocked && (
        <ActionDialog
          trigger={<Button variant="ghost">{t('I lost this card', 'यो कार्ड हरायो')}</Button>}
          title={t('Block this card?', 'यो कार्ड ब्लक गर्ने?')}
          description={t(
            'Nobody can ride on it any more. Buses without internet find out when they are back online. Your balance is kept, and EkTap can move it to a new card.',
            'अब यसबाट कसैले यात्रा गर्न सक्दैन। इन्टरनेट नभएका बसले फेरि अनलाइन भएपछि थाहा पाउँछन्। तपाईंको ब्यालेन्स सुरक्षित रहन्छ, र EkTap ले नयाँ कार्डमा सार्न सक्छ।',
          )}
          submit={t('Block it', 'ब्लक गर्नुहोस्')}
          danger
          onSubmit={async () => {
            await post(`/wallet/cards/${card.uid}/report-lost`);
            await reload();
          }}
        />
      )}
      <ActionDialog
        trigger={<Button variant="ghost">{t('Remove', 'हटाउनुहोस्')}</Button>}
        title={t('Remove this card from your account?', 'यो कार्ड तपाईंको खाताबाट हटाउने?')}
        description={t(
          'The balance stays on the card. To add it again you need a linking code from EkTap.',
          'ब्यालेन्स कार्डमै रहन्छ। फेरि थप्न EkTap बाट लिङ्क कोड चाहिन्छ।',
        )}
        submit={t('Remove it', 'हटाउनुहोस्')}
        danger
        onSubmit={async () => {
          await post(`/wallet/cards/${card.uid}/unlink`);
          await reload();
        }}
      />
    </div>
  );
}

/** One card at a time, with the one form that puts money on it. */
function CardDesk({ wallet, reload }: { wallet: WalletOverview; reload: Reload }) {
  const { t, dateTime } = useLocale();
  const [chosenUid, setChosenUid] = useState('');
  const { cards } = wallet;
  const card = cards.find(({ uid }) => uid === chosenUid) ?? cards[0];
  return (
    <div className="grid grid-cols-1 items-start gap-x-8 gap-y-4 md:grid-cols-2 lg:gap-x-12">
      <div className="space-y-3">
        {cards.length > 1 && <CardChoice cards={cards} value={card.uid} onChange={setChosenUid} />}
        <CardFace {...card} />
      </div>
      <div className="space-y-3">
        {card.blocked ? (
          <Notice tone="warning">
            {t(
              'This card is blocked. Your balance is safe. Ask EkTap to unblock it, or for a new card that gets the balance.',
              'यो कार्ड ब्लक छ। तपाईंको ब्यालेन्स सुरक्षित छ। EkTap लाई ब्लक हटाउन वा ब्यालेन्स सार्न नयाँ कार्ड दिन भन्नुहोस्।',
            )}
          </Notice>
        ) : (
          <TopUpForm key={card.uid} card={card} wallet={wallet} reload={reload} />
        )}
        <p className="text-sm text-muted-foreground">
          {card.balanceUpdatedAt === null
            ? t('No money on it yet.', 'यसमा अहिलेसम्म रकम छैन।')
            : t(
                `Balance as of ${dateTime(card.balanceUpdatedAt)}. A ride on a bus without internet is taken off later.`,
                `${dateTime(card.balanceUpdatedAt)} सम्मको ब्यालेन्स। इन्टरनेट नभएको बसको भाडा पछि काटिन्छ।`,
              )}
        </p>
        <CardActions key={`${card.uid} actions`} card={card} reload={reload} />
      </div>
    </div>
  );
}

function AddCard({ reload }: { reload: Reload }) {
  const { t } = useLocale();
  return (
    <ActionDialog
      trigger={
        <Button size="lg">
          <Plus />
          {t('Add a card', 'कार्ड थप्नुहोस्')}
        </Button>
      }
      title={t('Add a card', 'कार्ड थप्नुहोस्')}
      description={t(
        'Any new NFC card works. A conductor can tap it under Check balance to show its number.',
        'जुनसुकै नयाँ एनएफसी कार्ड चल्छ। सहचालकले ‘Check balance’ मा छुवाएर यसको नम्बर देखाउन सक्छन्।',
      )}
      submit={t('Add card', 'थप्नुहोस्')}
      onSubmit={async (form) => {
        await post('/wallet/cards', { cardUid: textOf(form, 'number'), code: textOf(form, 'code') });
        await reload();
      }}
    >
      <Field label={t('Card number', 'कार्ड नम्बर')}>
        <TextInput
          name="number"
          required
          autoComplete="off"
          placeholder="04DE 0000 0000 0001"
          className="font-mono uppercase placeholder:normal-case"
        />
      </Field>
      <Field
        label={t('Linking code', 'लिङ्क कोड')}
        hint={t(
          'Only for a card that has been used before. EkTap gives it to you.',
          'पहिले प्रयोग भइसकेको कार्डका लागि मात्र। EkTap ले दिन्छ।',
        )}
      >
        <TextInput name="code" autoComplete="off" className="font-mono uppercase" />
      </Field>
    </ActionDialog>
  );
}

const TOP_UP_STATUS: Record<TopUp['status'], [Tone, Record<Lang, string>]> = {
  PAID: ['good', { en: 'Paid', ne: 'भुक्तानी भयो' }],
  PENDING: ['warning', { en: 'Not confirmed', ne: 'पक्का भएन' }],
  FAILED: ['neutral', { en: 'Not paid', ne: 'भुक्तानी भएन' }],
};

function TopUps({ list, reload }: { list: ReturnType<typeof useList<TopUp>>; reload: Reload }) {
  const { lang, t, money, dateTime } = useLocale();
  const { busy, result, run } = useAction(reload);
  return (
    <Panel title={t('Top-ups', 'थपिएको रकम')}>
      <Outcome result={result} />
      <ListBody
        list={list}
        empty={t(
          'No top-ups yet. Choose an amount above to add the first.',
          'अहिलेसम्म रकम थपिएको छैन। माथि रकम छानेर थप्नुहोस्।',
        )}
      >
        {(topUps) => (
          <ul className="divide-y">
            {topUps.map((topUp) => (
              <li key={topUp.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="font-semibold tabular-nums">{money(topUp.amountPaisa)}</p>
                  <p className="text-xs text-muted-foreground">
                    {dateTime(topUp.createdAt)}
                    {topUp.receiptNumber && ` · ${t('receipt', 'रसिद')} ${topUp.receiptNumber}`}
                  </p>
                </div>
                {topUp.status === 'PENDING' ? (
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() => void run(() => post(`/wallet/topups/${topUp.id}/check`))}
                  >
                    {t('Check again', 'फेरि जाँच्नुहोस्')}
                  </Button>
                ) : (
                  <Tag tone={topUp.held ? 'warning' : TOP_UP_STATUS[topUp.status][0]}>
                    {topUp.held
                      ? t('Held by EkTap', 'EkTap सँग छ')
                      : TOP_UP_STATUS[topUp.status][1][lang]}
                  </Tag>
                )}
              </li>
            ))}
          </ul>
        )}
      </ListBody>
    </Panel>
  );
}

function LatestTrips({ trips }: { trips: WalletOverview['trips'] }) {
  const { t, money, dateTime } = useLocale();
  return (
    <Panel
      title={t('Latest trips', 'पछिल्ला यात्रा')}
      actions={<TextLink to="/wallet/trips">{t('See all', 'सबै हेर्नुहोस्')}</TextLink>}
    >
      {trips.length === 0 ? (
        <Empty>
          {t(
            'No trips yet. Tap your card on the conductor’s phone when you board.',
            'अहिलेसम्म कुनै यात्रा छैन। बस चढ्दा सहचालकको फोनमा कार्ड छुवाउनुहोस्।',
          )}
        </Empty>
      ) : (
        <ul className="divide-y">
          {trips.slice(0, 5).map((trip) => (
            <li key={trip.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-semibold">{trip.route.name}</p>
                <p className="mb-1 text-xs text-muted-foreground">{dateTime(trip.startedAt)}</p>
                <span className="text-sm">
                  <RideLine metres={trip.distanceMetres} />
                </span>
              </div>
              {trip.farePaisa === null ? (
                <TripStatus status={trip.status} />
              ) : (
                <span className="font-display text-lg font-bold tabular-nums">
                  {money(trip.farePaisa)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** How far the check of a payment is, for someone back from the payment page. */
type Returned = TopUp | { problem: unknown } | 'CHECKING' | null;

function ReturnNotice({ returned }: { returned: Returned }) {
  const locale = useLocale();
  if (returned === null) return null;
  if (returned === 'CHECKING') {
    return <Notice>{locale.t('Checking your payment…', 'तपाईंको भुक्तानी जाँचिँदैछ…')}</Notice>;
  }
  if ('problem' in returned) {
    return <Notice tone="bad">{errorText(returned.problem, locale.lang)}</Notice>;
  }
  const [tone, text] = outcome(returned, locale);
  return <Notice tone={tone}>{text}</Notice>;
}

export function Cards() {
  const { t } = useLocale();
  const { data: wallet, failed, reload: reloadWallet } = useApi<WalletOverview>('/wallet');
  const topUps = useList<TopUp>('/wallet/topups?limit=10');
  const [params, setParams] = useSearchParams();
  const [returned, setReturned] = useState<Returned>(null);
  const reloadTopUps = topUps.reload;
  const reload = async () => {
    await Promise.all([reloadWallet(), reloadTopUps()]);
  };

  // Back from the payment page: /wallet?topup=<id>.
  const topUpId = params.get('topup');
  useEffect(() => {
    if (topUpId === null) return;
    setReturned('CHECKING');
    post<TopUp>(`/wallet/topups/${encodeURIComponent(topUpId)}/check`)
      .catch((problem: unknown) => ({ problem }))
      .then(async (answer) => {
        setReturned(answer);
        setParams({}, { replace: true });
        await Promise.all([reloadWallet(), reloadTopUps()]);
      });
  }, [topUpId, setParams, reloadWallet, reloadTopUps]);

  if (wallet === null) {
    return failed ? <LoadFailed onRetry={() => void reload()} /> : <Loading />;
  }
  return (
    <>
      <PageHeader title={t('My cards', 'मेरा कार्डहरू')} actions={<AddCard reload={reload} />} />
      <ReturnNotice returned={returned} />
      {wallet.cards.length === 0 ? (
        <Panel>
          <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-6 text-center">
            <Logo className="size-12" />
            <h2 className="text-xl font-bold">
              {t('Add your first card', 'आफ्नो पहिलो कार्ड थप्नुहोस्')}
            </h2>
            <p className="text-muted-foreground">
              {t(
                'Any new NFC card works. Ask a conductor to tap it under Check balance to see its number, and type that here. It becomes your bus card straight away.',
                'जुनसुकै नयाँ एनएफसी कार्ड चल्छ। सहचालकलाई ‘Check balance’ मा छुवाउन भनेर नम्बर हेर्नुहोस्, र यहाँ लेख्नुहोस्। त्यो तुरुन्तै तपाईंको बस कार्ड बन्छ।',
              )}
            </p>
            <AddCard reload={reload} />
          </div>
        </Panel>
      ) : (
        <>
          <CardDesk wallet={wallet} reload={reload} />
          <div className="grid grid-cols-1 items-start gap-x-8 gap-y-6 lg:grid-cols-2">
            <LatestTrips trips={wallet.trips} />
            <TopUps list={topUps} reload={reload} />
          </div>
        </>
      )}
    </>
  );
}
