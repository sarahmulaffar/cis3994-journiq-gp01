import { useCallback, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { expenseApi, diagramApi } from '../services/api'
import usePolling from '../hooks/usePolling'
import useRealtimeRefresh from '../hooks/useRealtimeRefresh'
import { formatDate, formatMoney, todayInput } from '../utils/format'

const CATEGORIES = [
  ['food', '🍽️ Food'],
  ['transport', '🚌 Transport'],
  ['accommodation', '🏨 Stay'],
  ['activities', '🎟️ Activities'],
  ['shopping', '🛍️ Shopping'],
  ['other', '📦 Other'],
]

const categoryLabel = Object.fromEntries(CATEGORIES)

const inputClass =
  'w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100'

function ExpenseModal({ members, myMembershipId, onClose, onSave }) {
  const [form, setForm] = useState({
    description: '',
    amount: '',
    category: 'food',
    payer_id: myMembershipId,
    expense_date: todayInput(),
    split_type: 'equal',
  })

  const [selected, setSelected] = useState(
    () => new Set(members.map((m) => m.membership_id))
  )

  const [custom, setCustom] = useState({})
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const set = (f) => (e) =>
    setForm((s) => ({
      ...s,
      [f]: e.target.value,
    }))

  const total = Number(form.amount) || 0

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev)

      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }

      return next
    })

  const customTotal = members.reduce(
    (t, m) => t + (Number(custom[m.membership_id]) || 0),
    0
  )

  const remaining = Math.round((total - customTotal) * 100) / 100

  const perHead = selected.size ? total / selected.size : 0

  const submit = async (e) => {
    e.preventDefault()
    setError('')

    if (!form.description.trim()) {
      return setError('Add a short description.')
    }

    if (!(total > 0)) {
      return setError('Enter an amount greater than zero.')
    }

    const payload = {
      description: form.description,
      amount: total,
      category: form.category,
      payer_id: form.payer_id,
      expense_date: form.expense_date
        ? new Date(`${form.expense_date}T12:00:00`).toISOString()
        : undefined,
      split_type: form.split_type,
    }

    if (form.split_type === 'equal') {
      if (selected.size === 0) {
        return setError('Select at least one person to share the cost.')
      }

      payload.participants = [...selected]
    } else {
      if (remaining !== 0) {
        return setError(
          `Amounts must add up to ${formatMoney(total)} (${formatMoney(
            remaining
          )} left).`
        )
      }

      payload.splits = members
        .filter((m) => Number(custom[m.membership_id]) > 0)
        .map((m) => ({
          member_id: m.membership_id,
          amount: Number(custom[m.membership_id]),
        }))
    }

    try {
      setIsSaving(true)
      await onSave(payload)
    } catch (err) {
      setError(err.message)
      setIsSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form
        onSubmit={submit}
        className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <h3 className="font-serif text-xl font-semibold">
          Log an expense
        </h3>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <div>
          <label className="mb-1 block text-sm font-medium">
            What was it for?
          </label>

          <input
            className={inputClass}
            value={form.description}
            onChange={set('description')}
            maxLength={200}
            placeholder="Dinner at the beach restaurant"
            autoFocus
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium">
              Amount (LKR)
            </label>

            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              className={inputClass}
              value={form.amount}
              onChange={set('amount')}
              placeholder="0.00"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium">
              Date
            </label>

            <input
              type="date"
              className={inputClass}
              value={form.expense_date}
              onChange={set('expense_date')}
              max={todayInput()}
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium">
              Category
            </label>

            <select
              className={inputClass}
              value={form.category}
              onChange={set('category')}
            >
              {CATEGORIES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium">
              Paid by
            </label>

            <select
              className={inputClass}
              value={form.payer_id}
              onChange={set('payer_id')}
            >
              {members.map((m) => (
                <option key={m.membership_id} value={m.membership_id}>
                  {m.users?.full_name || m.users?.email}
                  {m.membership_id === myMembershipId ? ' (you)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-sm font-medium">
              Split
            </label>

            <div className="flex overflow-hidden rounded-lg border border-slate-300 text-xs">
              {[
                ['equal', 'Equally'],
                ['custom', 'Custom amounts'],
              ].map(([id, label]) => (
                <button
                  type="button"
                  key={id}
                  onClick={() =>
                    setForm((s) => ({
                      ...s,
                      split_type: id,
                    }))
                  }
                  className={`px-3 py-1.5 ${
                    form.split_type === id
                      ? 'bg-[#102d4e] text-white'
                      : 'bg-white text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {members.map((m) => (
              <li
                key={m.membership_id}
                className="flex items-center justify-between gap-3 px-4 py-2.5"
              >
                {form.split_type === 'equal' ? (
                  <>
                    <label className="flex cursor-pointer items-center gap-3 text-sm">
                      <input
                        type="checkbox"
                        checked={selected.has(m.membership_id)}
                        onChange={() => toggle(m.membership_id)}
                        className="h-4 w-4 accent-[#102d4e]"
                      />

                      {m.users?.full_name || m.users?.email}
                    </label>

                    <span className="text-xs text-slate-500">
                      {selected.has(m.membership_id)
                        ? formatMoney(perHead)
                        : '—'}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-sm">
                      {m.users?.full_name || m.users?.email}
                    </span>

                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0.00"
                      value={custom[m.membership_id] ?? ''}
                      onChange={(e) =>
                        setCustom((c) => ({
                          ...c,
                          [m.membership_id]: e.target.value,
                        }))
                      }
                      className="w-28 rounded-lg border border-slate-300 px-2 py-1.5 text-right text-sm"
                    />
                  </>
                )}
              </li>
            ))}
          </ul>

          {form.split_type === 'equal' ? (
            <p className="mt-2 text-xs text-slate-500">
              Any leftover cent is shared out so the total always matches
              exactly.
            </p>
          ) : (
            <p
              className={`mt-2 text-xs ${
                remaining === 0
                  ? 'text-emerald-700'
                  : 'text-amber-700'
              }`}
            >
              {remaining === 0
                ? 'Amounts add up ✓'
                : `${formatMoney(remaining)} still to allocate`}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={isSaving}
            className="rounded-xl bg-[#102d4e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60"
          >
            {isSaving ? 'Saving…' : 'Save expense'}
          </button>
        </div>
      </form>
    </div>
  )
}

function ExpensesPanel({
  tripId,
  members,
  myMembershipId,
  canManage,
}) {
  const { accessToken } = useAuth()

  const [expenses, setExpenses] = useState([])
  const [summary, setSummary] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [showModal, setShowModal] = useState(false)
  const [openId, setOpenId] = useState(null)

  const load = useCallback(async () => {
    try {
      const [exp, bal] = await Promise.all([
        expenseApi.list(accessToken, tripId),
        expenseApi.balances(accessToken, tripId),
      ])

      setExpenses(exp.data.expenses)
      setSummary(bal.data)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }, [accessToken, tripId])

  // Live updates through Supabase Realtime;
  // polling is only a slow safety net.
  const live = useRealtimeRefresh({
    tables: ['expenses', 'settlements'],
    tripId,
    accessToken,
    onChange: load,
  })

  usePolling(
    load,
    live ? 30000 : 10000,
    Boolean(accessToken)
  )

  const nameOf = useMemo(() => {
    const map = Object.fromEntries(
      members.map((m) => [
        m.membership_id,
        m.users?.full_name ||
          m.users?.email ||
          'Member',
      ])
    )

    for (const b of summary?.balances || []) {
      map[b.member_id] ||= b.name
    }

    return map
  }, [members, summary])

  const mine = summary?.balances.find(
    (b) => b.member_id === myMembershipId
  )

  const pending = (summary?.settlements || []).filter(
    (s) => s.status === 'pending'
  )

  const history = (summary?.settlements || []).filter(
    (s) => s.status === 'completed'
  )

  const run = async (fn) => {
    try {
      setError('')
      await fn()
      await load()
    } catch (err) {
      setError(err.message)
    }
  }

  const handleSave = async (payload) => {
    await expenseApi.create(
      accessToken,
      tripId,
      payload
    )

    setShowModal(false)
    load()
  }

  const handleDelete = (e) => {
    if (
      !window.confirm(
        `Delete “${e.description}”? Balances will be recalculated.`
      )
    ) {
      return
    }

    run(() =>
      expenseApi.remove(
        accessToken,
        tripId,
        e.expense_id
      )
    )
  }

  const recordPayment = (t) => {
    if (
      !window.confirm(
        `Record that you paid ${nameOf[t.to]} ${formatMoney(
          t.amount
        )}? They will be asked to confirm.`
      )
    ) {
      return
    }

    run(() =>
      expenseApi.recordPayment(
        accessToken,
        tripId,
        {
          payee_id: t.to,
          amount: t.amount,
        }
      )
    )
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Summary */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-xs uppercase tracking-wider text-slate-500">
            Total spent
          </p>

          <p className="mt-2 font-serif text-2xl font-semibold">
            {formatMoney(summary?.total_spent)}
          </p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-xs uppercase tracking-wider text-slate-500">
            You paid
          </p>

          <p className="mt-2 font-serif text-2xl font-semibold">
            {formatMoney(mine?.paid)}
          </p>
        </div>

        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-xs uppercase tracking-wider text-slate-500">
            Your balance
          </p>

          <p
            className={`mt-2 font-serif text-2xl font-semibold ${
              mine?.net > 0
                ? 'text-emerald-600'
                : mine?.net < 0
                ? 'text-red-600'
                : ''
            }`}
          >
            {mine?.net > 0 ? '+' : ''}
            {formatMoney(mine?.net)}
          </p>

          <p className="mt-1 text-xs text-slate-500">
            {mine?.net > 0
              ? 'You are owed'
              : mine?.net < 0
              ? 'You owe'
              : 'All settled up'}
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Settle up */}
        <section className="rounded-2xl bg-white p-6 shadow-sm">
          <h3 className="font-serif text-xl font-semibold">
            Settle up
          </h3>

          <p className="mt-1 text-xs text-slate-500">
            The fewest payments that clear every balance.
          </p>

          {isLoading && (
            <p className="mt-4 text-sm text-slate-500">
              Calculating…
            </p>
          )}

          {!isLoading &&
            summary?.suggested_settlements.length === 0 && (
              <p className="mt-6 rounded-xl bg-emerald-50 px-4 py-4 text-center text-sm text-emerald-700">
                🎉 Everyone is settled up.
              </p>
            )}

          <ul className="mt-4 space-y-3">
            {(summary?.suggested_settlements || []).map(
              (t) => (
                <li
                  key={`${t.from}-${t.to}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3"
                >
                  <p className="text-sm">
                    <span className="font-semibold">
                      {t.from === myMembershipId
                        ? 'You'
                        : t.from_name}
                    </span>{' '}
                    pay
                    {t.from === myMembershipId ? '' : 's'}{' '}
                    <span className="font-semibold">
                      {t.to === myMembershipId
                        ? 'you'
                        : t.to_name}
                    </span>

                    <span className="block font-serif text-base font-semibold text-[#102d4e]">
                      {formatMoney(t.amount)}
                    </span>
                  </p>

                  {t.from === myMembershipId && (
                    <button
                      onClick={() => recordPayment(t)}
                      className="shrink-0 rounded-lg bg-[#102d4e] px-3 py-2 text-xs font-semibold text-white hover:bg-[#1b466d]"
                    >
                      I paid
                    </button>
                  )}
                </li>
              )
            )}
          </ul>

          {pending.length > 0 && (
            <div className="mt-6 border-t border-slate-100 pt-5">
              <h4 className="text-sm font-semibold">
                Waiting for confirmation
              </h4>

              <ul className="mt-3 space-y-2">
                {pending.map((s) => (
                  <li
                    key={s.settlement_id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm"
                  >
                    <span>
                      {s.payer_id === myMembershipId
                        ? 'You'
                        : nameOf[s.payer_id]}{' '}
                      →{' '}
                      {s.payee_id === myMembershipId
                        ? 'you'
                        : nameOf[s.payee_id]}{' '}
                      <strong>
                        {formatMoney(s.amount)}
                      </strong>
                    </span>

                    <span className="flex gap-2">
                      {s.payee_id === myMembershipId && (
                        <button
                          onClick={() =>
                            run(() =>
                              expenseApi.updatePayment(
                                accessToken,
                                tripId,
                                s.settlement_id,
                                'completed'
                              )
                            )
                          }
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Received
                        </button>
                      )}

                      {(s.payee_id === myMembershipId ||
                        s.payer_id === myMembershipId) && (
                        <button
                          onClick={() =>
                            run(() =>
                              expenseApi.updatePayment(
                                accessToken,
                                tripId,
                                s.settlement_id,
                                'cancelled'
                              )
                            )
                          }
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600"
                        >
                          {s.payee_id === myMembershipId
                            ? 'Reject'
                            : 'Cancel'}
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {history.length > 0 && (
            <p className="mt-4 text-xs text-slate-500">
              {history.length} payment
              {history.length > 1 ? 's' : ''}{' '}
              already confirmed.
            </p>
          )}
        </section>

        {/* Balances */}
        <section className="rounded-2xl bg-white p-6 shadow-sm">
          <h3 className="font-serif text-xl font-semibold">
            Balances
          </h3>

          <ul className="mt-4 divide-y divide-slate-100">
            {(summary?.balances || [])
              .filter(
                (b) => b.active || b.net !== 0
              )
              .map((b) => (
                <li
                  key={b.member_id}
                  className="flex items-center justify-between py-3 text-sm"
                >
                  <div>
                    <p className="font-medium">
                      {b.member_id === myMembershipId
                        ? 'You'
                        : b.name}
                      {!b.active && ' (left)'}
                    </p>

                    <p className="text-xs text-slate-500">
                      Paid {formatMoney(b.paid)} · Share{' '}
                      {formatMoney(b.owed)}
                    </p>
                  </div>

                  <span
                    className={`font-semibold ${
                      b.net > 0
                        ? 'text-emerald-600'
                        : b.net < 0
                        ? 'text-red-600'
                        : 'text-slate-400'
                    }`}
                  >
                    {b.net > 0 ? '+' : ''}
                    {formatMoney(b.net)}
                  </span>
                </li>
              ))}
          </ul>
        </section>
      </div>

      {/* Expense list */}
      <section className="rounded-2xl bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h3 className="font-serif text-xl font-semibold">
            Expenses ({expenses.length})
          </h3>

          <button
            onClick={() => setShowModal(true)}
            className="rounded-xl bg-[#102d4e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b466d]"
          >
            + Log expense
          </button>
        </div>

        {!isLoading && expenses.length === 0 && (
          <p className="py-10 text-center text-sm text-slate-500">
            No expenses yet. Log the first one to start tracking.
          </p>
        )}

        <ul className="mt-4 divide-y divide-slate-100">
          {expenses.map((e) => (
            <li
              key={e.expense_id}
              className="py-4"
            >
              <div className="flex items-start justify-between gap-3">
                <button
                  onClick={() =>
                    setOpenId(
                      openId === e.expense_id
                        ? null
                        : e.expense_id
                    )
                  }
                  className="text-left"
                >
                  <p className="text-sm font-semibold">
                    {e.description}
                  </p>

                  <p className="mt-0.5 text-xs text-slate-500">
                    {categoryLabel[e.category] ||
                      categoryLabel.other}{' '}
                    · {formatDate(e.expense_date)} · paid by{' '}
                    {e.payer_id === myMembershipId
                      ? 'you'
                      : nameOf[e.payer_id] ||
                        'Former member'}
                  </p>
                </button>

                <div className="text-right">
                  <p className="font-serif text-base font-semibold">
                    {formatMoney(e.amount)}
                  </p>

                  {(canManage ||
                    e.payer_id === myMembershipId) && (
                    <button
                      onClick={() => handleDelete(e)}
                      className="text-[11px] font-semibold text-red-600 hover:underline"
                    >
                      Delete
                    </button>
                  )}

                  {/* Flag / dispute feature from create-trip-fixes */}
                  <button
                    onClick={async () => {
                      const reason = window.prompt(
                        'Why are you flagging this transaction?'
                      )

                      if (!reason?.trim()) return

                      try {
                        await diagramApi.flagExpense(
                          accessToken,
                          tripId,
                          e.expense_id,
                          { reason }
                        )

                        setError(
                          'Transaction flagged for admin review.'
                        )
                      } catch (err) {
                        setError(err.message)
                      }
                    }}
                    className="ml-3 text-[11px] font-semibold text-amber-700 hover:underline"
                  >
                    Flag / dispute
                  </button>
                </div>
              </div>

              {openId === e.expense_id && (
                <ul className="mt-3 space-y-1 rounded-xl bg-slate-50 px-4 py-3 text-xs">
                  {e.expense_splits.map((s) => (
                    <li
                      key={s.split_id}
                      className="flex justify-between"
                    >
                      <span>
                        {s.member_id === myMembershipId
                          ? 'You'
                          : nameOf[s.member_id] ||
                            'Former member'}
                      </span>

                      <span>
                        {formatMoney(s.share_amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </section>

      {showModal && (
        <ExpenseModal
          members={members}
          myMembershipId={myMembershipId}
          onClose={() => setShowModal(false)}
          onSave={handleSave}
        />
      )}
    </div>
  )
}

export default ExpensesPanel