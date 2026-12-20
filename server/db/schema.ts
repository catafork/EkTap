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
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgSequence,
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
export const operatorStatusEnum = pgEnum('operator_status', ['PENDING', 'APPROVED']);
export const vehicleStatusEnum = pgEnum('vehicle_status', ['ACTIVE', 'RETIRED']);
export const driverStatusEnum = pgEnum('driver_status', ['ACTIVE', 'DISABLED']);
export const deviceStatusEnum = pgEnum('device_status', ['ACTIVE', 'REVOKED']);
export const cardStatusEnum = pgEnum('card_status', ['ACTIVE', 'BLOCKED']);
export const tapKindEnum = pgEnum('tap_kind', ['TAP_IN', 'TAP_OUT', 'TOP_UP']);
export const tapStatusEnum = pgEnum('tap_status', ['ACCEPTED', 'REJECTED']);
export const tripStatusEnum = pgEnum('trip_status', [
  'OPEN',
  'CLOSED',
  'AUTO_CLOSED',
  'DISPUTED',
]);
export const readerEventTypeEnum = pgEnum('reader_event_type', ['ON', 'OFF', 'END', 'CANCEL']);
export const readerEventStatusEnum = pgEnum('reader_event_status', [
  'ACCEPTED',
  'UNKNOWN_CARD',
  'NO_OPEN_TRIP',
]);
/** CASH is taken by an admin. The others are in server/payments.ts. */
export const onlineProviders = ['ESEWA', 'KHALTI', 'MOCK'] as const;
export const topupProviderEnum = pgEnum('topup_provider', ['CASH', ...onlineProviders]);
export const topupStatusEnum = pgEnum('topup_status', ['PENDING', 'PAID', 'FAILED']);
export const topupReviewEnum = pgEnum('topup_review', ['OVER_LIMIT', 'AMOUNT_DIFFERS', 'UNCLEAR']);
export const anomalySeverityEnum = pgEnum('anomaly_severity', ['LOW', 'MEDIUM', 'HIGH']);
/** RESOLVED: the card was blocked or the phone revoked because of it. */
export const anomalyStatusEnum = pgEnum('anomaly_status', ['OPEN', 'DISMISSED', 'RESOLVED']);
export const verificationStatusEnum = pgEnum('verification_status', [
  'UPLOADING',
  'PENDING',
  'APPROVED',
  'REJECTED',
]);
export const payoutStatusEnum = pgEnum('payout_status', ['PENDING', 'SENT', 'FAILED']);
export const ledgerKindEnum = pgEnum('ledger_kind', [
  'TOP_UP',
  'FARE',
  'PAYOUT',
  'REVERSAL',
  'TRANSFER',
]);
export const ledgerAccountEnum = pgEnum('ledger_account', [
  'EXTERNAL_CASH',
  'CARD_FLOAT',
  'OPERATOR_PAYABLE',
  'DRIVER_PAYABLE',
  'PAYOUTS',
  'HELD_TOP_UPS',
]);

export const profiles = pgTable('profiles', {
  /** The Supabase Auth user id. */
  id: uuid('id').primaryKey(),
  /** From the login token, so an admin can tell people apart. Null until they next sign in. */
  email: text('email'),
  role: roleEnum('role').notNull().default('PASSENGER'),
  createdAt: time('created_at').notNull().defaultNow(),
}).enableRLS();

export const operators = pgTable('operators', {
  id: varchar('id', { length: OPERATOR_MAX_LENGTH }).primaryKey(),
  name: text('name').notNull(),
  /** Null until an admin assigns a login. */
  ownerId: uuid('owner_id').references(() => profiles.id),
  /** PENDING: the owner can set things up, but its drivers cannot start a shift yet. */
  status: operatorStatusEnum('status').notNull().default('PENDING'),
  isDemo: boolean('is_demo').notNull().default(false),
}).enableRLS();

