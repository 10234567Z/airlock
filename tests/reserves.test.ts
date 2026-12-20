import assert from 'node:assert/strict';
import test from 'node:test';
import { xlmBalance } from '../src/stellar/reserves.ts';

test('native spending excludes reserves and selling liabilities without double-counting sponsorships', () => {
  const base = 5_000_000n;
  const payer = { balance: 100_000_000n, numSubEntries: 1, numSponsoring: 12, numSponsored: 0, selling: 7n };
  assert.deepEqual(xlmBalance(base, payer), {
    balance: payer.balance, minimum: 75_000_000n, sponsoring: 60_000_000n, available: 24_999_993n,
  });
  const transfer = { balance: 0n, numSubEntries: 10, numSponsoring: 0, numSponsored: 12, selling: 0n };
  assert.equal(xlmBalance(base, transfer).minimum, 0n);
  assert.equal(xlmBalance(base, { ...payer, numSponsoring: 0 }).available, 84_999_993n);
  assert.equal(xlmBalance(7_000_000n, payer).available, 0n);
  assert.throws(() => xlmBalance(0n, payer));
  assert.throws(() => xlmBalance(base, { ...transfer, numSponsored: 13 }));
});
