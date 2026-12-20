import assert from 'node:assert/strict';
import test from 'node:test';
import { instructions } from '../src/protocol/instructions.ts';
import { checkSetupCost, setup, setupCost } from '../src/protocol/lock.ts';
import { xlmBalance } from '../src/stellar/reserves.ts';
import { inclusionFee, maxFee, transaction } from '../src/stellar/submit.ts';
import { plan } from './plan.ts';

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

test('setup estimates match the actual signer set and transaction bid before either key signs', async () => {
  const p = plan();
  const sequence = 9007199254740993n;
  const builder = await transaction({ id: p.sponsor, sign: async () => assert.fail() }, sequence);
  for (const op of setup(p)) builder.addOperation(op);
  const tx = builder.build();
  assert.equal(tx.sequence, String(sequence + 1n));
  assert.equal(tx.signatures.length, 0);
  const bid = BigInt(tx.fee);
  for (const base of [5_000_000n, 6_000_001n]) {
    const reviewed = setupCost(base);
    assert.equal(reviewed.reserve, BigInt(3 + instructions(p).all.length) * base);
    assert.equal(reviewed.fee, BigInt(tx.operations.length) * BigInt(inclusionFee));
    const minimum = reviewed.reserve + bid + maxFee;
    checkSetupCost(reviewed, base, minimum, bid);
    assert.throws(() => checkSetupCost(reviewed, base + 1n, minimum, bid), /changed/);
    assert.throws(() => checkSetupCost(reviewed, base, minimum, bid + 1n), /changed/);
    assert.throws(() => checkSetupCost(reviewed, base, minimum - 1n, bid), /Insufficient/);
  }
});
