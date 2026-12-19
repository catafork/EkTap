import { eq, sql } from 'drizzle-orm';
import { metresAlongRoute } from '../../shared/distance.js';
import { FARE_TABLES, KATHMANDU_VALLEY_DIESEL_PETROL } from '../../shared/fares.js';
import { rupeesToPaisa } from '../../shared/money.js';
import { DEFAULT_OWNER_PERCENT } from '../config.js';
import { postTransaction } from '../ledger.js';
import { FROM_THE_START, setOwnerPercent } from '../splitRules.js';
import type { Db } from './client.js';
import {
  cards,
  drivers,
  fareTables,
  operators,
  profiles,
  routes,
  routeStops,
  splitRules,
  vehicles,
} from './schema.js';

const TEMPO_OPERATOR = 'BRT-TEMPO';
const KOSHI_OPERATOR = 'KOSHI-FLEET';

// TODO: shared/fares.ts has no Koshi Province table yet, so the demo routes are
// charged at Kathmandu Valley fares.
const DEMO_FARE_REGION = KATHMANDU_VALLEY_DIESEL_PETROL.region;

/** The codes the demo drivers sign in with. */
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
  { id: 'DEMO-CARD-4', tagSerial: '04DE000000000004', tier: 'REGULAR', topUpRupees: 50, blocked: true },
] as const;

function stopsFor(routeId: string, stops: readonly [string, string, number, number][]) {
  const metres = metresAlongRoute(stops.map(([, , lat, lng]) => ({ lat, lng, manualMetres: null })));
  return stops.map(([name, nameNe, lat, lng], i) => ({
    routeId,
    seq: i + 1,
    name,
    nameNe,
    lat,
    lng,
    metresFromStart: metres[i],
  }));
}

/** Supabase Auth ids of the demo logins. */
export type DemoUserIds = {
  tempoOwner: string;
  koshiOwner: string;
  passenger: string;
  admin: string;
};

/** Insert the demo rows. Rows that are already there are left alone or refreshed. */
export async function insertDemoData(db: Db, users: DemoUserIds): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .insert(profiles)
      .values([
        { id: users.tempoOwner, role: 'OWNER' },
        { id: users.koshiOwner, role: 'OWNER' },
        { id: users.passenger, role: 'PASSENGER' },
        { id: users.admin, role: 'ADMIN' },
      ])
      .onConflictDoUpdate({ target: profiles.id, set: { role: sql`excluded.role` } });

    await tx
      .insert(operators)
      .values([
        {
          id: TEMPO_OPERATOR,
          name: 'Maya Tempo (one owner)',
          ownerId: users.tempoOwner,
          status: 'APPROVED',
          isDemo: true,
        },
        {
          id: KOSHI_OPERATOR,
          name: 'Ring Road Fleet',
          ownerId: users.koshiOwner,
          status: 'APPROVED',
          isDemo: true,
        },
      ])
      .onConflictDoUpdate({
        target: operators.id,
        set: { name: sql`excluded.name`, ownerId: sql`excluded.owner_id` },
      });

    await tx
      .insert(drivers)
      .values([
        { operatorId: KOSHI_OPERATOR, name: 'Ram', code: DEMO_PAIRING_CODE },
        { operatorId: TEMPO_OPERATOR, name: 'Sita', code: DEMO_TEMPO_PAIRING_CODE },
      ])
      .onConflictDoUpdate({ target: drivers.code, set: { name: sql`excluded.name` } });

    for (const operatorId of [TEMPO_OPERATOR, KOSHI_OPERATOR]) {
      if ((await tx.$count(splitRules, eq(splitRules.operatorId, operatorId))) > 0) continue;
      await setOwnerPercent(tx, operatorId, DEFAULT_OWNER_PERCENT, FROM_THE_START);
    }

    await tx
      .insert(fareTables)
      .values(
        FARE_TABLES.map((table) => ({
          ...table,
          effectiveFrom: new Date(table.effectiveFrom * 1000),
        })),
      )
      // Never changed once it is in use, not even from here.
      .onConflictDoNothing();

    await tx
      .insert(routes)
      .values([
        { id: 'DEMO-R1', name: 'Kalanki to Ratnapark', fareRegion: DEMO_FARE_REGION },
        { id: 'DEMO-R2', name: 'Ratnapark to Kalanki', fareRegion: DEMO_FARE_REGION },
      ])
      .onConflictDoUpdate({ target: routes.id, set: { name: sql`excluded.name` } });

    await tx
      .insert(vehicles)
      .values([
        {
          id: 'DEMO-TEMPO-1',
          plate: 'Ba 0 Ha 1001',
          operatorId: TEMPO_OPERATOR,
          routeId: 'DEMO-R1',
          kind: 'TEMPO',
        },
        {
          id: 'DEMO-BUS-1',
          plate: 'Ba 0 Kha 2001',
          operatorId: KOSHI_OPERATOR,
          routeId: 'DEMO-R1',
          kind: 'BUS',
        },
        {
          id: 'DEMO-BUS-2',
          plate: 'Ba 0 Kha 2002',
          operatorId: KOSHI_OPERATOR,
          routeId: 'DEMO-R2',
          kind: 'BUS',
        },
      ])
      .onConflictDoUpdate({ target: vehicles.id, set: { plate: sql`excluded.plate` } });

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
