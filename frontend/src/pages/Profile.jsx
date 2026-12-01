import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { authApi } from '../services/api'

// Same rules as the backend (validators.js)
const checkName = (raw) => {
  const value = raw.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (value.length < 2) return 'Full name must be at least 2 characters.'
  if (value.length > 100) return 'Full name must be 100 characters or fewer.'
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(value)) {
    return 'Full name can only contain letters, spaces, dots, hyphens and apostrophes.'
  }
  return ''
}

function Profile() {
  const { user, accessToken, updateUser } = useAuth()
  const [fullName, setFullName] = useState(user?.user_metadata?.full_name || '')
  const [message, setMessage] = useState({ type: '', text: '' })
  const [isSaving, setIsSaving] = useState(false)

  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [pwMessage, setPwMessage] = useState({ type: '', text: '' })
  const [isChangingPw, setIsChangingPw] = useState(false)

  const [history, setHistory] = useState([])
  const [historyState, setHistoryState] = useState('loading')

  useEffect(() => {
    let alive = true
    authApi.tripHistory(accessToken)
      .then((r) => { if (alive) { setHistory(r.data.trips || []); setHistoryState('ready') } })
      .catch(() => { if (alive) setHistoryState('error') })
    return () => { alive = false }
  }, [accessToken])

  const changePassword = async (e) => {
    e.preventDefault()
    if (!pw.current) return setPwMessage({ type: 'error', text: 'Enter your current password.' })
    if (pw.next.length < 8) return setPwMessage({ type: 'error', text: 'New password must be at least 8 characters.' })
    if (pw.next !== pw.confirm) return setPwMessage({ type: 'error', text: 'The new passwords do not match.' })
    try {
      setIsChangingPw(true)
      setPwMessage({ type: '', text: '' })
      await authApi.changePassword(accessToken, pw.current, pw.next)
      setPw({ current: '', next: '', confirm: '' })
      setPwMessage({ type: 'success', text: 'Password changed.' })
    } catch (err) {
      setPwMessage({ type: 'error', text: err.message })
    } finally {
      setIsChangingPw(false)
    }
  }

  const submit = async (e) => {
    e.preventDefault()
    const problem = checkName(fullName)
    if (problem) return setMessage({ type: 'error', text: problem })

    try {
      setIsSaving(true)
      setMessage({ type: '', text: '' })
      const result = await authApi.updateProfile(accessToken, fullName)
      updateUser(result.data.user)
      setFullName(result.data.user?.user_metadata?.full_name || fullName)
      setMessage({ type: 'success', text: 'Profile updated.' })
    } catch (err) {
      setMessage({ type: 'error', text: err.message })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#f3f7fb] text-[#173653]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-6 py-5">
          <div>
            <h1 className="font-serif text-2xl font-bold">My profile</h1>
            <p className="mt-1 text-sm text-slate-500">Update how your name appears to your travel group.</p>
          </div>
          <Link to="/dashboard" className="text-sm font-semibold text-sky-700 hover:underline">← Dashboard</Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-6 py-8">
        <form onSubmit={submit} className="space-y-5 rounded-2xl bg-white p-6 shadow-sm sm:p-8">
          {message.text && (
            <div className={`rounded-xl border px-4 py-3 text-sm ${message.type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
              {message.text}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-medium">Email</label>
            <input value={user?.email || ''} disabled className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500" />
            <p className="mt-1 text-xs text-slate-400">Your email is your login and cannot be changed here.</p>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-medium">Full name</label>
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              maxLength={100}
              className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
            />
          </div>

          <div className="flex justify-end">
            <button type="submit" disabled={isSaving} className="rounded-xl bg-[#102d4e] px-6 py-3 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60">
              {isSaving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </form>
      
        <section className="mt-6 rounded-2xl bg-white p-6 shadow-sm sm:p-8">
          <h2 className="font-serif text-xl font-semibold">Account settings</h2>
          <p className="mt-1 text-sm text-slate-500">Change the password you use to log in.</p>
          <form onSubmit={changePassword} className="mt-5 space-y-4">
            {pwMessage.text && (
              <div className={`rounded-xl border px-4 py-3 text-sm ${pwMessage.type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
                {pwMessage.text}
              </div>
            )}
            {[
              ['current', 'Current password', 'current-password'],
              ['next', 'New password', 'new-password'],
              ['confirm', 'Confirm new password', 'new-password'],
            ].map(([key, label, auto]) => (
              <div key={key}>
                <label className="mb-1.5 block text-sm font-medium">{label}</label>
                <input
                  type="password"
                  autoComplete={auto}
                  value={pw[key]}
                  onChange={(e) => setPw((p) => ({ ...p, [key]: e.target.value }))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
                />
              </div>
            ))}
            <div className="flex justify-end">
              <button type="submit" disabled={isChangingPw} className="rounded-xl bg-[#102d4e] px-6 py-3 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60">
                {isChangingPw ? 'Updating…' : 'Change password'}
              </button>
            </div>
          </form>
        </section>

        <section className="mt-6 rounded-2xl bg-white p-6 shadow-sm sm:p-8">
          <h2 className="font-serif text-xl font-semibold">Trip history</h2>
          <p className="mt-1 text-sm text-slate-500">Every trip you have planned or joined.</p>
          {historyState === 'loading' && <p className="mt-4 text-sm text-slate-500">Loading…</p>}
          {historyState === 'error' && <p className="mt-4 text-sm text-red-600">Could not load your trip history.</p>}
          {historyState === 'ready' && history.length === 0 && (
            <p className="mt-4 text-sm text-slate-500">No trips yet. <Link to="/trips/create" className="font-semibold text-sky-700 hover:underline">Plan your first trip</Link>.</p>
          )}
          <ul className="mt-4 divide-y divide-slate-100">
            {history.map((t) => (
              <li key={t.trip_id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  {t.left_at ? (
                    <p className="truncate text-sm font-medium text-slate-500">{t.title}</p>
                  ) : (
                    <Link to={`/trips/${t.trip_id}`} className="truncate text-sm font-medium text-sky-700 hover:underline">{t.title}</Link>
                  )}
                  <p className="text-xs text-slate-500">{t.destination} · {t.start_date || 'No dates'}{t.end_date ? ` → ${t.end_date}` : ''} · {t.role}</p>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-xs capitalize text-slate-600">{t.status}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  )
}

export default Profile
