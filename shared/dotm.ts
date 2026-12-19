import type { Tier } from './cardRecord.js';
import {
  baseFarePaisa,
  discountedFarePaisa,
  KATHMANDU_VALLEY_DIESEL_PETROL,
  type FareTable,
} from './fares.js';
import { roundToNearestRupee } from './money.js';

export const DOTM_ORIGIN_URL = 'https://dotm.gov.np';
export const DOTM_RATES_URL = 'https://dotm.gov.np/pages/find-rental-rates/';
export const DOTM_DEFAULT_DELUXE_PERCENT = 120;
export const DOTM_DEFAULT_SUPER_DELUXE_PERCENT = 144;
export const DOTM_VALLEY_MAX_KM = 35;
export const DOTM_VALLEY_MAX_METRES = DOTM_VALLEY_MAX_KM * 1000;
export const DOTM_ROUTE_MATCH_TOLERANCE_PERCENT = 5;
export const DOTM_ROUTE_MATCH_MIN_METRES = 2000;

export type DotmBusClass = 'NORMAL' | 'DELUXE' | 'SUPER_DELUXE';
export type DotmQuoteMode = 'AUTO' | 'VALLEY' | 'ROUTE' | 'FORMULA';
export type DotmResolvedMode = 'VALLEY_SLAB' | 'INTER_PROVINCE_ROUTE' | 'FORMULA_ESTIMATE';
export type DotmRatesSource = 'LIVE' | 'CACHE' | 'SNAPSHOT';
export type DotmVerdict = 'FAIR' | 'OVERCHARGED' | 'UNDERCHARGED' | 'UNQUOTED';

export type DotmRouteSource = 'DOTM' | 'KOSHI';

export type DotmPassengerRoute = {
  id: number;
  origin: string;
  destination: string;
  route: string;
  distanceMetres: number;
  oldFarePaisa: number;
  normalFarePaisa: number;
  deluxeFarePaisa: number;
  superDeluxeFarePaisa: number;
  source?: DotmRouteSource;
};

export type DotmCargoRoute = {
  id: number;
  origin: string;
  destination: string;
  teraiMetres: number;
  hillyMetres: number;
  maxFarePaisa: number;
};

export type DotmNotice = {
  title: string;
  path: string;
  url: string;
  pdfUrl: string | null;
};

export type DotmFormulaStats = {
  normalRatePerKmMinPaisa: number;
  normalRatePerKmMedianPaisa: number;
  normalRatePerKmMaxPaisa: number;
  deluxeMultiplierPercent: number;
  superDeluxeMultiplierPercent: number;
  routeCount: number;
  cargoCount: number;
  valleyMaxKm: number;
};

export type DotmRatesPayload = {
  source: DotmRatesSource;
  sourceUrl: string;
  fetchedAt: string;
  effectiveNotice: DotmNotice | null;
  koshiNotice?: DotmNotice | null;
  checksum: string;
  formula: DotmFormulaStats;
  passengerRoutes: readonly DotmPassengerRoute[];
  koshiRoutes?: readonly DotmPassengerRoute[];
  cargoRoutes: readonly DotmCargoRoute[];
};

export type DotmQuoteInput = {
  distanceMetres: number;
  tier: Tier;
  busClass: DotmBusClass;
  mode: DotmQuoteMode;
  route: DotmPassengerRoute | null;
  formula: DotmFormulaStats;
  quotedFarePaisa: number | null;
  valleyTable?: FareTable;
};

export type DotmQuoteResult = {
  distanceMetres: number;
  mode: DotmResolvedMode;
  matchedRoute: DotmPassengerRoute | null;
  isProrated: boolean;
  busClass: DotmBusClass;
  tier: Tier;
  classMultiplierPercent: number;
  ratePerKmPaisa: number;
  baseFarePaisa: number;
  regularFarePaisa: number;
  officialFarePaisa: number;
  quotedFarePaisa: number | null;
  differencePaisa: number | null;
  verdict: DotmVerdict;
};

