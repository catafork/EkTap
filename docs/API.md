# API

Every route the server has. The TypeScript types of each input and output are
in `shared/api.ts`, and the server uses the same ones:

```ts
import type { AdminCard, Page } from '../../shared/api';
```

- All paths start with `/api`. Bodies are JSON, sent with
  `Content-Type: application/json`.
- Money is integer **paisa**: Rs 24 is `2400`.
- Times are ISO 8601 in UTC: `2026-12-19T10:00:00.000Z`.
- Days, like `2026-12-19`, are days in Nepal: from midnight to midnight there,
  which is 18:15 UTC. `shared/nepalTime.ts` converts between the two.
- Card ids are uppercase hex: `04A22B1C5D8001`. Where a route takes one,
  colons, spaces, dashes and lowercase are fine too.

## Logins

| Who | `Authorization` header |
| --- | --- |
| Website user | `Bearer <Supabase access token>` |
| Conductor phone | `Bearer <token from POST /api/auth/device>` |

A website user has one role: `PASSENGER`, `OWNER` or `ADMIN`.
`/api/wallet/*` is for passengers, `/api/owner/*` for owners and
`/api/admin/*` for admins.

## Errors

Every refusal has a status code and this body (`ApiError`). Use `error` in code.
`message` is plain English and can be shown to a person.

```json
{ "error": "PLATE_TAKEN", "message": "You already have a vehicle with the plate Ko 1 Kha 4567." }
```

Any route can answer:

| Status | `error` | Meaning |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Something sent is missing or wrong. `message` says what. |
| 404 | `NOT_FOUND` | There is no route at this address |
| 413 | `TOO_LARGE` | The body is over 100 KB, or over 3 MB when applying for a student or senior fare |
| 500 | `SERVER_ERROR` | Something broke on the server. Trying again may work. |

Every website route except health can also answer:

| Status | `error` | Meaning |
| --- | --- | --- |
| 401 | `NOT_SIGNED_IN` | No token, or an expired one |
| 403 | `WRONG_ROLE` | Signed in, but not with the role this route needs |

The errors listed under each route are on top of these.

Every `/api/sync` route can answer:

| Status | `error` | Meaning |
| --- | --- | --- |
| 401 | `NOT_PAIRED` | The token does not belong to any phone |
| 403 | `DEVICE_REVOKED` | The phone was revoked. See the note under each route. |

## Lists

Every list under `/api/admin`, `/api/owner` and `/api/wallet` comes in pages (`Page<T>`), except
the trips in `GET /api/admin/clearing`:

- `?limit=` is how many to send: 1 to 100, or 50 when left out.
- `nextCursor` is `null` on the last page. Otherwise send it back as `?cursor=`
  to get the next one. Do not build or change a cursor yourself.

```json
{ "items": [], "nextCursor": "WyIwNEEyMkIxQzVEODAwMSJd" }
```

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
- **Output:** `BusesResponse`. An empty list when the code is wrong, the driver is
  disabled or the operator is not approved. Retired vehicles are left out.
- **Errors:** 429 `TOO_MANY_TRIES`

`GET /api/auth/buses?code=DEMO01`

```json
[
  {
    "id": "DEMO-BUS-1",
    "plate": "Ba 0 Kha 2001",
    "routeName": "Kalanki to Ratnapark",
    "operatorName": "Ring Road Fleet"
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
- **Errors:** 401 `UNKNOWN_CODE_OR_BUS`, 429 `TOO_MANY_TRIES`

```json
{ "code": "DEMO01", "busId": "DEMO-BUS-1", "conductorName": "Ram" }
```

```json
{
  "token": "pY3v...43 characters",
  "deviceId": "kq0Zr3T1x8uWm5nB7cVd2A",
  "bus": { "id": "DEMO-BUS-1", "plate": "Ba 0 Kha 2001", "routeName": "Kalanki to Ratnapark" }
}
```

The token is shown once. The server stores only its hash.

## Conductor phones: sync

### GET /api/sync/demo-position

Where the bus's owner last put it on the website's live demo map, or `null`.
Only a phone in demo mode asks for it; without it, taking fares never needs it.

- **Auth:** the phone's token
- **Output:** `DemoPositionResponse`

```json
{ "position": { "lat": 27.6845, "lng": 85.2966, "odometerMetres": 1830, "updatedAt": "2026-12-20T03:10:00.000Z" } }
```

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
  "bus": { "id": "DEMO-BUS-1", "plate": "Ba 0 Kha 2001", "operatorName": "Ring Road Fleet" },
  "driver": {
    "name": "Ram",
    "driverPercent": 30,
    "today": { "trips": 2, "farePaisa": 3700, "driverPaisa": 1110 }
  },
  "route": {
    "id": "DEMO-R1",
    "name": "Kalanki to Ratnapark",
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
      "canOwe": true,
      "blocked": false,
      "linked": true,
      "updatedAt": "2026-12-19T09:58:12.000Z"
    }
  ]
}
```

`canOwe` says whether a card may go below zero, down to
`rules.negativeLimitPaisa`. It is `true` once money has been put on the card: an
online, demo or cash top-up, or the balance of a lost card. A fare that was given
back does not count. When it is `false`, let the card board only if it already
holds the fare, or every new card is a free ride.

The phone has to hold to this, as it works without internet. The server never
refuses a ride in `POST /api/sync/events` for it: that ride already happened.

`linked` says whether a passenger has linked the card to their account. A phone
takes no ride on a card that is not: it treats it like an unknown card and drops
its copy. A card is sent again when it is linked or unlinked.

A card is sent again when its first top-up makes `canOwe` `true`. A phone that
first synced with an older app has cards without `canOwe`. Sync once without
`since` after the update to get it for all of them.

`driver` is about the driver who signed in, not only this phone:

- `name` is the name their owner gave them.
- `driverPercent` is their part of a fare on this bus now. A daily fuel amount, if
  the owner set one, comes off the fares first.
- `today` adds up the paid trips that began today in Nepal, on every phone of this
  driver. It is the same as `byDriver` in `GET /api/owner/summary`. Taps that a
  phone has not uploaded yet are not in it.

### GET /api/sync/card/:uid

One card, for a card the phone has not seen before. A card that is not linked to
an account is 404 `UNKNOWN_CARD` too. When the card is not registered at all its
id is saved, and an admin finds it with `GET /api/admin/cards/unknown`.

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
  "canOwe": true,
  "blocked": false,
  "linked": true,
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
- **Errors:** 401 `NOT_PAIRED`, 403 `DEVICE_REVOKED` once the phone has been
  revoked for 24 hours

For the first 24 hours after a phone is revoked, taps made before that moment
are accepted and marked for review. Later ones are `rejected`.

| `status` | Meaning |
| --- | --- |
| `accepted` | Applied. A tap out has `serverFare`, what the card was really charged. |
| `unknown_card` | No such card, or a tap in on a card not linked to an account. Nothing charged. A card that is unlinked while on board still taps out and pays. |
| `no_open_trip` | A tap out with no trip to close. Nothing charged. |
| `rejected` | Unusable. Saved for a person to look at. Do not send it again. |

`fare` is optional: what the phone showed, in paisa. The card is always charged
`serverFare`, and an admin sees where the two differ (see "Admin: anomalies").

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

## Admin: clearing and trips

### GET /api/admin/clearing

The latest trips of all operators, and what everyone is owed.

A page that shows this live calls it once without `after`, then every few seconds
with `after` set to the last `nextAfter`. It then gets only the trips settled
since, and fresh totals.

Trips come in the order the server settled them, not the order people rode. A
phone that was offline all day shows up as soon as it syncs. When more trips are
new than `limit`, the oldest of them come first and the next call brings the
rest, so none is missed.

A trip is sent **again** when its charge is corrected. Keep trips by `id` and
replace the old one. Trips that are still open are not sent.

- **Role:** `ADMIN`
- **Input:** `?after=`, and `?limit=` from 1 to 100, or 50 when left out
- **Output:** `ClearingResponse`. `totals` and `ledger` always cover everything.
  If `ledger.balanced` is ever `false`, stop and look: it must always be `true`.
- **Errors:** none of its own

`GET /api/admin/clearing?after=1041`

```json
{
  "trips": [
    {
      "id": "Zk3v9TqLw0aXe7RbYc1NhQ",
      "status": "CLOSED",
      "startedAt": "2026-12-19T03:15:00.000Z",
      "endedAt": "2026-12-19T03:40:00.000Z",
      "settledAt": "2026-12-19T09:58:12.000Z",
      "operator": { "id": "KOSHI-FLEET", "name": "Ring Road Fleet" },
      "vehicle": { "id": "DEMO-BUS-1", "plate": "Ba 0 Kha 2001" },
      "driver": { "id": "c1f0a7de-5b1c-4f43-8f55-2f6f1f0c9e10", "name": "Sita" },
      "route": { "id": "DEMO-R1", "name": "Kalanki to Ratnapark" },
      "distanceMetres": 4000,
      "fullFarePaisa": 2400,
      "discountPaisa": 1100,
      "ownerPercent": 70,
      "fuelPaisa": 0,
      "farePaisa": 1300,
      "ownerPaisa": 910,
      "driverPaisa": 390
    }
  ],
  "nextAfter": "1042",
  "totals": {
    "cardMoneyPaisa": 41700,
    "heldTopUpsPaisa": 0,
    "operators": [{ "id": "KOSHI-FLEET", "name": "Ring Road Fleet", "owedPaisa": 910 }],
    "drivers": [
      {
        "id": "c1f0a7de-5b1c-4f43-8f55-2f6f1f0c9e10",
        "name": "Sita",
        "operatorId": "KOSHI-FLEET",
        "owedPaisa": 390
      }
    ]
  },
  "ledger": { "sumPaisa": 0, "balanced": true }
}
```

