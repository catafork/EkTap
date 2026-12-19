/**
 * Top-ups paid with eSewa or Khalti.
 *
 *   POST /api/wallet/payments      start one: { cardId, amountPaisa, provider } -> { id, url }
 *   GET  /api/wallet/payments/:id  how it went, asking the gateway if it is still pending
 *   GET  /api/pay/:id              opens eSewa's checkout page (eSewa takes a form post, not a link)
 *   GET  /api/pay/:id/return       where both gateways send the passenger back
 *
 * The app opens `url` in the browser and the passenger pays on the gateway's own
 * page. Nobody checks anything by hand: the money is added the moment the
 * gateway confirms, whether the browser comes back here or the app asks.
 * What arrives through the browser is never trusted, only the gateway's own answer.
 */

import { and, eq } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { cardBalances } from './accounts.js';
import { PAYMENT_ABANDONED_MS } from './config.js';
import type { Db } from './db/client.js';
import { cards, payments } from './db/schema.js';
import type { Gateways, Provider } from './gateways.js';
import { postTransaction } from './ledger.js';
import { WALLET_TOPUP_MAX_PAISA, WALLET_TOPUP_MIN_PAISA } from './wallet.js';

/** Where the gateway's return page sends the passenger: the EkTap app. */
export const APP_PAID_RETURN = 'np.ektap.customer://paid';

