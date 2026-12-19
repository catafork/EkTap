import { useState } from 'react';
import type { WalletCard, WalletTrip } from '../../../shared/api';
import { listOf, useList, useLoad, withQuery } from '@/api';
import { ListBody, LoadFailed, PageHeader, Panel, Plate, Select, TextLink } from '@/components/kit';
import { RideLine } from '@/components/RideLine';
import { TripStatus } from '@/components/trips';
import { cardNumber } from '@/format';
import { useLocale } from '@/i18n/lang';

const loadCards = () => listOf<WalletCard>('/wallet/cards');

export function Trips() {
  const { t, money, dateTime } = useLocale();
  const [cardUid, setCardUid] = useState('');
  const cards = useLoad(loadCards);
  const list = useList<WalletTrip>(withQuery('/wallet/trips', { cardUid }));
  return (
    <>
      <PageHeader
        title={t('Trips', 'यात्राहरू')}
        actions={
          cards.data !== null &&
          cards.data.length > 1 && (
            <Select
              aria-label={t('Which card', 'कुन कार्ड')}
              value={cardUid}
              onChange={(event) => setCardUid(event.target.value)}
              className="w-auto max-w-full"
            >
              <option value="">{t('All cards', 'सबै कार्ड')}</option>
              {cards.data.map(({ uid }) => (
                <option key={uid} value={uid}>
                  {cardNumber(uid)}
                </option>
              ))}
            </Select>
          )
        }
      >
        {t(
          'Every ride on your cards. A ride on a bus without internet shows up once the bus is back online.',
          'तपाईंका कार्डबाट भएका सबै यात्रा। इन्टरनेट नभएको बसको यात्रा बस फेरि अनलाइन भएपछि देखिन्छ।',
        )}
      </PageHeader>
      {cards.data === null && cards.failed && (
        <LoadFailed
          what={t('Could not load your cards to choose from.', 'छान्नका लागि कार्डहरू लोड भएनन्।')}
          onRetry={() => void cards.reload()}
        />
      )}
      <Panel>
        <ListBody
          list={list}
          empty={t(
            'No trips yet. Tap your card on the conductor’s phone when you board.',
            'अहिलेसम्म कुनै यात्रा छैन। बस चढ्दा सहचालकको फोनमा कार्ड छुवाउनुहोस्।',
          )}
          action={<TextLink to="/wallet">{t('See my cards', 'मेरा कार्ड हेर्नुहोस्')}</TextLink>}
        >
          {(trips) => (
            <ul className="divide-y">
              {trips.map((trip) => (
                <li
                  key={trip.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 py-3.5 sm:grid-cols-[minmax(0,1fr)_auto_8rem] sm:gap-x-6"
                >
                  <div className="min-w-0">
                    <p className="font-semibold">{trip.route.name}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
                      <Plate>{trip.plate}</Plate> {dateTime(trip.startedAt)}
                    </p>
                  </div>
                  <span className="text-sm max-sm:order-last max-sm:col-span-2">
                    <RideLine metres={trip.distanceMetres} />
                  </span>
                  <div className="text-right">
                    <p className="font-display text-xl font-bold tabular-nums">
                      {trip.farePaisa === null ? (
                        <TripStatus status={trip.status} />
                      ) : (
                        money(trip.farePaisa)
                      )}
                    </p>
                    {trip.discountPaisa !== null && trip.discountPaisa > 0 && (
                      <p className="text-sm text-muted-foreground tabular-nums">
                        {t(`${money(trip.discountPaisa)} off`, `${money(trip.discountPaisa)} छुट`)}
                      </p>
                    )}
                  </div>
                  {trip.status === 'AUTO_CLOSED' && (
                    <p className="col-span-full text-sm text-muted-foreground">
                      {t('No tap-off, so the top fare.', 'ट्याप अफ नभएकाले सबैभन्दा बढी भाडा।')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