| `status` | Meaning |
| --- | --- |
| `OPEN` | Still riding, or the tap out has not synced yet. The money is `null`. |
| `CLOSED` | Tapped out and charged. A cancelled ride has a fare of 0. |
| `AUTO_CLOSED` | Nobody tapped out, so the top fare was charged and `distanceMetres` is `null`. The real tap out can still correct it. |
| `DISPUTED` | Not used yet. |

### GET /api/admin/trips/:id

One trip with its taps and every ledger entry for it, oldest first.

- **Role:** `ADMIN`
- **Input:** the trip id in the path
- **Output:** `TripDetail`: the trip as above, and the fields below
- **Errors:** 404 `UNKNOWN_TRIP`

`GET /api/admin/trips/Zk3v9TqLw0aXe7RbYc1NhQ`, without the fields shown above:

```json
{
  "cardUid": "04DE000000000002",
  "tier": "STUDENT",
  "groupSize": 1,
  "taps": [
    {
      "clientId": "0b8f6a52-3f0e-4a57-9a55-1c5b7f1f2d11",
      "type": "ON",
      "phoneId": "kq0Zr3T1x8uWm5nB7cVd2A",
      "odometerKm": 12.4,
      "lat": 27.6934,
      "lng": 85.2811,
      "tappedAt": "2026-12-19T03:15:00.000Z",
      "receivedAt": "2026-12-19T09:58:12.000Z",
      "clockWrong": false,
      "needsReview": false
    }
  ],
  "ledger": [
    {
      "id": "3d0a5a0e-0d6c-4c5e-9a43-6f1f3a5c7b90",
      "kind": "FARE",
      "reversesId": null,
      "createdAt": "2026-12-19T09:58:12.000Z",
      "entries": [
        { "account": "CARD_FLOAT", "holder": "04DE000000000002", "amountPaisa": -1300 },
        { "account": "OPERATOR_PAYABLE", "holder": "Ring Road Fleet", "amountPaisa": 910 },
        { "account": "DRIVER_PAYABLE", "holder": "Sita", "amountPaisa": 390 }
      ]
    }
  ]
}
```

A corrected trip has three: the first `FARE`, the `REVERSAL` that cancels it, and
the new `FARE`.

## Admin: cards

Those that take a card id can answer 400 `INVALID_CARD_ID`.

### GET /api/admin/cards

Registered cards in id order.

- **Role:** `ADMIN`
- **Input:** `?search=` any part of a card id, `?limit=`, `?cursor=`
- **Output:** `Page<AdminCard>`
- **Errors:** none of its own

`GET /api/admin/cards?search=2b1c`

```json
{
  "items": [
    {
      "uid": "04A22B1C5D8001",
      "tier": "STUDENT",
      "tierExpiry": "2027-12-19T10:00:00.000Z",
      "balancePaisa": 10000,
      "status": "ACTIVE",
      "statusReason": null,
      "linked": true,
      "updatedAt": "2026-12-19T10:00:00.000Z"
    }
  ],
  "nextCursor": null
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
  "linked": false,
  "updatedAt": "2026-12-19T10:00:00.000Z"
}
```

### GET /api/admin/cards/unknown

Unregistered cards that phones asked about, the last one seen first. A card
leaves the list when it is registered.

