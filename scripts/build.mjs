import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { localDir, localURL } from './origins.mjs';
import { notices } from './notices.mjs';

export async function bundle(role, local) {
  const wallet = role === 'wallet';
  const dir = local ? localDir(role) : wallet ? 'dist/site' : 'dist/site/relay';
  await mkdir(dir, { recursive: true });
  const { metafile, outputFiles } = await build({
    entryPoints: { app: `src/${role}/main.tsx`, style: 'src/styles/main.css' },
    outdir: dir, bundle: true, format: 'esm', splitting: true, platform: 'browser',
    entryNames: '[name]-[hash]', target: 'es2022', metafile: true,
    minify: true, legalComments: 'external', write: false, loader: { '.woff2': 'file' },
    define: {
      AIRLOCK_GATEWAY: String(local && wallet),
      AIRLOCK_PEER: JSON.stringify(local ? localURL(wallet ? 'relay' : 'wallet')
        : wallet ? './relay/' : '../'),
    },
  });
  const comments = outputFiles.filter(file => file.path.endsWith('.LEGAL.txt')).map(file => file.text);
  const assets = outputFiles.filter(file => !file.path.endsWith('.LEGAL.txt'));
  const files = assets.map(file => basename(file.path));
  const script = files.find(name => name.startsWith('app-') && name.endsWith('.js'));
  const style = files.find(name => name.startsWith('style-') && name.endsWith('.css'));
  if (!script || !style) throw new Error('Missing app assets.');
  const html = (await readFile('src/app.html', 'utf8'))
    .replace('APP_NAME', wallet ? 'Passkey wallet' : 'Transfer relay')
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
