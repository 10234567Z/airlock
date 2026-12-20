import assert from 'node:assert/strict';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { amountOf } from '../../src/core/values.ts';
import { balanceKey, horizon, instanceKey, network, server } from '../../src/stellar/network.ts';
import { checkExtension, duration } from '../../src/stellar/storage.ts';
import { click, screenshot } from './devices.mjs';

// Compare both records before and after the extension. Only their lifetimes
// should change. The receipt and fee come from the confirmed transaction.
export async function checkStorage(page, wallet) {
  const keys = [instanceKey(wallet), balanceKey(wallet)];
  const before = await server.getLedgerEntries(...keys);
  assert.equal(before.entries.length, 2);
  await page.locator('.balance summary').click();
  const feeAccount = await page.locator('.balance .identifier code').last().innerText();
  await click(page, 'Extend storage');
  const modal = page.getByRole('dialog');
  await modal.getByText(wallet, { exact: true }).waitFor();
  for (const entry of before.entries) {
    await modal.getByText(`#${entry.liveUntilLedgerSeq}`, { exact: true }).first().waitFor();
  }
  const shown = await modal.getByText('Maximum fee').locator('..').locator('strong').innerText();
  assert.match(shown, / XLM$/);
  await screenshot(page, 'extend-storage', 375, 812);
  await click(modal, 'Confirm extension');
  await modal.getByText(/Wallet and balance storage verified/).waitFor();
  const link = await modal.getByRole('link').getAttribute('href');
  const hash = link.split('/').at(-1);
  assert.equal(link, `${horizon}/transactions/${hash}`);
  const actual = await server.getTransaction(hash);
  assert.equal(actual.status, 'SUCCESS');
  const tx = TransactionBuilder.fromXDR(actual.envelopeXdr.toXDR('base64'), network);
  assert.equal(Buffer.from(tx.hash()).toString('hex'), hash);
  checkExtension(tx, feeAccount, wallet, true);
  assert.equal(BigInt(tx.fee), amountOf(shown.slice(0, -4)));
  assert.ok(actual.resultXdr.feeCharged <= BigInt(tx.fee));
  const after = await server.getLedgerEntries(...keys);
  for (const entry of before.entries) {
    const current = after.entries.find(e => e.key.toXDR('hex') === entry.key.toXDR('hex'));
    assert.equal(current.val.toXDR('hex'), entry.val.toXDR('hex'));
    assert.ok(current.liveUntilLedgerSeq >= actual.ledger + duration);
  }
  await click(modal, 'Done');
  await page.getByText(/about 90 days left/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Extend storage' }).count(), 0);
  await page.locator('.balance summary').click();
  console.log('Verified wallet and balance storage extension', link);
}
