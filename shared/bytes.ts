/** UTF-8 byte length of a string, without needing TextEncoder. */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  // Iterating a string yields whole code points, so an astral character
  // arrives as a surrogate pair of length 2 and needs four bytes.
  for (const character of value) {
    if (character.length === 2) {
      bytes += 4;
      continue;
    }
    const code = character.charCodeAt(0);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else bytes += 3;
  }
  return bytes;
}
