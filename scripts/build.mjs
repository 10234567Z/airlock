import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { localDir, localURL } from './origins.mjs';
import { notices } from './notices.mjs';

// Cache the pinned SDK's ledger and transaction schemas independently of the
// UI. Extra entry points make esbuild split out their shared dependencies;
// the export-only wrappers are not part of either site.
const wire = '@stellar/stellar-sdk/xdr';
const boundaries = { 'sdk-base': '@stellar/stellar-sdk/base', 'sdk-xdr': wire };
for (const type of ['transaction-envelope', 'transaction-result', 'ledger-close-meta', 'config-setting-entry']) {
  boundaries[`sdk-${type}`] = fileURLToPath(new URL(`generated/${type}.js`, import.meta.resolve(wire)));
}

function imports(meta, entries, include = () => true) {
  const paths = new Set(entries);
  for (const path of paths) {
    if (!meta.outputs[path]) throw new Error(`Missing bundled asset: ${path}`);
    for (const item of meta.outputs[path].imports) {
      if (include(item)) paths.add(item.path);
    }
  }
  return paths;
}

export async function bundle(role, local) {
  const wallet = role === 'wallet';
  const dir = local ? localDir(role) : wallet ? 'dist/site' : 'dist/site/relay';
  await mkdir(dir, { recursive: true });
  const { metafile, outputFiles } = await build({
    entryPoints: { app: `src/${role}/main.tsx`, style: 'src/styles/main.css', ...boundaries },
    outdir: dir, bundle: true, format: 'esm', splitting: true, platform: 'browser',
    entryNames: '[name]-[hash]', target: 'es2022', metafile: true,
    minify: true, legalComments: 'external', write: false, loader: { '.woff2': 'file' },
    define: {
      AIRLOCK_GATEWAY: String(local && wallet),
      AIRLOCK_RELAY: String(!wallet),
      AIRLOCK_PEER: JSON.stringify(local ? localURL(wallet ? 'relay' : 'wallet')
        : wallet ? './relay/' : '../'),
    },
  });
  const files = outputFiles.map(file => basename(file.path));
  const script = files.find(name => name.startsWith('app-') && name.endsWith('.js'));
  const style = files.find(name => name.startsWith('style-') && name.endsWith('.css'));
  if (!script || !style) throw new Error('Missing app assets.');
  const entry = `${dir}/${script}`;
  const shipped = imports(metafile, [entry, `${dir}/${style}`]);
  const assets = outputFiles.filter(file => shipped.has(`${dir}/${basename(file.path)}`));
  const comments = outputFiles.filter(file => file.path.endsWith('.LEGAL.txt')).map(file => file.text);
  const preloads = imports(metafile, [entry], item => item.kind === 'import-statement');
  preloads.delete(entry);
  const html = (await readFile('src/app.html', 'utf8'))
    .replace('APP_NAME', wallet ? 'Passkey wallet' : 'Transfer relay')
    .replace('APP_TITLE', wallet ? 'wallet' : 'relay')
    .replace('MODULE_PRELOADS', [...preloads].map(path =>
      `<link rel="modulepreload" href="./${basename(path)}">`).join('\n    '))
    .replace('ENTRY_JS', script).replace('ENTRY_CSS', style)
    .replace('RPC_ORIGIN', wallet && local ? '' : 'https://soroban-testnet.stellar.org');
  const licenses = await notices(metafile, comments, style);
  await Promise.all([
    ...assets.map(file => writeFile(file.path, file.contents)),
    writeFile(`${dir}/index.html`, html),
    cp('src/mark.svg', `${dir}/mark.svg`),
    writeFile(`${dir}/licenses.html`, licenses),
  ]);
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await rm('dist/site', { force: true, recursive: true });
  await Promise.all(['wallet', 'relay'].map(role => bundle(role, false)));
}