export function dotmClassFarePaisa(route: DotmPassengerRoute, busClass: DotmBusClass): number {
  if (busClass === 'DELUXE') return route.deluxeFarePaisa;
  if (busClass === 'SUPER_DELUXE') return route.superDeluxeFarePaisa;
  return route.normalFarePaisa;
}

export function dotmClassPercent(formula: DotmFormulaStats, busClass: DotmBusClass): number {
  if (busClass === 'DELUXE') return formula.deluxeMultiplierPercent;
  if (busClass === 'SUPER_DELUXE') return formula.superDeluxeMultiplierPercent;
  return 100;
}

export function applyDotmClassMultiplierPaisa(
  normalFarePaisa: number,
  busClass: DotmBusClass,
  formula?: Pick<DotmFormulaStats, 'deluxeMultiplierPercent' | 'superDeluxeMultiplierPercent'>,
): number {
  const percent =
    busClass === 'DELUXE'
      ? (formula?.deluxeMultiplierPercent ?? DOTM_DEFAULT_DELUXE_PERCENT)
      : busClass === 'SUPER_DELUXE'
        ? (formula?.superDeluxeMultiplierPercent ?? DOTM_DEFAULT_SUPER_DELUXE_PERCENT)
        : 100;
  return roundToNearestRupee(Math.round((normalFarePaisa * percent) / 100));
}

