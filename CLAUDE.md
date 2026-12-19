# CLAUDE.md

Permanent rules for EkTap. These always apply.

`docs/SPEC.md` is the product brief. If it conflicts with this file,
**this file wins.**

## Money

Money is **integer paisa** everywhere: storage, API payloads, card
data, and all arithmetic. Never floats. Convert to rupees only at the
moment of display, never before.

## Cards and crypto

- **Cards are ID-only for now.** A reader takes the card's id and nothing
  else. The balance is the card's `CARD_FLOAT` account in the ledger.
- **Card ids are uppercase hex without separators**, like
  `04DE000000000001`.
- **Signed cards are a later upgrade.** The rest of this section is for
  them, and the code in `shared/` stays ready for it.
- Card data is **SIGNED with ECDSA P-256, not encrypted**. Anyone can
  read a card; only we can issue one.
- **Never put a name, phone number or ID number on a card.** A card
  carries an opaque identifier and signed data, nothing that
  identifies a human.
- **Never put a shared secret or private key in client code.** Not in
  `src/`, not in a bundled constant, not in `VITE_*` env vars. Private
  keys live on the server only.

## Folder ownership

- **Backend** owns `server/`, `shared/`, `api/` and `docs/API.md`.
- **Frontend** owns `src/`, `android/`, `public/`, `index.html` and
  `vite.config.ts`.
- On the `backend` branch, **never edit frontend files**. If one needs a
  change, write it in your final message instead.
- On any other branch, **never edit backend files**.
- Shared files (`package.json`, `README.md`, `CLAUDE.md`,
  `vercel.json`): the smallest possible edit, no reformatting.
- Only the `backend` branch adds migrations.

## Where code lives

- `src/` React client. **It shows data only.**
- `android/app` the conductor app. **It is the only app that takes a
  fare.** The browser never reads a card or takes a fare.
- `android/customer` the passenger app, EkTap. It reads a card's id
  only, to link the card and pick it for a top-up. It never takes a
  fare.
- `server/` Express app
- `shared/` pure logic used by both. **No DOM and no Node imports.**
- `api/` Vercel entry that exports the Express app

**Fare, card and crypto logic lives only in `shared/`.** Neither the
client nor the server reimplements it.

## Offline

The **Android app** must work with **zero internet after its first
sync**. Every change to the app, or to the `/api/sync` routes it uses,
gets checked against that. Taps can arrive hours late and in any order.

## Migrations

**Only add new migrations.** Never edit one that is already merged.

## Code style

- Keep code simple. No unused code, no speculative helpers. Write the
  thing the current feature needs and nothing more.
- Secrets go in `.env`. Every other setting is a **named constant** in
  source, not an env var.
- **Functional UI only until the design prompt**: semantic HTML, no
  decorative styling.

## Done

"Done" means all of these:

1. `npm run typecheck` passes
2. `npm test` passes
3. `npm run build` passes
4. You ran the feature
5. You told the user what you could not test

## Scripts

Every script must work in **PowerShell** on Windows.
