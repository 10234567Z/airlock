import assert from 'node:assert/strict';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { amountOf, decimal } from '../../src/core/values.ts';
import { classic, horizon, network, server } from '../../src/stellar/network.ts';
import { click, screenshot } from './devices.mjs';

const sponsoring = account => account.ext.v1?.ext.v2?.numSponsoring ?? 0;

export async function quotedXlm(section, label) {
  const text = await section.getByText(label, { exact: true }).locator('..').locator('strong').innerText();
  assert.match(text, / XLM$/);
  return amountOf(text.slice(0, -4));
}

// Disable only the small Horizon summary. The wallet must obtain the base
// reserve from the public ledger header through its real local RPC gateway.
export async function checkReserveFallback(page) {
  const summary = `${horizon}/ledgers?**`;
  await page.route(summary, route => route.abort('connectionclosed'));
  try {
    const header = page.waitForResponse(r => r.url().endsWith('/rpc') &&
      r.request().postDataJSON().method === 'getLatestLedger');
    await click(page, 'Refresh balance');
    const { result } = await (await header).json();
    assert.ok(result.headerXdr && result.sequence);
  } finally {
    await page.unroute(summary);
  }
}

export async function reviewSetup(page) {
  const card = page.locator('.balance');
  const details = card.locator('details');
  await card.locator('summary').click();
  const id = await details.locator('.identifier code').last().innerText();
  const [before, { headerXdr }] = await Promise.all([classic(id), server.getLatestLedger()]);
  const base = BigInt(headerXdr.baseReserve);
  const reserve = await quotedXlm(page, 'Temporary reserve');
  const fee = await quotedXlm(page, 'Maximum setup fee');
  assert.equal(reserve, base * 12n);
  const minimum = BigInt(2 + before.account.numSubEntries + sponsoring(before.account)) * base;
  assert.equal(await quotedXlm(details, 'Minimum balance'), minimum);
  assert.equal(await quotedXlm(details, 'Available for fees and purchases'), before.account.balance - minimum);
  await screenshot(page, 'setup-cost', 375, 812);
  await card.locator('summary').click();
  return { before: before.account, id, base, reserve, fee };
}

export async function checkSetup(page, { before, id, base, reserve, fee }) {
  const transit = new URL(page.url()).hash.slice('#transfer/'.length);
  const hash = await page.evaluate(address =>
    JSON.parse(localStorage.getItem(`airlock:testnet:transfer:${address}`)).hashes.setup, transit);
  const [after, transfer, actual] = await Promise.all([classic(id), classic(transit), server.getTransaction(hash)]);
  assert.equal(actual.status, 'SUCCESS');
  const tx = TransactionBuilder.fromXDR(actual.envelopeXdr.toXDR('base64'), network);
  assert.equal(Buffer.from(tx.hash()).toString('hex'), hash);
  assert.equal(tx.source, id);
  assert.equal(tx.operations.length, 14);
  assert.equal(BigInt(tx.fee), fee);
  const charged = actual.resultXdr.feeCharged;
  assert.ok(charged > 0n && charged <= fee);
  assert.equal(before.balance - after.account.balance, charged);
  const additional = sponsoring(after.account) - sponsoring(before);
  assert.equal(BigInt(additional) * base, reserve);
  assert.equal(transfer.account.ext.v1.ext.v2.numSponsored, additional);
  assert.equal(transfer.account.balance, 0n);
  assert.equal(transfer.account.signers.length, 9);
  console.log(`Verified ${decimal(reserve)} XLM held and ${decimal(charged)} XLM charged for setup:`, hash);
}
