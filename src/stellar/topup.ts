import { Asset, Operation } from '@stellar/stellar-sdk';
import { amountOf, decimal, ensure } from '../core/values.ts';
import { classic, horizon, issuer, usdc } from './network.ts';
import { accountXlm, baseReserve } from './reserves.ts';
import { type Payer, type Progress, inclusionFee, invoke, maxFee, submit, transaction } from './submit.ts';
import { transfer } from './transfer.ts';

export type Quote = {
  sequence: bigint;
  balance: bigint;
  amount: bigint;
  buy: bigint;
  price: bigint;
  maximum: bigint;
  trustReserve: bigint;
  expires: number;
};

type Path = {
  source_asset_type: string;
  source_amount: string;
  destination_asset_issuer: string;
  destination_asset_code: string;
  destination_amount: string;
  path: unknown[];
};

export function exchangeLimit(price: bigint) {
  // Round the allowance down to whole stroops. Even one extra stroop
  // would exceed 1% for a quote below 0.00001 XLM.
  return price + price / 100n;
}

// Only the wallet deposit pays a Soroban fee. The optional purchase bids
// for one classic operation, plus changeTrust on the first purchase.
export function depositFeeLimit({ buy, trustReserve }: Pick<Quote, 'buy' | 'trustReserve'>) {
  const operations = buy === 0n ? 0n : trustReserve > 0n ? 2n : 1n;
  return maxFee + operations * BigInt(inclusionFee);
}

async function priceOf(buy: bigint) {
  const params = new URLSearchParams({
    source_assets: 'native',
    destination_asset_type: 'credit_alphanum4',
    destination_asset_code: usdc.getCode(),
    destination_asset_issuer: issuer,
    destination_amount: decimal(buy),
  });
  const res = await fetch(`${horizon}/paths/strict-receive?${params}`, {
    signal: AbortSignal.timeout(12_000), cache: 'no-store',
  });
  ensure(res.ok, 'Could not get a price from the Stellar exchange. Try again.');
  const records: Path[] = (await res.json())._embedded.records;
  const direct = records.find(row => row.source_asset_type === 'native' && !row.path.length
    && row.destination_asset_code === 'USDC' && row.destination_asset_issuer === issuer
    && amountOf(row.destination_amount) === buy);
  ensure(direct, 'No direct XLM to USDC liquidity for this amount. Try a smaller amount.');
  return amountOf(direct.source_amount);
}

async function funds(payer: Payer) {
  const [{ account, line }, base] = await Promise.all([classic(payer.id), baseReserve()]);
  ensure(account, 'Activate your Testnet account first.');
  return {
    account, line, trustReserve: line ? 0n : base,
    available: accountXlm(base, account).available,
  };
}

// Keep a 10 XLM buffer for future fees and transfer preparation, separate
// from the new trustline's reserve and the exchange's maximum send amount.
function checkFunds(available: bigint, trustReserve: bigint, maximum: bigint) {
  ensure(available >= maximum + trustReserve + 100_000_000n,
    'Leave at least 10 Testnet XLM available after the exchange and reserves. Try a smaller amount.');
}

export async function quote(payer: Payer, amount: bigint): Promise<Quote> {
  ensure(amount > 0n, 'Enter a positive USDC amount.');
  const { account, line, trustReserve, available } = await funds(payer);
  const balance = line?.balance ?? 0n;
  const buy = amount > balance ? amount - balance : 0n;
  const price = buy ? await priceOf(buy) : 0n;
  const maximum = exchangeLimit(price);
  checkFunds(available, trustReserve, maximum);
  return { sequence: account.seqNum, balance, amount, buy, price, maximum, trustReserve, expires: Date.now() + 60_000 };
}

export type DepositStep = { stage: 'exchange' | 'deposit'; hash: string; maxTime: number };

export async function topUp(
  payer: Payer, wallet: string, offer: Quote, progress: Progress, record: (step: DepositStep) => void,
) {
  const { amount, buy, maximum, expires } = offer;
  const { account, line, trustReserve, available } = await funds(payer);
  ensure(account.seqNum === offer.sequence && (line?.balance ?? 0n) === offer.balance && trustReserve === offer.trustReserve,
    'Your classic account changed. Check the balances and review a new quote.');
  checkFunds(available, trustReserve, maximum);
  ensure(Date.now() < expires, 'This quote expired. Get a new price.');
  let exchange;
  if (buy > 0n) {
    progress('Exchanging Testnet XLM for USDC');
    const builder = await transaction(payer, offer.sequence);
    if (!line) builder.addOperation(Operation.changeTrust({ asset: usdc }));
    builder.addOperation(Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(), sendMax: decimal(maximum),
      destination: payer.id, destAsset: usdc, destAmount: decimal(buy), path: [],
    }));
    const tx = builder.build();
    ensure(BigInt(tx.fee) + maxFee === depositFeeLimit(offer), 'The exchange fee changed. Review the deposit again.');
    exchange = await submit(payer, tx, (hash, maxTime) => record({ stage: 'exchange', hash, maxTime }));
  }
  // A confirmed exchange advances the reviewed sequence exactly once.
  // Never adopt an intervening transaction's sequence from a later RPC read.
  progress('Transferring USDC to your passkey wallet');
  const deposit = await invoke(payer, transfer(payer.id, wallet, amount), {
    sequence: offer.sequence + (exchange ? 1n : 0n),
    beforeSend: (hash, maxTime) => record({ stage: 'deposit', hash, maxTime }),
  });
  return { exchange, deposit };
}
