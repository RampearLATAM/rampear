# Rampear on Stellar mainnet

Rampear's automatic sells run on a Soroban contract on Stellar mainnet. A customer lets Rampear take
a fixed amount of USDC from their own Stellar account once per period, and Rampear pays the pesos
to their bank account each time. The USDC stays in the customer's account until each sell.

The frontend calls the contract straight from the browser. Each person signs with their own Stellar
wallet, which Cosmos Pay's web client (`@cosmosapp/pay_sdk/web`) finds. Rampear never holds a key.

## Contract

| | |
|---|---|
| Contract | [`CAHYEZODU43MSNXDU3DQKDPE54VXW7MFP7TKU7DPVFNKF7Q5LXXTQF4D`](https://stellar.expert/explorer/public/contract/CAHYEZODU43MSNXDU3DQKDPE54VXW7MFP7TKU7DPVFNKF7Q5LXXTQF4D) |
| Source | [`contracts/auto-sell/src/lib.rs`](../contracts/auto-sell/src/lib.rs) |
| Token | USDC (Circle), Stellar Asset Contract `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` |
| Admin and treasury | `GAHJ6CQ7CE5NPXCYV427EW4QUBTFCTNU32FISFP2ZE4HPTQLJVVWY6NE` |
| Deploy | [upload](https://stellar.expert/explorer/public/tx/8373fcea4faaf8aeeaf1e15911d86435bd9b6c944ec568a2f42b20cabfd40bba) and [create](https://stellar.expert/explorer/public/tx/504b675458cadf6eb66fb304da34c1f7e383f4abddaacec8f60c985aad5cd3d0) transactions |

## How the frontend calls it

Every call goes through [`src/lib/soroban.ts`](../src/lib/soroban.ts), which the pages load lazily.

- **Writes.** [`invokeContract`](../src/lib/soroban.ts#L76) builds the transaction for the signer's
  account. The Soroban RPC simulates and assembles it, and the wallet signs it. Then it is sent, and
  the page follows it until the ledger takes it.
- **Signing.** The wallet signs through
  [`stellarWalletPicker`](../src/scripts/stellar-wallet.ts#L36), Cosmos Pay's wallet adapter with the
  mainnet passphrase.
- **Reads.** [`readContract`](../src/lib/soroban.ts#L59) only simulates, so nothing is signed or
  sent. The customer's page reads `plan_of` and `plan`. The server reads `plan`, `admin` and
  `treasury` through [`src/server/integrations/auto-sell.ts`](../src/server/integrations/auto-sell.ts).
- **Configuration.** `AUTO_SELL_CONTRACT_ID` and `STELLAR_RPC_URL` (`.env`) turn the pages on.

## The five functions

### 1. `create_plan(owner, amount, period, first_at, count, approval_until) -> u64`

**What it does.** It starts an automatic sell: `amount` USDC every `period` seconds, `count` times,
with the first sell due at `first_at` (the frontend sends 0, which means now). With the same signature, it approves the contract on USDC for the
plan's total until ledger `approval_until`. It returns the plan id. Each customer can have one plan.

**Where.** Screen **Venta automática** (`/app/venta-automatica`), form "Activar venta automática",
button **Activar y firmar**
([`src/pages/app/venta-automatica.astro#L144`](../src/pages/app/venta-automatica.astro#L144)).

**Called from.** [`src/scripts/auto-sell.ts#L138-L148`](../src/scripts/auto-sell.ts#L138-L148).
Before the customer signs, the server checks that the bank account is in their name. The wallet
also signs a challenge that is never sent to the network, which proves the Stellar account is the
customer's. Afterwards, with that proof, the server records which customer owns the plan id.

### 2. `renew(plan_id, approval_until)`

**What it does.** It approves the contract again for what is left of the plan (`amount` times the
sells remaining). A Stellar approval lasts about six months at most. Only the plan's owner can sign
it.

**Where.** Screen **Venta automática**, card "Tu venta automática", button **Renovar autorización**
([`src/pages/app/venta-automatica.astro#L134`](../src/pages/app/venta-automatica.astro#L134)).

**Called from.** [`src/scripts/auto-sell.ts#L167`](../src/scripts/auto-sell.ts#L167).

### 3. `collect(plan_id) -> i128`

**What it does.** It moves one period's `amount` of USDC from the customer's account to Rampear's
treasury. Only the contract admin can sign it. The contract refuses it before the period is due,
twice in a period, or after the last sell. It returns the amount taken. The operator then pays the
pesos to the bank account the page shows.

**Where.** Operator screen **Ventas automáticas** (`/admin/ventas-automaticas`), plans table, button
**Cobrar** on a plan that is due
([`src/pages/admin/ventas-automaticas.astro#L181`](../src/pages/admin/ventas-automaticas.astro#L181)).

**Called from.** [`src/scripts/auto-sell-admin.ts#L81`](../src/scripts/auto-sell-admin.ts#L81).

### 4. `set_treasury(treasury)`

**What it does.** It sets the Stellar account that receives every collection. Only the contract admin
can sign it.

**Where.** Operator screen **Ventas automáticas**, card "Tesorería", button **Guardar en el contrato**
([`src/pages/admin/ventas-automaticas.astro#L122`](../src/pages/admin/ventas-automaticas.astro#L122)).

**Called from.** [`src/scripts/auto-sell-admin.ts#L102`](../src/scripts/auto-sell-admin.ts#L102).

### 5. `cancel(plan_id)`

**What it does.** It ends the plan and revokes the USDC approval (approve 0) in the same call. Only
the plan's owner can sign it, at any time.

**Where.** Screen **Venta automática**, card "Tu venta automática", button **Cancelar venta
automática**
([`src/pages/app/venta-automatica.astro#L135`](../src/pages/app/venta-automatica.astro#L135)).

**Called from.** [`src/scripts/auto-sell.ts#L181`](../src/scripts/auto-sell.ts#L181).

## Mainnet transactions

One mainnet transaction per function, each sent from the frontend.

| Function | Screen | Transaction |
|---|---|---|
| `create_plan` | Venta automática | pending |
| `renew` | Venta automática | pending |
| `collect` | Ventas automáticas (operator) | pending |
| `set_treasury` | Ventas automáticas (operator) | pending |
| `cancel` | Venta automática | pending |

## Trying it on testnet

The same pages run against the testnet contract
[`CBUK5V62…CTRNW`](https://stellar.expert/explorer/testnet/contract/CBUK5V62JYKIVUB3LCZQU32SADIVNVRUCVL2P2CQX4GUAMI77ISCTRNW)
with these settings:

```sh
AUTO_SELL_CONTRACT_ID=CBUK5V62JYKIVUB3LCZQU32SADIVNVRUCVL2P2CQX4GUAMI77ISCTRNW
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_NETWORK=testnet
```
