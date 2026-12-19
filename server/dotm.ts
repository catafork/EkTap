import { createHash } from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import type {
  DotmDirectionsResponse,
  DotmLocationResponse,
  DotmQuoteResponse,
  DotmRatesResponse,
} from '../shared/api.js';
import type { Tier } from '../shared/cardRecord.js';
import { straightLineMetres, STRAIGHT_LINE_ROAD_FACTOR, tripDistanceMetres } from '../shared/distance.js';
import {
  computeDotmFormulaStats,
  DOTM_RATES_URL,
  extractFirstPdfUrl,
  parseDotmRatesHtml,
  quoteDotmFare,
  type DotmBusClass,
  type DotmCargoRoute,
  type DotmNotice,
  type DotmPassengerRoute,
  type DotmQuoteMode,
  type DotmRatesPayload,
} from '../shared/dotm.js';
import { findNearestNepalCity } from '../shared/dotmLocations.js';
import {
  DOTM_SNAPSHOT_CARGO_ROUTES,
  DOTM_SNAPSHOT_FETCHED_AT,
  DOTM_SNAPSHOT_NOTICE,
  DOTM_SNAPSHOT_PASSENGER_ROUTES,
} from '../shared/dotmSnapshot.js';
import {
  KOSHI_NOTICE,
  KOSHI_PASSENGER_ROUTES,
  koshiStatutoryFarePaisa,
  type KoshiTerrain,
} from '../shared/koshiSnapshot.js';
import { discountedFarePaisa } from '../shared/fares.js';
import {
  DOTM_CACHE_TTL_MS,
  DOTM_FETCH_TIMEOUT_MS,
  DOTM_GEO_CACHE_TTL_MS,
  DOTM_GEO_TIMEOUT_MS,
  DOTM_MIN_REFRESH_INTERVAL_MS,
  DOTM_NOTICE_TIMEOUT_MS,
  DOTM_OSM_MIN_INTERVAL_MS,
} from './config.js';
import { ApiProblem } from './errors.js';

const BUS_CLASSES = new Set<DotmBusClass>(['NORMAL', 'DELUXE', 'SUPER_DELUXE']);
const QUOTE_MODES = new Set<DotmQuoteMode>(['AUTO', 'VALLEY', 'ROUTE', 'FORMULA']);
const TIERS = new Set<Tier>(['REGULAR', 'STUDENT', 'SENIOR', 'TOURIST']);
const OSM_USER_AGENT = 'EkTapFareVerifier/1.0 (https://github.com/catafork/EkTap)';
const OSM_ATTRIBUTION = 'OpenStreetMap contributors';

export type DotmService = {
  getRates(refresh?: boolean): Promise<DotmRatesPayload>;
  getLocation(lat: number, lng: number): Promise<DotmLocationResponse>;
  getDirections(
    fromLat: number,
    fromLng: number,
    toLat: number,
    toLng: number,
  ): Promise<DotmDirectionsResponse>;
};

export type DotmServiceOptions = {
  fetchImpl?: typeof fetch;
  now?: () => number;
  cacheTtlMs?: number;
  minRefreshMs?: number;
  fetchTimeoutMs?: number;
  noticeTimeoutMs?: number;
  geoTimeoutMs?: number;
  geoCacheTtlMs?: number;
  osmMinIntervalMs?: number;
};

export function computeDotmChecksum(
  passengerRoutes: readonly DotmPassengerRoute[],
  cargoRoutes: readonly DotmCargoRoute[],
): string {
  return createHash('sha256')
    .update(JSON.stringify({ passengerRoutes, cargoRoutes }))
    .digest('hex')
    .slice(0, 16);
}

