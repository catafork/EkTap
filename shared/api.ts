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
  | 'UNKNOWN_TRIP'
  // Cards
  | 'INVALID_CARD_ID'
  | 'INVALID_TIER'
  | 'INVALID_TIER_EXPIRY'
  | 'INVALID_AMOUNT'
  | 'BALANCE_CAP_EXCEEDED'
  | 'INVALID_REASON'
  | 'CARD_HAS_HOLDER'
  | 'CARD_BLOCKED'
  | 'UNKNOWN_CARD_OR_CODE'
  | 'CARD_TAKEN'
  // Top-ups
  | 'UNKNOWN_TOP_UP'
  | 'TOP_UP_NOT_HELD'
  // Payouts
  | 'UNKNOWN_PAYOUT'
  | 'PAYOUT_FAILED'
  // Student and senior applications
  | 'INVALID_PHOTO'
  | 'PHOTOS_NOT_AVAILABLE'
  | 'ALREADY_APPLIED'
  | 'UNKNOWN_VERIFICATION'
  | 'ALREADY_DECIDED'
  | 'CARD_CHANGED_HANDS'
  // Anomalies
  | 'UNKNOWN_ANOMALY'
  | 'ANOMALY_CLOSED'
  // Lost cards
  | 'CARD_REPLACED'
  | 'UNKNOWN_REPLACEMENT'
  | 'TOO_EARLY'
  | 'BAD_SIGNATURE'
  | 'PROVIDER_NOT_AVAILABLE'
  | 'PROVIDER_UNREACHABLE'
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
  /**
   * Whether the card may go below zero, down to rules.negativeLimitPaisa. Only a
   * card that money was once put on may. Any other must hold the fare already.
   */
  canOwe: boolean;
  blocked: boolean;
  /**
   * Whether the card is linked to a passenger's account. A phone takes no ride on a
   * card that is not, and forgets one that comes to it unlinked.
   */
  linked: boolean;
  updatedAt: string;
};

/** GET /api/sync/state?since= */
export type StateResponse = {
  /** Send this back as `since` next time. */
  serverTime: string;
  bus: { id: string; plate: string; operatorName: string };
  /** The driver who signed in on this phone. */
  driver: {
    name: string;
    /** The driver's part of a fare on this bus now, after any daily fuel money. */
    driverPercent: number;
    /** Paid trips that began today in Nepal, on every phone of this driver, as the owner sees them. */
    today: { trips: number; farePaisa: number; driverPaisa: number };
  };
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
  /** Sent by the app, not used: the server works from deviceTs. */
  ts?: number;
  /** What the phone showed, in paisa. Never charged, only compared with the server's own fare. */
  fare?: number | null;
};

/** POST /api/sync/events */
export type SyncEventsRequest = { events: TapEvent[] };
export type TapStatus = 'accepted' | 'unknown_card' | 'no_open_trip' | 'rejected';
export type TapResult = { clientId: string; status: TapStatus; serverFare?: number };
export type SyncEventsResponse = { results: TapResult[]; staleClosed: number };

// ---- Trips, for admins and owners ----

export type TripRecord = {
  id: string;
  /**
   * OPEN: still riding, or the tap out has not synced yet. AUTO_CLOSED: nobody
   * tapped out, and the real tap out can still arrive and change the figures.
   */
  status: 'OPEN' | 'CLOSED' | 'AUTO_CLOSED' | 'DISPUTED';
  startedAt: string;
  endedAt: string | null;
  /** When the server charged it. Long after endedAt if the phone was offline. */
  settledAt: string | null;
  operator: { id: string; name: string };
  vehicle: { id: string; plate: string };
  driver: { id: string; name: string };
  route: { id: string; name: string };
  /** Null when nobody knows: the trip is open, or nobody tapped out. */
  distanceMetres: number | null;
  /** The money is null while the trip is open. farePaisa is 0 for a cancelled trip. */
  fullFarePaisa: number | null;
  discountPaisa: number | null;
  /** The split in force when the trip began. The driver's part is the rest of 100. */
  ownerPercent: number;
  /** How much of the fare went to the day's fuel, before the split. Part of ownerPaisa. */
  fuelPaisa: number;
  /** These three are from the ledger, with anything reversed taken off. */
  farePaisa: number | null;
  ownerPaisa: number | null;
  driverPaisa: number | null;
};

// ---- Payouts, for admins and owners ----

