import AdminUsage from '../components/AdminUsage'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { adminApi } from '../services/api'
import journiqLogo from '../assets/journiq-logo.jpeg'

const card = 'rounded-2xl bg-white p-6 shadow-sm'

function Admin() {
  const { accessToken } = useAuth()
  const [data, setData] = useState({ trips: [], reports: [], logs: [], expenses: [], flags: [], taskLogs: [], users: [], analytics: null, byTrip: [], byCategory: [], taskStats: { overall: null, trips: [] } })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const [reloadKey, setReloadKey] = useState(0)
  const load = () => setReloadKey((k) => k + 1)

  useEffect(() => {
    let alive = true
    Promise.all([
      adminApi.trips(accessToken),
      adminApi.reports(accessToken),
      adminApi.activity(accessToken, 100),
      adminApi.expenses(accessToken),
      adminApi.taskStats(accessToken),
      adminApi.activity(accessToken, 50, 'task'),
      adminApi.users(accessToken),
      adminApi.analytics(accessToken),
    ])
      .then(([trips, reports, activity, expenses, taskStats, taskLogs, users, analytics]) => {
        if (!alive) return
        setData({
          trips: trips.data.trips || [],
          reports: reports.data.reports || [],
          logs: activity.data.logs || [],
          expenses: expenses.data.expenses || [],
          flags: expenses.data.flags || [],
          taskLogs: taskLogs.data.logs || [],
          users: users.data.users || [],
          analytics: analytics.data || null,
          byTrip: expenses.data.summary_by_trip || [],
          byCategory: expenses.data.summary_by_category || [],
          totalAmount: expenses.data.total_amount || 0,
          taskStats: { overall: taskStats.data.overall || null, trips: taskStats.data.trips || [] },
        })
        setError('')
      })
      .catch((err) => { if (alive) setError(err.message) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [accessToken, reloadKey])

  const activeTrips = data.trips.filter((t) => t.status === 'active')
  const pendingReports = data.reports.filter((r) => r.status === 'pending')
  const pendingFlags = data.flags.filter((f) => f.status === 'pending')

  const [userSearch, setUserSearch] = useState('')
  const [userError, setUserError] = useState('')
  const setStatus = async (u, status) => {
    const verb = status === 'active' ? 'reactivate' : status === 'suspended' ? 'suspend' : 'deactivate'
    if (!window.confirm(`Do you want to ${verb} ${u.full_name || u.email}?`)) return
    try {
      setUserError('')
      await adminApi.setUserStatus(accessToken, u.user_id, status)
      load()
    } catch (err) {
      setUserError(err.message)
    }
  }
  const shownUsers = data.users.filter((u) => {
    const t = userSearch.trim().toLowerCase()
    return !t || [u.full_name, u.email, u.username].some((v) => String(v || '').toLowerCase().includes(t))
  })
  const an = data.analytics
  const maxSignup = Math.max(1, ...(an?.signups_last_14_days || []).map((d) => d.count))

  const reviewReport = async (id, status) => {
    await adminApi.reviewReport(accessToken, id, status)
    load()
  }
  const reviewFlag = async (id, status) => {
    await adminApi.reviewExpenseFlag(accessToken, id, status)
    load()
  }

  return (
    <div className="min-h-screen bg-[#f3f7fb] text-[#173653]">
      <aside className="fixed left-0 top-0 hidden h-screen w-64 flex-col bg-[#102d4e] p-7 text-white md:flex">
        <img src={journiqLogo} alt="Journiq" className="mx-auto h-20 w-20 rounded-full bg-white object-contain p-1" />
        <p className="mt-3 text-center text-xs tracking-[0.2em] text-sky-200">ADMIN PANEL</p>
        <nav className="mt-10 space-y-2">
          <Link to="/dashboard" className="block rounded-xl px-4 py-3 text-sky-100 hover:bg-white/10">← Dashboard</Link>
          <Link to="/trips" className="block rounded-xl px-4 py-3 text-sky-100 hover:bg-white/10">✈ My Trips</Link>
        </nav>
      </aside>

      <main className="md:ml-64">
        <header className="border-b border-slate-200 bg-white px-6 py-5 md:px-10">
          <h1 className="font-serif text-2xl font-semibold">Admin — Journiq moderation</h1>
          <p className="mt-1 text-xs text-slate-500">Users, analytics, active trips, reported trips, task completion, activity logs and expense review</p>
        </header>

        <div className="space-y-6 p-5 md:p-10">
          {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
          {loading && <p className="text-sm text-slate-500">Loading admin data…</p>}

          <AdminUsage />

          <section className="grid gap-4 sm:grid-cols-4">
            {[
              ['Active trips', activeTrips.length],
              ['Reported trips', pendingReports.length],
              ['Flagged expenses', pendingFlags.length],
              ['Total recorded spend', `LKR ${Number(data.totalAmount || 0).toFixed(2)}`],
            ].map(([label, value]) => <div key={label} className={card}><p className="text-xs uppercase tracking-wider text-slate-500">{label}</p><p className="mt-2 font-serif text-2xl font-semibold">{value}</p></div>)}
          </section>

          {an && (
            <section className={card}>
              <h2 className="font-serif text-xl font-semibold">Platform analytics</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ['Registered users', an.users.total, `${an.users.new_last_7_days} new in 7 days`],
                  ['Active accounts', an.users.active, `${an.users.suspended} suspended · ${an.users.deactivated} deactivated`],
                  ['Trips', an.trips.total, `${an.trips.ongoing} ongoing · ${an.trips.upcoming} upcoming`],
                  ['Tasks done', `${an.tasks.completed}/${an.tasks.total}`, `${an.expenses.total} expenses logged`],
                ].map(([label, value, sub]) => (
                  <div key={label} className="rounded-xl bg-slate-50 p-4">
                    <p className="text-xs uppercase tracking-wider text-slate-500">{label}</p>
                    <p className="mt-1 font-serif text-2xl font-semibold">{value}</p>
                    <p className="mt-1 text-xs text-slate-500">{sub}</p>
                  </div>
                ))}
              </div>
              <p className="mt-6 text-xs uppercase tracking-wider text-slate-500">New sign-ups, last 14 days</p>
              <div className="mt-2 flex h-24 items-end gap-1.5">
                {an.signups_last_14_days.map((d) => (
                  <div key={d.date} className="flex flex-1 flex-col items-center justify-end" title={`${d.date}: ${d.count}`}>
                    <div className="w-full rounded-t bg-sky-500" style={{ height: `${Math.max(4, (d.count / maxSignup) * 100)}%`, opacity: d.count ? 1 : 0.25 }} />
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-xl font-semibold">Manage users</h2>
              <input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name, email or username"
                className="w-full rounded-xl border border-slate-300 px-4 py-2 text-sm outline-none focus:border-sky-500 sm:w-72"
              />
            </div>
            {userError && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{userError}</p>}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500"><tr><th className="py-3">User</th><th>Username</th><th>Trips</th><th>Joined</th><th>Status</th><th className="text-right">Actions</th></tr></thead>
                <tbody>
                  {shownUsers.map((u) => (
                    <tr key={u.user_id} className="border-b border-slate-100">
                      <td className="py-3"><p className="font-medium">{u.full_name}{u.is_admin ? ' (admin)' : ''}</p><p className="text-xs text-slate-500">{u.email}</p></td>
                      <td>{u.username || '—'}</td>
                      <td>{u.trip_count}</td>
                      <td>{u.created_at ? new Date(u.created_at).toLocaleDateString() : '—'}</td>
                      <td><span className={`rounded-full px-2.5 py-1 text-xs capitalize ${u.account_status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{u.account_status}</span></td>
                      <td className="space-x-2 text-right">
                        {u.account_status !== 'active' && <button onClick={() => setStatus(u, 'active')} className="rounded-lg bg-[#102d4e] px-3 py-1.5 text-xs font-semibold text-white">Reactivate</button>}
                        {u.account_status === 'active' && <button onClick={() => setStatus(u, 'suspended')} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold">Suspend</button>}
                        {u.account_status !== 'deactivated' && <button onClick={() => setStatus(u, 'deactivated')} className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-600">Deactivate</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shownUsers.length === 0 && <p className="py-6 text-sm text-slate-500">No users match.</p>}
            </div>
          </section>

          <section className={card}>
            <h2 className="font-serif text-xl font-semibold">View active trips</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500"><tr><th className="py-3">Trip</th><th>Destination</th><th>Dates</th><th>Members</th><th>Status</th></tr></thead>
                <tbody>{activeTrips.map((t) => <tr key={t.trip_id} className="border-b border-slate-100"><td className="py-3 font-medium">{t.title}</td><td>{t.destination}</td><td>{t.start_date || '—'} → {t.end_date || '—'}</td><td>{t.active_members}</td><td><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs text-emerald-700">Active</span></td></tr>)}</tbody>
              </table>
              {activeTrips.length === 0 && <p className="py-6 text-sm text-slate-500">No active trips.</p>}
            </div>
          </section>

          <section className={card}>
            <h2 className="font-serif text-xl font-semibold">Moderate reported trips</h2>
            <div className="mt-4 space-y-3">
              {pendingReports.map((r) => <div key={r.report_id} className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap justify-between gap-3"><div><p className="font-semibold">{r.trips?.title || 'Trip'} — {r.reason}</p><p className="mt-1 text-xs text-slate-500">{r.trips?.destination || ''} · {r.details || 'No additional details'}</p></div><div className="flex gap-2"><button onClick={() => reviewReport(r.report_id, 'resolved')} className="rounded-lg bg-[#102d4e] px-3 py-2 text-xs font-semibold text-white">Resolve</button><button onClick={() => reviewReport(r.report_id, 'dismissed')} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">Dismiss</button></div></div></div>)}
              {pendingReports.length === 0 && <p className="text-sm text-slate-500">No pending trip reports.</p>}
            </div>
          </section>

          <section className={card}>
            <h2 className="font-serif text-xl font-semibold">Access expense summaries</h2>
            <p className="mt-1 text-xs text-slate-500">Spend per trip and per category across the platform.</p>
            <div className="mt-4 grid gap-6 lg:grid-cols-2">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[320px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500"><tr><th className="py-2">Trip</th><th>Expenses</th><th className="text-right">Total (LKR)</th></tr></thead>
                  <tbody>{data.byTrip.map((t) => <tr key={t.trip_id} className="border-b border-slate-100"><td className="py-2 font-medium">{t.title}</td><td>{t.count}</td><td className="text-right">{Number(t.total).toFixed(2)}</td></tr>)}</tbody>
                </table>
                {data.byTrip.length === 0 && <p className="py-4 text-sm text-slate-500">No expenses recorded yet.</p>}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[280px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500"><tr><th className="py-2">Category</th><th>Expenses</th><th className="text-right">Total (LKR)</th></tr></thead>
                  <tbody>{data.byCategory.map((c) => <tr key={c.category} className="border-b border-slate-100"><td className="py-2 font-medium capitalize">{c.category}</td><td>{c.count}</td><td className="text-right">{Number(c.total).toFixed(2)}</td></tr>)}</tbody>
                </table>
                {data.byCategory.length === 0 && <p className="py-4 text-sm text-slate-500">No expenses recorded yet.</p>}
              </div>
            </div>
          </section>

          <section className={card}>
            <h2 className="font-serif text-xl font-semibold">Review flagged / disputed transactions</h2>
            <div className="mt-4 space-y-3">
              {pendingFlags.map((f) => <div key={f.flag_id} className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap justify-between gap-3"><div><p className="font-semibold">{f.expenses?.description || 'Expense'} — {f.reason}</p><p className="mt-1 text-xs text-slate-500">Amount: LKR {Number(f.expenses?.amount || 0).toFixed(2)} · {f.details || 'No additional details'}</p></div><div className="flex gap-2"><button onClick={() => reviewFlag(f.flag_id, 'reviewed')} className="rounded-lg bg-[#102d4e] px-3 py-2 text-xs font-semibold text-white">Review</button><button onClick={() => reviewFlag(f.flag_id, 'dismissed')} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold">Dismiss</button></div></div></div>)}
              {pendingFlags.length === 0 && <p className="text-sm text-slate-500">No pending flagged transactions.</p>}
            </div>
          </section>

          <section className={card}>
            <h2 className="font-serif text-xl font-semibold">Monitor task completion rates</h2>
            {data.taskStats.overall && (
              <p className="mt-1 text-xs text-slate-500">
                Overall: {data.taskStats.overall.completed} of {data.taskStats.overall.total} tasks completed ({data.taskStats.overall.completion_rate}%)
              </p>
            )}
            <div className="mt-4 space-y-4">
              {data.taskStats.trips.map((t) => (
                <div key={t.trip_id}>
                  <div className="flex justify-between text-sm">
                    <span className="font-medium">{t.title}</span>
                    <span className="text-slate-500">{t.completed}/{t.total} done · {t.completion_rate}%</span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${t.completion_rate}%` }} />
                  </div>
                </div>
              ))}
              {data.taskStats.trips.length === 0 && <p className="text-sm text-slate-500">No tasks have been created yet.</p>}
            </div>
          </section>

          <section className={card}>
            <h2 className="font-serif text-xl font-semibold">Access task audit logs</h2>
            <p className="mt-1 text-xs text-slate-500">Who created, changed or deleted tasks, newest first.</p>
            <ul className="mt-4 divide-y divide-slate-100">
              {data.taskLogs.slice(0, 20).map((log) => <li key={log.log_id} className="py-3"><p className="text-sm font-medium">{String(log.action).replace(/_/g, ' ')}</p><p className="mt-1 text-xs text-slate-500">{log.trips?.title || 'Trip'} · {log.users?.full_name || 'User'} · {new Date(log.created_at).toLocaleString()}</p></li>)}
              {data.taskLogs.length === 0 && <li className="py-4 text-sm text-slate-500">No task activity yet.</li>}
            </ul>
          </section>

          <section className={card}>
            <h2 className="font-serif text-xl font-semibold">Activity / audit logs</h2>
            <ul className="mt-4 divide-y divide-slate-100">
              {data.logs.slice(0, 20).map((log) => <li key={log.log_id} className="py-3"><p className="text-sm font-medium">{log.action}</p><p className="mt-1 text-xs text-slate-500">{log.trips?.title || 'System'} · {log.users?.full_name || 'User'} · {new Date(log.created_at).toLocaleString()}</p></li>)}
              {data.logs.length === 0 && <li className="py-4 text-sm text-slate-500">No activity logs yet.</li>}
            </ul>
          </section>
        </div>
      </main>
    </div>
  )
}

export default Admin
