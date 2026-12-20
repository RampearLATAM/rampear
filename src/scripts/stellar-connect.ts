import { Assets, HORIZON_URLS, WebClient } from '@cosmosapp/pay_sdk/web';
import { formatStellarAmount, readStellarAccount, type StellarAccountSummary } from '@/lib/stellar-account';

/*
 * "Conectar wallet de Stellar" on the authorized wallets page. Cosmos Pay's web client finds the
 * Stellar wallets in this browser with its own adapters and asks the chosen one for its address;
 * Horizon gives the account's balances. The address then fills the form below it, so the customer
 * authorizes it without copying it by hand. Read only: nothing here signs or sends anything.
 */

const root = document.querySelector<HTMLElement>('[data-stellar-connect]');
if (root) setUp(root);

function setUp(root: HTMLElement): void {
  const client = new WebClient({ network: 'public' });
  const known = new Set<string>(JSON.parse(root.dataset.known ?? '[]') as string[]);
  const connectButton = root.querySelector<HTMLButtonElement>('[data-sc-connect]')!;
  const choices = root.querySelector<HTMLElement>('[data-sc-choices]')!;
  const status = root.querySelector<HTMLElement>('[data-sc-status]')!;
  const account = root.querySelector<HTMLElement>('[data-sc-account]')!;
  const walletName = root.querySelector<HTMLElement>('[data-sc-wallet]')!;
  const address = root.querySelector<HTMLElement>('[data-sc-address]')!;
  const balance = root.querySelector<HTMLElement>('[data-sc-balance]')!;
  const form = document.querySelector<HTMLFormElement>('[data-authorize-form]');

  const say = (message: string, tone: 'info' | 'ok' | 'warn' | 'error' = 'info') => {
    status.textContent = message;
    status.className = `ap-alert ap-alert--${tone}`;
    status.hidden = false;
  };

  connectButton.addEventListener('click', async () => {
    choices.hidden = true;
    connectButton.disabled = true;
    say('Buscando wallets de Stellar en este navegador…');
    try {
      const available = await client.wallets.available();
      if (available.length === 0) {
        say('No encontramos una wallet de Stellar en este navegador. Instalá una, como Cosmos Pay Wallet, y volvé a intentar.', 'warn');
        return;
      }
      if (available.length === 1) {
        await connect(available[0]!.id, available[0]!.name);
        return;
      }
      choices.replaceChildren(
        ...available.map((wallet) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'btn btn--secondary btn--sm';
          button.textContent = wallet.name;
          button.addEventListener('click', () => {
            choices.hidden = true;
            void connect(wallet.id, wallet.name);
          });
          return button;
        }),
      );
      choices.hidden = false;
      say('Elegí tu wallet.');
    } finally {
      connectButton.disabled = false;
    }
  });

  async function connect(id: string, name: string): Promise<void> {
    say(`Confirmá en ${name}…`);
    let connected: string;
    try {
      connected = (await client.connect({ wallet: id })).address;
    } catch {
      say(`${name} no compartió su dirección. Si la rechazaste, volvé a intentar.`, 'error');
      return;
    }
    walletName.textContent = name;
    address.textContent = connected;
    balance.textContent = 'Leyendo…';
    account.hidden = false;
    connectButton.textContent = 'Conectar otra wallet';

    const alreadyAuthorized = known.has(connected);
    if (!alreadyAuthorized) fillForm(connected, name);

    let summary: StellarAccountSummary;
    try {
      summary = await readStellarAccount(HORIZON_URLS.public, connected, Assets.USDC);
    } catch {
      balance.textContent = 'No pudimos leer el saldo ahora.';
      say(alreadyAuthorized ? 'Esta wallet ya está autorizada.' : 'La cargamos abajo: poné un nombre y autorizala.');
      return;
    }
    balance.textContent = describeBalance(summary);
    if (!summary.exists) say('Esta cuenta todavía no existe en Stellar: cargale XLM para activarla y después agregá USDC en tu wallet.', 'warn');
    else if (summary.usdc === null) say('Esta cuenta todavía no recibe USDC: agregá USDC en tu wallet antes de comprar.', 'warn');
    else say(alreadyAuthorized ? 'Lista para recibir USDC. Ya está autorizada.' : 'Lista para recibir USDC. La cargamos abajo: poné un nombre y autorizala.', 'ok');
  }

  function fillForm(connected: string, name: string): void {
    if (!form) return;
    const chain = form.querySelector<HTMLSelectElement>('select[name="chain"]');
    const addressInput = form.querySelector<HTMLInputElement>('input[name="address"]');
    const label = form.querySelector<HTMLInputElement>('input[name="label"]');
    if (chain) chain.value = 'stellar';
    if (addressInput) addressInput.value = connected;
    if (label && !label.value.trim()) label.value = name;
  }
}

function describeBalance(summary: StellarAccountSummary): string {
  if (!summary.exists) return 'Sin activar';
  const xlm = `${formatStellarAmount(summary.xlm, 7)} XLM`;
  return summary.usdc === null ? xlm : `${formatStellarAmount(summary.usdc, 2)} USDC · ${xlm}`;
}
