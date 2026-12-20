import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { Asset, Operation } from '@stellar/stellar-sdk';
import { decimal, stellarMemo } from '../../src/core/values.ts';
import { inbox, operationNumber, requestedPayments } from '../../src/stellar/incoming.ts';
import { classic, horizon, usdc } from '../../src/stellar/network.ts';
import { activate, newKeys, payerFrom } from '../../src/stellar/payer.ts';
import { submit, transaction } from '../../src/stellar/submit.ts';
import { quote } from '../../src/stellar/topup.ts';
import { click, device, launch, screenshot } from './devices.mjs';
import { setRequirement } from './requirement.mjs';
import { checkExchange, request } from './wallet.mjs';

// A classic sender can fulfill a request without an Airlock wallet. Put
// both payments in one Testnet transaction so the only distinction is one
// stroop and the position within the envelope. Both share the text memo.
async function sendBatch(payer, { amount, recipient, memo }) {
  const total = amount * 2n + 1n;
  const offer = await quote(payer, total);
  assert.equal(offer.buy, total);
  const builder = await transaction(payer, offer.sequence);
  builder.addMemo(stellarMemo(memo));
  builder.addOperation(Operation.pathPaymentStrictReceive({
    sendAsset: Asset.native(), sendMax: decimal(offer.maximum),
    destination: payer.id, destAsset: usdc, destAmount: decimal(total), path: [],
  }));
  for (const value of [amount + 1n, amount]) {
    builder.addOperation(Operation.payment({ asset: usdc, destination: recipient, amount: decimal(value) }));
  }
  const receipt = await submit(payer, builder.build());
  assert.equal((await classic(recipient)).line.balance, total);
  assert.equal((await classic(payer.id)).line.balance, 0n);
  return { ...receipt, total, maximum: offer.maximum };
}

const match = (page, hash) => page.getByRole('status').filter({ hasText: 'Matching deposit' })
  .locator(`a[href$="${hash}"]`);

// Hold a real pre-payment history read in another tab. After the first tab
// sees the payment, the older response must not bring back the request QR.
async function acrossTabs(relay, url, send) {
  const other = await relay.context().newPage();
  const before = Promise.withResolvers();
  const release = Promise.withResolvers();
  try {
    await other.addInitScript(() => {
      window.offeredPayment = false;
      new MutationObserver(() => {
        if (document.querySelector('.qr img, a[href*="#pay/"]')) window.offeredPayment = true;
      }).observe(document, { childList: true, subtree: true });
    });
    await other.route(url, async route => {
      const read = route.fetch();
      before.resolve(read);
      const response = await read;
      await release.promise;
      await route.fulfill({ response });
    });
    await Promise.all([other.waitForRequest(url), other.goto(relay.url())]);
    const earlier = await before.promise;
    assert.equal(earlier.status(), 200);
    assert.ok((await earlier.json())._embedded.records.every(item => item.type !== 'payment'));
    await relay.bringToFront();
    const batch = await send();
    await relay.reload();
    await match(relay, batch.hash).waitFor();
    release.resolve();
    await match(other, batch.hash).waitFor();
    assert.equal(await other.evaluate(() => window.offeredPayment), false);
    await other.unrouteAll({ behavior: 'wait' });

    // Reopen with exactly that earlier response. The saved hint must hide
    // payment controls, but cannot serve as evidence of a successful deposit.
    await other.route(url, route => route.fulfill({ response: earlier }), { times: 1 });
    await other.reload();
    await other.getByRole('alert').filter({ hasText: 'A previous match is missing' }).waitFor();
    assert.equal(await match(other, batch.hash).count(), 0);
    assert.equal(await other.evaluate(() => window.offeredPayment), false);
    await click(other.getByRole('alert'), 'Retry');
    await match(other, batch.hash).waitFor();
    assert.equal(await other.evaluate(() => window.offeredPayment), false);
    console.log('Delayed history and reopening with an earlier page kept the paid QR hidden.');
    return batch;
  } finally {
    release.resolve();
    await other.close();
  }
}

