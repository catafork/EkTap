/**
 * What the API takes and returns, for the server and the browser alike.
 * docs/API.md describes each route. Types only. Money is integer paisa and
 * times are ISO 8601 strings.
 */

import type { Tier } from './cardRecord.js';
import type { FareSlab } from './fares.js';
import type { Role } from './roles.js';

export type ErrorCode =
  // Logins
  | 'NOT_SIGNED_IN'
  | 'WRONG_ROLE'
  // Phones
  | 'NOT_PAIRED'
  | 'DEVICE_REVOKED'
  | 'UNKNOWN_CODE_OR_BUS'
  | 'TOO_MANY_TRIES'
  | 'BAD_REQUEST'
  // Profiles
  | 'UNKNOWN_ROLE'
  | 'NO_SUCH_PROFILE'
  // Cards
  | 'UNKNOWN_CARD'
  | CardErrorCode;

export type CardErrorCode =
  | 'INVALID_CARD_ID'
  | 'INVALID_TIER'
  | 'INVALID_TIER_EXPIRY'
  | 'INVALID_AMOUNT'
  | 'BALANCE_CAP_EXCEEDED'
  | 'INVALID_REASON'
  | 'INVALID_PAGE'
  | 'CARD_ALREADY_REGISTERED'
  | 'UNKNOWN_CARD';

/** The body of every refusal. */
export type ApiError = { error: ErrorCode };

// ---- Anyone ----

/** GET /api/health */
export type HealthResponse = { ok: true; time: string };

// ---- Any login ----

/** GET /api/me */
export type MeResponse = { id: string; role: Role };

// ---- Conductor phones ----

/** GET /api/auth/buses?code= */
export type BusesResponse = {
  id: string;
  plate: string;
  routeName: string;
  operatorName: string;
}[];

/** POST /api/auth/device */
export type PairDeviceRequest = { code: string; busId: string; conductorName: string };
export type PairDeviceResponse = {
  token: string;
  deviceId: string;
  bus: { id: string; plate: string; routeName: string };
};

/** GET /api/sync/card/:uid, and each card in GET /api/sync/state */
export type PhoneCard = {
  uid: string;
  passengerType: Lowercase<Tier>;
  /** Always null: no card carries a name. */
  passengerName: null;
  balancePaisa: number;
  blocked: boolean;
  updatedAt: string;
};

/** GET /api/sync/state?since= */
export type StateResponse = {
  /** Send this back as `since` next time. */
  serverTime: string;
  bus: { id: string; plate: string; operatorName: string };
  route: {
    id: string;
    name: string;
    stops: {
      id: string;
      seq: number;
      name: string;
      nameNe: string | null;
      lat: number;
      lng: number;
      kmFromStart: number;
    }[];
  };
  fareTable: { slabs: FareSlab[]; studentDiscountPct: number; seniorDiscountPct: number };
  rules: { negativeLimitPaisa: number; offlineRideCapPerDay: number; debounceSeconds: number };
  cards: PhoneCard[];
};

export type TapType = 'ON' | 'OFF' | 'END' | 'CANCEL';

export type TapEvent = {
  /** The phone's own UUID for the tap. The same one is applied at most once. */
  clientId: string;
  type: TapType;
  cardUid: string;
  /** The phone's id for the bus run. */
  tripClientId: string;
  odometerKm: number;
  lat?: number | null;
  lng?: number | null;
  /** When the phone's clock says the tap was made. */
  deviceTs: string;
  /** Sent by the app, not used: the server works from deviceTs and its own fares. */
  ts?: number;
  fare?: number | null;
};

/** POST /api/sync/events */
export type SyncEventsRequest = { events: TapEvent[] };
export type TapStatus = 'accepted' | 'unknown_card' | 'no_open_trip' | 'rejected';
export type TapResult = { clientId: string; status: TapStatus; serverFare?: number };
export type SyncEventsResponse = { results: TapResult[]; staleClosed: number };

// ---- Admin ----

/** POST /api/admin/close-forgotten-trips */
export type CloseForgottenTripsResponse = { closed: number };

/** PATCH /api/admin/profiles/:id */
export type ChangeRoleRequest = { role: Role };
export type ProfileResponse = { id: string; role: Role };

/** GET and every change of /api/admin/cards/:uid */
export type AdminCard = {
  uid: string;
  tier: Tier;
  /** After this the card is charged as REGULAR. */
  tierExpiry: string;
  balancePaisa: number;
  status: 'ACTIVE' | 'BLOCKED';
  /** Why the card was last blocked or unblocked. Null when it never was. */
  statusReason: string | null;
  updatedAt: string;
};

/** GET /api/admin/cards?search=&page= */
export type CardsResponse = { cards: AdminCard[]; page: number; pageSize: number; total: number };

/** POST /api/admin/cards */
export type RegisterCardRequest = {
  /** Colons and lowercase are fine. */
  uid: string;
  tier: Tier;
  /** One year from now when left out. */
  tierExpiry?: string;
  /** Taken in cash. */
  openingBalancePaisa: number;
};

/** PATCH /api/admin/cards/:uid/tier */
export type ChangeTierRequest = {
  tier: Tier;
  /** One year from now when left out. */
  tierExpiry?: string;
};

/** POST /api/admin/cards/:uid/block and /unblock */
export type ChangeCardStatusRequest = { reason: string };

/** GET /api/admin/cards/unknown */
export type UnknownCardsResponse = {
  cards: { uid: string; timesSeen: number; firstSeenAt: string; lastSeenAt: string }[];
};
