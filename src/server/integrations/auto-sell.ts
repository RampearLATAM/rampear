import { toPlan, type AutoSellPlan } from '@/lib/auto-sell';
import { arg, readContract, type ContractTarget } from '@/lib/soroban';
import { env } from '@/server/env';

/*
 * Server-side reads of the automatic sells contract on mainnet (simulations, never signed). The
 * customer's and the operator's browsers send the writes, signed by their own wallets.
 */

export function autoSellTarget(): ContractTarget | null {
  return env.autoSellEnabled ? { network: env.STELLAR_NETWORK, rpcUrl: env.STELLAR_RPC_URL!, contractId: env.AUTO_SELL_CONTRACT_ID! } : null;
}

/** Simulations need a source account id, never charged: any valid id frames them. */
const READER = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

function target(): ContractTarget {
  const found = autoSellTarget();
  if (!found) throw new Error('Automatic sells are not configured (AUTO_SELL_CONTRACT_ID, STELLAR_RPC_URL)');
  return found;
}

export async function readPlan(planId: bigint | number): Promise<AutoSellPlan> {
  return toPlan(await readContract(target(), 'plan', [arg.u64(planId)], READER));
}

export async function readContractAccounts(): Promise<{ admin: string; treasury: string }> {
  const [admin, treasury] = await Promise.all([readContract(target(), 'admin', [], READER), readContract(target(), 'treasury', [], READER)]);
  return { admin: String(admin), treasury: String(treasury) };
}