/** The people who are paid for taking fares. One person is one row, however many phones they use. */
export const drivers = pgTable('drivers', {
  id: uuid('id').primaryKey().defaultRandom(),
  operatorId: varchar('operator_id', { length: OPERATOR_MAX_LENGTH })
    .notNull()
    .references(() => operators.id),
  name: text('name').notNull(),
  /** Typed into the app at the start of every shift, in capitals. */
  code: text('code').notNull().unique(),
  /** DISABLED: the code no longer starts a shift. */
  status: driverStatusEnum('status').notNull().default('ACTIVE'),
}).enableRLS();

/**
 * Wrong codes: a driver's sign-in code by IP address, and a card's claim code by
 * person, as "claim:<user id>". Here because Vercel functions share no memory.
 */
export const signInTries = pgTable('sign_in_tries', {
  ip: text('ip').primaryKey(),
  tries: integer('tries').notNull().default(1),
  windowStartedAt: time('window_started_at').notNull().defaultNow(),
}).enableRLS();

/** The fares the server charges. One that has started is never changed: add a new one instead. */
export const fareTables = pgTable(
  'fare_tables',
  {
    id: uuid('id').notNull().unique().defaultRandom(),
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
    /** What an admin typed in. Null when metresFromStart was worked out from the positions. */
    manualMetresFromStart: integer('manual_metres_from_start'),
  },
  (table) => [primaryKey({ columns: [table.routeId, table.seq] })],
).enableRLS();

export const vehicles = pgTable(
  'vehicles',
  {
    id: varchar('id', { length: VEHICLE_MAX_LENGTH }).primaryKey(),
    plate: text('plate').notNull(),
    operatorId: varchar('operator_id', { length: OPERATOR_MAX_LENGTH })
      .notNull()
      .references(() => operators.id),
    routeId: varchar('route_id', { length: ROUTE_MAX_LENGTH })
      .notNull()
      .references(() => routes.id),
    kind: vehicleKindEnum('kind').notNull(),
    /** RETIRED: no new shift can start on it. Old trips still point to it. */
    status: vehicleStatusEnum('status').notNull().default('ACTIVE'),
    /** The fixed daily lease (thekka) the owner charges a driver today, to compare EkTap with. */
    dailyLeasePaisa: paisa('daily_lease_paisa'),
  },
  (table) => [
    // Per operator, so that nobody learns which plates other operators have.
    uniqueIndex('vehicles_operator_plate')
      .on(table.operatorId, sql`upper(${table.plate})`)
      .where(sql`${table.status} = 'ACTIVE'`),
  ],
).enableRLS();

export const devices = pgTable(
  'devices',
  {
    id: varchar('id', { length: DEVICE_ID_MAX_LENGTH }).primaryKey(),
    vehicleId: varchar('vehicle_id', { length: VEHICLE_MAX_LENGTH })
      .notNull()
      .references(() => vehicles.id),
    driverId: uuid('driver_id')
      .notNull()
      .references(() => drivers.id),
    /** The name typed at sign-in. The driver paid is driverId. */
    driverName: text('driver_name').notNull(),
    /** As shared/crypto.ts exportPublicKey writes it. Set for a device that signs cards. */
    publicKey: text('public_key').unique(),
    /** SHA-256 of the bearer token of a conductor phone, which reads card ids only. */
    tokenHash: text('token_hash').unique(),
    status: deviceStatusEnum('status').notNull().default('ACTIVE'),
    /** Set by a trigger in the drivers migration when status becomes REVOKED. */
    revokedAt: time('revoked_at'),
    createdAt: time('created_at').notNull().defaultNow(),
    /** When the phone last uploaded taps or fetched its data. */
    lastSyncAt: time('last_sync_at'),
  },
  (table) => [
    check(
      'devices_one_credential',
      sql`(${table.publicKey} is not null) <> (${table.tokenHash} is not null)`,
    ),
    check(
      'devices_revoked_at',
      sql`(${table.revokedAt} is not null) = (${table.status} = 'REVOKED')`,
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
    /** When the last holder let go of it. The next one sees nothing from before this. */
    unlinkedAt: time('unlinked_at'),
    status: cardStatusEnum('status').notNull().default('ACTIVE'),
    /** Why the card was last blocked or unblocked. */
    statusReason: text('status_reason'),
    lastSeenCounter: integer('last_seen_counter').notNull().default(0),
    lastSeenBalancePaisa: paisa('last_seen_balance_paisa').notNull().default(0),
    /**
     * When the balance, tier or status last changed, so a phone can ask for only
     * what is new. postTransaction sets it for a balance; a trigger in the
     * trip_owner migration sets it for the rest.
     */
    updatedAt: time('updated_at').notNull().defaultNow(),
  },
  (table) => [
    index('cards_updated_at').on(table.updatedAt),
    index('cards_holder').on(table.holderId),
  ],
).enableRLS();

/** The code a passenger needs to link a card. Deleted when it is used. */
export const cardClaims = pgTable('card_claims', {
  cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH })
    .primaryKey()
    .references(() => cards.id),
  /** SHA-256. Only the admin who made the code ever sees it. */
  codeHash: text('code_hash').notNull(),
  tries: integer('tries').notNull().default(0),
  expiresAt: time('expires_at').notNull(),
}).enableRLS();

