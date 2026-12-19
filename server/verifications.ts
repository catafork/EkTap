/**
 * Student and senior fares, for passengers who show an ID.
 *
 * The photo is there for one decision and is then deleted. Of the ID number only
 * the last four characters are ever stored.
 */

import { randomUUID } from 'node:crypto';
import { and, eq, inArray, isNotNull, lt, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type {
  AdminVerification,
  AdminVerificationDetail,
  ApplyRequest,
  ApproveRequest,
  Page,
  RejectRequest,
  Verification,
} from '../shared/api.js';
import type { Change } from './audit.js';
import { requireCardId, unknownCard } from './cards.js';
import { NAME_MAX_LENGTH, STATUS_REASON_MAX_LENGTH, UPLOAD_ABANDONED_MS } from './config.js';
import type { Db } from './db/client.js';
import { cards, profiles, verifications } from './db/schema.js';
import { ApiProblem, causeOf, UNIQUE_VIOLATION } from './errors.js';
import { hasId } from './ids.js';
import { badRequest, parseTimestamp, requireOneOf, requireText } from './input.js';
import type { Unchecked } from './input.js';
import { afterNewest, newestFirst, readPage, toPage } from './paging.js';
import type { PageQuery } from './paging.js';
import { requirePhoto, requirePhotos } from './photos.js';
import type { PhotoStore } from './photos.js';

const ID_NUMBER_MIN_LENGTH = 5;
const ID_NUMBER_MAX_LENGTH = 30;

function selectVerifications(db: Db, where: SQL | undefined) {
  return db
    .select({ verification: verifications, card: cards, email: profiles.email })
    .from(verifications)
    .innerJoin(cards, eq(cards.id, verifications.cardId))
    .innerJoin(profiles, eq(profiles.id, verifications.applicantId))
    .where(where)
    .$dynamic();
}

type Row = Awaited<ReturnType<typeof selectVerifications>>[number];

function toVerification({ verification, card }: Row): Verification {
  return {
    id: verification.id,
    cardUid: card.tagSerial,
    type: verification.tier as Verification['type'],
    institution: verification.institution,
    idLast4: verification.idLast4,
    status: verification.status as Verification['status'],
    rejectReason: verification.rejectReason,
    tierExpiry: verification.tierExpiry?.toISOString() ?? null,
    createdAt: verification.createdAt.toISOString(),
    decidedAt: verification.decidedAt?.toISOString() ?? null,
  };
}

function toAdminVerification(row: Row): AdminVerification {
  return { ...toVerification(row), applicantEmail: row.email, currentTier: row.card.tier };
}

async function pageOf<T>(
  db: Db,
  where: SQL | undefined,
  query: PageQuery,
  toItem: (row: Row) => T,
): Promise<Page<T>> {
  const { limit, after } = readPage(query);
  const { createdAt, id } = verifications;
  const rows = await selectVerifications(
    db,
    and(where, sql`${verifications.status} <> 'UPLOADING'`, afterNewest(createdAt, id, after)),
  )
    .orderBy(...newestFirst(createdAt, id))
    .limit(limit + 1);
  return toPage(
    rows,
    limit,
    ({ verification }) => [verification.createdAt.toISOString(), verification.id],
    toItem,
  );
}

async function find(db: Db, where: SQL | undefined): Promise<Row> {
  const [row] = await selectVerifications(db, where);
  if (row === undefined || row.verification.status === 'UPLOADING') {
    throw new ApiProblem('UNKNOWN_VERIFICATION', 'There is no such application.');
  }
  return row;
}

// ---- For the passenger ----

/**
 * Apply for a student or senior fare on a card the passenger holds.
 *
 * The row is saved before the photo, as UPLOADING, so that a photo can never be
 * left in storage with nothing that remembers to delete it.
 */
export async function applyForTier(
  db: Db,
  store: PhotoStore | null,
  userId: string,
  input: Unchecked<ApplyRequest>,
): Promise<Verification> {
  const photos = requirePhotos(store);
  const uid = requireCardId(input.cardUid);
  const tier = requireOneOf(input.type, 'type', ['STUDENT', 'SENIOR'] as const);
  const institution =
    tier === 'SENIOR' && (input.institution ?? null) === null
      ? null
      : requireText(input.institution, 'institution', NAME_MAX_LENGTH);
  const idNumber = requireText(input.idNumber, 'idNumber', ID_NUMBER_MAX_LENGTH);
  if (idNumber.length < ID_NUMBER_MIN_LENGTH) {
    throw badRequest(`idNumber must have at least ${ID_NUMBER_MIN_LENGTH} characters.`);
  }
  const { bytes, type } = requirePhoto(input.photo);

  const [card] = await db
    .select()
    .from(cards)
    .where(and(eq(cards.tagSerial, uid), eq(cards.holderId, userId)));
  if (card === undefined) throw unknownCard(uid);
  if (card.status === 'BLOCKED') {
    throw new ApiProblem('CARD_BLOCKED', 'This card is blocked.');
  }

  const id = randomUUID();
  const photoPath = `${id}.${type.slice('image/'.length)}`;
  try {
    await db
      .insert(verifications)
      .values({
        id,
        cardId: card.id,
        applicantId: userId,
        tier,
        institution,
        idLast4: idNumber.slice(-4),
        photoPath,
      });
  } catch (error) {
    if (causeOf(error).code !== UNIQUE_VIOLATION) throw error;
    throw new ApiProblem('ALREADY_APPLIED', 'There is an application for this card already.');
  }
  try {
    await photos.save(photoPath, bytes, type);
  } catch (error) {
    console.error('photo not saved', error);
    // Whatever did arrive is cleaned up now, or else by the daily job.
    await discard(db, photos, id, photoPath).catch(console.error);
    throw new ApiProblem('PHOTOS_NOT_AVAILABLE', 'The photo could not be stored. Try again.');
  }
  await db.update(verifications).set({ status: 'PENDING' }).where(eq(verifications.id, id));
  return toVerification(await find(db, eq(verifications.id, id)));
}

async function discard(db: Db, photos: PhotoStore, id: string, photoPath: string): Promise<void> {
  await photos.remove(photoPath);
  await db
    .delete(verifications)
    .where(and(eq(verifications.id, id), eq(verifications.status, 'UPLOADING')));
}

export function listMyVerifications(
  db: Db,
  userId: string,
  query: PageQuery,
): Promise<Page<Verification>> {
  return pageOf(db, eq(verifications.applicantId, userId), query, toVerification);
}

// ---- For the admin ----

export function listVerifications(
  db: Db,
  query: PageQuery & { status?: unknown },
): Promise<Page<AdminVerification>> {
  const status =
    query.status === undefined
      ? undefined
      : requireOneOf(query.status, 'status', ['PENDING', 'APPROVED', 'REJECTED'] as const);
  const where = status === undefined ? undefined : eq(verifications.status, status);
  return pageOf(db, where, query, toAdminVerification);
}

export async function getVerification(
  db: Db,
  photos: PhotoStore | null,
  id: string,
): Promise<AdminVerificationDetail> {
  const row = await find(db, hasId(verifications.id, id));
  const { photoPath, status } = row.verification;
  const isWaiting = photoPath !== null && status === 'PENDING';
  return {
    ...toAdminVerification(row),
    photoUrl: isWaiting ? await requirePhotos(photos).link(photoPath) : null,
  };
}

/** Lock an application that still waits for a decision, so that two admins cannot both decide. */
async function takeWaiting(tx: Db, id: string): Promise<typeof verifications.$inferSelect> {
  const [row] = await tx
    .select()
    .from(verifications)
    .where(hasId(verifications.id, id))
    .for('update');
  if (row === undefined || row.status === 'UPLOADING') {
    throw new ApiProblem('UNKNOWN_VERIFICATION', 'There is no such application.');
  }
  if (row.status !== 'PENDING') {
    throw new ApiProblem('ALREADY_DECIDED', 'This application has been decided already.');
  }
  return row;
}

/** Give the card its new tier. A trip that is under way keeps the one it began with. */
export async function approve(
  db: Db,
  tx: Db,
  photos: PhotoStore | null,
  adminId: string,
  id: string,
  input: Unchecked<ApproveRequest>,
): Promise<Change<AdminVerification>> {
  const tierExpiry = parseTimestamp(input.tierExpiry);
  if (tierExpiry === null || tierExpiry.getTime() <= Date.now()) {
    throw new ApiProblem(
      'INVALID_TIER_EXPIRY',
      'The tier expiry is a future time, like 2027-12-31T18:15:00.000Z.',
    );
  }
  const row = await takeWaiting(tx, id);
  const [card] = await tx
    .select()
    .from(cards)
    .where(eq(cards.id, row.cardId))
    .for('no key update');
  if (card.holderId !== row.applicantId) {
    throw new ApiProblem(
      'CARD_CHANGED_HANDS',
      'The person who applied does not hold this card any more. Reject the application.',
    );
  }
  await tx.update(cards).set({ tier: row.tier, tierExpiry }).where(eq(cards.id, card.id));
  const decision = { status: 'APPROVED', tierExpiry, decidedBy: adminId } as const;
  return decide(db, tx, photos, row.id, decision, card);
}

export async function reject(
  db: Db,
  tx: Db,
  photos: PhotoStore | null,
  adminId: string,
  id: string,
  input: Unchecked<RejectRequest>,
): Promise<Change<AdminVerification>> {
  const rejectReason = requireText(input.reason, 'reason', STATUS_REASON_MAX_LENGTH);
  const row = await takeWaiting(tx, id);
  const decision = { status: 'REJECTED', rejectReason, decidedBy: adminId } as const;
  return decide(db, tx, photos, row.id, decision);
}

/** `db` is the database outside of the transaction, for what happens after it. */
async function decide(
  db: Db,
  tx: Db,
  photos: PhotoStore | null,
  id: string,
  decision: Partial<typeof verifications.$inferInsert>,
  card?: typeof cards.$inferSelect,
): Promise<Change<AdminVerification>> {
  await tx
    .update(verifications)
    .set({ ...decision, decidedAt: sql`now()` })
    .where(eq(verifications.id, id));
  return {
    body: toAdminVerification(await find(tx, eq(verifications.id, id))),
    target: id,
    before: card && { tier: card.tier, tierExpiry: card.tierExpiry },
    // Only once the decision is safe. If this fails the daily job tries again.
    afterCommit: async () => {
      if (photos !== null) await deleteOldPhotos(db, photos, id).catch(console.error);
    },
  };
}

/**
 * Delete photos nobody needs any more: those of decided applications, and of
 * uploads that were cut off. Returns how many.
 */
export async function deleteOldPhotos(
  db: Db,
  photos: PhotoStore,
  only?: string,
): Promise<number> {
  const rows = await db
    .select()
    .from(verifications)
    .where(
      and(
        only === undefined ? undefined : eq(verifications.id, only),
        isNotNull(verifications.photoPath),
        or(
          inArray(verifications.status, ['APPROVED', 'REJECTED']),
          and(
            eq(verifications.status, 'UPLOADING'),
            lt(verifications.createdAt, new Date(Date.now() - UPLOAD_ABANDONED_MS)),
          ),
        ),
      ),
    );
  for (const { id, status, photoPath } of rows) {
    if (status === 'UPLOADING') {
      await discard(db, photos, id, photoPath as string);
    } else {
      await photos.remove(photoPath as string);
      await db.update(verifications).set({ photoPath: null }).where(eq(verifications.id, id));
    }
  }
  return rows.length;
}