- **Role:** `ADMIN`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<UnknownCard>`
- **Errors:** none of its own

```json
{
  "items": [
    {
      "uid": "04A22B1C5D8001",
      "timesSeen": 2,
      "firstSeenAt": "2026-12-19T09:40:00.000Z",
      "lastSeenAt": "2026-12-19T09:52:00.000Z"
    }
  ],
  "nextCursor": null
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
`block`. The new reason replaces the old one. A lost card that was replaced stays
blocked: 409 `CARD_REPLACED`.

- **Role:** `ADMIN`

```json
{ "reason": "Found again" }
```

### POST /api/admin/cards/:uid/claim-code

Make the code a passenger needs to link this card to their login. It works once,
for 24 hours, and stops after 5 wrong tries. A new one replaces it.

- **Role:** `ADMIN`
- **Input:** none
- **Output:** 201 with a `ClaimCodeResponse`. The code is shown this once: the
  server keeps only its hash.
- **Errors:** 404 `UNKNOWN_CARD`, 409 `CARD_HAS_HOLDER` (unlink it first)

```json
{ "uid": "04A22B1C5D8001", "code": "K7PM2XQD", "expiresAt": "2026-12-20T10:00:00.000Z" }
```

### POST /api/admin/cards/:uid/unlink

Take a card away from its holder, so that someone else can link it. The balance
stays on the card. The next holder sees none of the earlier trips.

- **Role:** `ADMIN`
- **Input:** none
- **Output:** the changed `AdminCard`
- **Errors:** 404 `UNKNOWN_CARD`

`POST /api/admin/cards/04A22B1C5D8001/unlink`

### POST /api/admin/cards/:uid/cash-top-up

Put money on a card that was paid in cash, and get a receipt number for it.

- **Role:** `ADMIN`
- **Input:** `CashTopUpRequest`. Whole rupees, from Rs 10. Make a new
  `requestId` (a UUID) when the form opens: sent twice, by a double click or a
  bad connection, it adds the money once and gives the same receipt.
- **Output:** 201 with an `AdminTopUp`
- **Errors:** 404 `UNKNOWN_CARD`, 409 `CARD_BLOCKED`, 400 `BALANCE_CAP_EXCEEDED`

```json
{ "amountPaisa": 50000, "requestId": "6a1c7c1e-4b0e-4a53-9a39-9a1c5f2f7b10" }
```

```json
{
  "id": "6a1c7c1e-4b0e-4a53-9a39-9a1c5f2f7b10",
  "cardUid": "04A22B1C5D8001",
  "amountPaisa": 50000,
  "provider": "CASH",
  "status": "PAID",
  "held": false,
  "providerReference": null,
  "receiptNumber": "EK-000042",
  "createdAt": "2026-12-19T10:00:00.000Z",
  "paidAt": "2026-12-19T10:00:00.000Z",
  "createdByEmail": "admin@ektap.test",
  "review": null
}
```

## Admin: top-ups

### GET /api/admin/topups

Every top-up, the newest first.

- **Role:** `ADMIN`
- **Input:** `?review=true` for only those a person should look at, `?limit=`,
  `?cursor=`
- **Output:** `Page<AdminTopUp>`, each as above
- **Errors:** none of its own

| `review` | What happened | What to do |
| --- | --- | --- |
| `OVER_LIMIT` | Paid, but the card had no room. EkTap holds the money. | Release it once the card has room |
| `AMOUNT_DIFFERS` | The provider reports another amount. Nothing was added. | Compare with the provider's own records |
| `UNCLEAR` | The provider reports something unusual, like a partial refund. Nothing was added. | The same |

`GET /api/admin/topups?review=true`

```json
{ "items": [], "nextCursor": null }
```

### POST /api/admin/topups/:id/release

Put the money of an `OVER_LIMIT` top-up on its card.

- **Role:** `ADMIN`
- **Input:** none
- **Output:** the changed `AdminTopUp`
- **Errors:** 404 `UNKNOWN_TOP_UP`, 409 `TOP_UP_NOT_HELD`, 409 `CARD_BLOCKED`, 400
  `BALANCE_CAP_EXCEEDED` (still no room)

`POST /api/admin/topups/6a1c7c1e-4b0e-4a53-9a39-9a1c5f2f7b10/release`

### POST /api/admin/topups/check-pending

Ask the providers about pending top-ups, for passengers who paid and closed the
browser. Up to 20 at a time, those not asked about for longest first. Nobody
calls it by itself, but the daily job does the same.

- **Role:** `ADMIN`
- **Input:** none
- **Output:** `CheckPendingResponse`
- **Errors:** none of its own. `notAnswered` counts those the provider could not be
  reached about.

```json
{ "checked": 3, "paid": 1, "failed": 1, "notAnswered": 0 }
```

## Admin: payouts

Once a day, owners and drivers are paid what the ledger says they are owed.

**Transfers are simulated.** No real money moves, and every answer says
`"simulated": true`. Say so wherever payouts are shown.

- A payout for a day covers rides that began by the end of that day in Nepal and
  are not in an earlier payout. A ride that syncs after the run goes into the next
  one.
- Each operator and each driver gets at most one payout for a day.
- Nobody gets a negative payout. When a correction shows that too much was paid,
  it comes off the next ones.
- An operator without an owner login is not paid until it has one.

| `status` | Meaning |
| --- | --- |
| `PENDING` | Saved, and not sent yet. The next run sends it. |
| `SENT` | Sent |
| `FAILED` | Not paid. The money is owed again and goes into the next payout. |

### GET /api/admin/payouts

Every payout, the newest first.

- **Role:** `ADMIN`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<Payout>`
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "b7a0c1f2-6d1e-4b5c-8f0a-2e9d3c4b5a61",
      "day": "2026-12-18",
      "payee": { "type": "DRIVER", "id": "c1f0a7de-5b1c-4f43-8f55-2f6f1f0c9e10", "name": "Sita" },
      "operator": { "id": "KOSHI-FLEET", "name": "Ring Road Fleet" },
      "amountPaisa": 126000,
      "status": "SENT",
      "simulated": true,
      "transferReference": "SIM-b7a0c1f2",
      "failureReason": null,
      "createdAt": "2026-12-18T19:00:04.000Z",
      "sentAt": "2026-12-18T19:00:05.000Z"
    }
  ],
  "nextCursor": null
}
```

### GET /api/admin/payouts/:id

One payout.

- **Role:** `ADMIN`
- **Output:** `Payout`, as above
- **Errors:** 404 `UNKNOWN_PAYOUT`

`GET /api/admin/payouts/b7a0c1f2-6d1e-4b5c-8f0a-2e9d3c4b5a61`

### GET /api/admin/payouts/:id/trips

The statement: every trip the payout pays for, the latest first. All `sharePaisa`
together are the payout's `amountPaisa`. A trip that was corrected after it was
paid is here again with the difference, which can be negative.

- **Role:** `ADMIN`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<PayoutLine>`
- **Errors:** 404 `UNKNOWN_PAYOUT`

```json
{
  "items": [
    {
      "tripId": "Zk3v9TqLw0aXe7RbYc1NhQ",
      "startedAt": "2026-12-18T03:15:00.000Z",
      "plate": "Ba 0 Kha 2001",
      "routeName": "Kalanki to Ratnapark",
      "distanceMetres": 4000,
      "farePaisa": 2400,
      "sharePaisa": 720
    }
  ],
  "nextCursor": null
}
```

### GET /api/admin/payouts/:id/csv

The whole statement as a CSV file, for a spreadsheet. Amounts are in rupees and
times are in Nepal.

- **Role:** `ADMIN`
- **Output:** `text/csv`, as a download. It needs the `Authorization` header like
  every other route, so fetch it and save the result: a plain link will not work.
- **Errors:** 404 `UNKNOWN_PAYOUT`

```csv
Trip,Began (Nepal time),Plate,Route,Distance (km),Fare (Rs),Share (Rs)
"Zk3v9TqLw0aXe7RbYc1NhQ",2026-12-18 09:00,"Ba 0 Kha 2001","Kalanki to Ratnapark",4.000,24.00,7.20
"Total",,,,,,7.20
```

### POST /api/admin/payouts/:id/fail

Mark a payout as failed, for a transfer that bounced. Its money is owed again.

- **Role:** `ADMIN`
- **Input:** `MarkPayoutFailedRequest`. The reason is 1 to 200 characters.
- **Output:** the changed `Payout`
- **Errors:** 404 `UNKNOWN_PAYOUT`, 409 `PAYOUT_FAILED` (it has failed already)

```json
{ "reason": "The bank returned it: account closed" }
```

### POST /api/admin/daily-job

Run the daily job by hand. In this order it closes trips open for over 12 hours,
asks the payment providers about pending top-ups, pays out yesterday in Nepal,
with any earlier day that was missed, moves the balances of lost cards, and deletes
ID photos that could not be deleted before. Running it again does nothing twice.

- **Role:** `ADMIN`
- **Input:** none
- **Output:** `DailyJobResponse`. A step that failed is `null` and named in
  `failedSteps`; the others still ran. `payouts.errors` counts payees something
  went wrong for, who are tried again by the next run.
- **Errors:** none of its own

```json
{
  "closedTrips": 3,
  "topUps": { "checked": 2, "paid": 1, "failed": 1, "notAnswered": 0 },
  "payouts": {
    "day": "2026-12-18",
    "simulated": true,
    "created": 4,
    "sent": 4,
    "failed": 0,
    "pending": 0,
    "errors": 0
  },
  "movedBalances": 1,
  "deletedPhotos": 0,
  "failedSteps": []
}
```

### GET /api/cron/daily

The same job, for Vercel's scheduler. **Not for the frontend to call.** Vercel
starts it every day between 19:00 and 19:59 UTC, which is 00:45 to 01:44 in Nepal,
and sends the server's `CRON_SECRET`. Without that variable on the server, it
refuses everyone.

- **Role:** none. `Authorization: Bearer <CRON_SECRET>`
- **Output:** `DailyJobResponse`, as above
- **Errors:** 401 `NOT_SIGNED_IN`

## Admin: operators

An operator is a business that runs vehicles. It starts as `PENDING`: its owner
can add vehicles and drivers, but the drivers cannot start a shift until an admin
approves it.

### GET /api/admin/operators

Every operator, in id order.

- **Role:** `ADMIN`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<AdminOperator>`
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "KOSHI-FLEET",
      "name": "Ring Road Fleet",
      "status": "APPROVED",
      "ownerId": "5e0c8a2e-6f0b-4c39-9d8e-0d3f7a1b2c4d",
      "ownerEmail": "koshi.owner@ektap.test",
      "ownerPercent": 70
    }
  ],
  "nextCursor": null
}
```

### POST /api/admin/operators

Create an operator. It has no owner yet and is `PENDING`.

- **Role:** `ADMIN`
- **Input:** `CreateOperatorRequest`. `ownerPercent` is the owner's share of each
  fare, 0 to 100, and 70 when left out. The driver gets the rest.
- **Output:** 201 with an `AdminOperator`
- **Errors:** none of its own

```json
{ "name": "Morang Yatayat", "ownerPercent": 70 }
```

```json
{
  "id": "x3Yb0q_9TzKd",
  "name": "Morang Yatayat",
  "status": "PENDING",
  "ownerId": null,
  "ownerEmail": null,
  "ownerPercent": 70
}
```

### PATCH /api/admin/operators/:id

Change the name, the share, or both. A new share applies to rides that begin from
now on. An owner can set more, like a fuel amount, with
`POST /api/owner/split-rules`.

- **Role:** `ADMIN`
- **Input:** `EditOperatorRequest`
- **Output:** the changed `AdminOperator`
- **Errors:** 404 `UNKNOWN_OPERATOR`

```json
{ "ownerPercent": 65 }
```

### POST /api/admin/operators/:id/approve

Let the operator's drivers start shifts. Approving twice changes nothing.

- **Role:** `ADMIN`
- **Input:** none
- **Output:** the changed `AdminOperator`
- **Errors:** 404 `UNKNOWN_OPERATOR`

`POST /api/admin/operators/x3Yb0q_9TzKd/approve`

### PUT /api/admin/operators/:id/owner

Say whose login the operator belongs to. This replaces any owner it had. One
person can own several operators.

- **Role:** `ADMIN`
- **Input:** `AssignOwnerRequest`: an `id` from `GET /api/admin/profiles`
- **Output:** the changed `AdminOperator`
- **Errors:** 404 `UNKNOWN_OPERATOR`, 404 `NO_SUCH_PROFILE`, 400 `NOT_AN_OWNER`
  (change their role to `OWNER` first)

```json
{ "profileId": "5e0c8a2e-6f0b-4c39-9d8e-0d3f7a1b2c4d" }
```

## Admin: routes and stops

### GET /api/admin/routes

Every route, in id order, without its stops.

- **Role:** `ADMIN`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<AdminRoute>`
- **Errors:** none of its own

```json
{
  "items": [{ "id": "DEMO-R1", "name": "Kalanki to Ratnapark", "fareRegion": "KATHMANDU_VALLEY" }],
  "nextCursor": null
}
```

### POST /api/admin/routes

Create a route, with its stops or without.

- **Role:** `ADMIN`
- **Input:** `CreateRouteRequest`. `fareRegion` must have fares in force. Stops
  work as they do in `PUT /api/admin/routes/:id/stops`.
- **Output:** 201 with a `RouteDetail`
- **Errors:** none of its own

```json
{
  "name": "City",
  "fareRegion": "KATHMANDU_VALLEY",
  "stops": [
    { "name": "Traffic Chowk", "nameNe": "ट्राफिक चोक", "lat": 26.4525, "lng": 87.2718 },
    { "name": "Rani", "lat": 26.4725, "lng": 87.2718, "manualKmFromStart": 3 }
  ]
}
```

```json
{
  "id": "Qm4t8ZpR_1aC",
  "name": "City",
  "fareRegion": "KATHMANDU_VALLEY",
  "stops": [
    {
      "seq": 1,
      "name": "Traffic Chowk",
      "nameNe": "ट्राफिक चोक",
      "lat": 26.4525,
      "lng": 87.2718,
      "kmFromStart": 0,
      "manualKmFromStart": null
    },
    {
      "seq": 2,
      "name": "Rani",
      "nameNe": null,
      "lat": 26.4725,
      "lng": 87.2718,
      "kmFromStart": 3,
      "manualKmFromStart": 3
    }
  ]
}
```

### GET /api/admin/routes/:id

One route with its stops in order.

- **Role:** `ADMIN`
- **Input:** the route id in the path
- **Output:** `RouteDetail`, as above
- **Errors:** 404 `UNKNOWN_ROUTE`

`GET /api/admin/routes/Qm4t8ZpR_1aC`

### PATCH /api/admin/routes/:id

Change the name, the fare region, or both. Rides that have not been charged yet
are charged at the new region's fares.

- **Role:** `ADMIN`
- **Input:** `EditRouteRequest`
- **Output:** the changed `RouteDetail`
- **Errors:** 404 `UNKNOWN_ROUTE`

```json
{ "name": "City loop" }
```

### PUT /api/admin/routes/:id/stops

Save a route's whole list of stops, up to 200. The order of the list is the order
of the stops, so this one route adds, edits, reorders and removes them.

