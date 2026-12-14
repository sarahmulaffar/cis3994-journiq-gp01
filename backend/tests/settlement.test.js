import test from 'node:test';
import assert from 'node:assert/strict';
import {
  splitEqually, validateCustomSplits, computeNetBalances, minimiseTransfers,
} from '../src/utils/settlement.js';

test('equal split never loses a cent', () => {
  const s = splitEqually(10000, ['a', 'b', 'c']);
  assert.deepEqual(s.map((x) => x.cents), [3334, 3333, 3333]);
  assert.equal(s.reduce((t, x) => t + x.cents, 0), 10000);
});

test('equal split rejects duplicate members', () => {
  assert.throws(() => splitEqually(1000, ['a', 'a']));
});

test('custom split must add up', () => {
  assert.throws(() => validateCustomSplits(1000, [{ member_id: 'a', cents: 400 }, { member_id: 'b', cents: 500 }]));
  assert.doesNotThrow(() => validateCustomSplits(1000, [{ member_id: 'a', cents: 400 }, { member_id: 'b', cents: 600 }]));
});

const expenses = [
  { payer_id: 'A', amount: 3000, expense_splits: [{ member_id: 'A', share_amount: 1000 }, { member_id: 'B', share_amount: 1000 }, { member_id: 'C', share_amount: 1000 }] },
  { payer_id: 'B', amount: 600,  expense_splits: [{ member_id: 'A', share_amount: 200 },  { member_id: 'B', share_amount: 200 },  { member_id: 'C', share_amount: 200 }] },
];

test('balances sum to zero and transfers settle everyone', () => {
  const bal = computeNetBalances({ memberIds: ['A', 'B', 'C'], expenses });
  assert.equal(bal.A.net, 180000);
  assert.equal(bal.B.net, -60000);
  assert.equal(bal.C.net, -120000);
  assert.equal(Object.values(bal).reduce((t, b) => t + b.net, 0), 0);

  const t = minimiseTransfers(bal);
  assert.deepEqual(t, [{ from: 'C', to: 'A', cents: 120000 }, { from: 'B', to: 'A', cents: 60000 }]);
});

test('completed settlements reduce debts, pending ones do not', () => {
  const settlements = [
    { payer_id: 'C', payee_id: 'A', amount: 1200, status: 'completed' },
    { payer_id: 'B', payee_id: 'A', amount: 600, status: 'pending' },
  ];
  const bal = computeNetBalances({ memberIds: ['A', 'B', 'C'], expenses, settlements });
  assert.equal(bal.C.net, 0);
  assert.equal(bal.A.net, 60000);
  assert.deepEqual(minimiseTransfers(bal), [{ from: 'B', to: 'A', cents: 60000 }]);
});

test('large random groups always settle to zero with < n transfers', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `m${String(i).padStart(2, '0')}`);
  const exps = Array.from({ length: 60 }, (_, i) => {
    const total = 100 + ((i * 7919) % 90000);
    const shared = ids.filter((_, j) => (i + j) % 3 !== 0);
    const split = splitEqually(total, shared).map((s) => ({ member_id: s.member_id, share_amount: s.cents / 100 }));
    return { payer_id: ids[i % ids.length], amount: total / 100, expense_splits: split };
  });
  const bal = computeNetBalances({ memberIds: ids, expenses: exps });
  const transfers = minimiseTransfers(bal);
  assert.ok(transfers.length <= ids.length - 1);
  const after = Object.fromEntries(Object.entries(bal).map(([k, v]) => [k, v.net]));
  for (const t of transfers) { after[t.from] += t.cents; after[t.to] -= t.cents; }
  assert.ok(Object.values(after).every((v) => v === 0));
});
