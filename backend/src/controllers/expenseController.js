import { sendError, sendOk, isUuid } from '../utils/http.js';
import { canManage, getActiveMemberIds } from '../utils/tripAccess.js';
import {
  toCents, fromCents, splitEqually, validateCustomSplits,
  computeNetBalances, minimiseTransfers,
} from '../utils/settlement.js';
import { logAudit } from './diagramController.js';

const CATEGORIES = ['food', 'transport', 'accommodation', 'activities', 'shopping', 'other'];
const MAX_AMOUNT = 99999999.99;

// PostgREST says "Could not find the function ... in the schema cache" (code PGRST202)
// when the SQL function was never installed or the API cache has not been reloaded.
const isMissingFunction = (err) =>
  err?.code === 'PGRST202' ||
  err?.code === '42883' ||
  /could not find the function|schema cache/i.test(err?.message || '');

// Same result as the create_expense_with_splits() SQL function, done in two steps.
// If the splits fail, the expense row is removed again so no half-saved expense is left.
async function insertExpenseWithSplits(supabase, { tripId, payerId, amount, description, category, date, splits }) {
  const { data: row, error } = await supabase
    .from('expenses')
    .insert({
      trip_id: tripId,
      payer_id: payerId,
      amount,
      description,
      category,
      expense_date: date || new Date().toISOString(),
    })
    .select('expense_id')
    .single();

  if (error) return { error };

  const { error: splitError } = await supabase
    .from('expense_splits')
    .insert(splits.map((s) => ({
      expense_id: row.expense_id,
      member_id: s.member_id,
      share_amount: s.share_amount,
    })));

  if (splitError) {
    await supabase.from('expenses').delete().eq('expense_id', row.expense_id);
    return { error: splitError };
  }

  return { data: row.expense_id };
}

// GET /api/trips/:tripId/expenses
export const getExpenses = async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('expenses')
      .select('*, expense_splits(*)')
      .eq('trip_id', req.params.tripId)
      .order('expense_date', { ascending: false });

    if (error) return sendError(res, 400, error.message);

    return sendOk(res, 200, 'Expenses retrieved successfully.', {
      expenses: data || [],
    });
  } catch (err) {
    console.error('Get expenses error:', err.message);
    return sendError(res, 500, 'Failed to retrieve expenses.');
  }
};

// GET /api/trips/:tripId/expenses/:expenseId
export const getExpense = async (req, res) => {
  try {
    const { tripId, expenseId } = req.params;
    if (!isUuid(expenseId)) return sendError(res, 400, 'Invalid expense id.');

    const { data, error } = await req.supabase
      .from('expenses')
      .select('*, expense_splits(*)')
      .eq('trip_id', tripId)
      .eq('expense_id', expenseId)
      .maybeSingle();

    if (error) return sendError(res, 400, error.message);
    if (!data) return sendError(res, 404, 'Expense not found.');
    return sendOk(res, 200, 'Expense retrieved successfully.', { expense: data });
  } catch (err) {
    console.error('Get expense error:', err.message);
    return sendError(res, 500, 'Failed to retrieve expense.');
  }
};

/**
 * POST /api/trips/:tripId/expenses
 * body: {
 *   description, amount, category?, payer_id?, expense_date?,
 *   split_type: 'equal' | 'custom',
 *   participants: [membership_id]
 *   splits: [{ member_id, amount }]
 * }
 */
