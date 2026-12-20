import { familyOf } from '@/lib/wallet-families';
import { stellarReceiveCheck } from '@/scripts/stellar-receive';

/*
 * Buy and sell forms: a live quote while typing, which side the amount is on (pesos or USDT), the
 * address hints for the chosen network, the refund field for routed sells, the alias check, and for
 * buys to Stellar whether the account can receive the asset.
 * Everything here is a convenience: the server validates and quotes again when the form is sent.
 */

const form = document.querySelector<HTMLFormElement>('[data-quote-form]');

if (form) {
  const side = form.dataset.side ?? 'buy';
  const box = form.querySelector<HTMLElement>('[data-quote]');
  const main = form.querySelector<HTMLElement>('[data-quote-main]');
  const meta = form.querySelector<HTMLElement>('[data-quote-meta]');
  const select = form.querySelector<HTMLSelectElement>('[data-asset-select]');
  const amountInput = form.querySelector<HTMLInputElement>('input[name="amount"]');
  const amountLabel = form.querySelector<HTMLElement>('[data-amount-label]');
  const quoteLabel = form.querySelector<HTMLElement>('[data-quote-label]');
  // The default side: a buyer types what they pay, a seller what they send.
  const defaultSide = side === 'buy' ? 'fiat' : 'usdt';
  let timer: number | undefined;
  let sequence = 0;

  const isDirect = () => {
    const option = select?.selectedOptions[0];
    return !option || option.dataset.direct === 'true';
  };
  const amountIn = (): string => {
    if (!isDirect()) return defaultSide;
    return form.querySelector<HTMLInputElement>('input[name="amountIn"]:checked')?.value ?? defaultSide;
  };

  const updateAmountSide = () => {
    const mode = amountIn();
    if (amountLabel) amountLabel.textContent = (!isDirect() && amountLabel.dataset.other) || amountLabel.dataset[mode] || amountLabel.textContent;
    if (quoteLabel) quoteLabel.textContent = quoteLabel.dataset[mode] ?? quoteLabel.textContent;
    if (amountInput) amountInput.placeholder = amountInput.dataset[mode === 'usdt' ? 'placeholderUsdt' : 'placeholderFiat'] ?? amountInput.placeholder;
  };

  const updateQuote = async () => {
    if (!box || !main || !meta || !amountInput) return;
    const amount = amountInput.value.trim();
    if (!amount) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    box.dataset.state = 'loading';
    const id = ++sequence;
    const params = new URLSearchParams({ side, amount, in: amountIn(), asset: select?.value ?? '' });
    try {
      const response = await fetch(`/api/quote?${params}`, { headers: { accept: 'application/json' } });
      const data = (await response.json()) as { error?: string; main?: string; meta?: string };
      if (id !== sequence) return;
      if (!response.ok) {
        box.dataset.state = 'error';
        main.textContent = data.error ?? 'No pudimos cotizar.';
        meta.textContent = '';
        return;
      }
      box.dataset.state = 'ok';
      main.textContent = data.main ?? '';
      meta.textContent = data.meta ?? '';
    } catch {
      if (id === sequence) box.dataset.state = 'error';
    }
  };

  // Buys to Stellar: warn before paying when the account cannot receive the asset yet.
  const receiveBox = form.querySelector<HTMLElement>('[data-stellar-receive]');
  const walletField = form.querySelector<HTMLInputElement>('input[name="wallet"]');
  const checkReceive = receiveBox ? stellarReceiveCheck(receiveBox) : null;
  let receiveTimer: number | undefined;
  const updateReceive = () => {
    if (!checkReceive || !walletField) return;
    const { chainKey, symbol, ref } = select?.selectedOptions[0]?.dataset ?? {};
    checkReceive(walletField.value, chainKey === 'stellar' && symbol && ref && ref !== 'native' ? { code: symbol, issuer: ref } : null);
  };

  const updateAsset = () => {
    const option = select?.selectedOptions[0];
    const direct = !option || option.dataset.direct === 'true';
    const chain = option?.dataset.chain ?? 'Tron';
    for (const el of form.querySelectorAll<HTMLElement>('[data-routed-only]')) {
      el.hidden = direct;
      for (const input of el.querySelectorAll('input')) input.required = !direct;
    }
    for (const el of form.querySelectorAll<HTMLElement>('[data-direct-only]')) el.hidden = !direct;
    const hint = form.querySelector<HTMLElement>('[data-wallet-hint]');
    if (hint) hint.textContent = `Pegá la dirección de tu billetera en la red ${chain}. Te enviamos directo ahí.`;
    const refundHint = form.querySelector<HTMLElement>('[data-refund-hint]');
    if (refundHint) refundHint.textContent = `Una dirección tuya en ${chain}: si la conversión falla, la cripto vuelve ahí.`;
    // The customer's own wallet goes in by default, unless they typed another address.
    const walletInput = form.querySelector<HTMLInputElement>('input[data-own]');
    if (walletInput) {
      const own = JSON.parse(walletInput.dataset.own || '{}') as Record<string, string>;
      const key = option?.dataset.chainKey ?? 'tron';
      const family = familyOf(key);
      const mine = Object.values(own);
      if (!walletInput.value || mine.includes(walletInput.value)) walletInput.value = (family && own[family]) || '';
    }
    // Only the authorized wallets on this network are suggested.
    for (const opt of form.querySelectorAll<HTMLOptionElement>('#authorized-wallets option')) opt.disabled = opt.dataset.chain !== (option?.dataset.chainKey ?? 'tron');
    updateAmountSide();
    updateReceive();
  };

  form.addEventListener('input', (event) => {
    const target = event.target as HTMLElement;
    if (target.matches('input[name="amountIn"]')) {
      updateAmountSide();
      amountInput?.focus();
    }
    if (target.matches('input[name="amount"], input[name="amountIn"], select[name="asset"]')) {
      window.clearTimeout(timer);
      timer = window.setTimeout(updateQuote, target.matches('input[name="amount"]') ? 400 : 0);
    }
    if (target === walletField) {
      window.clearTimeout(receiveTimer);
      receiveTimer = window.setTimeout(updateReceive, 400);
    }
  });
  select?.addEventListener('change', updateAsset);
  updateAsset();
  if (amountInput?.value) void updateQuote();

  // Alias / CBU check (sell form).
  const aliasButton = form.querySelector<HTMLButtonElement>('[data-alias-check]');
  const aliasInput = form.querySelector<HTMLInputElement>('input[name="payout"]');
  const aliasResult = form.querySelector<HTMLElement>('[data-alias-result]');
  aliasButton?.addEventListener('click', async () => {
    if (!aliasInput || !aliasResult) return;
    aliasResult.hidden = false;
    aliasResult.className = 'ap-alert ap-alert--info';
    aliasResult.textContent = 'Consultando…';
    try {
      const response = await fetch('/api/alias', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ value: aliasInput.value }),
      });
      const data = (await response.json()) as { error?: string; holder?: string; account?: string };
      if (!response.ok) {
        aliasResult.className = 'ap-alert ap-alert--error';
        aliasResult.textContent = data.error ?? 'No pudimos consultar la cuenta.';
        return;
      }
      aliasResult.className = 'ap-alert ap-alert--ok';
      aliasResult.textContent = `Cuenta verificada: ${data.holder} · ${data.account}`;
    } catch {
      aliasResult.className = 'ap-alert ap-alert--error';
      aliasResult.textContent = 'No pudimos consultar la cuenta.';
    }
  });
}