export function buildSnapshotPayload(): DotmRatesPayload {
  return {
    source: 'SNAPSHOT',
    sourceUrl: DOTM_RATES_URL,
    fetchedAt: DOTM_SNAPSHOT_FETCHED_AT,
    effectiveNotice: DOTM_SNAPSHOT_NOTICE,
    koshiNotice: KOSHI_NOTICE,
    checksum: computeDotmChecksum(DOTM_SNAPSHOT_PASSENGER_ROUTES, DOTM_SNAPSHOT_CARGO_ROUTES),
    formula: computeDotmFormulaStats(
      DOTM_SNAPSHOT_PASSENGER_ROUTES,
      DOTM_SNAPSHOT_CARGO_ROUTES.length,
    ),
    passengerRoutes: DOTM_SNAPSHOT_PASSENGER_ROUTES,
    koshiRoutes: KOSHI_PASSENGER_ROUTES,
    cargoRoutes: DOTM_SNAPSHOT_CARGO_ROUTES,
  };
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'EkTapFareVerifier/1.0' },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ${url}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

async function resolveNoticePdf(
  fetchImpl: typeof fetch,
  notice: DotmNotice | null,
  timeoutMs: number,
): Promise<DotmNotice | null> {
  if (notice === null) return null;
  if (notice.path === DOTM_SNAPSHOT_NOTICE.path && DOTM_SNAPSHOT_NOTICE.pdfUrl) {
    try {
      const html = await fetchWithTimeout(fetchImpl, notice.url, timeoutMs);
      return { ...notice, pdfUrl: extractFirstPdfUrl(html) ?? DOTM_SNAPSHOT_NOTICE.pdfUrl };
    } catch {
      return { ...notice, pdfUrl: DOTM_SNAPSHOT_NOTICE.pdfUrl };
    }
  }
  try {
    const html = await fetchWithTimeout(fetchImpl, notice.url, timeoutMs);
    return { ...notice, pdfUrl: extractFirstPdfUrl(html) };
  } catch {
    return notice;
  }
}