function medianOf(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export function computeDotmFormulaStats(
  passengerRoutes: readonly DotmPassengerRoute[],
  cargoCount = 0,
): DotmFormulaStats {
  const perKmRates: number[] = [];
  const deluxePercents: number[] = [];
  const superPercents: number[] = [];

  for (const route of passengerRoutes) {
    if (route.distanceMetres > 0 && route.normalFarePaisa > 0) {
      perKmRates.push(Math.round((route.normalFarePaisa * 1000) / route.distanceMetres));
    }
    if (route.normalFarePaisa > 0 && route.deluxeFarePaisa > 0) {
      deluxePercents.push(Math.round((route.deluxeFarePaisa * 100) / route.normalFarePaisa));
    }
    if (route.normalFarePaisa > 0 && route.superDeluxeFarePaisa > 0) {
      superPercents.push(Math.round((route.superDeluxeFarePaisa * 100) / route.normalFarePaisa));
    }
  }

  const sortedRates = [...perKmRates].sort((a, b) => a - b);
  return {
    normalRatePerKmMinPaisa: sortedRates[0] ?? 0,
    normalRatePerKmMedianPaisa: medianOf(sortedRates, 361),
    normalRatePerKmMaxPaisa: sortedRates[sortedRates.length - 1] ?? 0,
    deluxeMultiplierPercent: medianOf(deluxePercents, DOTM_DEFAULT_DELUXE_PERCENT),
    superDeluxeMultiplierPercent: medianOf(superPercents, DOTM_DEFAULT_SUPER_DELUXE_PERCENT),
    routeCount: passengerRoutes.length,
    cargoCount,
    valleyMaxKm: DOTM_VALLEY_MAX_KM,
  };
}

export function estimateInterProvinceFarePaisa(
  distanceMetres: number,
  ratePerKmPaisa: number,
  busClass: DotmBusClass,
  formula?: Pick<DotmFormulaStats, 'deluxeMultiplierPercent' | 'superDeluxeMultiplierPercent'>,
): number {
  if (!Number.isFinite(distanceMetres) || distanceMetres <= 0) return 0;
  const normalPaisa = roundToNearestRupee(Math.round((distanceMetres * ratePerKmPaisa) / 1000));
  return applyDotmClassMultiplierPaisa(normalPaisa, busClass, formula);
}

export function routeFareForDistance(
  route: DotmPassengerRoute,
  distanceMetres: number,
  busClass: DotmBusClass,
): { farePaisa: number; isProrated: boolean } {
  const fullFare = dotmClassFarePaisa(route, busClass);
  if (distanceMetres <= 0 || route.distanceMetres <= 0) {
    return { farePaisa: fullFare, isProrated: false };
  }
  const tolerance = Math.max(
    DOTM_ROUTE_MATCH_MIN_METRES,
    Math.round((route.distanceMetres * DOTM_ROUTE_MATCH_TOLERANCE_PERCENT) / 100),
  );
  if (distanceMetres >= route.distanceMetres - tolerance) {
    return { farePaisa: fullFare, isProrated: false };
  }
  return {
    farePaisa: roundToNearestRupee(Math.round((fullFare * distanceMetres) / route.distanceMetres)),
    isProrated: true,
  };
}

export function quoteDotmFare(input: DotmQuoteInput): DotmQuoteResult {
  const safeDistanceMetres = Math.max(0, Math.round(input.distanceMetres));
  const valleyTable = input.valleyTable ?? KATHMANDU_VALLEY_DIESEL_PETROL;

  let mode: DotmResolvedMode;
  if (input.mode === 'ROUTE' && input.route !== null) {
    mode = 'INTER_PROVINCE_ROUTE';
  } else if (input.mode === 'VALLEY') {
    mode = 'VALLEY_SLAB';
  } else if (input.mode === 'FORMULA') {
    mode = 'FORMULA_ESTIMATE';
  } else if (input.route !== null) {
    mode = 'INTER_PROVINCE_ROUTE';
  } else if (safeDistanceMetres <= DOTM_VALLEY_MAX_METRES) {
    mode = 'VALLEY_SLAB';
  } else {
    mode = 'FORMULA_ESTIMATE';
  }

  let matchedRoute: DotmPassengerRoute | null = null;
  let isProrated = false;
  let basePaisa = 0;
  let ratePerKmPaisa = input.formula.normalRatePerKmMedianPaisa;
  let classMultiplierPercent = dotmClassPercent(input.formula, input.busClass);
  let effectiveDistance = safeDistanceMetres;

  if (mode === 'INTER_PROVINCE_ROUTE' && input.route !== null) {
    matchedRoute = input.route;
    const computed = routeFareForDistance(input.route, safeDistanceMetres, input.busClass);
    basePaisa = computed.farePaisa;
    isProrated = computed.isProrated;
    effectiveDistance = isProrated ? safeDistanceMetres : input.route.distanceMetres;
    ratePerKmPaisa =
      input.route.distanceMetres > 0
        ? Math.round((input.route.normalFarePaisa * 1000) / input.route.distanceMetres)
        : input.formula.normalRatePerKmMedianPaisa;
  } else if (mode === 'VALLEY_SLAB') {
    basePaisa = baseFarePaisa(valleyTable, safeDistanceMetres);
    classMultiplierPercent = 100;
    ratePerKmPaisa =
      safeDistanceMetres > 0 ? Math.round((basePaisa * 1000) / safeDistanceMetres) : 0;
  } else {
    basePaisa = estimateInterProvinceFarePaisa(
      safeDistanceMetres,
      input.formula.normalRatePerKmMedianPaisa,
      input.busClass,
      input.formula,
    );
  }

  const regularFarePaisa = discountedFarePaisa(basePaisa, 'REGULAR');
  const officialFarePaisa = discountedFarePaisa(basePaisa, input.tier);
  const quotedFarePaisa =
    input.quotedFarePaisa !== null && Number.isFinite(input.quotedFarePaisa) && input.quotedFarePaisa >= 0
      ? Math.round(input.quotedFarePaisa)
      : null;

  const differencePaisa = quotedFarePaisa === null ? null : quotedFarePaisa - officialFarePaisa;
  const verdict: DotmVerdict =
    differencePaisa === null
      ? 'UNQUOTED'
      : differencePaisa > 0
        ? 'OVERCHARGED'
        : differencePaisa < 0
          ? 'UNDERCHARGED'
          : 'FAIR';

  return {
    distanceMetres: effectiveDistance,
    mode,
    matchedRoute,
    isProrated,
    busClass: mode === 'VALLEY_SLAB' ? 'NORMAL' : input.busClass,
    tier: input.tier,
    classMultiplierPercent,
    ratePerKmPaisa,
    baseFarePaisa: basePaisa,
    regularFarePaisa,
    officialFarePaisa,
    quotedFarePaisa,
    differencePaisa,
    verdict,
  };
}

function parseNumericToScaledInt(raw: unknown, scale: number): number {
  const cleaned = String(raw ?? '')
    .replace(/,/g, '')
    .trim();
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * scale);
}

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
  if (!match) return [];
  const parsed: unknown = JSON.parse(normalizeJsArrayToJson(match[1]));
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((row): row is Record<string, unknown> => row !== null && typeof row === 'object');
}

