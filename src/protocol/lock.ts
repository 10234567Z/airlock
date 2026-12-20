import { Keypair, Operation, type Transaction, type xdr } from '@stellar/stellar-sdk';
import { type Payment, type Plan } from '../core/code.ts';
import { decimal, ensure, hex } from '../core/values.ts';
import { checkDestination, classic, server, usdc, walletBalance } from '../stellar/network.ts';
import { accountXlm, baseReserve } from '../stellar/reserves.ts';
import { inclusionFee, maxFee, type Payer, type Progress, submit, transaction } from '../stellar/submit.ts';
import { type Wallet, readSigner } from '../stellar/wallet.ts';
import { baseSequence, firstSequence, instructions, setupWidth, signerCount } from './instructions.ts';

export function verifyLock(p: Plan, account: xdr.AccountEntry, line: xdr.TrustLineEntry) {
  ensure(hex(account.thresholds.value) === '00010101', 'The transfer account is not locked.');
  ensure(line.limit === p.amount && account.numSubEntries === account.signers.length + 1,
    'Unexpected trustline or account entries.');
  const { all } = instructions(p);
  const expected = new Map(all.map(tx => [hex(tx.hash()), tx]));
  const remaining = new Set<string>();
  for (const { key, weight } of account.signers) {
    ensure(key.type === 'signerKeyTypePreAuthTx' && weight === 1, 'Unexpected signing authority.');
    const id = hex(key.preAuthTx.value);
    ensure(expected.has(id), 'This transfer code does not match the on-chain instructions.');
    remaining.add(id);
  }
  for (const [id, tx] of expected) {
    if (BigInt(tx.sequence) > account.seqNum) {
      ensure(remaining.has(id), 'A required authorization is missing from the transfer account.');
    }
  }
  return (tx: Transaction) => remaining.has(hex(tx.hash()));
}

export async function checkEmpty(p: Plan) {
  const { ledger, account, line } = await classic(p.transit);
  ensure(account && line, 'The transfer account could not be found.');
  verifyLock(p, account, line);
  ensure(account.seqNum >= firstSequence(p) && account.seqNum <= baseSequence(p)
    && account.seqNum % (1n << 32n) === 0n && line.balance === 0n && (line.flags & 1),
  'The transfer account is already in use or is not authorized.');
  ensure(ledger + 3 < p.cutoff, 'Too close to expiry. Prepare a new transfer.');
}

export function setup(p: Plan) {
  const source = p.transit;
  return [
    Operation.beginSponsoringFutureReserves({ sponsoredId: source }),
    Operation.createAccount({ destination: source, startingBalance: '0' }),
    Operation.changeTrust({ source, asset: usdc, limit: decimal(p.amount) }),
    ...instructions(p).all.map(tx => Operation.setOptions({
      source, signer: { preAuthTx: tx.hash(), weight: 1 },
    })),
    Operation.setOptions({ source, masterWeight: 0, lowThreshold: 1, medThreshold: 1, highThreshold: 1 }),
    Operation.endSponsoringFutureReserves({ source }),
  ];
}

export function setupCost(base: bigint) {
  // Two reserve units for the account, one trustline and each signer.
  // Five non-signer operations: begin, create, trust, thresholds and end.
  return { reserve: base * BigInt(3 + signerCount), fee: BigInt(inclusionFee) * BigInt(5 + signerCount) };
}

type Cost = ReturnType<typeof setupCost>;

export function checkSetupCost(reviewed: Cost, base: bigint, available: bigint, bid: bigint) {
  const { reserve, fee } = setupCost(base);
  ensure(reviewed.reserve === reserve && reviewed.fee === fee && fee === bid,
    'Setup costs changed. Refresh the balance and review the reserve again.');
  // Leave room for the separate passkey funding transaction.
  ensure(available >= reserve + fee + maxFee,
    'Insufficient available Testnet XLM. Release reserves on completed transfers in Activity.');
}

export async function seal(
  payer: Payer, wallet: Wallet, payment: Payment, window: number, reviewed: Cost, progress: Progress,
  remember: (plan: Plan, setupHash: string) => void,
) {
  progress('Checking wallet and receiving trustline');
  const [balance, signer, { account }, base] = await Promise.all([
    walletBalance(wallet.id), readSigner(wallet.id), classic(payer.id), baseReserve(),
    checkDestination(payment.recipient, payment.amount),
  ]);
  ensure(account, 'Reconnect your passkey to activate the fee account.');
  ensure(balance >= payment.amount, 'This amount exceeds the USDC in your wallet.');
  ensure(signer === wallet.publicKey, 'Wallet signer changed. Reconnect your passkey.');
  progress('Locking the payment and return instructions');
  const temporary = Keypair.random();
  const builder = await transaction(payer, account.seqNum);
  const born = (await server.getHealth()).latestLedger + 1;
  const plan: Plan = {
    ...payment, sponsor: payer.id, transit: temporary.publicKey(), wallet: wallet.id,
    born, cutoff: born + window,
  };
  builder.setLedgerbounds(born, born + setupWidth);
  for (const operation of setup(plan)) builder.addOperation(operation);
  const tx = builder.build();
  checkSetupCost(reviewed, base, accountXlm(base, account).available, BigInt(tx.fee));
  tx.sign(temporary);
  const receipt = await submit(payer, tx, id => remember(plan, id));
  progress('Verifying the disabled key and all authorizations');
  await checkEmpty(plan);
  return { plan, receipt };
}