`kmFromStart` is worked out from the positions: the straight lines from stop to
stop added up. Where the road bends a lot, give `manualKmFromStart`, and the
stops after it carry on from there. It may not be less than the stop before.

You can send back what `GET /api/admin/routes/:id` gave you. `seq` and
`kmFromStart` are ignored and worked out again.

- **Role:** `ADMIN`
- **Input:** `ReplaceStopsRequest`
- **Output:** the changed `RouteDetail`
- **Errors:** 404 `UNKNOWN_ROUTE`

```json
{
  "stops": [
    { "name": "Rani", "lat": 26.4725, "lng": 87.2718 },
    { "name": "Traffic Chowk", "lat": 26.4525, "lng": 87.2718, "manualKmFromStart": 3 }
  ]
}
```

## Admin: people

### GET /api/admin/profiles

Everyone who has signed in, the newest first.

- **Role:** `ADMIN`
- **Input:** `?search=` any part of an email, `?limit=`, `?cursor=`
- **Output:** `Page<Person>`. `email` is null until the person next uses the site,
  for anyone who signed in before emails were saved.
- **Errors:** none of its own

`GET /api/admin/profiles?search=koshi`

```json
{
  "items": [
    {
      "id": "5e0c8a2e-6f0b-4c39-9d8e-0d3f7a1b2c4d",
      "email": "koshi.owner@ektap.test",
      "role": "OWNER",
      "createdAt": "2026-12-19T10:00:00.000Z"
    }
  ],
  "nextCursor": null
}
```

### PATCH /api/admin/profiles/:id

Change a person's role. It takes effect on their next request.

- **Role:** `ADMIN`
- **Input:** `ChangeRoleRequest`
- **Output:** the changed `Person`
- **Errors:** 400 `UNKNOWN_ROLE`, 404 `NO_SUCH_PROFILE`, 409 `LAST_ADMIN` (there
  must always be one)

```json
{ "role": "OWNER" }
```

## Admin: fares

The server charges every ride from these tables, by the time the ride began. Each
region has versions, and the newest one that has started is in force. Phones get
it on their next sync. A phone that is offline when fares change shows the old
fare, but the card is charged the right one.

### GET /api/admin/fare-tables

Every version of every region's fares, the latest start first.

- **Role:** `ADMIN`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<AdminFareTable>`. A table with `started: true` can never be
  changed.
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "8d1f7c52-2a77-4a0e-b7f5-3f0e6f1c9b21",
      "region": "KATHMANDU_VALLEY",
      "effectiveFrom": "2025-01-01T00:00:00.000Z",
      "started": true,
      "slabs": [
        { "upToKm": 5, "farePaisa": 2400 },
        { "upToKm": 10, "farePaisa": 3300 }
      ],
      "aboveTopSlabPaisa": 5000
    }
  ],
  "nextCursor": null
}
```

### POST /api/admin/fare-tables

Add a version. `effectiveFrom` must be in the future, so that rides already made
keep their price. Only a region's first table may start in the past, and naming a
new region is how you create one.

- **Role:** `ADMIN`
- **Input:** `CreateFareTableRequest`. Slabs go up by `upToKm`, and
  `aboveTopSlabPaisa` is the fare beyond the last. Fares are for a regular
  passenger, in whole rupees, from Rs 1 to Rs 10,000.
- **Output:** 201 with an `AdminFareTable`
- **Errors:** 409 `FARE_DATE_TAKEN`

```json
{
  "region": "KATHMANDU_VALLEY",
  "effectiveFrom": "2027-04-14T00:00:00.000Z",
  "slabs": [
    { "upToKm": 5, "farePaisa": 2700 },
    { "upToKm": 10, "farePaisa": 3600 }
  ],
  "aboveTopSlabPaisa": 5500
}
```

### PUT /api/admin/fare-tables/:id

Correct a version that has not started yet.

- **Role:** `ADMIN`
- **Input:** `EditFareTableRequest`: all the slabs, and the fare above them
- **Output:** the changed `AdminFareTable`
- **Errors:** 404 `UNKNOWN_FARE_TABLE`, 409 `FARE_TABLE_IN_USE`

```json
{ "slabs": [{ "upToKm": 5, "farePaisa": 2800 }], "aboveTopSlabPaisa": 5500 }
```

## Admin: forgotten trips

### POST /api/admin/close-forgotten-trips

Close every trip open for over 12 hours, at the top fare for the passenger's
tier. If the real tap out is uploaded later, the charge is corrected.

- **Role:** `ADMIN`
- **Input:** none
- **Output:** `CloseForgottenTripsResponse`
- **Errors:** none of its own

```json
{ "closed": 3 }
```

## Admin: student and senior applications

A passenger sends a photo of an ID card, and an admin compares it with what they
wrote. The photo is in private storage. It is deleted as soon as there is a
decision, and of the ID number only the last 4 characters are ever stored.

### GET /api/admin/verifications

Applications, the newest first.

- **Role:** `ADMIN`
- **Input:** `?status=` (`PENDING`, `APPROVED` or `REJECTED`; all when left out),
  `?limit=`, `?cursor=`
- **Output:** `Page<AdminVerification>`, without photos
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "2f1f6f0e-5f6b-4a53-8a0e-1d2c3b4a5f60",
      "cardUid": "04A22B1C5D8001",
      "type": "STUDENT",
      "institution": "Everest Secondary School",
      "idLast4": "4417",
      "status": "PENDING",
      "rejectReason": null,
      "tierExpiry": null,
      "createdAt": "2026-12-19T10:00:00.000Z",
      "decidedAt": null,
      "applicantEmail": "passenger@ektap.test",
      "currentTier": "REGULAR"
    }
  ],
  "nextCursor": null
}
```

### GET /api/admin/verifications/:id

One application, with a link to its photo.

- **Role:** `ADMIN`
- **Output:** `AdminVerificationDetail`. `photoUrl` works for 5 minutes, for
  anyone who has it: put it in an `<img>` and nowhere else. Ask again for a new
  one. It is `null` once there is a decision.
- **Errors:** 404 `UNKNOWN_VERIFICATION`, 503 `PHOTOS_NOT_AVAILABLE`

`GET /api/admin/verifications/2f1f6f0e-5f6b-4a53-8a0e-1d2c3b4a5f60`

### POST /api/admin/verifications/:id/approve

Give the card its new tier until a date. Phones get it at their next sync. A trip
that is already open keeps the tier it began with.

- **Role:** `ADMIN`
- **Input:** `ApproveRequest`. `tierExpiry` is a future time, and the card is
  `REGULAR` again after it.
- **Output:** the decided `AdminVerification`
- **Errors:** 404 `UNKNOWN_VERIFICATION`, 400 `INVALID_TIER_EXPIRY`, 409
  `ALREADY_DECIDED`, 409 `CARD_CHANGED_HANDS` (the applicant does not hold the
  card any more: reject it)

```json
{ "tierExpiry": "2027-12-31T18:15:00.000Z" }
```

### POST /api/admin/verifications/:id/reject

Turn an application down. The passenger sees the reason and can apply again.

- **Role:** `ADMIN`
- **Input:** `RejectRequest`. The reason is 1 to 200 characters.
- **Output:** the decided `AdminVerification`
- **Errors:** 404 `UNKNOWN_VERIFICATION`, 409 `ALREADY_DECIDED`

```json
{ "reason": "The photo is blurred" }
```

## Admin: anomalies

Things a person should look at, found by fixed rules. No AI is involved. **A flag
never changes a fare, a balance or a card.** An admin decides, and each action
closes the flag.

| `kind` | `severity` | When |
| --- | --- | --- |
| `CARD_IN_TWO_PLACES` | `HIGH` | One card was tapped in two places that no vehicle could have gone between in the time. Someone may have copied its id. |
| `REVOKED_PHONE` | `HIGH` or `MEDIUM` | `HIGH`: a revoked phone is still taking taps, which are not charged. `MEDIUM`: it uploaded taps from before it was revoked, which are. |
| `BALANCE_FAR_BELOW` | `MEDIUM` | A card is below -Rs 100. Phones should stop it at -Rs 50. |
| `PHONE_CLOCK` | `MEDIUM` | A phone dated a tap in the future, before there were fares, or over 30 minutes before the phone was paired |
| `RIDERS_LEFT_OPEN` | `MEDIUM` | A driver pressed End trip with 5 or more riders still on board, on 3 or more runs in 7 days |
| `FARE_DIFFERS` | `LOW` | The phone showed another fare than the server charged |
| `REJECTED_TAP` | `LOW` | A phone sent a tap the server could not use. `evidence.event` is that tap. |

The same taps never make two flags. `BALANCE_FAR_BELOW`, `PHONE_CLOCK`,
`REVOKED_PHONE` and `RIDERS_LEFT_OPEN` come back once a day for as long as they go on.

### GET /api/admin/anomalies

Flags, the newest first.

- **Role:** `ADMIN`
- **Input:** all optional: `?status=` (`OPEN`, `DISMISSED` or `RESOLVED`),
  `?kind=`, `?severity=`, `?limit=`, `?cursor=`
- **Output:** `Page<Anomaly>`. `summary` can be shown as it is. `evidence` has the
  facts, and its fields depend on the kind.
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "9c3f5a10-7e42-4b8d-b1a6-0f2e4d6c8a11",
      "kind": "CARD_IN_TWO_PLACES",
      "severity": "HIGH",
      "status": "OPEN",
      "summary": "Card 04A22B1C5D8001 was used in two places 239.1 km apart, 10 min from each other. Someone may have copied it.",
      "evidence": {
        "km": 239.1,
        "minutes": 10,
        "taps": [
          { "at": "2026-12-19T09:00:00.000Z", "type": "ON", "lat": 26.45, "lng": 87.27, "plate": "DEMO Ko 1001", "phoneId": "kX2v9Qw1Zr7Tn4Lm8Pb3Yc" },
          { "at": "2026-12-19T09:10:00.000Z", "type": "ON", "lat": 27.7, "lng": 85.3, "plate": "Ba 0 Kha 2001", "phoneId": "aB3d5Fg7Hj9Kl2Mn4Pq6Rs" }
        ]
      },
      "card": { "uid": "04A22B1C5D8001", "status": "ACTIVE" },
      "phone": {
        "id": "aB3d5Fg7Hj9Kl2Mn4Pq6Rs",
        "status": "ACTIVE",
        "plate": "Ba 0 Kha 2001",
        "driverName": "Ram"
      },
      "createdAt": "2026-12-19T09:12:00.000Z",
      "note": null,
      "closedAt": null,
      "closedByEmail": null
    }
  ],
  "nextCursor": null
}
```

