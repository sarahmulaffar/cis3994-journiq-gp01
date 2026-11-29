import { useCallback, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { inviteApi } from '../services/api'
import usePolling from '../hooks/usePolling'
import { formatDate } from '../utils/format'

const inputClass =
  'rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100'

const linkFor = (token) => `${window.location.origin}/join/${token}`

// Trip owners / editors create, copy and revoke shareable join links.
function InviteLinks({ tripId }) {
  const { accessToken } = useAuth()
  const [invites, setInvites] = useState([])
  const [role, setRole] = useState('viewer')
  const [days, setDays] = useState(7)
  const [maxUses, setMaxUses] = useState('')
  const [message, setMessage] = useState({ type: '', text: '' })
  const [isCreating, setIsCreating] = useState(false)
  const [copiedId, setCopiedId] = useState(null)

  const load = useCallback(async () => {
    try {
      const result = await inviteApi.list(accessToken, tripId)
      setInvites(result.data.invites)
    } catch (err) {
      setMessage({ type: 'error', text: err.message })
    }
  }, [accessToken, tripId])

  usePolling(load, 30000, Boolean(accessToken))

  const create = async () => {
    try {
      setIsCreating(true)
      setMessage({ type: '', text: '' })
      await inviteApi.create(accessToken, tripId, {
        role,
        expiresInDays: Number(days),
        maxUses: maxUses === '' ? null : Number(maxUses),
      })
      setMaxUses('')
      await load()
    } catch (err) {
      setMessage({ type: 'error', text: err.message })
    } finally {
      setIsCreating(false)
    }
  }

  const copy = async (invite) => {
    try {
      await navigator.clipboard.writeText(linkFor(invite.token))
      setCopiedId(invite.invite_id)
      setTimeout(() => setCopiedId(null), 2000)
    } catch {
      window.prompt('Copy this link:', linkFor(invite.token))
    }
  }

  const revoke = async (invite) => {
    if (!window.confirm('Revoke this link? Nobody will be able to use it any more.')) return
    try {
      await inviteApi.revoke(accessToken, tripId, invite.invite_id)
      load()
    } catch (err) {
      setMessage({ type: 'error', text: err.message })
    }
  }

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <h3 className="font-serif text-xl font-semibold">Invite link</h3>
      <p className="mt-1 text-xs text-slate-500">Anyone with the link who is logged in to Journiq can join this trip.</p>

      {message.text && (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{message.text}</div>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-slate-600">
          They join as
          <select value={role} onChange={(e) => setRole(e.target.value)} className={`${inputClass} mt-1 block`}>
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">
          Expires in
          <select value={days} onChange={(e) => setDays(e.target.value)} className={`${inputClass} mt-1 block`}>
            <option value={1}>1 day</option>
            <option value={7}>7 days</option>
            <option value={30}>30 days</option>
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">
          Max people (optional)
          <input type="number" min="1" max="1000" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} placeholder="Unlimited" className={`${inputClass} mt-1 block w-36`} />
        </label>
        <button onClick={create} disabled={isCreating} className="rounded-xl bg-[#102d4e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60">
          {isCreating ? 'Creating…' : 'Create link'}
        </button>
      </div>

      <ul className="mt-5 space-y-3">
        {invites.length === 0 && <li className="text-sm text-slate-500">No active links.</li>}
        {invites.map((i) => (
          <li key={i.invite_id} className="rounded-xl border border-slate-200 p-3">
            <p className="break-all rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">{linkFor(i.token)}</p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                <span className="capitalize">{i.role}</span> · expires {formatDate(i.expires_at)} · {i.uses}{i.max_uses ? ` of ${i.max_uses}` : ''} joined
              </span>
              <span className="flex gap-3">
                <button onClick={() => copy(i)} className="font-semibold text-sky-700 hover:underline">{copiedId === i.invite_id ? 'Copied ✓' : 'Copy'}</button>
                <button onClick={() => revoke(i)} className="font-semibold text-red-600 hover:underline">Revoke</button>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default InviteLinks
