import type { DatabaseSync } from 'node:sqlite';

/*
 * Schema migrations, applied in order and tracked with PRAGMA user_version. Append new entries;
 * never edit one that has shipped.
 *
 * Money columns are integers in minor units: fiat in centavos, USDT in micro-USDT (6 decimals, as
 * on Tron), prices in fiat centavos per 1 USDT.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'AR',
    role TEXT NOT NULL DEFAULT 'user',
    email_verified_at INTEGER,
    kyc_status TEXT NOT NULL DEFAULT 'none',
    kyc_full_name TEXT,
    kyc_doc_number TEXT,
    kyc_tax_id TEXT,
    kyc_birth_date TEXT,
    kyc_submitted_at INTEGER,
    kyc_reviewed_at INTEGER,
    kyc_note TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX users_kyc ON users(kyc_status, kyc_submitted_at);
  CREATE UNIQUE INDEX users_tax_id ON users(kyc_tax_id) WHERE kyc_tax_id IS NOT NULL AND kyc_status IN ('pending', 'approved');

  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE email_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX email_tokens_user ON email_tokens(user_id, kind);

  CREATE TABLE orders (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
    status TEXT NOT NULL,
    fiat_currency TEXT NOT NULL,
    fiat_amount INTEGER NOT NULL,
    usdt_amount INTEGER NOT NULL,
    price INTEGER NOT NULL,
    asset_chain TEXT NOT NULL,
    asset_symbol TEXT NOT NULL,
    asset_ref TEXT NOT NULL,
    asset_amount TEXT NOT NULL,
    wallet_address TEXT,
    deposit_address TEXT,
    deposit_memo TEXT,
    payout_cbu TEXT,
    payout_alias TEXT,
    payout_holder TEXT,
    payout_tax_id TEXT,
    payout_bank_code TEXT,
    payout_account TEXT,
    gateway_swap_id TEXT,
    gateway_token TEXT,
    gateway_status TEXT,
    tx_hash TEXT,
    dest_tx_hash TEXT,
    fiat_ref TEXT,
    fiat_qr TEXT,
    note TEXT,
    retry_after INTEGER,
    expires_at INTEGER NOT NULL,
    paid_at INTEGER,
    completed_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX orders_tx_hash ON orders(side, tx_hash) WHERE tx_hash IS NOT NULL;
  CREATE INDEX orders_status ON orders(status, updated_at);
  CREATE INDEX orders_user ON orders(user_id, created_at);

  CREATE TABLE order_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT NOT NULL REFERENCES orders(id),
    type TEXT NOT NULL,
    detail TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX order_events_order ON order_events(order_id, id);

  CREATE TABLE inbound_payments (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    external_id TEXT NOT NULL,
    currency TEXT NOT NULL,
    amount INTEGER NOT NULL,
    payer_name TEXT,
    payer_ref TEXT,
    order_id TEXT REFERENCES orders(id),
    status TEXT NOT NULL,
    raw TEXT,
    created_at INTEGER NOT NULL,
    UNIQUE (source, external_id)
  );
  CREATE INDEX inbound_status ON inbound_payments(status, created_at);

  CREATE TABLE webhook_deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    signature_ok INTEGER NOT NULL,
    headers TEXT NOT NULL,
    body TEXT NOT NULL,
    outcome TEXT NOT NULL,
    detail TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id TEXT,
    action TEXT NOT NULL,
    target TEXT,
    detail TEXT,
    created_at INTEGER NOT NULL
  );
  `,
  // Business accounts: kyc_full_name and kyc_tax_id hold the company's legal name and CUIT, so
  // payment matching and payouts work unchanged; the representative who acts for it is kept apart.
  `
  ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'person' CHECK (account_type IN ('person', 'business'));
  ALTER TABLE users ADD COLUMN kyc_rep_name TEXT;
  ALTER TABLE users ADD COLUMN kyc_rep_doc_number TEXT;
  ALTER TABLE users ADD COLUMN kyc_rep_role TEXT;
  `,
  // Market pricing: each order keeps the market rate it was priced at and who gets what (ARS
  // centavos), and the owner's margin is paid out in settlements, in USDT or pesos.
  `
  ALTER TABLE orders ADD COLUMN ref_rate INTEGER;
  ALTER TABLE orders ADD COLUMN fee_gateway INTEGER;
  ALTER TABLE orders ADD COLUMN fee_weekly INTEGER;
  ALTER TABLE orders ADD COLUMN fee_otc INTEGER;
  ALTER TABLE orders ADD COLUMN margin INTEGER;
  ALTER TABLE orders ADD COLUMN margin_usdt INTEGER;
  ALTER TABLE orders ADD COLUMN settlement_id TEXT;
  CREATE INDEX orders_unsettled ON orders(status, settlement_id) WHERE margin IS NOT NULL;

  CREATE TABLE settlements (
    id TEXT PRIMARY KEY,
    currency TEXT NOT NULL CHECK (currency IN ('USDT', 'ARS')),
    amount INTEGER NOT NULL,
    margin INTEGER NOT NULL,
    orders_count INTEGER NOT NULL,
    destination TEXT NOT NULL,
    status TEXT NOT NULL,
    reference TEXT,
    note TEXT,
    actor_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  // 4: demo rows (loaded by the operator, never real money), authorized wallets, API keys.
  `
  ALTER TABLE users ADD COLUMN demo INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE orders ADD COLUMN demo INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE orders ADD COLUMN channel TEXT NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'api'));
  ALTER TABLE orders ADD COLUMN client_ref TEXT;
  ALTER TABLE inbound_payments ADD COLUMN demo INTEGER NOT NULL DEFAULT 0;
  CREATE UNIQUE INDEX orders_client_ref ON orders(user_id, client_ref) WHERE client_ref IS NOT NULL;

  CREATE TABLE wallets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chain TEXT NOT NULL,
    address TEXT NOT NULL,
    label TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (user_id, chain, address)
  );

  CREATE TABLE api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    last_used_at INTEGER,
    revoked_at INTEGER,
    created_at INTEGER NOT NULL
  );
  `,
  // Identity checks by the KYC provider (KYC): the hosted session the user goes through, its
  // last known status, and what the document said compared with the data the user entered.
  `
  ALTER TABLE users ADD COLUMN kyc_session_id TEXT;
  ALTER TABLE users ADD COLUMN kyc_session_url TEXT;
  ALTER TABLE users ADD COLUMN kyc_session_status TEXT;
  ALTER TABLE users ADD COLUMN kyc_session_at INTEGER;
  ALTER TABLE users ADD COLUMN kyc_checked_at INTEGER;
  ALTER TABLE users ADD COLUMN kyc_check TEXT;
  CREATE UNIQUE INDEX users_kyc_session ON users(kyc_session_id) WHERE kyc_session_id IS NOT NULL;
  `,
  // Cosmos accounts: the Authentik user (OIDC `sub`) behind a Rampear user, and the sign-ins in
  // flight (state, PKCE verifier, nonce, where to return and the account type asked for).
  `
  ALTER TABLE users ADD COLUMN auth_sub TEXT;
  CREATE UNIQUE INDEX users_auth_sub ON users(auth_sub) WHERE auth_sub IS NOT NULL;

  CREATE TABLE auth_requests (
    state_hash TEXT PRIMARY KEY,
    verifier TEXT NOT NULL,
    nonce TEXT NOT NULL,
    next_path TEXT NOT NULL,
    account_type TEXT NOT NULL DEFAULT 'person',
    expires_at INTEGER NOT NULL
  );
  `,
  // Cosmos Pay Auth: each customer's own wallet, made on their device. One address per network
  // family (Stellar, Solana, Tron, EVM), each proven by a signature of its key; an address belongs to
  // one customer only.
  `
  CREATE TABLE wallet_addresses (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    family TEXT NOT NULL,
    address TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, family)
  );
  CREATE UNIQUE INDEX wallet_addresses_address ON wallet_addresses(family, address);
  `,
  // Automatic sells: a plan the customer created in the Stellar contract (contracts/auto-sell), the
  // Stellar account that owns it and the bank account its pesos go to. The plan's state (amount,
  // next collection, remaining) is always read from the contract, never copied here.
  `
  CREATE TABLE auto_sell_plans (
    plan_id INTEGER PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    owner TEXT NOT NULL,
    payout_cbu TEXT NOT NULL,
    payout_alias TEXT,
    payout_holder TEXT NOT NULL,
    payout_tax_id TEXT NOT NULL,
    created_tx TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX auto_sell_plans_user ON auto_sell_plans(user_id);
  `,
];

export function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}
