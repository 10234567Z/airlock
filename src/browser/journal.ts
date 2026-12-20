import { type Plan, decode, encode } from '../core/code.ts';
import { parseRequest } from '../core/request.ts';
import { ensure } from '../core/values.ts';
import type { Registration, Wallet } from '../stellar/wallet.ts';

// A static host can serve both applications under the same origin. Keep the
// relay activity limited to transfers the user actually opened there.
declare const AIRLOCK_RELAY: boolean;
const prefix = typeof AIRLOCK_RELAY !== 'undefined' && AIRLOCK_RELAY
  ? 'airlock:relay:testnet:' : 'airlock:testnet:';
const transferKey = `${prefix}transfer:`;

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new Error('Allow storage and free space on this device before continuing.');
  }
}

function read<T>(key: string): T | undefined {
  try {
    const saved = localStorage.getItem(key);
    if (saved) return JSON.parse(saved);
  } catch {
    throw new Error('Local records are unavailable. Check site storage permissions.');
  }
}

export const walletRecord = () => read<Wallet>(`${prefix}wallet`);
export const pending = () => read<Registration>(`${prefix}registration`);
export const saveRegistration = (r: Registration) => write(`${prefix}registration`, r);
export const clearRegistration = () => localStorage.removeItem(`${prefix}registration`);
export const saveWallet = (wallet: Wallet) => write(`${prefix}wallet`, wallet);
export const disconnect = () => localStorage.removeItem(`${prefix}wallet`);

type ActiveRequest = { uri: string; afterLedger: number };

export function activeRequest(recipient: string) {
  const saved = read<ActiveRequest>(`${prefix}request:${recipient}`);
  if (!saved) return;
  try {
    if (Number.isSafeInteger(saved.afterLedger) && saved.afterLedger > 0 &&
        parseRequest(saved.uri).recipient === recipient) return saved;
  } catch {
    // Invalid local payment details must never turn into a QR code.
  }
}

export function saveRequest(recipient: string, request?: ActiveRequest) {
  const key = `${prefix}request:${recipient}`;
  if (request) write(key, request);
  else localStorage.removeItem(key);
}

export type Stored = {
  code: string;
  savedAt: number;
  hashes: Partial<Record<'setup' | 'fund' | 'deliver' | 'return' | 'close', string>>;
};

// Store the code before broadcasting. Browser storage is an address book,
// never a source of truth about whether a payment succeeded.
export function remember(plan: Plan, additions: Stored['hashes'] = {}) {
  const key = transferKey + plan.transit;
  const old = read<Stored>(key);
  const code = encode(plan);
  ensure(!old || old.code === code, 'A different code for this transfer is already stored.');
  write(key, {
    code, savedAt: old?.savedAt ?? Date.now(),
    hashes: { ...old?.hashes, ...additions },
  });
}

export function findTransfer(id: string) {
  const saved = read<Stored>(transferKey + id);
  ensure(saved, 'This transfer is not on this device. Import the transfer code.');
  const plan = decode(saved.code);
  ensure(plan.transit === id, 'The saved transfer does not match this address.');
  return { plan, ...saved };
}

export function recent(wallet?: string) {
  return Object.keys(localStorage)
    .filter(key => key.startsWith(transferKey))
    .flatMap(key => {
      try { return [findTransfer(key.slice(transferKey.length))]; }
      catch { return []; }
    })
    .filter(item => !wallet || item.plan.wallet === wallet)
    .sort((a, b) => b.savedAt - a.savedAt);
}
