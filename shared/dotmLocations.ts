import { straightLineMetres, type Point } from './distance.js';

export type NepalCityHub = {
  name: string;
  aliases: readonly string[];
  lat: number;
  lng: number;
};

export const NEPAL_CITY_HUBS: readonly NepalCityHub[] = [
  { name: 'Itahari', aliases: ['itahari sub-metropolitan'], lat: 26.6667, lng: 87.2833 },
  { name: 'Biratnagar', aliases: ['biratnagar metropolitan'], lat: 26.4499, lng: 87.2726 },
  { name: 'Dharan', aliases: ['dharan sub-metropolitan'], lat: 26.8144, lng: 87.2797 },
  { name: 'Rajbiraj', aliases: ['rajviraj'], lat: 26.5333, lng: 86.75 },
  { name: 'Kakadbhitta', aliases: ['kakadvitta', 'kakarbhitta', 'mechinagar'], lat: 26.648, lng: 88.1601 },
  { name: 'Birtabazar', aliases: ['birtamod', 'birtamode'], lat: 26.647, lng: 88.0014 },
  { name: 'Damak', aliases: [], lat: 26.6717, lng: 87.668 },
  { name: 'Bhadrapur', aliases: [], lat: 26.544, lng: 88.0944 },
  { name: 'Inaruwa', aliases: ['inaruwa sunsari'], lat: 26.6068, lng: 87.1478 },
  { name: 'Pathari', aliases: ['pathari shanishchare', 'shanishchare', 'sanischare'], lat: 26.6586, lng: 87.5674 },
  { name: 'Letang', aliases: [], lat: 26.7657, lng: 87.5066 },
  { name: 'Rangeli', aliases: [], lat: 26.4892, lng: 87.4639 },
  { name: 'Gauriganj', aliases: ['gaurigunj'], lat: 26.4674, lng: 87.7089 },
  { name: 'Phidim', aliases: [], lat: 27.1214, lng: 87.7931 },
  { name: 'Taplejung', aliases: [], lat: 27.35, lng: 87.6667 },
  { name: 'Terhathum', aliases: ['tehrathum', 'myanglung'], lat: 27.1268, lng: 87.5368 },
  { name: 'Basantapur', aliases: [], lat: 27.14, lng: 87.43 },
  { name: 'Ilam', aliases: [], lat: 26.9079, lng: 87.9258 },
  { name: 'Dhankuta', aliases: [], lat: 26.9833, lng: 87.3333 },
  { name: 'Gaighat', aliases: ['triyuga'], lat: 26.7917, lng: 86.6992 },
  { name: 'Katari', aliases: [], lat: 26.9649, lng: 86.3731 },
  { name: 'Siraha', aliases: [], lat: 26.6541, lng: 86.2087 },
  { name: 'Janakpur', aliases: ['janakpurdham'], lat: 26.7183, lng: 85.9065 },
  { name: 'Jaleshwar', aliases: ['jaleswor'], lat: 26.6471, lng: 85.8008 },
  { name: 'Bardibas', aliases: ['bardivas'], lat: 26.9831, lng: 85.8936 },
  { name: 'Sindhuli', aliases: ['sindhulimadhi', 'kamalamai'], lat: 27.2569, lng: 85.9713 },
  { name: 'Malangwa', aliases: [], lat: 26.8568, lng: 85.5581 },
  { name: 'Gaur', aliases: [], lat: 26.7667, lng: 85.2667 },
  { name: 'Kalaiya', aliases: [], lat: 27.0266, lng: 85.013 },
  { name: 'Birgunj', aliases: ['birganj'], lat: 27.0184, lng: 84.8734 },
  { name: 'Hetauda', aliases: [], lat: 27.4284, lng: 85.0322 },
  { name: 'Narayangadh', aliases: ['narayangarh', 'bharatpur', 'chitwan'], lat: 27.6976, lng: 84.4253 },
  { name: 'Kathmandu', aliases: ['ktm', 'lalitpur', 'patan', 'kirtipur'], lat: 27.7017, lng: 85.3206 },
  { name: 'Bhaktapur', aliases: [], lat: 27.6754, lng: 85.4321 },
  { name: 'Banepa', aliases: [], lat: 27.6298, lng: 85.5203 },
  { name: 'Dhulikhel', aliases: [], lat: 27.6183, lng: 85.5519 },
  { name: 'Pokhara', aliases: [], lat: 28.2669, lng: 83.9685 },
  { name: 'Besisahar', aliases: ['veshishahar'], lat: 28.2342, lng: 84.4128 },
  { name: 'Syangja', aliases: [], lat: 28.0106, lng: 83.7968 },
  { name: 'Walling', aliases: ['waling'], lat: 27.9833, lng: 83.7667 },
  { name: 'Baglung', aliases: ['waglung'], lat: 28.2719, lng: 83.5898 },
  { name: 'Palpa', aliases: ['tansen'], lat: 27.8667, lng: 83.55 },
  { name: 'Butwal', aliases: [], lat: 27.7006, lng: 83.4484 },
  { name: 'Bhairahawa', aliases: ['siddharthanagar', 'sunauli'], lat: 27.5, lng: 83.45 },
  { name: 'Lumbini', aliases: [], lat: 27.468, lng: 83.276 },
  { name: 'Taulihawa', aliases: ['kapilvastu'], lat: 27.5456, lng: 83.0542 },
  { name: 'Tulsipur', aliases: ['dang', 'ghorahi'], lat: 28.0932, lng: 82.2692 },
  { name: 'Nepalgunj', aliases: ['nepalganj'], lat: 28.05, lng: 81.6167 },
  { name: 'Surkhet', aliases: ['birendranagar'], lat: 28.6, lng: 81.6333 },
  { name: 'Dhangadhi', aliases: [], lat: 28.6945, lng: 80.5929 },
  { name: 'Mahendranagar', aliases: ['bhimdatta', 'gadhachowki'], lat: 28.9167, lng: 80.3333 },
  { name: 'Dadeldhura', aliases: [], lat: 29.2984, lng: 80.5806 },
];

