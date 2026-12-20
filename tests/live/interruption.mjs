import assert from 'node:assert/strict';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { decimal } from '../../src/core/values.ts';
import { classic, horizon, network, server, walletBalance } from '../../src/stellar/network.ts';
import { maxFee } from '../../src/stellar/submit.ts';
import { click, passkeyUses, screenshot } from './devices.mjs';
import { checkExchange } from './wallet.mjs';
import { quotedXlm } from './reserves.mjs';

// Submit through the normal wallet gateway. Interrupt only the subsequent
// confirmation reads, then reload and let the real Horizon index catch up.
export async function interruptedDeposit(approval, wallet, amount, retained) {
  const page = await approval.context().newPage();
  await page.goto(new URL('/', approval.url()).href);
  await page.locator('.balance summary').click();
  const payer = await page.locator('.balance .identifier code').last().innerText();
  const { account } = await classic(payer);
  const before = await walletBalance(wallet);
  const sent = [];
  const assertions = passkeyUses(approval);
  assert.ok(assertions > 0, 'The authenticator must have seen the recovery assertion.');
  let purchase;
  let lost = 0;
  const rpc = '**/rpc';
  const txs = `${horizon}/transactions/*`;
  const other = await page.context().newPage();
  const release = Promise.withResolvers();
  const interrupt = async route => {
    const { method, params } = route.request().postDataJSON();
    if (method === 'sendTransaction') sent.push(TransactionBuilder.fromXDR(params.transaction, network));
    if (method === 'getTransaction' && sent.length === 1) purchase = params.hash;
    // Pause the deposit after the purchase has settled and the next
    // sequence has been selected. The approval would compete for this slot.
    if (method === 'simulateTransaction') await release.promise;
    if (method === 'getTransaction' && sent.length >= 2) {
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
    const feeLimit = await quotedXlm(modal, 'Network fee limit');
    assert.equal(await modal.getByText('New trustline reserve').count(), 0);
    const buy = amount - retained;
    await modal.getByText('From classic account').locator('..').getByText(`${decimal(retained)} USDC`).waitFor();
    await modal.getByText('Buy on Stellar').locator('..').getByText(`${decimal(buy)} USDC`).waitFor();
    const simulation = page.waitForRequest(r => r.url().endsWith('/rpc') &&
      r.postDataJSON().method === 'simulateTransaction');
    await click(modal, 'Confirm deposit');
    await click(other, 'Check previous deposit');
    const view = other.getByRole('dialog');
    await view.getByText('A deposit is in progress in another tab').waitFor();
    await view.getByText('Stellar exchange', { exact: true }).waitFor();
    assert.equal(await view.getByRole('button', { name: 'Review balances' }).count(), 0);
    assert.equal(await view.getByRole('button', { name: 'Confirm deposit' }).count(), 0);
    await simulation;
    assert.equal((await classic(payer)).line.balance, amount);
    await approval.bringToFront();
    await click(approval, 'Approve with passkey');
    await approval.getByRole('alert').filter({ hasText: 'Another tab is using this fee account' }).waitFor();
    assert.equal(passkeyUses(approval), assertions);
    const submission = page.waitForResponse(response => response.url().endsWith('/rpc') &&
      response.request().postDataJSON().method === 'sendTransaction');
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
    const tx = await server.getTransaction(hash);
    assert.equal(tx.status, 'SUCCESS');
    await modal.getByText(`Network fee paid: ${decimal(tx.resultXdr.feeCharged)} XLM`).waitFor();
    // The lock is free, but the interrupted deposit still needs review.
    await click(approval, 'Approve with passkey');
    await approval.getByRole('alert').filter({ hasText: 'Check previous deposit' }).waitFor();
    assert.equal(passkeyUses(approval), assertions);
    await screenshot(page, 'deposit-recovered');
    await click(modal, 'Review balances');
    await approval.getByRole('alert').filter({ hasText: 'Check previous deposit' }).waitFor({ state: 'hidden' });
    assert.equal(passkeyUses(approval), assertions);
    await view.waitFor({ state: 'hidden' });
    await other.getByRole('button', { name: 'Add USDC', exact: true }).waitFor();
    await other.locator('[data-balance]').filter({ hasText: decimal(before + amount) }).waitFor();
    await page.locator('[data-balance]').filter({ hasText: decimal(before + amount) }).waitFor();
    assert.equal(await walletBalance(wallet), before + amount);
    await page.getByText(/USDC in your classic account/).waitFor({ state: 'hidden' });
    await checkExchange(`${horizon}/transactions/${purchase}`, buy, maximum);
    assert.deepEqual(sent.map(tx => [tx.source, BigInt(tx.sequence)]), [
      [payer, account.seqNum + 1n], [payer, account.seqNum + 2n],
    ]);
    assert.equal(feeLimit, BigInt(sent[0].fee) + maxFee);
    assert.ok(BigInt(sent[1].fee) <= maxFee);
    assert.equal((await classic(payer)).account.seqNum, account.seqNum + 2n);
    assert.ok(lost >= 2, 'Both confirmation attempts must be independent of RPC.');
    console.log('One deposit across three tabs. Blocked competing approvals until confirmation and review:', hash);
  } finally {
    release.resolve();
    await other.close();
    await page.close();
    await approval.bringToFront();
  }
}
