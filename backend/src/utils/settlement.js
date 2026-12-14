// All maths is done in integer cents to avoid floating point errors.

export const toCents = (n) => Math.round(Number(n) * 100);
export const fromCents = (c) => c / 100;

/**
 * Split totalCents equally. Leftover cents go to the first members (sorted by id
 * so the result is deterministic). Sum of shares always equals totalCents.
 */
export function splitEqually(totalCents, memberIds) {
  if (!Array.isArray(memberIds) || new Set(memberIds).size !== memberIds.length) {
    throw new Error('A member appears more than once in the split.');
  }
  const ids = [...memberIds].sort();
  if (ids.length === 0) throw new Error('At least one member must share the expense.');
  const base = Math.floor(totalCents / ids.length);
  const remainder = totalCents - base * ids.length;
  return ids.map((id, i) => ({ member_id: id, cents: base + (i < remainder ? 1 : 0) }));
}

/** Validate custom amounts (in cents). Throws if they do not add up. */
export function validateCustomSplits(totalCents, splits) {
  if (!Array.isArray(splits) || splits.length === 0) {
    throw new Error('At least one member must share the expense.');
  }
  const seen = new Set();
  let sum = 0;
  for (const s of splits) {
    if (seen.has(s.member_id)) throw new Error('A member appears more than once in the split.');
    seen.add(s.member_id);
    if (!Number.isInteger(s.cents) || s.cents < 0) throw new Error('Split amounts must be zero or more.');
    sum += s.cents;
  }
  if (sum !== totalCents) {
    throw new Error(`Split amounts add up to ${fromCents(sum).toFixed(2)} but the expense is ${fromCents(totalCents).toFixed(2)}.`);
  }
  return splits;
}

/**
 * Net balance per member in cents. Positive = is owed money, negative = owes money.
 *  expenses:    [{ payer_id, amount, expense_splits: [{ member_id, share_amount }] }]
 *  settlements: [{ payer_id, payee_id, amount, status }]  (only 'completed' count)
 */
export function computeNetBalances({ memberIds, expenses, settlements = [] }) {
  const stats = {};
  const ensure = (id) => (stats[id] ||= { paid: 0, owed: 0, settled: 0 });
  memberIds.forEach(ensure);

  for (const e of expenses) {
    ensure(e.payer_id).paid += toCents(e.amount);
    for (const s of e.expense_splits || []) ensure(s.member_id).owed += toCents(s.share_amount);
  }
  for (const s of settlements) {
    if (s.status !== 'completed') continue;
    const c = toCents(s.amount);
    ensure(s.payer_id).settled += c;   // payer handed over money -> owes less
    ensure(s.payee_id).settled -= c;   // payee received money   -> is owed less
  }

  const result = {};
  for (const [id, v] of Object.entries(stats)) {
    result[id] = { ...v, net: v.paid - v.owed + v.settled };
  }
  return result;
}

function greedyMatch(entries) {
  const creditors = [];
  const debtors = [];
  for (const { id, net } of entries) {
    if (net > 0) creditors.push({ id, amt: net });
    else if (net < 0) debtors.push({ id, amt: -net });
  }
  const byAmount = (a, b) => b.amt - a.amt || a.id.localeCompare(b.id);
  const transfers = [];

  while (creditors.length && debtors.length) {
    creditors.sort(byAmount);
    debtors.sort(byAmount);
    const c = creditors[0];
    const d = debtors[0];
    const amt = Math.min(c.amt, d.amt);
    transfers.push({ from: d.id, to: c.id, cents: amt });
    c.amt -= amt;
    d.amt -= amt;
    if (c.amt === 0) creditors.shift();
    if (d.amt === 0) debtors.shift();
  }
  return transfers;
}

/**
 * Optimal debt simplification: finds the maximum number of disjoint zero-sum
 * subsets (for <= 12 active members) so total transfers are strictly minimal.
 * Falls back to greedy matching for larger groups.
 */
export function minimiseTransfers(balances) {
  const nonZero = Object.entries(balances)
    .map(([id, b]) => ({ id, net: b.net }))
    .filter((x) => x.net !== 0)
    .sort((a, b) => a.id.localeCompare(b.id));

  const n = nonZero.length;
  if (n === 0) return [];
  if (n > 12) return greedyMatch(nonZero);

  const totalMasks = 1 << n;
  const sum = new Int32Array(totalMasks);
  const dp = new Int8Array(totalMasks);
  const parent = new Int32Array(totalMasks);

  for (let mask = 1; mask < totalMasks; mask++) {
    const lsb = mask & -mask;
    const bit = 31 - Math.clz32(lsb);
    sum[mask] = sum[mask ^ lsb] + nonZero[bit].net;

    if (sum[mask] === 0) {
      dp[mask] = 1;
      parent[mask] = mask;
      for (let sub = (mask - 1) & mask; sub > 0; sub = (sub - 1) & mask) {
        if (sum[sub] === 0) {
          const rest = mask ^ sub;
          if (dp[rest] > 0 && 1 + dp[rest] > dp[mask]) {
            dp[mask] = 1 + dp[rest];
            parent[mask] = sub;
          }
        }
      }
    }
  }

  let cur = totalMasks - 1;
  if (dp[cur] <= 1) return greedyMatch(nonZero);

  const transfers = [];
  while (cur > 0) {
    const sub = parent[cur];
    const group = [];
    for (let i = 0; i < n; i++) {
      if (sub & (1 << i)) group.push(nonZero[i]);
    }
    transfers.push(...greedyMatch(group));
    cur ^= sub;
  }

  return transfers;
}