export function createDotmService(options: DotmServiceOptions = {}): DotmService {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => Date.now());
  const cacheTtlMs = options.cacheTtlMs ?? DOTM_CACHE_TTL_MS;
  const minRefreshMs = options.minRefreshMs ?? DOTM_MIN_REFRESH_INTERVAL_MS;
  const fetchTimeoutMs = options.fetchTimeoutMs ?? DOTM_FETCH_TIMEOUT_MS;
  const noticeTimeoutMs = options.noticeTimeoutMs ?? DOTM_NOTICE_TIMEOUT_MS;
  const geoTimeoutMs = options.geoTimeoutMs ?? DOTM_GEO_TIMEOUT_MS;
  const geoCacheTtlMs = options.geoCacheTtlMs ?? DOTM_GEO_CACHE_TTL_MS;
  const osmMinIntervalMs = options.osmMinIntervalMs ?? DOTM_OSM_MIN_INTERVAL_MS;

  let cached: DotmRatesPayload | null = null;
  let cachedAtMs = 0;
  let lastAttemptMs = 0;
  let inFlight: Promise<DotmRatesPayload> | null = null;
  let lastNominatimMs = 0;
  let lastOsrmMs = 0;
  const locationCache = new Map<string, { atMs: number; value: DotmLocationResponse }>();
  const directionsCache = new Map<string, { atMs: number; value: DotmDirectionsResponse }>();

  async function refreshFromDotm(): Promise<DotmRatesPayload> {
    const html = await fetchWithTimeout(fetchImpl, DOTM_RATES_URL, fetchTimeoutMs);
    const parsed = parseDotmRatesHtml(html);
    if (parsed.passengerRoutes.length === 0) {
      throw new Error('DoTM response contained no passenger routes.');
    }
    const effectiveNotice = await resolveNoticePdf(
      fetchImpl,
      parsed.effectiveNotice,
      noticeTimeoutMs,
    );
    const payload: DotmRatesPayload = {
      source: 'LIVE',
      sourceUrl: DOTM_RATES_URL,
      fetchedAt: new Date(now()).toISOString(),
      effectiveNotice,
      koshiNotice: KOSHI_NOTICE,
      checksum: computeDotmChecksum(parsed.passengerRoutes, parsed.cargoRoutes),
      formula: computeDotmFormulaStats(parsed.passengerRoutes, parsed.cargoRoutes.length),
      passengerRoutes: parsed.passengerRoutes,
      koshiRoutes: KOSHI_PASSENGER_ROUTES,
      cargoRoutes: parsed.cargoRoutes,
    };
    cached = payload;
    cachedAtMs = now();
    return payload;
  }

  return {
    async getRates(refresh = false): Promise<DotmRatesPayload> {
      const currentMs = now();
      const cacheFresh = cached !== null && currentMs - cachedAtMs < cacheTtlMs;
      if (cacheFresh && !refresh) {
        return { ...cached!, source: 'CACHE' };
      }
      const inCooldown = lastAttemptMs > 0 && currentMs - lastAttemptMs < minRefreshMs;
      if (refresh && inCooldown && cached !== null) {
        return { ...cached, source: 'CACHE' };
      }
      if (inFlight !== null) {
        return inFlight;
      }
      lastAttemptMs = currentMs;
      inFlight = refreshFromDotm()
        .catch(() => {
          if (cached !== null) return { ...cached, source: 'CACHE' as const };
          return buildSnapshotPayload();
        })
        .finally(() => {
          inFlight = null;
        });
      return inFlight;
    },

    async getLocation(lat: number, lng: number): Promise<DotmLocationResponse> {
      const nearest = findNearestNepalCity({ lat, lng });
      const fallback: DotmLocationResponse = {
        lat,
        lng,
        displayName: nearest.city.name,
        city: nearest.city.name,
        district: null,
        nearestHubCity: nearest.city.name,
        nearestHubDistanceMetres: nearest.distanceMetres,
        source: 'FALLBACK',
        attribution: OSM_ATTRIBUTION,
      };
      const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
      const currentMs = now();
      const hit = locationCache.get(key);
      if (hit && currentMs - hit.atMs < geoCacheTtlMs) {
        return { ...hit.value, lat, lng, source: 'CACHE' };
      }
      if (lastNominatimMs > 0 && currentMs - lastNominatimMs < osmMinIntervalMs) {
        return fallback;
      }
      lastNominatimMs = currentMs;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), geoTimeoutMs);
      try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&zoom=12&addressdetails=1`;
        const response = await fetchImpl(url, {
          signal: controller.signal,
          headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
        });
        if (!response.ok) return fallback;
        const body = (await response.json()) as {
          display_name?: string;
          address?: Record<string, string | undefined>;
        };
        const address = body.address ?? {};
        const city =
          address.city ??
          address.town ??
          address.municipality ??
          address.village ??
          address.county ??
          nearest.city.name;
        const district = address.state_district ?? address.county ?? null;
        const displayName =
          typeof body.display_name === 'string' && body.display_name.trim() !== ''
            ? body.display_name.split(',').slice(0, 3).join(',').trim()
            : city;
        const result: DotmLocationResponse = {
          lat,
          lng,
          displayName,
          city,
          district,
          nearestHubCity: nearest.city.name,
          nearestHubDistanceMetres: nearest.distanceMetres,
          source: 'NOMINATIM',
          attribution: OSM_ATTRIBUTION,
        };
        locationCache.set(key, { atMs: currentMs, value: result });
        return result;
      } catch {
        return fallback;
      } finally {
        clearTimeout(timer);
      }
    },

    async getDirections(
      fromLat: number,
      fromLng: number,
      toLat: number,
      toLng: number,
    ): Promise<DotmDirectionsResponse> {
      const estimate: DotmDirectionsResponse = {
        distanceMetres: Math.round(
          straightLineMetres({ lat: fromLat, lng: fromLng }, { lat: toLat, lng: toLng }) *
            STRAIGHT_LINE_ROAD_FACTOR,
        ),
        durationSeconds: null,
        source: 'ESTIMATE',
        attribution: OSM_ATTRIBUTION,
      };
      const key = `${fromLat.toFixed(3)},${fromLng.toFixed(3)}->${toLat.toFixed(3)},${toLng.toFixed(3)}`;
      const currentMs = now();
      const hit = directionsCache.get(key);
      if (hit && currentMs - hit.atMs < geoCacheTtlMs) {
        return { ...hit.value, source: 'CACHE' };
      }
      if (lastOsrmMs > 0 && currentMs - lastOsrmMs < osmMinIntervalMs) {
        return estimate;
      }
      lastOsrmMs = currentMs;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), geoTimeoutMs);
      try {
        const url = `https://router.project-osrm.org/route/v1/driving/${encodeURIComponent(String(fromLng))},${encodeURIComponent(String(fromLat))};${encodeURIComponent(String(toLng))},${encodeURIComponent(String(toLat))}?overview=false`;
        const response = await fetchImpl(url, {
          signal: controller.signal,
          headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
        });
        if (!response.ok) return estimate;
        const body = (await response.json()) as {
          routes?: { distance?: number; duration?: number }[];
        };
        const first = body.routes?.[0];
        if (!first || typeof first.distance !== 'number' || !Number.isFinite(first.distance)) {
          return estimate;
        }
        const result: DotmDirectionsResponse = {
          distanceMetres: Math.round(first.distance),
          durationSeconds:
            typeof first.duration === 'number' && Number.isFinite(first.duration)
              ? Math.round(first.duration)
              : null,
          source: 'OSRM',
          attribution: OSM_ATTRIBUTION,
        };
        directionsCache.set(key, { atMs: currentMs, value: result });
        return result;
      } catch {
        return estimate;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

function readSingleQuery(req: Request, key: string): string | undefined {
  const raw = req.query[key];
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') {
    throw new ApiProblem('BAD_REQUEST', `${key} must be a single value.`);
  }
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
}

