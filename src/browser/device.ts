import { newKeys, payerFrom } from '../stellar/payer.ts';
import { storage } from './journal.ts';

// The classic payer pays network fees and can hold Testnet USDC. The passkey
// controlling the contract wallet lives in the authenticator, outside this DB.
async function loadKeys(scope: string): Promise<CryptoKeyPair> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('airlock-testnet', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('payers');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    // Serialize lookup + insertion between tabs with one readwrite transaction.
    const candidate = await newKeys();
    return await new Promise<CryptoKeyPair>((resolve, reject) => {
      const tx = db.transaction('payers', 'readwrite');
      const store = tx.objectStore('payers');
      const read = store.get(scope);
      read.onsuccess = () => {
        if (!read.result) store.add(candidate, scope);
      };
      tx.oncomplete = () => resolve(read.result ?? candidate);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function devicePayer(scope: 'wallet' | 'relay') {
  if (!globalThis.isSecureContext) throw new Error('Open Airlock over HTTPS or localhost.');
  storage();
  try {
    return await payerFrom(await loadKeys(scope));
  } catch {
    throw new Error('Allow site storage and use a browser with Web Crypto Ed25519 support.');
  }
}
