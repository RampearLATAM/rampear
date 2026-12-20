import { all, now, one, run } from '@/server/db';

/*
 * Automatic sells known to Rampear: which customer created each plan in the contract and where its
 * pesos go. What the plan is worth and when it is due is read from the contract each time.
 */

export interface AutoSellRecord {
  planId: number;
  userId: string;
  owner: string;
  payoutCbu: string;
  payoutAlias: string | null;
  payoutHolder: string;
  payoutTaxId: string;
  createdTx: string;
  createdAt: number;
}

export interface AutoSellListed extends AutoSellRecord {
  userEmail: string;
  userName: string | null;
}

interface Row {
  plan_id: number;
  user_id: string;
  owner: string;
  payout_cbu: string;
  payout_alias: string | null;
  payout_holder: string;
  payout_tax_id: string;
  created_tx: string;
  created_at: number;
}

const toRecord = (r: Row): AutoSellRecord => ({
  planId: r.plan_id,
  userId: r.user_id,
  owner: r.owner,
  payoutCbu: r.payout_cbu,
  payoutAlias: r.payout_alias,
  payoutHolder: r.payout_holder,
  payoutTaxId: r.payout_tax_id,
  createdTx: r.created_tx,
  createdAt: r.created_at,
});

/** Records a plan once; a second record of the same plan id is ignored. */
export function recordAutoSell(input: Omit<AutoSellRecord, 'createdAt'>): boolean {
  const result = run(
    `INSERT OR IGNORE INTO auto_sell_plans (plan_id, user_id, owner, payout_cbu, payout_alias, payout_holder, payout_tax_id, created_tx, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.planId,
    input.userId,
    input.owner,
    input.payoutCbu,
    input.payoutAlias,
    input.payoutHolder,
    input.payoutTaxId,
    input.createdTx,
    now(),
  );
  return result.changes > 0;
}

export function findAutoSell(planId: number): AutoSellRecord | undefined {
  const row = one<Row>('SELECT * FROM auto_sell_plans WHERE plan_id = ?', planId);
  return row ? toRecord(row) : undefined;
}

export function listUserAutoSells(userId: string): AutoSellRecord[] {
  return all<Row>('SELECT * FROM auto_sell_plans WHERE user_id = ? ORDER BY plan_id DESC', userId).map(toRecord);
}

export function listAutoSells(limit = 200): AutoSellListed[] {
  return all<Row & { email: string; kyc_full_name: string | null }>(
    `SELECT p.*, u.email, u.kyc_full_name FROM auto_sell_plans p JOIN users u ON u.id = p.user_id ORDER BY p.plan_id DESC LIMIT ?`,
    limit,
  ).map((r) => ({ ...toRecord(r), userEmail: r.email, userName: r.kyc_full_name }));
}