function parseFiniteNumber(raw: string | undefined, key: string): number | undefined {
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new ApiProblem('BAD_REQUEST', `${key} must be a number.`);
  }
  return parsed;
}

function parseNonNegative(raw: string | undefined, key: string): number | undefined {
  const parsed = parseFiniteNumber(raw, key);
  if (parsed !== undefined && parsed < 0) {
    throw new ApiProblem('BAD_REQUEST', `${key} must be zero or greater.`);
  }
  return parsed;
}

function parseLatitude(raw: string | undefined, key: string): number | undefined {
  const parsed = parseFiniteNumber(raw, key);
  if (parsed !== undefined && (parsed < -90 || parsed > 90)) {
    throw new ApiProblem('BAD_REQUEST', `${key} must be between -90 and 90.`);
  }
  return parsed;
}

function parseLongitude(raw: string | undefined, key: string): number | undefined {
  const parsed = parseFiniteNumber(raw, key);
  if (parsed !== undefined && (parsed < -180 || parsed > 180)) {
    throw new ApiProblem('BAD_REQUEST', `${key} must be between -180 and 180.`);
  }
  return parsed;
}

export function dotmRouter(service: DotmService = createDotmService()) {
  const router = Router();

  router.get('/rates', async (req: Request, res: Response<DotmRatesResponse>) => {
    const refreshRaw = readSingleQuery(req, 'refresh');
    const refresh = refreshRaw === '1' || refreshRaw === 'true';
    res.json(await service.getRates(refresh));
  });

  router.get('/quote', async (req: Request, res: Response<DotmQuoteResponse>) => {
    const busClassRaw = (readSingleQuery(req, 'busClass') ?? 'NORMAL').toUpperCase();
    if (!BUS_CLASSES.has(busClassRaw as DotmBusClass)) {
      throw new ApiProblem('BAD_REQUEST', 'busClass must be NORMAL, DELUXE, or SUPER_DELUXE.');
    }
    const busClass = busClassRaw as DotmBusClass;

    const modeRaw = (readSingleQuery(req, 'mode') ?? 'AUTO').toUpperCase();
    if (!QUOTE_MODES.has(modeRaw as DotmQuoteMode)) {
      throw new ApiProblem('BAD_REQUEST', 'mode must be AUTO, VALLEY, ROUTE, or FORMULA.');
    }
    const mode = modeRaw as DotmQuoteMode;

    const tierRaw = (readSingleQuery(req, 'tier') ?? 'REGULAR').toUpperCase();
    if (!TIERS.has(tierRaw as Tier)) {
      throw new ApiProblem('INVALID_TIER', 'tier must be REGULAR, STUDENT, SENIOR, or TOURIST.');
    }
    const tier = tierRaw as Tier;

    const routeIdRaw = readSingleQuery(req, 'routeId');
    let routeId: number | null = null;
    if (routeIdRaw !== undefined) {
      const parsedId = Number(routeIdRaw);
      if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
        throw new ApiProblem('BAD_REQUEST', 'routeId must be a positive whole number.');
      }
      routeId = parsedId;
    }

    const distanceMetresRaw = parseNonNegative(readSingleQuery(req, 'distanceMetres'), 'distanceMetres');
    const distanceKmRaw = parseNonNegative(readSingleQuery(req, 'distanceKm'), 'distanceKm');
    const originLat = parseLatitude(readSingleQuery(req, 'originLat'), 'originLat');
    const originLng = parseLongitude(readSingleQuery(req, 'originLng'), 'originLng');
    const destLat = parseLatitude(readSingleQuery(req, 'destLat'), 'destLat');
    const destLng = parseLongitude(readSingleQuery(req, 'destLng'), 'destLng');
    const hasAllCoords =
      originLat !== undefined &&
      originLng !== undefined &&
      destLat !== undefined &&
      destLng !== undefined;
    const hasAnyCoords =
      originLat !== undefined ||
      originLng !== undefined ||
      destLat !== undefined ||
      destLng !== undefined;

    if (hasAnyCoords && !hasAllCoords) {
      throw new ApiProblem(
        'BAD_REQUEST',
        'Provide originLat, originLng, destLat, and destLng together.',
      );
    }

    let distanceMetres: number;
    let distanceSource: DotmQuoteResponse['distanceSource'];
    if (distanceMetresRaw !== undefined) {
      distanceMetres = Math.round(distanceMetresRaw);
      distanceSource = 'ODOMETER';
    } else if (distanceKmRaw !== undefined) {
      distanceMetres = Math.round(distanceKmRaw * 1000);
      distanceSource = 'ODOMETER';
    } else if (hasAllCoords) {
      distanceMetres = tripDistanceMetres({
        odometerAtTapIn: 0,
        odometerAtTapOut: 0,
        tapInPoint: { lat: originLat, lng: originLng },
        tapOutPoint: { lat: destLat, lng: destLng },
      });
      distanceSource = 'GPS_ESTIMATE';
    } else if (routeId !== null) {
      distanceMetres = 0;
      distanceSource = 'ROUTE_FULL';
    } else {
      throw new ApiProblem(
        'BAD_REQUEST',
        'Provide distanceMetres, distanceKm, GPS coordinates, or routeId.',
      );
    }

    const quotedPaisaRaw = parseNonNegative(readSingleQuery(req, 'quotedPaisa'), 'quotedPaisa');
    const quotedRupeesRaw = parseNonNegative(readSingleQuery(req, 'quotedRupees'), 'quotedRupees');
    const quotedFarePaisa =
      quotedPaisaRaw !== undefined
        ? Math.round(quotedPaisaRaw)
        : quotedRupeesRaw !== undefined
          ? Math.round(quotedRupeesRaw * 100)
          : null;

    const rates = await service.getRates(false);
    const allRoutes = [...rates.passengerRoutes, ...(rates.koshiRoutes ?? KOSHI_PASSENGER_ROUTES)];
    const route =
      routeId === null
        ? null
        : (allRoutes.find((candidate) => candidate.id === routeId) ?? null);
    if (routeId !== null && route === null) {
      throw new ApiProblem('UNKNOWN_ROUTE', 'No DoTM or Koshi route matches that routeId.');
    }

    const regionRaw = (readSingleQuery(req, 'region') ?? '').toUpperCase();
    const terrainRaw = (readSingleQuery(req, 'terrain') ?? 'TERAI').toUpperCase();
    const terrain: KoshiTerrain =
      terrainRaw === 'HILLY' ? 'HILLY' : terrainRaw === 'CHURE' ? 'CHURE' : 'TERAI';

    let quote = quoteDotmFare({
      distanceMetres,
      tier,
      busClass,
      mode,
      route,
      formula: rates.formula,
      quotedFarePaisa,
    });

    if (regionRaw === 'KOSHI' && route === null && distanceMetres > 0) {
      const statutory = koshiStatutoryFarePaisa(distanceMetres, terrain, busClass);
      const regularFarePaisa = discountedFarePaisa(statutory.farePaisa, 'REGULAR');
      const officialFarePaisa = discountedFarePaisa(statutory.farePaisa, tier);
      const differencePaisa = quotedFarePaisa === null ? null : quotedFarePaisa - officialFarePaisa;
      quote = {
        ...quote,
        mode: 'FORMULA_ESTIMATE',
        busClass,
        classMultiplierPercent:
          busClass === 'DELUXE' ? 120 : busClass === 'SUPER_DELUXE' ? 144 : 100,
        ratePerKmPaisa: statutory.ratePerKmPaisa,
        baseFarePaisa: statutory.farePaisa,
        regularFarePaisa,
        officialFarePaisa,
        differencePaisa,
        verdict:
          differencePaisa === null
            ? 'UNQUOTED'
            : differencePaisa > 0
              ? 'OVERCHARGED'
              : differencePaisa < 0
                ? 'UNDERCHARGED'
                : 'FAIR',
      };
    }

    res.json({
      ...quote,
      source: rates.source,
      fetchedAt: rates.fetchedAt,
      sourceUrl: rates.sourceUrl,
      checksum: rates.checksum,
      effectiveNotice: rates.effectiveNotice,
      distanceSource,
    });
  });

  router.get('/location', async (req: Request, res: Response<DotmLocationResponse>) => {
    const lat = parseLatitude(readSingleQuery(req, 'lat'), 'lat');
    const lng = parseLongitude(readSingleQuery(req, 'lng'), 'lng');
    if (lat === undefined || lng === undefined) {
      throw new ApiProblem('BAD_REQUEST', 'Provide lat and lng coordinates.');
    }
    res.json(await service.getLocation(lat, lng));
  });

  router.get('/directions', async (req: Request, res: Response<DotmDirectionsResponse>) => {
    const fromLat = parseLatitude(readSingleQuery(req, 'fromLat'), 'fromLat');
    const fromLng = parseLongitude(readSingleQuery(req, 'fromLng'), 'fromLng');
    const toLat = parseLatitude(readSingleQuery(req, 'toLat'), 'toLat');
    const toLng = parseLongitude(readSingleQuery(req, 'toLng'), 'toLng');
    if (
      fromLat === undefined ||
      fromLng === undefined ||
      toLat === undefined ||
      toLng === undefined
    ) {
      throw new ApiProblem('BAD_REQUEST', 'Provide fromLat, fromLng, toLat, and toLng together.');
    }
    res.json(await service.getDirections(fromLat, fromLng, toLat, toLng));
  });

  return router;
}
