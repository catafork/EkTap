import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  AdminVerification,
  AdminVerificationDetail,
  Page,
  StateResponse,
  Verification,
} from '../shared/api.js';
import { PHOTO_MAX_BYTES } from './config.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE } from './db/demoData.js';
import { auditLog, cards, trips, verifications } from './db/schema.js';
import { DEMO_USERS } from './db/testDb.js';
import { runDailyJob } from './dailyJob.js';
import { simulatedTransfer } from './payouts.js';
import { application, as, balance, pair, startTestApi, sync, tapAt } from './testApi.js';
import type { TestApi } from './testApi.js';

const [CARD, OTHER_CARD] = DEMO_CARDS;
const EXPIRY = '2030-06-30T18:15:00.000Z';

let api: TestApi;

/** The passenger holds the regular card. */
async function start() {
  api = await startTestApi();
  const { db, call } = api;
  await db.update(cards).set({ holderId: DEMO_USERS.passenger }).where(eq(cards.id, CARD.id));
  const wallet = as(call, 'passenger', '/wallet');
  const admin = as(call, 'admin');
  const apply = (change: object = {}) =>
    wallet<Verification>('POST', '/verifications', { ...application(CARD.tagSerial), ...change });
  return { ...api, wallet, admin, apply };
}

afterEach(() => api.close());

const jpegOf = (bytes: number) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(bytes - 3)]).toString('base64');

describe('applying', () => {
  it('stores the photo privately and only the end of the ID number', async () => {
    const { db, apply, wallet, photos } = await start();
    const { status, body } = await apply();
    expect(status).toBe(201);
    expect(body).toMatchObject({
      cardUid: CARD.tagSerial,
      type: 'STUDENT',
      institution: 'Everest Secondary School',
      idLast4: '4417',
      status: 'PENDING',
    });
    expect(photos.files.size).toBe(1);
    expect(JSON.stringify(await db.select().from(verifications))).not.toContain('ESS-2026');
    expect((await wallet<Page<Verification>>('GET', '/verifications')).body.items).toEqual([body]);
    // Nothing changes before the decision.
    expect((await db.select().from(cards).where(eq(cards.id, CARD.id)))[0].tier).toBe('REGULAR');
  });

  it('takes a photo of the largest size, and none above it', async () => {
    const { apply, photos } = await start();
    expect((await apply({ photo: jpegOf(PHOTO_MAX_BYTES + 1) })).body).toMatchObject({
      error: 'INVALID_PHOTO',
    });
    expect((await apply({ photo: jpegOf(PHOTO_MAX_BYTES * 2) })).body).toMatchObject({
      error: 'TOO_LARGE',
    });
    expect(photos.files.size).toBe(0);
    expect((await apply({ photo: `data:image/jpeg;base64,${jpegOf(PHOTO_MAX_BYTES)}` })).status).toBe(201);
  });

  it.each([
    ['an HTML page that says it is a photo', { photo: `data:image/png;base64,${btoa('<script>1</script>')}` }, 'INVALID_PHOTO'],
    ['no photo', { photo: undefined }, 'INVALID_PHOTO'],
    ['text that is not base64', { photo: 'hello there!' }, 'INVALID_PHOTO'],
    ['a tier nobody has to prove', { type: 'TOURIST' }, 'BAD_REQUEST'],
    ['a student without a school', { institution: undefined }, 'BAD_REQUEST'],
    ['an ID number so short that its end is all of it', { idNumber: '4417' }, 'BAD_REQUEST'],
    ['someone else’s card', { cardUid: OTHER_CARD.tagSerial }, 'UNKNOWN_CARD'],
  ])('refuses %s', async (_what, change, error) => {
    const { db, apply, photos } = await start();
    expect((await apply(change)).body).toMatchObject({ error });
    expect(photos.files.size).toBe(0);
    expect(await db.select().from(verifications)).toEqual([]);
  });

  it('takes one application at a time, and a new one after a decision', async () => {
    const { admin, apply, photos } = await start();
    const { id } = (await apply()).body;
    const again = await apply({ type: 'SENIOR', institution: undefined });
    expect(again).toMatchObject({ status: 409, body: { error: 'ALREADY_APPLIED' } });
    expect(photos.files.size).toBe(1);
    await admin('POST', `/verifications/${id}/reject`, { reason: 'The photo is blurred' });
    expect((await apply({ type: 'SENIOR', institution: undefined })).status).toBe(201);
  });

  it('leaves nothing behind when storage is down, and can be tried again', async () => {
    const { db, admin, apply, photos } = await start();
    photos.isDown = true;
    expect(await apply()).toMatchObject({ status: 503, body: { error: 'PHOTOS_NOT_AVAILABLE' } });
    // The half-made application is nobody's business.
    expect((await admin<Page<unknown>>('GET', '/verifications')).body.items).toEqual([]);
    photos.isDown = false;
    await db.update(verifications).set({ createdAt: new Date(Date.now() - 60 * 60_000) });
    expect((await admin<{ deletedPhotos: number }>('POST', '/daily-job')).body.deletedPhotos).toBe(1);
    expect(await db.select().from(verifications)).toEqual([]);
    expect((await apply()).status).toBe(201);
  });

  it('reads nothing large from anyone who is not a passenger', async () => {
    const { call } = await start();
    for (const token of [undefined, 'admin']) {
      const res = await call('/wallet/verifications', {
        method: 'POST',
        token,
        body: JSON.stringify({ photo: jpegOf(PHOTO_MAX_BYTES) }),
      });
      expect(res.status).toBe(token === undefined ? 401 : 403);
    }
  });
});

