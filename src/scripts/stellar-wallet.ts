import { WebClient } from '@cosmosapp/pay_sdk/web';
import type { Signer, StellarNetwork } from '@/lib/soroban';

/*
 * Picks a Stellar wallet in this browser with Cosmos Pay's web client (its own adapters find the
 * installed ones) and returns its address plus a signer for the network's transactions. With several
 * wallets the customer chooses one from buttons in `choices`.
 */

export interface ConnectedWallet {
  address: string;
  name: string;
  sign: Signer;
}

const PASSPHRASES: Record<StellarNetwork, string> = {
  public: 'Public Global Stellar Network ; September 2015',
  testnet: 'Test SDF Network ; September 2015',
};

export function stellarWalletPicker(
  network: StellarNetwork,
  choices: HTMLElement,
  say: (message: string, tone?: 'info' | 'ok' | 'warn' | 'error') => void,
) {
  const client = new WebClient({ network });

  async function connect(id: string, name: string): Promise<ConnectedWallet | null> {
    say(`Confirmá en ${name}…`);
    try {
      const { address } = await client.connect({ wallet: id });
      const adapter = client.wallets.get(id)!;
      return {
        address,
        name,
        sign: (unsignedXdr) => adapter.signTransaction(unsignedXdr, { networkPassphrase: PASSPHRASES[network], network, address }),
      };
    } catch {
      say(`${name} no compartió su dirección. Si la rechazaste, volvé a intentar.`, 'error');
      return null;
    }
  }

  /** Resolves with the chosen wallet, or null when there is none or the customer declines. */
  return async function pick(): Promise<ConnectedWallet | null> {
    choices.hidden = true;
    say('Buscando wallets de Stellar en este navegador…');
    const available = await client.wallets.available();
    if (available.length === 0) {
      say('No encontramos una wallet de Stellar en este navegador. Instalá una, como Cosmos Pay Wallet, y volvé a intentar.', 'warn');
      return null;
    }
    if (available.length === 1) return connect(available[0]!.id, available[0]!.name);
    return new Promise((resolve) => {
      choices.replaceChildren(
        ...available.map((wallet) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'btn btn--secondary btn--sm';
          button.textContent = wallet.name;
          button.addEventListener('click', () => {
            choices.hidden = true;
            void connect(wallet.id, wallet.name).then(resolve);
          });
          return button;
        }),
      );
      choices.hidden = false;
      say('Elegí tu wallet.');
    });
  };
}
