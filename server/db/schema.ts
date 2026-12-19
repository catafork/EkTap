/**
 * The database. Money columns are integer paisa.
 *
 * Every table has row level security on and no policies, so Supabase's browser
 * key can read and write nothing. Express connects as the table owner, which
 * row level security does not apply to.
 *
 * The ids of operators, vehicles, routes, trips, cards and devices are the
 * same strings a card record carries, so they share its length limits.
 */

import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  CARD_ID_MAX_LENGTH,
  DEVICE_ID_MAX_LENGTH,
  OPERATOR_MAX_LENGTH,
  ROUTE_MAX_LENGTH,
  TIERS,
  TRIP_ID_MAX_LENGTH,
  VEHICLE_MAX_LENGTH,
} from '../../shared/cardRecord.js';
import type { FareSlab } from '../../shared/fares.js';
import { ROLES } from '../../shared/roles.js';

const paisa = (name: string) => bigint(name, { mode: 'number' });
const time = (name: string) => timestamp(name, { withTimezone: true });

export const roleEnum = pgEnum('role', ROLES);
export const tierEnum = pgEnum('tier', TIERS);
export const vehicleKindEnum = pgEnum('vehicle_kind', ['TEMPO', 'BUS']);
export const deviceStatusEnum = pgEnum('device_status', ['ACTIVE', 'REVOKED']);
export const cardStatusEnum = pgEnum('card_status', ['ACTIVE', 'BLOCKED']);
export const tapKindEnum = pgEnum('tap_kind', ['TAP_IN', 'TAP_OUT', 'TOP_UP']);
export const tapStatusEnum = pgEnum('tap_status', ['ACCEPTED', 'REJECTED']);
export const tripStatusEnum = pgEnum('trip_status', ['OPEN', 'CLOSED', 'AUTO_CLOSED', 'DISPUTED']);
export const readerEventTypeEnum = pgEnum('reader_event_type', ['ON', 'OFF', 'END', 'CANCEL']);
export const readerEventStatusEnum = pgEnum('reader_event_status', [
  'ACCEPTED',
  'UNKNOWN_CARD',
  'NO_OPEN_TRIP',
]);
export const payoutStatusEnum = pgEnum('payout_status', ['PENDING', 'PAID']);
export const ledgerKindEnum = pgEnum('ledger_kind', ['TOP_UP', 'FARE', 'PAYOUT', 'REVERSAL']);
export const ledgerAccountEnum = pgEnum('ledger_account', [
  'EXTERNAL_CASH',
  'CARD_FLOAT',
  'OPERATOR_PAYABLE',
  'DRIVER_PAYABLE',
  'PAYOUTS',
]);

export const profiles = pgTable(
  'profiles',
  {
    /** Our own id for the person. Accounts made before Clerk keep their old Supabase Auth id. */
    id: uuid('id').primaryKey(),
    /** Their Clerk user id, set the first time they sign in with Clerk. */
    clerkId: text('clerk_id').unique(),
    /** Their verified email, from Clerk. How an account made before Clerk is found again. */
    email: text('email'),
    role: roleEnum('role').notNull().default('PASSENGER'),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('profiles_email_key').on(sql`lower(${table.email})`)],
).enableRLS();

export const operators = pgTable('operators', {
  id: varchar('id', { length: OPERATOR_MAX_LENGTH }).primaryKey(),
  name: text('name').notNull(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => profiles.id),
  isDemo: boolean('is_demo').notNull().default(false),
  /** Printed on the sticker a conductor's phone is paired with. Null: no pairing. */
  pairingCode: text('pairing_code').unique(),
}).enableRLS();

export const fareTables = pgTable(
  'fare_tables',
  {
    region: text('region').notNull(),
    effectiveFrom: time('effective_from').notNull(),
    slabs: jsonb('slabs').$type<readonly FareSlab[]>().notNull(),
    aboveTopSlabPaisa: paisa('above_top_slab_paisa').notNull(),
  },
  (table) => [primaryKey({ columns: [table.region, table.effectiveFrom] })],
).enableRLS();

export const routes = pgTable('routes', {
  id: varchar('id', { length: ROUTE_MAX_LENGTH }).primaryKey(),
  name: text('name').notNull(),
  /** Which fare_tables region this route is charged under. */
  fareRegion: text('fare_region').notNull(),
}).enableRLS();

