/**
 * What the API takes and returns, for the server and the browser alike.
 * docs/API.md describes each route. Types only. Money is integer paisa and
 * times are ISO 8601 strings.
 */

import type { Tier } from './cardRecord.js';
import type { FareSlab } from './fares.js';
import type { Role } from './roles.js';

export type ErrorCode =
  // Any route
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'TOO_LARGE'
  | 'SERVER_ERROR'
  // Logins
  | 'NOT_SIGNED_IN'
  | 'WRONG_ROLE'
  // Phones
  | 'NOT_PAIRED'
  | 'DEVICE_REVOKED'
  | 'UNKNOWN_CODE_OR_BUS'
  | 'TOO_MANY_TRIES'
  // Profiles
  | 'UNKNOWN_ROLE'
  | 'NO_SUCH_PROFILE'
  | 'LAST_ADMIN'
  // Operators, routes and fares
  | 'UNKNOWN_OPERATOR'
  | 'NOT_AN_OWNER'
  | 'UNKNOWN_ROUTE'
  | 'UNKNOWN_FARE_TABLE'
  | 'FARE_TABLE_IN_USE'
  | 'FARE_DATE_TAKEN'
  // Vehicles, drivers and phones
  | 'UNKNOWN_VEHICLE'
  | 'VEHICLE_RETIRED'
  | 'PLATE_TAKEN'
  | 'UNKNOWN_DRIVER'
  | 'DRIVER_DISABLED'
  | 'UNKNOWN_PHONE'
  // Cards
  | 'INVALID_CARD_ID'
  | 'INVALID_TIER'
  | 'INVALID_TIER_EXPIRY'
  | 'INVALID_AMOUNT'
  | 'BALANCE_CAP_EXCEEDED'
  | 'INVALID_REASON'
  | 'CARD_ALREADY_REGISTERED'
  | 'UNKNOWN_CARD';

/** The body of every refusal. */
export type ApiError = {
  error: ErrorCode;
  /** What went wrong, in words that can be shown to a person. */
  message: string;
};

/**
 * One page of a list. Lists take ?limit= (1 to 100, 50 when left out) and
 * ?cursor=, the nextCursor of the page before.
 */
export type Page<T> = {
  items: T[];
  /** Null on the last page. */
  nextCursor: string | null;
};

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

/** GET /api/admin/profiles?search=, in pages, and each change of one */
export type Person = {
  id: string;
  /** Null for someone who has not signed in since emails were first saved. */
  email: string | null;
  role: Role;
  createdAt: string;
};

export type OperatorStatus = 'PENDING' | 'APPROVED';

/** GET /api/admin/operators, in pages, and every change of one */
export type AdminOperator = {
  id: string;
  name: string;
  /** Drivers of a PENDING operator cannot start a shift. */
  status: OperatorStatus;
  ownerId: string | null;
  ownerEmail: string | null;
  /** The owner's share of each fare. The driver gets the rest. */
  ownerPercent: number;
};

/** POST /api/admin/operators. ownerPercent is 70 when left out. */
export type CreateOperatorRequest = { name: string; ownerPercent?: number };

/** PATCH /api/admin/operators/:id. Give one or both. */
export type EditOperatorRequest = { name?: string; ownerPercent?: number };

/** PUT /api/admin/operators/:id/owner */
export type AssignOwnerRequest = { profileId: string };

/** GET /api/admin/routes, in pages */
export type AdminRoute = { id: string; name: string; fareRegion: string };

export type RouteStopInput = {
  name: string;
  nameNe?: string | null;
  lat: number;
  lng: number;
  /** Left out or null: worked out from the positions. */
  manualKmFromStart?: number | null;
};

export type RouteStop = {
  seq: number;
  name: string;
  nameNe: string | null;
  lat: number;
  lng: number;
  /** The manual value when there is one, else the one worked out. */
  kmFromStart: number;
  manualKmFromStart: number | null;
};

/** GET /api/admin/routes/:id, and every change of a route */
export type RouteDetail = AdminRoute & { stops: RouteStop[] };

/** POST /api/admin/routes */
export type CreateRouteRequest = { name: string; fareRegion: string; stops?: RouteStopInput[] };

/** PATCH /api/admin/routes/:id. Give one or both. */
export type EditRouteRequest = { name?: string; fareRegion?: string };

/** PUT /api/admin/routes/:id/stops. The whole list, in order. */
export type ReplaceStopsRequest = { stops: RouteStopInput[] };

/** GET /api/admin/fare-tables, in pages, and every change of one */
export type AdminFareTable = {
  id: string;
  region: string;
  effectiveFrom: string;
  /** Once true, the table can never be changed. */
  started: boolean;
  slabs: readonly FareSlab[];
  aboveTopSlabPaisa: number;
};

/** PUT /api/admin/fare-tables/:id */
export type EditFareTableRequest = { slabs: FareSlab[]; aboveTopSlabPaisa: number };

/** POST /api/admin/fare-tables */
export type CreateFareTableRequest = EditFareTableRequest & {
  region: string;
  effectiveFrom: string;
};

/** GET /api/admin/cards?search=, in pages, and each view or change of one */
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

/** GET /api/admin/cards/unknown, in pages */
export type UnknownCard = {
  uid: string;
  timesSeen: number;
  firstSeenAt: string;
  lastSeenAt: string;
};

// ---- Owner ----

/** GET /api/owner/operators, in pages */
export type OwnerOperator = {
  id: string;
  name: string;
  status: OperatorStatus;
  ownerPercent: number;
};

/** GET /api/owner/routes, in pages */
export type OwnerRoute = { id: string; name: string };

export type VehicleKind = 'TEMPO' | 'BUS';

/** GET /api/owner/vehicles, in pages, and every change of one */
export type OwnerVehicle = {
  id: string;
  operatorId: string;
  plate: string;
  kind: VehicleKind;
  routeId: string;
  routeName: string;
  status: 'ACTIVE' | 'RETIRED';
};

/** POST /api/owner/vehicles */
export type AddVehicleRequest = {
  operatorId: string;
  plate: string;
  kind: VehicleKind;
  routeId: string;
};

/** PATCH /api/owner/vehicles/:id. Give one or both. */
export type EditVehicleRequest = { plate?: string; routeId?: string };

/** GET /api/owner/drivers, in pages, and every change of one */
export type OwnerDriver = {
  id: string;
  operatorId: string;
  name: string;
  /** What the driver types into the app at the start of each shift. */
  code: string;
  status: 'ACTIVE' | 'DISABLED';
};

/** POST /api/owner/drivers */
export type AddDriverRequest = { operatorId: string; name: string };

/** GET /api/owner/phones, in pages, and the answer when one is revoked */
export type OwnerPhone = {
  id: string;
  driver: { id: string; name: string };
  vehicle: { id: string; plate: string };
  status: 'ACTIVE' | 'REVOKED';
  pairedAt: string;
  /** Null until the first sync. */
  lastSyncAt: string | null;
  revokedAt: string | null;
};