export const createExpense = async (req, res) => {
  try {
    const { tripId } = req.params;

    const {
      description,
      amount,
      category = 'other',
      payer_id,
      expense_date,
      split_type = 'equal',
      participants,
      splits,
    } = req.body;

    if (typeof description !== 'string' || !description.trim()) {
      return sendError(res, 400, 'Expense description is required.');
    }

    if (description.trim().length > 200) {
      return sendError(res, 400, 'Description is too long (max 200 characters).');
    }

    const numeric = Number(amount);

    if (!Number.isFinite(numeric) || numeric <= 0) {
      return sendError(res, 400, 'Amount must be greater than zero.');
    }

    if (numeric > MAX_AMOUNT) {
      return sendError(res, 400, 'Amount is too large.');
    }

    const totalCents = toCents(numeric);
    if (totalCents <= 0) {
      return sendError(res, 400, 'Amount must be at least one cent.');
    }

    if (!CATEGORIES.includes(category)) {
      return sendError(res, 400, 'Invalid expense category.');
    }

    if (!['equal', 'custom'].includes(split_type)) {
      return sendError(res, 400, 'Invalid split type.');
    }

    const payerId = payer_id || req.membership.membership_id;

    const active = await getActiveMemberIds(req.supabase, tripId);

    if (!active.has(payerId)) {
      return sendError(res, 400, 'Payer must be an active member of this trip.');
    }

    let date = null;

    if (expense_date) {
      const d = new Date(expense_date);

      if (Number.isNaN(d.getTime())) {
        return sendError(res, 400, 'Invalid expense date.');
      }

      date = d.toISOString();
    }

    // Build the splits in cents
    let shares;

    try {
      if (split_type === 'equal') {
        if (!Array.isArray(participants) || participants.length === 0) {
          return sendError(
            res,
            400,
            'Select at least one member to share this expense.'
          );
        }

        shares = splitEqually(totalCents, participants);
      } else {
        shares = validateCustomSplits(
          totalCents,
          (splits || []).map((s) => ({
            member_id: s.member_id,
            cents: toCents(s.amount),
          }))
        );
      }
    } catch (e) {
      return sendError(res, 400, e.message);
    }

    if (!shares.every((s) => active.has(s.member_id))) {
      return sendError(
        res,
        400,
        'Everyone sharing the expense must be an active member of this trip.'
      );
    }

    const splitRows = shares
      .filter((s) => s.cents > 0)
      .map((s) => ({
        member_id: s.member_id,
        share_amount: fromCents(s.cents),
      }));

    // Preferred: atomic insert (expense + splits) through the database function
    let { data: expenseId, error } = await req.supabase.rpc(
      'create_expense_with_splits',
      {
        p_trip_id: tripId,
        p_payer_id: payerId,
        p_amount: fromCents(totalCents),
        p_description: description.trim(),
        p_category: category,
        p_expense_date: date,
        p_splits: splitRows,
      }
    );

    // The function is not installed / not in the API cache yet: save it directly instead,
    // so logging an expense keeps working. (Run supabase/migrations/20261201_expense_function_fix.sql
    // to install the function.)
    if (error && isMissingFunction(error)) {
      console.warn('create_expense_with_splits() not found - using direct insert fallback.');
      ({ data: expenseId, error } = await insertExpenseWithSplits(req.supabase, {
        tripId,
        payerId,
        amount: fromCents(totalCents),
        description: description.trim(),
        category,
        date,
        splits: splitRows,
      }));
    }

    if (error) {
      console.error('Create expense error:', error.message);
      return sendError(res, 400, error.message);
    }

    const { data: expense, error: readError } = await req.supabase
      .from('expenses')
      .select('*, expense_splits(*)')
      .eq('expense_id', expenseId)
      .single();

    if (readError || !expense) {
      console.error('Created expense retrieval error:', readError?.message || 'Expense not found.');
      return sendError(res, 500, 'Expense was created but could not be retrieved.');
    }

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: 'expense',
      entityId: expenseId,
      action: 'expense_logged',
      details: {
        amount: numeric,
        category,
        payer_id: payerId,
      },
    });

    return sendOk(res, 201, 'Expense logged successfully.', { expense });
  } catch (err) {
    console.error('Create expense error:', err.message);
    return sendError(res, 500, 'Failed to log expense.');
  }
};