/** The stops along a route, in order. The conductor app shows the nearest one. */
export const routeStops = pgTable(
  'route_stops',
  {
    routeId: varchar('route_id', { length: ROUTE_MAX_LENGTH })
      .notNull()
      .references(() => routes.id),
    seq: integer('seq').notNull(),
    name: text('name').notNull(),
    nameNe: text('name_ne'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    metresFromStart: integer('metres_from_start').notNull(),
  },
  (table) => [primaryKey({ columns: [table.routeId, table.seq] })],
).enableRLS();

export const vehicles = pgTable('vehicles', {
  id: varchar('id', { length: VEHICLE_MAX_LENGTH }).primaryKey(),
  operatorId: varchar('operator_id', { length: OPERATOR_MAX_LENGTH })
    .notNull()
    .references(() => operators.id),
  routeId: varchar('route_id', { length: ROUTE_MAX_LENGTH })
    .notNull()
    .references(() => routes.id),
  kind: vehicleKindEnum('kind').notNull(),
}).enableRLS();

export const devices = pgTable(
  'devices',
  {
    id: varchar('id', { length: DEVICE_ID_MAX_LENGTH }).primaryKey(),
    vehicleId: varchar('vehicle_id', { length: VEHICLE_MAX_LENGTH })
      .notNull()
      .references(() => vehicles.id),
    driverName: text('driver_name').notNull(),
    /** As shared/crypto.ts exportPublicKey writes it. Set for a device that signs cards. */
    publicKey: text('public_key').unique(),
    /** SHA-256 of the bearer token of a conductor phone, which reads card ids only. */
    tokenHash: text('token_hash').unique(),
    status: deviceStatusEnum('status').notNull().default('ACTIVE'),
  },
  (table) => [
    check(
      'devices_one_credential',
      sql`(${table.publicKey} is not null) <> (${table.tokenHash} is not null)`,
    ),
  ],
).enableRLS();

export const cards = pgTable(
  'cards',
  {
    id: varchar('id', { length: CARD_ID_MAX_LENGTH }).primaryKey(),
    tagSerial: text('tag_serial').notNull().unique(),
    tier: tierEnum('tier').notNull(),
    tierExpiry: time('tier_expiry').notNull(),
    /** Null for a card nobody has linked to a login. */
    holderId: uuid('holder_id').references(() => profiles.id),
    status: cardStatusEnum('status').notNull().default('ACTIVE'),
    lastSeenCounter: integer('last_seen_counter').notNull().default(0),
    lastSeenBalancePaisa: paisa('last_seen_balance_paisa').notNull().default(0),
    /**
     * When the balance, tier or status last changed, so a phone can ask for only
     * what is new. postTransaction sets it for a balance; a trigger in the
     * trip_owner migration sets it for the rest.
     */
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [index('cards_updated_at').on(table.updatedAt)],
).enableRLS();

export const trips = pgTable(
  'trips',
  {
    id: varchar('id', { length: TRIP_ID_MAX_LENGTH }).primaryKey(),
    cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH })
      .notNull()
      .references(() => cards.id),
    vehicleId: varchar('vehicle_id', { length: VEHICLE_MAX_LENGTH })
      .notNull()
      .references(() => vehicles.id),
    /** Kept on the trip because a vehicle can later change operator or route. */
    operatorId: varchar('operator_id', { length: OPERATOR_MAX_LENGTH })
      .notNull()
      .references(() => operators.id),
    routeId: varchar('route_id', { length: ROUTE_MAX_LENGTH })
      .notNull()
      .references(() => routes.id),
    /** The phone the passenger boarded with. Its driver is the one paid. */
    deviceId: varchar('device_id', { length: DEVICE_ID_MAX_LENGTH })
      .notNull()
      .references(() => devices.id),
    /** The phone's id for the bus run. Only a tap from the same run closes the trip. */
    shiftTripId: text('shift_trip_id').notNull(),
    /** The tier the passenger boarded with. The fare uses this one. */
    tier: tierEnum('tier').notNull(),
    /** AUTO_CLOSED: nobody tapped out. The real tap-out can still arrive and correct it. */
    status: tripStatusEnum('status').notNull().default('OPEN'),
    groupSize: integer('group_size').notNull(),
    startedAt: time('started_at').notNull(),
    /** This and everything below is null while the trip is open. */
    endedAt: time('ended_at'),
    /** Also null when the trip was closed without a tap-out, because nobody knows. */
    distanceMetres: integer('distance_metres'),
    fullFarePaisa: paisa('full_fare_paisa'),
    discountPaisa: paisa('discount_paisa'),
    farePaisa: paisa('fare_paisa'),
  },
  (table) => [
    check('trips_group_size', sql`${table.groupSize} >= 1`),
    check(
      'trips_fare_adds_up',
      sql`${table.farePaisa} = ${table.fullFarePaisa} - ${table.discountPaisa}`,
    ),
    index('trips_card').on(table.cardId),
    index('trips_operator').on(table.operatorId),
    uniqueIndex('trips_one_open_per_run')
      .on(table.cardId, table.deviceId, table.shiftTripId)
      .where(sql`${table.status} = 'OPEN'`),
  ],
).enableRLS();

