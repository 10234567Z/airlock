import assert from 'node:assert/strict';
import { StrKey } from '@stellar/stellar-sdk';
import { decimal } from '../src/core/values.ts';
import { instructions } from '../src/protocol/instructions.ts';
import { setupCost } from '../src/protocol/lock.ts';
import { issuer } from '../src/stellar/network.ts';

// Use historical effects, since the sponsor's current minimum balance can
// include unrelated transfers. Each included instruction consumes its own
// pre-authorized signer, including an instruction that failed on-chain.
export async function verifySponsorship(plan, events, read) {
  const setup = events.find(e => e.kind === 'setup' && !e.failure);
  const close = events.find(e => e.kind === 'close' && !e.failure);
  assert.ok(setup && close);
  const effects = async event => (await read(`transactions/${event.hash}/effects?limit=100`))._embedded.records;
  const [ledger, first, last] = await Promise.all([read(`ledgers/${setup.ledger}`), effects(setup), effects(close)]);
  const { all } = instructions(plan);
  const consumed = new Set(events.flatMap(e => e.sequence ? [e.sequence] : []));
  const remaining = all.filter(tx => !consumed.has(tx.sequence));
  const signer = tx => StrKey.encodePreAuthTx(tx.hash());

  function check(rows, action, expected) {
    const key = action === 'created' ? 'sponsor' : 'former_sponsor';
    const changes = kind => rows.filter(e => e.type === `${kind}_sponsorship_${action}` &&
      e.account === plan.transit && e[key] === plan.sponsor);
    assert.equal(changes('account').length, 1);
    assert.deepEqual(changes('trustline').map(e => e.asset), [`USDC:${issuer}`]);
    assert.deepEqual(changes('signer').map(e => e.signer).sort(), expected.map(signer).sort());
  }
  check(first, 'created', all);
  check(last, 'removed', remaining);
  assert.equal(consumed.size + remaining.length, all.length);
  assert.equal(ledger.sequence, setup.ledger);
  const base = BigInt(ledger.base_reserve_in_stroops);
  const held = BigInt(3 + all.length) * base;
  assert.equal(held, setupCost(base).reserve);
  console.log(`  ${decimal(held)} XLM reserve released: ${consumed.size} signers used, ${remaining.length} removed at close.`);
}
