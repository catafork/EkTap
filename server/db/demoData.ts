import { sql } from 'drizzle-orm';
import { straightLineMetres } from '../../shared/distance.js';
import { FARE_TABLES, KATHMANDU_VALLEY_DIESEL_PETROL } from '../../shared/fares.js';
import { rupeesToPaisa } from '../../shared/money.js';
import { postTransaction } from '../ledger.js';
import type { Db } from './client.js';
import {
  cards,
  fareTables,
  operators,
  profiles,
  routes,
  routeStops,
  splitRules,
  vehicles,
} from './schema.js';

const OWNER_PERCENT = 70;
const DRIVER_PERCENT = 30;

const TEMPO_OPERATOR = 'BRT-TEMPO';
const KOSHI_OPERATOR = 'KOSHI-FLEET';

// TODO: shared/fares.ts has no Koshi Province table yet, so the demo routes are
// charged at Kathmandu Valley fares.
const DEMO_FARE_REGION = KATHMANDU_VALLEY_DIESEL_PETROL.region;

/** Printed on each operator's sticker. A conductor phone pairs with one of its vehicles. */
export const DEMO_PAIRING_CODE = 'DEMO01';
export const DEMO_TEMPO_PAIRING_CODE = 'DEMO02';

const DEMO_TIER_EXPIRY = new Date(Date.UTC(2030, 0, 1));

// Kathmandu Ring Road, Kalanki to Ratnapark the long way round.
const RING_ROAD: readonly [string, string, number, number][] = [
  ['Kalanki', 'कलंकी', 27.6934, 85.2811],
  ['Balkhu', 'बल्खु', 27.6845, 85.2966],
  ['Ekantakuna', 'एकान्तकुना', 27.6683, 85.3077],
  ['Satdobato', 'सातदोबाटो', 27.6589, 85.3243],
  ['Gwarko', 'ग्वार्को', 27.6669, 85.333],
  ['Koteshwor', 'कोटेश्वर', 27.6788, 85.3496],
  ['Tinkune', 'तीनकुने', 27.6866, 85.3466],
  ['New Baneshwor', 'नयाँ बानेश्वर', 27.6889, 85.336],
  ['Maitighar', 'माइतीघर', 27.6946, 85.32],
  ['Ratnapark', 'रत्नपार्क', 27.7056, 85.3149],
];

/**
 * Demo cards, by the tag serial a phone reads. Each is topped up once, so the
 * balance is real ledger money. None of them carries a name.
 */
export const DEMO_CARDS = [
  { id: 'DEMO-CARD-1', tagSerial: '04DE000000000001', tier: 'REGULAR', topUpRupees: 200 },
  { id: 'DEMO-CARD-2', tagSerial: '04DE000000000002', tier: 'STUDENT', topUpRupees: 150 },
  { id: 'DEMO-CARD-3', tagSerial: '04DE000000000003', tier: 'SENIOR', topUpRupees: 30 },
  {
    id: 'DEMO-CARD-4',
    tagSerial: '04DE000000000004',
    tier: 'REGULAR',
    topUpRupees: 50,
    blocked: true,
  },
] as const;

function stopsFor(routeId: string, stops: readonly [string, string, number, number][]) {
  let metres = 0;
  return stops.map(([name, nameNe, lat, lng], i) => {
    if (i > 0) {
      const [, , prevLat, prevLng] = stops[i - 1];
      metres += Math.round(straightLineMetres({ lat: prevLat, lng: prevLng }, { lat, lng }));
    }
    return { routeId, seq: i + 1, name, nameNe, lat, lng, metresFromStart: metres };
  });
}

/**
 * The demo logins' emails. Their passwords are in .env. Clerk sends no email to a
 * +clerk_test address, and its verification code is always 424242.
 */
export const DEMO_EMAILS = {
  tempoOwner: 'tempo.owner+clerk_test@example.com',
  koshiOwner: 'koshi.owner+clerk_test@example.com',
  passenger: 'passenger+clerk_test@example.com',
  admin: 'admin+clerk_test@example.com',
};

/** Profile ids of the demo logins. */
export type DemoUserIds = Record<keyof typeof DEMO_EMAILS, string>;

