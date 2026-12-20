import { createHash } from 'node:crypto';
import type { DotmCargoRoute, DotmNotice, DotmRoute, DotmSnapshot } from './types.js';

export const DOTM_ORIGIN_URL = 'https://dotm.gov.np';
export const DOTM_RATES_URL = 'https://dotm.gov.np/pages/find-rental-rates/';

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
}

function parseScaledInt(raw: unknown, scale: number, fieldName: string): number {
  const cleaned = String(raw ?? '')
    .replace(/,/g, '')
    .trim();
  if (cleaned === '') {
    throw new Error(`Missing numeric field "${fieldName}".`);
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid numeric value "${cleaned}" for "${fieldName}".`);
  }
  return Math.round(parsed * scale);
}

function normalizeJsArrayToJson(rawArray: string): string {
  let out = '';
  let inString = false;
  let stringChar = '';
  let escaped = false;
  let expectingKey = false;

  for (let i = 0; i < rawArray.length; i += 1) {
    const ch = rawArray[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === stringChar) {
        out += '"';
        inString = false;
      } else if (ch === '"' && stringChar === "'") {
        out += '\\"';
      } else {
        out += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = true;
      stringChar = ch;
      expectingKey = false;
      out += '"';
      continue;
    }

    if (ch === '{') {
      expectingKey = true;
      out += ch;
      continue;
    }

    if (ch === ',') {
      let look = i + 1;
      while (look < rawArray.length && /\s/.test(rawArray[look])) look += 1;
      if (rawArray[look] === '}' || rawArray[look] === ']') {
        continue;
      }
      expectingKey = true;
      out += ch;
      continue;
    }

    if (ch === '}' || ch === ']') {
      expectingKey = false;
      out += ch;
      continue;
    }

    if (expectingKey && /[a-zA-Z_]/.test(ch)) {
      let end = i;
      while (end < rawArray.length && /[a-zA-Z0-9_]/.test(rawArray[end])) end += 1;
      let after = end;
      while (after < rawArray.length && /\s/.test(rawArray[after])) after += 1;
      if (rawArray[after] === ':') {
        out += `"${rawArray.slice(i, end)}"`;
        i = end - 1;
        expectingKey = false;
        continue;
      }
    }

    if (!/\s/.test(ch) && ch !== ':') {
      expectingKey = false;
    }
    out += ch;
  }

  return out;
}

function extractJsArray(html: string, varName: string): Record<string, unknown>[] {
  const pattern = new RegExp(`var\\s+${varName}\\s*=\\s*(\\[[\\s\\S]*?\\]);`);
  const match = html.match(pattern);
  if (!match) {
    throw new Error(`Page layout changed: missing JavaScript array "${varName}".`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(normalizeJsArrayToJson(match[1]));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Page layout changed: could not parse "${varName}" (${reason}).`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`Page layout changed: "${varName}" is not an array.`);
  }
  return parsed.filter(
    (row): row is Record<string, unknown> => row !== null && typeof row === 'object',
  );
}

export function extractNotice(html: string): DotmNotice | null {
  const match = html.match(
    /<a[^>]+href="([^"]*\/content\/\d+\/[^"]*fare[^"]*)"[^>]*>([\s\S]*?)<\/a>/i,
  );
  if (!match) return null;
  const rawPath = match[1].trim();
  const url = rawPath.startsWith('http')
    ? rawPath
    : `${DOTM_ORIGIN_URL}${rawPath.startsWith('/') ? '' : '/'}${rawPath}`;
  const title = stripTags(match[2]);
  if (!title) return null;
  const bsDigitsMatch = url.match(/(\d{4})(\d{2})(\d{2})/);
  const dateText = bsDigitsMatch
    ? `${bsDigitsMatch[1]}/${bsDigitsMatch[2]}/${bsDigitsMatch[3]} BS`
    : null;
  return { title, url, dateText, pdfUrl: null };
}

export function extractFirstPdfUrl(html: string): string | null {
  const match = html.match(/https?:\/\/[^"'<>\s]+\.pdf/i);
  return match ? match[0] : null;
}

export function parseDotmPageHtml(
  html: string,
  fetchedAt = new Date().toISOString(),
): DotmSnapshot {
  if (!html || html.trim() === '') {
    throw new Error('DoTM page returned an empty response.');
  }

  const passengerRaw = extractJsArray(html, 'passengerData');
  if (passengerRaw.length === 0) {
    throw new Error('Page layout changed: "passengerData" contains zero routes.');
  }

  const passengerRoutes: DotmRoute[] = passengerRaw.map((row, index) => {
    const origin = String(row.origin ?? '').trim();
    const destination = String(row.destination ?? '').trim();
    if (!origin || !destination) {
      throw new Error(`Missing origin or destination on passenger route index ${index}.`);
    }
    const normalFarePaisa = parseScaledInt(row.normalfare, 100, `passenger[${index}].normalfare`);
    if (normalFarePaisa <= 0) {
      throw new Error(`Missing fare on route "${origin} -> ${destination}".`);
    }
    const distanceMetres = parseScaledInt(row.distance, 1000, `passenger[${index}].distance`);
    if (distanceMetres <= 0) {
      throw new Error(`Missing distance on route "${origin} -> ${destination}".`);
    }
    return {
      id: Math.round(Number(row.id) || index + 1),
      origin,
      destination,
      route: String(row.route ?? `${origin}-${destination}`).trim(),
      distanceKm: distanceMetres / 1000,
      distanceMetres,
      oldFarePaisa: parseScaledInt(row.oldfare, 100, `passenger[${index}].oldfare`),
      normalFarePaisa,
      deluxeFarePaisa: parseScaledInt(row.deluxefare, 100, `passenger[${index}].deluxefare`),
      superDeluxeFarePaisa: parseScaledInt(
        row.superdeluxefare,
        100,
        `passenger[${index}].superdeluxefare`,
      ),
    };
  });

  const cargoRaw = extractJsArray(html, 'cargoData');
  const cargoRoutes: DotmCargoRoute[] = cargoRaw.map((row, index) => {
    const origin = String(row.origin ?? '').trim();
    const destination = String(row.destination ?? '').trim();
    if (!origin || !destination) {
      throw new Error(`Missing origin or destination on cargo route index ${index}.`);
    }
    return {
      id: Math.round(Number(row.id) || index + 1),
      origin,
      destination,
      teraiMetres: parseScaledInt(row.teraikm, 1000, `cargo[${index}].teraikm`),
      hillyMetres: parseScaledInt(row.hillykm, 1000, `cargo[${index}].hillykm`),
      maxFarePaisa: parseScaledInt(row.maxfarerate, 100, `cargo[${index}].maxfarerate`),
    };
  });

  const checksum = createHash('sha256')
    .update(JSON.stringify({ passengerRoutes, cargoRoutes }))
    .digest('hex')
    .slice(0, 16);

  return {
    fetchedAt,
    sourceUrl: DOTM_RATES_URL,
    notice: extractNotice(html),
    checksum,
    passengerRoutes,
    cargoRoutes,
  };
}
