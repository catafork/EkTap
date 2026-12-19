# API

Every route the server has. The TypeScript types of each input and output are
in `shared/api.ts`, and the server uses the same ones:

```ts
import type { CardsResponse } from '../../shared/api';
```

- All paths start with `/api`. Bodies are JSON, sent with
  `Content-Type: application/json`.
- Money is integer **paisa**: Rs 24 is `2400`.
- Times are ISO 8601 in UTC: `2026-12-19T10:00:00.000Z`.
- Card ids are uppercase hex: `04A22B1C5D8001`. Where a route takes one,
  colons, spaces, dashes and lowercase are fine too.

## Logins

| Who | `Authorization` header |
| --- | --- |
| Website user | `Bearer <Supabase access token>` |
| Conductor phone | `Bearer <token from POST /api/auth/device>` |

A website user has one role: `PASSENGER`, `OWNER` or `ADMIN`.
`/api/wallet/*` is for passengers, `/api/owner/*` for owners and
`/api/admin/*` for admins. There are no wallet or owner routes yet.

## Errors

A refusal has a status code and this body (`ApiError`):

```json
{ "error": "WRONG_ROLE" }
```

Every website route except health can answer:

| Status | `error` | Meaning |
| --- | --- | --- |
| 401 | `NOT_SIGNED_IN` | No token, or an expired one |
| 403 | `WRONG_ROLE` | Signed in, but not with the role this route needs |

Every `/api/sync` route can answer:

| Status | `error` | Meaning |
| --- | --- | --- |
| 401 | `NOT_PAIRED` | The token does not belong to any phone |
| 403 | `DEVICE_REVOKED` | The phone was revoked. See the note under each route. |

Three answers come from the framework and have **no JSON body**, so check the
status before reading one: 400 for a body that is not JSON, 404 for a path that
does not exist, and 500 when something broke on the server.

---

## Anyone

### GET /api/health

Is the server up?

- **Output:** `HealthResponse`
- **Errors:** none

```json
{ "ok": true, "time": "2026-12-19T10:00:00.000Z" }
```

## Any website user

### GET /api/me

Who is signed in. A new user becomes a `PASSENGER` the first time this, or any
other website route, is called.

- **Role:** any
- **Output:** `MeResponse`
- **Errors:** `NOT_SIGNED_IN`

```json
{ "id": "5e0c8a2e-6f0b-4c39-9d8e-0d3f7a1b2c4d", "role": "PASSENGER" }
```

---

## Conductor phones: sign-in

These two take no token. An IP address that sends 10 wrong codes within 15
minutes is refused until the 15 minutes are over, even with a right code. Right
codes are never counted.

### GET /api/auth/buses

The vehicles a driver may work on: all those of the driver's operator.

- **Role:** none
- **Input:** `?code=` the driver's sign-in code, in any case
- **Output:** `BusesResponse`. An empty list when the code is wrong.
- **Errors:** 429 `TOO_MANY_TRIES`

`GET /api/auth/buses?code=DEMO01`

```json
[
  {
    "id": "DEMO-BUS-1",
    "plate": "DEMO Kha 2001",
    "routeName": "Demo route 1",
    "operatorName": "Koshi Fleet"
  }
]
```

Show `plate` to people. Send `id` back as `busId`.

### POST /api/auth/device

Start a shift: pair this phone with a vehicle. The same code works for every
shift, and each shift gets a new token. Wages go to the driver whose code it is.
`conductorName` is only kept as a note.

- **Role:** none
- **Input:** `PairDeviceRequest`
- **Output:** `PairDeviceResponse`
- **Errors:** 400 `BAD_REQUEST` (a field is missing or empty), 401
  `UNKNOWN_CODE_OR_BUS`, 429 `TOO_MANY_TRIES`

```json
{ "code": "DEMO01", "busId": "DEMO-BUS-1", "conductorName": "Ram" }
```

```json
{
  "token": "pY3v...43 characters",
  "deviceId": "kq0Zr3T1x8uWm5nB7cVd2A",
  "bus": { "id": "DEMO-BUS-1", "plate": "DEMO Kha 2001", "routeName": "Demo route 1" }
}
```

The token is shown once. The server stores only its hash.

## Conductor phones: sync

### GET /api/sync/state

Everything a phone needs to take fares offline.

- **Role:** paired phone
- **Input:** `?since=` the `serverTime` of the last answer. Leave it out the
  first time to get every card.
- **Output:** `StateResponse`. With `since`, `cards` holds only those whose
  balance, tier or status changed, looking back one extra minute. The rest is
  always complete.
- **Errors:** 401 `NOT_PAIRED`, 403 `DEVICE_REVOKED` from the moment the phone is
  revoked

`GET /api/sync/state?since=2026-12-19T09:45:00.000Z`

