/**
 * Who changed what, and when. Every route with which an admin or an owner changes
 * something goes through here; a test fails for one that does not.
 *
 * The change and its line in the log are saved in one transaction, so there is
 * never one without the other.
 */

import { and, eq } from 'drizzle-orm';
import type { Request, RequestHandler, Response } from 'express';
import type { AuditEntry, Page } from '../shared/api.js';
import type { Db } from './db/client.js';
import { auditLog, profiles } from './db/schema.js';
import { hasId } from './ids.js';
import { badRequest } from './input.js';
import { afterNewest, newestFirst, readPage, toPage } from './paging.js';
import type { PageQuery } from './paging.js';

type ChangeRequest = Request<Record<string, string>>;

export type Change<T> = {
  /** What to answer. */
  body: T;
  status?: 200 | 201;
  /** The id of what was changed. */
  target: string;
  /** How it was before. Never put a code or a token in here. */
  before?: unknown;
  /** Runs once everything is saved, for things outside the database. */
  afterCommit?: () => Promise<void>;
};

async function writeAudit(
  db: Db,
  res: Response,
  entry: { action: string; target: string; before?: unknown; input: unknown },
): Promise<void> {
  // Postgres cannot store this character, even in a field the route does not use.
  if (JSON.stringify(entry.input).includes('\\u0000')) {
    throw badRequest('Text may not contain a NUL character.');
  }
  const { id, role } = res.locals.user;
  await db.insert(auditLog).values({ actorId: id, actorRole: role, ...entry });
}

/** A route that changes something. Everything it does must go through the tx it is given. */
export function audited<T>(
  db: Db,
  action: string,
  change: (tx: Db, req: ChangeRequest, res: Response) => Promise<Change<T>>,
): RequestHandler<Record<string, string>, T> {
  return async (req, res) => {
    const { body, status, afterCommit } = await db.transaction(async (tx) => {
      const result = await change(tx, req, res);
      const { target, before } = result;
      await writeAudit(tx, res, { action, target, before, input: { ...req.params, ...req.body } });
      return result;
    });
    await afterCommit?.();
    res.status(status ?? 200).json(body);
  };
}

/**
 * A job an admin starts, made of many transactions of its own. It is logged before
 * it begins, so that the log has it whatever happens next.
 */
export function auditedJob<T>(
  db: Db,
  action: string,
  run: () => Promise<T>,
): RequestHandler<Record<string, string>, T> {
  return async (_req, res) => {
    await writeAudit(db, res, { action, target: action, input: null });
    res.json(await run());
  };
}

/** For a command run on the server's own computer, where nobody is signed in. */
export async function auditCommand(
  tx: Db,
  entry: { action: string; target: string; input: unknown },
): Promise<void> {
  await tx.insert(auditLog).values({ actorRole: 'COMMAND', ...entry });
}

/** The log, newest first. ?target= is what was changed, ?actorId= who changed it. */
export async function listAudit(
  db: Db,
  query: PageQuery & { target?: unknown; actorId?: unknown },
): Promise<Page<AuditEntry>> {
  const { limit, after } = readPage(query);
  const rows = await db
    .select({ entry: auditLog, email: profiles.email })
    .from(auditLog)
    .leftJoin(profiles, eq(profiles.id, auditLog.actorId))
    .where(
      and(
        query.target === undefined ? undefined : eq(auditLog.target, String(query.target)),
        query.actorId === undefined ? undefined : hasId(auditLog.actorId, String(query.actorId)),
        afterNewest(auditLog.at, auditLog.id, after),
      ),
    )
    .orderBy(...newestFirst(auditLog.at, auditLog.id))
    .limit(limit + 1);
  return toPage(
    rows,
    limit,
    ({ entry }) => [entry.at.toISOString(), entry.id],
    ({ entry, email }) => ({
      id: entry.id,
      at: entry.at.toISOString(),
      actor: entry.actorId === null ? null : { id: entry.actorId, email },
      role: entry.actorRole,
      action: entry.action,
      target: entry.target,
      before: entry.before,
      input: entry.input,
    }),
  );
}
