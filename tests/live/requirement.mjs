import assert from 'node:assert/strict';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { amountOf } from '../../src/core/values.ts';
import { memoRequirement } from '../../src/stellar/memo.ts';
import { classic, horizon, network, server } from '../../src/stellar/network.ts';
import { click, screenshot } from './devices.mjs';

export async function setRequirement(page, publish) {
  const id = await page.locator('.identifier code').first().innerText();
  const before = await classic(id);
  const modal = page.getByRole('dialog');
  await click(page, publish ? 'Publish requirement' : 'Remove requirement');
  await modal.getByText(id, { exact: true }).waitFor();
  const detail = async label => {
    const value = await modal.getByText(label, { exact: true }).locator('..').locator('strong').innerText();
    assert.match(value, / XLM$/);
    return amountOf(value.slice(0, -4));
  };
  const fee = await detail('Maximum fee');
  const reserve = await detail(publish ? 'Reserve held' : 'Reserve released');
  const { headerXdr } = await server.getLatestLedger();
  assert.equal(reserve, BigInt(headerXdr.baseReserve));
  await screenshot(page, publish ? 'publish-requirement' : 'remove-requirement', 320, 660);
  await click(modal, publish ? 'Confirm publication' : 'Confirm removal');
  await modal.getByText(publish ? /Memo requirement published/ : /Memo requirement removed/).waitFor();
  const url = await modal.getByRole('link').getAttribute('href');
  const hash = url.split('/').at(-1);
  assert.equal(url, `${horizon}/transactions/${hash}`);
  const actual = await server.getTransaction(hash);
  assert.equal(actual.status, 'SUCCESS');
  const tx = TransactionBuilder.fromXDR(actual.envelopeXdr.toXDR('base64'), network);
  assert.equal(Buffer.from(tx.hash()).toString('hex'), hash);
  assert.equal(tx.source, id);
  assert.equal(BigInt(tx.fee), fee);
  assert.deepEqual(tx.operations, [{
    type: 'manageData', name: 'config.memo_required', value: publish ? Uint8Array.of(49) : undefined,
  }]);
  const after = await classic(id);
  assert.equal(after.account.seqNum, before.account.seqNum + 1n);
  assert.equal(after.account.numSubEntries, before.account.numSubEntries + (publish ? 1 : -1));
  assert.equal(after.account.balance, before.account.balance - actual.resultXdr.feeCharged);
  assert.equal(after.line.balance, before.line.balance);
  assert.equal((await memoRequirement(id)).rule, publish ? 'required' : 'absent');
  await click(modal, 'Done');
  await page.getByText(publish ? 'Memo requirement · Published' : 'Memo requirement · Off').waitFor();
  console.log(publish ? 'Published SEP-29' : 'Removed SEP-29', id, hash);
  return hash;
}
