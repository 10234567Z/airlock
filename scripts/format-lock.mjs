// Keep generated diffs reviewable: one entry per dependency, preserving npm's data.
import { readFileSync, writeFileSync } from 'node:fs';

const path = new URL('../package-lock.json', import.meta.url);
const { packages, ...header } = JSON.parse(readFileSync(path, 'utf8'));
const lines = Object.entries(packages).map(
  ([key, value]) => `    ${JSON.stringify(key)}: ${JSON.stringify(value)}`,
);
const start = JSON.stringify(header, null, 2).slice(0, -2);
writeFileSync(path, `${start},\n  "packages": {\n${lines.join(',\n')}\n  }\n}\n`);
