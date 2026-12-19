import { eq, sql } from 'drizzle-orm';
import express from 'express';
import { isRole } from '../shared/roles.js';
import { authenticate, requireRole } from './auth.js';
import { APP_TICKET_SECONDS, type Login, type VerifyToken } from './auth.js';
import type { Db } from './db/client.js';
import { appSignIns, profiles } from './db/schema.js';
import type { Gateways } from './gateways.js';
import { adminRouter } from './admin.js';
import { ownerRouter } from './owner.js';
import { payPagesRouter, walletPaymentsRouter } from './payments.js';
import { closeForgottenTrips, readerRouter } from './reader.js';
import { walletRouter } from './wallet.js';

/** The random state the EkTap app opens /app-sign-in with. */
const APP_STATE = /^[A-Za-z0-9_-]{16,64}$/;

export function createApp(db: Db, verifyToken: VerifyToken, gateways: Gateways) {
  const app = express();

  // Vercel's proxy says whether the browser came over https, for the gateways' return links.
  app.set('trust proxy', true);

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // eSewa and Khalti send the passenger's browser here.
  app.use('/api/pay', payPagesRouter(db, gateways));

  // The conductor phone signs in with its own device token, not a Clerk login.
  app.use('/api', readerRouter(db));

  const signedIn = authenticate(db, verifyToken);

  app.get('/api/me', signedIn, (_req, res) => {
    res.json(res.locals.user);
  });

  // The website leaves the passenger's login here for the EkTap app, under the app's state.
  app.post('/api/app-ticket', signedIn, async (req, res) => {
    const state: unknown = req.body?.state;
    if (typeof state !== 'string' || !APP_STATE.test(state)) {
      res.status(400).json({ error: 'BAD_STATE' });
      return;
    }
    const ticket = await (res.locals.login as Login).appTicket();
    await db
      .insert(appSignIns)
      .values({ state, ticket })
      .onConflictDoUpdate({ target: appSignIns.state, set: { ticket, createdAt: sql`now()` } });
    res.json({ ticket });
  });

  // The app collects it: once, within the ticket's two minutes. No login: the state is the secret.
  app.get('/api/app-ticket/:state', async (req, res) => {
    await db
      .delete(appSignIns)
      .where(sql`${appSignIns.createdAt} < now() - make_interval(secs => ${APP_TICKET_SECONDS})`);
    const [row] = await db
      .delete(appSignIns)
      .where(eq(appSignIns.state, req.params.state))
      .returning({ ticket: appSignIns.ticket });
    if (row === undefined) {
      res.status(404).json({ error: 'NOT_SIGNED_IN_YET' });
      return;
    }
    res.json({ ticket: row.ticket });
  });

  // Everything under these three paths needs the matching role.
  app.use('/api/wallet', signedIn, requireRole('PASSENGER'));
  app.use('/api/owner', signedIn, requireRole('OWNER'));
  app.use('/api/admin', signedIn, requireRole('ADMIN'));

  app.use('/api/wallet/payments', walletPaymentsRouter(db, gateways));
  app.use('/api/wallet', walletRouter(db));
  app.use('/api/owner', ownerRouter(db));
  app.use('/api/admin', adminRouter(db));

  app.post('/api/admin/close-forgotten-trips', async (_req, res) => {
    res.json({ closed: await closeForgottenTrips(db, new Date()) });
  });

  app.patch('/api/admin/profiles/:id', async (req, res) => {
    const role: unknown = req.body?.role;
    if (!isRole(role)) {
      res.status(400).json({ error: 'UNKNOWN_ROLE' });
      return;
    }
    const [updated] = await db
      .update(profiles)
      .set({ role })
      // Compared as text so an id that is not a uuid is a 404, not a query error.
      .where(eq(sql`${profiles.id}::text`, req.params.id))
      .returning({ id: profiles.id, role: profiles.role });
    if (updated === undefined) {
      res.status(404).json({ error: 'NO_SUCH_PROFILE' });
      return;
    }
    res.json(updated);
  });

  return app;
}
