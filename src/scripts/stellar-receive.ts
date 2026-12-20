import { HORIZON_URLS } from '@cosmosapp/pay_sdk/web';
import { isStellarAccountId, looksLikeStellarAccountId, readStellarAccount, receiveStatus, type StellarAsset } from '@/lib/stellar-account';

/*
 * Tells a buyer, before they pay, whether the Stellar account they buy to can receive the asset. An
 * issued asset such as USDC only arrives at an account that exists and has a trustline to it, and
 * Horizon says both. Only a warning: the order can still go ahead, since the customer can add the
 * trustline in their wallet before transferring. After they come back to the tab it checks again.
 */

export interface ReceiveCheckOptions {
  /** Hide the box when the account is ready instead of saying so (the order page only warns). */
  quietWhenReady?: boolean;
}

export type ReceiveCheck = (address: string, asset: StellarAsset | null) => void;

export function stellarReceiveCheck(box: HTMLElement, options: ReceiveCheckOptions = {}): ReceiveCheck {
  let sequence = 0;
  let last: { address: string; asset: StellarAsset } | null = null;
  let ready = true;

  const show = (message: string, tone: 'info' | 'ok' | 'warn') => {
    box.textContent = message;
    box.className = `ap-alert ap-alert--${tone}`;
    box.hidden = false;
  };
  const hide = () => {
    box.hidden = true;
    box.textContent = '';
  };

  const check: ReceiveCheck = (address, asset) => {
    const id = ++sequence;
    if (!asset || !looksLikeStellarAccountId(address)) {
      last = null;
      ready = true;
      hide();
      return;
    }
    if (!isStellarAccountId(address)) {
      last = null;
      ready = true;
      show('Revisá la dirección: no es una cuenta de Stellar válida.', 'warn');
      return;
    }
    last = { address, asset };
    if (box.hidden) show('Revisando la cuenta en Stellar…', 'info');
    readStellarAccount(HORIZON_URLS.public, address, asset).then(
      (summary) => {
        if (id !== sequence) return;
        const status = receiveStatus(summary, asset.code);
        ready = status.ready;
        if (status.ready && options.quietWhenReady) hide();
        else show(status.message, status.ready ? 'ok' : 'warn');
      },
      () => {
        if (id !== sequence) return;
        ready = true;
        if (options.quietWhenReady) hide();
        else show('No pudimos revisar la cuenta en Stellar ahora.', 'info');
      },
    );
  };

  // The customer may add the trustline in their wallet (another tab, app or extension popup) and
  // come back: check again then.
  const recheck = () => {
    if (document.visibilityState === 'visible' && last && !ready) check(last.address, last.asset);
  };
  document.addEventListener('visibilitychange', recheck);
  window.addEventListener('focus', recheck);

  return check;
}
