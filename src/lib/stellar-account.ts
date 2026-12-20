/*
 * What a Stellar account holds, read from Horizon's account record (GET /accounts/{id}): its XLM,
 * its USDC, and whether it can receive USDC at all. An account takes USDC only after it adds a
 * USDC trustline, so a buy to an account without one would never arrive.
 *
 * Pure functions, plus one Horizon read that takes its fetch, so the browser and the tests share them.
 */

export interface HorizonBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
}

export interface StellarAsset {
  code: string;
  issuer: string;
}

export interface StellarAccountSummary {
  /** False when Horizon has no such account: it was never funded with XLM. */
  exists: boolean;
  /** XLM balance as Horizon spells it ("12.5000000"); "0" when the account does not exist. */
  xlm: string;
  /** USDC balance, or null when the account has no USDC trustline and cannot receive it. */
  usdc: string | null;
}

/** Summarizes Horizon's account record; pass null when Horizon answered 404. */
export function summarizeAccount(record: { balances?: HorizonBalance[] } | null, usdc: StellarAsset): StellarAccountSummary {
  if (!record) return { exists: false, xlm: '0', usdc: null };
  const balances = record.balances ?? [];
  const xlm = balances.find((b) => b.asset_type === 'native')?.balance ?? '0';
  const usdcLine = balances.find((b) => b.asset_code === usdc.code && b.asset_issuer === usdc.issuer);
  return { exists: true, xlm, usdc: usdcLine ? usdcLine.balance : null };
}

/** "1234.5000000" as "1.234,5" (es-AR, at most two decimals for USDC, up to seven for XLM). */
export function formatStellarAmount(amount: string, maxDecimals: number): string {
  const value = Number(amount);
  if (!Number.isFinite(value)) return amount;
  return new Intl.NumberFormat('es-AR', { maximumFractionDigits: maxDecimals }).format(value);
}

/** Shaped like a Stellar account ID (G and 55 base32 letters); its checksum is not checked. */
export function looksLikeStellarAccountId(address: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(address.trim());
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const ACCOUNT_ID_VERSION = 6 << 3;

function crc16Xmodem(bytes: number[]): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/**
 * A Stellar account ID (a public key, G…), the only kind of address a Stellar buy can go to: the
 * version byte, 32 key bytes and the CRC16 checksum that catches a mistyped letter.
 */
export function isStellarAccountId(address: string): boolean {
  const id = address.trim();
  if (!looksLikeStellarAccountId(id)) return false;
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const letter of id) {
    value = (value << 5) | BASE32.indexOf(letter);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xff);
      value &= (1 << bits) - 1;
    }
  }
  if (bytes.length !== 35 || bytes[0] !== ACCOUNT_ID_VERSION) return false;
  const crc = crc16Xmodem(bytes.slice(0, 33));
  return bytes[33] === (crc & 0xff) && bytes[34] === crc >> 8;
}

export type HorizonFetch = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** Reads an account from Horizon. A 404 is an account that was never funded; other failures throw. */
export async function readStellarAccount(horizonUrl: string, accountId: string, asset: StellarAsset, fetcher: HorizonFetch = fetch): Promise<StellarAccountSummary> {
  const response = await fetcher(`${horizonUrl}/accounts/${encodeURIComponent(accountId.trim())}`);
  if (response.status === 404) return summarizeAccount(null, asset);
  if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
  return summarizeAccount((await response.json()) as { balances?: HorizonBalance[] }, asset);
}

export interface ReceiveStatus {
  /** True when a payment of the asset to this account would arrive. */
  ready: boolean;
  message: string;
}

/** Whether a buy of an issued asset (such as USDC) can arrive at this account, in the buy screens' words. */
export function receiveStatus(summary: StellarAccountSummary, assetCode: string): ReceiveStatus {
  if (!summary.exists) {
    return {
      ready: false,
      message: `Esta cuenta todavía no existe en Stellar. Cargale XLM para activarla y agregá ${assetCode} en tu wallet antes de pagar: si no, los ${assetCode} no pueden llegar.`,
    };
  }
  if (summary.usdc === null) {
    return { ready: false, message: `Esta cuenta todavía no recibe ${assetCode}. Agregá ${assetCode} en tu wallet antes de pagar: si no, los ${assetCode} no pueden llegar.` };
  }
  return { ready: true, message: `Esta cuenta de Stellar ya recibe ${assetCode}.` };
}
