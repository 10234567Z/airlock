import { readFile, readdir } from 'node:fs/promises';

function escape(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function section(name, body) {
  return `<details>
    <summary>${escape(name)}</summary>
    <pre>${escape(body.trim()).replaceAll(/\r?\n/g, '<br>')}</pre>
  </details>`;
}

export async function notices(meta, comments, style) {
  const packages = new Set(Object.keys(meta.inputs)
    .map(path => path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1]).filter(Boolean));
  const sections = [section('Airlock — MIT', await readFile('LICENSE', 'utf8'))];
  for (const name of [...packages].sort()) {
    const root = `node_modules/${name}`;
    const files = await readdir(root);
    const terms = files.filter(path => /^(licen[sc]e|notice)(\.(md|txt))?$/i.test(path)).sort();
    if (!terms.length) throw new Error(`Missing license for ${name}`);
    const pkg = JSON.parse(await readFile(`${root}/package.json`, 'utf8'));
    const contents = await Promise.all(terms.map(path => readFile(`${root}/${path}`, 'utf8')));
    sections.push(section(`${name} ${pkg.version} — ${pkg.license}`, contents.join('\n\n')));
  }
  if (comments.length) sections.push(section('Source notices', comments.join('\n\n')));
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; font-src 'self'; style-src 'self'; img-src 'self'">
  <title>Airlock · Licenses</title>
  <link rel="icon" href="./mark.svg">
  <link rel="stylesheet" href="./${style}">
</head>
<body>
  <main class="container stack licenses">
    <a href="./" class="link">Back to Airlock</a>
    <h1>Licenses</h1>
    ${sections.join('\n    ')}
  </main>
</body>
</html>
`;
}
