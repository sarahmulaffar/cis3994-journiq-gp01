import http from 'node:http';
import assert from 'node:assert/strict';

const TRIP_ID = '11111111-1111-4111-8111-111111111111';

console.log('JRQ-22 Realtime Trip Chat Endpoints');

const store = [
  {
    message_id: '22222222-2222-4222-8222-222222222222',
    trip_id: TRIP_ID,
    sender_id: 'u1',
    body: 'First trip message',
    created_at: '2026-12-14T10:00:00Z',
  },
];

const fake = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString();
  const body = raw ? JSON.parse(raw) : {};
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const json = (code, data) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const bearer = (req.headers.authorization || '').replace('Bearer ', '');
  const isSingle = (req.headers.accept || '').includes('vnd.pgrst.object');

  if (p === '/auth/v1/user' && req.method === 'GET') {
    if (bearer === 'tokenU1') {
      return json(200, { id: 'u1', email: 'adi@journiq.lk', aud: 'authenticated', role: 'authenticated' });
    }
    if (bearer === 'tokenU2') {
      return json(200, { id: 'u2', email: 'sandani@journiq.lk', aud: 'authenticated', role: 'authenticated' });
    }
    if (bearer === 'tokenOut') {
      return json(200, { id: 'u9', email: 'out@journiq.lk', aud: 'authenticated', role: 'authenticated' });
    }
    return json(401, { msg: 'Invalid JWT' });
  }

  if (p === '/rest/v1/users') {
    const userId = url.searchParams.get('user_id')?.replace(/^eq\./, '') || 'u1';
    return json(200, [{ user_id: userId, account_status: 'active' }]);
  }

  if (p === '/rest/v1/trip_members') {
    if (url.search.includes('user_id=eq.u1')) {
      const row = { membership_id: 'm1', user_id: 'u1', role: 'owner' };
      return json(200, isSingle ? row : [row]);
    }
    if (url.search.includes('user_id=eq.u2')) {
      const row = { membership_id: 'm2', user_id: 'u2', role: 'editor' };
      return json(200, isSingle ? row : [row]);
    }
    return json(200, isSingle ? null : []);
  }

  if (p === '/rest/v1/trip_messages') {
    if (req.method === 'GET') {
      return json(200, store);
    }
    if (req.method === 'POST') {
      const created = {
        message_id: '33333333-3333-4333-8333-333333333333',
        trip_id: body.trip_id,
        sender_id: body.sender_id,
        body: body.body,
        created_at: new Date().toISOString(),
      };
      store.push(created);
      return json(201, isSingle ? created : [created]);
    }
  }

  return json(404, { message: 'Unhandled mock route: ' + p });
});

await new Promise((r) => fake.listen(54402, r));

process.env.SUPABASE_URL = 'http://localhost:54402';
process.env.SUPABASE_ANON_KEY = 'anon';
process.env.CLIENT_URL = 'http://localhost:5173';

const { default: app } = await import('../src/app.js');
const api = http.createServer(app);
await new Promise((r) => api.listen(54403, r));

const reqApi = async (method, path, token, payload) => {
  const res = await fetch(`http://localhost:54403${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(payload ? { body: JSON.stringify(payload) } : {}),
  });
  return { status: res.status, body: await res.json() };
};

try {
  const unauth = await reqApi('GET', `/api/trips/${TRIP_ID}/messages`, null);
  assert.equal(unauth.status, 401);
  console.log('  [PASS] unauthenticated chat request -> 401');

  const outsider = await reqApi('GET', `/api/trips/${TRIP_ID}/messages`, 'tokenOut');
  assert.equal(outsider.status, 403);
  console.log('  [PASS] non-member chat request -> 403');

  const emptyMsg = await reqApi('POST', `/api/trips/${TRIP_ID}/messages`, 'tokenU1', { body: '   ' });
  assert.equal(emptyMsg.status, 400);
  console.log('  [PASS] blank message rejected -> 400');

  const tooLong = await reqApi('POST', `/api/trips/${TRIP_ID}/messages`, 'tokenU1', { body: 'a'.repeat(2001) });
  assert.equal(tooLong.status, 400);
  console.log('  [PASS] message > 2000 chars rejected -> 400');

  const sent = await reqApi('POST', `/api/trips/${TRIP_ID}/messages`, 'tokenU1', { body: 'Meeting at 7 AM!' });
  assert.equal(sent.status, 201);
  assert.equal(sent.body.data.message.body, 'Meeting at 7 AM!');
  console.log('  [PASS] POST /api/trips/:tripId/messages -> 201 (returns created message)');

  const list = await reqApi('GET', `/api/trips/${TRIP_ID}/messages`, 'tokenU2');
  assert.equal(list.status, 200);
  assert.equal(list.body.data.messages.length, 2);
  console.log('  [PASS] GET /api/trips/:tripId/messages -> 200 (2 messages loaded)');
} finally {
  api.close();
  fake.close();
}
