const { createHash } = require('node:crypto');

const origins = new Set(['https://aiderdesk.dev', 'https://www.aiderdesk.dev']);
const attempts = new Map();
let windowEnds = 0;

// Best-effort burst limit per warm function instance. No IPs are persisted.
const rateLimited = (ip) => {
  if (!ip) return false;
  if (Date.now() >= windowEnds) {
    attempts.clear();
    windowEnds = Date.now() + 60_000;
  }
  const count = (attempts.get(ip) ?? 0) + 1;
  attempts.set(ip, count);
  return count > 10;
};

module.exports = async ({ req, res }) => {
  const origin = req.headers.origin ?? '';
  if (!origins.has(origin) && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) {
    return res.json({ ok: false }, 403);
  }

  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
  };
  const reply = (status) => res.json({ ok: status === 200 }, status, headers);
  if (req.method === 'OPTIONS') return reply(200);
  if (req.method !== 'POST') return reply(405);
  if (rateLimited(req.headers['x-real-ip'])) return reply(429);
  if (req.bodyText.length > 1024) return reply(413);

  let body;
  try {
    body = JSON.parse(req.bodyText);
  } catch {
    return reply(400);
  }
  if (body?.website) return reply(200);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400);
  if (!['teams', 'cloud', 'both'].includes(body.product)) return reply(400);

  // A stable row ID and a partial upsert add interests without reading or clearing existing ones.
  const rowId = createHash('sha256').update(email).digest('hex').slice(0, 32);
  const data = { email, consentAt: new Date().toISOString() };
  if (body.product !== 'cloud') data.teams = true;
  if (body.product !== 'teams') data.cloud = true;

  const endpoint = process.env.APPWRITE_FUNCTION_API_ENDPOINT;
  try {
    const result = await fetch(`${endpoint}/tablesdb/early-access/tables/waitlist/rows/${rowId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-Appwrite-Project': process.env.APPWRITE_FUNCTION_PROJECT_ID,
        'X-Appwrite-Key': req.headers['x-appwrite-key'],
      },
      body: JSON.stringify({ data }),
      signal: AbortSignal.timeout(7000),
    });
    if (result.status === 400) return reply(400);
    return reply(result.ok ? 200 : 503);
  } catch {
    return reply(503);
  }
};