### GET /api/admin/anomalies/:id

One flag.

- **Role:** `ADMIN`
- **Output:** `Anomaly`
- **Errors:** 404 `UNKNOWN_ANOMALY`

`GET /api/admin/anomalies/9c3f5a10-7e42-4b8d-b1a6-0f2e4d6c8a11`

### POST /api/admin/anomalies/:id/dismiss

Close a flag because nothing is wrong.

- **Role:** `ADMIN`
- **Input:** `NoteRequest`. The note is 1 to 200 characters.
- **Output:** the changed `Anomaly`, now `DISMISSED`
- **Errors:** 404 `UNKNOWN_ANOMALY`, 409 `ANOMALY_CLOSED`

```json
{ "note": "The bus was on a ferry" }
```

### POST /api/admin/anomalies/:id/block-card

Block the card the flag is about. The note becomes the card's `statusReason`.

- **Role:** `ADMIN`
- **Input:** `NoteRequest`
- **Output:** the changed `Anomaly`, now `RESOLVED`
- **Errors:** 404 `UNKNOWN_ANOMALY`, 409 `ANOMALY_CLOSED`, 400 `BAD_REQUEST` when
  its `card` is `null`

```json
{ "note": "Copied card" }
```

### POST /api/admin/anomalies/:id/revoke-phone

Revoke the phone the flag is about, as its owner can.

- **Role:** `ADMIN`
- **Input:** `NoteRequest`
- **Output:** the changed `Anomaly`, now `RESOLVED`
- **Errors:** 404 `UNKNOWN_ANOMALY`, 409 `ANOMALY_CLOSED`, 400 `BAD_REQUEST` when
  its `phone` is `null`

```json
{ "note": "The phone was stolen" }
```

## Admin: lost cards

### POST /api/admin/cards/:uid/replace

Block a lost card and register a new one for the same holder, with the same tier.
The balance stays on the old card for 48 hours, for trips on phones that were
offline. The daily job then moves it through the ledger. Whatever reaches the old
card even later, a trip or a top-up, is moved as well.

- **Role:** `ADMIN`
- **Input:** `ReplaceCardRequest`. The new card may not be registered yet.
- **Output:** 201 with a `CardReplacement`
- **Errors:** 404 `UNKNOWN_CARD`, 400 `INVALID_CARD_ID`, 409
  `CARD_ALREADY_REGISTERED`, 409 `CARD_REPLACED`

```json
{ "newCardUid": "04CC000000000001" }
```

```json
{
  "id": "c0a1b2c3-d4e5-4f60-8a7b-9c8d7e6f5a41",
  "oldUid": "04A22B1C5D8001",
  "newUid": "04CC000000000001",
  "createdAt": "2026-12-19T10:00:00.000Z",
  "moveAfter": "2026-12-21T10:00:00.000Z",
  "movedAt": null,
  "movedPaisa": 0
}
```

### GET /api/admin/replacements

Every replaced card, the newest first.

- **Role:** `ADMIN`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<CardReplacement>`. `movedPaisa` is below zero when the old card
  owed money, which moves too.
- **Errors:** none of its own

```json
{ "items": [], "nextCursor": null }
```

### POST /api/admin/replacements/:id/move-balance

Move the balance now instead of with the next daily job. Pressing it again moves
nothing twice.

- **Role:** `ADMIN`
- **Input:** none
- **Output:** the changed `CardReplacement`
- **Errors:** 404 `UNKNOWN_REPLACEMENT`, 409 `TOO_EARLY` (the 48 hours are not
  over), 400 `BALANCE_CAP_EXCEEDED` (the new card is too full; it is tried again
  every day)

`POST /api/admin/replacements/c0a1b2c3-d4e5-4f60-8a7b-9c8d7e6f5a41/move-balance`

## Admin: Concession record

What students and seniors were not charged, by month, operator and tier. **It is a
record and nothing more: nobody has agreed to repay these discounts.** Call it
"Concession record" on the page, show its `note`, and do not call it a subsidy or
money owed.

It covers trips that were paid for. A trip belongs to the month in Nepal in which
it began. All three routes take the same filters.

### GET /api/admin/concessions

The totals.

- **Role:** `ADMIN`
- **Input:** all optional: `?from=` and `?to=` (months like `2026-12`, up to 24 of
  them; this month when left out), `?operatorId=`, `?tier=` (`STUDENT` or `SENIOR`)
- **Output:** `ConcessionsResponse`, with no row for what had no trips
- **Errors:** 404 `UNKNOWN_OPERATOR`

`GET /api/admin/concessions?from=2026-11&to=2026-12`

```json
{
  "title": "Concession record",
  "note": "Discounts given to students and seniors. This is a record only: nobody has agreed to repay them.",
  "from": "2026-11",
  "to": "2026-12",
  "rows": [
    {
      "month": "2026-12",
      "operator": { "id": "KOSHI-FLEET", "name": "Ring Road Fleet" },
      "tier": "STUDENT",
      "trips": 2,
      "fullFarePaisa": 4800,
      "discountPaisa": 2200,
      "farePaisa": 2600
    }
  ],
  "totalDiscountPaisa": 2200
}
```

### GET /api/admin/concessions/trips

The trips behind the totals, the latest first. For the trips of one row, send its
month as both `from` and `to`, with its operator and tier.

- **Role:** `ADMIN`
- **Input:** the same filters, `?limit=`, `?cursor=`
- **Output:** `Page<ConcessionTrip>`. `tripId` opens `GET /api/admin/trips/:id`.
- **Errors:** 404 `UNKNOWN_OPERATOR`

`GET /api/admin/concessions/trips?from=2026-12&to=2026-12&operatorId=KOSHI-FLEET&tier=STUDENT`

```json
{
  "items": [
    {
      "tripId": "Vt3kQ9xZ1mB7cD5fG2hJ8w",
      "month": "2026-12",
      "operator": { "id": "KOSHI-FLEET", "name": "Ring Road Fleet" },
      "tier": "STUDENT",
      "startedAt": "2026-12-19T09:30:00.000Z",
      "plate": "Ba 0 Kha 2001",
      "routeName": "Kalanki to Ratnapark",
      "distanceMetres": 4000,
      "fullFarePaisa": 2400,
      "discountPaisa": 1100,
      "farePaisa": 1300
    }
  ],
  "nextCursor": null
}
```

### GET /api/admin/concessions/csv

The same trips as a file for a spreadsheet, in rupees, with the total at the end.

- **Role:** `ADMIN`
- **Input:** the same filters
- **Output:** `text/csv`, as a download. Fetch it with the login's token.
- **Errors:** 404 `UNKNOWN_OPERATOR`, 400 `BAD_REQUEST` when there are over 30,000
  trips

`GET /api/admin/concessions/csv?from=2026-12&to=2026-12`

## Admin: audit log

Every change an admin or an owner makes is written down, in the same moment as the
change itself. The database refuses to change or delete a line.

### GET /api/admin/audit

The log, the newest first.

- **Role:** `ADMIN`
- **Input:** all optional: `?target=` (the id of what was changed, like a card's or
  a vehicle's), `?actorId=` (the person), `?limit=`, `?cursor=`
- **Output:** `Page<AuditEntry>`. `input` is what was asked for, with any id from
  the address, and `before` how it was, where that is known. Codes are never in it.
- **Errors:** none of its own

`GET /api/admin/audit?target=04A22B1C5D8001`

```json
{
  "items": [
    {
      "id": "e7d6c5b4-a392-4817-9605-f4e3d2c1b0a9",
      "at": "2026-12-19T10:00:00.000Z",
      "actor": { "id": "5e0c8a2e-6f0b-4c39-9d8e-0d3f7a1b2c4d", "email": "admin@ektap.test" },
      "role": "ADMIN",
      "action": "card.block",
      "target": "04A22B1C5D8001",
      "before": { "status": "ACTIVE", "statusReason": null },
      "input": { "uid": "04A22B1C5D8001", "reason": "Reported lost" }
    }
  ],
  "nextCursor": null
}
```

---

## Passenger

A passenger reaches only cards linked to their login. Anyone else's card or
top-up answers 404, exactly as if it did not exist.

### GET /api/wallet

The whole wallet in one go: every card, the latest 20 trips and the latest 20 paid
top-ups. For the website's first screen and for the passenger app, which reads
`id`, `number`, `blocked`, `cardId`, `routeName`, `operatorName` and `at`.

- **Role:** `PASSENGER`
- **Output:** `WalletOverview`. `tier` is what the card is charged as now. With
  `MOCK` in `providers` the server is in demo mode.
- **Errors:** none of its own

```json
{
  "topUpLimits": { "minPaisa": 1000, "maxPaisa": 200000 },
  "providers": ["ESEWA", "MOCK"],
  "cards": [
    {
      "id": "04A22B1C5D8001",
      "number": "04A22B1C5D8001",
      "uid": "04A22B1C5D8001",
      "tier": "STUDENT",
      "tierExpiry": "2027-12-31T18:15:00.000Z",
      "status": "ACTIVE",
      "blocked": false,
      "balancePaisa": 15000,
      "balanceUpdatedAt": "2026-12-19T10:00:00.000Z",
      "pendingTopUpsPaisa": 0
    }
  ],
  "trips": [],
  "topUps": []
}
```

### GET /api/wallet/cards

The passenger's cards.

Show `balanceUpdatedAt` next to the balance, and say that recent rides may be
missing: a bus without internet uploads its rides later, and only then are they
taken off.

- **Role:** `PASSENGER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<WalletCard>`
- **Errors:** none of its own

```json
{
  "items": [
    {
      "uid": "04A22B1C5D8001",
      "tier": "STUDENT",
      "tierExpiry": "2027-12-19T10:00:00.000Z",
      "status": "ACTIVE",
      "balancePaisa": 13200,
      "balanceUpdatedAt": "2026-12-19T09:58:12.000Z",
      "pendingTopUpsPaisa": 0
    }
  ],
  "nextCursor": null
}
```

### POST /api/wallet/cards

Link a card to the passenger.

- **New or unused card:** its id is enough. A card nobody has registered becomes a
  regular card.
- **Used card:** one that has held money, made a trip or had a holder also needs the
  code an admin makes. Anyone can read a card's id, so the id alone proves nothing.

- **Role:** `PASSENGER`
- **Input:** `LinkCardRequest`. The passenger app sends `{ "number": "..." }`.
- **Output:** 201 with a `WalletCard`, and its id as `id` and `number` for the app
- **Errors:** 409 `CARD_TAKEN` when it needs a code, 400 `INVALID_CARD_ID`. With a
  code: 404 `UNKNOWN_CARD_OR_CODE` for anything wrong, without saying what. 429
  `TOO_MANY_TRIES` after 10 wrong tries in 15 minutes.

```json
{ "cardUid": "04:A2:2B:1C:5D:80:01", "code": "K7PM2XQD" }
```

### POST /api/wallet/cards/:uid/unlink

Let go of a card. The balance stays on it. Linking it again needs a new code.

- **Role:** `PASSENGER`
- **Input:** none
- **Output:** the card's id
- **Errors:** 404 `UNKNOWN_CARD`, 400 `INVALID_CARD_ID`

```json
{ "uid": "04A22B1C5D8001" }
```

### POST /api/wallet/cards/:uid/report-lost

Block a lost card. Phones refuse it after their next sync. The balance is kept.
Only an admin can unblock it, or give the passenger a new card with the balance.

- **Role:** `PASSENGER`
- **Input:** none
- **Output:** the changed `WalletCard`
- **Errors:** 404 `UNKNOWN_CARD`, 400 `INVALID_CARD_ID`

`POST /api/wallet/cards/04A22B1C5D8001/report-lost`

### GET /api/wallet/trips

Rides on the passenger's cards, the latest to begin first. The money is `null`
while a ride is open.

- **Role:** `PASSENGER`
- **Input:** `?cardUid=` for one card, `?limit=`, `?cursor=`
- **Output:** `Page<WalletTrip>`
- **Errors:** 404 `UNKNOWN_CARD`, 400 `INVALID_CARD_ID`

```json
{
  "items": [
    {
      "id": "Zk3v9TqLw0aXe7RbYc1NhQ",
      "cardUid": "04A22B1C5D8001",
      "status": "CLOSED",
      "startedAt": "2026-12-19T03:15:00.000Z",
      "endedAt": "2026-12-19T03:40:00.000Z",
      "route": { "id": "DEMO-R1", "name": "Kalanki to Ratnapark" },
      "plate": "Ba 0 Kha 2001",
      "distanceMetres": 7000,
      "fullFarePaisa": 3300,
      "discountPaisa": 1500,
      "farePaisa": 1800
    }
  ],
  "nextCursor": null
}
```

### GET /api/wallet/topups

Top-ups the passenger started, and any other on a card they hold, the newest
first.

- **Role:** `PASSENGER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<TopUp>`
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "0d9f6c0a-9c1e-4f0e-8a59-0c7f6c1f3a21",
      "cardUid": "04A22B1C5D8001",
      "amountPaisa": 50000,
      "provider": "ESEWA",
      "status": "PAID",
      "held": false,
      "providerReference": "0007G36",
      "receiptNumber": null,
      "createdAt": "2026-12-19T10:00:00.000Z",
      "paidAt": "2026-12-19T10:02:11.000Z"
    }
  ],
  "nextCursor": null
}
```