// PUT / PATCH /api/trips/:tripId/expenses/:expenseId
export const updateExpense = async (req, res) => {
  try {
    const { tripId, expenseId } = req.params;

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return sendError(res, 400, 'Expense update data is required.');
    }

    if (!isUuid(expenseId)) {
      return sendError(res, 400, 'Invalid expense id.');
    }

    const { data: existing, error: findError } = await req.supabase
      .from('expenses')
      .select('expense_id, payer_id, amount, description, category, expense_date, expense_splits(member_id, share_amount)')
      .eq('expense_id', expenseId)
      .eq('trip_id', tripId)
      .maybeSingle();

    if (findError) return sendError(res, 400, findError.message);
    if (!existing) return sendError(res, 404, 'Expense not found.');

    const isPayer = existing.payer_id === req.membership.membership_id;
    if (!canManage(req.membership) && !isPayer) {
      return sendError(
        res,
        403,
        'Only owners, editors or the person who paid can update this expense.'
      );
    }

    const {
      description: rawDescription = existing.description,
      amount: rawAmount = existing.amount,
      category = existing.category || 'other',
      payer_id = existing.payer_id,
      expense_date,
      split_type,
      participants,
      splits,
    } = req.body;

    if (typeof rawDescription !== 'string' || !rawDescription.trim()) {
      return sendError(res, 400, 'Expense description is required.');
    }
    if (rawDescription.trim().length > 200) {
      return sendError(res, 400, 'Description is too long (max 200 characters).');
    }

    const numeric = Number(rawAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      return sendError(res, 400, 'Amount must be greater than zero.');
    }
    if (numeric > MAX_AMOUNT) {
      return sendError(res, 400, 'Amount is too large.');
    }

    const totalCents = toCents(numeric);
    if (totalCents <= 0) {
      return sendError(res, 400, 'Amount must be at least one cent.');
    }
    if (!CATEGORIES.includes(category)) {
      return sendError(res, 400, 'Invalid expense category.');
    }
    if (split_type !== undefined && !['equal', 'custom'].includes(split_type)) {
      return sendError(res, 400, 'Invalid split type.');
    }

    const active = await getActiveMemberIds(req.supabase, tripId);
    if (!active.has(payer_id) && payer_id !== existing.payer_id) {
      return sendError(res, 400, 'Payer must be an active member of this trip.');
    }

    let date = existing.expense_date;
    if (expense_date !== undefined) {
      if (expense_date === null || expense_date === '') {
        date = null;
      } else {
        const parsedDate = new Date(expense_date);
        if (Number.isNaN(parsedDate.getTime())) {
          return sendError(res, 400, 'Invalid expense date.');
        }
        date = parsedDate.toISOString();
      }
    }

    const hasSplitChanges =
      split_type !== undefined ||
      participants !== undefined ||
      splits !== undefined;
    let shares;

    try {
      if (!hasSplitChanges) {
        shares = validateCustomSplits(
          totalCents,
          (existing.expense_splits || []).map((share) => ({
            member_id: share.member_id,
            cents: toCents(share.share_amount),
          }))
        );
      } else if (split_type === 'custom' || (split_type === undefined && splits !== undefined)) {
        shares = validateCustomSplits(
          totalCents,
          (splits || []).map((share) => ({
            member_id: share.member_id,
            cents: toCents(share.amount),
          }))
        );
      } else if (
        (split_type === undefined || split_type === 'equal') &&
        Array.isArray(participants) &&
        participants.length > 0
      ) {
        shares = splitEqually(totalCents, participants);
      } else {
        return sendError(res, 400, 'Provide participants or custom splits.');
      }
    } catch (error) {
      return sendError(res, 400, error.message);
    }

    const previousMembers = new Set(
      (existing.expense_splits || []).map((share) => share.member_id)
    );
    if (
      !shares.every(
        (share) =>
          active.has(share.member_id) ||
          (!hasSplitChanges && previousMembers.has(share.member_id))
      )
    ) {
      return sendError(
        res,
        400,
        'Everyone sharing the expense must be an active member of this trip.'
      );
    }

    const { data: updatedId, error } = await req.supabase.rpc(
      'update_expense_with_splits',
      {
        p_expense_id: expenseId,
        p_trip_id: tripId,
        p_payer_id: payer_id,
        p_amount: fromCents(totalCents),
        p_description: rawDescription.trim(),
        p_category: category,
        p_expense_date: date,
        p_splits: shares
          .filter((share) => share.cents > 0)
          .map((share) => ({
            member_id: share.member_id,
            share_amount: fromCents(share.cents),
          })),
      }
    );

    if (error) return sendError(res, 400, error.message);

    const { data: expense, error: readError } = await req.supabase
      .from('expenses')
      .select('*, expense_splits(*)')
      .eq('expense_id', updatedId)
      .single();

    if (readError || !expense) {
      console.error('Updated expense retrieval error:', readError?.message || 'Expense not found.');
      return sendError(res, 500, 'Expense was updated but could not be retrieved.');
    }

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: 'expense',
      entityId: expenseId,
      action: 'expense_updated',
      details: {
        amount: numeric,
        category,
        payer_id,
      },
    });

    return sendOk(res, 200, 'Expense updated successfully.', { expense });
  } catch (err) {
    console.error('Update expense error:', err.message);
    return sendError(res, 500, 'Failed to update expense.');
  }
};

