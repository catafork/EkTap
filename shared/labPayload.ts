/**
 * Fixed-size JSON payload used by /lab to test NFC tag write/read round trips.
 */

import { utf8ByteLength } from './bytes.js';

/** Exact UTF-8 byte length of every payload buildLabPayload returns. */
export const LAB_PAYLOAD_BYTES = 350;

const PAYLOAD_VERSION = 1;
const PAYLOAD_APP = 'ektap-lab';
const PAD_CHAR = 'x';

/**
 * Build a JSON text record of exactly LAB_PAYLOAD_BYTES UTF-8 bytes.
 * The same seed always produces the same payload.
 */
export function buildLabPayload(seed: string): string {
  const unpadded = JSON.stringify({
    v: PAYLOAD_VERSION,
    app: PAYLOAD_APP,
    seed,
    pad: '',
  });
  const padLength = LAB_PAYLOAD_BYTES - utf8ByteLength(unpadded);
  if (padLength < 0) {
    throw new Error(
      `seed is too long: payload is ${utf8ByteLength(unpadded)} bytes before padding, limit is ${LAB_PAYLOAD_BYTES}`,
    );
  }
  return JSON.stringify({
    v: PAYLOAD_VERSION,
    app: PAYLOAD_APP,
    seed,
    pad: PAD_CHAR.repeat(padLength),
  });
}
