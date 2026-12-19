import express from 'express';
import type { Response } from 'express';
import type {
  CloseForgottenTripsResponse,
  DailyJobResponse,
  HealthResponse,
  MeResponse,
} from '../shared/api.js';
import { adminRouter } from './admin.js';
import { authenticate, requireRole } from './auth.js';
import type { VerifyToken } from './auth.js';
import { cardRouter } from './cardRoutes.js';
import { requireCronSecret, runDailyJob } from './dailyJob.js';
import type { Services } from './dailyJob.js';
import type { Db } from './db/client.js';
import { answerError, answerNoRoute } from './errors.js';
import { ownerRouter } from './owner.js';
import { closeForgottenTrips, readerRouter } from './reader.js';
import { returnFromPayment } from './topups.js';
import { walletRouter } from './wallet.js';

export function createApp(db: Db, verifyToken: VerifyToken, services: Services) {
  const app = express();

  // Vercel's proxy puts the caller's address in X-Forwarded-For. req.ip reads it from there.
  app.set('trust proxy', 1);
  app.use(express.json());

  app.get('/api/health', (_req, res: Response<HealthResponse>) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // The conductor phone signs in with its own device token, not a Supabase login.
  app.use('/api', readerRouter(db));

  // A browser sent back by a payment provider has no login with it. Nothing it
  // says is believed: the provider is asked.
  app.get('/api/payments/:provider/return/:id', async (req, res) => {
    const { provider, id } = req.params;
    await returnFromPayment(db, services.payments, provider, id, req.query);
    res.redirect(303, `/wallet?topup=${encodeURIComponent(id)}`);
  });

  // Called by Vercel once a day. See "crons" in vercel.json.
  app.get('/api/cron/daily', async (req, res: Response<DailyJobResponse>) => {
    requireCronSecret(services.cronSecret, req.headers.authorization);
    res.json(await runDailyJob(db, services, new Date()));
  });

  const signedIn = authenticate(db, verifyToken);

  app.get('/api/me', signedIn, (_req, res: Response<MeResponse>) => {
    res.json(res.locals.user);
  });

  // Everything under these three paths needs the matching role.
  app.use('/api/wallet', signedIn, requireRole('PASSENGER'));
  app.use('/api/owner', signedIn, requireRole('OWNER'));
  app.use('/api/admin', signedIn, requireRole('ADMIN'));

  app.use('/api/admin/cards', cardRouter(db));

  app.post('/api/admin/close-forgotten-trips', async (_req, res: Response<CloseForgottenTripsResponse>) => {
    res.json({ closed: await closeForgottenTrips(db, new Date()) });
  });

  app.use('/api/wallet', walletRouter(db, services.payments));
  app.use('/api/admin', adminRouter(db, services));
  app.use('/api/owner', ownerRouter(db));

  app.use(answerNoRoute);
  app.use(answerError);
  return app;
}
