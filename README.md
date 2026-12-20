<div align="center">

<img src="public/brand/hotlink-ok/rampear-logo.svg" width="96" height="96" alt="Rampear">

# Rampear

**Argentine pesos to crypto dollars on Stellar, and back.**<br>
Rampear never holds your funds.

[![Stellar](https://img.shields.io/badge/Stellar-USDC-d9f55c?style=flat-square&labelColor=030504&logo=stellar&logoColor=d9f55c)](https://stellar.org)
[![Astro](https://img.shields.io/badge/Astro-7-d9f55c?style=flat-square&labelColor=030504&logo=astro&logoColor=d9f55c)](https://astro.build)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-d9f55c?style=flat-square&labelColor=030504&logo=typescript&logoColor=d9f55c)](https://www.typescriptlang.org)
[![Node](https://img.shields.io/badge/Node-22.5%2B-d9f55c?style=flat-square&labelColor=030504&logo=nodedotjs&logoColor=d9f55c)](https://nodejs.org)
[![Tests](https://img.shields.io/badge/tests-vitest-d9f55c?style=flat-square&labelColor=030504&logo=vitest&logoColor=d9f55c)](tests)

[**Live site**](https://rampear.dev.ar) · [**API docs**](https://rampear.dev.ar/desarrolladores) · [Quick start](#quick-start) · [How it works](#how-it-works) · [Going live](#going-live)

<br>

<img src=".github/readme/hero.png" alt="Rampear landing page: pesos to crypto, crypto to pesos" width="100%">

</div>

<br>

## Why Rampear

In Argentina, moving between pesos and crypto dollars usually means leaving your money on a custodial
exchange or trading with strangers on a P2P market at a price you only learn at the end. Rampear is a
**ramp, not a wallet**: you transfer pesos from your bank and receive USDC in **your own Stellar
account**, or send it back and get pesos in your own bank account. The price is fixed when you create
the order, and nothing stays in a Rampear balance.

<table>
<tr>
<td width="33%" valign="top">

**No custody**<br>
<sub>Every order pays out to the customer's own Stellar account or bank account. There are no
balances and no intermediate wallets per user.</sub>

</td>
<td width="33%" valign="top">

**Exact amounts**<br>
<sub>The price is locked when the order is created, and unique centavos match each transfer to its
order. Every cost is already in the quote.</sub>

</td>
<td width="33%" valign="top">

**Your accounts only**<br>
<sub>A transfer from someone else's CUIT never settles an order, and payouts only go to accounts in
the customer's name.</sub>

</td>
</tr>
<tr>
<td width="33%" valign="top">

**Sign in with Cosmos Pay**<br>
<sub>Google or an emailed code, and a wallet created on the customer's own device: only they hold
its key.</sub>

</td>
<td width="33%" valign="top">

**Public API**<br>
<sub>Per-account keys, idempotent orders and per-key limits, documented at
<a href="https://rampear.dev.ar/desarrolladores"><code>/desarrolladores</code></a>.</sub>

</td>
<td width="33%" valign="top">

**Operator panel**<br>
<sub>Identities, orders, unmatched payments, earnings and settings, with a dry-run mode that moves
no money.</sub>

</td>
</tr>
</table>

## Screens

<table>
<tr>
<td width="50%"><img src=".github/readme/quote.png" alt="Live quote calculator"><br><sub><b>Quote.</b> Live price, every cost already included.</sub></td>
<td width="50%"><img src=".github/readme/steps.png" alt="On-ramp and off-ramp steps"><br><sub><b>Three steps.</b> Create the order, move the money, done.</sub></td>
</tr>
<tr>
<td width="50%"><img src=".github/readme/developers.png" alt="API documentation for businesses"><br><sub><b>API for businesses.</b> The same ramp, from your own system.</sub></td>
<td width="50%" valign="middle" align="center">

**Built with**<br><br>
Astro 7 (server mode, Node adapter)<br>
TypeScript everywhere<br>
SQLite through `node:sqlite`<br>
`@noble` / `@scure` for keys and signatures<br>
WebGL2 ASCII scenes on the landing

</td>
</tr>
</table>

## How it works

**On-ramp: pesos to Stellar**

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#d9f55c', 'primaryTextColor': '#030504', 'primaryBorderColor': '#030504', 'lineColor': '#8aa13a', 'edgeLabelBackground': '#f4fbd6'}}}%%
flowchart LR
  A1["Customer's bank"] -- "exact pesos" --> A2["Rampear's account"]
  A2 -- "matched" --> A3["Worker"]
  A3 -- "swap" --> A4["Cosmos Pay gateway"]
  A4 -- "USDC" --> A5["Customer's Stellar account"]
```

**Off-ramp: Stellar to pesos**

```mermaid
%%{init: {'theme': 'base', 'themeVariables': {'primaryColor': '#d9f55c', 'primaryTextColor': '#030504', 'primaryBorderColor': '#030504', 'lineColor': '#8aa13a', 'edgeLabelBackground': '#f4fbd6'}}}%%
flowchart LR
  B1["Customer's Stellar account"] -- "USDC" --> B2["One-off deposit address"]
  B2 -- "swap settles" --> B3["Worker"]
  B3 -- "pesos" --> B4["Customer's CBU, CVU or alias"]
```

1. **The customer signs in** with Cosmos Pay. Their wallet is created on their own device, and its
   Stellar address becomes an authorized destination of the account.
2. **They create an order.** The price is fixed for a few minutes and the amount gets unique centavos
   (or a micro-dollar suffix) so the incoming payment can be matched to it.
3. **They move the money.** Pesos go to Rampear's single collection account; crypto goes to the
   deposit address the order shows.
4. **The worker settles it.** It sends the crypto or the pesos, follows the transfer until it is
   confirmed, and sends anything unclear to an operator instead of retrying it, so nothing is paid
   twice.

Under the hood the treasury holds USDT on Tron, which it can send directly; Stellar, and any other
network, is reached through a Cosmos Pay gateway swap. The [detailed flows](#the-money-in-detail) below
describe every step.

## Quick start

```sh
npm install
cp .env.example .env   # then fill it in, see Configuration
npm run dev            # web (astro dev, hot reload) + worker (tsx watch) on http://localhost:4330
```

| Command | What it does |
|---|---|
| `npm run dev` | Web server with hot reload plus the worker, port 4330 |
| `npm run check` | `astro check`: TypeScript and Astro diagnostics |
| `npm test` | Vitest: money, identifiers, webhooks, signing, orders, API, identity checks |
| `npm run build` | Build into `dist/` |
| `npm start` | Web server from `dist/` (production) |
| `npm run worker` | Worker (production) |
| `npm run stellar:testnet` | One payment on Stellar testnet through Cosmos Pay's SDK; prints its stellar.expert link |

Node 22.5 or later is required (`node:sqlite`); developed on Node 26. With every send in
[dry-run](#modes), you can run the whole flow locally without moving money.

## Configuration

Everything is read from `.env` (template: [`.env.example`](.env.example)) and validated with zod in
`src/server/env.ts`. **No provider URL, header or default lives in the code**: a provider that is not
configured switches its feature off, and the operator overview lists what is missing.

| Provider | Settings | Without it |
|---|---|---|
| Market rate (USDT/ARS quotes) | `MARKET_RATE_URL` | No price can be quoted |
| Fiat rail (peso account, transfers, alias lookup, deposit webhooks) | `FIAT_RAIL_API_URL`, `FIAT_RAIL_API_KEY`, `FIAT_RAIL_ARS_ACCOUNT_ID`, `FIAT_RAIL_WEBHOOK_SECRET`, `FIAT_RAIL_SIGNATURE_HEADERS`, `FIAT_RAIL_NAME` | No deposit account, alias lookup or payout |
| Identity provider (document and selfie) | `KYC_API_URL`, `KYC_API_KEY`, `KYC_API_KEY_HEADER`, `KYC_WORKFLOW_ID`, `KYC_WEBHOOK_SECRET`, `KYC_SIGNATURE_HEADER`, `KYC_TIMESTAMP_HEADER`, `KYC_PROVIDER_NAME` | Operators review identities by hand |
| Tron full node | `TRON_API_URL`, `TRON_API_KEY`, `TRON_API_KEY_HEADER` | The treasury's USDT cannot be read or sent |
| Cosmos Pay gateway (swaps) | `COSMOS_GATEWAY_URL`, `COSMOS_PAY_API_KEY` | No Stellar or other network: only USDT on Tron |
| Cosmos Pay Auth (accounts) | `COSMOS_WALLET_APP_ID`, `COSMOS_WALLET_API_URL` | Rampear's own email-and-password accounts |
| Soroban RPC + automatic sells contract | `STELLAR_RPC_URL`, `AUTO_SELL_CONTRACT_ID`, `STELLAR_NETWORK` | No automatic sells pages |

`FIAT_RAIL_NAME` and `KYC_PROVIDER_NAME` are only what the operator panel calls them.

## The money in detail

<details>
<summary><b>Accounts</b>: Cosmos Pay Auth, OpenID Connect, people and businesses</summary>

<br>

**Cosmos Pay Auth.** With `COSMOS_WALLET_APP_ID` set, people sign in with Google or an emailed code
and open (or create, on their first visit) a wallet on their own device, sealed with a password only
they know. The server checks the provider's signed token and one signature per wallet address, and
keeps the addresses as the account's destinations.

**Cosmos accounts (OpenID Connect).** Without an app id, and with `COSMOS_AUTH_ISSUER`,
`COSMOS_AUTH_CLIENT_ID` and `COSMOS_AUTH_CLIENT_SECRET` set, people sign up and sign in with a
Cosmos account. Rampear's own email-and-password pages then redirect there; their code stays for
setups without either.

- Flow: `/auth/login` → the provider → `/auth/callback`. It is OpenID Connect authorization code with
  PKCE, state bound to the browser by a cookie, and a nonce. The ID token is checked with
  node:crypto (RS256, issuer, audience, time, nonce).
- `/registro` opens the provider's sign-up flow (`COSMOS_AUTH_SIGNUP_FLOW`) when set.
  `?tipo=empresa` is carried through, so the new account is a business.
- Identity is the token's `sub` (`users.auth_sub`), never the email. A Rampear password account with
  the same email is linked once, and only when the provider marks that email verified. An unverified
  email is confirmed by Rampear's own code, as before.
- Admin by `ADMIN_EMAILS` needs a confirmed email.
- Signing out ends the Rampear session only, and goes to the landing.

Two account types, chosen at sign-up (`/registro?tipo=empresa` preselects business) and switchable
until the data is under review:

- **Person**: name, DNI, CUIT/CUIL (must embed the DNI), birth date.
- **Business**: legal name and company CUIT (prefix 30, 33 or 34), plus the representative's name,
  DNI and role. The company is the account holder (`kyc_full_name`, `kyc_tax_id`), so payment
  matching and payouts work exactly as for a person, against the company's CUIT. Businesses have
  their own per-order and daily limits.

Identity is checked by the **identity provider** when its settings are complete (see Identity checks
below); without them operators review every identity by hand.

Nobody is given a wallet: the customer only types the destination (`Cuenta de destino`), which is
their own wallet address on a buy or their own CBU/CVU/alias on a sale. There are no per-user or
intermediate wallets; USDT on Tron goes straight from the treasury to the customer, and only other
networks pass through the gateway's one-off swap deposit.

</details>

<details>
<summary><b>Pricing</b>: live market rate, every cost deducted from the total</summary>

<br>

ARS prices are not set by hand. The reference is the live USDT/ARS market (`MARKET_RATE_URL`: the
median mid price of fresh quotes from Argentine exchanges, outliers over 5% dropped, cached for a
minute and never used once older than five). Every cost is a share of the operation's total and is
deducted from it:

| | Buy (total = pesos paid) | Sell (total = market value of the USDT) |
|---|---|---|
| OTC desk (the gateway) | 3% in | 0.5% out |
| OTC desk, weekly | 0.5% | 0.5% |
| House margin (3.5% by default, minimum 2%) | 3.5% | 3.5% |
| Price | rate / (1 − 7%) | rate × (1 − 4.5%) |

The OTC desk that supplies the crypto is the gateway, so its fees are the 3% / 0.5% / 0.5% above and
nothing more. All four are editable in Ajustes (the margin cannot go below 2%). Each order stores the
market rate it was priced at and the split in ARS centavos (`fee_gateway`, `fee_weekly`, `margin`,
`margin_usdt`; `fee_otc` is an unused column from an earlier fee scheme); prices round against the
customer, so the rounding lands in the margin.

</details>

<details>
<summary><b>Buy</b>: pesos in, crypto out</summary>

<br>

1. The user creates an order. The price is fixed for `buyExpiryMinutes` and the amount gets unique
   centavos (1–99) so the incoming transfer can be matched to the order.
2. The order page shows the fiat rail's deposit account (alias, CVU, holder) read from its API.
3. The fiat rail calls `POST /api/webhooks/fiat` for every movement. An INBOUND movement with the exact
   amount, from the buyer's own CUIT, marks the order `paid`. Another CUIT, a late payment or an
   unknown amount goes to review or to the unassigned payments list in the operator panel.
4. The worker claims `paid` orders. For Stellar or any other network it creates a gateway swap from
   the treasury's USDT and follows it until the destination transaction exists; for USDT on Tron it
   signs a transfer from the treasury, broadcasts it and waits for it to confirm.

</details>

<details>
<summary><b>Sell</b>: crypto in, pesos out</summary>

<br>

1. The user picks the asset and the payout account. The payout must be their own: an alias is
   looked up and its CUIT must equal the KYC CUIT; a typed CBU/CVU is checksum-validated and paid
   with the user's CUIT.
2. Stellar and other assets: the gateway gives a one-off deposit address and the payout is priced on
   what the swap delivers. Direct USDT on Tron: the order gets a unique micro-amount suffix and the
   treasury address; the worker scans incoming TRC-20 transfers to the treasury and matches the exact
   amount, and the user can also submit the TXID, which is checked on-chain.
3. The worker sends the pesos through the fiat rail and follows the transfer until it is
   done. Insufficient balance retries later; any unclear answer goes to review, never back into the
   queue, so nothing is paid twice.

</details>

<details>
<summary><b>Safety rules</b>: authorized wallets, exact amounts, guarded state changes</summary>

<br>

**Authorized wallets** (`/app/billeteras`): each account keeps the destination addresses it may
receive to. A new address typed in the web form is authorized when the order is created; API orders
only go to addresses already authorized, and wallets are added or removed only in the app, so a
leaked API key cannot redirect crypto. All pesos go to the single collection account.

**Exact amount on the other side**: with USDT on Tron a buy can fix the USDT received
(`amountIn=usdt`; pesos = ceil(usdt × price) plus unique centavos) and a sell can fix the pesos
received (`amountIn=fiat`; USDT = the amount needed plus a unique micro-USDT suffix). The unique
suffix is how the payment is matched; the extra (at most about $1.99 or 0.01 USDT) goes to the margin.

Order state changes are guarded updates (`WHERE status IN (...)`): one actor wins, the others do
nothing. Money is stored as integers: centavos, micro-USDT (6 decimals) and centavos per USDT.

</details>

<details>
<summary><b>Earnings</b>: the margin, settled to the owner</summary>

<br>

The margin of every completed ARS order is paid to the owner from **Ganancias**, in USDT (treasury
to the owner's Tron address) or in pesos (a fiat rail transfer to the owner's CBU/CVU), both set in
Ajustes. A settlement first claims the unsettled orders (`orders.settlement_id`) and only then moves
money, so a margin is never paid twice; a payout that certainly failed releases its orders, an
unclear one stays in review.

</details>

<details>
<summary><b>Identity checks (KYC)</b>: document and selfie, read back from the provider</summary>

<br>

1. The user enters their data in `/app/identidad` (name, DNI and CUIT/CUIL, which no document
   carries; a business enters the company and its representative).
2. Rampear opens an identity session (our user id only, no personal data sent) and redirects to the
   provider's hosted page: document scan plus selfie.
3. The result is always read back from the provider's decision endpoint. Three things trigger that
   read: the return redirect (`?verificationSessionId=`), the webhook (`/api/webhooks/kyc`,
   HMAC-checked with `KYC_WEBHOOK_SECRET`; only the envelope is logged), and the worker job
   `identity-checks`, which polls open sessions for a week (the only path in local development).
4. Outcomes:
   - Approved, person, document matching the DNI, at least one given name and surname, the birth
     date and an Argentine document: approved automatically.
   - Approved but not matching, or a business: waits for an operator, with what the document says
     shown in Usuarios.
   - Declined: rejected with a note; the user corrects the data and verifies again.
   - In review at the provider: waits.
   - Expired or abandoned: the user gets a new session.
5. Only the user's current session counts, and an operator's decision is never overturned.

</details>

<details>
<summary><b>Public API</b>: <code>/api/v1</code>, open prices and keyed orders</summary>

<br>

`/api/v1` (documented at `/desarrolladores`):

- Open endpoints (`/prices`, `/assets`, `/quote`, CORS `*`, 120 calls/min per IP).
- Endpoints that need a key (`/wallets` and `/orders`: list, create, get, cancel, deposit claim).
  Keys are created in `/app/api`; only their SHA-256 is stored, at most 5 active per account.
- Limits with a key: 300 calls/min per key, 120 orders/hour per account.
- Orders carry `channel` (`web` or `api`) and the caller's `reference` (`client_ref`), which makes
  creation idempotent.

The landing and `/desarrolladores` are prerendered, so the API URL they print comes from `APP_URL`
at build time: build with the production `APP_URL` set.

</details>

### Modes

`FIAT_PAYOUTS` and `CRYPTO_SENDS` are each `dry-run` or `live`. In dry-run nothing leaves the app:
sends and payouts get fake ids and complete after a few seconds, and the operator panel can simulate
an incoming transfer or deposit. Reads (balances, alias lookup, the deposit account) still use the
real APIs.

### Demo data

Nothing is seeded. **Datos demo** at the bottom of `/admin` loads five demo customers with orders
and payments, and clears them again; it is refused in live mode. Demo rows carry `demo = 1`: real
transfers and deposits never match them, and they are left out of earnings and settlements.

## Automatic sells contract

`contracts/auto-sell` is a Soroban contract for automatic sells. A customer lets Rampear take a
fixed amount of USDC from their own Stellar account once per period, up to a number of times, and
Rampear pays the pesos to their bank account each time.

- **The customer signs once.** `create_plan(owner, amount, period, first_at, count, approval_until)`
  records the plan and approves the contract on the token for the plan's total, in the same
  signature. The USDC stays in the customer's account until each collection.
- **Rampear collects when it is due.** `collect(plan_id)` can only be signed by Rampear's admin key.
  It moves `amount` into Rampear's treasury, never before the period is due, never twice in a
  period (missed periods are not made up) and never more times than agreed.
- **The customer stays in control.** `cancel(plan_id)` ends the plan and revokes the approval.
  `renew(plan_id, approval_until)` approves what is left again, since a Stellar approval lasts
  about six months at most.
- **The rules are fixed.** One plan per customer, a period of 1 to 366 days, up to 120 collections,
  and no upgrade entry point.

| Network | Contract | Token |
|---|---|---|
| Stellar mainnet | [`CAHYEZOD…TQF4D`](https://stellar.expert/explorer/public/contract/CAHYEZODU43MSNXDU3DQKDPE54VXW7MFP7TKU7DPVFNKF7Q5LXXTQF4D) | USDC |
| Stellar testnet | [`CBUK5V62…CTRNW`](https://stellar.expert/explorer/testnet/contract/CBUK5V62JYKIVUB3LCZQU32SADIVNVRUCVL2P2CQX4GUAMI77ISCTRNW) | testnet USDC |

```sh
cargo test --manifest-path contracts/auto-sell/Cargo.toml   # 14 tests, also run by CI
cd contracts/auto-sell && stellar contract build             # target/wasm32v1-none/release/rampear_auto_sell.wasm
stellar contract optimize --wasm target/wasm32v1-none/release/rampear_auto_sell.wasm \
  --wasm-out target/rampear_auto_sell.optimized.wasm          # the build deployed on mainnet
```

The app calls it from the browser, signed by the person's own Stellar wallet (Cosmos Pay's web
client finds it): customers create, renew and cancel their plan on **Venta automática**
(`/app/venta-automatica`), and the operator collects and sets the treasury on **Ventas
automáticas** (`/admin/ventas-automaticas`). [`docs/mainnet.md`](docs/mainnet.md) lists each
function, the screen and the line that calls it, and its mainnet transaction. The worker does not
collect on its own yet.

## Operator panel

Users listed in `ADMIN_EMAILS` get the admin role when they sign up or sign in with that email
confirmed, and see `/admin`:

| Page | What it is for |
|---|---|
| **Resumen** | Modes, treasury balances, fiat rail balance, worker heartbeat, pending work and unconfigured providers |
| **Usuarios** | Approve or reject people and businesses, with the identity provider's result (status, whether the document matches and what it says) and a button to ask again; filter by type |
| **Operaciones** | Every order, with actions: mark paid, retry, complete manually, cancel, simulate (dry-run only) |
| **Pagos** | Incoming transfers that matched no order: assign to an order or ignore |
| **Ventas automáticas** | Customers' automatic sells read from the contract; collect a due one with the contract admin's wallet, then pay the pesos to the account shown; set the treasury |
| **Ganancias** | Unsettled margin, today's split (OTC desk fees, margin) and settlements in USDT or pesos |
| **Ajustes** | Live prices with a worked example, fees and margin, where earnings are paid, limits (people and businesses), expiry, pause. Bolivia keeps manual prices |
| **Webhooks** | Every fiat rail delivery, stored raw, and identity deliveries (envelope only) |

## Project structure

```text
src/
├── server/
│   ├── env.ts            environment, validated with zod; liveModeProblems(), providerProblems(), kycProblems()
│   ├── db/               SQLite (node:sqlite), migrations, transaction helper
│   ├── domain/           money, Argentine identifiers (CUIT, CBU/CVU, alias), pricing, quotes,
│   │                     orders and matching, payouts, settlements, operator actions
│   ├── repos/            users, orders, payments, settings, settlements
│   ├── integrations/     fiat rail, Tron (signing with @noble/curves), Cosmos Pay gateway and Auth,
│   │                     market rate, identity checks
│   └── jobs/             the worker's jobs
├── worker/main.ts        the worker loop, with a DB lease so only one worker moves money
├── pages/                landing (es, en, pt), auth, app (/app), operator panel (/admin), API (/api), legal
├── components/           Astro views (the landing's 3D ASCII sections use point clouds in public/models)
├── layouts/
└── scripts/              client scripts
tests/                    vitest; Tron addresses and signatures cross-checked against TronWeb (dev only)
contracts/auto-sell/      Soroban contract for automatic sells (Rust), with its own tests
```

Imports use the `@/` alias (`tsconfig.json` and `vitest.config.ts`).

## Deploy

Two processes from [`ecosystem.config.json`](ecosystem.config.json) (PM2), started in the project
folder: `rampear-web` (the Astro server from `dist/`, `HOST=127.0.0.1`, `PORT=4330`, behind a reverse
proxy with HTTPS) and `rampear-worker` (`src/worker/main.ts` through tsx). The server's `.env` (mode
600) holds the secrets and `NODE_ENV=production`; `data/` holds the SQLite database.

Build with the public URL so the prerendered pages carry it. The build can run on another machine
(the Astro compiler needs a CPU with AVX2) and be copied over:

```bash
APP_URL=https://your-domain npm run build
tar -czf rampear.tgz dist src package.json package-lock.json tsconfig.json ecosystem.config.json
# on the server: unpack, npm ci, then
pm2 reload rampear-web && pm2 restart rampear-worker
```

## Going live

- [ ] **HTTPS.** Serve it at `APP_URL=https://…`: webhooks cannot reach a local machine.
- [ ] **Rates, pesos and the treasury's chain.** Configure the market rate, the fiat rail and the Tron
      node (see [Configuration](#configuration)). Register `APP_URL/api/webhooks/fiat` with the fiat
      rail, put its secret in `FIAT_RAIL_WEBHOOK_SECRET` (required in production) and the signature
      header names in `FIAT_RAIL_SIGNATURE_HEADERS`.
- [ ] **Treasury.** Create a fresh mainnet key, set `TRON_NETWORK=mainnet` and
      `TRON_TREASURY_PRIVATE_KEY`, and fund it with USDT and TRX (at least 30 TRX for energy).
- [ ] **Stellar and other networks.** Create Rampear's organization in the Cosmos Pay developer
      platform, create a mainnet API key and put it in `COSMOS_PAY_API_KEY` (empty uses the public key).
- [ ] **Accounts.** Create a Cosmos Pay Auth app whose allowed domains include `APP_URL` and put its id
      in `COSMOS_WALLET_APP_ID`.
- [ ] **Identity checks.** Complete the `KYC_*` settings and register `APP_URL/api/webhooks/kyc` with
      the provider, allowing `APP_URL`'s domain as a callback domain.
- [ ] **Email.** Set `SMTP_URL` so verification emails are sent.
- [ ] **Switch on.** Check the fees in Ajustes and load where your earnings go (Tron address, CBU/CVU,
      holder, CUIT), then set `CRYPTO_SENDS=live` and `FIAT_PAYOUTS=live` and restart both processes.
      The panel shows what is still missing.

> [!IMPORTANT]
> Keys (`FIAT_RAIL_API_KEY`, `KYC_API_KEY`, `COSMOS_AUTH_CLIENT_SECRET`, `COSMOS_PAY_API_KEY`, the
> treasury key) live only in the server's `.env`, never in the repo or in browser code.

## Known gaps

- The fiat rail's webhook payload shape is undocumented: the parser accepts the common field names
  and every delivery is stored raw for checking against the first real ones.
- The legal pages are drafts; `contactUrl` in `src/config/site.ts` is a placeholder.
- The gateway's weekly 0.5% is deducted on every operation, which covers it as long as money turns
  over within the week; it is not charged against balances held longer.
- Earnings are settled by hand each day; there is no automatic end-of-day settlement yet.
- A business account is one login: there are no team members per company yet.
- The identity provider checks a business's representative only; the company itself (CUIT, statute,
  powers) is still reviewed by an operator.
- The provider's Argentine DNI fields were not checked against a real decision yet: the DNI is
  matched against `document_number` or a CUIL in `personal_number`. Check the first real
  verifications in Usuarios.
- Bolivia (BOB charges by QR and bank payouts) is coded and stays off (`BOLIVIA_ENABLED=false`) until a
  BOB account exists.

<br>

<div align="center">
<sub>Third-party assets and their licenses are listed in <a href="THIRD_PARTY_NOTICES.md">THIRD_PARTY_NOTICES.md</a>.</sub>
</div>
