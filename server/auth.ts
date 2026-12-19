import { createClient } from '@supabase/supabase-js';
import { eq } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import type { Role } from '../shared/roles.js';
import type { Db } from './db/client.js';
import { profiles } from './db/schema.js';

/** The user id a login token belongs to, or null when the token is no good. */
export type VerifyToken = (token: string) => Promise<string | null>;

export function supabaseTokenVerifier(url: string, publishableKey: string): VerifyToken {
  const supabase = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return async (token) => {
    const { data } = await supabase.auth.getClaims(token);
    return data?.claims.sub ?? null;
  };
}

/** Everyone starts as a PASSENGER, the column's default, the first time they are seen. */
async function loadRole(db: Db, userId: string): Promise<Role> {
  await db.insert(profiles).values({ id: userId }).onConflictDoNothing();
  const [profile] = await db
    .select({ role: profiles.role })
    .from(profiles)
    .where(eq(profiles.id, userId));
  return profile.role;
}

/**
 * Verify the bearer token and put { id, role } in res.locals.user.
 *
 * The role is read from the database on every request, never from the token, so
 * a role change takes effect at once and a user cannot choose their own.
 */
export function authenticate(db: Db, verifyToken: VerifyToken): RequestHandler {
  return async (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    const id = token === undefined ? null : await verifyToken(token);
    if (id === null) {
      res.status(401).json({ error: 'NOT_SIGNED_IN' });
      return;
    }
    res.locals.user = { id, role: await loadRole(db, id) };
    next();
  };
}

/** Runs after authenticate. */
export function requireRole(role: Role): RequestHandler {
  return (_req, res, next) => {
    if (res.locals.user.role !== role) {
      res.status(403).json({ error: 'WRONG_ROLE' });
      return;
    }
    next();
  };
}
