import assert from 'node:assert/strict';
import { decimal } from '../../src/core/values.ts';
import { horizon, walletBalance } from '../../src/stellar/network.ts';
import { click, screenshot } from './devices.mjs';

// Submit through the normal wallet gateway. Interrupt only the subsequent
// confirmation reads, then reload and let the real Horizon index catch up.
export async function interruptedDeposit(page, wallet, amount) {
  const before = await walletBalance(wallet);
  let sent = 0;
  let lost = 0;
  const rpc = '**/rpc';
  const txs = `${horizon}/transactions/*`;
  const interrupt = route => {
    const method = route.request().postDataJSON()?.method;
    if (method === 'sendTransaction') sent++;
    if (method === 'getTransaction' && sent >= 2) {
      lost++;
      return route.abort('connectionclosed');
    }
    return route.continue();
  };
  await page.route(rpc, interrupt);
  await page.route(txs, route => route.abort('connectionclosed'));
  try {
    await click(page, 'Add USDC');
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Amount').fill(decimal(amount));
    await click(modal, 'Review deposit');
    const submission = page.waitForResponse(response => response.url().endsWith('/rpc') &&
      response.request().postDataJSON().method === 'sendTransaction' && sent === 2);
    await click(modal, 'Confirm deposit');
    const { result: { hash, status } } = await (await submission).json();
    assert.equal(status, 'PENDING');
    await modal.locator(`a[href$="${hash}"]`).waitFor();
    assert.equal(await modal.getByRole('button', { name: 'Confirm deposit' }).count(), 0);
    await page.unroute(txs);
    await page.reload();
    await click(page, 'Check previous deposit');
    await modal.getByText(/Transaction confirmed in ledger/).waitFor();
    assert.equal(await modal.locator('a').getAttribute('href'), `${horizon}/transactions/${hash}`);
    await screenshot(page, 'deposit-recovered');
    await click(modal, 'Review balances');
    await page.locator('[data-balance]').filter({ hasText: decimal(before + amount) }).waitFor();
    assert.equal(await walletBalance(wallet), before + amount);
    assert.equal(sent, 2, 'Only one exchange and one deposit should have been submitted.');
    assert.ok(lost >= 2, 'Both confirmation attempts must be independent of RPC.');
    console.log('Verified deposit after interrupted confirmation and reload:', hash);
  } finally {
    await page.unroute(rpc, interrupt);
    await page.unroute(txs);
  }
}
