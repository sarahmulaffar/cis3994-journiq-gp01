// End-to-end API test against a tiny fake Supabase server (no internet or real keys needed). Run: npm test
import http from 'node:http';
const UUID = '11111111-1111-4111-8111-111111111111';
const OTHER_UUID = '22222222-2222-4222-8222-222222222222';
const THIRD_UUID = '33333333-3333-4333-8333-333333333333';
const ADMIN_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const VIEWER_UUID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const GOOD = 'GOODTOKEN_AAAAAAAAAAAAAAAAAAA';
const calls = [];
let lastTripBody = null;
let lastExpenseRpc = null;
let fakeExpense = null;
const fakeUsers = [
  { user_id: ADMIN_UUID, email: 'a@x.lk', full_name: 'Admin User', is_admin: true, account_status: 'active', created_at: '2026-01-01T00:00:00Z' },
  { user_id: VIEWER_UUID, email: 'v@x.lk', full_name: 'Viewer User', is_admin: false, account_status: 'active', created_at: '2026-01-02T00:00:00Z' },
  { user_id: OTHER_UUID, email: 'other@x.lk', full_name: 'Other User', is_admin: false, account_status: 'active', created_at: '2026-01-03T00:00:00Z' },
];

// ---- a tiny fake Supabase (GoTrue + PostgREST) ----
const fake = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString(); const body = raw ? JSON.parse(raw) : {};
  const url = new URL(req.url, 'http://x'); const p = url.pathname;
  calls.push(`${req.method} ${p}${url.search}`);
  const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const bearer = (req.headers.authorization || '').replace('Bearer ', '');
  const obj = (req.headers.accept || '').includes('vnd.pgrst.object');
  const user = (id, email) => ({ id, email, aud: 'authenticated', role: 'authenticated', user_metadata: { full_name: 'Test User' }, identities: [{ id }] });

  if (p === '/auth/v1/health') return json(200, {});
  if (p === '/auth/v1/signup') {
    if (body.email === 'dup@x.lk') return json(200, { ...user(UUID, body.email), identities: [] });          // hidden duplicate
    if (body.email === 'dup2@x.lk') return json(422, { code: 'user_already_exists', msg: 'User already registered' });
    return json(200, user(UUID, body.email));
  }
  if (p === '/auth/v1/token') {
    if (body.refresh_token === 'good-refresh') return json(200, { access_token: 'newA', refresh_token: 'newR', token_type: 'bearer', expires_in: 3600, expires_at: 9999999999, user: user(ADMIN_UUID, 'a@x.lk') });
    return json(400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' });
  }
  if (p === '/auth/v1/user' && req.method === 'GET') {
    if (bearer === 'tokenA' || bearer === 'newA') return json(200, user(ADMIN_UUID, 'a@x.lk'));
    if (bearer === 'tokenV') return json(200, user(VIEWER_UUID, 'v@x.lk'));
    return json(401, { msg: 'invalid JWT' });
  }
  if (p === '/auth/v1/user' && req.method === 'PUT') return json(200, { ...user(ADMIN_UUID, 'a@x.lk'), user_metadata: body.data });
  if (p === '/auth/v1/logout') return json(204, {});
  if (p === '/rest/v1/users' && req.method === 'POST') return json(201, []); // profile upsert
  if (p === '/rest/v1/users' && req.method === 'GET') {
    const userId = url.searchParams.get('user_id')?.replace(/^eq\./, '');
    const rows = userId ? fakeUsers.filter((row) => row.user_id === userId) : fakeUsers;
    return json(200, obj ? rows[0] || null : rows);
  }
  if (p === '/rest/v1/rpc/admin_update_user') {
    const target = fakeUsers.find((row) => row.user_id === body.p_user_id);
    if (target) {
      if (body.p_is_admin !== null) target.is_admin = body.p_is_admin;
      if (body.p_account_status !== null) target.account_status = body.p_account_status;
    }
    return json(200, {});
  }
  if (p === '/rest/v1/rpc/create_expense_with_splits' || p === '/rest/v1/rpc/update_expense_with_splits') {
    lastExpenseRpc = { path: p, body };
    fakeExpense = {
      expense_id: UUID,
      trip_id: body.p_trip_id,
      payer_id: body.p_payer_id,
      amount: body.p_amount,
      description: body.p_description,
      category: body.p_category,
      expense_date: body.p_expense_date,
      expense_splits: body.p_splits.map((split, index) => ({ split_id: `split-${index}`, ...split })),
    };
    return json(200, UUID);
  }
  if (p === '/rest/v1/audit_logs' && req.method === 'POST') return json(201, []);
  if (p === '/rest/v1/expenses') {
    if (req.method === 'GET') {
      const rows = fakeExpense && url.searchParams.has('expense_id') ? [fakeExpense] : fakeExpense ? [fakeExpense] : [];
      return json(200, obj ? rows[0] || null : rows);
    }
    if (req.method === 'DELETE') return json(204, {});
  }
  if (p === '/rest/v1/trips' && req.method === 'POST') { lastTripBody = body; return json(201, obj ? { trip_id: UUID, ...body } : [{ trip_id: UUID, ...body }]); }
  if (p === '/rest/v1/trips' && req.method === 'GET') return json(200, [{ trip_id: UUID, title: 'Ella' }]);
  if (p === '/rest/v1/trip_members' && req.method === 'POST') return json(201, obj ? { membership_id: UUID, ...body } : [{ membership_id: UUID, ...body }]);
  if (p === '/rest/v1/trip_members') {
    if (!url.search.includes('user_id=eq.')) {
      return json(200, [
        { membership_id: UUID },
        { membership_id: OTHER_UUID },
        { membership_id: THIRD_UUID },
      ]);
    }
    const role = url.search.includes(`user_id=eq.${VIEWER_UUID}`) ? 'viewer' : 'owner';
    const row = { membership_id: UUID, user_id: 'x', role };
    return json(200, obj ? row : [row]);
  }
  if (p === '/rest/v1/rpc/update_my_profile') return json(200, {});
  if (p === '/rest/v1/rpc/get_invite_preview') return json(200, body.p_token === GOOD ? [{ trip_id: UUID, title: 'Ella', destination: 'Ella', role: 'viewer', already_member: false }] : []);
  if (p === '/rest/v1/rpc/join_trip_by_invite') return body.p_token === GOOD ? json(200, UUID) : json(400, { message: 'This invite link is invalid or has expired' });
  if (p === '/rest/v1/trip_invites') {
    if (req.method === 'POST') return json(201, obj ? { invite_id: UUID, ...body, uses: 0, revoked: false } : [{ invite_id: UUID, ...body }]);
    if (req.method === 'PATCH') return json(200, obj ? { invite_id: UUID } : [{ invite_id: UUID }]);
    return json(200, [{ invite_id: UUID, token: GOOD, role: 'viewer', uses: 0, max_uses: null, revoked: false, expires_at: '2999-01-01T00:00:00Z' }]);
  }
  if (p === '/rest/v1/itinerary_events') {
    if (req.method === 'GET') {
      const eventFilter = url.searchParams.get('event_id');
      if (eventFilter?.startsWith('in.(')) {
        const ids = eventFilter.slice(4, -1).split(',');
        return json(200, ids.map((event_id) => ({ event_id })));
      }
      return json(200, obj ? { sort_order: 1 } : [{ event_id: UUID, title: 'Ella Rock', lat: 6.8, lng: 81, sort_order: 0 }]);
    }
    if (req.method === 'POST') return json(201, obj ? { event_id: UUID, ...body } : [{ event_id: UUID, ...body }]);
    if (req.method === 'PATCH') return json(200, obj ? { event_id: UUID } : []);
    if (req.method === 'DELETE') return json(200, obj ? { event_id: UUID } : [{ event_id: UUID }]);
  }
  json(404, { message: 'fake: not handled ' + req.method + ' ' + p });
});
await new Promise((r) => fake.listen(54399, r));