/** GET .../payouts, in pages, and one of them */
export type Payout = {
  id: string;
  /** The last Nepal day it covers. Rides of earlier days that were not paid yet are in it too. */
  day: string;
  payee: { type: 'OWNER' | 'DRIVER'; id: string; name: string };
  operator: { id: string; name: string };
  amountPaisa: number;
  /** FAILED: the money is owed again, and goes into the next payout. */
  status: 'PENDING' | 'SENT' | 'FAILED';
  /** Always true for now: no real money is sent. Say so wherever payouts are shown. */
  simulated: true;
  transferReference: string | null;
  failureReason: string | null;
  createdAt: string;
  sentAt: string | null;
};

/** GET .../payouts/:id/trips, in pages. The sharePaisa of them all add up to the payout. */
export type PayoutLine = {
  /** Null for a ledger entry that belongs to no trip. */
  tripId: string | null;
  startedAt: string;
  plate: string | null;
  routeName: string | null;
  distanceMetres: number | null;
  farePaisa: number | null;
  /** What this payout pays for the trip. Negative when an earlier payout paid too much for it. */
  sharePaisa: number;
};

export type RunPayoutsResponse = {
  day: string;
  simulated: true;
  /** Made by this run. */
  created: number;
  /** These three count all payouts of the day, from any run. */
  sent: number;
  failed: number;
  pending: number;
  /** Payees something went wrong for. They are tried again by the next run. */
  errors: number;
};

// ---- Admin ----

/** POST /api/admin/payouts/:id/fail */
export type MarkPayoutFailedRequest = { reason: string };

/** POST /api/admin/daily-job, and GET /api/cron/daily for the scheduler */
export type DailyJobResponse = {
  /** Each is null when that step failed. */
  closedTrips: number | null;
  topUps: CheckPendingResponse | null;
  payouts: RunPayoutsResponse | null;
  /** Balances of lost cards that were moved to their new cards. */
  movedBalances: number | null;
  /** ID photos that were still stored after their decision. */
  deletedPhotos: number | null;
  /** The names of the steps that failed. Empty when all went well. */
  failedSteps: string[];
};

/** GET /api/admin/clearing?after=&limit= */
export type ClearingResponse = {
  /** Newest settled first. A corrected trip is sent again: replace the old one by its id. */
  trips: TripRecord[];
  /** Send this back as `after` to get only what was settled since. */
  nextAfter: string;
  /** Everything up to now, whatever `after` was. */
  totals: {
    cardMoneyPaisa: number;
    /** Top-ups that were paid but did not fit on their card. See GET /api/admin/topups?review=true. */
    heldTopUpsPaisa: number;
    operators: { id: string; name: string; owedPaisa: number }[];
    drivers: { id: string; name: string; operatorId: string; owedPaisa: number }[];
  };
  /** The sum of every entry there is. Anything but 0 means something is badly wrong. */
  ledger: { sumPaisa: number; balanced: boolean };
};

/** GET /api/admin/trips/:id */
export type TripDetail = TripRecord & {
  cardUid: string;
  tier: Tier;
  groupSize: number;
  taps: {
    clientId: string;
    type: TapType;
    phoneId: string;
    odometerKm: number;
    lat: number | null;
    lng: number | null;
    tappedAt: string;
    receivedAt: string;
    /** The phone's clock could not be right, so receivedAt was used instead of tappedAt. */
    clockWrong: boolean;
    /** Uploaded after the phone was revoked. */
    needsReview: boolean;
  }[];
  ledger: {
    id: string;
    kind: 'FARE' | 'REVERSAL';
    /** For a REVERSAL, the transaction it cancels. */
    reversesId: string | null;
    createdAt: string;
    entries: {
      account: 'CARD_FLOAT' | 'OPERATOR_PAYABLE' | 'DRIVER_PAYABLE';
      /** Whose account: a card id, an operator's name or a driver's name. */
      holder: string;
      amountPaisa: number;
    }[];
  }[];
};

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
  /** Whether someone holds it. */
  linked: boolean;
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

/** POST /api/admin/cards/:uid/claim-code */
export type ClaimCodeResponse = {
  uid: string;
  /** Shown this once. Give it to the passenger. */
  code: string;
  expiresAt: string;
};

/** POST /api/admin/cards/:uid/cash-top-up */
export type CashTopUpRequest = {
  amountPaisa: number;
  /** A new UUID for each top-up. Sending the same one again adds nothing and gives the same receipt. */
  requestId: string;
};

