import test from 'node:test';
import assert from 'node:assert/strict';
import { SorobanDataBuilder, xdr } from '@stellar/stellar-sdk';
import { instructions } from '../src/protocol/instructions.ts';
import { checkReturnBudget } from '../src/protocol/relay.ts';
import { accountKey } from '../src/stellar/network.ts';
import { plan } from './plan.ts';

test('return preflight refuses additional keys, writes, restoration and higher resource costs', () => {
  const p = plan();
  const [first, second] = instructions(p).returns;
  const envelope = first!.toEnvelope();
  assert.ok(envelope.type === 'envelopeTypeTx' && envelope.v1.tx.ext.type === 'sorobanData');
  const fixed = envelope.v1.tx.ext.sorobanData;
  const { readOnly, readWrite } = fixed.resources.footprint;
  const builder = () => new SorobanDataBuilder(fixed);
  checkReturnBudget(first!, fixed);
  checkReturnBudget(second!, fixed);
  checkReturnBudget(first!, builder().setFootprint([...readOnly, ...readWrite], []).build());
  for (const data of [
    builder().setFootprint([accountKey(p.sponsor)], readWrite).build(),
    builder().setFootprint([], [...readOnly, ...readWrite]).build(),
    builder().setResources(fixed.resources.instructions + 1, 0, 0).build(),
    builder().setResourceFee(fixed.resourceFee + 1n).build(),
    new xdr.SorobanTransactionData({
      ...fixed, ext: xdr.SorobanTransactionDataExt.resourceExt(
        new xdr.SorobanResourcesExtV0({ archivedSorobanEntries: [0] }),
      ),
    }),
  ]) assert.throws(() => checkReturnBudget(first!, data), /No attempt used/);
});