describe('deciding', () => {
  it('shows the admin a link to the photo until there is a decision', async () => {
    const { admin, apply, photos } = await start();
    const { id } = (await apply()).body;
    const list = await admin<Page<AdminVerification>>('GET', '/verifications?status=PENDING');
    expect(list.body.items).toMatchObject([{ id, applicantEmail: 'passenger@ektap.test', currentTier: 'REGULAR' }]);
    expect(list.body.items[0]).not.toHaveProperty('photoUrl');
    const detail = () => admin<AdminVerificationDetail>('GET', `/verifications/${id}`);
    expect((await detail()).body.photoUrl).toContain('https://storage.test/');

    const approved = await admin('POST', `/verifications/${id}/approve`, { tierExpiry: EXPIRY });
    expect(approved).toMatchObject({ status: 200, body: { status: 'APPROVED', tierExpiry: EXPIRY } });
    expect(photos.files.size).toBe(0);
    expect((await detail()).body).toMatchObject({ photoUrl: null, currentTier: 'STUDENT' });
  });

  it('gives phones the new fare at their next sync, and leaves an open trip as it began', async () => {
    const { db, call, admin, apply } = await start();
    const bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const state = async (since: string) =>
      (await (await call(`/sync/state?since=${since}`, { token: bus.token })).json()) as StateResponse;
    const now = Date.now();
    await sync(call, bus.token, [tapAt(new Date(now), 'ON', CARD.tagSerial, 0)]);
    const { serverTime } = await state(new Date(now).toISOString());

    const { id } = (await apply()).body;
    await admin('POST', `/verifications/${id}/approve`, { tierExpiry: EXPIRY });
    const changed = (await state(serverTime)).cards.find(({ uid }) => uid === CARD.tagSerial);
    expect(changed?.passengerType).toBe('student');

    await sync(call, bus.token, [tapAt(new Date(now + 60_000), 'OFF', CARD.tagSerial, 4)]);
    const [first] = await db.select().from(trips);
    expect(first).toMatchObject({ tier: 'REGULAR', discountPaisa: 0 });
    expect(await balance(call, bus.token, CARD.tagSerial)).toBe(20_000 - 2400);

    await sync(call, bus.token, [
      tapAt(new Date(now + 120_000), 'ON', CARD.tagSerial, 4),
      tapAt(new Date(now + 180_000), 'OFF', CARD.tagSerial, 8),
    ]);
    const second = (await db.select().from(trips)).find((trip) => trip.id !== first.id);
    expect(second).toMatchObject({ tier: 'STUDENT' });
    expect(second?.discountPaisa).toBeGreaterThan(0);
  });

  it('rejects with a reason the passenger can read', async () => {
    const { db, admin, wallet, apply, photos } = await start();
    const { id } = (await apply()).body;
    expect((await admin('POST', `/verifications/${id}/reject`, {})).body).toMatchObject({ error: 'BAD_REQUEST' });
    await admin('POST', `/verifications/${id}/reject`, { reason: 'The photo is blurred' });
    expect((await wallet<Page<Verification>>('GET', '/verifications')).body.items).toMatchObject([
      { status: 'REJECTED', rejectReason: 'The photo is blurred', tierExpiry: null },
    ]);
    expect(photos.files.size).toBe(0);
    expect((await db.select().from(cards).where(eq(cards.id, CARD.id)))[0].tier).toBe('REGULAR');
  });

  it('decides once, even when two admins press at the same moment', async () => {
    const { db, admin, apply } = await start();
    const { id } = (await apply()).body;
    const answers = await Promise.all([
      admin('POST', `/verifications/${id}/approve`, { tierExpiry: EXPIRY }),
      admin('POST', `/verifications/${id}/reject`, { reason: 'No' }),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const decisions = (await db.select().from(auditLog)).filter(({ action }) => action.startsWith('verification.'));
    expect(decisions).toHaveLength(1);
  });

  it.each([undefined, '2020-01-01T00:00:00.000Z', 'next year'])('refuses the expiry date %s', async (tierExpiry) => {
    const { admin, apply, photos } = await start();
    const { id } = (await apply()).body;
    const { body } = await admin('POST', `/verifications/${id}/approve`, { tierExpiry });
    expect(body).toMatchObject({ error: 'INVALID_TIER_EXPIRY' });
    expect(photos.files.size).toBe(1);
  });

  it('does not approve a card that went to someone else in the meantime', async () => {
    const { db, admin, apply } = await start();
    const { id } = (await apply()).body;
    await db.update(cards).set({ holderId: null }).where(eq(cards.id, CARD.id));
    const { body } = await admin('POST', `/verifications/${id}/approve`, { tierExpiry: EXPIRY });
    expect(body).toMatchObject({ error: 'CARD_CHANGED_HANDS' });
    expect((await admin('POST', `/verifications/${id}/reject`, { reason: 'Not yours' })).status).toBe(200);
  });

  it('keeps the decision when the photo cannot be deleted, and deletes it the next day', async () => {
    const { db, admin, apply, photos } = await start();
    const { id } = (await apply()).body;
    photos.isDown = true;
    expect((await admin('POST', `/verifications/${id}/approve`, { tierExpiry: EXPIRY })).status).toBe(200);
    expect(photos.files.size).toBe(1);
    expect((await admin<{ failedSteps: string[] }>('POST', '/daily-job')).body.failedSteps).toEqual(['deleteOldPhotos']);
    photos.isDown = false;
    const services = { payments: {}, sendTransfer: simulatedTransfer, photos, cronSecret: undefined };
    expect((await runDailyJob(db, services, new Date())).deletedPhotos).toBe(1);
    expect(photos.files.size).toBe(0);
    expect((await runDailyJob(db, services, new Date())).deletedPhotos).toBe(0);
  });
});