/** GET /api/admin/topups?review=, in pages, and the answer to a cash top-up or a release */
export type AdminTopUp = TopUp & {
  /** The passenger who paid, or the admin who took the cash. */
  createdByEmail: string | null;
  /**
   * Why someone should look at it. OVER_LIMIT: paid, and held until it is
   * released. AMOUNT_DIFFERS: the provider reports another amount. UNCLEAR: the
   * provider reports something unusual. Nothing was added for the last two.
   */
  review: 'OVER_LIMIT' | 'AMOUNT_DIFFERS' | 'UNCLEAR' | null;
};

/** POST /api/admin/topups/check-pending */
export type CheckPendingResponse = {
  checked: number;
  paid: number;
  failed: number;
  /** The provider could not be reached about these. */
  notAnswered: number;
};

/** POST /api/admin/cards/:uid/replace */
export type ReplaceCardRequest = { newCardUid: string };

/** GET /api/admin/replacements, in pages, and the answer to each change of one */
export type CardReplacement = {
  id: string;
  oldUid: string;
  newUid: string;
  createdAt: string;
  /** The balance waits until then for trips that have not synced yet. */
  moveAfter: string;
  /** Null until it has moved. */
  movedAt: string | null;
  /** Everything moved so far. Below zero when the old card owed money. */
  movedPaisa: number;
};

/** GET /api/admin/verifications?status=, in pages, and the answer to each decision */
export type AdminVerification = Verification & {
  applicantEmail: string | null;
  currentTier: Tier;
};

/** GET /api/admin/verifications/:id */
export type AdminVerificationDetail = AdminVerification & {
  /** Works for 5 minutes. Null once there is a decision, as the photo is deleted then. */
  photoUrl: string | null;
};

/** POST /api/admin/verifications/:id/approve */
export type ApproveRequest = { tierExpiry: string };

/** POST /api/admin/verifications/:id/reject */
export type RejectRequest = { reason: string };

export type AnomalyKind =
  | 'CARD_IN_TWO_PLACES'
  | 'FARE_DIFFERS'
  | 'BALANCE_FAR_BELOW'
  | 'PHONE_CLOCK'
  | 'REVOKED_PHONE'
  | 'REJECTED_TAP'
  | 'RIDERS_LEFT_OPEN';
export type AnomalySeverity = 'LOW' | 'MEDIUM' | 'HIGH';

/** GET /api/admin/anomalies?status=&kind=&severity=, in pages, /anomalies/:id, and each action on one */
export type Anomaly = {
  id: string;
  kind: AnomalyKind;
  severity: AnomalySeverity;
  /** RESOLVED: the card was blocked or the phone revoked because of it. */
  status: 'OPEN' | 'DISMISSED' | 'RESOLVED';
  /** What happened, in plain words. */
  summary: string;
  /** The facts behind it. What is in here depends on the kind. */
  evidence: Record<string, unknown>;
  card: { uid: string; status: 'ACTIVE' | 'BLOCKED' } | null;
  phone: {
    id: string;
    status: 'ACTIVE' | 'REVOKED';
    plate: string;
    driverName: string;
  } | null;
  createdAt: string;
  note: string | null;
  closedAt: string | null;
  closedByEmail: string | null;
};

/** POST /api/admin/anomalies/:id/dismiss, /block-card and /revoke-phone */
export type NoteRequest = { note: string };

/** GET /api/admin/concessions?from=&to=&operatorId=&tier= */
export type ConcessionsResponse = {
  title: string;
  /** What this record is and is not. Show it with the figures. */
  note: string;
  /** Months in Nepal, like 2026-12. */
  from: string;
  to: string;
  rows: {
    month: string;
    operator: { id: string; name: string };
    tier: 'STUDENT' | 'SENIOR';
    trips: number;
    fullFarePaisa: number;
    discountPaisa: number;
    farePaisa: number;
  }[];
  totalDiscountPaisa: number;
};

/** GET /api/admin/concessions/trips, in pages, with the same filters */
export type ConcessionTrip = {
  tripId: string;
  month: string;
  operator: { id: string; name: string };
  tier: 'STUDENT' | 'SENIOR';
  startedAt: string;
  plate: string;
  routeName: string;
  /** Null for a trip with no tap-out. */
  distanceMetres: number | null;
  fullFarePaisa: number;
  discountPaisa: number;
  farePaisa: number;
};

