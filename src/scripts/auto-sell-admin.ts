import { contractErrorMessage, explorerTx } from '@/lib/auto-sell';
import { isStellarAccountId } from '@/lib/stellar-account';
import { stellarWalletPicker, type ConnectedWallet } from '@/scripts/stellar-wallet';

/*
 * The operator's automatic sells page. The contract admin's wallet signs:
 *   collect:      one period's USDC from the customer into the treasury, once it is due;
 *   set_treasury: the account that receives the collections.
 * The server keeps an audit line of each signed step.
 */

const root = document.querySelector<HTMLElement>('[data-auto-sell-admin]');
if (root) setUp(root);

type Tone = 'info' | 'ok' | 'warn' | 'error';

function setUp(root: HTMLElement): void {
  const network = root.dataset.network === 'testnet' ? 'testnet' : 'public';
  const target = { network, rpcUrl: root.dataset.rpc!, contractId: root.dataset.contract! } as const;
  const admin = root.dataset.admin ?? '';
  const $ = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const status = $('[data-asa-status]');
  const txLine = $('[data-asa-tx]');
  const txLink = $<HTMLAnchorElement>('[data-asa-tx-link]');
  const connectButton = $<HTMLButtonElement>('[data-asa-connect]');
  const treasuryForm = $<HTMLFormElement>('[data-asa-treasury]');

  const say = (message: string, tone: Tone = 'info') => {
    status.textContent = message;
    status.className = `ap-alert ap-alert--${tone}`;
    status.hidden = false;
  };
  const showTx = (hash: string) => {
    txLine.hidden = false;
    txLink.href = explorerTx(hash, network);
  };
  const pick = stellarWalletPicker(network, $('[data-asa-choices]'), say);
  const soroban = () => import('@/lib/soroban');

  let wallet: ConnectedWallet | null = null;
  let busy = false;

  connectButton.addEventListener('click', async () => {
    connectButton.disabled = true;
    try {
      const chosen = await pick();
      if (!chosen) return;
      wallet = chosen;
      $('[data-asa-address]').textContent = chosen.address;
      connectButton.textContent = 'Conectar otra wallet';
      if (admin && chosen.address !== admin) say('Esta wallet no es la del operador del contrato: Stellar va a rechazar sus firmas. Conectá la del operador.', 'warn');
      else say(`Conectada: ${chosen.name}.`, 'ok');
    } finally {
      connectButton.disabled = false;
    }
  });

  /** Runs one signed step with the operator's wallet. */
  async function step(work: (signer: ConnectedWallet) => Promise<void>): Promise<void> {
    if (busy) return;
    if (!wallet) return say('Primero conectá la wallet del operador.', 'warn');
    // Only the contract admin can sign these: another account's transaction fails on the ledger and still pays its fee.
    if (admin && wallet.address !== admin) return say(`Conectá la wallet del operador del contrato (${admin.slice(0, 5)}…${admin.slice(-5)}): solo esa puede firmar.`, 'warn');
    busy = true;
    root.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.disabled = true));
    try {
      await work(wallet);
    } catch (error) {
      console.error('[auto-sell-admin]', error);
      say(contractErrorMessage(error), 'error');
    } finally {
      busy = false;
      root.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.disabled = false));
    }
  }

  root.querySelectorAll<HTMLButtonElement>('[data-asa-collect]').forEach((button) => {
    button.addEventListener('click', () => {
      const planId = button.dataset.asaCollect!;
      void step(async (signer) => {
        const { arg, invokeContract } = await soroban();
        say(`Firmá en ${signer.name} el cobro del plan ${planId}.`);
        const done = await invokeContract(target, 'collect', [arg.u64(BigInt(planId))], signer.address, signer.sign, showTx);
        showTx(done.hash);
        await post({ action: 'collected', planId, tx: done.hash, amount: button.dataset.amount ?? '' });
        button.remove();
        const row = root.querySelector(`[data-asa-row="${planId}"]`);
        const remaining = row?.querySelector('[data-asa-remaining]');
        if (remaining) remaining.textContent = String(Math.max(0, Number(remaining.textContent) - 1));
        const state = row?.querySelector('[data-asa-state]');
        if (state) state.textContent = 'Cobrada';
        say(`Cobrados ${button.dataset.amount} USDC del plan ${planId}. Pagá los pesos a ${button.dataset.payout}.`, 'ok');
      });
    });
  });

  treasuryForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const address = String(new FormData(treasuryForm).get('address') ?? '').trim();
    if (!isStellarAccountId(address)) return say('Esa no es una cuenta de Stellar válida.', 'warn');
    void step(async (signer) => {
      const { arg, invokeContract } = await soroban();
      say(`Firmá en ${signer.name} la nueva tesorería.`);
      const done = await invokeContract(target, 'set_treasury', [arg.address(address)], signer.address, signer.sign, showTx);
      showTx(done.hash);
      await post({ action: 'treasury', address, tx: done.hash });
      say('Tesorería guardada en el contrato.', 'ok');
    });
  });

  async function post(fields: Record<string, string>): Promise<void> {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    await fetch(location.pathname, { method: 'POST', body }).catch(() => undefined);
  }
}
