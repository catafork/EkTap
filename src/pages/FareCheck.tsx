import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Compass,
  Crosshair,
  ExternalLink,
  FileText,
  LocateFixed,
  RefreshCw,
  Route as RouteIcon,
  Search,
  ShieldCheck,
  Square,
  TriangleAlert,
} from 'lucide-react';
import type {
  DotmDirectionsResponse,
  DotmLocationResponse,
  DotmQuoteResponse,
  DotmRatesResponse,
} from '../../shared/api';
import type { Tier } from '../../shared/cardRecord';
import {
  addFix,
  MAX_FIX_ACCURACY_METRES,
  newOdometer,
  straightLineMetres,
  STRAIGHT_LINE_ROAD_FACTOR,
  type GpsFix,
  type Odometer,
  type Point,
} from '../../shared/distance';
import {
  computeDotmFormulaStats,
  DOTM_RATES_URL,
  quoteDotmFare,
  type DotmBusClass,
  type DotmPassengerRoute,
  type DotmQuoteMode,
  type DotmRatesPayload,
} from '../../shared/dotm';
import {
  cardinalDirection,
  findCityHubByName,
  findNearestNepalCity,
  NEPAL_CITY_HUBS,
  normalizePlaceName,
  orientRouteFromOrigin,
  placesMatch,
  resolveHeading,
} from '../../shared/dotmLocations';
import {
  DOTM_SNAPSHOT_CARGO_ROUTES,
  DOTM_SNAPSHOT_FETCHED_AT,
  DOTM_SNAPSHOT_NOTICE,
  DOTM_SNAPSHOT_PASSENGER_ROUTES,
} from '../../shared/dotmSnapshot';
import { discountedFarePaisa, TIER_DISCOUNT_PERCENT } from '../../shared/fares';
import {
  KOSHI_EFFECTIVE_BS,
  KOSHI_NOTICE,
  KOSHI_PASSENGER_ROUTES,
  koshiStatutoryFarePaisa,
  type KoshiTerrain,
} from '../../shared/koshiSnapshot';
import { Button } from '@/components/Button';
import {
  Cell,
  Empty,
  Field,
  Notice,
  PageHeader,
  Panel,
  Segmented,
  Select,
  Stat,
  Stats,
  Table,
  Tag,
  TextInput,
} from '@/components/kit';
import { formatDistance, formatMoney, formatNumber, useLang, type Lang } from '@/i18n/lang';

const INITIAL_TABLE_LIMIT = 25;
const TABLE_STEP = 50;
const REVERSE_LOOKUP_MIN_METRES = 1000;
const LAST_LOCATION_KEY = 'ektap.lastLocation';

const KOSHI_HUB_NAMES = new Set([
  'Itahari',
  'Biratnagar',
  'Dharan',
  'Kakadbhitta',
  'Birtabazar',
  'Damak',
  'Bhadrapur',
  'Inaruwa',
  'Pathari',
  'Letang',
  'Rangeli',
  'Gauriganj',
  'Phidim',
  'Taplejung',
  'Terhathum',
  'Basantapur',
  'Ilam',
  'Dhankuta',
  'Gaighat',
  'Katari',
]);

const KOSHI_HILLY_HUBS = new Set([
  'Phidim',
  'Taplejung',
  'Terhathum',
  'Basantapur',
  'Ilam',
  'Dhankuta',
]);

type DirectoryTab = 'ALL' | 'DOTM' | 'KOSHI' | 'CARGO';

type OrientedRoute = {
  data: DotmPassengerRoute;
  origin: string;
  destination: string;
  route: string;
  reversed: boolean;
  matchesUserOrigin: boolean;
  source: 'DOTM' | 'KOSHI';
};

function createFallbackPayload(): DotmRatesPayload {
  return {
    source: 'SNAPSHOT',
    sourceUrl: DOTM_RATES_URL,
    fetchedAt: DOTM_SNAPSHOT_FETCHED_AT,
    effectiveNotice: DOTM_SNAPSHOT_NOTICE,
    koshiNotice: KOSHI_NOTICE,
    checksum: 'snapshot-local',
    formula: computeDotmFormulaStats(
      DOTM_SNAPSHOT_PASSENGER_ROUTES,
      DOTM_SNAPSHOT_CARGO_ROUTES.length,
    ),
    passengerRoutes: DOTM_SNAPSHOT_PASSENGER_ROUTES,
    koshiRoutes: KOSHI_PASSENGER_ROUTES,
    cargoRoutes: DOTM_SNAPSHOT_CARGO_ROUTES,
  };
}

function readSavedLocation(): DotmLocationResponse | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_LOCATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DotmLocationResponse>;
    if (
      typeof parsed.lat === 'number' &&
      typeof parsed.lng === 'number' &&
      typeof parsed.nearestHubCity === 'string'
    ) {
      return {
        lat: parsed.lat,
        lng: parsed.lng,
        displayName:
          typeof parsed.displayName === 'string' ? parsed.displayName : parsed.nearestHubCity,
        city: typeof parsed.city === 'string' ? parsed.city : parsed.nearestHubCity,
        district: typeof parsed.district === 'string' ? parsed.district : null,
        nearestHubCity: parsed.nearestHubCity,
        nearestHubDistanceMetres:
          typeof parsed.nearestHubDistanceMetres === 'number'
            ? parsed.nearestHubDistanceMetres
            : 0,
        source: parsed.source === 'NOMINATIM' || parsed.source === 'CACHE' ? parsed.source : 'FALLBACK',
        attribution: 'OpenStreetMap contributors',
      };
    }
  } catch {}
  return null;
}

function saveLocation(loc: DotmLocationResponse) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_LOCATION_KEY, JSON.stringify(loc));
  } catch {}
}

function sourceBadge(
  source: DotmRatesPayload['source'],
  ne: boolean,
): { label: string; tone: 'good' | 'info' | 'warning' } {
  if (source === 'LIVE') {
    return { label: ne ? 'लाइभ DoTM' : 'Live DoTM', tone: 'good' };
  }
  if (source === 'CACHE') {
    return { label: ne ? 'सर्भर क्यास' : 'Server cache', tone: 'info' };
  }
  return { label: ne ? 'अफलाइन स्न्यापसट' : 'Offline snapshot', tone: 'warning' };
}

function formatRatePerKm(paisaPerKm: number, lang: Lang): string {
  const value = (paisaPerKm / 100).toFixed(2);
  return lang === 'ne' ? `रु ${formatNumber(value, lang)}/कि.मि.` : `Rs ${value}/km`;
}

function formatTimestamp(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(lang === 'ne' ? 'ne-NP' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatDuration(seconds: number | null, lang: Lang): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) {
    return lang === 'ne' ? `${formatNumber(mins, lang)} मिनेट` : `${mins} min`;
  }
  return lang === 'ne'
    ? `${formatNumber(hours, lang)} घण्टा ${formatNumber(mins, lang)} मिनेट`
    : `${hours}h ${mins}m`;
}

function parseRupeeInputToPaisa(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

function parseKmInputToMetres(raw: string): number {
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 1000);
}

function terrainForPair(origin: string, destination: string): KoshiTerrain {
  if (KOSHI_HILLY_HUBS.has(origin) || KOSHI_HILLY_HUBS.has(destination)) return 'HILLY';
  return 'TERAI';
}

