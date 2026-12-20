import assert from 'node:assert/strict';
import { decimal } from '../../src/core/values.ts';
import { horizon, walletBalance } from '../../src/stellar/network.ts';
import { click, screenshot } from './devices.mjs';
import { checkExchange } from './wallet.mjs';
import { quotedXlm } from './reserves.mjs';

// Submit through the normal wallet gateway. Interrupt only the subsequent
// confirmation reads, then reload and let the real Horizon index catch up.
export async function interruptedDeposit(page, wallet, amount, retained) {
  const before = await walletBalance(wallet);
  let sent = 0;
  let purchase;
  let lost = 0;
  const rpc = '**/rpc';
  const txs = `${horizon}/transactions/*`;
  const other = await page.context().newPage();
  const release = Promise.withResolvers();
  const interrupt = async route => {
    const method = route.request().postDataJSON()?.method;
    if (method === 'sendTransaction') sent++;
    // Pause the first tab between the exchange and the deposit. A second
    // tab can see the hash but must not clear it or start another exchange.
    if (method === 'getTransaction' && sent === 1) {
      purchase = route.request().postDataJSON().params.hash;
      await release.promise;
    }
    if (method === 'getTransaction' && sent >= 2) {
      lost++;
      return route.abort('connectionclosed');
    }
    return route.continue();
  };
  await page.route(rpc, interrupt);
  await page.route(txs, route => route.abort('connectionclosed'));
  try {
    await other.goto(page.url());
    await other.getByRole('button', { name: 'Add USDC', exact: true }).waitFor();
    await click(page, 'Add USDC');
    const modal = page.getByRole('dialog');
    await modal.getByLabel('Amount').fill(decimal(amount));
    await click(modal, 'Review deposit');
    const maximum = await quotedXlm(modal, 'Maximum cost');
    assert.equal(await modal.getByText('New trustline reserve').count(), 0);
    const buy = amount - retained;
    await modal.getByText('From classic account').locator('..').getByText(`${decimal(retained)} USDC`).waitFor();
    await modal.getByText('Buy on Stellar').locator('..').getByText(`${decimal(buy)} USDC`).waitFor();
    const submission = page.waitForResponse(response => response.url().endsWith('/rpc') &&
      response.request().postDataJSON().method === 'sendTransaction' && sent === 2);
    await click(modal, 'Confirm deposit');
    await click(other, 'Check previous deposit');
    const view = other.getByRole('dialog');
    await view.getByText('A deposit is in progress in another tab').waitFor();
    await view.getByText('Stellar exchange', { exact: true }).waitFor();
    assert.equal(await view.getByRole('button', { name: 'Review balances' }).count(), 0);
    assert.equal(await view.getByRole('button', { name: 'Confirm deposit' }).count(), 0);
    release.resolve();
    const { result: { hash, status } } = await (await submission).json();
    assert.equal(status, 'PENDING');
    await modal.locator(`a[href$="${hash}"]`).waitFor();
    await view.locator(`a[href$="${hash}"]`).waitFor();
    assert.equal(await modal.getByRole('button', { name: 'Confirm deposit' }).count(), 0);
    await page.unroute(txs);
    await page.reload();
    await click(page, 'Check previous deposit');
    await modal.getByText(/Transaction confirmed in ledger/).waitFor();
    assert.equal(await modal.locator('a').getAttribute('href'), `${horizon}/transactions/${hash}`);
    await screenshot(page, 'deposit-recovered');
    await click(modal, 'Review balances');
    await view.waitFor({ state: 'hidden' });
    await other.getByRole('button', { name: 'Add USDC', exact: true }).waitFor();
    await other.locator('[data-balance]').filter({ hasText: decimal(before + amount) }).waitFor();
    await page.locator('[data-balance]').filter({ hasText: decimal(before + amount) }).waitFor();
    assert.equal(await walletBalance(wallet), before + amount);
    await page.getByText(/USDC in your classic account/).waitFor({ state: 'hidden' });
    await checkExchange(`${horizon}/transactions/${purchase}`, buy, maximum);
    assert.equal(sent, 2, 'Only one exchange and one deposit should have been submitted.');
    assert.ok(lost >= 2, 'Both confirmation attempts must be independent of RPC.');
    console.log('Verified one deposit across two tabs, interrupted confirmation and reload:', hash);
  } finally {
    release.resolve();
    await other.close();
    await page.unroute(rpc, interrupt);
    await page.unroute(txs);
  }
}