/** Cards a phone asked about that nobody has registered, so an admin can register them. */
export const unknownCards = pgTable(
  'unknown_cards',
  {
    tagSerial: text('tag_serial').primaryKey(),
    timesSeen: integer('times_seen').notNull().default(1),
    firstSeenAt: time('first_seen_at').notNull().defaultNow(),
    lastSeenAt: time('last_seen_at').notNull().defaultNow(),
  },
  (table) => [index('unknown_cards_last_seen').on(table.lastSeenAt)],
).enableRLS();

/** Numbers trips in the order they were settled. See settleTrip in server/reader.ts. */
export const tripSettleNumber = pgSequence('trip_settle_number');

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
    /** The phone the passenger boarded with. */
    deviceId: varchar('device_id', { length: DEVICE_ID_MAX_LENGTH })
      .notNull()
      .references(() => devices.id),
    /** The driver who is paid. */
    driverId: uuid('driver_id')
      .notNull()
      .references(() => drivers.id),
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
    /** The split in force when the trip began. See shared/split.ts. */
    ownerPercent: integer('owner_percent').notNull(),
    dailyFuelPaisa: paisa('daily_fuel_paisa').notNull(),
    /** How much of this fare went to the day's fuel. Part of the owner's share. */
    fuelPaisa: paisa('fuel_paisa').notNull().default(0),
    /** When the server last charged the trip, which can be long after it ended. */
    settledAt: time('settled_at'),
    /** Goes up with each settlement, so a page can ask for what is new. A correction gets a new one. */
    settleNumber: bigint('settle_number', { mode: 'number' }),
  },
  (table) => [
    check('trips_group_size', sql`${table.groupSize} >= 1`),
    check(
      'trips_fare_adds_up',
      sql`${table.farePaisa} = ${table.fullFarePaisa} - ${table.discountPaisa}`,
    ),
    index('trips_card').on(table.cardId),
    index('trips_operator_started').on(table.operatorId, table.startedAt),
    index('trips_vehicle_started').on(table.vehicleId, table.startedAt),
    index('trips_discounted').on(table.startedAt).where(sql`${table.discountPaisa} > 0`),
    uniqueIndex('trips_settle_number').on(table.settleNumber),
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
    /** The tag serial the phone read, normalised. */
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
    /** Uploaded after the phone was revoked, so a person should look at it. */
    needsReview: boolean('needs_review').notNull().default(false),
    /** What the server charged. Null for a tap-on or a rejected tap. */
    farePaisa: paisa('fare_paisa'),
    /** What the phone showed. Only ever compared with farePaisa, never charged. */
    phoneFarePaisa: paisa('phone_fare_paisa'),
  },
  (table) => [
    index('reader_events_card').on(table.cardId, table.tappedAt),
    index('reader_events_device').on(table.deviceId),
    index('reader_events_trip').on(table.tripId),
  ],
).enableRLS();

export const topupReceiptNumber = pgSequence('topup_receipt_number');