| `status` | Meaning |
| --- | --- |
| `PENDING` | Started, and not paid as far as we know. Offer a "check again" button. |
| `PAID` | Confirmed by the provider. The money is on the card, or held if `held` is true. |
| `FAILED` | Cancelled, or never paid. It still becomes `PAID` if the provider confirms it late. |

### POST /api/wallet/topups

Start a top-up. Nothing is added yet.

The passenger app sends `AppTopUpRequest` instead (`cardId`, `amountPaisa` and a new
UUID as `requestId`) and gets `AppTopUpResponse`, the new balance. That only works in
demo mode: otherwise it answers `PROVIDER_NOT_AVAILABLE`.

1. Call this, and submit `checkout` from the browser as a form: `method` and `url`
   as given, and each of `fields` as a hidden input.
2. The passenger pays on the provider's page and is sent back to
   `/wallet?topup=<id>`, whether they paid or not.
3. That page calls `GET /api/wallet/topups/:id` to see how it went. Never take the
   redirect itself as proof.

- **Role:** `PASSENGER`
- **Input:** `StartTopUpRequest`. Whole rupees, from Rs 10. `provider` is `ESEWA`,
  `KHALTI` or `MOCK`. `KHALTI` works only on a server with `KHALTI_SECRET_KEY`
  set; its `checkout` is a page to open (`GET`, no fields), and Khalti's pidx is
  the top-up's `providerReference` from the start. `MOCK` pays at once without
  money, and only works on a server started with `DEMO_MODE=true`.
- **Output:** 201 with a `StartTopUpResponse`
- **Errors:** 404 `UNKNOWN_CARD`, 409 `CARD_BLOCKED`, 400 `BALANCE_CAP_EXCEEDED` (a
  card holds up to Rs 2,000, and pending top-ups count), 400
  `PROVIDER_NOT_AVAILABLE`, 400 `INVALID_CARD_ID`, 502 `PROVIDER_UNREACHABLE` when
  Khalti does not make the payment page (the top-up is then `FAILED`)

```json
{ "cardUid": "04A22B1C5D8001", "amountPaisa": 50000, "provider": "ESEWA" }
```

```json
{
  "topUp": {
    "id": "0d9f6c0a-9c1e-4f0e-8a59-0c7f6c1f3a21",
    "cardUid": "04A22B1C5D8001",
    "amountPaisa": 50000,
    "provider": "ESEWA",
    "status": "PENDING",
    "held": false,
    "providerReference": null,
    "receiptNumber": null,
    "createdAt": "2026-12-19T10:00:00.000Z",
    "paidAt": null
  },
  "checkout": {
    "url": "https://rc-epay.esewa.com.np/api/epay/main/v2/form",
    "method": "POST",
    "fields": {
      "total_amount": "500",
      "transaction_uuid": "0d9f6c0a-9c1e-4f0e-8a59-0c7f6c1f3a21",
      "product_code": "EPAYTEST",
      "signature": "..."
    }
  }
}
```

`fields` has more in it than shown here. Send all of them, unchanged.

eSewa is its **sandbox**: pay with the test login on
<https://developer.esewa.com.np/pages/Test-credentials>. No real money moves.

### GET /api/wallet/topups/:id

One top-up.

- **Role:** `PASSENGER`
- **Output:** `TopUp`
- **Errors:** 404 `UNKNOWN_TOP_UP`

`GET /api/wallet/topups/0d9f6c0a-9c1e-4f0e-8a59-0c7f6c1f3a21`

### POST /api/wallet/topups/:id/check

Ask the provider again, for someone who paid and closed the browser before
coming back. A payment the provider does not know is given up on after 30
minutes.

- **Role:** `PASSENGER`
- **Input:** none
- **Output:** the `TopUp` as it is now
- **Errors:** 404 `UNKNOWN_TOP_UP`, 502 `PROVIDER_UNREACHABLE`, 400
  `PROVIDER_NOT_AVAILABLE`

`POST /api/wallet/topups/0d9f6c0a-9c1e-4f0e-8a59-0c7f6c1f3a21/check`

### GET /api/wallet/verifications

The passenger's applications for a student or senior fare, the newest first.

