import { Account, Memo, Operation, SorobanDataBuilder, TransactionBuilder, hash, xdr } from '@stellar/stellar-sdk';
import { type Plan, encode } from '../core/code.ts';
import { decimal, stellarMemo } from '../core/values.ts';
import { accountKey, balanceKey, instanceKey, issuer, network, token, trustKey, usdc } from '../stellar/network.ts';
import { invocation, transfer } from '../stellar/transfer.ts';

// A created account starts at (creation ledger << 32). Bound creation to
// four ledgers and choose sequence numbers above all four possible starts.
export const setupWidth = 4;
export const firstSequence = (p: Plan) => BigInt(p.born) << 32n;
export const baseSequence = (p: Plan) => BigInt(p.born + setupWidth - 1) << 32n;

function instruction(p: Plan, slot: number, minimum: bigint, start: number, end = 0) {
  const previous = baseSequence(p) + BigInt(slot - 1);
  const account = new Account(p.transit, String(previous));
  return new TransactionBuilder(account, { fee: '100', networkPassphrase: network })
    .setTimeout(0).setMinAccountSequence(String(minimum)).setLedgerbounds(start, end);
}

// Pre-authorized Soroban envelopes must have fixed footprints and limits.
// Each subsequent attempt allows more resources, always below the payer cap.
const budgets = [
  { cpu: 1_000_000, read: 2_500, write: 1_024, fee: 3_000_000n },
  { cpu: 4_000_000, read: 5_000, write: 2_048, fee: 6_000_000n },
  { cpu: 10_000_000, read: 10_000, write: 4_096, fee: 9_000_000n },
];

// Delivery, close after delivery, close unused, then a return and a close
// for each resource budget. Each instruction needs its own signer.
export const signerCount = 3 + 2 * budgets.length;

function returnToWallet(p: Plan, index: number) {
  const { cpu, read, write, fee } = budgets[index]!;
  const op = transfer(p.transit, p.wallet, p.amount);
  const { auth, rootInvocation } = invocation(op);
  auth.push(new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation,
  }));
  const data = new SorobanDataBuilder()
    .setFootprint(
      [accountKey(issuer), instanceKey(token)],
      [trustKey(p.transit), balanceKey(p.wallet)],
    )
    .setResources(cpu, read, write).setResourceFee(fee).build();
  // A failed included operation consumes the signer and advances the sequence.
  // A retry is only valid once its predecessor has actually been included.
  const slot = 4 + 2 * index;
  const minimum = index === 0 ? firstSequence(p) : baseSequence(p) + BigInt(slot - 2);
  return instruction(p, slot, minimum, p.cutoff).addOperation(op).setSorobanData(data).build();
}

export function instructions(p: Plan) {
  const commitment = hash(encode(p));
  const payment = instruction(p, 1, firstSequence(p), p.born, p.cutoff)
    .addMemo(stellarMemo(p.memo))
    .addOperation(Operation.payment({
      destination: p.recipient, asset: usdc, amount: decimal(p.amount),
    })).build();

  // Removing a nonempty trustline fails atomically. Each close sits BEFORE
  // the next return so even an included failed close cannot skip that return.
  const close = (slot: number, minimum: bigint, start: number) =>
    instruction(p, slot, minimum, start)
      .addMemo(Memo.hash(commitment))
      .addOperation(Operation.changeTrust({ asset: usdc, limit: '0' }))
      .addOperation(Operation.accountMerge({ destination: p.sponsor })).build();

  const returns = budgets.map((_, i) => returnToWallet(p, i));
  const closes = [
    close(2, BigInt(payment.sequence), p.born + setupWidth),
    close(3, firstSequence(p), p.cutoff), // An expired, never-funded account.
    ...returns.map((tx, i) => close(5 + i * 2, BigInt(tx.sequence), p.cutoff)),
  ];
  return { payment, returns, closes, all: [payment, ...returns, ...closes] };
}
