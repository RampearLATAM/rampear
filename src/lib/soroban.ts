import { Account, Address, BASE_FEE, Contract, nativeToScVal, Networks, rpc, scValToNative, TransactionBuilder, type xdr } from '@stellar/stellar-sdk';

/*
 * Calls to a Soroban contract on Stellar (mainnet, or testnet for tests) through a Soroban RPC. Reads are simulations
 * (nothing is signed or sent). A write is built for the signer's account, simulated and assembled
 * by the RPC, signed by the caller's wallet (`sign` gets the XDR and gives it back signed), sent,
 * and followed until the ledger takes it.
 *
 * The browser pages import this module lazily, so @stellar/stellar-sdk loads only there.
 */

export type StellarNetwork = 'public' | 'testnet';
const PASSPHRASES: Record<StellarNetwork, string> = { public: Networks.PUBLIC, testnet: Networks.TESTNET };

export interface ContractTarget {
  network: StellarNetwork;
  rpcUrl: string;
  contractId: string;
}

/** Gets an unsigned transaction's XDR and returns it signed. */
export type Signer = (unsignedXdr: string) => Promise<string>;

export interface Invoked {
  hash: string;
  /** The function's return value as a native value (bigint for 64/128-bit numbers). */
  returnValue: unknown;
}

/** Contract arguments, typed the way the contract declares them. */
export const arg = {
  address: (value: string): xdr.ScVal => new Address(value).toScVal(),
  i128: (value: bigint): xdr.ScVal => nativeToScVal(value, { type: 'i128' }),
  u64: (value: number | bigint): xdr.ScVal => nativeToScVal(BigInt(value), { type: 'u64' }),
  u32: (value: number): xdr.ScVal => nativeToScVal(value, { type: 'u32' }),
};

const servers = new Map<string, rpc.Server>();
function server(rpcUrl: string): rpc.Server {
  let found = servers.get(rpcUrl);
  if (!found) {
    found = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith('http://') });
    servers.set(rpcUrl, found);
  }
  return found;
}

function call(source: Account, target: ContractTarget, method: string, args: xdr.ScVal[], fee: string = BASE_FEE) {
  return new TransactionBuilder(source, { fee, networkPassphrase: PASSPHRASES[target.network] })
    .addOperation(new Contract(target.contractId).call(method, ...args))
    .setTimeout(300)
    .build();
}

/**
 * Reads a contract function by simulating it. `source` only frames the simulation: any account
 * id works, and it is never charged.
 */
export async function readContract(target: ContractTarget, method: string, args: xdr.ScVal[], source: string): Promise<unknown> {
  const simulated = await server(target.rpcUrl).simulateTransaction(call(new Account(source, '0'), target, method, args));
  if (rpc.Api.isSimulationError(simulated)) throw new Error(simulated.error);
  const value = simulated.result?.retval;
  return value ? scValToNative(value) : undefined;
}

/** The latest ledger's number (approvals end at a ledger). */
export async function latestLedger(rpcUrl: string): Promise<number> {
  return (await server(rpcUrl).getLatestLedger()).sequence;
}

/**
 * Invokes a contract function as `source`, signed by `sign`, and waits for the result. Throws the
 * simulation's error (with the contract's `Error(Contract, #n)`) before asking for a signature.
 * `onSent` gets the hash as soon as the network has the transaction.
 */
export async function invokeContract(
  target: ContractTarget,
  method: string,
  args: xdr.ScVal[],
  source: string,
  sign: Signer,
  onSent?: (hash: string) => void,
): Promise<Invoked> {
  const rpcServer = server(target.rpcUrl);
  const [account, fee] = await Promise.all([rpcServer.getAccount(source), currentInclusionFee(rpcServer)]);
  const prepared = await rpcServer.prepareTransaction(call(account, target, method, args, fee));
  const signed = TransactionBuilder.fromXdr(await sign(prepared.toXdr()), PASSPHRASES[target.network]);
  const sent = await rpcServer.sendTransaction(signed);
  if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
    // The result code says why: txInsufficientBalance (no XLM left for the fee), txBadAuth, txTooLate…
    throw new Error(`The network refused the transaction (${sent.errorResult?.result.type ?? sent.status})`);
  }
  onSent?.(sent.hash);
  const done = await rpcServer.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1500 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Transaction ${sent.hash} ended as ${done.status}`);
  }
  return { hash: sent.hash, returnValue: done.returnValue ? scValToNative(done.returnValue) : undefined };
}

/** The most an inclusion fee may reach, in stroops (0.01 XLM). */
const MAX_INCLUSION_FEE = 100_000;

/**
 * The inclusion fee to offer, in stroops: twice what 99% of recent Soroban transactions paid, never
 * below the network minimum nor above MAX_INCLUSION_FEE. When the network is busy, a transaction
 * offering the minimum is left out of the ledger and dropped, and the RPC never reports it.
 */
export function inclusionFeeFrom(p99: string | undefined): string {
  const paid = Number(p99);
  const offer = Number.isFinite(paid) ? paid * 2 : 0;
  return String(Math.min(Math.max(Number(BASE_FEE), offer), MAX_INCLUSION_FEE));
}

async function currentInclusionFee(rpcServer: rpc.Server): Promise<string> {
  try {
    return inclusionFeeFrom((await rpcServer.getFeeStats()).sorobanInclusionFee.p99);
  } catch {
    return BASE_FEE;
  }
}
