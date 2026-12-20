import { describe, expect, it } from 'vitest';
import { formatStellarAmount, isStellarAccountId, looksLikeStellarAccountId, readStellarAccount, receiveStatus, summarizeAccount, type HorizonFetch } from '@/lib/stellar-account';

const USDC = { code: 'USDC', issuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN' };

describe('stellar account summary', () => {
  it('reads XLM and USDC when the account trusts USDC', () => {
    const summary = summarizeAccount(
      {
        balances: [
          { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: USDC.issuer, balance: '25.5000000' },
          { asset_type: 'native', balance: '3.2100000' },
        ],
      },
      USDC,
    );
    expect(summary).toEqual({ exists: true, xlm: '3.2100000', usdc: '25.5000000' });
  });

  it('reports no USDC trustline, and ignores a USDC from another issuer', () => {
    const summary = summarizeAccount(
      {
        balances: [
          { asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5', balance: '99.0000000' },
          { asset_type: 'native', balance: '10.0000000' },
        ],
      },
      USDC,
    );
    expect(summary).toEqual({ exists: true, xlm: '10.0000000', usdc: null });
  });

  it('marks an account Horizon does not know as not existing', () => {
    expect(summarizeAccount(null, USDC)).toEqual({ exists: false, xlm: '0', usdc: null });
  });

  it('formats amounts the Argentine way', () => {
    expect(formatStellarAmount('1234.5000000', 2)).toBe('1.234,5');
    expect(formatStellarAmount('0.0000100', 7)).toBe('0,00001');
    expect(formatStellarAmount('not a number', 2)).toBe('not a number');
  });
});

const ACCOUNT = 'GAHJ6CQ7CE5NPXCYV427EW4QUBTFCTNU32FISFP2ZE4HPTQLJVVWY6NE';
const answer = (status: number, body: unknown = {}): HorizonFetch => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe('stellar account readiness', () => {
  it('accepts only Stellar account IDs', () => {
    expect(isStellarAccountId(ACCOUNT)).toBe(true);
    expect(isStellarAccountId(` ${ACCOUNT} `)).toBe(true);
    expect(isStellarAccountId(ACCOUNT.toLowerCase())).toBe(false);
    expect(isStellarAccountId('TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t')).toBe(false);
    expect(isStellarAccountId('CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75')).toBe(false);
    expect(isStellarAccountId(USDC.issuer)).toBe(true);
  });

  it('catches a mistyped letter with the checksum', () => {
    const typo = `${ACCOUNT.slice(0, 20)}${ACCOUNT[20] === 'A' ? 'B' : 'A'}${ACCOUNT.slice(21)}`;
    expect(looksLikeStellarAccountId(typo)).toBe(true);
    expect(isStellarAccountId(typo)).toBe(false);
  });

  it('reads the account from Horizon', async () => {
    const urls: string[] = [];
    const fetcher: HorizonFetch = async (url) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => ({ balances: [{ asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: USDC.issuer, balance: '1.0000000' }, { asset_type: 'native', balance: '2.0000000' }] }) };
    };
    expect(await readStellarAccount('https://horizon.example', ` ${ACCOUNT}`, USDC, fetcher)).toEqual({ exists: true, xlm: '2.0000000', usdc: '1.0000000' });
    expect(urls).toEqual([`https://horizon.example/accounts/${ACCOUNT}`]);
  });

  it('treats a Horizon 404 as an account that does not exist yet', async () => {
    expect(await readStellarAccount('https://horizon.example', ACCOUNT, USDC, answer(404))).toEqual({ exists: false, xlm: '0', usdc: null });
  });

  it('throws when Horizon fails', async () => {
    await expect(readStellarAccount('https://horizon.example', ACCOUNT, USDC, answer(503))).rejects.toThrow('503');
  });

  it('warns before paying when the asset cannot arrive', () => {
    const missing = receiveStatus({ exists: false, xlm: '0', usdc: null }, 'USDC');
    expect(missing.ready).toBe(false);
    expect(missing.message).toContain('todavía no existe en Stellar');
    const untrusted = receiveStatus({ exists: true, xlm: '5.0000000', usdc: null }, 'USDC');
    expect(untrusted.ready).toBe(false);
    expect(untrusted.message).toContain('todavía no recibe USDC');
    expect(receiveStatus({ exists: true, xlm: '5.0000000', usdc: '0.0000000' }, 'USDC')).toEqual({ ready: true, message: 'Esta cuenta de Stellar ya recibe USDC.' });
  });
});
