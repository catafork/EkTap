import { randomUUID } from 'node:crypto';
import { createClerkClient, verifyToken } from '@clerk/backend';
import { eq, sql } from 'drizzle-orm';
import type { RequestHandler } from 'express';
import type { Role } from '../shared/roles.js';
import type { Db } from './db/client.js';
import { profiles } from './db/schema.js';

/** Who a login token belongs to. */
export type Login = {
  clerkId: string;
  /** Their verified email, or null. Asked for only the first time they are seen. */
  email(): Promise<string | null>;
  /** A one-time ticket that signs the same login in on the EkTap app. */
  appTicket(): Promise<string>;
};

/** How long an app sign-in ticket lasts: long enough to tap Open EkTap. */
export const APP_TICKET_SECONDS = 120;

/** The login a token belongs to, or null when the token is no good. */
export type VerifyToken = (token: string) => Promise<Login | null>;

export function clerkTokenVerifier(secretKey: string): VerifyToken {
  const clerk = createClerkClient({ secretKey });
  return async (token) => {
    const claims = await verifyToken(token, { secretKey }).catch(() => null);
    if (claims === null) return null;
    return {
      clerkId: claims.sub,
      async email() {
        const { primaryEmailAddress } = await clerk.users.getUser(claims.sub);
        return primaryEmailAddress?.verification?.status === 'verified'
          ? primaryEmailAddress.emailAddress
          : null;
      },
      async appTicket() {
        const { token: ticket } = await clerk.signInTokens.createSignInToken({
          userId: claims.sub,
          expiresInSeconds: APP_TICKET_SECONDS,
        });
        return ticket;
      },
    };
  };
}

type Profile = { id: string; role: Role };

/**
 * The profile of a login. The first time a Clerk login is seen it takes over the
 * profile with its verified email, which keeps an account made before Clerk, or
 * else gets a new profile as a PASSENGER, the column's default.
 */
async function profileOf(db: Db, login: Login): Promise<Profile> {
  const columns = { id: profiles.id, role: profiles.role };
  const [known] = await db
    .select(columns)
    .from(profiles)
    .where(eq(profiles.clerkId, login.clerkId));
  if (known) return known;

  const email = await login.email();
  if (email !== null) {
    const [claimed] = await db
      .update(profiles)
      .set({ clerkId: login.clerkId })
      .where(sql`lower(${profiles.email}) = lower(${email})`)
      .returning(columns);
    if (claimed) return claimed;
  }
  // Two first requests at once: the second insert does nothing, and both read the one row.
  await db
    .insert(profiles)
    .values({ id: randomUUID(), clerkId: login.clerkId, email })
    .onConflictDoNothing();
  const [created] = await db
    .select(columns)
    .from(profiles)
    .where(eq(profiles.clerkId, login.clerkId));
  return created;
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
    if (login === null) {
      res.status(401).json({ error: 'NOT_SIGNED_IN' });
      return;
    }
    res.locals.login = login;
    res.locals.user = await profileOf(db, login);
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
