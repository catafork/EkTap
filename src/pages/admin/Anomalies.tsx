import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Bus, CreditCard, MapPin } from 'lucide-react';
import type { Anomaly, AnomalyKind } from '../../../shared/api';
import { post, useList, withQuery } from '@/api';
import { Button } from '@/components/Button';
import { SeverityTag } from '@/components/severity';
import {
  ActionDialog,
  Field,
  Filters,
  ListBody,
  PageHeader,
  Panel,
  Plate,
  Select,
  Tag,
  textOf,
  TextInput,
  TextLink,
} from '@/components/kit';
import { cardNumber, count, dateTime, rupees } from '@/format';

const KINDS: Record<AnomalyKind, string> = {
  CARD_IN_TWO_PLACES: 'Card in two places',
  REVOKED_PHONE: 'Signed-out phone in use',
  BALANCE_FAR_BELOW: 'Balance far below the limit',
  PHONE_CLOCK: 'Phone clock is wrong',
  RIDERS_LEFT_OPEN: 'Riders left on board',
  FARE_DIFFERS: 'Phone showed another fare',
  REJECTED_TAP: 'Tap that could not be used',
};

/** What usually settles each kind. It comes first and is filled. The others only need a look. */
const USUAL: Partial<Record<AnomalyKind, 'card' | 'phone'>> = {
  CARD_IN_TWO_PLACES: 'card',
  BALANCE_FAR_BELOW: 'card',
  REVOKED_PHONE: 'phone',
};

const map = (lat: number, lng: number) =>
  `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=14/${lat}/${lng}`;

/** What a phone sent, in words. It can be anything at all, so each part is looked at first. */
function sentRows(event: string): [string, ReactNode][] {
  let tap: Record<string, unknown>;
  try {
    tap = Object(JSON.parse(event)) as Record<string, unknown>;
  } catch {
    return [];
  }
  const { type, cardUid, deviceTs, odometerKm } = tap;
  const rows: [string, ReactNode][] = [];
  if (type === 'ON' || type === 'OFF') rows.push(['Tap', type === 'ON' ? 'Tapped on' : 'Tapped off']);
  if (typeof cardUid === 'string') {
    rows.push(['Card', <span className="font-mono break-all">{cardNumber(cardUid)}</span>]);
  }
  if (typeof deviceTs === 'string' && !Number.isNaN(Date.parse(deviceTs))) {
    rows.push(['The phone said', dateTime(deviceTs)]);
  }
  if (typeof odometerKm === 'number') rows.push(['Odometer', `${odometerKm} km`]);
  return rows;
}