const PROVIDERS: readonly Provider[] = ['ESEWA', 'KHALTI'];
const PROVIDER_NAMES: Record<Provider, string> = { ESEWA: 'eSewa', KHALTI: 'Khalti' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Payment = typeof payments.$inferSelect;

/** This server's own address, as the browser reached it. */
function origin(req: Request): string {
  return `${req.protocol}://${req.get('host')}`;
}

/**
 * Asks the gateway about a pending payment and records the answer. A paid one
 * reaches the card once, however many times this runs.
 */
async function settle(db: Db, gateways: Gateways, payment: Payment, now: Date): Promise<Payment> {
  if (payment.status !== 'PENDING') return payment;
  const answer = await gateways.status(payment);
  const abandoned = now.getTime() - payment.createdAt.getTime() > PAYMENT_ABANDONED_MS;
  const status =
    answer === 'PAID' ? 'PAID' : answer === 'FAILED' || (answer === 'NOT_STARTED' && abandoned) ? 'FAILED' : null;
  if (status === null) return payment;

  if (status === 'PAID') {
    await postTransaction(db, {
      kind: 'TOP_UP',
      idempotencyKey: `payment:${payment.id}`,
      entries: [
        { account: 'EXTERNAL_CASH', amountPaisa: -payment.amountPaisa },
        { account: 'CARD_FLOAT', cardId: payment.cardId, amountPaisa: payment.amountPaisa },
      ],
    });
  }
  const [updated] = await db
    .update(payments)
    .set({ status, settledAt: now })
    .where(and(eq(payments.id, payment.id), eq(payments.status, 'PENDING')))
    .returning();
  // Another request settled it first; it reached the same answer.
  return updated ?? { ...payment, status, settledAt: now };
}

async function find(db: Db, id: string): Promise<Payment | undefined> {
  if (!UUID.test(id)) return undefined;
  const [payment] = await db.select().from(payments).where(eq(payments.id, id));
  return payment;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function page(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title></head>
<body style="font-family:system-ui,sans-serif;max-width:28rem;margin:4rem auto;padding:0 1.5rem;text-align:center">
${body}
</body></html>`;
}

function rupeesText(paisa: number): string {
  const rest = paisa % 100;
  return `Rs ${Math.floor(paisa / 100).toLocaleString('en-IN')}${rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`}`;
}

/** Signed in, under /api/wallet. */
export function walletPaymentsRouter(db: Db, gateways: Gateways): Router {
  const router = Router();

  router.post('/', async (req, res) => {
    const userId: string = res.locals.user.id;
    const { cardId, amountPaisa, provider } = (req.body ?? {}) as Record<string, unknown>;
    if (
      typeof cardId !== 'string' ||
      !PROVIDERS.includes(provider as Provider) ||
      !Number.isSafeInteger(amountPaisa) ||
      (amountPaisa as number) % 100 !== 0 ||
      (amountPaisa as number) < WALLET_TOPUP_MIN_PAISA ||
      (amountPaisa as number) > WALLET_TOPUP_MAX_PAISA
    ) {
      res.status(400).json({ error: 'BAD_TOP_UP' });
      return;
    }
    const [card] = await db
      .select()
      .from(cards)
      .where(and(eq(cards.id, cardId), eq(cards.holderId, userId)));
    if (card === undefined) {
      res.status(404).json({ error: 'NOT_YOUR_CARD' });
      return;
    }
    if (card.status === 'BLOCKED') {
      res.status(409).json({ error: 'CARD_BLOCKED' });
      return;
    }
    const [payment] = await db
      .insert(payments)
      .values({ cardId, holderId: userId, provider: provider as Provider, amountPaisa: amountPaisa as number })
      .returning();
    const back = `${origin(req)}/api/pay/${payment.id}/return`;

    if (payment.provider === 'ESEWA') {
      res.json({ id: payment.id, url: `${origin(req)}/api/pay/${payment.id}` });
      return;
    }
    try {
      const started = await gateways.startKhalti(payment, back, origin(req));
      await db.update(payments).set({ providerRef: started.ref }).where(eq(payments.id, payment.id));
      res.json({ id: payment.id, url: started.url });
    } catch (e) {
      console.error(e);
      await db.update(payments).set({ status: 'FAILED', settledAt: new Date() }).where(eq(payments.id, payment.id));
      res.status(502).json({ error: 'GATEWAY_DOWN' });
    }
  });

  router.get('/:id', async (req, res) => {
    const payment = await find(db, req.params.id);
    if (payment === undefined || payment.holderId !== res.locals.user.id) {
      res.status(404).json({ error: 'NO_SUCH_PAYMENT' });
      return;
    }
    let settled = payment;
    try {
      settled = await settle(db, gateways, payment, new Date());
    } catch (e) {
      // The gateway is unreachable: still pending, ask again later.
      console.error(e);
    }
    const balances = await cardBalances(db, [settled.cardId]);
    res.json({
      id: settled.id,
      provider: settled.provider,
      amountPaisa: settled.amountPaisa,
      status: settled.status,
      balancePaisa: balances.get(settled.cardId) ?? 0,
    });
  });

  return router;
}

/** The browser's side, under /api/pay. No login: a payment id only lets the gateway be asked about it. */
export function payPagesRouter(db: Db, gateways: Gateways): Router {
  const router = Router();

  router.get('/:id', async (req, res) => {
    const payment = await find(db, req.params.id);
    if (payment === undefined || payment.provider !== 'ESEWA' || payment.status !== 'PENDING') {
      res.status(404).send(page('Not found', '<p>This payment has already finished. Go back to EkTap.</p>'));
      return;
    }
    const back = `${origin(req)}/api/pay/${payment.id}/return`;
    const form = gateways.esewaForm(payment, back, back);
    const inputs = Object.entries(form.fields)
      .map(([name, value]) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`)
      .join('');
    res.send(
      page(
        'Opening eSewa',
        `<form id="pay" method="post" action="${form.action}">${inputs}
<p>Opening eSewa to pay ${rupeesText(payment.amountPaisa)}…</p>
<button type="submit">Continue to eSewa</button></form>
<script>document.getElementById('pay').submit()</script>`,
      ),
    );
  });

  router.get('/:id/return', async (req, res) => {
    const found = await find(db, req.params.id);
    if (found === undefined) {
      res.status(404).send(page('Not found', '<p>No such payment.</p>'));
      return;
    }
    let payment = found;
    try {
      payment = await settle(db, gateways, found, new Date());
    } catch (e) {
      console.error(e);
    }
    const name = PROVIDER_NAMES[payment.provider];
    const amount = rupeesText(payment.amountPaisa);
    const message =
      payment.status === 'PAID'
        ? `<h1>${amount} added</h1><p>Your EkTap card has been topped up through ${name}.</p>`
        : payment.status === 'FAILED'
          ? `<h1>Payment not made</h1><p>Nothing was taken. You can try again in EkTap.</p>`
          : `<h1>Waiting for ${name}</h1><p>If you paid, ${amount} will be added as soon as ${name} confirms it.</p>`;
    const app = `${APP_PAID_RETURN}?payment=${payment.id}`;
    res.send(
      page(
        'EkTap',
        `${message}<p><a href="${app}" style="display:inline-block;padding:.9rem 1.6rem;border-radius:999px;background:#1a73e8;color:#fff;text-decoration:none">Back to EkTap</a></p>
<script>location.href=${JSON.stringify(app)}</script>`,
      ),
    );
  });

  return router;
}
