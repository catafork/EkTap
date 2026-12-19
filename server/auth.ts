import { createClient } from '@supabase/supabase-js';
import { eq, sql } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import type { Role } from '../shared/roles.js';
import type { Db } from './db/client.js';
import { profiles } from './db/schema.js';
import { ApiProblem } from './errors.js';

export type Login = { id: string; email: string | null };

/** Whose login token this is, or null when the token is no good. */
export type VerifyToken = (token: string) => Promise<Login | null>;

export function supabaseTokenVerifier(url: string, publishableKey: string): VerifyToken {
  const supabase = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return async (token) => {
    const { data } = await supabase.auth.getClaims(token);
    return data ? { id: data.claims.sub, email: data.claims.email ?? null } : null;
  };
}

/** Everyone starts as a PASSENGER, the column's default, the first time they are seen. */
async function loadRole(db: Db, login: Login): Promise<Role> {
  await db
    .insert(profiles)
    .values(login)
    .onConflictDoUpdate({
      target: profiles.id,
      set: { email: sql`excluded.email` },
      setWhere: sql`${profiles.email} is distinct from excluded.email`,
    });
  const [profile] = await db
    .select({ role: profiles.role })
    .from(profiles)
    .where(eq(profiles.id, login.id));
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
    const login = token === undefined ? null : await verifyToken(token);
    if (login === null) throw new ApiProblem('NOT_SIGNED_IN', 'Sign in first.');
    res.locals.user = { id: login.id, role: await loadRole(db, login) };
    next();
  };
}

/** Runs after authenticate. */
export function requireRole(role: Role): RequestHandler {
  return (_req, res, next) => {
    if (res.locals.user.role !== role) {
      throw new ApiProblem('WRONG_ROLE', `This is only for the role ${role}.`);
    }
    next();
  };
}
