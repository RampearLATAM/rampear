import { existsSync } from 'node:fs';
import { z } from 'zod';

/*
 * Server configuration, read once from process.env. The web server (Astro) and the worker (tsx)
 * both import this module, so it loads .env itself instead of relying on Vite's import.meta.env.
 * Nothing here may ever reach browser code: it holds the providers' keys and the treasury key.
 *
 * No provider is named or addressed in the code: every endpoint, header and display name comes from
 * the environment (see .env.example). A feature whose provider is not configured stays off, and the
 * admin overview lists what is missing.
 */
if (!process.env.RAMPEAR_SKIP_ENV_FILE && !process.env.RAMPEAR_ENV_LOADED && existsSync('.env')) {
  process.loadEnvFile('.env');
  process.env.RAMPEAR_ENV_LOADED = '1';
}

const flag = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));
const mode = z.enum(['dry-run', 'live']).default('dry-run');
/** A comma-separated list of HTTP header names, lower-cased. */
const headerList = z
  .string()
  .optional()
  .transform((v) => (v ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
const headerName = optional.pipe(z.string().regex(/^[A-Za-z0-9-]+$/, 'an HTTP header name').optional());

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  APP_URL: z.url().default('http://localhost:4330'),
  DATABASE_PATH: z.string().default('data/rampear.db'),
  ADMIN_EMAILS: z
    .string()
    .optional()
    .transform((v) => (v ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)),

  FIAT_PAYOUTS: mode,
  CRYPTO_SENDS: mode,

  // The fiat rail: the payments provider that holds the peso (and boliviano) accounts, sends
  // transfers and reports deposits by webhook. Its API takes a bearer key.
  FIAT_RAIL_NAME: optional,
  FIAT_RAIL_API_URL: z.url().optional(),
  FIAT_RAIL_API_KEY: optional,
  FIAT_RAIL_ARS_ACCOUNT_ID: optional,
  FIAT_RAIL_WEBHOOK_SECRET: optional,
  // Headers that carry the webhook's HMAC, tried in order.
  FIAT_RAIL_SIGNATURE_HEADERS: headerList,
  BOLIVIA_ENABLED: flag,
  FIAT_RAIL_BOB_ACCOUNT_ID: optional,

  // Rampear runs on mainnet only; Nile stays available for the test suite.
  TRON_NETWORK: z.enum(['mainnet', 'nile']).default('mainnet'),
  TRON_TREASURY_PRIVATE_KEY: optional,
  // A Tron full node's HTTP API (wallet/ and v1/ routes); the key goes in TRON_API_KEY_HEADER.
  TRON_API_URL: z.url().optional(),
  TRON_API_KEY: optional,
  TRON_API_KEY_HEADER: headerName,
  TRON_USDT_CONTRACT: optional,
  TRON_FEE_LIMIT_SUN: z.coerce.number().int().positive().default(40_000_000),

  COSMOS_GATEWAY_URL: z.url().optional(),
  COSMOS_PAY_API_KEY: optional,

  // Identity checks (KYC): document plus selfie on the identity provider's hosted page. Without
  // its URL, key and workflow the operator reviews identities by hand. KYC_SIGNATURE_HEADER is the
  // webhook signature's header (its -v2 and -simple variants are read too), KYC_TIMESTAMP_HEADER
  // the signed timestamp's. KYC_TEST_MODE marks a sandbox account on the admin overview.
  KYC_PROVIDER_NAME: optional,
  KYC_API_URL: z.url().optional(),
  KYC_API_KEY: optional,
  KYC_API_KEY_HEADER: headerName,
  KYC_WORKFLOW_ID: optional,
  KYC_WEBHOOK_SECRET: optional,
  KYC_SIGNATURE_HEADER: headerName,
  KYC_TIMESTAMP_HEADER: headerName,
  KYC_TEST_MODE: flag,

  // Cosmos accounts: sign-in and sign-up through Cosmos's Authentik (OpenID Connect, confidential
  // client with PKCE). With issuer, client id and secret set, Rampear's own email-and-password
  // accounts are switched off. COSMOS_AUTH_SIGNUP_FLOW names the Authentik enrollment flow that
  // "Crear cuenta" opens directly; empty sends people to the sign-in page, which links to it.
  COSMOS_AUTH_ISSUER: z.url().optional(),
  COSMOS_AUTH_CLIENT_ID: optional,
  COSMOS_AUTH_CLIENT_SECRET: optional,
  COSMOS_AUTH_REDIRECT_URI: z.url().optional(),
  COSMOS_AUTH_SIGNUP_FLOW: optional,

  // Cosmos Pay Auth (dev.cosmospay.lat > Auth): sign-in with Google or an emailed code, and a wallet
  // the customer makes on their own device. COSMOS_WALLET_APP_ID is the app's public id; with it set,
  // accounts are made and opened there (it takes precedence over COSMOS_AUTH_*), and Rampear's own
  // email-and-password accounts are switched off. The API is the gateway's unless set apart.
  COSMOS_WALLET_APP_ID: optional.pipe(z.string().regex(/^app_[0-9a-f]{24}$/).optional()),
  COSMOS_WALLET_API_URL: z.url().optional(),
  COSMOS_WALLET_KEY_ENV: z.enum(['prod', 'dev']).default('prod'),

  // Automatic sells (contracts/auto-sell) on Stellar mainnet: the deployed contract and a Soroban
  // RPC that answers browsers (CORS). The customer's and the operator's pages call the contract from
  // the browser, signed by their own wallet; without both values the pages stay off. STELLAR_NETWORK
  // is 'testnet' only to try the pages against the testnet contract.
  STELLAR_NETWORK: z.enum(['public', 'testnet']).default('public'),
  AUTO_SELL_CONTRACT_ID: optional.pipe(z.string().regex(/^C[A-Z2-7]{55}$/, 'a Stellar contract id').optional()),
  STELLAR_RPC_URL: z.url().optional(),

  // Live USDT/ARS quotes from Argentine exchanges: { [exchange]: { ask, bid, time } }. Read only;
  // without it no price can be quoted.
  MARKET_RATE_URL: z.url().optional(),

  SMTP_URL: optional,
  MAIL_FROM: z.string().default('Rampear <hola@rampear.example>'),

  WORKER_INTERVAL_MS: z.coerce.number().int().min(1000).default(10_000),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
}

const raw = parsed.data;

// Facts of each Tron network (USDT's contract, the public explorer), not a provider: the node API is
// TRON_API_URL.
const TRON_NETWORKS = {
  mainnet: { usdt: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t', explorer: 'https://tronscan.org/#/transaction/' },
  nile: { usdt: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf', explorer: 'https://nile.tronscan.org/#/transaction/' },
} as const;

const trimSlash = (url: string | undefined) => url?.replace(/\/+$/, '');
const walletAuthApi = trimSlash(raw.COSMOS_WALLET_API_URL ?? raw.COSMOS_GATEWAY_URL);

export const env = {
  ...raw,
  isProduction: raw.NODE_ENV === 'production',
  secureCookies: raw.APP_URL.startsWith('https://'),
  boliviaEnabled: raw.BOLIVIA_ENABLED && Boolean(raw.FIAT_RAIL_BOB_ACCOUNT_ID),
  fiatRailName: raw.FIAT_RAIL_NAME ?? 'proveedor de pagos',
  fiatRailConfigured: Boolean(raw.FIAT_RAIL_API_URL && raw.FIAT_RAIL_API_KEY),
  kycProviderName: raw.KYC_PROVIDER_NAME ?? 'proveedor de identidad',
  idCheckEnabled: Boolean(raw.KYC_API_URL && raw.KYC_API_KEY && raw.KYC_API_KEY_HEADER && raw.KYC_WORKFLOW_ID),
  autoSellEnabled: Boolean(raw.AUTO_SELL_CONTRACT_ID && raw.STELLAR_RPC_URL),
  walletAuthEnabled: Boolean(raw.COSMOS_WALLET_APP_ID && walletAuthApi),
  walletAuthApi: walletAuthApi ?? '',
  gatewayUrl: trimSlash(raw.COSMOS_GATEWAY_URL),
  // The Authentik sign-in only when Cosmos Pay Auth is not configured.
  cosmosAuthEnabled: !raw.COSMOS_WALLET_APP_ID && Boolean(raw.COSMOS_AUTH_ISSUER && raw.COSMOS_AUTH_CLIENT_ID && raw.COSMOS_AUTH_CLIENT_SECRET),
  tron: {
    network: raw.TRON_NETWORK,
    apiUrl: trimSlash(raw.TRON_API_URL),
    usdtContract: raw.TRON_USDT_CONTRACT ?? TRON_NETWORKS[raw.TRON_NETWORK].usdt,
    explorerTx: TRON_NETWORKS[raw.TRON_NETWORK].explorer,
  },
  // The gateway settles on mainnet only, so other networks are offered only with a mainnet treasury.
  gatewayEnabled: raw.TRON_NETWORK === 'mainnet' && Boolean(raw.COSMOS_GATEWAY_URL),
};

/** A setting a call cannot do without; throws a plain error naming it when it is missing. */
export function required<T>(value: T | undefined, name: string): T {
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

export type Env = typeof env;

/** Problems that block live money movement; shown on the admin overview and enforced by the worker. */
export function liveModeProblems(): string[] {
  const problems: string[] = [];
  if (env.FIAT_PAYOUTS === 'live') {
    if (!env.FIAT_RAIL_API_URL) problems.push('FIAT_PAYOUTS=live needs FIAT_RAIL_API_URL');
    if (!env.FIAT_RAIL_API_KEY) problems.push('FIAT_PAYOUTS=live needs FIAT_RAIL_API_KEY');
    if (!env.FIAT_RAIL_ARS_ACCOUNT_ID) problems.push('FIAT_PAYOUTS=live needs FIAT_RAIL_ARS_ACCOUNT_ID');
  }
  if (env.CRYPTO_SENDS === 'live') {
    if (!env.TRON_TREASURY_PRIVATE_KEY) problems.push('CRYPTO_SENDS=live needs TRON_TREASURY_PRIVATE_KEY');
    if (!env.TRON_API_URL) problems.push('CRYPTO_SENDS=live needs TRON_API_URL');
  }
  if (env.isProduction && !env.FIAT_RAIL_WEBHOOK_SECRET) problems.push('Production needs FIAT_RAIL_WEBHOOK_SECRET');
  if (env.FIAT_RAIL_WEBHOOK_SECRET && env.FIAT_RAIL_SIGNATURE_HEADERS.length === 0) {
    problems.push('FIAT_RAIL_WEBHOOK_SECRET needs FIAT_RAIL_SIGNATURE_HEADERS: every deposit notification is refused meanwhile');
  }
  return problems;
}

/** Configuration gaps of the Cosmos accounts sign-in; shown on the admin overview. */
export function authProblems(): string[] {
  if (env.walletAuthEnabled) return [];
  const set = [env.COSMOS_AUTH_ISSUER, env.COSMOS_AUTH_CLIENT_ID, env.COSMOS_AUTH_CLIENT_SECRET].filter(Boolean).length;
  if (set > 0 && set < 3) return ['Cosmos accounts need COSMOS_AUTH_ISSUER, COSMOS_AUTH_CLIENT_ID and COSMOS_AUTH_CLIENT_SECRET: Rampear accounts with a password are used meanwhile'];
  if (!env.cosmosAuthEnabled && env.isProduction) return ['Cosmos accounts are not configured: people sign up with an email and password on Rampear'];
  return [];
}

/** Configuration gaps of the identity checks; shown on the admin overview, never blocking money. */
export function kycProblems(): string[] {
  const problems: string[] = [];
  if (env.KYC_API_KEY && !env.idCheckEnabled) {
    const missing = (['KYC_API_URL', 'KYC_API_KEY_HEADER', 'KYC_WORKFLOW_ID'] as const).filter((k) => !env[k]);
    problems.push(`KYC_API_KEY is set but ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} missing: identities are reviewed by hand`);
  }
  if (env.idCheckEnabled && !env.KYC_WEBHOOK_SECRET) problems.push('KYC_WEBHOOK_SECRET is missing: identity webhooks are refused in production and results arrive by polling only');
  if (env.KYC_WEBHOOK_SECRET && !(env.KYC_SIGNATURE_HEADER && env.KYC_TIMESTAMP_HEADER)) {
    problems.push('KYC_WEBHOOK_SECRET needs KYC_SIGNATURE_HEADER and KYC_TIMESTAMP_HEADER: identity webhooks are refused meanwhile');
  }
  return problems;
}

/** Providers left unconfigured, so their feature is off; shown on the admin overview. */
export function providerProblems(): string[] {
  const problems: string[] = [];
  if (!env.MARKET_RATE_URL) problems.push('MARKET_RATE_URL is not set: no price can be quoted');
  if (!env.fiatRailConfigured) problems.push('FIAT_RAIL_API_URL and FIAT_RAIL_API_KEY are not set: no peso deposit account, alias lookup or payout');
  if (!env.TRON_API_URL) problems.push('TRON_API_URL is not set: USDT on Tron cannot be read or sent');
  if (env.TRON_API_KEY && !env.TRON_API_KEY_HEADER) problems.push('TRON_API_KEY needs TRON_API_KEY_HEADER: the key is not sent meanwhile');
  if (!env.COSMOS_GATEWAY_URL) problems.push('COSMOS_GATEWAY_URL is not set: only USDT on Tron is offered');
  return problems;
}
