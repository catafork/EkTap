import { useState } from 'react';
import type { WalletTrip } from '../../../shared/api';
import { useList, withQuery } from '@/api';
import { ListBody, PageHeader, Panel, Plate, TextInput } from '@/components/kit';
import { RideLine } from '@/components/RideLine';
import { TripStatus } from '@/components/trips';
import { dateTime, rupees } from '@/format';

export function Trips() {
  const [cardUid, setCardUid] = useState('');
  // Half a card number is not an error yet: ask only once it could be a whole one.
  const isWhole = /^([0-9a-f]{2}[\s:-]*){4,10}$/i.test(cardUid);
  const list = useList<WalletTrip>(
    withQuery('/wallet/trips', { cardUid: isWhole ? cardUid : undefined }),
  );
  return (
    <>
      <PageHeader title="Trips">
        Every ride on your cards. A ride on a bus without internet shows up once the bus is back
        online.
      </PageHeader>
      <Panel
        actions={
          <TextInput
            type="search"
            aria-label="Only this card"
            placeholder="Only this card number"
            value={cardUid}
            onChange={(event) => setCardUid(event.target.value)}
            className="w-64 font-mono uppercase placeholder:normal-case"
          />
        }
      >
        <ListBody list={list} empty="No trips yet. Tap your card on the conductor’s phone when you board.">
          {(trips) => (
            <ul className="divide-y divide-border/60">
              {trips.map((trip) => (
                <li key={trip.id} className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[1fr_auto_7rem] sm:items-center">
                  <div className="min-w-0">
                    <p className="font-semibold">{trip.route.name}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-muted-foreground">
                      {dateTime(trip.startedAt)} <Plate>{trip.plate}</Plate>
                    </p>
                  </div>
                  <RideLine metres={trip.distanceMetres} />
                  <div className="sm:text-right">
                    <p className="text-lg font-semibold tabular-nums">
                      {trip.farePaisa === null ? <TripStatus status={trip.status} /> : rupees(trip.farePaisa)}
                    </p>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {trip.status === 'AUTO_CLOSED' && 'No tap-off, so the top fare. '}
                      {(trip.discountPaisa ?? 0) > 0 && `${rupees(trip.discountPaisa ?? 0)} off`}
                    </p>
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
