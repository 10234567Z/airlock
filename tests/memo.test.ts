import assert from 'node:assert/strict';
import test from 'node:test';
import { memoRule, requirementTransaction } from '../src/stellar/memo.ts';
import { network } from '../src/stellar/network.ts';
import { plan } from './plan.ts';

test('only the exact SEP-29 account data value signals a memo requirement', () => {
  assert.equal(memoRule(), 'absent');
  assert.equal(memoRule(Uint8Array.of(49)), 'required');
  for (const bytes of [[], [1], [48], [49, 0], [49, 32], [0, 49]]) {
    assert.equal(memoRule(Uint8Array.from(bytes)), 'unknown');
  }
});

test('memo preference changes only the reviewed account data and rejects stale reviews', () => {
  const { recipient, sponsor } = plan();
  const sequence = 9007199254740993n;
  for (const publish of [true, false]) {
    const review = { id: recipient, publish, sequence, reserve: 5_000_000n, fee: 1000n };
    const tx = requirementTransaction(review, { ...review });
    assert.equal(tx.networkPassphrase, network);
    assert.equal(tx.source, recipient);
    assert.equal(tx.sequence, String(sequence + 1n));
    assert.equal(tx.fee, '1000');
    assert.ok(Number(tx.timeBounds?.maxTime) > 0);
    assert.deepEqual(tx.operations, [{
      type: 'manageData', name: 'config.memo_required', value: publish ? Uint8Array.of(49) : undefined,
    }]);
    for (const change of [
      { id: sponsor }, { publish: !publish }, { sequence: sequence + 1n }, { reserve: 2n }, { fee: 1001n },
    ]) assert.throws(() => requirementTransaction(review, { ...review, ...change }), /changed/);
  }
});