/** GET /api/admin/audit?target=&actorId=, in pages */
export type AuditEntry = {
  id: string;
  at: string;
  /** Null for a command run on the server's own computer. */
  actor: { id: string; email: string | null } | null;
  /** ADMIN, OWNER or COMMAND. */
  role: string;
  /** Like "card.block". */
  action: string;
  /** The id of what was changed. */
  target: string;
  /** How it was before, where that is known. */
  before: unknown;
  /** What was asked for. */
  input: unknown;
};

// ---- Passenger ----

/** POST /api/wallet/verifications */
export type ApplyRequest = {
  cardUid: string;
  type: 'STUDENT' | 'SENIOR';
  /** The school or college. Not needed for SENIOR. */
  institution?: string | null;
  /** Only its last 4 characters are kept. */
  idNumber: string;
  /** A JPEG, PNG or WebP of up to 2 MB, as base64 or as a data: address. */
  photo: string;
};

/** GET /api/wallet/verifications, in pages */
export type Verification = {
  id: string;
  cardUid: string;
  type: 'STUDENT' | 'SENIOR';
  institution: string | null;
  idLast4: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectReason: string | null;
  /** When the new fare ends. Null unless approved. */
  tierExpiry: string | null;
  createdAt: string;
  decidedAt: string | null;
};

/** GET /api/wallet/cards, in pages, and each change of one */
export type WalletCard = {
  uid: string;
  tier: Tier;
  /** After this the card is charged as REGULAR. */
  tierExpiry: string;
  status: 'ACTIVE' | 'BLOCKED';
  balancePaisa: number;
  /**
   * When money last came or went. Show it with the balance: a ride on a bus that
   * is offline is taken off later, when the bus syncs. Null for a card that never
   * had any.
   */
  balanceUpdatedAt: string | null;
  /** Top-ups started and not paid yet. Not in the balance, but they count for the limit. */
  pendingTopUpsPaisa: number;
};

/** POST /api/wallet/cards. The app sends the card's id as `number`. */
export type LinkCardRequest = {
  cardUid?: string;
  number?: string;
  /** The code from an admin. Only a card that has never been used can do without. */
  code?: string;
};

/** GET /api/wallet/trips?cardUid=, in pages */
export type WalletTrip = {
  id: string;
  cardUid: string;
  status: TripRecord['status'];
  startedAt: string;
  endedAt: string | null;
  route: { id: string; name: string };
  plate: string;
  distanceMetres: number | null;
  /** The money is null while the trip is open. */
  fullFarePaisa: number | null;
  discountPaisa: number | null;
  farePaisa: number | null;
};

/**
 * GET /api/wallet: the whole wallet in one go. The passenger app reads this too,
 * so `id`, `number`, `blocked`, `cardId`, `routeName`, `operatorName` and `at`
 * have to stay, although they repeat other fields.
 */
export type WalletOverview = {
  topUpLimits: { minPaisa: number; maxPaisa: number };
  /** The ways to pay that are switched on. MOCK means the server is in demo mode. */
  providers: OnlineProvider[];
  /** `tier` is what the card is charged as now: REGULAR once a discount has run out. */
  cards: (WalletCard & { id: string; number: string; blocked: boolean })[];
  /** The latest 20. */
  trips: (WalletTrip & { cardId: string; routeName: string; operatorName: string })[];
  /** The latest 20 that were paid. */
  topUps: (TopUp & { cardId: string; at: string })[];
};

/** MOCK works only on a server started with DEMO_MODE=true. */
export type OnlineProvider = 'ESEWA' | 'KHALTI' | 'MOCK';

/** GET /api/wallet/topups, in pages, and one of them */
export type TopUp = {
  id: string;
  cardUid: string;
  amountPaisa: number;
  provider: 'CASH' | OnlineProvider;
  /** FAILED can still become PAID, when the provider confirms the payment late. */
  status: 'PENDING' | 'PAID' | 'FAILED';
  /** Paid, but the card was full. EkTap has the money and an admin will put it on the card. */
  held: boolean;
  /** What the provider calls the payment. */
  providerReference: string | null;
  /** For cash, like EK-000042. */
  receiptNumber: string | null;
  createdAt: string;
  paidAt: string | null;
};

/** POST /api/wallet/topups */
export type StartTopUpRequest = { cardUid: string; amountPaisa: number; provider: OnlineProvider };

/** Submit this as an HTML form from the browser, to leave for the provider's page. */
export type Checkout = { url: string; method: 'GET' | 'POST'; fields: Record<string, string> };

export type StartTopUpResponse = { topUp: TopUp; checkout: Checkout };

