import { Keypair, Networks, TransactionBuilder } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { proofChallenge, verifyProof } from '@/server/domain/stellar-proof';

const owner = Keypair.random();
const stranger = Keypair.random();

function sign(challenge: string, keypair: Keypair): string {
  const tx = TransactionBuilder.fromXdr(challenge, Networks.PUBLIC);
  tx.sign(keypair);
  return tx.toXdr();
}

describe('Stellar account proofs', () => {
  it('accepts the account’s own signature once', () => {
    const signed = sign(proofChallenge('user-1', owner.publicKey(), 'public'), owner);
    expect(verifyProof('user-1', owner.publicKey(), signed, 'public')).toBe(true);
    expect(verifyProof('user-1', owner.publicKey(), signed, 'public')).toBe(false);
  });

  it('refuses another key, another user, another account or another network', () => {
    const challenge = proofChallenge('user-2', owner.publicKey(), 'public');
    expect(verifyProof('user-2', owner.publicKey(), sign(challenge, stranger), 'public')).toBe(false);
    expect(verifyProof('user-3', owner.publicKey(), sign(challenge, owner), 'public')).toBe(false);
    expect(verifyProof('user-2', stranger.publicKey(), sign(challenge, owner), 'public')).toBe(false);
    expect(verifyProof('user-2', owner.publicKey(), sign(challenge, owner), 'testnet')).toBe(false);
    expect(verifyProof('user-2', owner.publicKey(), sign(challenge, owner), 'public')).toBe(true);
  });

  it('refuses an older challenge once a newer one was handed out', () => {
    const first = proofChallenge('user-4', owner.publicKey(), 'public');
    proofChallenge('user-4', owner.publicKey(), 'public');
    expect(verifyProof('user-4', owner.publicKey(), sign(first, owner), 'public')).toBe(false);
  });

  it('refuses garbage', () => {
    proofChallenge('user-5', owner.publicKey(), 'public');
    expect(verifyProof('user-5', owner.publicKey(), 'not xdr', 'public')).toBe(false);
  });
});