// DELETE /api/trips/:tripId/expenses/:expenseId
// (owner/editor or whoever paid)
export const deleteExpense = async (req, res) => {
  try {
    const { tripId, expenseId } = req.params;

    if (!isUuid(expenseId)) {
      return sendError(res, 400, 'Invalid expense id.');
    }

    const { data: expense, error: findError } = await req.supabase
      .from('expenses')
      .select('expense_id, payer_id')
      .eq('expense_id', expenseId)
      .eq('trip_id', tripId)
      .maybeSingle();

    if (findError) {
      return sendError(res, 400, findError.message);
    }

    if (!expense) {
      return sendError(res, 404, 'Expense not found.');
    }

    const isPayer =
      expense.payer_id === req.membership.membership_id;

    if (!canManage(req.membership) && !isPayer) {
      return sendError(
        res,
        403,
        'Only owners, editors or the person who paid can delete this expense.'
      );
    }

    const { error } = await req.supabase
      .from('expenses')
      .delete()
      .eq('expense_id', expenseId);

    if (error) {
      return sendError(res, 400, error.message);
    }

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: 'expense',
      entityId: expenseId,
      action: 'expense_deleted',
    });

    return sendOk(res, 200, 'Expense deleted successfully.');
  } catch (err) {
    console.error('Delete expense error:', err.message);
    return sendError(res, 500, 'Failed to delete expense.');
  }
};

// GET /api/trips/:tripId/balances
// -> live balances + optimal settlement plan
export const getBalances = async (req, res) => {
  try {
    const { tripId } = req.params;
    const supabase = req.supabase;

    const [membersRes, expensesRes, settlementsRes] = await Promise.all([
      supabase
        .from('trip_members')
        .select('membership_id, user_id, left_at, users(full_name)')
        .eq('trip_id', tripId),

      supabase
        .from('expenses')
        .select('payer_id, amount, expense_splits(member_id, share_amount)')
        .eq('trip_id', tripId),

      supabase
        .from('settlements')
        .select('*')
        .eq('trip_id', tripId)
        .order('created_at', { ascending: false }),
    ]);

    const failed =
      membersRes.error ||
      expensesRes.error ||
      settlementsRes.error;

    if (failed) {
      return sendError(res, 400, failed.message);
    }

    const members = membersRes.data || [];
    const expenses = expensesRes.data || [];
    const settlements = settlementsRes.data || [];

    const balances = computeNetBalances({
      memberIds: members.map((m) => m.membership_id),
      expenses,
      settlements,
    });

    const transfers = minimiseTransfers(balances);

    const nameOf = Object.fromEntries(
      members.map((m) => [
        m.membership_id,
        m.users?.full_name || 'Member',
      ])
    );

    const activeOf = Object.fromEntries(
      members.map((m) => [
        m.membership_id,
        !m.left_at,
      ])
    );

    const totalCents = expenses.reduce(
      (t, e) => t + toCents(e.amount),
      0
    );

    return sendOk(res, 200, 'Balances calculated successfully.', {
      total_spent: fromCents(totalCents),

      balances: Object.entries(balances).map(([id, b]) => ({
        member_id: id,
        name: nameOf[id] || 'Member',
        active: activeOf[id] ?? false,
        paid: fromCents(b.paid),
        owed: fromCents(b.owed),
        settled: fromCents(b.settled),
        net: fromCents(b.net),
      })),

      suggested_settlements: transfers.map((t) => ({
        from: t.from,
        from_name: nameOf[t.from],
        to: t.to,
        to_name: nameOf[t.to],
        amount: fromCents(t.cents),
      })),

      settlements,
    });
  } catch (err) {
    console.error('Get balances error:', err.message);
    return sendError(res, 500, 'Failed to calculate balances.');
  }
};

// GET /api/trips/:tripId/settlements/optimal
export const getOptimalSettlements = async (req, res) => {
  try {
    const { tripId } = req.params;
    const supabase = req.supabase;

    const [membersRes, expensesRes, settlementsRes] = await Promise.all([
      supabase
        .from('trip_members')
        .select('membership_id, left_at, users(full_name)')
        .eq('trip_id', tripId),
      supabase
        .from('expenses')
        .select('payer_id, amount, expense_splits(member_id, share_amount)')
        .eq('trip_id', tripId),
      supabase
        .from('settlements')
        .select('*')
        .eq('trip_id', tripId),
    ]);

    const failed = membersRes.error || expensesRes.error || settlementsRes.error;
    if (failed) return sendError(res, 400, failed.message);

    const members = membersRes.data || [];
    const expenses = expensesRes.data || [];
    const settlements = settlementsRes.data || [];

    const balances = computeNetBalances({
      memberIds: members.map((m) => m.membership_id),
      expenses,
      settlements,
    });

    const transfers = minimiseTransfers(balances);
    const nameOf = Object.fromEntries(
      members.map((m) => [m.membership_id, m.users?.full_name || 'Member'])
    );

    const debtorsCount = Object.values(balances).filter((b) => b.net < 0).length;
    const creditorsCount = Object.values(balances).filter((b) => b.net > 0).length;
    const unoptimizedCount = debtorsCount * creditorsCount;

    return sendOk(res, 200, 'Optimal debt settlement plan calculated.', {
      trip_id: tripId,
      algorithm: 'exact-zero-sum-partitioning',
      summary: {
        active_debtors: debtorsCount,
        active_creditors: creditorsCount,
        unoptimized_transactions: unoptimizedCount,
        optimal_transactions: transfers.length,
        transactions_saved: Math.max(0, unoptimizedCount - transfers.length),
      },
      suggested_settlements: transfers.map((t) => ({
        from: t.from,
        from_name: nameOf[t.from] || 'Member',
        to: t.to,
        to_name: nameOf[t.to] || 'Member',
        amount: fromCents(t.cents),
      })),
    });
  } catch (err) {
    console.error('Get optimal settlements error:', err.message);
    return sendError(res, 500, 'Failed to calculate optimal settlements.');
  }
};

