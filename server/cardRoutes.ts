/** /api/admin/cards. server/app.ts lets only an ADMIN in. */

import { Router } from 'express';
import type { Response } from 'express';
import type { AdminCard, Page, UnknownCard } from '../shared/api.js';
import {
  changeCardStatus,
  changeTier,
  getCard,
  listCards,
  listUnknownCards,
  registerCard,
} from './cards.js';
import type { Db } from './db/client.js';

export function cardRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res: Response<Page<AdminCard>>) => {
    res.json(await listCards(db, req.query));
  });

  router.post('/', async (req, res: Response<AdminCard>) => {
    res.status(201).json(await registerCard(db, req.body ?? {}));
  });

  // Before /:uid, which would match it too.
  router.get('/unknown', async (req, res: Response<Page<UnknownCard>>) => {
    res.json(await listUnknownCards(db, req.query));
  });

  router.get('/:uid', async (req, res: Response<AdminCard>) => {
    res.json(await getCard(db, req.params.uid));
  });

  router.patch('/:uid/tier', async (req, res: Response<AdminCard>) => {
    res.json(await changeTier(db, req.params.uid, req.body ?? {}));
  });

  router.post('/:uid/block', async (req, res: Response<AdminCard>) => {
    res.json(await changeCardStatus(db, req.params.uid, 'BLOCKED', req.body ?? {}));
  });

  router.post('/:uid/unblock', async (req, res: Response<AdminCard>) => {
    res.json(await changeCardStatus(db, req.params.uid, 'ACTIVE', req.body ?? {}));
  });

  return router;
}