/** POST /api/wallet/topups as the passenger app sends it. Only in demo mode: no money is paid. */
export type AppTopUpRequest = { cardId: string; amountPaisa: number; requestId: string };
export type AppTopUpResponse = { balancePaisa: number };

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
  /** What the owner charges a driver a day now, without EkTap. Null when not given. */
  dailyLeasePaisa: number | null;
};

/** PUT /api/owner/vehicles/:id/lease. Null takes it away. */
export type SetLeaseRequest = { dailyLeasePaisa: number | null };

/** PUT /api/owner/vehicles/:id/demo-position: where the bus is on the website's demo map. */
export type SetDemoPositionRequest = { lat: number; lng: number; odometerMetres: number };

export type DemoPosition = SetDemoPositionRequest & { updatedAt: string };

/** GET /api/sync/demo-position: where the owner last put this phone's bus, if anywhere. */
export type DemoPositionResponse = { position: DemoPosition | null };

/** GET /api/owner/split-rules, in pages. None is ever changed or deleted. */
export type SplitRuleVersion = {
  id: string;
  operatorId: string;
  /** Null for the operator's default. */
  vehicle: { id: string; plate: string } | null;
  /** Both null: from startsAt this vehicle follows the operator's default again. */
  ownerPercent: number | null;
  driverPercent: number | null;
  /** Taken from the vehicle's first fares of each Nepal day, for the owner, before the split. */
  dailyFuelPaisa: number;
  startsAt: string;
};

/** POST /api/owner/split-rules */
export type AddSplitRuleRequest = {
  operatorId: string;
  /** Leave out for the operator's default. */
  vehicleId?: string | null;
  /** Whole numbers that add up to 100. */
  ownerPercent?: number;
  driverPercent?: number;
  /** 0 when left out. */
  dailyFuelPaisa?: number;
  /** Now when left out. Never in the past. */
  startsAt?: string;
  /** Instead of percentages: go back to the operator's default for this vehicle. */
  useOperatorDefault?: boolean;
};

type Shares = { ownerPaisa: number; driverPaisa: number };

/** One period of GET /api/owner/lease-comparison */
export type LeaseComparison = {
  days: number;
  from: string;
  to: string;
  totals: { incomePaisa: number; fuelPaisa: number; lease: Shares; ektap: Shares };
  vehicles: {
    id: string;
    plate: string;
    dailyLeasePaisa: number;
    /** Days in the period the vehicle took fares on. Everything here is about those only. */
    daysWithData: number;
    incomePaisa: number;
    /** Taken off both sides: the driver buys it under a lease, the owner with EkTap. */
    fuelPaisa: number;
    /** What each would have had under the lease. The driver's can be negative. */
    lease: Shares;
    /** What each really had, after fuel. */
    ektap: Shares;
  }[];
};

/** GET /api/owner/lease-comparison. The last 7 and 30 whole days, for vehicles with a lease. */
export type LeaseComparisonResponse = { periods: LeaseComparison[] };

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

/** Only trips that were paid for count. Money is from the ledger, less anything reversed. */
export type Figures = {
  /** All fares. The owner's and drivers' shares add up to it. */
  earningsPaisa: number;
  ownerPaisa: number;
  driverPaisa: number;
  /** What students and seniors were let off, on top of earnings. */
  discountPaisa: number;
  trips: number;
  /** Different cards. Someone who rides twice is one rider, also when those rides are on two days. */
  riders: number;
};

export type SilentPhone = {
  id: string;
  driver: { id: string; name: string };
  vehicle: { id: string; plate: string };
  /** Null when it has not synced since it was paired. */
  lastSyncAt: string | null;
  silentMinutes: number;
  /** Passengers who boarded with it and have not tapped out yet, as far as the server knows. */
  openTrips: number;
};

/** GET /api/owner/summary?from=&to= */
export type OwnerSummary = {
  from: string;
  to: string;
  totals: Figures;
  /** Every day asked for, also those without trips. */
  byDay: ({ day: string } & Figures)[];
  /** All 24 hours in Nepal, of all the days together. */
  byHour: ({ hour: number } & Figures)[];
  /** Those with trips, the highest earnings first. */
  byVehicle: ({ id: string; plate: string } & Figures)[];
  byDriver: ({ id: string; name: string } & Figures)[];
  /** As of now, whatever the dates. The longest silence first. */
  silentPhones: SilentPhone[];
};

/** GET /api/owner/briefing?date= */
export type BriefingResponse = { date: string; text: string };
