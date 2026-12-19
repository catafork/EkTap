# CLAUDE.md

Permanent rules for EkTap. These always apply.

`docs/SPEC.md` is the product brief. If it conflicts with this file,
**this file wins.**

## Money

Money is **integer paisa** everywhere: storage, API payloads, card
data, and all arithmetic. Never floats. Convert to rupees only at the
moment of display, never before.

## Cards and crypto

- Card data is **SIGNED with ECDSA P-256, not encrypted**. Anyone can
  read a card; only we can issue one.
- **Never put a name, phone number or ID number on a card.** A card
  carries an opaque identifier and signed data, nothing that
  identifies a human.
- **Never put a shared secret or private key in client code.** Not in
  `src/`, not in a bundled constant, not in `VITE_*` env vars. Private
  keys live on the server only.

## Where code lives

- `src/` React client
- `server/` Express app
- `shared/` pure logic used by both. **No DOM and no Node imports.**
- `api/` Vercel entry that exports the Express app

**Fare, card and crypto logic lives only in `shared/`.** Neither the
client nor the server reimplements it.

## Offline

`/reader` must work with **zero internet after the first load**. Every
change to the reader path gets checked against that.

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