/** Money put on a card, or on its way there. Written only by server/topups.ts. */
export const topups = pgTable(
  'topups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH })
      .notNull()
      .references(() => cards.id),
    /** The passenger who is paying, or the admin who took the cash. */
    createdBy: uuid('created_by')
      .notNull()
      .references(() => profiles.id),
    provider: topupProviderEnum('provider').notNull(),
    /** FAILED is not final: a payment that is confirmed later still becomes PAID. */
    status: topupStatusEnum('status').notNull().default('PENDING'),
    amountPaisa: paisa('amount_paisa').notNull(),
    /** What the provider calls the payment. Null until it has been paid. */
    providerReference: text('provider_reference'),
    /** For cash. */
    receiptNumber: integer('receipt_number').unique(),
    /**
     * Why an admin should look at it. OVER_LIMIT: paid, but the money is held in
     * HELD_TOP_UPS as the card had no room for it. The other two add no money.
     */
    review: topupReviewEnum('review'),
    createdAt: time('created_at').notNull().defaultNow(),
    paidAt: time('paid_at'),
    lastCheckedAt: time('last_checked_at'),
    /** For signed cards, later: matches lastTopUpSequence on the card once it is applied. */
    sequence: integer('sequence'),
    appliedAt: time('applied_at'),
  },
  (table) => [
    unique('topups_card_sequence').on(table.cardId, table.sequence),
    check('topups_amount', sql`${table.amountPaisa} > 0`),
    check('topups_paid_at', sql`(${table.paidAt} is not null) = (${table.status} = 'PAID')`),
    index('topups_created_by').on(table.createdBy),
    index('topups_pending').on(table.lastCheckedAt).where(sql`${table.status} = 'PENDING'`),
  ],
).enableRLS();

/**
 * How fares are shared between owner and driver. Every version is kept and none
 * is ever changed: a trip uses the one in force when it began. A vehicle's own
 * rule goes before its operator's.
 */
export const splitRules = pgTable(
  'split_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    operatorId: varchar('operator_id', { length: OPERATOR_MAX_LENGTH })
      .notNull()
      .references(() => operators.id),
    /** Null for the operator's default. */
    vehicleId: varchar('vehicle_id', { length: VEHICLE_MAX_LENGTH }).references(() => vehicles.id),
    /** Both null: from here on this vehicle follows its operator's default again. */
    ownerPercent: integer('owner_percent'),
    driverPercent: integer('driver_percent'),
    /** Taken from the vehicle's first fares of each day. */
    dailyFuelPaisa: paisa('daily_fuel_paisa').notNull().default(0),
    startsAt: time('starts_at').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [
    check(
      'split_rules_total',
      sql`${table.ownerPercent} >= 0 and ${table.driverPercent} >= 0 and ${table.ownerPercent} + ${table.driverPercent} = 100`,
    ),
    check(
      'split_rules_percent',
      sql`num_nonnulls(${table.ownerPercent}, ${table.driverPercent}) = 2 or (${table.vehicleId} is not null and num_nonnulls(${table.ownerPercent}, ${table.driverPercent}) = 0)`,
    ),
    check('split_rules_fuel', sql`${table.dailyFuelPaisa} >= 0`),
    index('split_rules_operator').on(table.operatorId, table.startsAt),
  ],
).enableRLS();

/** One payment to an operator's owner or to a driver for a day in Nepal. Written only by server/payouts.ts. */
export const payouts = pgTable(
  'payouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** The last day it covers. Rides of earlier days that had not been paid yet are in it too. */
    day: date('day', { mode: 'string' }).notNull(),
    operatorId: varchar('operator_id', { length: OPERATOR_MAX_LENGTH })
      .notNull()
      .references(() => operators.id),
    /** Set when a driver is being paid, null for the owner. */
    driverId: uuid('driver_id').references(() => drivers.id),
    amountPaisa: paisa('amount_paisa').notNull(),
    /** FAILED: the money went back to being owed. */
    status: payoutStatusEnum('status').notNull().default('PENDING'),
    /** What the bank, or the pretend one, calls the transfer. */
    transferReference: text('transfer_reference'),
    failureReason: text('failure_reason'),
    createdAt: time('created_at').notNull().defaultNow(),
    /** When it was sent. */
    paidAt: time('paid_at'),
  },
  (table) => [
    check('payouts_amount', sql`${table.amountPaisa} > 0`),
    // Nobody can be paid twice for a day. A failed payout may be tried again.
    uniqueIndex('payouts_owner_day')
      .on(table.day, table.operatorId)
      .where(sql`${table.driverId} is null and ${table.status} <> 'FAILED'`),
    uniqueIndex('payouts_driver_day')
      .on(table.day, table.driverId)
      .where(sql`${table.driverId} is not null and ${table.status} <> 'FAILED'`),
    index('payouts_operator').on(table.operatorId, table.createdAt),
  ],
).enableRLS();