- **Role:** `PASSENGER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<Verification>`. `status` is `PENDING`, `APPROVED` (until
  `tierExpiry`) or `REJECTED` (`rejectReason` says why).
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "2f1f6f0e-5f6b-4a53-8a0e-1d2c3b4a5f60",
      "cardUid": "04A22B1C5D8001",
      "type": "STUDENT",
      "institution": "Everest Secondary School",
      "idLast4": "4417",
      "status": "PENDING",
      "rejectReason": null,
      "tierExpiry": null,
      "createdAt": "2026-12-19T10:00:00.000Z",
      "decidedAt": null
    }
  ],
  "nextCursor": null
}
```

### POST /api/wallet/verifications

Apply for a student or senior fare on one of the passenger's cards. Tell them that
the photo is deleted after the decision, and that only the last 4 characters of the
ID number are kept.

- **Role:** `PASSENGER`
- **Input:** `ApplyRequest`. `photo` is a JPEG, PNG or WebP of up to 2 MB, as base64
  or as the `data:` address that `FileReader.readAsDataURL` gives. Phone cameras
  make larger ones, so shrink it first. `idNumber` is 5 to 30 characters.
  `institution` may be left out for `SENIOR`.
- **Output:** 201 with a `Verification`
- **Errors:** 400 `INVALID_PHOTO`, 413 `TOO_LARGE`, 404 `UNKNOWN_CARD`, 409
  `CARD_BLOCKED`, 409 `ALREADY_APPLIED` (one application per card waits at a time),
  503 `PHOTOS_NOT_AVAILABLE` (nothing was saved: try again later)

```json
{
  "cardUid": "04A22B1C5D8001",
  "type": "STUDENT",
  "institution": "Everest Secondary School",
  "idNumber": "ESS-2026-4417",
  "photo": "data:image/jpeg;base64,/9j/4AAQSkZJRg..."
}
```

### GET /api/payments/:provider/return/:id

Where a provider sends the browser after paying. **Not for the frontend to call.**
It needs no login, because it believes nothing it is told: it checks the
provider's signature, then asks the provider itself, and only then adds the
money. A forged return (`BAD_SIGNATURE` in the server's log) changes nothing.

- **Role:** none
- **Output:** 303 to `/wallet?topup=<id>`
- **Errors:** 404 `UNKNOWN_TOP_UP`, 400 `PROVIDER_NOT_AVAILABLE`

---

## Owner

An owner sees and changes only what belongs to their own operators. Anything else
answers 404, exactly as if it did not exist. An owner with no operator yet gets
empty lists.

Nothing is deleted. Vehicles are retired and drivers disabled, because old trips
still need them.

### GET /api/owner/operators

The owner's operators. The other routes take an `operatorId` from here.

- **Role:** `OWNER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<OwnerOperator>`
- **Errors:** none of its own

```json
{
  "items": [
    { "id": "KOSHI-FLEET", "name": "Ring Road Fleet", "status": "APPROVED", "ownerPercent": 70 }
  ],
  "nextCursor": null
}
```

### GET /api/owner/routes

Every route, to choose one for a vehicle. Routes are shared by all operators.

- **Role:** `OWNER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<OwnerRoute>`
- **Errors:** none of its own

```json
{ "items": [{ "id": "DEMO-R1", "name": "Kalanki to Ratnapark" }], "nextCursor": null }
```

### GET /api/owner/vehicles

The owner's vehicles, retired ones too.

- **Role:** `OWNER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<OwnerVehicle>`
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "DEMO-BUS-1",
      "operatorId": "KOSHI-FLEET",
      "plate": "Ba 0 Kha 2001",
      "kind": "BUS",
      "routeId": "DEMO-R1",
      "routeName": "Kalanki to Ratnapark",
      "status": "ACTIVE",
      "dailyLeasePaisa": 250000
    }
  ],
  "nextCursor": null
}
```

### POST /api/owner/vehicles

Add a vehicle.

- **Role:** `OWNER`
- **Input:** `AddVehicleRequest`. `kind` is `TEMPO` or `BUS`.
- **Output:** 201 with an `OwnerVehicle`
- **Errors:** 404 `UNKNOWN_OPERATOR`, 404 `UNKNOWN_ROUTE`, 409 `PLATE_TAKEN` (the
  same operator already has it, in capitals or not)

```json
{
  "operatorId": "KOSHI-FLEET",
  "plate": "Ko 1 Kha 4567",
  "kind": "BUS",
  "routeId": "DEMO-R1"
}
```

### PATCH /api/owner/vehicles/:id

Change the plate, the route, or both. Phones already on the vehicle get the new
route on their next sync.

- **Role:** `OWNER`
- **Input:** `EditVehicleRequest`
- **Output:** the changed `OwnerVehicle`
- **Errors:** 404 `UNKNOWN_VEHICLE`, 404 `UNKNOWN_ROUTE`, 409 `PLATE_TAKEN`, 409
  `VEHICLE_RETIRED`

```json
{ "routeId": "DEMO-R2" }
```

### POST /api/owner/vehicles/:id/retire

Take a vehicle out of service. No new shift can start on it, and its plate can be
used again. A phone that is already on it keeps working until it is revoked.

- **Role:** `OWNER`
- **Input:** none
- **Output:** the changed `OwnerVehicle`
- **Errors:** 404 `UNKNOWN_VEHICLE`

`POST /api/owner/vehicles/DEMO-BUS-1/retire`

### PUT /api/owner/vehicles/:id/lease

Save what the owner charges a driver a day for this vehicle without EkTap (the
thekka), to compare it in `GET /api/owner/lease-comparison`. It changes nothing
else.

- **Role:** `OWNER`
- **Input:** `SetLeaseRequest`. `null` takes it away.
- **Output:** the changed `OwnerVehicle`
- **Errors:** 404 `UNKNOWN_VEHICLE`

```json
{ "dailyLeasePaisa": 250000 }
```

### PUT /api/owner/vehicles/:id/demo-position

Put the bus where the owner dragged it on the website's live demo map. A phone
paired to this bus, in demo mode, follows it (`GET /api/sync/demo-position`), so
real cards tapped on the phone are charged for the distance dragged.
`odometerMetres` is the website's own count of metres dragged since its map
opened; the phone adds only what it grows by. Only the latest position is kept.
The website sends at most one a second.

- **Role:** `OWNER`
- **Input:** `SetDemoPositionRequest`
- **Output:** `DemoPosition`
- **Errors:** 404 `UNKNOWN_VEHICLE`

```json
{ "lat": 27.6845, "lng": 85.2966, "odometerMetres": 1830 }
```

### GET /api/owner/split-rules

Every version of how fares are shared, the latest to start first. None is ever
changed or deleted.

For each trip, the rule in force when the passenger **tapped in** is used, also
when the trip syncs days later. A vehicle's own rule goes before the operator's
default.

`dailyFuelPaisa` goes to the owner before anything is shared, from the vehicle's
first fares of each day. If a day brings in less than that, all of it is fuel. A
paisa that does not divide goes to the owner.

- **Role:** `OWNER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<SplitRuleVersion>`
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "2f5b8f0e-3c0b-4d0e-9b0a-7c8d9e0f1a2b",
      "operatorId": "KOSHI-FLEET",
      "vehicle": { "id": "DEMO-BUS-1", "plate": "Ba 0 Kha 2001" },
      "ownerPercent": 60,
      "driverPercent": 40,
      "dailyFuelPaisa": 300000,
      "startsAt": "2026-12-20T18:15:00.000Z"
    }
  ],
  "nextCursor": null
}
```

### POST /api/owner/split-rules

Add a version, for an operator or for one vehicle.

- **Role:** `OWNER`
- **Input:** `AddSplitRuleRequest`. The two percentages are whole numbers that add
  up to 100. `startsAt` is now when left out, and never in the past. To give up a
  vehicle's own rule, send `"useOperatorDefault": true` instead of percentages.
- **Output:** 201 with a `SplitRuleVersion`
- **Errors:** 404 `UNKNOWN_OPERATOR`, 404 `UNKNOWN_VEHICLE`

```json
{
  "operatorId": "KOSHI-FLEET",
  "vehicleId": "DEMO-BUS-1",
  "ownerPercent": 60,
  "driverPercent": 40,
  "dailyFuelPaisa": 300000
}
```

### GET /api/owner/drivers

The owner's drivers with their sign-in codes, disabled ones too.

- **Role:** `OWNER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<OwnerDriver>`
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "c1f0a7de-5b1c-4f43-8f55-2f6f1f0c9e10",
      "operatorId": "KOSHI-FLEET",
      "name": "Sita",
      "code": "K7PM2XQD",
      "status": "ACTIVE"
    }
  ],
  "nextCursor": null
}
```

### POST /api/owner/drivers

Add a driver. The answer has the `code` they type into the app at every shift.

- **Role:** `OWNER`
- **Input:** `AddDriverRequest`
- **Output:** 201 with an `OwnerDriver`
- **Errors:** 404 `UNKNOWN_OPERATOR`

```json
{ "operatorId": "KOSHI-FLEET", "name": "Sita" }
```

### POST /api/owner/drivers/:id/disable

Stop a driver's code from starting shifts. A phone they are already signed in on
keeps working until it is revoked. They are still owed what they earned.

- **Role:** `OWNER`
- **Input:** none
- **Output:** the changed `OwnerDriver`
- **Errors:** 404 `UNKNOWN_DRIVER`

`POST /api/owner/drivers/c1f0a7de-5b1c-4f43-8f55-2f6f1f0c9e10/disable`

### POST /api/owner/drivers/:id/new-code

