import assert from 'node:assert/strict';
import { decimal } from '../../src/core/values.ts';
import { classic, horizon, walletBalance } from '../../src/stellar/network.ts';
import { click, heading, screenshot } from './devices.mjs';
import { checkExchange } from './wallet.mjs';
import { checkDepositFees, quotedXlm } from './reserves.mjs';

// Close a tab immediately after submission of the purchase. No wallet
// deposit has been signed yet. The original tab can recover the USDC.
async function buyAndClose(tab, amount) {
  let sent = 0;
  await tab.route('**/rpc', route => {
    const { method } = route.request().postDataJSON();
    if (method === 'sendTransaction') sent++;
    if (method === 'getTransaction') return; // Cancelled by closing the tab below.
    return route.continue();
  });
  await click(tab, 'Add USDC');
  const modal = tab.getByRole('dialog');
  await modal.getByLabel('Amount').fill(decimal(amount));
  await click(modal, 'Review deposit');
  const limit = await quotedXlm(modal, 'Maximum cost');
  const read = tab.waitForRequest(request => request.url().endsWith('/rpc') &&
    request.postDataJSON().method === 'getTransaction');
  await click(modal, 'Confirm deposit');
  const { hash } = (await read).postDataJSON().params;
  await tab.close();
  assert.equal(sent, 1);
  return { hash, limit };
}

export async function retainedBalance(page, wallet, total) {
  const before = await walletBalance(wallet);
  const bought = total / 2n;
  const direct = bought / 2n;
  const retained = bought - direct;
  const tab = await page.context().newPage();
  await tab.goto(page.url());
  const { hash, limit } = await buyAndClose(tab, bought);
  await page.reload();
  await click(page, 'Check previous deposit');
  const modal = page.getByRole('dialog');
  await modal.getByText('Stellar exchange', { exact: true }).waitFor();
  await modal.getByText(/The exchange bought USDC/).waitFor();
  const url = await modal.getByRole('link').getAttribute('href');
  assert.equal(url, `${horizon}/transactions/${hash}`);
  await click(modal, 'Review balances');
  await modal.waitFor({ state: 'hidden' });
  const shown = amount => page.getByText(`${decimal(amount)} USDC in your classic account`, { exact: true });
  await shown(bought).waitFor();
  await screenshot(page, 'retained-usdc', 375, 812);
  await page.locator('.balance summary').click();
  const payer = await page.locator('.balance .identifier code').last().innerText();
  await page.locator('.balance summary').click();
  assert.equal((await classic(payer)).line.balance, bought);
  assert.equal(await walletBalance(wallet), before);
  await checkExchange(url, bought, limit);

  // Deposit part directly. The next deposit uses the rest before buying more.
  await click(page, 'Add USDC');
  await click(modal, 'Use available');
  assert.equal(await modal.getByLabel('Amount').inputValue(), decimal(bought));
  await modal.getByLabel('Amount').fill(decimal(direct));
  await click(modal, 'Review deposit');
  await modal.getByText('From classic account').locator('..').getByText(`${decimal(direct)} USDC`).waitFor();
  assert.equal(await modal.getByText('Buy on Stellar').count(), 0);
  const feeLimit = await quotedXlm(modal, 'Network fee limit');
  await click(modal, 'Confirm deposit');
  await heading(modal, 'USDC added');
  await checkDepositFees(modal, feeLimit, false);
  await click(modal, 'Done');
  await shown(retained).waitFor();
  assert.equal((await classic(payer)).line.balance, retained);
  assert.equal(await walletBalance(wallet), before + direct);
  console.log('Recovered the exchange after closing the tab and deposited without a second purchase:', hash);
  return { remaining: total - direct, retained };
}
