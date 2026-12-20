function port(value) {
  if (!/^\d+$/.test(value) || Number(value) < 1024 || Number(value) > 65535) {
    throw new Error('Choose a localhost port between 1024 and 65535.');
  }
  return Number(value);
}

export const ports = {
  wallet: port(process.env.AIRLOCK_WALLET_PORT ?? '5173'),
  relay: port(process.env.AIRLOCK_RELAY_PORT ?? '5174'),
};
if (ports.wallet === ports.relay) throw new Error('The wallet and relay need different ports.');

export const localDir = role => `dist/local/${role}-${ports[role]}`;
export const localURL = role => `http://localhost:${ports[role]}/`;