assert.ok(process.argv[2], 'Pass the site URL, including its final slash.');
const site = new URL(process.argv[2]);
assert.ok(site.pathname.endsWith('/') && (site.protocol === 'https:' || site.hostname === 'localhost'));
const browser = await launch();
try {
  const relay = await device(browser, new URL('relay/', site).href);
  const payer = await payerFrom(await newKeys());
  const amount = BigInt(randomInt(100_000, 500_000));
  const text = `00-${randomUUID().slice(0, 7)}  café+% / 订单`;
  assert.equal(Buffer.byteLength(text), 28);
  const [{ payment }] = await Promise.all([
    request(relay, amount, text), activate(payer, console.log, true),
  ]);
  await relay.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await click(relay, 'Copy requested memo');
  assert.equal(await relay.evaluate(() => navigator.clipboard.readText()), text);
  await screenshot(relay, 'receive-request', 320, 660);
  const url = `${horizon}/accounts/${payment.recipient}/payments?**`;
  const { hash, ledger, total, maximum } = await acrossTabs(relay, url, () => sendBatch(payer, payment));
  const panel = relay.getByRole('status').filter({ hasText: 'Matching deposit' });
  const result = match(relay, hash);
  await result.waitFor();
  await panel.getByText(`Operation 3 · Ledger #${ledger}`, { exact: true }).waitFor();
  assert.equal(await panel.getByRole('link').count(), 1);
  for (const [index, value] of [[2, amount + 1n], [3, amount]]) {
    const row = relay.locator('.inbox .record').filter({ hasText: `Operation ${index} ·` });
    await row.getByText(`+${decimal(value)} USDC`, { exact: true }).waitFor();
    assert.equal(await row.locator('bdi').innerText(), text);
    assert.equal(await row.getByRole('link').getAttribute('href'), `${horizon}/transactions/${hash}`);
  }
  await screenshot(relay, 'receive-matched', 320, 660);
  const { deposits, received } = await inbox(payment.recipient, payment, ledger - 1);
  const indices = records => records.map(item => operationNumber(item.id));
  assert.deepEqual(indices(deposits), [3, 2]);
  assert.deepEqual(indices(received), [3]);
  assert.deepEqual(indices(await requestedPayments(payment, ledger - 1)), [3]);
  assert.deepEqual(await requestedPayments(payment, ledger), []);
  await checkExchange(`${horizon}/transactions/${hash}`, total, maximum);

  // Lose the actual history read. No replacement data is supplied. The
  // browser must offer neither a new payment nor a claim of settlement.
  await relay.route(url, route => route.abort('connectionclosed'));
  await relay.reload();
  await relay.getByText(/Payment controls are hidden/).waitFor();
  assert.equal(await result.count(), 0);
  assert.equal(await relay.locator('.qr img').count(), 0);
  assert.equal(await relay.getByRole('link', { name: 'Open request in wallet' }).count(), 0);
  assert.equal(await relay.getByRole('button', { name: /^(Edit|New) request$/ }).count(), 0);
  await relay.unroute(url);
  await click(relay.getByRole('alert'), 'Retry');
  await result.waitFor();
  assert.equal(await relay.locator('.qr img').count(), 0);

  // A deliberate new request for identical terms has a later ledger.
  await click(relay, 'New request');
  assert.equal(await relay.getByLabel('Amount').inputValue(), '');
  assert.equal(await relay.getByLabel('Deposit memo').inputValue(), '');
  await relay.getByLabel('Amount').fill(decimal(amount));
  await click(relay, 'Text');
  await relay.getByLabel('Deposit memo').fill(text);
  await click(relay, 'Create request');
  await relay.getByText('Awaiting a matching deposit').waitFor();
  await relay.locator('.qr img').waitFor();
  assert.equal(await result.count(), 0);
  const editor = await relay.context().newPage();
  await editor.goto(relay.url());
  await click(editor, 'Edit request');
  assert.equal(await editor.getByLabel('Amount').inputValue(), decimal(amount));
  assert.equal(await editor.getByLabel('Deposit memo').inputValue(), text);
  assert.equal(await relay.getByLabel('Amount').inputValue(), '');
  assert.equal(await relay.getByLabel('Deposit memo').inputValue(), '');
  await editor.close();
  await relay.bringToFront();
  await setRequirement(relay, false);
  console.log('Verified only operation 3 matched, including after a lost history read.', {
    hash, ledger, memo: text, amount: decimal(amount), otherPayment: decimal(amount + 1n), recipient: payment.recipient,
  });
} finally {
  await browser.close();
}
