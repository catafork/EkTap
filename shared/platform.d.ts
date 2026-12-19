// Globals that exist in both browsers and Node but are not part of the ES2022
// library. Declared here so shared/ can be type-checked with neither the DOM
// nor Node types loaded, which is what keeps the "no DOM, no Node" rule honest.
//
// tsconfig.json (the client project) excludes this file: there lib.dom supplies
// the real declarations and these would collide with them. The shared code must
// therefore compile against both, so keep these shapes a subset of lib.dom's.

declare function btoa(data: string): string;
declare function atob(data: string): string;

interface TextEncoder {
  encode(input?: string): Uint8Array<ArrayBuffer>;
}
declare const TextEncoder: { new (): TextEncoder };

interface CryptoKey {
  readonly extractable: boolean;
  readonly type: string;
  readonly usages: string[];
}

interface CryptoKeyPair {
  readonly privateKey: CryptoKey;
  readonly publicKey: CryptoKey;
}

interface SubtleCrypto {
  generateKey(
    algorithm: { name: string; namedCurve: string },
    extractable: boolean,
    keyUsages: string[],
  ): Promise<CryptoKeyPair>;
  sign(
    algorithm: { name: string; hash: string },
    key: CryptoKey,
    data: Uint8Array<ArrayBuffer>,
  ): Promise<ArrayBuffer>;
  verify(
    algorithm: { name: string; hash: string },
    key: CryptoKey,
    signature: Uint8Array<ArrayBuffer>,
    data: Uint8Array<ArrayBuffer>,
  ): Promise<boolean>;
  exportKey(format: 'spki', key: CryptoKey): Promise<ArrayBuffer>;
  importKey(
    format: 'spki',
    keyData: Uint8Array<ArrayBuffer>,
    algorithm: { name: string; namedCurve: string },
    extractable: boolean,
    keyUsages: string[],
  ): Promise<CryptoKey>;
}

declare const crypto: { readonly subtle: SubtleCrypto };