// POST /api/trips/:tripId/settlements
// body: { payee_id, amount } (payer = the caller)
export const createSettlement = async (req, res) => {
  try {
    const { tripId } = req.params;
    const { payee_id, amount } = req.body;
    const payerId = req.membership.membership_id;

    const numeric = Number(amount);

    if (!Number.isFinite(numeric) || numeric <= 0) {
      return sendError(res, 400, 'Amount must be greater than zero.');
    }

    if (numeric > MAX_AMOUNT) {
      return sendError(res, 400, 'Amount is too large.');
    }

    if (!payee_id || payee_id === payerId) {
      return sendError(res, 400, 'Choose someone else to pay.');
    }

    const active = await getActiveMemberIds(req.supabase, tripId);

    if (!active.has(payee_id)) {
      return sendError(
        res,
        400,
        'Payee must be an active member of this trip.'
      );
    }

    const { data, error } = await req.supabase
      .from('settlements')
      .insert({
        trip_id: tripId,
        payer_id: payerId,
        payee_id,
        amount: fromCents(toCents(numeric)),
      })
      .select()
      .single();

    if (error) {
      return sendError(res, 400, error.message);
    }

    return sendOk(
      res,
      201,
      'Payment recorded. Waiting for the receiver to confirm.',
      { settlement: data }
    );
  } catch (err) {
    console.error('Create settlement error:', err.message);
    return sendError(res, 500, 'Failed to record payment.');
  }
};

// PATCH /api/trips/:tripId/settlements/:settlementId
// body: { status: 'completed' | 'cancelled' }
// completed -> only the receiver may confirm.
// cancelled -> payer or receiver.
export const updateSettlement = async (req, res) => {
  try {
    const { tripId, settlementId } = req.params;
    const { status } = req.body;

    if (!isUuid(settlementId)) {
      return sendError(res, 400, 'Invalid settlement id.');
    }

    if (!['completed', 'cancelled'].includes(status)) {
      return sendError(res, 400, 'Invalid status.');
    }

    const { data: s, error: findError } = await req.supabase
      .from('settlements')
      .select('*')
      .eq('settlement_id', settlementId)
      .eq('trip_id', tripId)
      .maybeSingle();

    if (findError) {
      return sendError(res, 400, findError.message);
    }

    if (!s) {
      return sendError(res, 404, 'Settlement not found.');
    }

    if (s.status !== 'pending') {
      return sendError(
        res,
        409,
        `This payment is already ${s.status}.`
      );
    }

    const me = req.membership.membership_id;

    if (status === 'completed' && s.payee_id !== me) {
      return sendError(
        res,
        403,
        'Only the person who received the money can confirm it.'
      );
    }

    if (
      status === 'cancelled' &&
      s.payee_id !== me &&
      s.payer_id !== me
    ) {
      return sendError(
        res,
        403,
        'Only the payer or receiver can cancel this payment.'
      );
    }

    const { data, error } = await req.supabase
      .from('settlements')
      .update({
        status,
        settled_at:
          status === 'completed'
            ? new Date().toISOString()
            : null,
      })
      .eq('settlement_id', settlementId)
      .eq('status', 'pending')
      .select()
      .maybeSingle();

    if (error) {
      return sendError(res, 400, error.message);
    }

    if (!data) {
      return sendError(res, 409, 'This payment was already updated.');
    }

    return sendOk(res, 200, `Payment ${status}.`, {
      settlement: data,
    });
  } catch (err) {
    console.error('Update settlement error:', err.message);
    return sendError(res, 500, 'Failed to update payment.');
  }
};