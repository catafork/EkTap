import { eq, sql } from 'drizzle-orm';
import express from 'express';
import { isRole } from '../shared/roles.js';
import { authenticate, requireRole } from './auth.js';
import type { Login, VerifyToken } from './auth.js';
import type { Db } from './db/client.js';
import { profiles } from './db/schema.js';
import { adminRouter } from './admin.js';
import { ownerRouter } from './owner.js';
import { closeForgottenTrips, readerRouter } from './reader.js';
import { walletRouter } from './wallet.js';

export function createApp(db: Db, verifyToken: VerifyToken) {
  const app = express();

  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // The conductor phone signs in with its own device token, not a Clerk login.
  app.use('/api', readerRouter(db));

  const signedIn = authenticate(db, verifyToken);

  app.get('/api/me', signedIn, (_req, res) => {
    res.json(res.locals.user);
  });

  // The website hands the passenger's login to the EkTap app with this.
  app.post('/api/app-ticket', signedIn, async (_req, res) => {
    res.json({ ticket: await (res.locals.login as Login).appTicket() });
  });

  // Everything under these three paths needs the matching role.
  app.use('/api/wallet', signedIn, requireRole('PASSENGER'));
  app.use('/api/owner', signedIn, requireRole('OWNER'));
  app.use('/api/admin', signedIn, requireRole('ADMIN'));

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