/** The facts behind a flag. What is in `evidence` depends on the kind: see docs/API.md. */
function Evidence({ anomaly }: { anomaly: Anomaly }) {
  // The server writes these shapes, one for each kind.
  const evidence = anomaly.evidence as {
    taps: { at: string; type: string; lat: number; lng: number; plate: string }[];
    runs: { run: string; riders: number; endedAt: string }[];
    tripId: string | null;
    phoneFarePaisa: number;
    serverFarePaisa: number;
    balancePaisa: number;
    phoneSaid: string;
    serverReceivedAt: string;
    phonePairedAt: string;
    revokedAt: string;
    tapsBefore: number;
    tapsAfter: number;
    reason: string;
    event: string;
  };
  const rows: [string, ReactNode][] = {
    CARD_IN_TWO_PLACES: (): [string, ReactNode][] =>
      evidence.taps.map((tap) => [
        dateTime(tap.at),
        <>
          <Plate>{tap.plate}</Plate> {tap.type === 'ON' ? 'tapped on' : 'tapped off'}{' '}
          <a
            href={map(tap.lat, tap.lng)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            <MapPin className="size-3.5" />
            where
          </a>
        </>,
      ]),
    FARE_DIFFERS: (): [string, ReactNode][] => [
      ['The phone showed', rupees(evidence.phoneFarePaisa)],
      ['The card was charged', rupees(evidence.serverFarePaisa)],
      [
        'Trip',
        evidence.tripId && (
          <TextLink to={`/admin/trips/${evidence.tripId}`}>Open it</TextLink>
        ),
      ],
    ],
    BALANCE_FAR_BELOW: (): [string, ReactNode][] => [['Balance then', rupees(evidence.balancePaisa)]],
    PHONE_CLOCK: (): [string, ReactNode][] => [
      ['The phone said', dateTime(evidence.phoneSaid)],
      ['The server got it', dateTime(evidence.serverReceivedAt)],
      ['Signed in', dateTime(evidence.phonePairedAt)],
    ],
    REVOKED_PHONE: (): [string, ReactNode][] => [
      ['Signed out', dateTime(evidence.revokedAt)],
      ['Taps from before that', `${evidence.tapsBefore}, charged`],
      ['Taps from after that', `${evidence.tapsAfter}, not charged`],
    ],
    RIDERS_LEFT_OPEN: (): [string, ReactNode][] =>
      evidence.runs.map((run) => [dateTime(run.endedAt), count(run.riders, 'rider')]),
    REJECTED_TAP: (): [string, ReactNode][] => [
      ['Why', evidence.reason],
      ...sentRows(evidence.event),
      [
        'What was sent',
        <details>
          <summary className="font-semibold text-primary">Show it as it came</summary>
          <code className="text-xs break-all">{evidence.event}</code>
        </details>,
      ],
    ],
  }[anomaly.kind]();
  return (
    <dl className="grid gap-x-4 gap-y-1.5 rounded-xl bg-muted/60 p-3 text-sm sm:grid-cols-[auto_1fr]">
      {rows.map(([label, value], index) => (
        <div key={index} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Action({
  label,
  title,
  description,
  danger = false,
  isUsual = false,
  isOnlyLook = false,
  onSubmit,
}: {
  label: string;
  title: string;
  description: string;
  danger?: boolean;
  isUsual?: boolean;
  /** Nothing else is expected for this kind. */
  isOnlyLook?: boolean;
  onSubmit: (note: string) => Promise<void>;
}) {
  return (
    <ActionDialog
      trigger={
        <Button variant={isUsual ? 'danger' : isOnlyLook ? 'outline' : 'ghost'}>{label}</Button>
      }
      title={title}
      description={description}
      submit={label}
      danger={danger}
      onSubmit={(form) => onSubmit(textOf(form, 'note'))}
    >
      <Field label="Note" hint="Kept with the flag and in the audit log.">
        <TextInput name="note" required maxLength={200} autoComplete="off" />
      </Field>
    </ActionDialog>
  );
}

function AnomalyItem({ anomaly, reload }: { anomaly: Anomaly; reload: () => Promise<void> }) {
  const { card, phone } = anomaly;
  const act = (action: string) => async (note: string) => {
    await post(`/admin/anomalies/${anomaly.id}/${action}`, { note });
    await reload();
  };
  const isOnlyLook = USUAL[anomaly.kind] === undefined;
  const dismiss = (
    <Action
      label="Dismiss"
      isOnlyLook={isOnlyLook}
      title="Nothing is wrong?"
      description="Closes the flag. Nothing else changes."
      onSubmit={act('dismiss')}
    />
  );
  return (
    <li className="space-y-3 py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityTag severity={anomaly.severity} />
        <span className="text-sm font-semibold">{KINDS[anomaly.kind]}</span>
        <span className="ml-auto text-xs text-muted-foreground">{dateTime(anomaly.createdAt)}</span>
      </div>
      <p>{anomaly.summary}</p>
      <Evidence anomaly={anomaly} />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        {card && (
          <Link to={`/admin/cards/${card.uid}`} className="flex min-h-11 items-center gap-1.5 hover:text-primary md:min-h-7">
            <CreditCard className="size-4" />
            <span className="font-mono">{cardNumber(card.uid)}</span>
            {card.status === 'BLOCKED' && <Tag tone="bad">Blocked</Tag>}
          </Link>
        )}
        {phone && (
          <span className="flex items-center gap-1.5">
            <Bus className="size-4" />
            {phone.driverName} <Plate>{phone.plate}</Plate>
            {phone.status === 'REVOKED' && <Tag>Signed out</Tag>}
          </span>
        )}
      </div>
      {anomaly.status === 'OPEN' ? (
        <div className="flex flex-wrap gap-2">
          {isOnlyLook ? dismiss : null}
          {card?.status === 'ACTIVE' && (
            <Action
              label="Block the card"
              isUsual={USUAL[anomaly.kind] === 'card'}
              title={`Block ${cardNumber(card.uid)}?`}
              description="Phones refuse it after their next sync."
              danger
              onSubmit={act('block-card')}
            />
          )}
          {phone?.status === 'ACTIVE' && (
            <Action
              label="Sign out the phone"
              isUsual={USUAL[anomaly.kind] === 'phone'}
              title={`Sign out ${phone.driverName}’s phone?`}
              description="It stops taking fares. Taps it made before now still arrive for 24 hours."
              danger
              onSubmit={act('revoke-phone')}
            />
          )}
          {isOnlyLook ? null : dismiss}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {anomaly.status === 'DISMISSED' ? 'Dismissed' : 'Dealt with'}
          {anomaly.closedByEmail && ` by ${anomaly.closedByEmail}`}
          {anomaly.closedAt && `, ${dateTime(anomaly.closedAt)}`}: {anomaly.note}
        </p>
      )}
    </li>
  );
}

export function Anomalies() {
  const [status, setStatus] = useState('OPEN');
  const [kind, setKind] = useState('');
  const [severity, setSeverity] = useState('');
  const list = useList<Anomaly>(withQuery('/admin/anomalies', { status, kind, severity }));
  return (
    <>
      <PageHeader title="Anomalies">
        Things that look wrong, found by fixed rules. A flag never changes a fare or blocks anything by
        itself: you decide.
      </PageHeader>
      <Panel>
        <Filters
          inUse={[status !== 'OPEN', kind !== '', severity !== ''].filter(Boolean).length}
          className="sm:grid-cols-3"
        >
          <Field label="Status">
            <Select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="OPEN">Open</option>
              <option value="DISMISSED">Dismissed</option>
              <option value="RESOLVED">Dealt with</option>
              <option value="">All</option>
            </Select>
          </Field>
          <Field label="Kind">
            <Select value={kind} onChange={(event) => setKind(event.target.value)}>
              <option value="">All</option>
              {Object.entries(KINDS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Severity">
            <Select value={severity} onChange={(event) => setSeverity(event.target.value)}>
              <option value="">All</option>
              <option value="HIGH">Serious</option>
              <option value="MEDIUM">Look into it</option>
              <option value="LOW">Minor</option>
            </Select>
          </Field>
        </Filters>
        <ListBody list={list} empty="Nothing here.">
          {(items) => (
            <ul className="divide-y divide-border/60">
              {items.map((anomaly) => (
                <AnomalyItem key={anomaly.id} anomaly={anomaly} reload={list.reload} />
              ))}
            </ul>
          )}
        </ListBody>
      </Panel>
    </>
  );
}
