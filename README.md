# EkTap

NFC transit cards. Web app: React client, Express API, one repo.

## Setup

```powershell
npm install
Copy-Item .env.example .env
# fill in .env, then:
npm run db:migrate
npm run db:seed
npm run dev
```

`.env.example` says where in Supabase to find each value.

### Your own database

This project has a Supabase project and a Vercel project of its own. It shares
nothing with the `rusil-version` branch, and refuses to start with that branch's
values in `.env`.

1. On <https://supabase.com/dashboard> make a **new project**. Note the database
   password: it is shown once.
2. Put its four values in `.env`: `VITE_SUPABASE_URL`,
   `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` and `DATABASE_URL`.
3. Run `npm run db:migrate` and then `npm run db:seed`. The server makes the
   private bucket for ID photos by itself.
4. In Supabase, under **Authentication > URL Configuration**, set the Site URL to the
   address of the site, and add `http://localhost:5173/**` and
   `https://<the site>/**` as redirect URLs.

`npm run dev` starts both halves: the Vite client on
<http://localhost:5173> and the Express API on <http://localhost:3001>.
Vite proxies `/api` to the API, so the client only ever talks to its own
origin.

Check the API:

```powershell
Invoke-RestMethod http://localhost:5173/api/health
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Client and API together |
| `npm run dev:client` | Vite only |
| `npm run dev:api` | Express only, watched |
| `npm run typecheck` | Type-checks `shared/`, then the client, then the server |
| `npm test` | Vitest, once |
| `npm run check:api` | Runs the API on an in-memory database, acts as phones, prints PASS or FAIL |
| `npm run coverage` | Vitest with a coverage report for `shared/` |
| `npm run test:watch` | Vitest, watching |
| `npm run build` | Production build into `dist/`, service worker included |
| `npm run preview` | Serves `dist/` with the real service worker |
| `npm run db:generate` | Writes a migration from changes to `server/db/schema.ts` |
| `npm run db:migrate` | Applies new migrations to `DATABASE_URL` |
| `npm run db:seed` | Creates the demo logins and demo data. Safe to run again: it puts the demo names back and keeps the rest. |
| `npm run card:unknown` | Lists unregistered cards that phones have tapped |
| `npm run card:add 04:A2:2B:1C:5D:80:01 STUDENT 100` | Registers a card with Rs 100 paid in cash |

## Layout

| Folder | What lives there |
| --- | --- |
| `src/` | React client |
| `server/` | Express app |
| `shared/` | Pure logic used by both. No DOM, no Node. |
| `api/` | Vercel entry that exports the Express app |
| `docs/` | Product brief |

Three TypeScript projects enforce that boundary:
`tsconfig.shared.json` gives `shared/` neither DOM nor Node types, so a
stray `document` or `node:fs` import fails the typecheck;
`tsconfig.json` is the client; `tsconfig.server.json` is `server/` and
`api/`.

## Shared logic

All fare, card and crypto logic lives in `shared/`, with 100% line, branch
and function coverage.

| Module | What it holds |
| --- | --- |
| `cardRecord.ts` | The tag record: short-key JSON, parse, serialize, byte size, tier expiry |
| `crypto.ts` | ECDSA P-256 / SHA-256 signing over Web Crypto, key export and import |
| `fares.ts` | Slab tables per region with effective dates, tier discounts, group fares |
| `distance.ts` | GPS odometer, trip distance, straight-line fallback |
| `transitions.ts` | `tapIn`, `tapOut`, `applyTopUp`, typed rejection reasons |
| `money.ts` | Rupees to paisa, rounding to a whole rupee |
| `base64url.ts`, `bytes.ts` | Encoding helpers |
| `testCards.ts` | Builders used only by the test suites |

A card is **signed, not encrypted**: anyone may read a tag, only the issuer
can mint one. The signature covers the tag's serial number as well as the
record, so a record copied to another tag fails verification. No name, phone
number or ID number is ever written to a card.

`shared/platform.d.ts` declares the handful of globals (Web Crypto,
`TextEncoder`, `btoa`) that exist in both browsers and Node but are not in the
ES2022 library, so `shared/` can be type-checked with neither the DOM nor Node
types loaded. The client project excludes that file, because there `lib.dom`
supplies the real ones.

## Data

Postgres on Supabase, through Drizzle. The schema is `server/db/schema.ts`.

Every table has row level security on and no policies, so the browser key can
read nothing. All access goes through Express. A new table needs
`.enableRLS()`; a test fails without it.

`postTransaction` in `server/ledger.ts` is the only code that writes ledger
entries. Entries are signed paisa that sum to zero, each posting has an
idempotency key, and a trigger rejects any update or delete. Fix a mistake with
`reverseTransaction`.

Tests run against PGlite, an in-memory Postgres, with the real migrations.

## Conductor phones

The Android app in `android/` is the only reader. Its API is
`server/reader.ts`. Sign in with a driver's code: `DEMO01` (Ring Road Fleet) or
`DEMO02` (the tempo). Every route is described in `docs/API.md`.

- A tap-off closes only the trip opened by the same card, phone and bus run.
  The operator and driver saved on that trip are paid.
- A tap the server cannot use is answered `rejected` and saved in `anomalies`.
  The rest of the batch goes through.
- A phone whose clock must be wrong is priced by the time received, and the tap
  gets `reader_events.clock_wrong`.
- `POST /api/admin/close-forgotten-trips` closes trips open for over 12 hours at
  the top fare for the passenger's tier. If the real tap-off syncs later, that
  charge is reversed and the right one is posted. The daily job does it too.

## Login

Supabase Auth, email and password. Express verifies the token and reads the
role from `profiles` on every request. Each role opens one area:

| Role | Page | API |
| --- | --- | --- |
| `PASSENGER` | `/wallet` | `/api/wallet` |
| `OWNER` | `/owner` | `/api/owner` |
| `ADMIN` | `/admin` | `/api/admin` |

A new user is a `PASSENGER`. An admin changes that with
`PATCH /api/admin/profiles/:id` and a body of `{ "role": "OWNER" }`.

The seed creates `tempo.owner@ektap.test`, `koshi.owner@ektap.test`,
`passenger@ektap.test` and `admin@ektap.test`, with the passwords in `.env`.

`/reader` has no login, and never loads the login code.

## Routes

| Page | What it does |
| --- | --- |
| `/` | Says what EkTap is, with a route to tap through |
| `/login` | Sign in, or make a passenger account |
| `/reader` | For drivers: how to install the conductor app and start a shift. It reads no cards. |
| `/wallet` | Passengers: cards and top-ups, trips, and applying for a student or senior fare |
| `/owner` | Owners: the day's earnings, trips, buses, drivers and phones, the split, and payouts |
| `/admin` | Admins: clearing, trips, anomalies, applications, top-ups, cards, companies, routes, fares, people, payouts, the Concession record and the audit log |
| `/lab` | An NFC round-trip test. See [the lab section](#lab) below. |

## PWA

The build precaches every file it produces. Navigation falls back to
`index.html` for every path except `/api/*`, so deep links work offline
and API calls are never served from the cache. The service worker is not
enabled in `npm run dev`; use `npm run build` then `npm run preview` to
test offline behaviour.

## Lab

`/lab` tests the riskiest assumption in the product: that a phone can
read an NFC tag, write 350 bytes to that same tag, and read it back
unchanged, fast enough to be a transit tap.

It needs Chrome for Android 89+, NFC switched on, and an HTTPS or
localhost origin. Web NFC does not exist on desktop, on iOS, or in
Firefox and Safari. The page says so when `NDEFReader` is missing.

350 bytes needs an **NTAG215** (504 B) or larger. NTAG213 holds 144 B
and the write will fail on it.

## Deploy

Vercel. `vercel.json` sends `/api/*` to the Express app in `api/` and
every other path to the SPA. Set the `.env` values as Vercel environment
variables, except the `DEMO_` passwords, which only the seed script uses.
`SUPABASE_SECRET_KEY` is server-only and must never get a `VITE_` prefix.
