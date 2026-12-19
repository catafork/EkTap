/**
 * A stand-in for eSewa that signs and answers as its docs describe. Used by tests
 * and check:api, so that neither needs the internet or eSewa's sandbox.
 */

import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Checkout } from '../shared/api.js';
import { ESEWA_SANDBOX, esewaProvider } from './payments.js';

const RETURN_FIELDS =
  'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names';

export function sign(fieldNames: string, values: Record<string, unknown>): string {
  const message = fieldNames
    .split(',')
    .map((name) => `${name}=${String(values[name])}`)
    .join(',');
  return createHmac('sha256', ESEWA_SANDBOX.secretKey).update(message).digest('base64');
}

export function encode(data: object): string {
  return Buffer.from(JSON.stringify(data)).toString('base64');
}

export async function startFakeEsewa() {
  /** What the status API says about each payment. Missing: NOT_FOUND. */
  const payments = new Map<string, { status: string; total_amount: unknown; ref_id: string | null }>();
  const state = { asked: 0, isDown: false };

  const server = createServer((req, res) => {
    state.asked += 1;
    const query = new URL(req.url ?? '', 'http://fake').searchParams;
    const id = query.get('transaction_uuid') ?? '';
    const known = payments.get(id) ?? {
      status: 'NOT_FOUND',
      total_amount: Number(query.get('total_amount')),
      ref_id: null,
    };
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify(
        state.isDown
          ? { code: 0, error_message: 'Service is currently unavailable' }
          : { product_code: query.get('product_code'), transaction_uuid: id, ...known },
      ),
    );
  });
  server.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    payments,
    state,
    provider: esewaProvider({ ...ESEWA_SANDBOX, statusUrl: `http://localhost:${port}/status/` }),
    /** The passenger pays. Returns the `data` eSewa adds to the success address. */
    pay({ fields }: Checkout): string {
      const id = fields.transaction_uuid;
      const data: Record<string, unknown> = {
        transaction_code: `REF${id.slice(0, 6)}`,
        status: 'COMPLETE',
        // eSewa writes amounts this way here: "1,000.0".
        total_amount: `${Number(fields.total_amount).toLocaleString('en-US')}.0`,
        transaction_uuid: id,
        product_code: fields.product_code,
        signed_field_names: RETURN_FIELDS,
      };
      payments.set(id, {
        status: 'COMPLETE',
        total_amount: Number(fields.total_amount),
        ref_id: String(data.transaction_code),
      });
      return encode({ ...data, signature: sign(RETURN_FIELDS, data) });
    },
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}

export type FakeEsewa = Awaited<ReturnType<typeof startFakeEsewa>>;
