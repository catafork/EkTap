/**
 * Payment providers: the one thing server/topups.ts knows about how people pay.
 *
 * A browser coming back from a provider proves nothing, even with a good
 * signature. Only check(), which asks the provider itself, says what was paid.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Checkout, OnlineProvider } from '../shared/api.js';
import { PAISA_PER_RUPEE, rupeesToPaisa } from '../shared/money.js';
import { PROVIDER_TIMEOUT_MS } from './config.js';
import { ApiProblem } from './errors.js';

/**
 * A top-up as a provider sees it. The id is what both sides call the payment.
 * providerReference is what checkout gave back, for a provider that names the payment itself.
 */
export type Payment = { id: string; amountPaisa: number; providerReference?: string | null };

export type PaymentState =
  | { state: 'PAID'; amountPaisa: number; reference: string }
  /** Started and not finished. */
  | { state: 'PENDING' }
  | { state: 'FAILED' }
  /** Never started, or started and left until it expired. The provider does not say which. */
  | { state: 'NOT_FOUND' }
  /** Something a person has to look at. */
  | { state: 'UNCLEAR' };

export interface PaymentProvider {
  /**
   * What the browser must send, and where, for the passenger to pay. `reference`: the
   * provider's own name for the payment, kept as the top-up's providerReference.
   */
  checkout(payment: Payment, returnUrl: string): Promise<Checkout & { reference?: string }>;
  /**
   * Look at what the browser brought back. True when it says the payment went
   * through, false when it says nothing. Throws BAD_SIGNATURE when it is forged.
   */
  readReturn(payment: Payment, query: Record<string, unknown>): boolean;
  /** Ask the provider what became of the payment. */
  check(payment: Payment): Promise<PaymentState>;
}

export type PaymentProviders = Partial<Record<OnlineProvider, PaymentProvider>>;

// ---- Mock ----

/** Takes no money and always succeeds. Only for demos: see paymentProviders. */
export const mockProvider: PaymentProvider = {
  checkout: async (_payment, returnUrl) => ({ url: returnUrl, method: 'GET', fields: {} }),
  readReturn: () => true,
  check: async ({ id, amountPaisa }) => ({
    state: 'PAID',
    amountPaisa,
    reference: `MOCK-${id.slice(0, 8)}`,
  }),
};

// ---- eSewa ePay v2 ----

export type EsewaSettings = {
  formUrl: string;
  statusUrl: string;
  productCode: string;
  secretKey: string;
};

/**
 * eSewa's public test shop, from https://developer.esewa.com.np/pages/Epay and
 * /pages/Test-credentials, read on 2026-12-19. Anyone may pay here with eSewa's
 * test logins and no real money. The key is printed in their docs, so it is no
 * secret. A live shop's key is, and belongs in .env.
 */
export const ESEWA_SANDBOX: EsewaSettings = {
  formUrl: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
  statusUrl: 'https://rc.esewa.com.np/api/epay/transaction/status/',
  productCode: 'EPAYTEST',
  secretKey: '8gBm/:&EnhH.1/q',
};

const REQUEST_FIELDS = ['total_amount', 'transaction_uuid', 'product_code'];
const RETURN_FIELDS = [
  'transaction_code',
  'status',
  'total_amount',
  'transaction_uuid',
  'product_code',
  'signed_field_names',
];

function signature(secretKey: string, names: string[], values: Record<string, unknown>): string {
  const message = names.map((name) => `${name}=${String(values[name])}`).join(',');
  return createHmac('sha256', secretKey).update(message).digest('base64');
}

