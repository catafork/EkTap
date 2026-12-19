/** /api/admin/cards. server/app.ts lets only an ADMIN in. */

import { eq } from 'drizzle-orm';
import { Router } from 'express';
import type { Response } from 'express';
import type {
  AdminCard,
  AdminTopUp,
  CardReplacement,
  ClaimCodeResponse,
  Page,
  UnknownCard,
} from '../shared/api.js';
import { audited } from './audit.js';
import {
  changeCardStatus,
  changeTier,
  getCard,
  listCards,
  listUnknownCards,
  registerCard,
} from './cards.js';
import type { Db } from './db/client.js';
import { cards } from './db/schema.js';
import { replaceCard } from './replacements.js';
import { cashTopUp } from './topups.js';
import { createClaimCode, unlinkCard } from './wallet.js';

export function cardRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (req, res: Response<Page<AdminCard>>) => {
    res.json(await listCards(db, req.query));
  });

  router.post(
    '/',
    audited<AdminCard>(db, 'card.register', async (tx, req) => {
      const body = await registerCard(tx, req.body ?? {});
      return { status: 201, body, target: body.uid };
    }),
  );

  // Before /:uid, which would match it too.
  router.get('/unknown', async (req, res: Response<Page<UnknownCard>>) => {
    res.json(await listUnknownCards(db, req.query));
  });

  router.get('/:uid', async (req, res: Response<AdminCard>) => {
    res.json(await getCard(db, req.params.uid));
  });

  router.patch(
    '/:uid/tier',
    audited<AdminCard>(db, 'card.changeTier', async (tx, req) => {
      const { tier, tierExpiry } = await getCard(tx, req.params.uid);
      const body = await changeTier(tx, req.params.uid, req.body ?? {});
      return { body, target: body.uid, before: { tier, tierExpiry } };
    }),
  );

  const changeStatus = (action: string, to: 'ACTIVE' | 'BLOCKED') =>
    audited<AdminCard>(db, action, async (tx, req) => {
      const { status, statusReason } = await getCard(tx, req.params.uid);
      const body = await changeCardStatus(tx, req.params.uid, to, req.body ?? {});
      return { body, target: body.uid, before: { status, statusReason } };
    });

  router.post('/:uid/block', changeStatus('card.block', 'BLOCKED'));
  router.post('/:uid/unblock', changeStatus('card.unblock', 'ACTIVE'));

  // The log does not get the code itself: whoever has it can take the card.
  router.post(
    '/:uid/claim-code',
    audited<ClaimCodeResponse>(db, 'card.claimCode', async (tx, req) => {
      const body = await createClaimCode(tx, req.params.uid);
      return { status: 201, body, target: body.uid };
    }),
  );

  router.post(
    '/:uid/unlink',
    audited<AdminCard>(db, 'card.unlink', async (tx, req) => {
      const { uid, linked } = await getCard(tx, req.params.uid);
      if (linked) await unlinkCard(tx, eq(cards.tagSerial, uid));
      return { body: await getCard(tx, uid), target: uid, before: { linked } };
    }),
  );

  router.post(
    '/:uid/cash-top-up',
    audited<AdminTopUp>(db, 'card.cashTopUp', async (tx, req, res) => {
      const body = await cashTopUp(tx, res.locals.user.id, req.params.uid, req.body ?? {});
      return { status: 201, body, target: body.cardUid };
    }),
  );

  router.post(
    '/:uid/replace',
    audited<CardReplacement>(db, 'card.replace', (tx, req) =>
      replaceCard(tx, req.params.uid, req.body ?? {}),
    ),
  );

  return router;
}