export function normalizePlaceName(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\bsub\s*metropolitan\b|\bmetropolitan\b|\bmunicipality\b|\bcity\b|\bbazaar\b|\bbazar\b|\bchowk\b/g, ' ')
    .replace(/v/g, 'b')
    .replace(/w/g, 'b')
    .replace(/ee/g, 'i')
    .replace(/aa/g, 'a')
    .replace(/sh/g, 's')
    .replace(/z/g, 'j')
    .replace(/(.)\1+/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findCityHubByName(name: string): NepalCityHub | null {
  const needle = normalizePlaceName(name);
  if (!needle) return null;
  for (const hub of NEPAL_CITY_HUBS) {
    if (normalizePlaceName(hub.name) === needle) return hub;
    for (const alias of hub.aliases) {
      if (normalizePlaceName(alias) === needle) return hub;
    }
  }
  for (const hub of NEPAL_CITY_HUBS) {
    const hubNorm = normalizePlaceName(hub.name);
    if (needle.includes(hubNorm) || hubNorm.includes(needle)) return hub;
    for (const alias of hub.aliases) {
      const aliasNorm = normalizePlaceName(alias);
      if (needle.includes(aliasNorm) || aliasNorm.includes(needle)) return hub;
    }
  }
  return null;
}

export function placesMatch(a: string, b: string): boolean {
  const normA = normalizePlaceName(a);
  const normB = normalizePlaceName(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.includes(normB) || normB.includes(normA)) return true;
  const hubA = findCityHubByName(a);
  const hubB = findCityHubByName(b);
  return hubA !== null && hubB !== null && hubA.name === hubB.name;
}

export function findNearestNepalCity(point: Point): { city: NepalCityHub; distanceMetres: number } {
  let best = NEPAL_CITY_HUBS[0];
  let bestDistance = straightLineMetres(point, best);
  for (let i = 1; i < NEPAL_CITY_HUBS.length; i += 1) {
    const candidate = NEPAL_CITY_HUBS[i];
    const distance = straightLineMetres(point, candidate);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return { city: best, distanceMetres: Math.round(bestDistance) };
}

export function orientRouteFromOrigin<
  T extends { origin: string; destination: string; route: string },
>(
  item: T,
  userOriginCity: string | null,
  forceReverse = false,
): { origin: string; destination: string; route: string; reversed: boolean } {
  const shouldAutoReverse =
    userOriginCity !== null &&
    userOriginCity.trim() !== '' &&
    placesMatch(item.destination, userOriginCity) &&
    !placesMatch(item.origin, userOriginCity);
  const reversed = forceReverse ? !shouldAutoReverse : shouldAutoReverse;
  if (!reversed) {
    return { origin: item.origin, destination: item.destination, route: item.route, reversed: false };
  }
  const parts = item.route.split('-').map((part) => part.trim()).filter(Boolean);
  const flippedRoute = parts.length > 1 ? parts.reverse().join('-') : `${item.destination}-${item.origin}`;
  return {
    origin: item.destination,
    destination: item.origin,
    route: flippedRoute,
    reversed: true,
  };
}

export function bearingDegrees(from: Point, to: Point): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const dLng = toRad(to.lng - from.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

const CARDINALS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
const CARDINALS_NE = ['उ', 'उ.पू.', 'पू', 'द.पू.', 'द', 'द.प.', 'प', 'उ.प.'] as const;

export function cardinalDirection(degrees: number, lang: 'en' | 'ne'): string {
  const normalized = ((degrees % 360) + 360) % 360;
  const index = Math.round(normalized / 45) % 8;
  return lang === 'ne' ? CARDINALS_NE[index] : CARDINALS_EN[index];
}

export const MIN_HEADING_SPEED_MPS = 1.0;
export const MIN_BEARING_MOVE_METRES = 5;

export function resolveHeading(
  gpsHeading: number | null,
  gpsSpeedMps: number | null,
  previous: Point | null,
  current: Point,
): number | null {
  if (
    gpsHeading !== null &&
    Number.isFinite(gpsHeading) &&
    (gpsSpeedMps === null || gpsSpeedMps >= MIN_HEADING_SPEED_MPS)
  ) {
    return ((gpsHeading % 360) + 360) % 360;
  }
  if (previous !== null && straightLineMetres(previous, current) >= MIN_BEARING_MOVE_METRES) {
    return bearingDegrees(previous, current);
  }
  return null;
}