function isSame(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

/** eSewa writes the same amount as 100, 100.0 or "1,000.0". Null when it is none of those. */
function esewaPaisa(amount: unknown): number | null {
  const text = String(amount).replaceAll(',', '');
  return /^\d+(\.\d+)?$/.test(text) ? rupeesToPaisa(Number(text)) : null;
}

/** Top-ups are whole rupees, so there is never a decimal point for the two sides to disagree on. */
function esewaAmount({ amountPaisa }: Payment): string {
  return String(amountPaisa / PAISA_PER_RUPEE);
}

function badSignature(): ApiProblem {
  return new ApiProblem('BAD_SIGNATURE', 'This did not come from eSewa.');
}

function unreachable(): ApiProblem {
  return new ApiProblem('PROVIDER_UNREACHABLE', 'eSewa is not answering. Try again in a minute.');
}

export function esewaProvider(settings: EsewaSettings): PaymentProvider {
  const { formUrl, statusUrl, productCode, secretKey } = settings;

  return {
    async checkout(payment, returnUrl) {
      const total = esewaAmount(payment);
      const fields = {
        amount: total,
        tax_amount: '0',
        product_service_charge: '0',
        product_delivery_charge: '0',
        total_amount: total,
        transaction_uuid: payment.id,
        product_code: productCode,
        success_url: returnUrl,
        failure_url: returnUrl,
        signed_field_names: REQUEST_FIELDS.join(','),
      };
      return {
        url: formUrl,
        method: 'POST',
        fields: { ...fields, signature: signature(secretKey, REQUEST_FIELDS, fields) },
      };
    },

    readReturn(payment, query) {
      // Only a successful payment comes back with data.
      if (query.data === undefined) return false;
      let data: Record<string, unknown>;
      try {
        // A + in a query string arrives as a space.
        const base64 = String(query.data).replaceAll(' ', '+');
        data = { ...JSON.parse(Buffer.from(base64, 'base64').toString()) };
      } catch {
        throw badSignature();
      }
      // The list of signed fields must be the full one. The passenger has a
      // signature of ours over just the request's fields, from the checkout, and
      // could otherwise reuse it under a status of their own.
      const isGenuine =
        data.signed_field_names === RETURN_FIELDS.join(',') &&
        isSame(String(data.signature), signature(secretKey, RETURN_FIELDS, data));
      const isThisPayment =
        data.transaction_uuid === payment.id &&
        data.product_code === productCode &&
        esewaPaisa(data.total_amount) === payment.amountPaisa;
      if (!isGenuine || !isThisPayment) throw badSignature();
      return data.status === 'COMPLETE';
    },

    async check(payment) {
      const query = new URLSearchParams({
        product_code: productCode,
        total_amount: esewaAmount(payment),
        transaction_uuid: payment.id,
      });
      let answer: Record<string, unknown>;
      try {
        const response = await fetch(`${statusUrl}?${query}`, {
          signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        });
        answer = { ...((await response.json()) as object) };
      } catch {
        throw unreachable();
      }
      // When it is down eSewa answers with an error message and no status.
      if (answer.transaction_uuid !== payment.id || answer.product_code !== productCode) {
        throw unreachable();
      }
      switch (answer.status) {
        case 'COMPLETE': {
          const amountPaisa = esewaPaisa(answer.total_amount);
          return amountPaisa === null || typeof answer.ref_id !== 'string'
            ? { state: 'UNCLEAR' }
            : { state: 'PAID', amountPaisa, reference: answer.ref_id };
        }
        case 'CANCELED':
        case 'FULL_REFUND':
          return { state: 'FAILED' };
        case 'NOT_FOUND':
          return { state: 'NOT_FOUND' };
        case 'PENDING':
        case 'AMBIGUOUS':
          return { state: 'PENDING' };
        default:
          // PARTIAL_REFUND, or something eSewa added later.
          return { state: 'UNCLEAR' };
      }
    },
  };
}

// ---- Khalti ePayment v2 ----

/**
 * Khalti's sandbox, from https://docs.khalti.com/khalti-epayment/, read on
 * 2026-12-20. Its secret key comes from a merchant account on
 * https://test-admin.khalti.com and belongs in .env. Live: https://khalti.com/api/v2/
 */
export const KHALTI_SANDBOX_API = 'https://dev.khalti.com/api/v2/';

function khaltiUnreachable(): ApiProblem {
  return new ApiProblem('PROVIDER_UNREACHABLE', 'Khalti is not answering. Try again in a minute.');
}

/**
 * Khalti hands out the payment page itself, and names the payment with a pidx:
 * checkout asks for both, and check looks the payment up by that pidx.
 */
export function khaltiProvider(apiUrl: string, secretKey: string): PaymentProvider {
  async function call(path: string, body: object): Promise<{ status: number; answer: Record<string, unknown> }> {
    try {
      const response = await fetch(apiUrl + path, {
        method: 'POST',
        headers: { Authorization: `Key ${secretKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
      return { status: response.status, answer: { ...((await response.json()) as object) } };
    } catch {
      throw khaltiUnreachable();
    }
  }

  return {
    async checkout(payment, returnUrl) {
      const { status, answer } = await call('epayment/initiate/', {
        return_url: returnUrl,
        website_url: new URL(returnUrl).origin,
        amount: payment.amountPaisa,
        purchase_order_id: payment.id,
        purchase_order_name: 'EkTap card top-up',
      });
      if (status !== 200 || typeof answer.pidx !== 'string' || typeof answer.payment_url !== 'string') {
        throw khaltiUnreachable();
      }
      return { url: answer.payment_url, method: 'GET', fields: {}, reference: answer.pidx };
    },

    readReturn(payment, query) {
      if (query.pidx === undefined) return false;
      if (query.pidx !== payment.providerReference) {
        throw new ApiProblem('BAD_SIGNATURE', 'This did not come from Khalti.');
      }
      return query.status === 'Completed';
    },

    async check(payment) {
      if (!payment.providerReference) return { state: 'NOT_FOUND' };
      const { status, answer } = await call('epayment/lookup/', { pidx: payment.providerReference });
      if (status === 404) return { state: 'NOT_FOUND' };
      if (status !== 200) throw khaltiUnreachable();
      switch (answer.status) {
        case 'Completed':
          // Khalti counts in paisa, as we do.
          return Number.isSafeInteger(answer.total_amount) && typeof answer.transaction_id === 'string'
            ? { state: 'PAID', amountPaisa: answer.total_amount as number, reference: answer.transaction_id }
            : { state: 'UNCLEAR' };
        case 'Pending':
          return { state: 'PENDING' };
        case 'Initiated':
          // The page was made and nobody has paid on it yet.
          return { state: 'NOT_FOUND' };
        case 'Expired':
        case 'User canceled':
          return { state: 'FAILED' };
        default:
          // Refunded, Partially Refunded, or something Khalti added later.
          return { state: 'UNCLEAR' };
      }
    },
  };
}

// ---- Which ones are on ----

/**
 * The providers this server offers. The mock puts money on cards that nobody
 * paid, so it is there only when DEMO_MODE is exactly "true". Khalti is there
 * once its secret key is in .env.
 */
export function paymentProviders(
  demoMode: string | undefined,
  khaltiSecretKey?: string,
): PaymentProviders {
  return {
    ESEWA: esewaProvider(ESEWA_SANDBOX),
    ...(khaltiSecretKey ? { KHALTI: khaltiProvider(KHALTI_SANDBOX_API, khaltiSecretKey) } : {}),
    ...(demoMode === 'true' ? { MOCK: mockProvider } : {}),
  };
}
