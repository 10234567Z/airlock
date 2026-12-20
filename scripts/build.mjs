import { build } from 'esbuild';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { localDir, localURL } from './origins.mjs';

async function notices(meta, dir) {
  const dependencies = new Set(Object.keys(meta.inputs)
    .map(path => path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]).filter(Boolean));
  const licenses = [];
  for (const name of [...dependencies].sort()) {
    const root = `node_modules/${name}`;
    const files = await readdir(root);
    const terms = files.filter(path => /^(licen[sc]e|notice)(\.(md|txt))?$/i.test(path));
    const pkg = JSON.parse(await readFile(`${root}/package.json`, 'utf8'));
    licenses.push(`${name} ${pkg.version} — ${pkg.license}`);
    for (const term of terms) licenses.push(await readFile(`${root}/${term}`, 'utf8'));
  }
  await writeFile(`${dir}/licenses.txt`, licenses.join('\n\n'));
}

export async function bundle(role, local) {
  const wallet = role === 'wallet';
  const dir = local ? localDir(role) : wallet ? 'dist/site' : 'dist/site/relay';
  await mkdir(dir, { recursive: true });
  const { metafile } = await build({
    entryPoints: { app: `src/${role}/main.tsx`, style: 'src/styles/main.css' },
    outdir: dir, bundle: true, format: 'esm', splitting: true, platform: 'browser',
    entryNames: '[name]-[hash]', target: 'es2022', metafile: true,
    minify: true, legalComments: 'inline', loader: { '.woff2': 'file' },
    define: {
      AIRLOCK_GATEWAY: String(local && wallet),
      AIRLOCK_PEER: JSON.stringify(local ? localURL(wallet ? 'relay' : 'wallet')
        : wallet ? './relay/' : '../'),
    },
  });
  const files = Object.keys(metafile.outputs).map(name => basename(name));
  const script = files.find(name => name.startsWith('app-') && name.endsWith('.js'));
  const style = files.find(name => name.startsWith('style-') && name.endsWith('.css'));
  if (!script || !style) throw new Error('Missing app assets.');
  const html = (await readFile('src/app.html', 'utf8'))
    .replace('APP_NAME', wallet ? 'Passkey wallet' : 'Transfer relay')
    .replace('ENTRY_JS', script).replace('ENTRY_CSS', style)
    .replace('RPC_ORIGIN', wallet && local ? '' : 'https://soroban-testnet.stellar.org');
  await Promise.all([
    writeFile(`${dir}/index.html`, html),
    cp('src/mark.svg', `${dir}/mark.svg`),
    notices(metafile, dir),
  ]);
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await rm('dist/site', { force: true, recursive: true });
  await Promise.all(['wallet', 'relay'].map(role => bundle(role, false)));
}
