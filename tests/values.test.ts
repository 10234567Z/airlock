import test from 'node:test';
import assert from 'node:assert/strict';
import { amountOf, decimal, stellarMemo } from '../src/core/values.ts';

test('classic amounts preserve every stroop up to signed int64', () => {
  for (const input of ['0.0000001', '1', '709008803.7999999', '922337203685.4775807']) {
    assert.equal(decimal(amountOf(input)), input);
  }
  for (const input of ['0', '', '1e8', '-1', '1.', ' 1', '0.00000001', '922337203685.4775808']) {
    assert.throws(() => amountOf(input));
  }
});

test('memo IDs never pass through Number or lose leading zeros silently', () => {
  for (const value of ['0', '9007199254740993', '18446744073709551615']) {
    assert.equal(stellarMemo({ type: 'id', value }).value, value);
  }
  for (const value of ['01', '1.2', '-1', '18446744073709551616']) {
    assert.throws(() => stellarMemo({ type: 'id', value }));
  }
});

test('text memos preserve the exact UTF-8 string and enforce byte limits', () => {
  for (const value of ['001', 'é'.repeat(14), '订单 13']) {
    assert.equal(stellarMemo({ type: 'text', value }).value, value);
  }
  for (const value of ['', 'a ', 'é'.repeat(15), 'a\u202e3', '\ud800', 'b\nc', '\uFFFD']) {
    assert.throws(() => stellarMemo({ type: 'text', value }));
  }
});
