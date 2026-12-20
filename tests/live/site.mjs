import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decode } from '../../src/core/code.ts';
import { requestCode } from '../../src/core/request.ts';
import { checkMemoBytes, click, heading, launch, screenshot } from './devices.mjs';

// Point this at the root of a built site. All network checks are read-only.
assert.ok(process.argv[2], 'Pass the site URL, including its final slash.');
const site = new URL(process.argv[2]);
assert.ok(site.pathname.endsWith('/') && (site.protocol === 'https:' || site.hostname === 'localhost'));
const relay = new URL('relay/', site);
const examples = JSON.parse(await readFile(new URL('../../docs/receipts.json', import.meta.url)));
const browser = await launch();
const errors = [];
function observe(context) {
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  context.on('request', request => {
    const url = new URL(request.url());
    if (url.origin === site.origin && request.method() !== 'GET') errors.push(request.url());
    if (url.hostname === 'friendbot.stellar.org') errors.push('Unrequested activation');
    if (request.method() === 'POST' && request.postDataJSON().method === 'sendTransaction') {
      errors.push('Unrequested transaction');
    }
  });
  context.on('response', response => {
    if (response.url().startsWith(site.href) && response.status() >= 400) errors.push(response.url());
  });
}

async function checkPayers(page) {
  const keys = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('airlock-testnet', 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await Promise.all(['wallet', 'relay'].map(async role => {
        const { privateKey, publicKey } = await new Promise((resolve, reject) => {
          const lookup = db.transaction('payers').objectStore('payers').get(role);
          lookup.onsuccess = () => resolve(lookup.result);
          lookup.onerror = () => reject(lookup.error);
        });
        return {
          algorithm: privateKey.algorithm.name, usages: privateKey.usages, extractable: privateKey.extractable,
          id: Array.from(new Uint8Array(await crypto.subtle.exportKey('raw', publicKey))),
        };
      }));
    } finally {
      db.close();
    }
  });
  for (const key of keys) {
    assert.equal(key.algorithm, 'Ed25519');
    assert.equal(key.extractable, false);
    assert.deepEqual(key.usages, ['sign']);
    assert.equal(key.id.length, 32);
  }
  assert.notDeepEqual(keys[0].id, keys[1].id);
  return keys.map(key => key.id);
}

