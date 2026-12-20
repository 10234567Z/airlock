import { fork } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { bundle } from './build.mjs';
import { serve } from './serve.mjs';
import { localDir } from './origins.mjs';

const role = process.argv[2];
if (!role) {
  const children = ['wallet', 'relay'].map(name => fork(import.meta.filename, [name]));
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => children.forEach(child => child.kill(signal)));
  }
  for (const child of children) {
    child.on('exit', code => {
      if (code) {
        process.exitCode = code;
        children.forEach(other => other.kill());
      }
    });
  }
} else {
  if (role !== 'wallet' && role !== 'relay') throw new Error('Choose wallet or relay.');
  await rm(localDir(role), { recursive: true, force: true });
  await bundle(role, true);
  serve(role);
}