/** Insert the demo rows. Rows that are already there are left alone or refreshed. */
export async function insertDemoData(db: Db, users: DemoUserIds): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .insert(profiles)
      .values([
        { id: users.tempoOwner, email: DEMO_EMAILS.tempoOwner, role: 'OWNER' },
        { id: users.koshiOwner, email: DEMO_EMAILS.koshiOwner, role: 'OWNER' },
        { id: users.passenger, email: DEMO_EMAILS.passenger, role: 'PASSENGER' },
        { id: users.admin, email: DEMO_EMAILS.admin, role: 'ADMIN' },
      ])
      .onConflictDoUpdate({
        target: profiles.id,
        set: { email: sql`excluded.email`, role: sql`excluded.role` },
      });

    await tx
      .insert(operators)
      .values([
        {
          id: TEMPO_OPERATOR,
          name: 'Biratnagar Tempo (Solo)',
          ownerId: users.tempoOwner,
          isDemo: true,
          pairingCode: DEMO_TEMPO_PAIRING_CODE,
        },
        {
          id: KOSHI_OPERATOR,
          name: 'Koshi Fleet',
          ownerId: users.koshiOwner,
          isDemo: true,
          pairingCode: DEMO_PAIRING_CODE,
        },
      ])
      .onConflictDoUpdate({
        target: operators.id,
        set: { ownerId: sql`excluded.owner_id`, pairingCode: sql`excluded.pairing_code` },
      });

    await tx
      .insert(splitRules)
      .values(
        [TEMPO_OPERATOR, KOSHI_OPERATOR].map((operatorId) => ({
          operatorId,
          ownerPercent: OWNER_PERCENT,
          driverPercent: DRIVER_PERCENT,
        })),
      )
      .onConflictDoNothing();

    await tx
      .insert(fareTables)
      .values(
        FARE_TABLES.map((table) => ({
          ...table,
          effectiveFrom: new Date(table.effectiveFrom * 1000),
        })),
      )
      .onConflictDoUpdate({
        target: [fareTables.region, fareTables.effectiveFrom],
        set: {
          slabs: sql`excluded.slabs`,
          aboveTopSlabPaisa: sql`excluded.above_top_slab_paisa`,
        },
      });

    await tx
      .insert(routes)
      .values([
        { id: 'DEMO-R1', name: 'Demo route 1', fareRegion: DEMO_FARE_REGION },
        { id: 'DEMO-R2', name: 'Demo route 2', fareRegion: DEMO_FARE_REGION },
      ])
      .onConflictDoNothing();

    await tx
      .insert(vehicles)
      .values([
        { id: 'DEMO-TEMPO-1', operatorId: TEMPO_OPERATOR, routeId: 'DEMO-R1', kind: 'TEMPO' },
        { id: 'DEMO-BUS-1', operatorId: KOSHI_OPERATOR, routeId: 'DEMO-R1', kind: 'BUS' },
        { id: 'DEMO-BUS-2', operatorId: KOSHI_OPERATOR, routeId: 'DEMO-R2', kind: 'BUS' },
      ])
      .onConflictDoNothing();

    await tx
      .insert(routeStops)
      .values([...stopsFor('DEMO-R1', RING_ROAD), ...stopsFor('DEMO-R2', [...RING_ROAD].reverse())])
      .onConflictDoNothing();

    await tx
      .insert(cards)
      .values(
        DEMO_CARDS.map((card) => ({
          id: card.id,
          tagSerial: card.tagSerial,
          tier: card.tier,
          tierExpiry: DEMO_TIER_EXPIRY,
          status: 'blocked' in card ? ('BLOCKED' as const) : ('ACTIVE' as const),
        })),
      )
      .onConflictDoNothing();

    for (const card of DEMO_CARDS) {
      const amountPaisa = rupeesToPaisa(card.topUpRupees);
      await postTransaction(tx, {
        kind: 'TOP_UP',
        idempotencyKey: `demo-topup:${card.id}`,
        entries: [
          { account: 'EXTERNAL_CASH', amountPaisa: -amountPaisa },
          { account: 'CARD_FLOAT', cardId: card.id, amountPaisa },
        ],
      });
    }
  });
}