export function FareCheck() {
  const lang = useLang();
  const ne = lang === 'ne';

  const [rates, setRates] = useState<DotmRatesPayload>(() => createFallbackPayload());
  const [ratesBusy, setRatesBusy] = useState(false);
  const [ratesError, setRatesError] = useState('');

  const [mode, setMode] = useState<DotmQuoteMode>('AUTO');
  const [busClass, setBusClass] = useState<DotmBusClass>('NORMAL');
  const [tier, setTier] = useState<Tier>('REGULAR');
  const [selectedRouteId, setSelectedRouteId] = useState<number | null>(null);
  const [manualReverse, setManualReverse] = useState(false);
  const [manualOriginCity, setManualOriginCity] = useState('');
  const [quickDestCity, setQuickDestCity] = useState('');
  const [manualKm, setManualKm] = useState('10');
  const [quotedRupees, setQuotedRupees] = useState('');
  const [koshiFormulaPair, setKoshiFormulaPair] = useState<{
    origin: string;
    destination: string;
    terrain: KoshiTerrain;
  } | null>(null);

  const [tracking, setTracking] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [odometer, setOdometer] = useState<Odometer>(() => newOdometer());
  const [startFix, setStartFix] = useState<GpsFix | null>(null);
  const [latestFix, setLatestFix] = useState<GpsFix | null>(null);
  const [speedMps, setSpeedMps] = useState<number | null>(null);
  const [headingDeg, setHeadingDeg] = useState<number | null>(null);
  const [acceptedFixes, setAcceptedFixes] = useState(0);
  const [droppedFixes, setDroppedFixes] = useState(0);
  const [simulatedMetres, setSimulatedMetres] = useState(0);
  const [useGpsDistance, setUseGpsDistance] = useState(false);

  const [detectedLocation, setDetectedLocation] = useState<DotmLocationResponse | null>(() =>
    readSavedLocation(),
  );
  const [locationBusy, setLocationBusy] = useState(false);
  const [roadCheck, setRoadCheck] = useState<DotmDirectionsResponse | null>(null);
  const [roadBusy, setRoadBusy] = useState(false);

  const [serverQuoteState, setServerQuoteState] = useState<{
    key: string;
    data: DotmQuoteResponse;
  } | null>(null);
  const [serverQuoteBusy, setServerQuoteBusy] = useState(false);

  const [tableTab, setTableTab] = useState<DirectoryTab>('ALL');
  const [search, setSearch] = useState('');
  const [visibleRows, setVisibleRows] = useState(INITIAL_TABLE_LIMIT);

  const watchIdRef = useRef<number | null>(null);
  const prevPointRef = useRef<Point | null>(null);
  const lastLookupPointRef = useRef<Point | null>(null);

  async function resolveCityFromCoords(lat: number, lng: number) {
    const nearest = findNearestNepalCity({ lat, lng });
    const immediate: DotmLocationResponse = {
      lat,
      lng,
      displayName: nearest.city.name,
      city: nearest.city.name,
      district: null,
      nearestHubCity: nearest.city.name,
      nearestHubDistanceMetres: nearest.distanceMetres,
      source: 'FALLBACK',
      attribution: 'OpenStreetMap contributors',
    };
    setDetectedLocation(immediate);
    saveLocation(immediate);
    try {
      const response = await fetch(
        `/api/dotm/location?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
      );
      if (!response.ok) return;
      const data = (await response.json()) as DotmLocationResponse;
      setDetectedLocation(data);
      saveLocation(data);
    } catch {}
  }

  function locateOnce() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError(
        ne
          ? 'यो ब्राउजरमा GPS स्थान सुविधा उपलब्ध छैन।'
          : 'GPS geolocation is not available in this browser.',
      );
      return;
    }
    setGpsError('');
    setLocationBusy(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocationBusy(false);
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        setLatestFix({
          lat,
          lng,
          accuracyMetres: position.coords.accuracy,
          atEpochSeconds: Math.floor(position.timestamp / 1000),
        });
        lastLookupPointRef.current = { lat, lng };
        void resolveCityFromCoords(lat, lng);
      },
      (error) => {
        setLocationBusy(false);
        setGpsError(
          error.code === error.PERMISSION_DENIED
            ? ne
              ? 'स्थान अनुमति अस्वीकार गरियो। माथिबाट आफ्नो सहर आफैं छान्नुहोस्।'
              : 'Location permission was denied. Pick your origin city manually above.'
            : ne
              ? 'अहिले स्थान पत्ता लगाउन सकिएन। फेरि प्रयास गर्नुहोस्।'
              : 'Could not read your location right now. Try again or pick your city.',
        );
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  }

  async function loadRates(refresh: boolean) {
    setRatesBusy(true);
    setRatesError('');
    try {
      const response = await fetch(refresh ? '/api/dotm/rates?refresh=1' : '/api/dotm/rates');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = (await response.json()) as DotmRatesResponse;
      if (Array.isArray(payload.passengerRoutes) && payload.passengerRoutes.length > 0) {
        setRates({
          ...payload,
          koshiNotice: payload.koshiNotice ?? KOSHI_NOTICE,
          koshiRoutes: payload.koshiRoutes ?? KOSHI_PASSENGER_ROUTES,
        });
      } else {
        throw new Error('empty');
      }
    } catch {
      setRatesError(
        ne
          ? 'लाइभ DoTM सर्भरसँग सम्पर्क भएन। सुरक्षित स्न्यापसट र कोशी दर देखाइएको छ।'
          : 'Could not reach the live DoTM server endpoint. Showing saved snapshot and Koshi rates.',
      );
    } finally {
      setRatesBusy(false);
    }
  }

  useEffect(() => {
    void loadRates(false);
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (status.state === 'granted') {
            locateOnce();
          }
        })
        .catch(() => {});
    }
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  function applyIncomingPosition(position: GeolocationPosition) {
    const fix: GpsFix = {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracyMetres: position.coords.accuracy,
      atEpochSeconds: Math.floor(position.timestamp / 1000),
    };
    const nextSpeed =
      position.coords.speed !== null &&
      Number.isFinite(position.coords.speed) &&
      position.coords.speed >= 0
        ? position.coords.speed
        : null;
    setSpeedMps(nextSpeed);

    if (fix.accuracyMetres > MAX_FIX_ACCURACY_METRES) {
      setLatestFix((previous) => previous ?? fix);
      setDroppedFixes((count) => count + 1);
      if (lastLookupPointRef.current === null) {
        lastLookupPointRef.current = { lat: fix.lat, lng: fix.lng };
        void resolveCityFromCoords(fix.lat, fix.lng);
      }
      return;
    }

    const nextHeading = resolveHeading(
      position.coords.heading,
      nextSpeed,
      prevPointRef.current,
      { lat: fix.lat, lng: fix.lng },
    );
    if (nextHeading !== null) setHeadingDeg(nextHeading);
    prevPointRef.current = { lat: fix.lat, lng: fix.lng };
    setLatestFix(fix);
    setStartFix((previous) => previous ?? fix);

    const lastLookup = lastLookupPointRef.current;
    if (
      lastLookup === null ||
      straightLineMetres(lastLookup, { lat: fix.lat, lng: fix.lng }) >= REVERSE_LOOKUP_MIN_METRES
    ) {
      lastLookupPointRef.current = { lat: fix.lat, lng: fix.lng };
      void resolveCityFromCoords(fix.lat, fix.lng);
    }

    setOdometer((previous) => {
      const next = addFix(previous, fix);
      const sameAnchor =
        previous.lastFix !== null &&
        next.lastFix !== null &&
        previous.lastFix.atEpochSeconds === next.lastFix.atEpochSeconds;
      if (sameAnchor) {
        setDroppedFixes((count) => count + 1);
      } else {
        setAcceptedFixes((count) => count + 1);
      }
      return next;
    });
  }

  function stopTracking() {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setTracking(false);
  }

  function startTracking() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError(
        ne
          ? 'यो ब्राउजरमा GPS स्थान सुविधा उपलब्ध छैन।'
          : 'GPS geolocation is not available in this browser.',
      );
      return;
    }
    setGpsError('');
    setUseGpsDistance(true);
    setTracking(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      applyIncomingPosition,
      (error) => {
        setGpsError(
          error.code === error.PERMISSION_DENIED
            ? ne
              ? 'स्थान अनुमति अस्वीकार गरियो। दूरी आफैं राखेर वा सिम्युलेट गरेर जाँच्नुहोस्।'
              : 'Location permission was denied. Enter distance manually or simulate a trip.'
            : ne
              ? 'अहिले GPS सिग्नल भेटिएन। फेरि प्रयास गर्नुहोस्।'
              : 'Could not read a GPS fix right now. Try again outdoors or simulate a trip.',
        );
        stopTracking();
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
  }

  function resetTrip() {
    stopTracking();
    setGpsError('');
    setOdometer(newOdometer());
    setStartFix(null);
    setLatestFix(null);
    setSpeedMps(null);
    setHeadingDeg(null);
    prevPointRef.current = null;
    lastLookupPointRef.current = null;
    setRoadCheck(null);
    setAcceptedFixes(0);
    setDroppedFixes(0);
    setSimulatedMetres(0);
    setUseGpsDistance(false);
  }

  function addSimulatedDistance(metres: number) {
    setUseGpsDistance(true);
    setSimulatedMetres((prev) => prev + metres);
  }

  const effectiveOriginCity =
    manualOriginCity.trim() !== ''
      ? manualOriginCity.trim()
      : (detectedLocation?.nearestHubCity ?? detectedLocation?.city ?? null);

  const koshiRoutes = rates.koshiRoutes ?? KOSHI_PASSENGER_ROUTES;

  const combinedPassengerRoutes = useMemo<DotmPassengerRoute[]>(() => {
    const federal = rates.passengerRoutes.map((route) => ({ ...route, source: 'DOTM' as const }));
    const provincial = koshiRoutes.map((route) => ({ ...route, source: 'KOSHI' as const }));
    return [...provincial, ...federal];
  }, [rates.passengerRoutes, koshiRoutes]);

  const orientedAllRoutes = useMemo<OrientedRoute[]>(() => {
    const mapped = combinedPassengerRoutes.map((data) => {
      const oriented = orientRouteFromOrigin(data, effectiveOriginCity);
      const matchesUserOrigin =
        effectiveOriginCity !== null && placesMatch(oriented.origin, effectiveOriginCity);
      return {
        data,
        origin: oriented.origin,
        destination: oriented.destination,
        route: oriented.route,
        reversed: oriented.reversed,
        matchesUserOrigin,
        source: data.source ?? 'DOTM',
      };
    });
    if (effectiveOriginCity === null) return mapped;
    return mapped.sort((a, b) => {
      if (a.matchesUserOrigin !== b.matchesUserOrigin) {
        return a.matchesUserOrigin ? -1 : 1;
      }
      if (a.source !== b.source) {
        return a.source === 'KOSHI' ? -1 : 1;
      }
      return a.destination.localeCompare(b.destination);
    });
  }, [combinedPassengerRoutes, effectiveOriginCity]);

  async function resolveQuickPair(originCity: string, destCity: string) {
    setQuickDestCity(destCity);
    setManualReverse(false);
    setRoadCheck(null);
    setUseGpsDistance(false);
    if (!originCity || !destCity || placesMatch(originCity, destCity)) {
      setKoshiFormulaPair(null);
      return;
    }

    const exact = combinedPassengerRoutes.find(
      (route) =>
        (placesMatch(route.origin, originCity) && placesMatch(route.destination, destCity)) ||
        (placesMatch(route.origin, destCity) && placesMatch(route.destination, originCity)),
    );

    if (exact) {
      setKoshiFormulaPair(null);
      setSelectedRouteId(exact.id);
      setMode('ROUTE');
      setManualKm((exact.distanceMetres / 1000).toFixed(1).replace(/\.0$/, ''));
      return;
    }

    setSelectedRouteId(null);
    const fromHub = findCityHubByName(originCity);
    const toHub = findCityHubByName(destCity);
    const isKoshiPair = KOSHI_HUB_NAMES.has(originCity) && KOSHI_HUB_NAMES.has(destCity);
    const terrain = terrainForPair(originCity, destCity);

    if (isKoshiPair) {
      setKoshiFormulaPair({ origin: originCity, destination: destCity, terrain });
    } else {
      setKoshiFormulaPair(null);
    }
    setMode('FORMULA');

    if (fromHub && toHub) {
      const approxMetres = Math.round(
        straightLineMetres(fromHub, toHub) * STRAIGHT_LINE_ROAD_FACTOR,
      );
      setManualKm((approxMetres / 1000).toFixed(1));
      setRoadBusy(true);
      try {
        const params = new URLSearchParams({
          fromLat: String(fromHub.lat),
          fromLng: String(fromHub.lng),
          toLat: String(toHub.lat),
          toLng: String(toHub.lng),
        });
        const response = await fetch(`/api/dotm/directions?${params.toString()}`);
        if (response.ok) {
          const data = (await response.json()) as DotmDirectionsResponse;
          setRoadCheck(data);
          setManualKm((data.distanceMetres / 1000).toFixed(1));
        }
      } catch {}
      setRoadBusy(false);
    }
  }

  const straightFallbackMetres = useMemo(() => {
    if (!startFix || !latestFix) return 0;
    return Math.round(straightLineMetres(startFix, latestFix) * STRAIGHT_LINE_ROAD_FACTOR);
  }, [startFix, latestFix]);

  const gpsTotalMetres = Math.max(odometer.metres, straightFallbackMetres) + simulatedMetres;

  const selectedRoute = useMemo<DotmPassengerRoute | null>(
    () =>
      selectedRouteId === null
        ? null
        : (combinedPassengerRoutes.find((candidate) => candidate.id === selectedRouteId) ?? null),
    [combinedPassengerRoutes, selectedRouteId],
  );

  const selectedOriented = useMemo(() => {
    if (selectedRoute === null) return null;
    return orientRouteFromOrigin(selectedRoute, effectiveOriginCity, manualReverse);
  }, [selectedRoute, effectiveOriginCity, manualReverse]);

  const activeDistanceMetres = useMemo(() => {
    if (useGpsDistance && gpsTotalMetres > 0) return gpsTotalMetres;
    if (mode === 'ROUTE' && selectedRoute !== null && manualKm.trim() === '') {
      return selectedRoute.distanceMetres;
    }
    return parseKmInputToMetres(manualKm);
  }, [useGpsDistance, gpsTotalMetres, mode, selectedRoute, manualKm]);

  const quotedFarePaisa = useMemo(() => parseRupeeInputToPaisa(quotedRupees), [quotedRupees]);

  const useKoshiFormula = koshiFormulaPair !== null && selectedRoute === null && mode === 'FORMULA';

  const localQuote = useMemo(() => {
    const base = quoteDotmFare({
      distanceMetres: activeDistanceMetres,
      tier,
      busClass,
      mode,
      route: selectedRoute,
      formula: rates.formula,
      quotedFarePaisa,
    });
    if (useKoshiFormula && koshiFormulaPair && activeDistanceMetres > 0) {
      const statutory = koshiStatutoryFarePaisa(
        activeDistanceMetres,
        koshiFormulaPair.terrain,
        busClass,
      );
      const regularFarePaisa = discountedFarePaisa(statutory.farePaisa, 'REGULAR');
      const officialFarePaisa = discountedFarePaisa(statutory.farePaisa, tier);
      const differencePaisa = quotedFarePaisa === null ? null : quotedFarePaisa - officialFarePaisa;
      return {
        ...base,
        mode: 'FORMULA_ESTIMATE' as const,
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
            ? ('UNQUOTED' as const)
            : differencePaisa > 0
              ? ('OVERCHARGED' as const)
              : differencePaisa < 0
                ? ('UNDERCHARGED' as const)
                : ('FAIR' as const),
      };
    }
    return base;
  }, [
    activeDistanceMetres,
    tier,
    busClass,
    mode,
    selectedRoute,
    rates.formula,
    quotedFarePaisa,
    useKoshiFormula,
    koshiFormulaPair,
  ]);

  const quoteKey = useMemo(() => {
    const params = new URLSearchParams({
      busClass,
      tier,
      mode,
    });
    if (selectedRoute !== null) params.set('routeId', String(selectedRoute.id));
    params.set('distanceMetres', String(activeDistanceMetres));
    if (useKoshiFormula && koshiFormulaPair) {
      params.set('region', 'KOSHI');
      params.set('terrain', koshiFormulaPair.terrain);
    }
    if (quotedFarePaisa !== null) params.set('quotedPaisa', String(quotedFarePaisa));
    return params.toString();
  }, [
    activeDistanceMetres,
    busClass,
    tier,
    mode,
    selectedRoute,
    quotedFarePaisa,
    useKoshiFormula,
    koshiFormulaPair,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setServerQuoteBusy(true);
      try {
        const response = await fetch(`/api/dotm/quote?${quoteKey}`, {
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = (await response.json()) as DotmQuoteResponse;
        setServerQuoteState({ key: quoteKey, data });
      } catch {
        setServerQuoteState((prev) => (prev?.key === quoteKey ? null : prev));
      } finally {
        setServerQuoteBusy(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [quoteKey]);

  const serverQuote =
    serverQuoteState !== null && serverQuoteState.key === quoteKey
      ? serverQuoteState.data
      : null;

  async function checkRoadDistance() {
    const fromCity = selectedOriented?.origin ?? koshiFormulaPair?.origin ?? effectiveOriginCity;
    const toCity = selectedOriented?.destination ?? koshiFormulaPair?.destination ?? quickDestCity;
    if (!fromCity || !toCity) return;
    const fromPoint =
      latestFix && (!effectiveOriginCity || placesMatch(fromCity, effectiveOriginCity))
        ? { lat: latestFix.lat, lng: latestFix.lng }
        : findCityHubByName(fromCity);
    const toHub = findCityHubByName(toCity);
    if (!fromPoint || !toHub) return;
    setRoadBusy(true);
    try {
      const params = new URLSearchParams({
        fromLat: String(fromPoint.lat),
        fromLng: String(fromPoint.lng),
        toLat: String(toHub.lat),
        toLng: String(toHub.lng),
      });
      const response = await fetch(`/api/dotm/directions?${params.toString()}`);
      if (!response.ok) return;
      const data = (await response.json()) as DotmDirectionsResponse;
      setRoadCheck(data);
    } catch {
      setRoadCheck(null);
    } finally {
      setRoadBusy(false);
    }
  }

  const canCheckRoadDistance = useMemo(() => {
    const fromCity = selectedOriented?.origin ?? koshiFormulaPair?.origin ?? effectiveOriginCity;
    const toCity = selectedOriented?.destination ?? koshiFormulaPair?.destination ?? quickDestCity;
    if (!fromCity || !toCity) return false;
    const hasFrom = latestFix !== null || findCityHubByName(fromCity) !== null;
    const hasTo = findCityHubByName(toCity) !== null;
    return hasFrom && hasTo;
  }, [selectedOriented, koshiFormulaPair, effectiveOriginCity, quickDestCity, latestFix]);

  const activeQuote = serverQuote ?? localQuote;
  const badge = sourceBadge(serverQuote?.source ?? rates.source, ne);

  const filteredPassengerRoutes = useMemo(() => {
    const baseList =
      tableTab === 'DOTM'
        ? orientedAllRoutes.filter((item) => item.source === 'DOTM')
        : tableTab === 'KOSHI'
          ? orientedAllRoutes.filter((item) => item.source === 'KOSHI')
          : orientedAllRoutes;
    const rawQuery = search.trim().toLowerCase();
    const normQuery = normalizePlaceName(search);
    if (!rawQuery) return baseList;
    return baseList.filter(
      (item) =>
        item.origin.toLowerCase().includes(rawQuery) ||
        item.destination.toLowerCase().includes(rawQuery) ||
        item.route.toLowerCase().includes(rawQuery) ||
        (normQuery !== '' &&
          (normalizePlaceName(item.origin).includes(normQuery) ||
            normalizePlaceName(item.destination).includes(normQuery) ||
            normalizePlaceName(item.route).includes(normQuery))),
    );
  }, [orientedAllRoutes, tableTab, search]);

  const filteredCargoRoutes = useMemo(() => {
    const rawQuery = search.trim().toLowerCase();
    const normQuery = normalizePlaceName(search);
    if (!rawQuery) return rates.cargoRoutes;
    return rates.cargoRoutes.filter(
      (route) =>
        route.origin.toLowerCase().includes(rawQuery) ||
        route.destination.toLowerCase().includes(rawQuery) ||
        (normQuery !== '' &&
          (normalizePlaceName(route.origin).includes(normQuery) ||
            normalizePlaceName(route.destination).includes(normQuery))),
    );
  }, [rates.cargoRoutes, search]);

  function selectPassengerRoute(route: DotmPassengerRoute) {
    setSelectedRouteId(route.id);
    setKoshiFormulaPair(null);
    setManualReverse(false);
    setRoadCheck(null);
    setMode('ROUTE');
    setUseGpsDistance(false);
    setManualKm((route.distanceMetres / 1000).toFixed(1).replace(/\.0$/, ''));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const originRouteCount = useMemo(
    () => orientedAllRoutes.filter((item) => item.matchesUserOrigin).length,
    [orientedAllRoutes],
  );

  const modeOptions = ne
    ? ([
        ['AUTO', 'अटो'],
        ['VALLEY', 'उपत्यका'],
        ['ROUTE', 'रुट'],
        ['FORMULA', 'सूत्र'],
      ] as const)
    : ([
        ['AUTO', 'Auto'],
        ['VALLEY', 'Valley'],
        ['ROUTE', 'Route'],
        ['FORMULA', 'Formula'],
      ] as const);

  const classOptions = ne
    ? ([
        ['NORMAL', 'साधारण'],
        ['DELUXE', 'डिलक्स'],
        ['SUPER_DELUXE', 'सुपर डिलक्स'],
      ] as const)
    : ([
        ['NORMAL', 'Normal'],
        ['DELUXE', 'Deluxe'],
        ['SUPER_DELUXE', 'Super Deluxe'],
      ] as const);

  const tierOptions = ne
    ? ([
        ['REGULAR', 'साधारण'],
        ['STUDENT', 'विद्यार्थी'],
        ['SENIOR', 'ज्येष्ठ'],
      ] as const)
    : ([
        ['REGULAR', 'Regular'],
        ['STUDENT', 'Student'],
        ['SENIOR', 'Senior'],
      ] as const);

  function modeLabel(resolved: DotmQuoteResponse['mode']): string {
    if (resolved === 'VALLEY_SLAB') {
      return ne ? 'काठमाडौं उपत्यका स्ल्याब' : 'Kathmandu Valley slab';
    }
    if (resolved === 'INTER_PROVINCE_ROUTE') {
      if (selectedRoute?.source === 'KOSHI') {
        return ne
          ? `कोशी आधिकारिक (${KOSHI_EFFECTIVE_BS})`
          : `Koshi official (${KOSHI_EFFECTIVE_BS})`;
      }
      return activeQuote.isProrated
        ? ne
          ? 'DoTM रुट (आंशिक दूरी अनुपात)'
          : 'DoTM route (prorated by GPS)'
        : ne
          ? 'आधिकारिक DoTM रुट दर'
          : 'Official DoTM route rate';
    }
    if (useKoshiFormula) {
      return ne
        ? `कोशी ${KOSHI_EFFECTIVE_BS} प्रति कि.मि. नियम`
        : `Koshi ${KOSHI_EFFECTIVE_BS} per-km rule`;
    }
    return ne ? 'DoTM प्रति कि.मि. सूत्र अनुमान' : 'DoTM per-km formula estimate';
  }

  const diffPaisa = activeQuote.differencePaisa ?? 0;

  return (
    <div className="space-y-8 pt-6 sm:pt-10">
      <PageHeader
        title={ne ? 'लाइभ भाडा जाँच' : 'Live fare check'}
        actions={
          <>
            <Tag tone={badge.tone}>{badge.label}</Tag>
            <Button
              type="button"
              variant="outline"
              onClick={() => void loadRates(true)}
              disabled={ratesBusy}
            >
              <RefreshCw className={ratesBusy ? 'animate-spin' : ''} />
              {ne ? 'दर ताजा गर्नुहोस्' : 'Refresh live rates'}
            </Button>
          </>
        }
      >
        {ne
          ? 'संघीय DoTM, कोशी प्रदेश (२०८३।०३।२३), र लाइभ GPS दूरीबाट कुनै पनि रुटको वास्तविक भाडा जाँच्नुहोस्।'
          : 'Check real fares from federal DoTM, Koshi Province (2083/03/23), and live GPS road distance.'}
      </PageHeader>

      <Panel
        title={
          effectiveOriginCity
            ? ne
              ? `तपाईंको सुरुवाती स्थान: ${effectiveOriginCity}`
              : `Your origin: ${effectiveOriginCity}`
            : ne
              ? 'तपाईंको सुरुवाती स्थान (Origin)'
              : 'Your origin location'
        }
        hint={
          effectiveOriginCity
            ? ne
              ? `${formatNumber(originRouteCount, lang)} आधिकारिक रुट माथि क्रमबद्ध गरियो। कुनै पनि गन्तव्य छान्नुहोस्।`
              : `${originRouteCount} official routes pinned from ${effectiveOriginCity}. Pick any destination to check live fare.`
            : ne
              ? 'एकपटक स्थान अनुमति दिएपछि हरेक पटक तपाईंको सहर स्वतः पहिचान हुन्छ।'
              : 'Once location permission is granted, your origin is detected automatically on every visit.'
        }
        actions={
          <Button type="button" variant="outline" onClick={locateOnce} disabled={locationBusy}>
            <LocateFixed className={locationBusy ? 'animate-spin' : ''} />
            {ne ? 'मेरो स्थान पत्ता लगाउनुहोस्' : 'Use my location'}
          </Button>
        }
      >
        <div className="grid gap-4 sm:grid-cols-[1fr_1fr]">
          <Field label={ne ? 'मेरो सहर (Origin)' : 'From (My origin)'}>
            <Select
              value={manualOriginCity}
              onChange={(event) => {
                const nextOrigin = event.target.value;
                setManualOriginCity(nextOrigin);
                setManualReverse(false);
                setRoadCheck(null);
                const resolved =
                  nextOrigin || detectedLocation?.nearestHubCity || detectedLocation?.city || '';
                if (resolved && quickDestCity) {
                  void resolveQuickPair(resolved, quickDestCity);
                }
              }}
            >
              <option value="">
                {detectedLocation
                  ? ne
                    ? `GPS अनुसार (${detectedLocation.nearestHubCity})`
                    : `Auto from GPS (${detectedLocation.nearestHubCity})`
                  : ne
                    ? 'सहर छान्नुहोस् वा GPS चलाउनुहोस्'
                    : 'Select city or use GPS'}
              </option>
              {NEPAL_CITY_HUBS.map((hub) => (
                <option key={hub.name} value={hub.name}>
                  {hub.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={ne ? 'कहाँ जाने? (Destination)' : 'To (Any destination)'}
            hint={
              ne
                ? 'नाम नभएको रुटमा पनि लाइभ सडक दूरी र सरकारी सूत्रबाट भाडा निस्कन्छ।'
                : 'Unlisted pairs use live road distance and official Koshi/DoTM per-km rules.'
            }
          >
            <Select
              value={quickDestCity}
              onChange={(event) => {
                const dest = event.target.value;
                if (!effectiveOriginCity) {
                  setQuickDestCity(dest);
                  return;
                }
                void resolveQuickPair(effectiveOriginCity, dest);
              }}
            >
              <option value="">
                {ne ? 'गन्तव्य छान्नुहोस्' : 'Pick any destination'}
              </option>
              {NEPAL_CITY_HUBS.filter(
                (hub) => !effectiveOriginCity || !placesMatch(hub.name, effectiveOriginCity),
              ).map((hub) => (
                <option key={hub.name} value={hub.name}>
                  {hub.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Panel>

      {ratesError && <Notice tone="warning">{ratesError}</Notice>}

      <Stats>
        <Stat
          label={ne ? 'आधिकारिक भाडा' : 'Official fare'}
          value={formatMoney(activeQuote.officialFarePaisa, lang)}
          note={modeLabel(activeQuote.mode)}
        />
        <Stat
          label={ne ? 'मापन गरिएको दूरी' : 'Measured distance'}
          value={formatDistance(activeQuote.distanceMetres, lang)}
          note={
            useGpsDistance && gpsTotalMetres > 0
              ? ne
                ? 'लाइभ GPS ओडोमिटर'
                : 'Live GPS odometer'
              : ne
                ? 'चयन गरिएको वा सडक दूरी'
                : 'Selected or road distance'
          }
        />
        <Stat
          label={ne ? 'आधार दर' : 'Rate per km'}
          value={
            activeQuote.ratePerKmPaisa > 0
              ? formatRatePerKm(activeQuote.ratePerKmPaisa, lang)
              : formatMoney(activeQuote.regularFarePaisa, lang)
          }
          note={
            ne
              ? `वर्ग गुणा ${formatNumber(activeQuote.classMultiplierPercent, lang)}%`
              : `Class factor ${activeQuote.classMultiplierPercent}%`
          }
        />
        <Stat
          label={ne ? 'दिशा र गति' : 'Heading and speed'}
          value={
            headingDeg !== null
              ? `${formatNumber(Math.round(headingDeg), lang)}° ${cardinalDirection(headingDeg, lang)}`
              : speedMps !== null
                ? `${formatNumber((speedMps * 3.6).toFixed(1), lang)} km/h`
                : ne
                  ? 'प्रतीक्षामा'
                  : 'Waiting'
          }
          note={
            ne
              ? `${formatNumber(combinedPassengerRoutes.length, lang)} आधिकारिक रुट`
              : `${combinedPassengerRoutes.length} official routes`
          }
        />
      </Stats>

      <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
        <Panel
          title={ne ? 'दूरी र सवारी विवरण' : 'Trip and fare inputs'}
          hint={
            ne
              ? 'लाइभ GPS सुरु गर्नुहोस्, रुट छान्नुहोस्, वा सीधै कि.मि. राख्नुहोस्।'
              : 'Start live GPS, pick a route, or enter a distance directly.'
          }
        >
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {tracking ? (
                <Button type="button" variant="outline" onClick={stopTracking}>
                  <Square />
                  {ne ? 'GPS रोक्नुहोस्' : 'Stop GPS'}
                </Button>
              ) : (
                <Button type="button" onClick={startTracking}>
                  <Crosshair />
                  {ne ? 'लाइभ GPS सुरु' : 'Start live GPS'}
                </Button>
              )}
              <Button type="button" variant="secondary" onClick={() => addSimulatedDistance(1000)}>
                {ne ? '+१ कि.मि.' : '+1 km'}
              </Button>
              <Button type="button" variant="secondary" onClick={() => addSimulatedDistance(5000)}>
                {ne ? '+५ कि.मि.' : '+5 km'}
              </Button>
              <Button type="button" variant="secondary" onClick={() => addSimulatedDistance(25000)}>
                {ne ? '+२५ कि.मि.' : '+25 km'}
              </Button>
              <Button type="button" variant="ghost" onClick={resetTrip}>
                {ne ? 'रिसेट' : 'Reset'}
              </Button>
            </div>

            {gpsError && <Notice tone="warning">{gpsError}</Notice>}

            {(tracking || latestFix || acceptedFixes > 0 || droppedFixes > 0 || simulatedMetres > 0) && (
              <div className="space-y-1.5 rounded-xl bg-muted px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {ne ? 'यात्रा ओडोमिटर:' : 'Trip odometer:'}{' '}
                    <span className="tabular-nums">{formatDistance(gpsTotalMetres, lang)}</span>
                  </span>
                  <span className="text-muted-foreground">
                    {ne
                      ? `मान्य फिक्स: ${formatNumber(acceptedFixes, lang)} · हटाइएका: ${formatNumber(droppedFixes, lang)}`
                      : `Accepted: ${acceptedFixes} · Filtered: ${droppedFixes}`}
                  </span>
                </div>
                {latestFix && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {ne ? 'निर्देशांक:' : 'Coordinates:'} {latestFix.lat.toFixed(5)},{' '}
                    {latestFix.lng.toFixed(5)} (±
                    {formatNumber(Math.round(latestFix.accuracyMetres), lang)} m)
                    {headingDeg !== null && (
                      <>
                        {' · '}
                        <Compass className="inline size-3.5 align-text-bottom" />{' '}
                        {formatNumber(Math.round(headingDeg), lang)}°{' '}
                        {cardinalDirection(headingDeg, lang)}
                      </>
                    )}
                    {speedMps !== null && (
                      <>
                        {' · '}
                        {formatNumber((speedMps * 3.6).toFixed(1), lang)} km/h
                      </>
                    )}
                  </p>
                )}
                {detectedLocation && (
                  <p className="text-xs text-muted-foreground">
                    {ne ? 'पत्ता लागेको स्थान:' : 'Detected location:'} {detectedLocation.displayName}
                    {detectedLocation.nearestHubDistanceMetres > 0 && (
                      <>
                        {' · '}
                        {ne
                          ? `नजिकको सहर: ${detectedLocation.nearestHubCity} (${formatDistance(detectedLocation.nearestHubDistanceMetres, lang)})`
                          : `Nearest hub: ${detectedLocation.nearestHubCity} (${formatDistance(detectedLocation.nearestHubDistanceMetres, lang)})`}
                      </>
                    )}
                  </p>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <div className="space-y-1.5">
                <p className="text-sm font-medium">{ne ? 'गणना विधि' : 'Calculation mode'}</p>
                <Segmented
                  label={ne ? 'गणना विधि' : 'Calculation mode'}
                  options={modeOptions}
                  value={mode}
                  onChange={setMode}
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-medium">{ne ? 'बसको वर्ग' : 'Bus class'}</p>
                <Segmented
                  label={ne ? 'बसको वर्ग' : 'Bus class'}
                  options={classOptions}
                  value={busClass}
                  onChange={setBusClass}
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-medium">{ne ? 'यात्रुको प्रकार' : 'Passenger tier'}</p>
                <Segmented
                  label={ne ? 'यात्रुको प्रकार' : 'Passenger tier'}
                  options={tierOptions}
                  value={tier as (typeof tierOptions)[number][0]}
                  onChange={(value) => setTier(value)}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={ne ? 'दूरी (कि.मि.)' : 'Distance (km)'}
                hint={
                  ne
                    ? 'आफैं लेख्दा GPS ओडोमिटर स्वतः बन्द हुन्छ।'
                    : 'Editing distance manually switches off the GPS odometer.'
                }
              >
                <TextInput
                  type="number"
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  value={manualKm}
                  onChange={(event) => {
                    setUseGpsDistance(false);
                    setManualKm(event.target.value);
                  }}
                />
              </Field>
              <Field
                label={ne ? 'मागिएको भाडा (रु)' : 'Fare asked by conductor (Rs)'}
                hint={
                  ne
                    ? 'बढी भाडा असुली जाँच्न यहाँ रकम राख्नुहोस्।'
                    : 'Enter what you were asked to pay to check for overcharging.'
                }
              >
                <TextInput
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  placeholder={ne ? 'जस्तै: 40 वा 1200' : 'e.g. 40 or 1200'}
                  value={quotedRupees}
                  onChange={(event) => setQuotedRupees(event.target.value)}
                />
              </Field>
            </div>

            <Field
              label={ne ? 'आधिकारिक रुट छान्नुहोस् (DoTM र कोशी)' : 'Official route (DoTM and Koshi)'}
              hint={
                ne
                  ? 'दोहोरो दिशामा एउटै आधिकारिक भाडा लागू हुन्छ।'
                  : 'Same official fare applies in both directions.'
              }
            >
              <Select
                value={selectedRouteId === null ? '' : String(selectedRouteId)}
                onChange={(event) => {
                  const val = event.target.value;
                  setManualReverse(false);
                  setKoshiFormulaPair(null);
                  setRoadCheck(null);
                  if (val === '') {
                    setSelectedRouteId(null);
                    if (mode === 'ROUTE') setMode('AUTO');
                    return;
                  }
                  const id = Number(val);
                  const found = combinedPassengerRoutes.find((candidate) => candidate.id === id);
                  setSelectedRouteId(id);
                  setMode('ROUTE');
                  setUseGpsDistance(false);
                  if (found) {
                    setManualKm((found.distanceMetres / 1000).toFixed(1).replace(/\.0$/, ''));
                  }
                }}
              >
                <option value="">
                  {ne
                    ? 'कुनै रुट छानिएको छैन (दूरी अनुसार गणना)'
                    : 'No route selected (calculate by distance)'}
                </option>
                {orientedAllRoutes.map((item) => (
                  <option key={item.data.id} value={item.data.id}>
                    [{item.source === 'KOSHI' ? 'Koshi' : 'DoTM'}] {item.origin} {'→'}{' '}
                    {item.destination} ({(item.data.distanceMetres / 1000).toFixed(1)} km ·{' '}
                    {formatMoney(item.data.normalFarePaisa, lang)})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Panel>

        <Panel
          title={ne ? 'जाँचको नतिजा र सूत्र' : 'Verification result and formula'}
          actions={
            serverQuoteBusy ? (
              <Tag tone="info">{ne ? 'सर्भर जाँच्दै' : 'Checking server'}</Tag>
            ) : serverQuote ? (
              <Tag tone="good">{ne ? 'सर्भर प्रमाणित' : 'Server verified'}</Tag>
            ) : (
              <Tag tone="warning">{ne ? 'स्थानीय गणना' : 'Local calculation'}</Tag>
            )
          }
        >
          <div className="space-y-4">
            {activeQuote.verdict === 'UNQUOTED' && (
              <Notice tone="info">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <ShieldCheck className="size-4 shrink-0" />
                  {ne
                    ? 'आधिकारिक भाडा तयार छ। तुलना गर्न चालकले मागेको रकम राख्नुहोस्।'
                    : 'Official fare ready. Enter the fare asked to run the overcharge check.'}
                </span>
              </Notice>
            )}
            {activeQuote.verdict === 'FAIR' && (
              <Notice tone="good">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <ShieldCheck className="size-4 shrink-0" />
                  {ne
                    ? `सही भाडा। मागिएको ${formatMoney(activeQuote.quotedFarePaisa ?? 0, lang)} आधिकारिक दरसँग मिल्छ।`
                    : `Fair fare. The asked ${formatMoney(activeQuote.quotedFarePaisa ?? 0, lang)} matches the official rate.`}
                </span>
              </Notice>
            )}
            {activeQuote.verdict === 'OVERCHARGED' && (
              <Notice tone="bad">
                <span className="font-semibold">
                  {ne
                    ? `बढी भाडा असुली: ${formatMoney(diffPaisa, lang)} बढी`
                    : `Overcharged by ${formatMoney(diffPaisa, lang)}`}
                </span>
                <p className="mt-1">
                  {ne
                    ? `तपाईंलाई ${formatMoney(activeQuote.quotedFarePaisa ?? 0, lang)} मागियो, तर आधिकारिक दर ${formatMoney(activeQuote.officialFarePaisa, lang)} हो।`
                    : `Asked ${formatMoney(activeQuote.quotedFarePaisa ?? 0, lang)}, while the official fare is ${formatMoney(activeQuote.officialFarePaisa, lang)}.`}
                </p>
              </Notice>
            )}
            {activeQuote.verdict === 'UNDERCHARGED' && (
              <Notice tone="warning">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <TriangleAlert className="size-4 shrink-0" />
                  {ne
                    ? `आधिकारिक दरभन्दा ${formatMoney(Math.abs(diffPaisa), lang)} कम।`
                    : `${formatMoney(Math.abs(diffPaisa), lang)} below the official rate.`}
                </span>
              </Notice>
            )}

            {(selectedOriented || koshiFormulaPair) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {selectedOriented
                      ? `${selectedOriented.origin} → ${selectedOriented.destination}`
                      : `${koshiFormulaPair?.origin} → ${koshiFormulaPair?.destination}`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {selectedOriented
                      ? selectedOriented.reversed
                        ? ne
                          ? 'उल्टो दिशामा मिलाइएको (उही आधिकारिक भाडा)'
                          : 'Direction reversed to match your origin (same official fare)'
                        : selectedOriented.route
                      : ne
                        ? `कोशी ${KOSHI_EFFECTIVE_BS} प्रति कि.मि. सूत्र (${koshiFormulaPair?.terrain === 'HILLY' ? 'पहाडी' : 'तराई/स्थानीय'})`
                        : `Koshi ${KOSHI_EFFECTIVE_BS} statutory per-km rate (${koshiFormulaPair?.terrain === 'HILLY' ? 'Hilly' : 'Local / Terai'})`}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectedOriented && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setManualReverse((prev) => !prev)}
                    >
                      <ArrowLeftRight />
                      {ne ? 'दिशा साट्नुहोस्' : 'Swap'}
                    </Button>
                  )}
                  {canCheckRoadDistance && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={roadBusy}
                      onClick={() => void checkRoadDistance()}
                    >
                      <RouteIcon />
                      {ne ? 'सडक दूरी' : 'Road distance'}
                    </Button>
                  )}
                </div>
              </div>
            )}

            {roadCheck && (
              <Notice tone="info">
                {ne ? 'लाइभ सडक दूरी:' : 'Live road distance:'}{' '}
                <span className="font-semibold tabular-nums">
                  {formatDistance(roadCheck.distanceMetres, lang)}
                </span>
                {formatDuration(roadCheck.durationSeconds, lang) && (
                  <> ({formatDuration(roadCheck.durationSeconds, lang)})</>
                )}
                {' · '}
                {roadCheck.source === 'OSRM'
                  ? 'OSRM'
                  : roadCheck.source === 'CACHE'
                    ? ne
                      ? 'सर्भर क्यास'
                      : 'Cached'
                    : ne
                      ? 'अनुमान'
                      : 'Estimate'}
              </Notice>
            )}

            <dl className="divide-y text-sm">
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">{ne ? 'नियम स्रोत' : 'Pricing rule'}</dt>
                <dd className="text-right font-medium">{modeLabel(activeQuote.mode)}</dd>
              </div>
              {selectedOriented && (
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-muted-foreground">{ne ? 'रुट विवरण' : 'Route details'}</dt>
                  <dd className="text-right font-medium">{selectedOriented.route}</dd>
                </div>
              )}
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">{ne ? 'साधारण पूरा भाडा' : 'Full regular fare'}</dt>
                <dd className="font-semibold tabular-nums">
                  {formatMoney(activeQuote.regularFarePaisa, lang)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">
                  {ne ? 'छुट दर' : 'Tier discount'} ({activeQuote.tier})
                </dt>
                <dd className="tabular-nums">
                  {formatNumber(TIER_DISCOUNT_PERCENT[activeQuote.tier], lang)}%
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">{ne ? 'वर्ग गुणा दर' : 'Class multiplier'}</dt>
                <dd className="tabular-nums">
                  {formatNumber(activeQuote.classMultiplierPercent, lang)}%
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">
                  {ne ? 'कोशी स्थानीय (०–३५ कि.मि.)' : 'Koshi local (0–35 km)'}
                </dt>
                <dd className="text-right tabular-nums">
                  {ne ? 'रु ३.७१२०/कि.मि.' : 'Rs 3.7120/km'}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">{ne ? 'अन्तिम अद्यावधिक' : 'Last fetched'}</dt>
                <dd className="text-right">
                  {formatTimestamp(serverQuote?.fetchedAt ?? rates.fetchedAt, lang)}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted-foreground">{ne ? 'चेकसम' : 'Dataset checksum'}</dt>
                <dd className="font-mono text-xs">{serverQuote?.checksum ?? rates.checksum}</dd>
              </div>
            </dl>

            <div className="space-y-2 rounded-xl bg-muted p-4 text-xs text-muted-foreground">
              {rates.effectiveNotice && <p className="text-foreground">{rates.effectiveNotice.title}</p>}
              {rates.koshiNotice && <p className="text-foreground">{rates.koshiNotice.title}</p>}
              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href={rates.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4"
                >
                  <ExternalLink className="size-3.5" />
                  {ne ? 'संघीय DoTM पेज' : 'Federal DoTM'}
                </a>
                {rates.effectiveNotice?.pdfUrl && (
                  <a
                    href={rates.effectiveNotice.pdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4"
                  >
                    <FileText className="size-3.5" />
                    {ne ? 'DoTM PDF' : 'DoTM PDF'}
                  </a>
                )}
                {rates.koshiNotice && (
                  <a
                    href={rates.koshiNotice.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4"
                  >
                    <ExternalLink className="size-3.5" />
                    {ne ? 'कोशी सूचना' : 'Koshi notice'}
                  </a>
                )}
                {rates.koshiNotice?.pdfUrl && (
                  <a
                    href={rates.koshiNotice.pdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4"
                  >
                    <FileText className="size-3.5" />
                    {ne ? 'कोशी PDF' : 'Koshi PDF'}
                  </a>
                )}
              </div>
              <p>
                {ne
                  ? 'संघीय DoTM ले अन्तरप्रदेश रुट मात्र राख्छ। कोशी प्रदेशका भित्री रुट (२०८३।०३।२३) यहाँ थपिएका छन्। स्थान र सडक दूरी डेटा: © OpenStreetMap contributors।'
                  : 'Federal DoTM covers inter-province routes only. Koshi Province intra-province routes (2083/03/23) are merged here. Location and road data: © OpenStreetMap contributors.'}
              </p>
            </div>
          </div>
        </Panel>
      </div>

      <Panel
        title={ne ? 'आधिकारिक भाडादर तालिका' : 'Official rate directory'}
        hint={
          effectiveOriginCity
            ? ne
              ? `${effectiveOriginCity} बाट सुरु हुने रुटहरू माथि देखाइएको छ। जाँच्न कुनै पनि रुटमा क्लिक गर्नुहोस्।`
              : `Routes starting from ${effectiveOriginCity} are placed first and oriented outward. Click any row to check.`
            : ne
              ? 'भाडा जाँच्न कुनै पनि यात्रु रुटमा क्लिक गर्नुहोस्।'
              : 'Click any passenger route to load it into the checker above.'
        }
        actions={
          <Segmented
            label={ne ? 'तालिका छान्नुहोस्' : 'Rate table'}
            options={
              ne
                ? ([
                    ['ALL', `सबै (${formatNumber(combinedPassengerRoutes.length, lang)})`],
                    ['KOSHI', `कोशी (${formatNumber(koshiRoutes.length, lang)})`],
                    ['DOTM', `DoTM (${formatNumber(rates.passengerRoutes.length, lang)})`],
                    ['CARGO', `मालवाहक (${formatNumber(rates.cargoRoutes.length, lang)})`],
                  ] as const)
                : ([
                    ['ALL', `All (${combinedPassengerRoutes.length})`],
                    ['KOSHI', `Koshi (${koshiRoutes.length})`],
                    ['DOTM', `DoTM (${rates.passengerRoutes.length})`],
                    ['CARGO', `Cargo (${rates.cargoRoutes.length})`],
                  ] as const)
            }
            value={tableTab}
            onChange={(value) => {
              setTableTab(value);
              setVisibleRows(INITIAL_TABLE_LIMIT);
            }}
          />
        }
      >
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setVisibleRows(INITIAL_TABLE_LIMIT);
              }}
              placeholder={
                ne
                  ? 'सहर वा रुट खोज्नुहोस् (जस्तै: Biratnagar, Itahari, Dharan)'
                  : 'Search city or route (e.g. Biratnagar, Itahari, Dharan)'
              }
              className="pl-9"
            />
          </div>

          {tableTab !== 'CARGO' ? (
            filteredPassengerRoutes.length === 0 ? (
              <Empty>{ne ? 'मिल्ने यात्रु रुट भेटिएन।' : 'No matching passenger routes found.'}</Empty>
            ) : (
              <>
                <Table
                  head={
                    ne
                      ? ['सुरु (Origin)', 'गन्तव्य', 'स्रोत', 'दूरी', 'साधारण', 'डिलक्स', 'अघिल्लो']
                      : ['Origin (From)', 'Destination (To)', 'Source', 'Distance', 'Normal', 'Deluxe', 'Previous']
                  }
                >
                  {filteredPassengerRoutes.slice(0, visibleRows).map((item) => (
                    <tr
                      key={item.data.id}
                      onClick={() => selectPassengerRoute(item.data)}
                      className="cursor-pointer transition-colors hover:bg-muted/70"
                    >
                      <Cell className="font-medium">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              selectPassengerRoute(item.data);
                            }}
                            className="text-left font-medium underline-offset-4 hover:underline"
                          >
                            {item.origin}
                          </button>
                          {item.reversed && (
                            <Tag tone="info">{ne ? 'उल्ट्याइएको' : 'Reversed'}</Tag>
                          )}
                        </div>
                      </Cell>
                      <Cell>{item.destination}</Cell>
                      <Cell>
                        <Tag tone={item.source === 'KOSHI' ? 'good' : 'neutral'}>
                          {item.source === 'KOSHI' ? (ne ? 'कोशी' : 'Koshi') : 'DoTM'}
                        </Tag>
                      </Cell>
                      <Cell className="tabular-nums">
                        {formatDistance(item.data.distanceMetres, lang)}
                      </Cell>
                      <Cell className="font-semibold tabular-nums">
                        {formatMoney(item.data.normalFarePaisa, lang)}
                      </Cell>
                      <Cell className="tabular-nums">
                        {formatMoney(item.data.deluxeFarePaisa, lang)}
                      </Cell>
                      <Cell className="text-muted-foreground tabular-nums">
                        {formatMoney(item.data.oldFarePaisa, lang)}
                      </Cell>
                    </tr>
                  ))}
                </Table>
                {filteredPassengerRoutes.length > visibleRows && (
                  <div className="pt-2 text-center">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setVisibleRows((count) => count + TABLE_STEP)}
                    >
                      {ne
                        ? `थप देखाउनुहोस् (${formatNumber(filteredPassengerRoutes.length - visibleRows, lang)} बाँकी)`
                        : `Show more (${filteredPassengerRoutes.length - visibleRows} remaining)`}
                    </Button>
                  </div>
                )}
              </>
            )
          ) : filteredCargoRoutes.length === 0 ? (
            <Empty>{ne ? 'मिल्ने मालवाहक रुट भेटिएन।' : 'No matching cargo routes found.'}</Empty>
          ) : (
            <>
              <Table
                head={
                  ne
                    ? ['सुरु', 'गन्तव्य', 'तराई दूरी', 'पहाडी दूरी', 'अधिकतम भाडा']
                    : ['Origin', 'Destination', 'Terai', 'Hilly', 'Max fare']
                }
              >
                {filteredCargoRoutes.slice(0, visibleRows).map((route) => (
                  <tr key={route.id}>
                    <Cell className="font-medium">{route.origin}</Cell>
                    <Cell>{route.destination}</Cell>
                    <Cell className="tabular-nums">{formatDistance(route.teraiMetres, lang)}</Cell>
                    <Cell className="tabular-nums">{formatDistance(route.hillyMetres, lang)}</Cell>
                    <Cell className="font-semibold tabular-nums">
                      {formatMoney(route.maxFarePaisa, lang)}
                    </Cell>
                  </tr>
                ))}
              </Table>
              {filteredCargoRoutes.length > visibleRows && (
                <div className="pt-2 text-center">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setVisibleRows((count) => count + TABLE_STEP)}
                  >
                    {ne
                      ? `थप देखाउनुहोस् (${formatNumber(filteredCargoRoutes.length - visibleRows, lang)} बाँकी)`
                      : `Show more (${filteredCargoRoutes.length - visibleRows} remaining)`}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </Panel>
    </div>
  );
}