```json
{
  "serverTime": "2026-12-19T10:00:00.000Z",
  "bus": { "id": "DEMO-BUS-1", "plate": "DEMO Kha 2001", "operatorName": "Koshi Fleet" },
  "route": {
    "id": "DEMO-R1",
    "name": "Demo route 1",
    "stops": [
      {
        "id": "DEMO-R1-1",
        "seq": 1,
        "name": "Kalanki",
        "nameNe": "कलंकी",
        "lat": 27.6934,
        "lng": 85.2811,
        "kmFromStart": 0
      }
    ]
  },
  "fareTable": {
    "slabs": [
      { "upToKm": 5, "farePaisa": 2400 },
      { "upToKm": 1000000, "farePaisa": 5000 }
    ],
    "studentDiscountPct": 45,
    "seniorDiscountPct": 50
  },
  "rules": { "negativeLimitPaisa": 5000, "offlineRideCapPerDay": 4, "debounceSeconds": 5 },
  "cards": [
    {
      "uid": "04DE000000000001",
      "passengerType": "regular",
      "passengerName": null,
      "balancePaisa": 20000,
      "blocked": false,
      "updatedAt": "2026-12-19T09:58:12.000Z"
    }
  ]
}
```

### GET /api/sync/card/:uid

One card, for a card the phone has not seen before. When the card is not
registered its id is saved, and an admin finds it with
`GET /api/admin/cards/unknown`.

- **Role:** paired phone
- **Input:** the card id in the path
- **Output:** `PhoneCard`, as in `cards` above
- **Errors:** 404 `UNKNOWN_CARD`, 401 `NOT_PAIRED`, 409 `DEVICE_REVOKED` for 24
  hours after the phone is revoked, then 403 `DEVICE_REVOKED`

It is 409 at first because the app stops uploading after any 403, and during
those 24 hours it may still have taps to upload.

`GET /api/sync/card/04DE000000000001`

```json
{
  "uid": "04DE000000000001",
  "passengerType": "regular",
  "passengerName": null,
  "balancePaisa": 20000,
  "blocked": false,
  "updatedAt": "2026-12-19T09:58:12.000Z"
}
```

### POST /api/sync/events

Upload taps, at most 500 at a time. Send them as often as needed: each
`clientId` is applied once, and a repeat gets its first answer again.

- **Role:** paired phone
- **Input:** `SyncEventsRequest`. `type` is `ON` (tap in), `OFF` (tap out),
  `END` (closed by End trip) or `CANCEL` (closed free of charge).
- **Output:** `SyncEventsResponse`: one result for each tap, not always in the
  order sent. Match them by `clientId`.
- **Errors:** 400 `BAD_REQUEST` (no `events` list, or over 500), 401
  `NOT_PAIRED`, 403 `DEVICE_REVOKED` once the phone has been revoked for 24 hours

For the first 24 hours after a phone is revoked, taps made before that moment
are accepted and marked for review. Later ones are `rejected`.

| `status` | Meaning |
| --- | --- |
| `accepted` | Applied. A tap out has `serverFare`, what the card was really charged. |
| `unknown_card` | No such card. Nothing charged. |
| `no_open_trip` | A tap out with no trip to close. Nothing charged. |
| `rejected` | Unusable. Saved for a person to look at. Do not send it again. |

`staleClosed` counts trips closed because the same card boarded twice.

```json
{
  "events": [
    {
      "clientId": "0b8f6a52-3f0e-4a57-9a55-1c5b7f1f2d11",
      "type": "ON",
      "cardUid": "04DE000000000001",
      "tripClientId": "7c1d2e3f-0000-4000-8000-000000000001",
      "odometerKm": 12.4,
      "lat": 27.6934,
      "lng": 85.2811,
      "deviceTs": "2026-12-19T09:30:00.000Z"
    },
    {
      "clientId": "f3a1c7de-90f4-4b5e-8c0f-5d2a6b7c8e22",
      "type": "OFF",
      "cardUid": "04DE000000000001",
      "tripClientId": "7c1d2e3f-0000-4000-8000-000000000001",
      "odometerKm": 16.4,
      "lat": 27.6689,
      "lng": 85.333,
      "deviceTs": "2026-12-19T09:55:00.000Z"
    }
  ]
}
```

```json
{
  "results": [
    { "clientId": "0b8f6a52-3f0e-4a57-9a55-1c5b7f1f2d11", "status": "accepted" },
    {
      "clientId": "f3a1c7de-90f4-4b5e-8c0f-5d2a6b7c8e22",
      "status": "accepted",
      "serverFare": 2400
    }
  ],
  "staleClosed": 0
}
```

---

## Admin: cards

All of these need the role `ADMIN`, and can answer `NOT_SIGNED_IN` and
`WRONG_ROLE`. Those that take a card id can answer 400 `INVALID_CARD_ID`.

### GET /api/admin/cards

Registered cards in id order, 50 to a page.

- **Role:** `ADMIN`
- **Input:** `?search=` any part of a card id, `?page=` from 1. Both optional.
- **Output:** `CardsResponse`. `total` counts every match, not just this page.
- **Errors:** 400 `INVALID_PAGE`

