/**
 * eSewa and Khalti, the two wallets a passenger pays a top-up with.
 *
 * Both run against their sandboxes until the merchant accounts are live: swap
 * the URLs and the product code below, and the keys in .env, to go live.
 *
 * Money stays in paisa. eSewa alone takes rupees, so this file converts at
 * that boundary and nowhere else.
 */

import { createHmac } from 'node:crypto';
import { PAISA_PER_RUPEE } from '../shared/money.js';

/** Production: https://khalti.com/api/v2/ */
export const KHALTI_API = 'https://dev.khalti.com/api/v2/';
/** Production: https://epay.esewa.com.np/api/epay/main/v2/form */
export const ESEWA_FORM_URL = 'https://rc-epay.esewa.com.np/api/epay/main/v2/form';
/** Production: https://epay.esewa.com.np/api/epay/transaction/status/ */
export const ESEWA_STATUS_URL = 'https://rc.esewa.com.np/api/epay/transaction/status/';
/** eSewa's merchant code. EPAYTEST is the sandbox's. */
export const ESEWA_PRODUCT_CODE = 'EPAYTEST';

export type Provider = 'ESEWA' | 'KHALTI';

/** What the gateway says about one payment. NOT_STARTED: the passenger never got as far as paying. */
export type GatewayStatus = 'PAID' | 'PENDING' | 'FAILED' | 'NOT_STARTED';

export type GatewayPayment = {
  id: string;
  provider: Provider;
  amountPaisa: number;
  providerRef: string | null;
};

export type Gateways = {
  /** Asks Khalti for a checkout page. Returns its pidx and the page's URL. */
  startKhalti(payment: GatewayPayment, returnUrl: string, websiteUrl: string): Promise<{ ref: string; url: string }>;
  /** The fields of the form that opens eSewa's checkout page, signed. */
  esewaForm(payment: GatewayPayment, successUrl: string, failureUrl: string): { action: string; fields: Record<string, string> };
  /** Asks the gateway itself. Never trusts what came back through the browser. */
  status(payment: GatewayPayment): Promise<GatewayStatus>;
};

/** eSewa takes whole rupees as text. Gateway top-ups are whole rupees, so this is exact. */
function esewaAmount(paisa: number): string {
  return String(paisa / PAISA_PER_RUPEE);
}

/** True when the gateway's amount, in its own unit, is the payment's amount. */
function sameAmount(paisa: number, reported: unknown, perUnit: number): boolean {
  return Math.round(Number(reported) * perUnit) === paisa;
}

/** A missing key stops that one gateway, not the whole server. */
function required(key: string | undefined, name: string): string {
  if (!key) throw new Error(`${name} is not set. Add it to .env, see .env.example.`);
  return key;
}

export function realGateways(keys: { khaltiSecretKey?: string; esewaSecretKey?: string }): Gateways {
  const khalti = async (path: string, body: object) => {
    const res = await fetch(KHALTI_API + path, {
      method: 'POST',
      headers: {
        Authorization: `Key ${required(keys.khaltiSecretKey, 'KHALTI_SECRET_KEY')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };

  return {
    async startKhalti(payment, returnUrl, websiteUrl) {
      const res = await khalti('epayment/initiate/', {
        return_url: returnUrl,
        website_url: websiteUrl,
        amount: payment.amountPaisa,
        purchase_order_id: payment.id,
        purchase_order_name: 'EkTap card top-up',
      });
      if (res.status !== 200 || typeof res.body.pidx !== 'string' || typeof res.body.payment_url !== 'string') {
        throw new Error(`Khalti did not start the payment: ${res.status} ${JSON.stringify(res.body)}`);
      }
      return { ref: res.body.pidx, url: res.body.payment_url };
    },

    esewaForm(payment, successUrl, failureUrl) {
      const total = esewaAmount(payment.amountPaisa);
      const signed = `total_amount=${total},transaction_uuid=${payment.id},product_code=${ESEWA_PRODUCT_CODE}`;
      return {
        action: ESEWA_FORM_URL,
        fields: {
          amount: total,
          tax_amount: '0',
          product_service_charge: '0',
          product_delivery_charge: '0',
          total_amount: total,
          transaction_uuid: payment.id,
          product_code: ESEWA_PRODUCT_CODE,
          success_url: successUrl,
          failure_url: failureUrl,
          signed_field_names: 'total_amount,transaction_uuid,product_code',
          signature: createHmac('sha256', required(keys.esewaSecretKey, 'ESEWA_SECRET_KEY')).update(signed).digest('base64'),
        },
      };
    },

    async status(payment) {
      if (payment.provider === 'KHALTI') {
        if (payment.providerRef === null) return 'NOT_STARTED';
        const res = await khalti('epayment/lookup/', { pidx: payment.providerRef });
        switch (res.body.status) {
          case 'Completed':
            return sameAmount(payment.amountPaisa, res.body.total_amount, 1) ? 'PAID' : 'FAILED';
          case 'Initiated':
            return 'NOT_STARTED';
          case 'Pending':
            return 'PENDING';
          case 'Expired':
          case 'User canceled':
          case 'Refunded':
          case 'Partially Refunded':
            return 'FAILED';
          default:
            throw new Error(`Khalti lookup answered ${res.status} ${JSON.stringify(res.body)}`);
        }
      }
      const query = new URLSearchParams({
        product_code: ESEWA_PRODUCT_CODE,
        total_amount: esewaAmount(payment.amountPaisa),
        transaction_uuid: payment.id,
      });
      const res = await fetch(`${ESEWA_STATUS_URL}?${query}`);
      const body = (await res.json()) as Record<string, unknown>;
      switch (body.status) {
        case 'COMPLETE':
          return sameAmount(payment.amountPaisa, body.total_amount, PAISA_PER_RUPEE) ? 'PAID' : 'FAILED';
        case 'NOT_FOUND':
          return 'NOT_STARTED';
        case 'PENDING':
        case 'AMBIGUOUS':
          return 'PENDING';
        case 'CANCELED':
        case 'FULL_REFUND':
        case 'PARTIAL_REFUND':
          return 'FAILED';
        default:
          throw new Error(`eSewa status answered ${res.status} ${JSON.stringify(body)}`);
      }
    },
  };
}
