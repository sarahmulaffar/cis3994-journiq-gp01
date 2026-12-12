import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { authApi, meApi } from '../services/api'
import AuthLayout from '../components/AuthLayout'
import { imageToCoverDataUrl } from '../utils/files'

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

  const [photo, setPhoto] = useState('')
  const [memories, setMemories] = useState([])
  const [draft, setDraft] = useState({ title: '', note: '', photo: '' })

  const fail = useCallback((err) => setMessage({ type: 'error', text: err.message }), [])

  const load = useCallback(() => meApi.get(accessToken).then((r) => {
    setPhoto(r.data.photo)
    setMemories(r.data.memories)
  }).catch(fail), [accessToken, fail])

  useEffect(() => {
    load()
  }, [load])

  // Shrinks the picked image before it is sent
  const pick = async (e, width, apply) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    try {
      await apply(await imageToCoverDataUrl(file, width))
    } catch (err) {
      fail(err)
    }
  }

  const savePhoto = async (data) => {
    await meApi.savePhoto(accessToken, data)
    setPhoto(data)
    setMessage({ type: 'success', text: 'Profile picture saved.' })
  }

  const addMemory = async (e) => {
    e.preventDefault()
    try {
      await meApi.addMemory(accessToken, draft)
      setDraft({ title: '', note: '', photo: '' })
      await load()
    } catch (err) {
      fail(err)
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

  const input = 'w-full rounded-lg border border-[#bdcbd7] bg-white/80 px-4 py-3 text-sm outline-none focus:border-[#173e62]'
  const button = 'rounded-lg bg-[#102d4e] px-6 py-3 text-sm font-semibold text-white disabled:opacity-60'
  const heading = 'mb-3 mt-8 border-t border-[#bdcbd7] pt-6 font-serif text-lg font-semibold text-[#173653]'

  return (
    <AuthLayout
      wide
      title="My profile"
      subtitle="Your account, trips and favourite memories."
      footer={<Link to="/dashboard" className="text-sm font-semibold text-[#173e62] hover:underline">Back to dashboard</Link>}
    >
      {message.text && (
        <p role="status" className={`mb-4 rounded-lg p-3 text-sm ${message.type === 'error' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>{message.text}</p>
      )}

      <div className="flex flex-col items-center gap-2">
        {photo
          ? <img src={photo} alt="Your profile" className="h-28 w-28 rounded-full object-cover" />
          : <span className="flex h-28 w-28 items-center justify-center rounded-full bg-slate-200 text-4xl">{(fullName || user?.email || '?')[0].toUpperCase()}</span>}
        <label className="cursor-pointer text-sm font-semibold text-[#315d80] focus-within:underline hover:underline">
          {photo ? 'Change picture' : 'Add profile picture'}
          <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e, 320, savePhoto)} />
        </label>
      </div>

      <h3 className={heading}>My account details</h3>
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm font-medium">Email
          <input value={user?.email || ''} disabled className={`${input} mt-1 text-slate-500`} />
        </label>
        <label className="block text-sm font-medium">Full name
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={100} className={`${input} mt-1`} />
        </label>
        {user?.user_metadata?.username && <p className="text-sm">Username: {user.user_metadata.username}</p>}
        {user?.created_at && <p className="text-sm">Member since {new Date(user.created_at).toLocaleDateString()}</p>}
        <button disabled={isSaving} className={button}>{isSaving ? 'Saving…' : 'Save changes'}</button>
      </form>

      <h3 className={heading}>Change password</h3>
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
      <h3 className={heading}>My trip history</h3>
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
      <h3 className={heading}>Favourite memories</h3>
      <form onSubmit={addMemory} className="space-y-3">
        <input aria-label="Memory title" placeholder="Title" value={draft.title} maxLength={120} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className={input} />
        <textarea aria-label="Memory note" placeholder="What made it special?" value={draft.note} maxLength={1000} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={input} />
        <label className="block text-sm">Photo (optional)
          <input type="file" accept="image/*" className="mt-1 block" onChange={(e) => pick(e, 700, (data) => setDraft((d) => ({ ...d, photo: data })))} />
        </label>
        {draft.photo && <img src={draft.photo} alt="Selected" className="h-24 rounded-lg" />}
        <button className={button}>Add memory</button>
      </form>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {memories.map((m) => (
          <li key={m.memory_id} className="rounded-lg bg-white/80 p-3 text-sm">
            {m.photo && <img src={m.photo} alt={m.title} className="mb-2 h-36 w-full rounded-md object-cover" />}
            <p className="font-semibold">{m.title}</p>
            <p className="whitespace-pre-wrap text-slate-600">{m.note}</p>
            <button type="button" onClick={() => meApi.removeMemory(accessToken, m.memory_id).then(load).catch(fail)} className="mt-1 text-xs font-semibold text-red-600">Remove</button>
          </li>
        ))}
      </ul>
    </AuthLayout>
  )
}

export default Profile
