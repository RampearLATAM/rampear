/*
 * Automatic sells (contracts/auto-sell): the figures and words shared by the customer's page, the
 * operator's page and the server. Pure functions only; the contract calls live in `@/lib/soroban`.
 *
 * The contract counts USDC in its smallest unit (7 decimals), periods in seconds and the
 * approval's end as a ledger number.
 */

export const USDC_DECIMALS = 7;
const UNIT = 10n ** BigInt(USDC_DECIMALS);

export const DAY_SECONDS = 86_400;
/** Ledgers close about every five seconds. */
export const LEDGERS_PER_DAY = 17_280;
/** Stellar keeps an approval at most about six months; stay under that limit. */
export const MAX_APPROVAL_LEDGERS = 3_000_000;
/** The contract's limits (lib.rs). */
export const MAX_COUNT = 120;

export const PERIODS = [
  { id: 'week', seconds: 7 * DAY_SECONDS, label: 'Cada semana', every: 'por semana' },
  { id: 'month', seconds: 30 * DAY_SECONDS, label: 'Cada mes (30 días)', every: 'por mes' },
  { id: 'day', seconds: DAY_SECONDS, label: 'Cada día', every: 'por día' },
] as const;
export type PeriodId = (typeof PERIODS)[number]['id'];

export function periodOf(id: string): (typeof PERIODS)[number] | undefined {
  return PERIODS.find((p) => p.id === id);
}

/** How a period in seconds reads to a customer. */
export function periodLabel(seconds: number): string {
  const known = PERIODS.find((p) => p.seconds === seconds);
  if (known) return known.every;
  const days = Math.round(seconds / DAY_SECONDS);
  return days === 1 ? 'por día' : `cada ${days} días`;
}

/** "10", "10.5" or "10,5" USDC in the token's smallest unit; null when it is not a positive amount. */
export function parseUsdc(text: string): bigint | null {
  const clean = text.trim().replace(',', '.');
  const match = /^(\d{1,12})(?:\.(\d{1,7}))?$/.exec(clean);
  if (!match) return null;
  const units = BigInt(match[1]!) * UNIT + BigInt((match[2] ?? '').padEnd(USDC_DECIMALS, '0'));
  return units > 0n ? units : null;
}

/** Smallest units as a plain decimal, without trailing zeros: 105000000n → "10.5". */
export function formatUsdc(units: bigint): string {
  const sign = units < 0n ? '-' : '';
  const abs = units < 0n ? -units : units;
  const whole = abs / UNIT;
  const fraction = (abs % UNIT).toString().padStart(USDC_DECIMALS, '0').replace(/0+$/, '');
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

/**
 * The ledger the token approval lasts to: the whole plan plus a day, from the latest ledger, capped
 * under Stellar's limit. A longer plan is renewed with `renew` before this ledger.
 */
export function approvalUntil(latestLedger: number, periodSeconds: number, count: number): number {
  const planLedgers = Math.ceil((periodSeconds * count) / DAY_SECONDS) * LEDGERS_PER_DAY + LEDGERS_PER_DAY;
  return latestLedger + Math.min(planLedgers, MAX_APPROVAL_LEDGERS);
}

/** About when a ledger closes, from the latest ledger and its close time (seconds). */
export function ledgerTime(ledger: number, latestLedger: number, latestCloseSeconds: number): number {
  return latestCloseSeconds + ((ledger - latestLedger) * DAY_SECONDS) / LEDGERS_PER_DAY;
}

/** A plan as the contract returns it (`plan(plan_id)`). */
export interface AutoSellPlan {
  owner: string;
  amount: bigint;
  period: number;
  /** Seconds (ledger time) from which the next collection is allowed. */
  nextAt: number;
  remaining: number;
  active: boolean;
}

/** The contract's `Plan` struct from `scValToNative` (snake_case keys, bigint numbers). */
export function toPlan(native: unknown): AutoSellPlan {
  const p = native as { owner: string; amount: bigint; period: bigint; next_at: bigint; remaining: number; active: boolean };
  return {
    owner: String(p.owner),
    amount: BigInt(p.amount),
    period: Number(p.period),
    nextAt: Number(p.next_at),
    remaining: Number(p.remaining),
    active: Boolean(p.active),
  };
}

/** Whether `collect` would be accepted now. */
export function isDue(plan: AutoSellPlan, nowSeconds: number): boolean {
  return plan.active && plan.remaining > 0 && nowSeconds >= plan.nextAt;
}

/** The contract's errors (lib.rs `Error`), in the customer's words. */
const CONTRACT_ERRORS: Record<number, string> = {
  1: 'El monto tiene que ser mayor que cero.',
  2: 'La frecuencia tiene que ser de un día a un año.',
  3: `La cantidad de ventas tiene que ser de 1 a ${MAX_COUNT}.`,
  4: 'La primera venta no puede ser en más de un año.',
  5: 'Esta cuenta ya tiene una venta automática activa. Cancelala para crear otra.',
  6: 'No encontramos esa venta automática.',
  7: 'Esta venta automática ya terminó o fue cancelada.',
  8: 'Todavía no es la fecha de esta venta.',
  9: 'El total de la venta automática es demasiado grande.',
};

/** A readable message for a failed contract call: the contract's own error when there is one. */
export function contractErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  const code = /Error\(Contract, #(\d+)\)/.exec(text)?.[1];
  if (code && CONTRACT_ERRORS[Number(code)]) return CONTRACT_ERRORS[Number(code)]!;
  // Refused when sent (soroban.ts puts the result code in the message).
  if (/txInsufficientBalance/.test(text)) {
    return 'Tu cuenta no tiene XLM libres para la comisión de la red. Stellar reserva 0,5 XLM por cada activo de la cuenta: cargale al menos 1 XLM y volvé a intentar.';
  }
  if (/txBadAuth|txBadAuthExtra/.test(text)) return 'La firma no corresponde a esta cuenta o a esta red. Revisá que tu wallet esté en Stellar mainnet y en esta cuenta.';
  if (/ended as NOT_FOUND/.test(text)) return 'Stellar no incluyó la transacción a tiempo (la red estaba congestionada). No se movió nada: probá de nuevo.';
  if (/txTooLate|txBadSeq/.test(text)) return 'La firma tardó demasiado o la cuenta cambió en el medio. Probá de nuevo.';
  if (/resulting balance is not within the allowed range|balance is not sufficient|insufficient/i.test(text)) {
    return 'La cuenta no tiene USDC suficientes para esta venta.';
  }
  if (/trustline|trust line/i.test(text)) return 'La cuenta todavía no recibe USDC. Agregá USDC en tu wallet y volvé a intentar.';
  if (/Account not found/i.test(text)) return 'Esta cuenta todavía no existe en Stellar. Cargale XLM para activarla.';
  if (/reject|declin|denied|cancel/i.test(text)) return 'La firma fue rechazada en la wallet.';
  return 'Stellar no aceptó la operación. Probá de nuevo en un rato.';
}

/** stellar.expert's page for a transaction or a contract ('public' is mainnet). */
export const explorerTx = (hash: string, network = 'public') => `https://stellar.expert/explorer/${network}/tx/${hash}`;
export const explorerContract = (id: string, network = 'public') => `https://stellar.expert/explorer/${network}/contract/${id}`;
