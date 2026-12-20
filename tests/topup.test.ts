import assert from 'node:assert/strict';
import test from 'node:test';
import { exchangeLimit } from '../src/stellar/topup.ts';

test('the strict-receive limit never spends more than the quoted price plus 1%', () => {
  for (const price of [0n, 1n, 99n, 100n, 101n, 199n, 200n, 226698n, 9007199254740993n]) {
    const limit = exchangeLimit(price);
    assert.ok(limit >= price);
    assert.ok(limit * 100n <= price * 101n);
    assert.ok((limit + 1n) * 100n > price * 101n);
  }
});
