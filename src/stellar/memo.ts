import { Account, Operation, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { ensure } from '../core/values.ts';
import { accountKey, horizon, network, server } from './network.ts';
import { inclusionFee, submit, type BeforeSend, type Payer } from './submit.ts';

// SEP-29 specifies a single ASCII "1". A different value belongs to the
// account owner; neither replace it nor interpret it as a memo requirement.
export const memoField = 'config.memo_required';
export function memoRule(value?: Uint8Array) {
  if (value === undefined) return 'absent';
  return value.length === 1 && value[0] === 49 ? 'required' : 'unknown';
}

export async function memoRequirement(id: string) {
  const account = accountKey(id);
  const data = xdr.LedgerKey.data(new xdr.LedgerKeyData({
    accountId: account.account.accountId, dataName: memoField,
  }));
  const { entries, latestLedger } = await server.getLedgerEntries(account, data);
  const read = (key: xdr.LedgerKey) => entries.find(entry => entry.key.toXDR('hex') === key.toXDR('hex'))?.val;
  const source = read(account);
  const entry = read(data);
  ensure(source?.type === 'account' && (!entry || entry.type === 'data'),
    'Could not read the memo requirement for this Testnet account.');
  return { rule: memoRule(entry?.data.dataValue.value), sequence: source.account.seqNum, ledger: latestLedger };
}

async function baseReserve() {
  const res = await fetch(`${horizon}/ledgers?order=desc&limit=1`, {
    cache: 'no-store', signal: AbortSignal.timeout(12_000),
  });
  ensure(res.ok, 'Could not check the Testnet reserve.');
  const reserve = (await res.json())._embedded.records[0].base_reserve_in_stroops;
  ensure(Number.isSafeInteger(reserve) && reserve > 0, 'Unexpected Testnet reserve.');
  return BigInt(reserve);
}

export async function reviewRequirement(id: string, publish: boolean) {
  const [{ rule, sequence }, reserve] = await Promise.all([memoRequirement(id), baseReserve()]);
  ensure(rule === (publish ? 'absent' : 'required'), 'The memo setting changed. Close this review and check the account.');
  return { id, publish, sequence, reserve, fee: BigInt(inclusionFee) };
}

type Review = Awaited<ReturnType<typeof reviewRequirement>>;

// Build exactly one account data operation. The sequence is from the same
// ledger as the setting, so two browsers cannot apply the same review twice.
export function requirementTransaction(review: Review, current: Review) {
  const { id, sequence, publish, reserve, fee } = review;
  ensure(id === current.id && sequence === current.sequence && publish === current.publish &&
    reserve === current.reserve && fee === current.fee && fee === BigInt(inclusionFee),
  'The account or reserve changed. Review the memo requirement again.');
  return new TransactionBuilder(new Account(id, String(sequence)), { fee: inclusionFee, networkPassphrase: network })
    .setTimeout(120).addOperation(Operation.manageData({ name: memoField, value: publish ? '1' : null })).build();
}

export async function changeRequirement(payer: Payer, review: Review, beforeSend: BeforeSend) {
  const current = await reviewRequirement(payer.id, review.publish);
  return submit(payer, requirementTransaction(review, current), beforeSend);
}