try {
  const context = await browser.newContext();
  observe(context);
  const wallet = await context.newPage();
  await wallet.goto(site.href);
  await wallet.getByRole('button', { name: 'Create passkey wallet' }).waitFor();
  await wallet.locator('.network.online').waitFor();
  await screenshot(wallet, 'site-wallet');
  await screenshot(wallet, 'site-mobile', 375, 812);
  const link = await wallet.getByRole('link', { name: 'View a Testnet payment receipt' }).evaluate(a => a.href);
  const web = examples.find(item => item.approvalOrigin.startsWith('https:') && item.outcome === 'delivered');
  assert.equal(link, `${relay.href}#receipt/${web.code}`);
  await click(wallet.getByRole('navigation'), 'How it works');
  const receive = wallet.getByRole('dialog').getByRole('link', { name: 'Receive in the relay' });
  assert.equal(await receive.evaluate(a => a.href), `${relay.href}#receive`);
  await click(wallet.getByRole('dialog'), 'Close');

  const payment = decode(web.code);
  const request = requestCode(payment);
  await wallet.goto(`${site.href}#pay/${request}`);
  await wallet.getByText(payment.memo.value, { exact: true }).waitFor();
  await wallet.getByText(payment.recipient, { exact: true }).waitFor();
  await screenshot(wallet, 'site-request', 320, 700);
  await checkMemoBytes(wallet, payment.memo.value, 'preview-memo-bytes');
  await wallet.goto(`${site.href}#pay/${request}&amount=1`);
  await wallet.getByRole('alert').filter({ hasText: 'Cannot import' }).waitFor();
  assert.equal(await wallet.getByText(payment.recipient, { exact: true }).count(), 0);
  await wallet.getByRole('link', { name: 'Dismiss request' }).click();
  await wallet.getByRole('alert').waitFor({ state: 'hidden' });

  const reader = await browser.newContext();
  observe(reader);
  const receipts = await reader.newPage();
  for (const item of examples) {
    await receipts.goto(`${relay.href}#receipt/${item.code}`);
    await heading(receipts, item.outcome === 'delivered' ? 'Payment delivered' : 'USDC returned');
    await receipts.locator(`a[href$="${item.settlement}"]`).first().waitFor();
    await receipts.getByText('Passkey signature verified', { exact: true }).waitFor();
    await receipts.getByText(item.approvalOrigin, { exact: true }).waitFor();
    assert.equal(await receipts.evaluate(() => localStorage.length), 0);
    assert.deepEqual(await receipts.evaluate(() => indexedDB.databases()), []);
  }
  await receipts.goto(`${relay.href}#receipt/${examples[0].code.replace(':I:', ':T:')}`);
  await receipts.getByRole('alert').filter({ hasText: 'Could not verify' }).waitFor();
  const rpc = 'https://soroban-testnet.stellar.org/**';
  await receipts.route(rpc, route => route.abort('connectionclosed'));
  await receipts.goto(link);
  await heading(receipts, 'Payment delivered');
  await receipts.locator(`a[href$="${web.settlement}"]`).first().waitFor();
  const unavailable = receipts.getByRole('alert').filter({ hasText: 'Passkey check unavailable' });
  await unavailable.waitFor();
  assert.equal(await receipts.getByText('Passkey signature verified').count(), 0);
  await receipts.unroute(rpc);
  await click(unavailable, 'Retry');
  await receipts.getByText('Passkey signature verified', { exact: true }).waitFor();
  await receipts.getByText('Inspect on-chain instructions').click();
  const memoBytes = Buffer.from(payment.memo.value, 'utf8').toString('hex');
  await receipts.getByText(memoBytes, { exact: true }).waitFor();
  await reader.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: relay.origin });
  await receipts.bringToFront();
  for (const [name, expected] of [['Copy memo', payment.memo.value], ['Copy memo bytes', memoBytes]]) {
    await click(receipts, name);
    assert.equal(await receipts.evaluate(() => navigator.clipboard.readText()), expected);
  }
  assert.deepEqual(await receipts.evaluate(() => indexedDB.databases()), []);
  console.log(`Verified ${examples.length} public receipts without creating a fee key. Rejected a changed memo type.`);

  const courier = await context.newPage();
  await courier.goto(relay.href);
  await heading(courier, 'Transfer relay');
  await courier.locator('.network.online').waitFor();
  const payers = await checkPayers(courier);
  await screenshot(courier, 'site-relay');
  await context.grantPermissions([], { origin: relay.origin });
  await click(courier, 'Scan QR');
  const camera = courier.getByRole('dialog');
  await camera.getByRole('alert').filter({ hasText: 'load a QR image' }).waitFor();
  await click(camera, 'Close');
  await courier.getByLabel('Load QR image').setInputFiles({
    name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('invalid'),
  });
  await courier.getByRole('alert').filter({ hasText: 'Could not read the image' }).waitFor();
  await courier.getByLabel('Transfer code').fill(examples[0].code);
  await click(courier, 'Verify transfer');
  await heading(courier, 'Delivered');
  await courier.evaluate(() => {
    const key = `airlock:relay:testnet:transfer:${location.hash.slice('#transfer/'.length)}`;
    const saved = JSON.parse(localStorage.getItem(key));
    if (!saved || localStorage.getItem(key.replace(':relay:', ':'))) throw new Error('Journal scope mismatch');
    // Only a decoded code may contribute terms. Ignore stray fields and
    // damaged local records without affecting the other application.
    saved.plan = {};
    saved.hashes = { fund: '../bad-hash' };
    saved.savedAt = 'unknown';
    localStorage.setItem(key, JSON.stringify(saved));
    localStorage.setItem('airlock:testnet:wallet', '{');
    localStorage.setItem('airlock:testnet:registration', '{}');
  });
  await courier.reload();
  await heading(courier, 'Delivered');
  assert.equal(await courier.getByText('Unconfirmed hash').count(), 0);
  await courier.goto(`${relay.href}#activity`);
  await courier.getByRole('link').filter({ hasText: 'Delivered' }).waitFor();
  assert.equal(await courier.locator('.activity-row time').count(), 0);
  await courier.evaluate(() => {
    const key = Object.keys(localStorage).find(k => k.startsWith('airlock:relay:testnet:transfer:'));
    localStorage.setItem(key, JSON.stringify({ code: 'incomplete' }));
  });
  await courier.goto(`${relay.href}#open/${examples[0].code}`);
  await heading(courier, 'Delivered');
  await wallet.reload();
  await wallet.getByRole('button', { name: 'Use existing passkey' }).waitFor();
  assert.deepEqual(await checkPayers(wallet), payers);
  await courier.goto(`${relay.href}#transfer/missing`);
  await heading(courier, 'Airlock could not open this view');
  await click(courier, 'Return home');
  await heading(courier, 'Transfer relay');
  await courier.goto(`${relay.href}licenses.html`);
  await courier.getByText(/@stellar\/stellar-sdk .*Apache/).click();
  await courier.locator('details[open] pre').filter({ hasText: 'Apache License' }).waitFor();
  assert.deepEqual(errors, []);
  console.log('Wallet, relay, saved transfer, error recovery and license pages verified:', site.href);
} finally {
  await browser.close();
}

const restricted = await launch(undefined, ['--disable-local-storage']);
try {
  const context = await restricted.newContext();
  observe(context);
  const page = await context.newPage();
  await page.goto(site.href);
  await heading(page, 'Airlock needs site storage');
  await click(page, 'Try again');
  await page.getByText(/Public receipts work without storage/).waitFor();
  await page.goto(relay.href);
  await page.getByRole('alert').filter({ hasText: 'Allow site storage' }).waitFor();
  await page.goto(`${relay.href}#receipt/${examples[0].code}`);
  await page.getByText('Passkey signature verified', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => indexedDB.databases()), []);
  assert.deepEqual(errors, []);
  console.log('Blocked browser storage prevents signing and leaves public receipts accessible.');
} finally {
  await restricted.close();
}
