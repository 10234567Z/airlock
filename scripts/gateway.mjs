// The local wallet only reaches Soroban RPC through this loopback service.
// No signer or wallet state is held here. The relay has its own connection.
const methods = new Set([
  'getNetwork', 'getHealth', 'getLatestLedger', 'getLedgerEntries', 'getTransaction',
  'sendTransaction', 'simulateTransaction',
]);

export async function gateway(req, res, origin) {
  const fail = code => res.writeHead(code).end();
  if (req.method !== 'POST') return fail(405);
  if (req.headers.origin !== origin) return fail(403);
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') return fail(415);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 128 * 1024) return fail(413);
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return fail(400);
  }
  if (body?.jsonrpc !== '2.0' || !methods.has(body.method)) return fail(400);
  const upstream = await fetch('https://soroban-testnet.stellar.org', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(18_000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  res.writeHead(upstream.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(await upstream.text());
}