export function extractDotmNotice(html: string): DotmNotice | null {
  const match = html.match(/<a[^>]+href="([^"]*\/content\/\d+\/[^"]*fare[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
  if (!match) return null;
  const rawPath = match[1].trim();
  const url = rawPath.startsWith('http') ? rawPath : `${DOTM_ORIGIN_URL}${rawPath.startsWith('/') ? '' : '/'}${rawPath}`;
  const path = url.startsWith(DOTM_ORIGIN_URL) ? url.slice(DOTM_ORIGIN_URL.length) : rawPath;
  const title = stripTags(match[2]);
  if (!title) return null;
  return { title, path, url, pdfUrl: null };
}

export function extractFirstPdfUrl(html: string): string | null {
  const match = html.match(/https?:\/\/[^"'<>\s]+\.pdf/i);
  return match ? match[0] : null;
}

export function parseDotmRatesHtml(html: string): {
  passengerRoutes: DotmPassengerRoute[];
  cargoRoutes: DotmCargoRoute[];
  effectiveNotice: DotmNotice | null;
} {
  const passengerRows = extractJsArray(html, 'passengerData');
  const passengerRoutes: DotmPassengerRoute[] = [];
  for (const row of passengerRows) {
    const origin = String(row.origin ?? '').trim();
    const destination = String(row.destination ?? '').trim();
    if (!origin || !destination) continue;
    passengerRoutes.push({
      id: Math.round(Number(row.id) || passengerRoutes.length + 1),
      origin,
      destination,
      route: String(row.route ?? `${origin}-${destination}`).trim(),
      distanceMetres: parseNumericToScaledInt(row.distance, 1000),
      oldFarePaisa: parseNumericToScaledInt(row.oldfare, 100),
      normalFarePaisa: parseNumericToScaledInt(row.normalfare, 100),
      deluxeFarePaisa: parseNumericToScaledInt(row.deluxefare, 100),
      superDeluxeFarePaisa: parseNumericToScaledInt(row.superdeluxefare, 100),
    });
  }

  const cargoRows = extractJsArray(html, 'cargoData');
  const cargoRoutes: DotmCargoRoute[] = [];
  for (const row of cargoRows) {
    const origin = String(row.origin ?? '').trim();
    const destination = String(row.destination ?? '').trim();
    if (!origin || !destination) continue;
    cargoRoutes.push({
      id: Math.round(Number(row.id) || cargoRoutes.length + 1),
      origin,
      destination,
      teraiMetres: parseNumericToScaledInt(row.teraikm, 1000),
      hillyMetres: parseNumericToScaledInt(row.hillykm, 1000),
      maxFarePaisa: parseNumericToScaledInt(row.maxfarerate, 100),
    });
  }

  return {
    passengerRoutes,
    cargoRoutes,
    effectiveNotice: extractDotmNotice(html),
  };
}
