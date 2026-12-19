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

/** A top-up as a provider sees it. The id is what both sides call the payment. */
export type Payment = { id: string; amountPaisa: number };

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
  /** What the browser must send, and where, for the passenger to pay. */
  checkout(payment: Payment, returnUrl: string): Checkout;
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
  checkout: (_payment, returnUrl) => ({ url: returnUrl, method: 'GET', fields: {} }),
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
    checkout(payment, returnUrl) {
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

// ---- Which ones are on ----

/**
 * The providers this server offers. The mock puts money on cards that nobody
 * paid, so it is there only when DEMO_MODE is exactly "true".
 */
export function paymentProviders(demoMode: string | undefined): PaymentProviders {
  return {
    ESEWA: esewaProvider(ESEWA_SANDBOX),
    ...(demoMode === 'true' ? { MOCK: mockProvider } : {}),
  };
}