`GET /api/admin/cards?search=2b1c&page=1`

```json
{
  "cards": [
    {
      "uid": "04A22B1C5D8001",
      "tier": "STUDENT",
      "tierExpiry": "2027-12-19T10:00:00.000Z",
      "balancePaisa": 10000,
      "status": "ACTIVE",
      "statusReason": null,
      "updatedAt": "2026-12-19T10:00:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 50,
  "total": 1
}
```

### POST /api/admin/cards

Register a card. The opening balance is taken in cash. The card and its ledger
entry are saved together or not at all.

- **Role:** `ADMIN`
- **Input:** `RegisterCardRequest`. `tier` is `REGULAR`, `STUDENT`, `SENIOR` or
  `TOURIST`. `tierExpiry` is a full timestamp in the future; left out, it is one
  year from now. `openingBalancePaisa` is 0 to 200000.
- **Output:** 201 with an `AdminCard`
- **Errors:** 409 `CARD_ALREADY_REGISTERED`; 400 `INVALID_CARD_ID`,
  `INVALID_TIER`, `INVALID_TIER_EXPIRY`, `INVALID_AMOUNT`,
  `BALANCE_CAP_EXCEEDED`

```json
{
  "uid": "04:a2:2b:1c:5d:80:01",
  "tier": "STUDENT",
  "tierExpiry": "2027-12-19T10:00:00.000Z",
  "openingBalancePaisa": 10000
}
```

```json
{
  "uid": "04A22B1C5D8001",
  "tier": "STUDENT",
  "tierExpiry": "2027-12-19T10:00:00.000Z",
  "balancePaisa": 10000,
  "status": "ACTIVE",
  "statusReason": null,
  "updatedAt": "2026-12-19T10:00:00.000Z"
}
```

### GET /api/admin/cards/unknown

The 50 unregistered cards that phones asked about last, newest first. A card
leaves the list when it is registered.

- **Role:** `ADMIN`
- **Output:** `UnknownCardsResponse`
- **Errors:** only the login ones

```json
{
  "cards": [
    {
      "uid": "04A22B1C5D8001",
      "timesSeen": 2,
      "firstSeenAt": "2026-12-19T09:40:00.000Z",
      "lastSeenAt": "2026-12-19T09:52:00.000Z"
    }
  ]
}
```

### GET /api/admin/cards/:uid

One card.

- **Role:** `ADMIN`
- **Output:** `AdminCard`
- **Errors:** 404 `UNKNOWN_CARD`, 400 `INVALID_CARD_ID`

`GET /api/admin/cards/04A22B1C5D8001` answers with the card shown under
`POST /api/admin/cards`.

### PATCH /api/admin/cards/:uid/tier

Change a card's tier. A trip already under way keeps the tier it began with.

- **Role:** `ADMIN`
- **Input:** `ChangeTierRequest`. `tierExpiry` works as it does when registering.
- **Output:** the changed `AdminCard`
- **Errors:** 404 `UNKNOWN_CARD`; 400 `INVALID_CARD_ID`, `INVALID_TIER`,
  `INVALID_TIER_EXPIRY`

```json
{ "tier": "SENIOR", "tierExpiry": "2030-01-01T00:00:00.000Z" }
```

### POST /api/admin/cards/:uid/block

Block a card. Phones refuse it after their next sync.

- **Role:** `ADMIN`
- **Input:** `ChangeCardStatusRequest`. The reason is 1 to 200 characters.
- **Output:** the changed `AdminCard`, with the reason in `statusReason`
- **Errors:** 404 `UNKNOWN_CARD`; 400 `INVALID_CARD_ID`, `INVALID_REASON`

```json
{ "reason": "Reported lost" }
```

### POST /api/admin/cards/:uid/unblock

Make a blocked card work again. Input, output and errors are the same as for
`block`. The new reason replaces the old one.

- **Role:** `ADMIN`

```json
{ "reason": "Found again" }
```

## Admin: everything else

### POST /api/admin/close-forgotten-trips

Close every trip open for over 12 hours, at the top fare for the passenger's
tier. If the real tap out is uploaded later, the charge is corrected.

- **Role:** `ADMIN`
- **Input:** none
- **Output:** `CloseForgottenTripsResponse`
- **Errors:** only the login ones

```json
{ "closed": 3 }
```

### PATCH /api/admin/profiles/:id

Change a user's role. The user must have signed in at least once.

- **Role:** `ADMIN`
- **Input:** `ChangeRoleRequest`, and the user's Supabase id in the path
- **Output:** `ProfileResponse`
- **Errors:** 400 `UNKNOWN_ROLE`, 404 `NO_SUCH_PROFILE`

```json
{ "role": "OWNER" }
```

```json
{ "id": "5e0c8a2e-6f0b-4c39-9d8e-0d3f7a1b2c4d", "role": "OWNER" }
```
