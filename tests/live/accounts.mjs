import assert from 'node:assert/strict';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { memoRequirement } from '../../src/stellar/memo.ts';
import { classic, network, server } from '../../src/stellar/network.ts';
import { click, device, heading, launch, screenshot } from './devices.mjs';
import { setRequirement } from './requirement.mjs';

// Opt in with a standalone deployment URL. All tabs share one browser
// profile, so each pair must coordinate access to the same account.
assert.ok(process.argv[2], 'Pass the site URL, including its final slash.');
const site = new URL(process.argv[2]);
assert.ok(site.pathname.endsWith('/') && !site.hash && !site.search && !site.username && !site.password);
assert.ok(site.protocol === 'https:' || (site.protocol === 'http:' && site.hostname === 'localhost'));
const browser = await launch();
const writes = [];
const errors = [];
const rpc = 'https://soroban-testnet.stellar.org/**';
const sending = r => r.method() === 'POST' && r.postDataJSON()?.method === 'sendTransaction';

// Hold the signed transaction before it reaches RPC. The other tab should
// immediately decline the same action without queuing a second submission.
async function compete(owner, other, button) {
  const count = writes.length;
  const resume = Promise.withResolvers();
  await owner.route(rpc, async route => {
    if (sending(route.request())) await resume.promise;
    await route.continue();
  });
  try {
    await owner.bringToFront();
    await Promise.all([owner.waitForRequest(sending), click(owner, button)]);
    assert.equal(writes.length, count + 1);
    const held = await owner.evaluate(async () => (await navigator.locks.query()).held.map(lock => lock.name));
    assert.deepEqual(held, [`airlock:testnet:deposit:${writes.at(-1).source}`]);
    await other.bringToFront();
    await click(other, button);
    const busy = other.getByRole('alert').filter({ hasText: 'Another tab is using this fee account' });
    await busy.waitFor({ timeout: 5000 });
    if (button === 'Finish wallet setup') {
      await click(other, 'Discard unfinished setup');
      await busy.waitFor({ timeout: 5000 });
      assert.ok(await other.evaluate(() => localStorage.getItem('airlock:testnet:registration')));
    }
    assert.equal(writes.length, count + 1);
  } finally {
    resume.resolve();
    await owner.unrouteAll({ behavior: 'wait' });
  }
}

try {
  const account = await device(browser, site.href, true);
  const context = account.context();
  context.on('weberror', error => errors.push(error.error().message));
  context.on('request', r => {
    if (sending(r)) writes.push(TransactionBuilder.fromXDR(r.postDataJSON().params.transaction, network));
  });
  async function tab(path = '') {
    const page = await context.newPage();
    await page.goto(new URL(path, site).href);
    return page;
  }

  const other = await tab();
  // Lose network access after WebAuthn registration but before activation.
  // Both tabs should offer to finish the existing setup after a reload.
  await account.route(rpc, route => {
    const r = route.request();
    return r.method() === 'POST' && r.postDataJSON().method === 'getNetwork'
      ? route.abort('connectionclosed') : route.continue();
  });
  await account.bringToFront();
  await click(account, 'Create passkey wallet');
  await account.getByRole('alert').waitFor();
  await account.unrouteAll({ behavior: 'wait' });
  const pending = await other.evaluate(() => JSON.parse(localStorage.getItem('airlock:testnet:registration')));
  assert.ok(pending?.credentialId);
  assert.equal(writes.length, 0);
  await account.reload();
  await compete(account, other, 'Finish wallet setup');
  await heading(account, 'Passkey wallet');
  await account.locator('.balance summary').click();
  const [wallet, payer] = await account.locator('.balance .identifier code').allInnerTexts();
  const saved = await account.evaluate(() => JSON.parse(localStorage.getItem('airlock:testnet:wallet')));
  assert.equal(saved.credentialId, pending.credentialId);
  assert.equal(saved.publicKey, pending.publicKey);
  assert.equal(payer, pending.deployer);
  assert.equal(await other.evaluate(() => localStorage.getItem('airlock:testnet:registration')), null);
  await other.getByRole('heading', { name: 'Passkey wallet', exact: true }).waitFor({ timeout: 5000 });
  await other.locator('.balance summary').click();
  assert.deepEqual(await other.locator('.balance .identifier code').allInnerTexts(), [wallet, payer]);
  const setupCount = writes.length;

  // Advance the classic account sequence while the storage review is open.
  await click(account, 'Extend storage');
  const view = account.getByRole('dialog');
  await view.getByText('Maximum fee').waitFor();
  const before = await classic(payer);
  assert.ok(!before.line);
  const receive = await tab('#receive');
  await other.goto(new URL('#receive', site).href);
  await compete(other, receive, 'Enable USDC deposits');
  await other.getByText(payer, { exact: true }).waitFor();
  assert.equal((await classic(payer)).account.seqNum, before.account.seqNum + 1n);
  await account.bringToFront();
  await click(view, 'Confirm extension');
  await view.getByRole('alert').filter({ hasText: 'fee account changed' }).waitFor();
  assert.equal(writes.length, setupCount + 1);
  await click(view, 'Close');
  await click(account, 'Extend storage');
  await click(view, 'Confirm extension');
  await view.getByText(/storage verified through ledger/).waitFor();
  await click(view, 'Done');

  const relay = await tab('relay/#receive');
  const second = await tab('relay/#receive');
  await compete(relay, second, 'Enable USDC deposits');
  await relay.getByText('Memo requirement · Off').waitFor();
  const id = await relay.locator('.identifier code').innerText();
  assert.notEqual(id, payer);
  await second.reload();
  for (const page of [relay, second]) {
    await click(page, 'Publish requirement');
    await page.getByRole('dialog').getByText('Maximum fee').waitFor();
  }
  await compete(relay, second, 'Confirm publication');
  await relay.getByText(/Memo requirement published/).waitFor();
  assert.equal((await memoRequirement(id)).rule, 'required');
  await click(relay, 'Done');
  await setRequirement(relay, false);

  // A first deployment after a Testnet reset may also install the shared Wasm.
  const setup = writes.slice(0, setupCount);
  assert.ok(setup.every(tx => tx.source === payer && tx.operations.length === 1));
  const expected = ['hostFunctionTypeCreateContractV2'];
  if (setupCount > 1) expected.unshift('hostFunctionTypeUploadContractWasm');
  assert.deepEqual(setup.map(tx => tx.operations[0].func.type), expected);
  const changes = writes.slice(setupCount);
  assert.deepEqual(changes.map(tx => tx.source), [payer, payer, id, id, id]);
  assert.deepEqual(changes.map(tx => tx.operations[0].type),
    ['changeTrust', 'extendFootprintTtl', 'changeTrust', 'manageData', 'manageData']);
  const hashes = writes.map(tx => Buffer.from(tx.hash()).toString('hex'));
  for (const hash of hashes) assert.equal((await server.getTransaction(hash)).status, 'SUCCESS');
  assert.deepEqual(errors, []);
  console.log('Verified deployment, both trustlines, storage and SEP-29 across tabs.', { wallet, payer, relay: id, hashes });
} catch (error) {
  for (const [i, page] of browser.contexts().flatMap(c => c.pages()).entries()) {
    console.error(i, await page.getByRole('alert').allTextContents());
    await screenshot(page, `accounts-error-${i}`).catch(() => {});
  }
  throw error;
} finally {
  await browser.close();
}
