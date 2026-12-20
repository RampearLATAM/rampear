import { randomBytes } from 'node:crypto';
import { Account, BASE_FEE, FeeBumpTransaction, Keypair, Networks, Operation, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';

/*
 * Proof that a signed-in user controls a Stellar account, in the manner of SEP-10: the server hands
 * out a transaction that can never be submitted (sequence 0, one manage_data entry carrying a
 * random nonce, short time bounds), the account's wallet signs it, and the server checks the
 * signature with the account's public key. Nonces live in memory, one per user, for ten minutes.
 */

const DATA_NAME = 'rampear proof';
const TTL_SECONDS = 600;

type Network = 'public' | 'testnet';
const PASSPHRASES: Record<Network, string> = { public: Networks.PUBLIC, testnet: Networks.TESTNET };

const pending = new Map<string, { account: string; nonce: string; expiresAt: number }>();

/** A fresh challenge for `account`, to be signed by that account's wallet (never sent to the network). */
export function proofChallenge(userId: string, account: string, network: Network): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  for (const [key, entry] of pending) if (entry.expiresAt < nowSeconds) pending.delete(key);
  const nonce = randomBytes(48).toString('base64');
  pending.set(userId, { account, nonce, expiresAt: nowSeconds + TTL_SECONDS });
  return new TransactionBuilder(new Account(account, '-1'), { fee: BASE_FEE, networkPassphrase: PASSPHRASES[network] })
    .addOperation(Operation.manageData({ name: DATA_NAME, value: nonce, source: account }))
    .setTimebounds(nowSeconds, nowSeconds + TTL_SECONDS)
    .build()
    .toXdr();
}

/**
 * Whether `signedXdr` is this user's latest challenge for `account`, unexpired and signed by
 * `account`. A challenge proves once: it is forgotten after a successful check.
 */
export function verifyProof(userId: string, account: string, signedXdr: string, network: Network): boolean {
  const entry = pending.get(userId);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!entry || entry.account !== account || entry.expiresAt < nowSeconds) return false;
  let parsed: Transaction | FeeBumpTransaction;
  try {
    parsed = TransactionBuilder.fromXdr(signedXdr, PASSPHRASES[network]);
  } catch {
    return false;
  }
  if (parsed instanceof FeeBumpTransaction) return false;
  const tx = parsed;
  if (tx.source !== account || tx.sequence !== '0' || tx.operations.length !== 1) return false;
  const op = tx.operations[0]!;
  if (op.type !== 'manageData' || op.name !== DATA_NAME || op.source !== account || !op.value || Buffer.from(op.value).toString() !== entry.nonce) return false;
  if (!tx.timeBounds || Number(tx.timeBounds.maxTime) < nowSeconds) return false;
  const key = Keypair.fromPublicKey(account);
  const hash = tx.hash();
  const signed = tx.signatures.some((s) => key.verify(hash, s.signature));
  if (signed) pending.delete(userId);
  return signed;
}
