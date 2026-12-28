import { useCallback, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { adminApi } from '../services/api'
import usePolling from '../hooks/usePolling'
import { formatFileSize } from '../utils/files'

const card = 'rounded-2xl bg-white p-6 shadow-sm'
const SERIES = [['active', 'Active users', 'bg-[#1d5fd1]'], ['messages', 'Chat messages', 'bg-emerald-500'], ['signups', 'New sign-ups', 'bg-amber-500'], ['trips', 'New trips', 'bg-violet-500']]

function AdminUsage() {
  const { accessToken } = useAuth()
  const [usage, setUsage] = useState(null)
  const [health, setHealth] = useState(null)
  const [error, setError] = useState('')
  const [series, setSeries] = useState('active')

  const load = useCallback(async () => {
    try {
      const [u, h] = await Promise.all([adminApi.usage(accessToken), adminApi.health(accessToken)])
      setUsage(u.data.usage)
      setHealth(h.data)
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }, [accessToken])
  usePolling(load, 60000)

  if (error) return <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!usage) return <p className="text-sm text-slate-500">Loading usage statistics…</p>

  const t = usage.totals
  const stats = [
    ['Registered users', t.users], ['Active (7 days)', t.active_7d], ['Active (30 days)', t.active_30d], ['Trips', t.trips],
    ['Tasks', t.tasks], ['Expenses', t.expenses], ['Chat messages', t.messages], ['Documents', t.documents],
    ['Photos and videos', t.media], ['Storage used', formatFileSize(Number(t.storage_bytes))],
  ]
  const max = Math.max(1, ...usage.daily.map((d) => d[series]))
  const bar = SERIES.find((s) => s[0] === series)[2]

  return (
    <div className="space-y-6">
      <section className={card}>
        <h2 className="font-serif text-xl font-semibold">Platform usage</h2>
        <p className="text-xs text-slate-500">Counts only. Message and file contents are never shown here. "Active" means the user sent a message, uploaded a file or performed a logged action.</p>
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
          {stats.map(([label, value]) => (
            <p key={label} className="rounded-xl bg-blue-50 p-3 text-center"><span className="block text-xl font-bold">{value}</span><span className="text-xs">{label}</span></p>
          ))}
        </div>
      </section>

      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-xl font-semibold">Last 14 days</h2>
          <div className="flex flex-wrap gap-2">
            {SERIES.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={series === key} onClick={() => setSeries(key)} className={`rounded-full px-3 py-1 text-xs font-semibold ${series === key ? 'bg-[#102d4e] text-white' : 'bg-slate-100'}`}>{label}</button>
            ))}
          </div>
        </div>
        <div className="mt-4 flex h-40 items-end gap-1" role="img" aria-label={`${SERIES.find((s) => s[0] === series)[1]} per day`}>
          {usage.daily.map((d) => (
            <div key={d.day} className="flex h-full flex-1 flex-col items-center justify-end" title={`${d.day}: ${d[series]}`}>
              <span className="text-[10px]">{d[series]}</span>
              <div className={`w-full rounded-t ${bar}`} style={{ height: `${(d[series] / max) * 100}%`, minHeight: d[series] ? 4 : 1 }} />
              <span className="mt-1 text-[9px] text-slate-500">{d.day.slice(8)}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className={card}>
          <h2 className="font-serif text-xl font-semibold">What users did (30 days)</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {usage.actions.map((a) => <li key={a.action} className="flex justify-between border-b border-slate-100 pb-1"><span>{a.action.replaceAll('_', ' ')}</span><strong>{a.count}</strong></li>)}
            {usage.actions.length === 0 && <li className="text-slate-500">No logged actions yet.</li>}
          </ul>
        </section>
        <section className={card}>
          <h2 className="font-serif text-xl font-semibold">System health</h2>
          {health && (
            <ul className="mt-3 space-y-2 text-sm">
              <li className="flex justify-between"><span>🟢 API server</span><span>up {Math.floor(health.api.uptime_seconds / 60)} min · Node {health.api.node}</span></li>
              {health.checks.map((c) => <li key={c.name} className="flex justify-between"><span>{c.ok ? '🟢' : '🔴'} {c.name}</span><span>{c.ok ? `${c.ms} ms` : 'not responding'}</span></li>)}
              <li className="pt-2 text-xs text-slate-500">Checked {new Date(health.checked_at).toLocaleTimeString()} · refreshes every minute</li>
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

export default AdminUsage