process.env.SUPABASE_URL = 'http://localhost:54399'; process.env.SUPABASE_ANON_KEY = 'anon';
process.env.CLIENT_URL = 'http://localhost:5173';
const { default: app } = await import('../src/app.js');
const api = app.listen(0); const base = `http://localhost:${api.address().port}`;

let pass = 0, fail = 0;
const call = async (m, path, token, body) => {
  const r = await fetch(base + path, { method: m, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};
const t = (name, ok, extra = '') => { ok ? pass++ : fail++; console.log(`${ok ? '  ✓' : '  ✗'} ${name} ${ok ? '' : extra}`); };

console.log('JRQ-10 trip create (backend team contract, camelCase)');
let r0 = await call('POST', '/api/trips', 'tokenA', { title: 'Ella trip', destination: 'Ella', startDate: '2026-12-01', endDate: '2026-12-05', destLat: 6.87, destLng: 81.05, placeId: 'p1' });
t('create trip returns 201 + owner membership', r0.status === 201 && r0.data.trip.trip_id === UUID && r0.data.membership.role === 'owner', JSON.stringify(r0));
t('dates and map pin reach the database columns', lastTripBody.start_date === '2026-12-01' && lastTripBody.end_date === '2026-12-05' && lastTripBody.dest_lat === 6.87 && lastTripBody.place_id === 'p1', JSON.stringify(lastTripBody));
r0 = await call('POST', '/api/trips', 'tokenA', { title: 'Bad', destination: 'X', startDate: '2026-12-05', endDate: '2026-12-01' });
t('end before start -> 400', r0.status === 400, JSON.stringify(r0));
r0 = await call('GET', '/api/trips', 'tokenA');
t('list trips works', r0.status === 200, JSON.stringify(r0));

console.log('JRQ-8 duplicate email + validation');
let r = await call('POST', '/api/auth/register', null);
t('missing registration body -> 400', r.status === 400, JSON.stringify(r));
r = await call('POST', '/api/auth/register', null, { fullName: 'Asheni Fernando', email: 'dup@x.lk', password: 'password1' });
t('hidden duplicate (no identities) -> 409', r.status === 409, JSON.stringify(r));
r = await call('POST', '/api/auth/register', null, { fullName: 'Asheni Fernando', email: 'dup2@x.lk', password: 'password1' });
t('explicit "already registered" -> 409', r.status === 409, JSON.stringify(r));
r = await call('POST', '/api/auth/register', null, { fullName: 'Asheni Fernando', email: 'new@x.lk', password: 'password1' });
t('new email -> 201', r.status === 201, JSON.stringify(r));
r = await call('POST', '/api/auth/register', null, { fullName: 'John 123', email: 'new@x.lk', password: 'password1' });
t('name with digits -> 400', r.status === 400, JSON.stringify(r));
r = await call('POST', '/api/auth/register', null, { fullName: 'අශේනි පෙරේරා', email: 'new@x.lk', password: 'password1' });
t('Sinhala name accepted', r.status === 201, JSON.stringify(r));
r = await call('POST', '/api/auth/register', null, { fullName: 'A', email: 'new@x.lk', password: 'password1' });
t('1-character name -> 400', r.status === 400);
r = await call('POST', '/api/auth/register', null, { fullName: 'Asheni F', email: 'not-an-email', password: 'password1' });
t('bad email -> 400', r.status === 400);

console.log('JRQ-8 profile update');
r = await call('PATCH', '/api/auth/profile', 'tokenA', { fullName: "  Asheni   O'Neil-Fernando " });
t('valid name saved + cleaned', r.status === 200 && r.data.user.user_metadata.full_name === "Asheni O'Neil-Fernando", JSON.stringify(r));
r = await call('PATCH', '/api/auth/profile', 'tokenA', { fullName: '<script>' });
t('symbols rejected -> 400', r.status === 400);
r = await call('PATCH', '/api/auth/profile', 'tokenA');
t('missing profile body -> 400', r.status === 400, JSON.stringify(r));
r = await call('PATCH', '/api/auth/profile', 'tokenA', { fullName: 'A'.repeat(101) });
t('overlong profile name -> 400', r.status === 400, JSON.stringify(r));
r = await call('PATCH', '/api/auth/profile', 'tokenA', { fullName: 'Asheni F', is_admin: true });
t('extra field (is_admin) rejected -> 400', r.status === 400, JSON.stringify(r));
r = await call('PATCH', '/api/auth/profile', null, { fullName: 'Asheni F' });
t('no token -> 401', r.status === 401);

console.log('JRQ-7 JWT refresh + logout');
r = await call('POST', '/api/auth/refresh', null, { refreshToken: 'good-refresh' });
t('refresh returns new token pair', r.status === 200 && r.data.accessToken === 'newA' && r.data.refreshToken === 'newR', JSON.stringify(r));
r = await call('POST', '/api/auth/refresh', null, { refreshToken: 'bad' });
t('bad refresh token -> 401', r.status === 401, JSON.stringify(r));
r = await call('POST', '/api/auth/refresh', null, {});
t('missing refresh token -> 400', r.status === 400);
r = await call('GET', '/api/auth/session', 'newA');
t('new access token works', r.status === 200);
r = await call('GET', '/api/auth/session', 'expired');
t('expired token -> 401 (client then refreshes)', r.status === 401);
calls.length = 0;
r = await call('POST', '/api/auth/logout', 'tokenA');
t('logout revokes session on Supabase', r.status === 200 && calls.some((c) => c.startsWith('POST /auth/v1/logout?scope=local')), calls.join(' | '));

console.log('JRQ-10 invite links');
r = await call('POST', `/api/trips/${UUID}/invites`, 'tokenA', { role: 'editor', expiresInDays: 7, maxUses: 5 });
t('owner creates link with random token', r.status === 201 && /^[A-Za-z0-9_-]{30,}$/.test(r.data.invite.token) && r.data.invite.role === 'editor', JSON.stringify(r));
r = await call('POST', `/api/trips/${UUID}/invites`, 'tokenA', { expiresInDays: 999 });
t('expiry over 30 days -> 400', r.status === 400);
r = await call('POST', `/api/trips/${UUID}/invites`, 'tokenA', { role: 'owner' });
t('cannot invite as owner -> 400', r.status === 400);
r = await call('POST', `/api/trips/${UUID}/invites`, 'tokenV', { role: 'viewer' });
t('viewer cannot create links -> 403', r.status === 403);
r = await call('GET', `/api/trips/${UUID}/invites`, 'tokenA');
t('owner lists active links', r.status === 200 && r.data.invites.length === 1);
r = await call('DELETE', `/api/trips/${UUID}/invites/${UUID}`, 'tokenA');
t('owner revokes link', r.status === 200, JSON.stringify(r));
r = await call('GET', `/api/invites/${GOOD}`, 'tokenV');
t('preview shows trip name', r.status === 200 && r.data.invite.title === 'Ella', JSON.stringify(r));
r = await call('GET', '/api/invites/BADTOKEN_AAAAAAAAAAAAAAAAAAAA', 'tokenV');
t('unknown link -> 404', r.status === 404);
r = await call('GET', '/api/invites/short', 'tokenV');
t('malformed token -> 404', r.status === 404);
r = await call('POST', `/api/invites/${GOOD}/join`, 'tokenV');
t('join returns trip id', r.status === 200 && r.data.tripId === UUID, JSON.stringify(r));
r = await call('POST', '/api/invites/BADTOKEN_AAAAAAAAAAAAAAAAAAAA/join', 'tokenV');
t('join with unusable link -> 410', r.status === 410, JSON.stringify(r));
r = await call('GET', `/api/invites/${GOOD}`, null);
t('preview needs login -> 401', r.status === 401);

console.log('JRQ-11 route stops');
r = await call('GET', `/api/trips/${UUID}/stops`, 'tokenV');
t('any member can read the route', r.status === 200 && r.data.stops.length === 1);
r = await call('POST', `/api/trips/${UUID}/stops`, 'tokenA', { title: 'Nine Arches Bridge', lat: 6.87, lng: 81.06, location: 'Ella' });
t('owner pins a stop (placed after the last one)', r.status === 201 && r.data.stop.sort_order === 1, JSON.stringify(r));
r = await call('POST', `/api/trips/${UUID}/stops`, 'tokenA', { title: 'Bad', lat: 999, lng: 81 });
t('invalid coordinates -> 400', r.status === 400);
r = await call('POST', `/api/trips/${UUID}/stops`, 'tokenA', { title: '', lat: 6, lng: 81 });
t('empty name -> 400', r.status === 400);
r = await call('POST', `/api/trips/${UUID}/stops`, 'tokenV', { title: 'x', lat: 6, lng: 81 });
t('viewer cannot pin -> 403', r.status === 403);
r = await call('PUT', `/api/trips/${UUID}/stops`, 'tokenA', { order: [UUID, '22222222-2222-4222-8222-222222222222'] });
t('reorder saves', r.status === 200, JSON.stringify(r));
r = await call('PUT', `/api/trips/${UUID}/stops`, 'tokenA', { order: [UUID, UUID] });
t('duplicate ids in reorder -> 400', r.status === 400);
r = await call('DELETE', `/api/trips/${UUID}/stops/${UUID}`, 'tokenA');
t('owner removes stop', r.status === 200);

console.log('Expense CRUD and multi-member splits');
r = await call('POST', `/api/trips/${UUID}/expenses`, 'tokenA', {
  description: 'Group snacks',
  amount: 10,
  participants: [UUID, OTHER_UUID, THIRD_UUID],
});
t('equal split creates shares for multiple members without losing cents', r.status === 201 && r.data.expense.expense_splits.length === 3 && r.data.expense.expense_splits.reduce((sum, split) => sum + split.share_amount, 0) === 10, JSON.stringify(r));
r = await call('POST', `/api/trips/${UUID}/expenses`, 'tokenA', {
  description: 'Shared meal',
  amount: 30,
  split_type: 'custom',
  splits: [{ member_id: UUID, amount: 30 }],
});
t('create expense stores custom member splits', r.status === 201 && lastExpenseRpc.path.endsWith('create_expense_with_splits') && r.data.expense.expense_splits.length === 1, JSON.stringify(r));
r = await call('POST', `/api/trips/${UUID}/expenses`, 'tokenA', {
  description: 'Duplicate share',
  amount: 30,
  participants: [UUID, UUID],
});
t('duplicate equal-split members are rejected', r.status === 400, JSON.stringify(r));
r = await call('GET', `/api/trips/${UUID}/expenses/${UUID}`, 'tokenA');
t('read a single expense', r.status === 200 && r.data.expense.expense_id === UUID, JSON.stringify(r));
r = await call('PATCH', `/api/trips/${UUID}/expenses/${UUID}`, 'tokenA', {
  amount: 40,
  participants: [UUID],
});
t('update amount and atomically replace splits', r.status === 200 && lastExpenseRpc.path.endsWith('update_expense_with_splits') && lastExpenseRpc.body.p_amount === 40, JSON.stringify(r));
r = await call('PATCH', `/api/trips/${UUID}/expenses/${UUID}`, 'tokenA', {
  amount: 50,
  splits: [{ member_id: UUID, amount: 20 }],
});
t('mismatched split totals are rejected', r.status === 400, JSON.stringify(r));
r = await call('DELETE', `/api/trips/${UUID}/expenses/${UUID}`, 'tokenA');
t('delete an expense', r.status === 200, JSON.stringify(r));

console.log('Admin user management');
r = await call('GET', '/api/admin/users?limit=10&offset=0', 'tokenA');
t('admins can list users', r.status === 200 && r.data.users.length === 3, JSON.stringify(r));
r = await call('GET', '/api/admin/users?search=Other&limit=2&offset=0', 'tokenA');
t('admin user search and pagination are preserved', r.status === 200 && r.data.users.length === 1 && r.data.users[0].user_id === OTHER_UUID, JSON.stringify(r));
r = await call('GET', '/api/admin/users', 'tokenV');
t('non-admin users are denied', r.status === 403, JSON.stringify(r));
r = await call('PATCH', `/api/admin/users/${OTHER_UUID}`, 'tokenA', { account_status: 'suspended' });
t('admin can suspend a user', r.status === 200 && r.data.user.account_status === 'suspended', JSON.stringify(r));
r = await call('PATCH', `/api/admin/users/${VIEWER_UUID}`, 'tokenA', { account_status: 'suspended' });
t('suspended users cannot use authenticated APIs', r.status === 200 && (await call('GET', '/api/trips', 'tokenV')).status === 403, JSON.stringify(r));
r = await call('PATCH', `/api/admin/users/${VIEWER_UUID}`, 'tokenA', { account_status: 'deactivated' });
t('admin can deactivate a user', r.status === 200 && r.data.user.account_status === 'deactivated', JSON.stringify(r));
r = await call('PATCH', `/api/admin/users/${VIEWER_UUID}`, 'tokenA', { account_status: 'active' });
t('admin can reactivate a user', r.status === 200 && r.data.user.account_status === 'active', JSON.stringify(r));
r = await call('PATCH', `/api/admin/users/${ADMIN_UUID}`, 'tokenA', { is_admin: false });
t('admin cannot alter their own access', r.status === 400, JSON.stringify(r));

console.log(`\n${pass} passed, ${fail} failed`);
api.close(); fake.close();
process.exit(fail ? 1 : 0);