/** Which ledger entries a payout pays. They add up to its amount, and make its statement. */
export const payoutEntries = pgTable(
  'payout_entries',
  {
    payoutId: uuid('payout_id')
      .notNull()
      .references(() => payouts.id),
    ledgerEntryId: uuid('ledger_entry_id')
      .notNull()
      .references(() => ledgerEntries.id),
    /** False once the payout failed, so that another can pay the entry. */
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    primaryKey({ columns: [table.payoutId, table.ledgerEntryId] }),
    // The rule that no money is ever paid out twice.
    uniqueIndex('payout_entries_paid_once')
      .on(table.ledgerEntryId)
      .where(sql`${table.active}`),
  ],
).enableRLS();

/** Something a fixed rule noticed and a person should look at. It never changes a fare. See server/anomalies.ts. */
export const anomalies = pgTable(
  'anomalies',
  {
    /** Made from the kind and what it is about, so the same thing is never flagged twice. */
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(),
    severity: anomalySeverityEnum('severity').notNull(),
    status: anomalyStatusEnum('status').notNull().default('OPEN'),
    /** What happened, in plain words. */
    summary: text('summary').notNull(),
    cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH }).references(() => cards.id),
    deviceId: varchar('device_id', { length: DEVICE_ID_MAX_LENGTH }).references(() => devices.id),
    /** The facts behind it. */
    details: jsonb('details').notNull(),
    createdAt: time('created_at').notNull().defaultNow(),
    /** What the admin who closed it wrote. */
    note: text('note'),
    closedBy: uuid('closed_by').references(() => profiles.id),
    closedAt: time('closed_at'),
  },
  (table) => [index('anomalies_created').on(table.createdAt)],
).enableRLS();

/** A passenger asking for a student or senior fare. */
export const verifications = pgTable(
  'verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cardId: varchar('card_id', { length: CARD_ID_MAX_LENGTH })
      .notNull()
      .references(() => cards.id),
    applicantId: uuid('applicant_id')
      .notNull()
      .references(() => profiles.id),
    tier: tierEnum('tier').notNull(),
    institution: text('institution'),
    /** The whole number is never stored. */
    idLast4: text('id_last4').notNull(),
    /** Where the photo is in private storage. Null once it has been deleted. */
    photoPath: text('photo_path'),
    /** UPLOADING: the photo is not safely stored yet, so nobody sees the application. */
    status: verificationStatusEnum('status').notNull().default('UPLOADING'),
    rejectReason: text('reject_reason'),
    tierExpiry: time('tier_expiry'),
    createdAt: time('created_at').notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => profiles.id),
    decidedAt: time('decided_at'),
  },
  (table) => [
    check('verifications_tier', sql`${table.tier} in ('STUDENT', 'SENIOR')`),
    check('verifications_id', sql`length(${table.idLast4}) = 4`),
    uniqueIndex('verifications_one_waiting')
      .on(table.cardId)
      .where(sql`${table.status} in ('UPLOADING', 'PENDING')`),
    index('verifications_applicant').on(table.applicantId),
  ],
).enableRLS();

/** A lost card and the new one that gets its balance. See server/replacements.ts. */
export const cardReplacements = pgTable('card_replacements', {
  id: uuid('id').primaryKey().defaultRandom(),
  oldCardId: varchar('old_card_id', { length: CARD_ID_MAX_LENGTH })
    .notNull()
    .unique()
    .references(() => cards.id),
  newCardId: varchar('new_card_id', { length: CARD_ID_MAX_LENGTH })
    .notNull()
    .unique()
    .references(() => cards.id),
  createdAt: time('created_at').notNull().defaultNow(),
  /** Trips on buses that were offline have until then to sync. */
  moveAfter: time('move_after').notNull(),
  /** When the balance was first moved. Anything that still arrives later is moved as well. */
  movedAt: time('moved_at'),
  movedPaisa: paisa('moved_paisa').notNull().default(0),
  moves: integer('moves').notNull().default(0),
}).enableRLS();

