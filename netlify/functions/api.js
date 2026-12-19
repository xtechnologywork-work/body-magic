'use strict';
const { handle } = require('../../lib/core');

exports.handler = async (event) => {
  const h = {};
  for (const [k, v] of Object.entries(event.headers || {})) h[k.toLowerCase()] = v;

  // Après la réécriture /api/* -> fonction, rawUrl garde l'adresse d'origine.
  let path = event.path || '/';
  try { if (event.rawUrl) path = new URL(event.rawUrl).pathname; } catch { /* garde event.path */ }
  path = path.replace(/^\/\.netlify\/functions\/api/, '/api');

  const out = await handle({
    method: event.httpMethod,
    path,
    headers: h,
    body: event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : (event.body || ''),
    ip: h['x-nf-client-connection-ip'] || (h['x-forwarded-for'] || '').split(',')[0].trim() || 'x',
    https: (h['x-forwarded-proto'] || 'https') === 'https',
  });
  return { statusCode: out.status, headers: out.headers, body: out.body };
};