export const tapEvents = pgTable(
  'tap_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: tapKindEnum('kind').notNull(),
    status: tapStatusEnum('status').notNull(),
    rejectReason: text('reject_reason'),
    cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH })
      .notNull()
      .references(() => cards.id),
    deviceId: varchar('device_id', { length: DEVICE_ID_MAX_LENGTH })
      .notNull()
      .references(() => devices.id),
    /** Null for a top-up. */
    tripId: varchar('trip_id', { length: TRIP_ID_MAX_LENGTH }).references(() => trips.id),
    /** The counter on recordAfter, or on recordBefore when the tap was rejected. */
    counter: integer('counter').notNull(),
    /** The signed record exactly as it was read from the tag. */
    recordBefore: text('record_before').notNull(),
    /** The signed record written back. Null when the tap was rejected. */
    recordAfter: text('record_after'),
    tappedAt: time('tapped_at').notNull(),
    /** Later than tappedAt when the reader was offline. */
    receivedAt: time('received_at').notNull().defaultNow(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
  },
  (table) => [
    uniqueIndex('tap_events_accepted_counter')
      .on(table.cardId, table.counter)
      .where(sql`${table.status} = 'ACCEPTED'`),
    check(
      'tap_events_accepted_has_record',
      sql`${table.status} = 'REJECTED' or ${table.recordAfter} is not null`,
    ),
  ],
).enableRLS();

/**
 * A conductor phone's outbox, one row per tap it recorded. The phone reads only
 * the card's id (tag serial); the balance lives in the ledger. client_id is the
 * phone's own id for the tap, so a resent tap is recognised.
 */
export const readerEvents = pgTable(
  'reader_events',
  {
    clientId: uuid('client_id').primaryKey(),
    type: readerEventTypeEnum('type').notNull(),
    status: readerEventStatusEnum('status').notNull(),
    /** The tag serial as the phone read it. */
    cardUid: text('card_uid').notNull(),
    /** Null when no card has this tag serial. */
    cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH }).references(() => cards.id),
    deviceId: varchar('device_id', { length: DEVICE_ID_MAX_LENGTH })
      .notNull()
      .references(() => devices.id),
    /** The passenger's trip this tap opened or closed. */
    tripId: varchar('trip_id', { length: TRIP_ID_MAX_LENGTH }).references(() => trips.id),
    /** The phone's id for the bus run, from start to "end trip". */
    shiftTripId: text('shift_trip_id').notNull(),
    odometerMetres: integer('odometer_metres').notNull(),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    /** The phone's own clock, even when it is wrong. */
    tappedAt: time('tapped_at').notNull(),
    receivedAt: time('received_at').notNull().defaultNow(),
    /** The phone's clock could not be right, so the time received was used instead. */
    clockWrong: boolean('clock_wrong').notNull().default(false),
    /** What the server charged. Null for a tap-on or a rejected tap. */
    farePaisa: paisa('fare_paisa'),
  },
  (table) => [
    index('reader_events_card').on(table.cardId),
    index('reader_events_device').on(table.deviceId),
    index('reader_events_trip').on(table.tripId),
  ],
).enableRLS();

export const topups = pgTable(
  'topups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH })
      .notNull()
      .references(() => cards.id),
    /** Matches lastTopUpSequence on the card once it is applied. */
    sequence: integer('sequence').notNull(),
    amountPaisa: paisa('amount_paisa').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    /** Null until the top-up has been written to the card. */
    appliedAt: time('applied_at'),
  },
  (table) => [
    unique('topups_card_sequence').on(table.cardId, table.sequence),
    check('topups_amount', sql`${table.amountPaisa} > 0`),
  ],
).enableRLS();

/** How an operator's fares are shared with the driver. */
export const splitRules = pgTable(
  'split_rules',
  {
    operatorId: varchar('operator_id', { length: OPERATOR_MAX_LENGTH })
      .primaryKey()
      .references(() => operators.id),
    ownerPercent: integer('owner_percent').notNull(),
    driverPercent: integer('driver_percent').notNull(),
  },
  (table) => [
    check(
      'split_rules_total',
      sql`${table.ownerPercent} >= 0 and ${table.driverPercent} >= 0 and ${table.ownerPercent} + ${table.driverPercent} = 100`,
    ),
  ],
).enableRLS();

