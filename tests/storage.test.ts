import test from 'node:test';
import assert from 'node:assert/strict';
import { Account, Networks, Operation, SorobanDataBuilder, TransactionBuilder, type xdr } from '@stellar/stellar-sdk';
import { balanceKey, instanceKey, network } from '../src/stellar/network.ts';
import { checkExtension, duration } from '../src/stellar/storage.ts';
import { plan } from './plan.ts';

test('storage rent covers only the reviewed wallet and its existing USDC entry', () => {
  const { sponsor, wallet, recipient } = plan();
  const instance = instanceKey(wallet);
  const funds = balanceKey(wallet);
  const other = balanceKey(plan().wallet);
  type Options = { fee?: string; passphrase?: string; extendTo?: number; source?: string };
  function extension(read: xdr.LedgerKey[], write: xdr.LedgerKey[] = [], options: Options = {}) {
    const { fee = '1000', passphrase = network, extendTo = duration, source } = options;
    return new TransactionBuilder(new Account(sponsor, '0'), { fee, networkPassphrase: passphrase })
      .setTimeout(120).setSorobanData(new SorobanDataBuilder().setFootprint(read, write).build())
      .addOperation(Operation.extendFootprintTtl({ extendTo, source })).build();
  }
  checkExtension(extension([instance]), sponsor, wallet, false);
  checkExtension(extension([funds, instance]), sponsor, wallet, true);
  for (const tx of [
    extension([instance]), extension([funds]), extension([other, instance]), extension([instance, instance]),
    extension([instance, funds, other]), extension([instance, funds], [other]),
    extension([instance, funds], [], { fee: '10000001' }),
    extension([instance, funds], [], { passphrase: Networks.PUBLIC }),
    extension([instance, funds], [], { extendTo: duration - 1 }),
    extension([instance, funds], [], { source: recipient }),
  ]) assert.throws(() => checkExtension(tx, sponsor, wallet, true), /Unexpected wallet storage/);
  assert.throws(() => checkExtension(extension([instance]), recipient, wallet, false));
  assert.throws(() => checkExtension(extension([instance, funds]), sponsor, wallet, false));
});
