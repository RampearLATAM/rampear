import { describe, expect, it } from 'vitest';
import {
  approvalUntil,
  contractErrorMessage,
  DAY_SECONDS,
  explorerTx,
  formatUsdc,
  isDue,
  LEDGERS_PER_DAY,
  MAX_APPROVAL_LEDGERS,
  parseUsdc,
  periodLabel,
  periodOf,
  toPlan,
} from '@/lib/auto-sell';
import { recordAutoSell, findAutoSell, listAutoSells, listUserAutoSells } from '@/server/repos/auto-sell';
import { createUser } from '@/server/repos/users';

describe('USDC amounts', () => {
  it('reads dots, commas and up to seven decimals', () => {
    expect(parseUsdc('10')).toBe(100_000_000n);
    expect(parseUsdc('2,5')).toBe(25_000_000n);
    expect(parseUsdc(' 0.0000001 ')).toBe(1n);
    expect(parseUsdc('0.01')).toBe(100_000n);
  });

  it('refuses zero, negatives, too many decimals and text', () => {
    for (const text of ['0', '0.0', '-1', '1.00000001', 'diez', '', '1.2.3']) expect(parseUsdc(text)).toBeNull();
  });

  it('formats without trailing zeros', () => {
    expect(formatUsdc(100_000_000n)).toBe('10');
    expect(formatUsdc(25_000_000n)).toBe('2.5');
    expect(formatUsdc(1n)).toBe('0.0000001');
    expect(formatUsdc(parseUsdc('123.4567')!)).toBe('123.4567');
  });
});

describe('periods and approvals', () => {
  it('knows the offered periods', () => {
    expect(periodOf('week')?.seconds).toBe(7 * DAY_SECONDS);
    expect(periodOf('year')).toBeUndefined();
    expect(periodLabel(30 * DAY_SECONDS)).toBe('por mes');
    expect(periodLabel(3 * DAY_SECONDS)).toBe('cada 3 días');
  });

  it('approves the whole plan plus a day, under Stellar’s limit', () => {
    expect(approvalUntil(1000, 7 * DAY_SECONDS, 4)).toBe(1000 + 29 * LEDGERS_PER_DAY);
    expect(approvalUntil(1000, 30 * DAY_SECONDS, 120)).toBe(1000 + MAX_APPROVAL_LEDGERS);
  });
});

describe('plans', () => {
  const native = { owner: 'GAHJ6CQ7CE5NPXCYV427EW4QUBTFCTNU32FISFP2ZE4HPTQLJVVWY6NE', amount: 100_000n, period: 86_400n, next_at: 1_000n, remaining: 3, active: true };

  it('reads the contract’s Plan struct', () => {
    expect(toPlan(native)).toEqual({ owner: native.owner, amount: 100_000n, period: 86_400, nextAt: 1_000, remaining: 3, active: true });
  });

  it('is due from next_at while active with collections left', () => {
    const plan = toPlan(native);
    expect(isDue(plan, 999)).toBe(false);
    expect(isDue(plan, 1_000)).toBe(true);
    expect(isDue({ ...plan, active: false }, 2_000)).toBe(false);
    expect(isDue({ ...plan, remaining: 0 }, 2_000)).toBe(false);
  });
});

describe('contract errors', () => {
  it('turns the contract’s error codes into the customer’s words', () => {
    expect(contractErrorMessage(new Error('HostError: Error(Contract, #5)'))).toMatch(/ya tiene una venta automática/);
    expect(contractErrorMessage(new Error('HostError: Error(Contract, #8)'))).toMatch(/Todavía no es la fecha/);
    expect(contractErrorMessage(new Error('User declined access'))).toMatch(/rechazada/);
    expect(contractErrorMessage(new Error('something else'))).toMatch(/Stellar no aceptó/);
    expect(contractErrorMessage(new Error('The network refused the transaction (txInsufficientBalance)'))).toMatch(/XLM libres/);
    expect(contractErrorMessage(new Error('The network refused the transaction (txBadAuth)'))).toMatch(/mainnet/);
    expect(contractErrorMessage(new Error('The network refused the transaction (txTooLate)'))).toMatch(/tardó/);
    expect(contractErrorMessage(new Error('Transaction abc ended as NOT_FOUND'))).toMatch(/no incluyó/);
  });

  it('links mainnet by default and testnet when asked', () => {
    expect(explorerTx('ab')).toBe('https://stellar.expert/explorer/public/tx/ab');
    expect(explorerTx('ab', 'testnet')).toBe('https://stellar.expert/explorer/testnet/tx/ab');
  });
});

describe('recorded plans', () => {
  it('records a plan once, with its bank account', () => {
    const user = createUser({ email: 'auto@rampear.example', passwordHash: 'x', name: 'Ana', country: 'AR', role: 'user' });
    const input = {
      planId: 7,
      userId: user.id,
      owner: 'GAHJ6CQ7CE5NPXCYV427EW4QUBTFCTNU32FISFP2ZE4HPTQLJVVWY6NE',
      payoutCbu: '0000003100010000000001',
      payoutAlias: 'mi.alias.ok',
      payoutHolder: 'Ana Pérez',
      payoutTaxId: '27111111119',
      createdTx: 'a'.repeat(64),
    };
    expect(recordAutoSell(input)).toBe(true);
    expect(recordAutoSell({ ...input, payoutAlias: 'otro.alias' })).toBe(false);
    expect(findAutoSell(7)?.payoutAlias).toBe('mi.alias.ok');
    expect(listUserAutoSells(user.id)).toHaveLength(1);
    expect(listAutoSells()[0]).toMatchObject({ planId: 7, userEmail: 'auto@rampear.example' });
  });
});
