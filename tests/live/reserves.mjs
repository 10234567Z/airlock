import assert from 'node:assert/strict';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { amountOf, decimal } from '../../src/core/values.ts';
import { classic, horizon, network, server } from '../../src/stellar/network.ts';
import { maxFee } from '../../src/stellar/submit.ts';
import { click, screenshot } from './devices.mjs';

const sponsoring = account => account.ext.v1?.ext.v2?.numSponsoring ?? 0;

export async function quotedXlm(section, label) {
  const text = await section.getByText(label, { exact: true }).locator('..').locator('strong').innerText();
  assert.match(text, / XLM$/);
  return amountOf(text.slice(0, -4));
}

async function cost(hash) {
  const actual = await server.getTransaction(hash);
  assert.equal(actual.status, 'SUCCESS');
  const tx = TransactionBuilder.fromXDR(actual.envelopeXdr.toXDR('base64'), network);
  assert.equal(Buffer.from(tx.hash()).toString('hex'), hash);
  const bid = BigInt(tx.fee);
  const charged = actual.resultXdr.feeCharged;
  assert.ok(charged > 0n && charged <= bid && bid <= maxFee);
  return { tx, bid, charged };
}

// A direct deposit needs one transaction. The first purchase also covers
// the classic changeTrust operation in its bid, separate from the reserve.
export async function checkDepositFees(modal, limit, purchase = true) {
  const links = await modal.locator('a').evaluateAll(items => items.map(a => a.href));
  assert.equal(links.length, purchase ? 2 : 1);
  const fees = await Promise.all(links.map(url => cost(url.split('/').at(-1))));
  assert.equal(limit, maxFee + (purchase ? fees[0].bid : 0n));
  const charged = fees.reduce((sum, row) => sum + row.charged, 0n);
  assert.equal(await quotedXlm(modal, 'Network fees paid'), charged);
  return links;
}

export async function checkFundingFee(page) {
  const hash = await page.evaluate(() => {
    const id = location.hash.slice('#transfer/'.length);
    return JSON.parse(localStorage.getItem(`airlock:testnet:transfer:${id}`)).hashes.fund;
  });
  const { tx } = await cost(hash);
  assert.equal(tx.operations[0].type, 'invokeHostFunction');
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
  const [after, transfer, { tx, bid, charged }] = await Promise.all([classic(id), classic(transit), cost(hash)]);
  assert.equal(tx.source, id);
  assert.equal(tx.operations.length, 14);
  assert.equal(bid, fee);
  assert.equal(before.balance - after.account.balance, charged);
  const additional = sponsoring(after.account) - sponsoring(before);
  assert.equal(BigInt(additional) * base, reserve);
  assert.equal(transfer.account.ext.v1.ext.v2.numSponsored, additional);
  assert.equal(transfer.account.balance, 0n);
  assert.equal(transfer.account.signers.length, 9);
  console.log(`Verified ${decimal(reserve)} XLM held and ${decimal(charged)} XLM charged for setup:`, hash);
}
