import { issuer, network } from '../stellar/network.ts';
import type { Payment } from './code.ts';
import { amountOf, checkAccount, decimal, ensure, stellarMemo } from './values.ts';

// Airlock accepts a narrow subset of SEP-7: explicit Testnet, classic address,
// fixed USDC amount, ID/text memo. No callbacks, signatures or nested requests.
const prefix = 'web+stellar:pay?';
const fields = ['destination', 'amount', 'asset_code', 'asset_issuer', 'memo', 'memo_type', 'network_passphrase'];

export function requestCode({ recipient, amount, memo }: Payment) {
  checkAccount(recipient);
  stellarMemo(memo);
  amountOf(decimal(amount));
  const params = new URLSearchParams({
    destination: recipient, amount: decimal(amount), asset_code: 'USDC', asset_issuer: issuer,
    memo: memo.value, memo_type: memo.type === 'id' ? 'MEMO_ID' : 'MEMO_TEXT',
    network_passphrase: network,
  });
  return prefix + params.toString().replaceAll('+', '%20');
}

export function parseRequest(text: string): Payment {
  ensure(text.length <= 600 && text.startsWith(prefix) && !text.includes('#'),
    'Use an Airlock payment request or enter an address and memo.');
  const raw = text.slice(prefix.length);
  // URLSearchParams silently decodes a bare plus as a space and tolerates a
  // partial percent escape. Neither is safe to guess in a deposit memo.
  ensure(raw.split('&').every(pair =>
    /^[a-z_]+=(?:[A-Za-z0-9._~*-]|%[0-9A-Fa-f]{2})+$/.test(pair) ||
    /^network_passphrase=[^&]+$/.test(pair)),
  'Use URL encoding in the payment request. Encode a plus as %2B and a space as %20.');
  const query = new URLSearchParams(raw);
  ensure(query.size === fields.length && fields.every(field => query.getAll(field).length === 1),
    'Unsupported or repeated payment request fields.');
  ensure(query.get('network_passphrase') === network && query.get('asset_code') === 'USDC'
    && query.get('asset_issuer') === issuer, 'Only Circle USDC on Stellar Testnet is supported.');
  const type = query.get('memo_type');
  ensure(type === 'MEMO_ID' || type === 'MEMO_TEXT', 'Choose an ID or text memo.');
  const recipient = query.get('destination')!;
  checkAccount(recipient);
  const memo = { type: type === 'MEMO_ID' ? 'id' as const : 'text' as const, value: query.get('memo')! };
  stellarMemo(memo);
  return { recipient, amount: amountOf(query.get('amount')!), memo };
}
