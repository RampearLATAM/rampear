import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { loadSigners, proofChallenge, verifyProof, type AccountSigners } from '@/server/domain/stellar-proof';

const DOMAIN = 'rampear.dev.ar';
const owner = Keypair.random();
const stranger = Keypair.random();
const cosigner = Keypair.random();

/** An account whose only signer is its master key, weight 1, thresholds 0. */
const plain = async (): Promise<AccountSigners> => ({ signers: [{ key: owner.publicKey(), weight: 1 }], mediumThreshold: 0 });

function sign(challenge: string, ...keypairs: Keypair[]): string {
  const tx = TransactionBuilder.fromXdr(challenge, Networks.PUBLIC);
  for (const k of keypairs) tx.sign(k);
  return tx.toXdr();
}
const challenge = (user: string, account = owner.publicKey()) => proofChallenge(user, account, 'public', DOMAIN);
const verify = (user: string, signed: string, signers: () => Promise<AccountSigners | null> = plain, account = owner.publicKey(), network: 'public' | 'testnet' = 'public') =>
  verifyProof(user, account, signed, network, DOMAIN, signers);

describe('Stellar account proofs', () => {
  it('names the site in the challenge, SEP-10 style', () => {
    const tx = TransactionBuilder.fromXdr(challenge('user-0'), Networks.PUBLIC) as { operations: { name?: string }[]; sequence: string };
    expect(tx.operations[0]!.name).toBe('rampear.dev.ar auth');
    expect(tx.sequence).toBe('0');
  });

  it('accepts the account’s own signature once', async () => {
    const signed = sign(challenge('user-1'), owner);
    expect(await verify('user-1', signed)).toBe(true);
    expect(await verify('user-1', signed)).toBe(false);
  });

  it('refuses another key, another user, another account, another network or another site', async () => {
    const c = challenge('user-2');
    expect(await verify('user-2', sign(c, stranger))).toBe(false);
    expect(await verify('user-3', sign(c, owner))).toBe(false);
    expect(await verify('user-2', sign(c, owner), plain, stranger.publicKey())).toBe(false);
    expect(await verify('user-2', sign(c, owner), plain, owner.publicKey(), 'testnet')).toBe(false);
    expect(await verifyProof('user-2', owner.publicKey(), sign(c, owner), 'public', 'evil.example', plain)).toBe(false);
    expect(await verify('user-2', sign(c, owner))).toBe(true);
  });

  it('counts only current signers, up to the medium threshold', async () => {
    // Master key removed (weight 0), a cosigner controls the account.
    const rotated = async (): Promise<AccountSigners> => ({ signers: [{ key: owner.publicKey(), weight: 0 }, { key: cosigner.publicKey(), weight: 1 }], mediumThreshold: 1 });
    expect(await verify('user-6', sign(challenge('user-6'), owner), rotated)).toBe(false);
    expect(await verify('user-6', sign(challenge('user-6'), cosigner), rotated)).toBe(true);
    // Two signers needed.
    const multisig = async (): Promise<AccountSigners> => ({ signers: [{ key: owner.publicKey(), weight: 1 }, { key: cosigner.publicKey(), weight: 1 }], mediumThreshold: 2 });
    expect(await verify('user-7', sign(challenge('user-7'), owner), multisig)).toBe(false);
    expect(await verify('user-7', sign(challenge('user-7'), owner, cosigner), multisig)).toBe(true);
    // No such account.
    expect(await verify('user-8', sign(challenge('user-8'), owner), async () => null)).toBe(false);
  });

  it('refuses an older challenge once a newer one was handed out, and garbage', async () => {
    const first = challenge('user-4');
    challenge('user-4');
    expect(await verify('user-4', sign(first, owner))).toBe(false);
    challenge('user-5');
    expect(await verify('user-5', 'not xdr')).toBe(false);
  });

  it('reads signers and the medium threshold from Horizon', async () => {
    const urls: string[] = [];
    const fetcher = (async (url: string) => {
      urls.push(url);
      return new Response(
        JSON.stringify({
          signers: [
            { key: owner.publicKey(), weight: 1, type: 'ed25519_public_key' },
            { key: 'XHASH', weight: 1, type: 'sha256_hash' },
          ],
          thresholds: { med_threshold: 2 },
        }),
      );
    }) as typeof fetch;
    expect(await loadSigners(owner.publicKey(), 'public', fetcher)).toEqual({ signers: [{ key: owner.publicKey(), weight: 1 }], mediumThreshold: 2 });
    expect(urls[0]).toBe(`https://horizon.stellar.org/accounts/${owner.publicKey()}`);
    expect(await loadSigners(owner.publicKey(), 'public', (async () => new Response('', { status: 404 })) as typeof fetch)).toBeNull();
  });
});
