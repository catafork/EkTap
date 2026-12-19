import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_PAIRING_CODE } from './db/demoData.js';
import { cards, devices, ledgerEntries, ledgerTransactions, topups } from './db/schema.js';
import { createTestDb, DEMO_USERS } from './db/testDb.js';
import { driverPayablePaisa, postTransaction, reverseTransaction } from './ledger.js';
import type { LedgerEntry, LedgerPosting } from './ledger.js';
import { driverIdOf, unbalancedTransactions } from './testApi.js';

let db: Awaited<ReturnType<typeof createTestDb>>;

beforeAll(async () => {
  db = await createTestDb();
  await db
    .insert(cards)
    .values({ id: 'C1', tagSerial: '04:01', tier: 'REGULAR', tierExpiry: new Date() });
  await db
    .insert(devices)
    .values({
      id: 'D1',
      vehicleId: 'DEMO-BUS-1',
      driverId: await driverIdOf(db, DEMO_PAIRING_CODE),
      driverName: 'Demo driver',
      publicKey: 'K1',
    });
});

afterEach(async () => {
  expect(await unbalancedTransactions(db)).toEqual([]);
});

const FARE: LedgerEntry[] = [
  { account: 'CARD_FLOAT', cardId: 'C1', amountPaisa: -2400 },
  { account: 'OPERATOR_PAYABLE', operatorId: 'KOSHI-FLEET', amountPaisa: 1680 },
  { account: 'DRIVER_PAYABLE', deviceId: 'D1', amountPaisa: 720 },
];

function topUp(idempotencyKey: string, amountPaisa = 50_000): LedgerPosting {
  return {
    kind: 'TOP_UP',
    idempotencyKey,
    entries: [
      { account: 'EXTERNAL_CASH', amountPaisa: -amountPaisa },
      { account: 'CARD_FLOAT', cardId: 'C1', amountPaisa },
    ],
  };
}

function entriesOf(transactionId: string) {
  return db.select().from(ledgerEntries).where(eq(ledgerEntries.transactionId, transactionId));
}

function transactionsWithKey(key: string) {
  return db.select().from(ledgerTransactions).where(eq(ledgerTransactions.idempotencyKey, key));
}

describe('postTransaction', () => {
  it('writes a balanced fare split', async () => {
    const result = await postTransaction(db, {
      kind: 'FARE',
      idempotencyKey: 'fare:1',
      entries: FARE,
    });
    expect(result.alreadyPosted).toBe(false);
    const rows = await entriesOf(result.transactionId);
    expect(rows).toHaveLength(3);
    expect(rows.reduce((total, row) => total + row.amountPaisa, 0)).toBe(0);
  });

  it.each([
    ['do not sum to zero', [-100, 99], /sum to zero/],
    ['are not whole paisa', [-0.5, 0.5], /whole paisa/],
    ['include a zero', [0, 0], /non-zero/],
    ['are a single entry', [100], /at least two/],
  ])('rejects entries that %s, and writes nothing', async (_name, amounts, message) => {
    const entries = amounts.map((amountPaisa): LedgerEntry => ({ account: 'PAYOUTS', amountPaisa }));
    await expect(
      postTransaction(db, { kind: 'PAYOUT', idempotencyKey: 'bad', entries }),
    ).rejects.toThrow(message);
    expect(await transactionsWithKey('bad')).toEqual([]);
  });

  it('posts a key once, even when calls overlap', async () => {
    const results = await Promise.all([
      postTransaction(db, topUp('topup:once')),
      postTransaction(db, topUp('topup:once')),
      postTransaction(db, topUp('topup:once')),
    ]);
    expect(new Set(results.map((result) => result.transactionId)).size).toBe(1);
    expect(results.filter((result) => !result.alreadyPosted)).toHaveLength(1);
    expect(await entriesOf(results[0].transactionId)).toHaveLength(2);
  });

  it('refuses a key that was used for different entries', async () => {
    await postTransaction(db, topUp('topup:reused', 100));
    await expect(postTransaction(db, topUp('topup:reused', 200))).rejects.toThrow(
      /different entries/,
    );
  });

  it('rolls back the transaction row when an entry fails', async () => {
    const posting = topUp('topup:unknown-card');
    await expect(
      postTransaction(db, {
        ...posting,
        entries: [
          posting.entries[0],
          { account: 'CARD_FLOAT', cardId: 'NO-SUCH-CARD', amountPaisa: 50_000 },
        ],
      }),
    ).rejects.toThrow();
    expect(await transactionsWithKey('topup:unknown-card')).toEqual([]);
  });

  it('rolls back with the caller, along with the caller’s own writes', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(topups).values({
          cardId: 'C1',
          createdBy: DEMO_USERS.passenger,
          provider: 'ESEWA',
          amountPaisa: 50_000,
        });
        await postTransaction(tx, topUp('topup:rolled-back'));
        throw new Error('caller failed');
      }),
    ).rejects.toThrow('caller failed');
    expect(await transactionsWithKey('topup:rolled-back')).toEqual([]);
    expect(await db.select().from(topups)).toEqual([]);
  });
});