Replace a driver's code. The old one stops working at once. A shift already
started is not affected.

- **Role:** `OWNER`
- **Input:** none
- **Output:** the changed `OwnerDriver`
- **Errors:** 404 `UNKNOWN_DRIVER`, 409 `DRIVER_DISABLED`

`POST /api/owner/drivers/c1f0a7de-5b1c-4f43-8f55-2f6f1f0c9e10/new-code`

### GET /api/owner/phones

Every phone signed in on the owner's vehicles, the newest first. The app makes a
new one for each shift.

- **Role:** `OWNER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<OwnerPhone>`
- **Errors:** none of its own

```json
{
  "items": [
    {
      "id": "kq0Zr3T1x8uWm5nB7cVd2A",
      "driver": { "id": "c1f0a7de-5b1c-4f43-8f55-2f6f1f0c9e10", "name": "Sita" },
      "vehicle": { "id": "DEMO-BUS-1", "plate": "Ba 0 Kha 2001" },
      "status": "ACTIVE",
      "pairedAt": "2026-12-19T03:10:00.000Z",
      "lastSyncAt": "2026-12-19T09:58:12.000Z",
      "revokedAt": null
    }
  ],
  "nextCursor": null
}
```

### POST /api/owner/phones/:id/revoke

Shut a phone out, for one that is lost or misused. For 24 hours it can still
upload the taps it made before this. Revoking twice changes nothing.

- **Role:** `OWNER`
- **Input:** none
- **Output:** the changed `OwnerPhone`
- **Errors:** 404 `UNKNOWN_PHONE`

`POST /api/owner/phones/kq0Zr3T1x8uWm5nB7cVd2A/revoke`

## Owner: reports

How trips are counted, in all of these:

- A trip belongs to the day and hour it **began** in Nepal. One that syncs late
  still lands on that day, so the figures of a past day can go up.
- Money comes from the ledger. A charge that was reversed takes itself off again,
  so a corrected trip counts once.
- The summary and the briefing count only trips that were paid for. Cancelled and
  open ones are left out.

### GET /api/owner/summary

Earnings over some days, and how they break down.

- **Role:** `OWNER`
- **Input:** `?from=` and `?to=`, both days included, up to 366 days. `to` is
  today when left out, and `from` is the same day as `to`.
- **Output:** `OwnerSummary`
- **Errors:** none of its own

`earningsPaisa` is always `ownerPaisa` plus `driverPaisa`. `discountPaisa` is
what students and seniors were let off, and is not part of earnings. `riders`
counts different cards, so the riders of two days do not add up to the riders of
both together.

`byDay` has every day and `byHour` all 24 hours, with zeros where nothing
happened. `byVehicle` and `byDriver` have only those with trips.

`silentPhones` is about right now, whatever the dates: phones that have not
synced for over an hour. A driver's earlier phones are left out, unless
`openTrips` shows that someone boarded with it and never tapped out. A driver's
last phone stays listed after a shift ends, because the app does not say when
that is. Revoke a phone to take it off the list.

`GET /api/owner/summary?from=2026-12-18&to=2026-12-19`, with the lists cut short:

```json
{
  "from": "2026-12-18",
  "to": "2026-12-19",
  "totals": {
    "earningsPaisa": 420000,
    "ownerPaisa": 294000,
    "driverPaisa": 126000,
    "discountPaisa": 38500,
    "trips": 48,
    "riders": 41
  },
  "byDay": [
    {
      "day": "2026-12-18",
      "earningsPaisa": 200000,
      "ownerPaisa": 140000,
      "driverPaisa": 60000,
      "discountPaisa": 18000,
      "trips": 23,
      "riders": 21
    }
  ],
  "byHour": [
    {
      "hour": 8,
      "earningsPaisa": 96000,
      "ownerPaisa": 67200,
      "driverPaisa": 28800,
      "discountPaisa": 9900,
      "trips": 11,
      "riders": 11
    }
  ],
  "byVehicle": [
    {
      "id": "DEMO-BUS-1",
      "plate": "Ba 0 Kha 2001",
      "earningsPaisa": 250000,
      "ownerPaisa": 175000,
      "driverPaisa": 75000,
      "discountPaisa": 22000,
      "trips": 29,
      "riders": 26
    }
  ],
  "byDriver": [
    {
      "id": "c1f0a7de-5b1c-4f43-8f55-2f6f1f0c9e10",
      "name": "Sita",
      "earningsPaisa": 250000,
      "ownerPaisa": 175000,
      "driverPaisa": 75000,
      "discountPaisa": 22000,
      "trips": 29,
      "riders": 26
    }
  ],
  "silentPhones": [
    {
      "id": "kq0Zr3T1x8uWm5nB7cVd2A",
      "driver": { "id": "c1f0a7de-5b1c-4f43-8f55-2f6f1f0c9e10", "name": "Sita" },
      "vehicle": { "id": "DEMO-BUS-1", "plate": "Ba 0 Kha 2001" },
      "lastSyncAt": "2026-12-19T06:30:00.000Z",
      "silentMinutes": 210,
      "openTrips": 2
    }
  ]
}
```

### GET /api/owner/lease-comparison

A fixed daily lease (thekka) next to EkTap, for the owner and for the driver, over
the last 7 and the last 30 whole days. Only vehicles with a lease saved are in it.

Both sides count only the days a vehicle took fares on: `daysWithData`. Show that
number, as a comparison over two days says little.

- `lease`: the owner gets the lease for each day, and the driver keeps the rest.
  The driver's side is negative when the fares did not cover the lease.
- `ektap`: what each really got.
- Fuel is taken off both sides: the driver buys it under a lease, and the owner
  with EkTap. It is the fuel amount from the split rules, so without one it is 0.

- **Role:** `OWNER`
- **Output:** `LeaseComparisonResponse`
- **Errors:** none of its own

```json
{
  "periods": [
    {
      "days": 7,
      "from": "2026-12-12",
      "to": "2026-12-18",
      "totals": {
        "incomePaisa": 3000000,
        "fuelPaisa": 1500000,
        "lease": { "ownerPaisa": 1250000, "driverPaisa": 250000 },
        "ektap": { "ownerPaisa": 900000, "driverPaisa": 600000 }
      },
      "vehicles": [
        {
          "id": "DEMO-BUS-1",
          "plate": "Ba 0 Kha 2001",
          "dailyLeasePaisa": 250000,
          "daysWithData": 5,
          "incomePaisa": 3000000,
          "fuelPaisa": 1500000,
          "lease": { "ownerPaisa": 1250000, "driverPaisa": 250000 },
          "ektap": { "ownerPaisa": 900000, "driverPaisa": 600000 }
        }
      ]
    }
  ]
}
```

### GET /api/owner/payouts

Payouts to the owner's operators and to their drivers, the newest first. How
payouts work, and what they look like, is under "Admin: payouts".

- **Role:** `OWNER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<Payout>`
- **Errors:** none of its own

```json
{ "items": [], "nextCursor": null }
```

### GET /api/owner/payouts/:id

One payout.

- **Role:** `OWNER`
- **Output:** `Payout`
- **Errors:** 404 `UNKNOWN_PAYOUT`

`GET /api/owner/payouts/b7a0c1f2-6d1e-4b5c-8f0a-2e9d3c4b5a61`

### GET /api/owner/payouts/:id/trips

Its statement, as in `GET /api/admin/payouts/:id/trips`.

- **Role:** `OWNER`
- **Input:** `?limit=`, `?cursor=`
- **Output:** `Page<PayoutLine>`
- **Errors:** 404 `UNKNOWN_PAYOUT`

`GET /api/owner/payouts/b7a0c1f2-6d1e-4b5c-8f0a-2e9d3c4b5a61/trips`

### GET /api/owner/payouts/:id/csv

Its statement as a CSV file, as in `GET /api/admin/payouts/:id/csv`.

- **Role:** `OWNER`
- **Output:** `text/csv`, as a download
- **Errors:** 404 `UNKNOWN_PAYOUT`

`GET /api/owner/payouts/b7a0c1f2-6d1e-4b5c-8f0a-2e9d3c4b5a61/csv`

### GET /api/owner/trips

The owner's trips, the latest to begin first. Open and cancelled ones too.

- **Role:** `OWNER`
- **Input:** all optional: `?from=` and `?to=` as in the summary (leave both out
  for every day), `?vehicleId=`, `?driverId=`, `?limit=`, `?cursor=`
- **Output:** `Page<TripRecord>`, each trip as in `GET /api/admin/clearing`
- **Errors:** 404 `UNKNOWN_VEHICLE`, 404 `UNKNOWN_DRIVER`

`GET /api/owner/trips?from=2026-12-19&vehicleId=DEMO-BUS-1`

```json
{ "items": [], "nextCursor": null }
```

### GET /api/owner/briefing

One day in a Nepali sentence, to read out or send as a message. The numbers are
the summary's `trips`, `earningsPaisa` and `driverPaisa`, put into a fixed
sentence. No AI writes any of it.

- **Role:** `OWNER`
- **Input:** `?date=`, or today when left out
- **Output:** `BriefingResponse`. The sentence starts with आज for today, हिजो for
  yesterday and the date for any other day.
- **Errors:** none of its own

`GET /api/owner/briefing?date=2026-12-19`

```json
{
  "date": "2026-12-19",
  "text": "आज ४८ ट्रिप भयो, कुल आम्दानी रु. ४,२००, चालक हिस्सा रु. १,२६०"
}
```
