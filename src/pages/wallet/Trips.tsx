import { useState } from 'react';
import type { WalletTrip } from '../../../shared/api';
import { useList, withQuery } from '@/api';
import { ListBody, PageHeader, Panel, TextInput } from '@/components/kit';
import { TripStatus } from '@/components/trips';
import { cardNumber, dateTime, km, rupees } from '@/format';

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
                <li key={trip.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div className="min-w-0">
                    <p className="font-medium">{trip.route.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {dateTime(trip.startedAt)} · {trip.plate} · {km(trip.distanceMetres)} ·{' '}
                      <span className="font-mono">{cardNumber(trip.cardUid)}</span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-medium tabular-nums">
                      {trip.farePaisa === null ? <TripStatus status={trip.status} /> : rupees(trip.farePaisa)}
                    </p>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {trip.status === 'AUTO_CLOSED' && 'No tap-off, so the top fare. '}
                      {(trip.discountPaisa ?? 0) > 0 && (
                        <span className="text-success">
                          {rupees(trip.discountPaisa ?? 0)} off {rupees(trip.fullFarePaisa ?? 0)}
                        </span>
                      )}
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