describe('reverseTransaction', () => {
  it('posts the opposite entries, once', async () => {
    const { transactionId } = await postTransaction(db, {
      kind: 'FARE',
      idempotencyKey: 'fare:wrong',
      entries: FARE,
    });
    const reversal = await reverseTransaction(db, transactionId);
    const again = await reverseTransaction(db, transactionId);
    expect(again).toEqual({ transactionId: reversal.transactionId, alreadyPosted: true });

    const amounts = (rows: { amountPaisa: number }[]) =>
      rows.map((row) => row.amountPaisa).sort((a, b) => a - b);
    expect(amounts(await entriesOf(transactionId))).toEqual([-2400, 720, 1680]);
    expect(amounts(await entriesOf(reversal.transactionId))).toEqual([-1680, -720, 2400]);
    const [row] = await transactionsWithKey(`reversal:${transactionId}`);
    expect(row.reversesId).toBe(transactionId);
  });
});

describe('driverPayablePaisa', () => {
  const pay = (key: string, payee: { driverId: string } | { deviceId: string }, amountPaisa: number) =>
    postTransaction(db, {
      kind: 'FARE',
      idempotencyKey: key,
      entries: [
        { account: 'CARD_FLOAT', cardId: 'C1', amountPaisa: -amountPaisa },
        { account: 'DRIVER_PAYABLE', ...payee, amountPaisa },
      ],
    });

  it('adds up old entries on the driver’s phones and new ones on the driver', async () => {
    const driverId = await driverIdOf(db, DEMO_PAIRING_CODE);
    const before = await driverPayablePaisa(db, driverId);
    const { transactionId } = await pay('old-wage', { deviceId: 'D1' }, 700);
    await pay('new-wage', { driverId }, 500);
    expect(await driverPayablePaisa(db, driverId)).toBe(before + 1200);
    await reverseTransaction(db, transactionId);
    expect(await driverPayablePaisa(db, driverId)).toBe(before + 500);
  });

  it('needs exactly one of the two on an entry', async () => {
    const both = { driverId: await driverIdOf(db, DEMO_PAIRING_CODE), deviceId: 'D1' };
    await expect(pay('both', both, 100)).rejects.toMatchObject({
      cause: { constraint: 'ledger_entries_account_ref' },
    });
  });
});

describe('append-only', () => {
  it.each(['ledger_entries', 'ledger_transactions'])('%s rejects change', async (table) => {
    const name = sql.identifier(table);
    const refused = { cause: { message: expect.stringContaining('append-only') } };
    await expect(db.execute(sql`update ${name} set id = id`)).rejects.toMatchObject(refused);
    await expect(db.execute(sql`delete from ${name}`)).rejects.toMatchObject(refused);
    await expect(db.execute(sql`truncate ${name} cascade`)).rejects.toMatchObject(refused);
  });
});
