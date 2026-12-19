/** /api/admin: applications, anomalies, lost cards, the concession record and the audit log. */

import { Router } from 'express';
import type { Response } from 'express';
import type {
  AdminVerification,
  AdminVerificationDetail,
  Anomaly,
  AuditEntry,
  CardReplacement,
  ConcessionsResponse,
  ConcessionTrip,
  Page,
} from '../shared/api.js';
import { closeAnomaly, getAnomaly, listAnomalies } from './anomalies.js';
import type { AnomalyAction } from './anomalies.js';
import { audited, listAudit } from './audit.js';
import { concessionCsv, getConcessions, listConcessionTrips } from './concessions.js';
import type { Db } from './db/client.js';
import type { PhotoStore } from './photos.js';
import { listReplacements, moveBalance } from './replacements.js';
import { approve, getVerification, listVerifications, reject } from './verifications.js';

export function trustRouter(db: Db, photos: PhotoStore | null): Router {
  const router = Router();

  router.get('/verifications', async (req, res: Response<Page<AdminVerification>>) => {
    res.json(await listVerifications(db, req.query));
  });

  router.get('/verifications/:id', async (req, res: Response<AdminVerificationDetail>) => {
    res.json(await getVerification(db, photos, req.params.id));
  });

  router.post(
    '/verifications/:id/approve',
    audited<AdminVerification>(db, 'verification.approve', (tx, req, res) =>
      approve(db, tx, photos, res.locals.user.id, req.params.id, req.body ?? {}),
    ),
  );

  router.post(
    '/verifications/:id/reject',
    audited<AdminVerification>(db, 'verification.reject', (tx, req, res) =>
      reject(db, tx, photos, res.locals.user.id, req.params.id, req.body ?? {}),
    ),
  );

  router.get('/anomalies', async (req, res: Response<Page<Anomaly>>) => {
    res.json(await listAnomalies(db, req.query));
  });

  router.get('/anomalies/:id', async (req, res: Response<Anomaly>) => {
    res.json(await getAnomaly(db, req.params.id));
  });

  const close = (action: AnomalyAction) =>
    audited<Anomaly>(db, `anomaly.${action}`, (tx, req, res) =>
      closeAnomaly(tx, res.locals.user.id, req.params.id, action, req.body ?? {}),
    );

  router.post('/anomalies/:id/dismiss', close('dismiss'));
  router.post('/anomalies/:id/block-card', close('blockCard'));
  router.post('/anomalies/:id/revoke-phone', close('revokePhone'));

  router.get('/replacements', async (req, res: Response<Page<CardReplacement>>) => {
    res.json(await listReplacements(db, req.query));
  });

  router.post(
    '/replacements/:id/move-balance',
    audited<CardReplacement>(db, 'replacement.moveBalance', (tx, req) =>
      moveBalance(tx, req.params.id, new Date()),
    ),
  );

  router.get('/concessions', async (req, res: Response<ConcessionsResponse>) => {
    res.json(await getConcessions(db, req.query));
  });

  router.get('/concessions/trips', async (req, res: Response<Page<ConcessionTrip>>) => {
    res.json(await listConcessionTrips(db, req.query));
  });

  router.get('/concessions/csv', async (req, res) => {
    const { name, text } = await concessionCsv(db, req.query);
    res.type('text/csv').attachment(name).send(text);
  });

  router.get('/audit', async (req, res: Response<Page<AuditEntry>>) => {
    res.json(await listAudit(db, req.query));
  });

  return router;
}