/**
 * Who changed what, and when, for every change by an admin or an owner. Written
 * only by server/audit.ts. A trigger in the trust migration rejects every update
 * and delete.
 */
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    at: time('at').notNull().defaultNow(),
    /** Null for a command run on the server's own computer. */
    actorId: uuid('actor_id').references(() => profiles.id),
    actorRole: text('actor_role').notNull(),
    /** Like "card.block". */
    action: text('action').notNull(),
    /** The id of what was changed. */
    target: text('target').notNull(),
    /** How it was before, where that is known. */
    before: jsonb('before'),
    /** What was asked for. */
    input: jsonb('input'),
  },
  (table) => [index('audit_log_at').on(table.at), index('audit_log_target').on(table.target)],
).enableRLS();

/**
 * The ledger. Written only by server/ledger.ts. A trigger in the
 * append_only_ledger migration rejects every update and delete.
 */
export const ledgerTransactions = pgTable(
  'ledger_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: ledgerKindEnum('kind').notNull(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    /** The transaction this one cancels out. Unique, so nothing is reversed twice. */
    reversesId: uuid('reverses_id')
      .unique()
      .references((): AnyPgColumn => ledgerTransactions.id),
    /**
     * The trip a fare is for, read out of its key "fare:<trip id>". Generated, as
     * rows here can never be updated. A reversal finds its trip through reversesId.
     */
    tripId: text('trip_id').generatedAlwaysAs(
      sql`case when kind = 'FARE' then split_part(idempotency_key, ':', 2) end`,
    ),
    createdAt: time('created_at').notNull().defaultNow(),
  },
  (table) => [index('ledger_transactions_trip').on(table.tripId)],
).enableRLS();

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
    /** Only on entries from before drivers had their own table. Stands for the device's driver. */
    deviceId: varchar('device_id', { length: DEVICE_ID_MAX_LENGTH }).references(() => devices.id),
    driverId: uuid('driver_id').references(() => drivers.id),
    /** Positive adds to the account, negative takes from it. */
    amountPaisa: paisa('amount_paisa').notNull(),
  },
  (table) => [
    check('ledger_entries_amount', sql`${table.amountPaisa} <> 0`),
    check(
      'ledger_entries_account_ref',
      sql`(${table.cardId} is not null) = (${table.account} = 'CARD_FLOAT')
        and (${table.operatorId} is not null) = (${table.account} = 'OPERATOR_PAYABLE')
        and num_nonnulls(${table.driverId}, ${table.deviceId}) = (${table.account} = 'DRIVER_PAYABLE')::int`,
    ),
    index('ledger_entries_transaction').on(table.transactionId),
    index('ledger_entries_card').on(table.cardId),
    index('ledger_entries_operator').on(table.operatorId),
    index('ledger_entries_device').on(table.deviceId),
    index('ledger_entries_driver').on(table.driverId),
    // Holds all that the clearing totals read, so they never have to open the table itself.
    index('ledger_entries_totals').on(
      table.account,
      table.operatorId,
      table.driverId,
      table.deviceId,
      table.amountPaisa,
    ),
  ],
).enableRLS();

/**
 * Where an owner has dragged a bus on the website's live demo. A phone on that bus
 * in demo mode drives to it, so a demo can show real taps charged by distance.
 * Only the latest position is kept.
 */
export const demoPositions = pgTable('demo_positions', {
  vehicleId: varchar('vehicle_id', { length: VEHICLE_MAX_LENGTH })
    .primaryKey()
    .references(() => vehicles.id),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  /** The website's own count of metres dragged. The phone adds what it grows by. */
  odometerMetres: integer('odometer_metres').notNull(),
  updatedAt: time('updated_at').notNull(),
}).enableRLS();