export const payouts = pgTable(
  'payouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    operatorId: varchar('operator_id', { length: OPERATOR_MAX_LENGTH })
      .notNull()
      .references(() => operators.id),
    /** Set when the driver on this device is being paid, null for the owner. */
    driverDeviceId: varchar('driver_device_id', { length: DEVICE_ID_MAX_LENGTH }).references(
      () => devices.id,
    ),
    amountPaisa: paisa('amount_paisa').notNull(),
    status: payoutStatusEnum('status').notNull().default('PENDING'),
    createdAt: time('created_at').notNull().defaultNow(),
    paidAt: time('paid_at'),
  },
  (table) => [check('payouts_amount', sql`${table.amountPaisa} > 0`)],
).enableRLS();

export const anomalies = pgTable('anomalies', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: text('kind').notNull(),
  cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH }).references(() => cards.id),
  deviceId: varchar('device_id', { length: DEVICE_ID_MAX_LENGTH }).references(() => devices.id),
  tapEventId: uuid('tap_event_id').references(() => tapEvents.id),
  details: jsonb('details').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
}).enableRLS();

/**
 * The ledger. Written only by server/ledger.ts. A trigger in the
 * append_only_ledger migration rejects every update and delete.
 */
export const ledgerTransactions = pgTable('ledger_transactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  kind: ledgerKindEnum('kind').notNull(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  /** The transaction this one cancels out. Unique, so nothing is reversed twice. */
  reversesId: uuid('reverses_id')
    .unique()
    .references((): AnyPgColumn => ledgerTransactions.id),
  createdAt: time('created_at').notNull().defaultNow(),
}).enableRLS();

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    transactionId: uuid('transaction_id')
      .notNull()
      .references(() => ledgerTransactions.id),
    account: ledgerAccountEnum('account').notNull(),
    cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH }).references(() => cards.id),
    operatorId: varchar('operator_id', { length: OPERATOR_MAX_LENGTH }).references(
      () => operators.id,
    ),
    /** Stands for the driver, who is only known by the device they drive with. */
    deviceId: varchar('device_id', { length: DEVICE_ID_MAX_LENGTH }).references(() => devices.id),
    /** Positive adds to the account, negative takes from it. */
    amountPaisa: paisa('amount_paisa').notNull(),
  },
  (table) => [
    check('ledger_entries_amount', sql`${table.amountPaisa} <> 0`),
    check(
      'ledger_entries_account_ref',
      sql`(${table.cardId} is not null) = (${table.account} = 'CARD_FLOAT')
        and (${table.operatorId} is not null) = (${table.account} = 'OPERATOR_PAYABLE')
        and (${table.deviceId} is not null) = (${table.account} = 'DRIVER_PAYABLE')`,
    ),
    index('ledger_entries_transaction').on(table.transactionId),
    index('ledger_entries_card').on(table.cardId),
    index('ledger_entries_operator').on(table.operatorId),
    index('ledger_entries_device').on(table.deviceId),
  ],
).enableRLS();

/**
 * Sign-in tickets waiting for the EkTap app. The app opens the website's
 * /app-sign-in with a random state; once the passenger signs in there, the
 * website leaves a one-time Clerk ticket here under that state, and the app
 * collects it. Each row is read once and lasts two minutes.
 */
export const appSignIns = pgTable('app_sign_ins', {
  state: text('state').primaryKey(),
  ticket: text('ticket').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
}).enableRLS();

export const paymentProviderEnum = pgEnum('payment_provider', ['ESEWA', 'KHALTI']);
export const paymentStatusEnum = pgEnum('payment_status', ['PENDING', 'PAID', 'FAILED']);

/**
 * A top-up paid through eSewa or Khalti. The money reaches the card only once
 * the gateway itself says the payment is complete (server/payments.ts). The id
 * is eSewa's transaction_uuid and Khalti's purchase_order_id.
 */
export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH })
      .notNull()
      .references(() => cards.id),
    holderId: uuid('holder_id')
      .notNull()
      .references(() => profiles.id),
    provider: paymentProviderEnum('provider').notNull(),
    amountPaisa: paisa('amount_paisa').notNull(),
    status: paymentStatusEnum('status').notNull().default('PENDING'),
    /** Khalti's pidx, set once Khalti has accepted the payment. */
    providerRef: text('provider_ref'),
    createdAt: time('created_at').notNull().defaultNow(),
    settledAt: time('settled_at'),
  },
  (table) => [
    check('payments_amount_positive', sql`${table.amountPaisa} > 0`),
    index('payments_holder').on(table.holderId),
  ],
).enableRLS();
