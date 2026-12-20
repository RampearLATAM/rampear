import { approvalUntil, contractErrorMessage, explorerTx, formatUsdc, MAX_COUNT, parseUsdc, periodLabel, periodOf, toPlan, type AutoSellPlan } from '@/lib/auto-sell';
import { stellarWalletPicker, type ConnectedWallet } from '@/scripts/stellar-wallet';

/*
 * The customer's automatic sell page. The customer's wallet signs every call to the contract:
 *   create_plan: the plan plus the USDC approval for its total, in one signature;
 *   renew:       the approval again, for what is left;
 *   cancel:      ends the plan and revokes the approval.
 * plan_of and plan are read by simulation to show the plan. Before create_plan the server checks
 * the bank account and the wallet signs a challenge that is never sent to the network (proof that
 * the account is the customer's); the server records the plan with that proof once the ledger has
 * it.
 */

const root = document.querySelector<HTMLElement>('[data-auto-sell]');
if (root) setUp(root);

type Tone = 'info' | 'ok' | 'warn' | 'error';

function setUp(root: HTMLElement): void {
  const network = root.dataset.network === 'testnet' ? 'testnet' : 'public';
  const target = { network, rpcUrl: root.dataset.rpc!, contractId: root.dataset.contract! } as const;
  const payouts = JSON.parse(root.dataset.payouts ?? '{}') as Record<string, string>;
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const connectButton = $<HTMLButtonElement>('[data-as-connect]');
  const status = $('[data-as-status]');
  const txLine = $('[data-as-tx]');
  const txLink = $<HTMLAnchorElement>('[data-as-tx-link]');
  const account = $('[data-as-account]');
  const planCard = $('[data-as-plan]');
  const createPanel = $('[data-as-create]');
  const createForm = createPanel instanceof HTMLFormElement ? createPanel : null;
  const renewButton = $<HTMLButtonElement>('[data-as-renew]');
  const cancelButton = $<HTMLButtonElement>('[data-as-cancel]');

  const say = (message: string, tone: Tone = 'info') => {
    status.textContent = message;
    status.className = `ap-alert ap-alert--${tone}`;
    status.hidden = false;
  };
  const showTx = (hash: string | null) => {
    txLine.hidden = !hash;
    if (hash) txLink.href = explorerTx(hash, network);
  };
  const pick = stellarWalletPicker(network, $('[data-as-choices]'), say);
  const soroban = () => import('@/lib/soroban');

  let wallet: ConnectedWallet | null = null;
  let current: { id: bigint; plan: AutoSellPlan } | null = null;
  let busy = false;

  /** Runs one signed step, keeping the buttons quiet until it ends. */
  async function step(work: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    root.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.disabled = true));
    try {
      await work();
    } catch (error) {
      console.error('[auto-sell]', error);
      say(contractErrorMessage(error), 'error');
    } finally {
      busy = false;
      root.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.disabled = false));
    }
  }

  connectButton.addEventListener('click', async () => {
    connectButton.disabled = true;
    try {
      const chosen = await pick();
      if (!chosen) return;
      wallet = chosen;
      $('[data-as-wallet]').textContent = chosen.name;
      $('[data-as-address]').textContent = chosen.address;
      account.hidden = false;
      connectButton.textContent = 'Conectar otra wallet';
      showTx(null);
      await refresh();
    } finally {
      connectButton.disabled = false;
    }
  });

  /** Reads the connected account's plan from the contract and shows it, or the form to make one. */
  async function refresh(): Promise<void> {
    if (!wallet) return;
    say('Leyendo tu venta automática en Stellar…');
    const { arg, readContract } = await soroban();
    try {
      const id = (await readContract(target, 'plan_of', [arg.address(wallet.address)], wallet.address)) as bigint | null | undefined;
      current = id == null ? null : { id: BigInt(id), plan: toPlan(await readContract(target, 'plan', [arg.u64(id)], wallet.address)) };
    } catch (error) {
      console.error('[auto-sell] read failed', error);
      say('No pudimos leer tu venta automática en Stellar ahora. Probá de nuevo en un rato.', 'error');
      return;
    }
    planCard.hidden = !current;
    createPanel.hidden = Boolean(current);
    if (current) {
      const { id, plan } = current;
      $('[data-as-amount]').textContent = `${formatUsdc(plan.amount)} USDC ${periodLabel(plan.period)}`;
      $('[data-as-next]').textContent = new Date(plan.nextAt * 1000).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' });
      $('[data-as-remaining]').textContent = String(plan.remaining);
      $('[data-as-payout]').textContent = payouts[String(id)] ?? 'Sin cuenta registrada en Rampear';
      say(`Venta automática activa (plan ${id}).`, 'ok');
    } else {
      status.hidden = true;
    }
  }

  createForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!wallet) return;
    const owner = wallet;
    const data = new FormData(createForm);
    const amount = parseUsdc(String(data.get('amount') ?? ''));
    const period = periodOf(String(data.get('period') ?? ''));
    const count = Number(String(data.get('count') ?? '').trim());
    const payout = String(data.get('payout') ?? '').trim();
    if (!amount) return say('Escribí cuántos USDC vender por vez, por ejemplo 10 o 2,5.', 'warn');
    if (!period) return say('Elegí una frecuencia.', 'warn');
    if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) return say(`La cantidad de ventas tiene que ser de 1 a ${MAX_COUNT}.`, 'warn');
    if (!payout) return say('Escribí la cuenta donde te pagamos los pesos.', 'warn');

    void step(async () => {
      say('Revisando tu cuenta bancaria…');
      const checked = await post({ action: 'payout', payout });
      if (checked.error) return say(checked.error, 'error');
      const challenge = await post({ action: 'challenge', owner: owner.address });
      if (challenge.error || !challenge.xdr) return say(challenge.error ?? 'No pudimos conectar con Rampear. Probá de nuevo.', 'error');
      say(`Firmá en ${owner.name} para confirmar que la cuenta es tuya. No es una transacción: no se envía a Stellar.`);
      const proof = await owner.sign(challenge.xdr);

      const { arg, invokeContract, latestLedger } = await soroban();
      const until = approvalUntil(await latestLedger(target.rpcUrl), period.seconds, count);
      say(`Firmá en ${owner.name}: ${formatUsdc(amount)} USDC ${periodLabel(period.seconds)}, ${count} ${count === 1 ? 'venta' : 'ventas'}.`);
      const done = await invokeContract(
        target,
        'create_plan',
        [arg.address(owner.address), arg.i128(amount), arg.u64(period.seconds), arg.u64(0), arg.u32(count), arg.u32(until)],
        owner.address,
        owner.sign,
        (hash) => {
          showTx(hash);
          say('Enviada. Esperando que Stellar la confirme…');
        },
      );
      const planId = String(done.returnValue);
      const recorded = await post({ action: 'record', planId, owner: owner.address, tx: done.hash, payout, proof });
      if (!recorded.error) payouts[planId] = recorded.label ?? payout;
      showTx(done.hash);
      await refresh();
      if (recorded.error) say(`La venta automática quedó activa en Stellar, pero no pudimos guardar la cuenta bancaria: ${recorded.error}`, 'warn');
      else say(`Listo: venta automática activa (plan ${planId}). La primera venta es hoy.`, 'ok');
    });
  });

  renewButton.addEventListener('click', () => {
    if (!wallet || !current) return;
    const { id, plan } = current;
    const owner = wallet;
    void step(async () => {
      const { arg, invokeContract, latestLedger } = await soroban();
      const until = approvalUntil(await latestLedger(target.rpcUrl), plan.period, plan.remaining);
      say(`Firmá en ${owner.name} la autorización por ${formatUsdc(plan.amount * BigInt(plan.remaining))} USDC.`);
      const done = await invokeContract(target, 'renew', [arg.u64(id), arg.u32(until)], owner.address, owner.sign, showTx);
      showTx(done.hash);
      await refresh();
      say('Autorización renovada.', 'ok');
    });
  });

  cancelButton.addEventListener('click', () => {
    if (!wallet || !current) return;
    const { id } = current;
    const owner = wallet;
    void step(async () => {
      const { arg, invokeContract } = await soroban();
      say(`Firmá en ${owner.name} para cancelar. La autorización se revoca en el mismo paso.`);
      const done = await invokeContract(target, 'cancel', [arg.u64(id)], owner.address, owner.sign, showTx);
      showTx(done.hash);
      await refresh();
      say('Venta automática cancelada. Ya no se toma nada de tu cuenta.', 'ok');
    });
  });

  async function post(fields: Record<string, string>): Promise<{ error?: string; label?: string; xdr?: string }> {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    try {
      const response = await fetch(location.pathname, { method: 'POST', body, headers: { accept: 'application/json' } });
      return (await response.json()) as { error?: string; label?: string; xdr?: string };
    } catch {
      return { error: 'No pudimos conectar con Rampear. Probá de nuevo.' };
    }
  }
}
