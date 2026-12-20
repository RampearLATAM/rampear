import { randomBytes } from 'node:crypto';
import { HORIZON_URLS } from '@cosmosapp/pay_sdk/web';
import { Account, BASE_FEE, FeeBumpTransaction, Keypair, Networks, Operation, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';

/*
 * Proof that a signed-in user controls a Stellar account, in the manner of SEP-10: the server hands
 * out a transaction that can never be submitted (sequence 0, a `<domain> auth` manage_data entry
 * carrying a random nonce, short time bounds), the account's wallet signs it, and the server checks
 * the signatures against the account's signers on the ledger: their weights must reach the
 * account's medium threshold (at least 1), so a removed or zero-weight key proves nothing. Nonces
 * live in memory, one per user, for ten minutes.
 */

const TTL_SECONDS = 600;

type Network = 'public' | 'testnet';
const PASSPHRASES: Record<Network, string> = { public: Networks.PUBLIC, testnet: Networks.TESTNET };

const pending = new Map<string, { account: string; nonce: string; expiresAt: number }>();

/** The manage_data key, SEP-10 style: wallets that show it show whose sign-in this is. */
const dataName = (domain: string) => `${domain} auth`.slice(0, 64);

/** A fresh challenge for `account`, to be signed by that account's wallet (never sent to the network). */
export function proofChallenge(userId: string, account: string, network: Network, domain: string): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  for (const [key, entry] of pending) if (entry.expiresAt < nowSeconds) pending.delete(key);
  const nonce = randomBytes(48).toString('base64');
  pending.set(userId, { account, nonce, expiresAt: nowSeconds + TTL_SECONDS });
  return new TransactionBuilder(new Account(account, '-1'), { fee: BASE_FEE, networkPassphrase: PASSPHRASES[network] })
    .addOperation(Operation.manageData({ name: dataName(domain), value: nonce, source: account }))
    .setTimebounds(nowSeconds, nowSeconds + TTL_SECONDS)
    .build()
    .toXdr();
}

export interface AccountSigners {
  signers: { key: string; weight: number }[];
  mediumThreshold: number;
}

/** The account's signers and medium threshold from Horizon; null when the account does not exist. */
export async function loadSigners(account: string, network: Network, fetcher: typeof fetch = fetch): Promise<AccountSigners | null> {
  const response = await fetcher(`${HORIZON_URLS[network]}/accounts/${account}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Horizon answered ${response.status}`);
  const body = (await response.json()) as { signers: { key: string; weight: number; type: string }[]; thresholds: { med_threshold: number } };
  return {
    signers: body.signers.filter((s) => s.type === 'ed25519_public_key').map((s) => ({ key: s.key, weight: s.weight })),
    mediumThreshold: body.thresholds.med_threshold,
  };
}

/**
 * Whether `signedXdr` is this user's latest challenge for `account`, unexpired, and signed by
 * enough of the account's current signers. A challenge proves once: it is forgotten after a
 * successful check.
 */
export async function verifyProof(
  userId: string,
  account: string,
  signedXdr: string,
  network: Network,
  domain: string,
  signersOf: (account: string, network: Network) => Promise<AccountSigners | null> = loadSigners,
): Promise<boolean> {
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
  if (op.type !== 'manageData' || op.name !== dataName(domain) || op.source !== account || !op.value || Buffer.from(op.value).toString() !== entry.nonce) return false;
  if (!tx.timeBounds || Number(tx.timeBounds.maxTime) < nowSeconds) return false;

  const ledger = await signersOf(account, network);
  if (!ledger) return false;
  const hash = tx.hash();
  const weight = ledger.signers
    .filter((s) => s.weight > 0 && tx.signatures.some((sig) => Keypair.fromPublicKey(s.key).verify(hash, sig.signature)))
    .reduce((sum, s) => sum + s.weight, 0);
  const proven = weight >= Math.max(1, ledger.mediumThreshold);
  if (proven) pending.delete(userId);
  return proven;
}
