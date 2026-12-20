import { Address, Operation, StrKey, hash, nativeToScVal, scValToNative, xdr } from '@stellar/stellar-sdk';
import { ensure, hex, unhex } from '../core/values.ts';
import { address, instanceKey, network, server } from './network.ts';
import { type Payer, type Progress, invoke } from './submit.ts';

// Stellar Disbursement Platform smart wallet, pinned to the reviewed artifact.
const digest = '9b784817dff1620a3e2b223fe1eb8dac56e18980dea9726f692847ccbbd3a853';
const revision = '975e6519d3df68e477cff06fc0e672e1bae96e56';
const wasmURL = `https://raw.githubusercontent.com/stellar/stellar-disbursement-platform-backend/${revision}/wasms/smart_wallet.wasm`;

export type Wallet = { id: string; credentialId: string; publicKey: string };
export type Registration = Omit<Wallet, 'id'> & { deployer: string; salt: string };

// The discoverable credential's user handle contains the public deployer
// address and salt. Those are sufficient to locate the wallet on a new device.
export function walletId(deployer: string, salt: string) {
  const contractIdPreimage = xdr.ContractIdPreimage.contractIdPreimageFromAddress(
    new xdr.ContractIdPreimageFromAddress({
      address: new Address(deployer).toScAddress(), salt: unhex(salt),
    }),
  );
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({ networkId: hash(network), contractIdPreimage }),
  );
  return StrKey.encodeContract(hash(preimage.toXDR()));
}

async function install(payer: Payer, progress: Progress) {
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: unhex(digest) }));
  if ((await server.getLedgerEntries(key)).entries.length) return;
  progress('Installing the Stellar passkey wallet contract');
  const response = await fetch(wasmURL, { signal: AbortSignal.timeout(20_000) });
  const wasm = new Uint8Array(await response.arrayBuffer());
  ensure(response.ok && hex(hash(wasm)) === digest, 'Could not verify the Stellar wallet code.');
  await invoke(payer, Operation.uploadContractWasm({ wasm }));
}

export async function readSigner(id: string) {
  const key = instanceKey(id);
  const { entries, latestLedger } = await server.getLedgerEntries(key);
  const entry = entries.find(item => item.key.toXDR('hex') === key.toXDR('hex'));
  if (!entry || (entry.liveUntilLedgerSeq !== undefined && entry.liveUntilLedgerSeq < latestLedger)) return;
  return walletSigner(id, entry.val);
}

export function walletSigner(id: string, data: xdr.LedgerEntryData) {
  ensure(data.type === 'contractData' && data.contractData.val.type === 'scvContractInstance',
    'Invalid wallet instance.');
  const { executable, storage } = data.contractData.val.instance;
  ensure(executable.type === 'contractExecutableWasm' && hex(executable.wasmHash.value) === digest,
    'The wallet uses different contract code.');
  const fields = new Map(storage?.map(({ key, val }) => [String(scValToNative(key)), scValToNative(val)]));
  const key = fields.get('Signer');
  ensure(fields.get('Admin') === id && key instanceof Uint8Array && key.length === 65,
    'Could not verify the wallet administrator and signer.');
  return hex(key);
}

export async function deploy(payer: Payer, registration: Registration, progress: Progress) {
  const { deployer, publicKey, salt, credentialId } = registration;
  ensure(deployer === payer.id, 'Use the device that registered this passkey to finish setup.');
  const id = walletId(deployer, salt);
  const wallet: Wallet = { id, publicKey, credentialId };
  let receipt;
  if (!await readSigner(id)) {
    await install(payer, progress);
    progress('Deploying your passkey wallet on Testnet');
    const create = Operation.createCustomContract({
      address: new Address(deployer), salt: unhex(salt), wasmHash: unhex(digest),
      // Upgrade authority belongs to the wallet itself, never the fee payer.
      constructorArgs: [address(id), nativeToScVal(unhex(publicKey))],
    });
    receipt = await invoke(payer, create);
  }
  ensure(await readSigner(id) === publicKey, 'The wallet signer does not match this passkey.');
  return { wallet, receipt };
}
