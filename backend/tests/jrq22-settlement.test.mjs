import http from 'node:http';
import assert from 'node:assert/strict';
import { minimiseTransfers } from '../src/utils/settlement.js';

const TRIP_ID = '11111111-1111-4111-8111-111111111111';

console.log('JRQ-22 Optimal Debt Settlement Algorithm & Endpoint');

const sampleBalances = {
  m1: { net: -70000 },
  m2: { net: -50000 },
  m3: { net: 50000 },
  m4: { net: 40000 },
  m5: { net: 30000 },
};

const algoResult = minimiseTransfers(sampleBalances);
assert.equal(algoResult.length, 3, `Expected 3 optimal transfers, got ${algoResult.length}`);
console.log('  [PASS] exact zero-sum partitioning reduces 4 greedy transfers -> 3 optimal transfers');

const fake = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const json = (code, data) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const bearer = (req.headers.authorization || '').replace('Bearer ', '');
  const isSingle = (req.headers.accept || '').includes('vnd.pgrst.object');

  if (p === '/auth/v1/user' && req.method === 'GET') {
    if (bearer === 'tokenMember') {
      return json(200, { id: 'u1', email: 'adi@journiq.lk', aud: 'authenticated', role: 'authenticated' });
    }
    if (bearer === 'tokenOutsider') {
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
    if (url.search.includes('user_id=eq.u9')) {
      return json(200, isSingle ? null : []);
    }
    return json(200, [
      { membership_id: 'm1', left_at: null, users: { full_name: 'Adi' } },
      { membership_id: 'm2', left_at: null, users: { full_name: 'Sandani' } },
      { membership_id: 'm3', left_at: null, users: { full_name: 'Abiram' } },
      { membership_id: 'm4', left_at: null, users: { full_name: 'Nimal' } },
      { membership_id: 'm5', left_at: null, users: { full_name: 'Kamal' } },
    ]);
  }

  if (p === '/rest/v1/expenses') {
    return json(200, [
      {
        payer_id: 'm3',
        amount: 1200,
        expense_splits: [
          { member_id: 'm1', share_amount: 700 },
          { member_id: 'm2', share_amount: 500 },
        ],
      },
      {
        payer_id: 'm4',
        amount: 400,
        expense_splits: [{ member_id: 'm3', share_amount: 400 }],
      },
      {
        payer_id: 'm5',
        amount: 300,
        expense_splits: [{ member_id: 'm3', share_amount: 300 }],
      },
    ]);
  }

  if (p === '/rest/v1/settlements') {
    return json(200, [
      { settlement_id: 's1', payer_id: 'm2', payee_id: 'm3', amount: 500, status: 'pending' },
    ]);
  }

  return json(404, { message: 'Unhandled mock route: ' + p });
});

await new Promise((r) => fake.listen(54400, r));

process.env.SUPABASE_URL = 'http://localhost:54400';
process.env.SUPABASE_ANON_KEY = 'anon';
process.env.CLIENT_URL = 'http://localhost:5173';

const { default: app } = await import('../src/app.js');
const api = http.createServer(app);
await new Promise((r) => api.listen(54401, r));

const call = async (token) => {
  const res = await fetch(`http://localhost:54401/api/trips/${TRIP_ID}/settlements/optimal`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status, body: await res.json() };
};

try {
  const unauth = await call(null);
  assert.equal(unauth.status, 401);
  console.log('  [PASS] unauthenticated request -> 401');

  const outsider = await call('tokenOutsider');
  assert.equal(outsider.status, 403);
  console.log('  [PASS] non-member request -> 403');

  const ok = await call('tokenMember');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.success, true);
  assert.equal(ok.body.data.algorithm, 'exact-zero-sum-partitioning');
  assert.equal(ok.body.data.summary.optimal_transactions, 3);
  assert.equal(ok.body.data.summary.transactions_saved, 3);
  assert.equal(ok.body.data.suggested_settlements.length, 3);
  console.log('  [PASS] GET /api/trips/:tripId/settlements/optimal -> 200 (3 optimal transfers returned)');
  console.log('\nSample Optimal Plan Output:', JSON.stringify(ok.body.data.suggested_settlements, null, 2));
} finally {
  api.close();
  fake.close();
}
