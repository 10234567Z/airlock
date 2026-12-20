import assert from 'node:assert/strict';
import { AccountRequiresMemoError, Horizon, Memo, TransactionBuilder } from '@stellar/stellar-sdk';
import { instructions } from '../src/protocol/instructions.ts';
import { memoRequirement } from '../src/stellar/memo.ts';
import { horizon, network } from '../src/stellar/network.ts';

// Keep the check independent of the app's UI. Stellar's SDK checks account
// data for a payment without a memo. Neither of these envelopes is submitted.
export async function verifyRequirement(plan, publication) {
  const sdk = new Horizon.Server(horizon, { timeout: 15_000 });
  const { recipient } = plan;
  const [row, current, account] = await Promise.all([
    sdk.transactions().transaction(publication).call(), memoRequirement(recipient), sdk.loadAccount(recipient),
  ]);
  const tx = TransactionBuilder.fromXDR(row.envelope_xdr, network);
  assert.equal(Buffer.from(tx.hash()).toString('hex'), publication);
  // The SDK exposes the ledger link as row.ledger() and the number here.
  assert.ok(row.successful && row.ledger_attr < plan.born);
  assert.equal(tx.source, recipient);
  assert.deepEqual(tx.operations, [{ type: 'manageData', name: 'config.memo_required', value: Uint8Array.of(49) }]);
  assert.equal(account.data_attr['config.memo_required'], 'MQ==');
  assert.equal(current.rule, 'required');
  const { payment } = instructions(plan);
  const missing = TransactionBuilder.cloneFrom(payment, { memo: Memo.none(), networkPassphrase: network }).build();
  await assert.rejects(sdk.checkMemoRequired(missing), e =>
    e instanceof AccountRequiresMemoError && e.accountId === recipient && e.operationIndex === 0);
  await sdk.checkMemoRequired(payment);
  console.log('SEP-29: the Stellar SDK requires a memo at this address and accepted the approved payment.',
    `${horizon}/transactions/${publication}`);
}
