/**
 * Fixed-size JSON payload used by /lab to test NFC tag write/read round trips.
 *
 * Pure: no DOM, no Node. The byte length is computed by hand because
 * TextEncoder is not available in this project's shared type environment.
 */

/** Exact UTF-8 byte length of every payload buildLabPayload returns. */
export const LAB_PAYLOAD_BYTES = 350;

const PAYLOAD_VERSION = 1;
const PAYLOAD_APP = 'ektap-lab';
const PAD_CHAR = 'x';

/** UTF-8 byte length of a string. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint < 0x80) bytes += 1;
    else if (codePoint < 0x800) bytes += 2;
    else if (codePoint < 0x10000) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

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
