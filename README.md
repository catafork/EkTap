# EkTap

NFC transit cards. Web app: React client, Express API, one repo.

## Setup

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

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
| `npm run coverage` | Vitest with a coverage report for `shared/` |
| `npm run test:watch` | Vitest, watching |
| `npm run build` | Production build into `dist/`, service worker included |
| `npm run preview` | Serves `dist/` with the real service worker |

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

## Routes

`/`, `/reader`, `/wallet`, `/owner`, `/admin` are empty placeholders.
`/lab` is a working NFC round-trip test. See
[the lab section](#lab) below.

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

## Not yet wired

Supabase, Drizzle and Dexie are in the plan but not installed. There is
no data model yet, and an empty schema or an unused client would be dead
code. They land with the first feature that needs them.

## Deploy

Vercel. `vercel.json` sends `/api/*` to the Express app in `api/` and
every other path to the SPA. Set the `.env` values as Vercel environment
variables; `CARD_SIGNING_PRIVATE_KEY` is server-only and must never get a
`VITE_` prefix.
