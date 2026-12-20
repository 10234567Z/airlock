import { StrKey } from '@stellar/stellar-sdk';
import { type Payment, type Plan, decode, encode, samePayment } from '../core/code.ts';
import { parseRequest } from '../core/request.ts';
import { ensure } from '../core/values.ts';
import type { Registration, Wallet } from '../stellar/wallet.ts';

// A static host can serve both applications under the same origin. Keep the
// relay activity limited to transfers the user actually opened there.
declare const AIRLOCK_RELAY: boolean;
const prefix = typeof AIRLOCK_RELAY !== 'undefined' && AIRLOCK_RELAY
  ? 'airlock:relay:testnet:' : 'airlock:testnet:';
const transferKey = `${prefix}transfer:`;
const walletKey = `${prefix}wallet`;
const registrationKey = `${prefix}registration`;
const journal = new EventTarget();

export class StorageError extends Error {
  constructor() {
    super('Allow site storage in this browser, then try again. Public receipts work without storage.');
  }
}

export function storage() {
  try {
    const records = window.localStorage;
    if (records) return records;
  } catch {
    // Browsers may either return null or throw when storage is disabled.
  }
  throw new StorageError();
}

function write(key: string, value: unknown) {
  try {
    storage().setItem(key, JSON.stringify(value));
  } catch {
    throw new Error('Allow storage and free space on this device before continuing.');
  }
}

function read<T>(key: string): T | undefined {
  const saved = storage().getItem(key);
  try {
    if (saved) return JSON.parse(saved);
  } catch {
    // Do not let one damaged record block access to the rest of the journal.
  }
}

function credential(item: Pick<Wallet, 'credentialId' | 'publicKey'>) {
  return typeof item.publicKey === 'string' && /^04[0-9a-f]{128}$/.test(item.publicKey) &&
    typeof item.credentialId === 'string' && /^(?:[0-9a-f]{2}){1,1023}$/.test(item.credentialId);
}

export function walletRecord() {
  const wallet = read<Wallet>(walletKey);
  if (wallet && credential(wallet) && typeof wallet.id === 'string' && StrKey.isValidContract(wallet.id)) return wallet;
}

// A sign-in screen can join a completed setup. Disconnect an already open
// wallet on a change so an active deposit cannot switch destinations.
export function watchWallet(wallet: Wallet | undefined, update: (next?: Wallet) => void) {
  const sync = (event: StorageEvent) => {
    if (event.key !== null && event.key !== walletKey) return;
    const current = walletRecord();
    if (!wallet) {
      if (current) update(current);
    } else if (!current || current.id !== wallet.id || current.publicKey !== wallet.publicKey ||
        current.credentialId !== wallet.credentialId) update();
  };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
}

export function pending() {
  const item = read<Registration>(registrationKey);
  if (item && credential(item) && typeof item.deployer === 'string' &&
    StrKey.isValidEd25519PublicKey(item.deployer) && typeof item.salt === 'string' &&
    /^[0-9a-f]{64}$/.test(item.salt)) return item;
}

export function watchRegistration(update: (item?: Registration) => void) {
  const sync = (event: StorageEvent) => {
    if (event.key === null || event.key === registrationKey) update(pending());
  };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
}

export const saveRegistration = (r: Registration) => write(registrationKey, r);
export const clearRegistration = () => storage().removeItem(registrationKey);
export const saveWallet = (wallet: Wallet) => write(walletKey, wallet);
export const disconnect = () => storage().removeItem(walletKey);

export type ActiveRequest = { uri: string; afterLedger: number };

export function activeRequest(recipient: string) {
  const saved = read<ActiveRequest>(`${prefix}request:${recipient}`);
  if (!saved) return;
  try {
    if (Number.isSafeInteger(saved.afterLedger) && saved.afterLedger > 0 && saved.afterLedger < 2 ** 31 &&
        parseRequest(saved.uri).recipient === recipient) return saved;
  } catch {
    // Invalid local payment details must never turn into a QR code.
  }
}

export function saveRequest(recipient: string, request?: ActiveRequest) {
  const key = `${prefix}request:${recipient}`;
  if (request) write(key, request);
  else storage().removeItem(key);
}

export type Stored = {
  code: string;
  savedAt: number;
  hashes: Partial<Record<'setup' | 'fund' | 'deliver' | 'return' | 'close', string>>;
  fundingDeadline?: number;
};

const validDate = (time: number) => Number.isSafeInteger(time) && time > 0 && time <= 8.64e15;

function savedPlan(item?: Stored) {
  if (typeof item?.code !== 'string') return;
  try { return decode(item.code); }
  catch { return; }
}

// Store the code before broadcasting. Browser storage is an address book,
// never a source of truth about whether a payment succeeded.
export function remember(plan: Plan, additions: Stored['hashes'] = {}, fundingDeadline?: number) {
  const key = transferKey + plan.transit;
  const record = read<Stored>(key);
  // Permit re-import over a corrupted record while protecting an existing
  // valid code for the same transfer from conflicting instructions.
  const old = savedPlan(record)?.transit === plan.transit ? record : undefined;
  const code = encode(plan);
  ensure(!old || old.code === code, 'A different code for this transfer is already stored.');
  write(key, {
    code, savedAt: old && validDate(old.savedAt) ? old.savedAt : Date.now(),
    hashes: { ...old?.hashes, ...additions },
    fundingDeadline: 'fund' in additions ? fundingDeadline : old?.fundingDeadline,
  });
  journal.dispatchEvent(new Event('save'));
}

export function findTransfer(id: string) {
  const saved = read<Stored>(transferKey + id);
  ensure(saved && typeof saved.code === 'string', 'This transfer is not on this device. Import the transfer code.');
  const { code, hashes, savedAt, fundingDeadline } = saved;
  const plan = decode(code);
  ensure(plan.transit === id, 'The saved transfer does not match this address.');
  const valid: Stored['hashes'] = {};
  for (const kind of ['setup', 'fund', 'deliver', 'return', 'close'] as const) {
    const value = hashes?.[kind];
    if (typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)) valid[kind] = value;
  }
  const deadline = valid.fund && fundingDeadline && Number.isSafeInteger(fundingDeadline) && fundingDeadline > 0
    ? fundingDeadline : undefined;
  return { plan, code, hashes: valid, fundingDeadline: deadline, savedAt: validDate(savedAt) ? savedAt : 0 };
}

export function recent(wallet?: string) {
  return Object.keys(storage())
    .filter(key => key.startsWith(transferKey))
    .flatMap(key => {
      try { return [findTransfer(key.slice(transferKey.length))]; }
      catch { return []; }
    })
    .filter(item => !wallet || item.plan.wallet === wallet)
    .sort((a, b) => b.savedAt - a.savedAt);
}

export function previousTransfers(wallet: string, payment: Payment) {
  return recent(wallet).filter(item => samePayment(item.plan, payment)).map(item => item.plan);
}

export function watchTransfers(refresh: () => void) {
  const changed = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(transferKey)) refresh();
  };
  // The browser only delivers storage events to other windows.
  journal.addEventListener('save', refresh);
  window.addEventListener('storage', changed);
  return () => {
    journal.removeEventListener('save', refresh);
    window.removeEventListener('storage', changed);
  };
}
