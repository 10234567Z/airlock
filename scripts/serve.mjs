import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { gateway } from './gateway.mjs';
import { localDir, ports } from './origins.mjs';

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

export function serve(role) {
  if (role !== 'wallet' && role !== 'relay') throw new Error('Choose wallet or relay.');
  const isWallet = role === 'wallet';
  const port = ports[role];
  const host = `localhost:${port}`;
  const origin = `http://${host}`;
  const root = new URL(`../${localDir(role)}/`, import.meta.url);
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
    if (req.headers.host !== host) return res.writeHead(403).end();
    try {
      const path = req.url.split('?')[0];
      if (isWallet && path === '/rpc') return await gateway(req, res, origin);
      if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
      const name = path === '/' ? 'index.html' : path.slice(1);
      const type = types[extname(name)];
      if (!type || !/^[\w-]+\.[a-z0-9]+$/.test(name)) return res.writeHead(404).end();
      const content = await readFile(new URL(name, root));
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }).end(content);
    } catch (error) {
      if (!res.headersSent) res.writeHead(error.code === 'ENOENT' ? 404 : 502);
      res.end();
    }
  });
  return server.listen(port, '127.0.0.1', () => {
    console.log(`Airlock ${role}: ${origin} (PID ${process.pid})`);
    process.send?.({ origin });
  });
}
