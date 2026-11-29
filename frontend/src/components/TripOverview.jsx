import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { tripApi } from '../services/api'
import MapView from './MapView'
import TripForm from './TripForm'
import InviteLinks from './InviteLinks'
import { formatDate, initials } from '../utils/format'

const inputClass =
  'w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100'

function TripOverview({ trip, members, myRole, onTripChanged, onMembersChanged }) {
  const { accessToken, user } = useAuth()
  const navigate = useNavigate()

  const [isEditing, setIsEditing] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('editor')
  const [message, setMessage] = useState({ type: '', text: '' })
  const [isInviting, setIsInviting] = useState(false)

  const canManage = ['owner', 'editor'].includes(myRole)
  const isOwner = myRole === 'owner'

  const flash = (type, text) => setMessage({ type, text })

  const handleUpdate = async (values) => {
    await tripApi.updateTrip(accessToken, trip.trip_id, values)
    setIsEditing(false)
    flash('success', 'Trip updated.')
    onTripChanged()
  }

  const handleDelete = async () => {
    if (!window.confirm(`Delete “${trip.title}”? Tasks, expenses and members will be removed too. This cannot be undone.`)) return
    try {
      await tripApi.deleteTrip(accessToken, trip.trip_id)
      navigate('/trips', { replace: true })
    } catch (err) {
      flash('error', err.message)
    }
  }

  const handleInvite = async (e) => {
    e.preventDefault()
    if (!inviteEmail.trim()) return
    try {
      setIsInviting(true)
      await tripApi.addMember(accessToken, trip.trip_id, { email: inviteEmail.trim(), role: inviteRole })
      setInviteEmail('')
      flash('success', 'Member added to the trip.')
      onMembersChanged()
    } catch (err) {
      flash('error', err.message)
    } finally {
      setIsInviting(false)
    }
  }

  const handleRemove = async (member) => {
    const leaving = member.user_id === user.id
    if (!window.confirm(leaving ? 'Leave this trip?' : `Remove ${member.users?.full_name || 'this member'} from the trip?`)) return
    try {
      await tripApi.removeMember(accessToken, trip.trip_id, member.user_id)
      if (leaving) navigate('/trips', { replace: true })
      else onMembersChanged()
    } catch (err) {
      flash('error', err.message)
    }
  }

  const handleRole = async (member, role) => {
    try {
      await tripApi.updateMemberRole(accessToken, trip.trip_id, member.user_id, role)
      onMembersChanged()
    } catch (err) {
      flash('error', err.message)
    }
  }

  if (isEditing) {
    return (
      <div className="rounded-2xl bg-white p-6 shadow-sm">
        <h3 className="mb-5 font-serif text-xl font-semibold">Edit trip</h3>
        <TripForm initial={trip} onSubmit={handleUpdate} onCancel={() => setIsEditing(false)} submitLabel="Save changes" />
      </div>
    )
  }

  const hasCoords = trip.dest_lat != null && trip.dest_lng != null

  return (
    <div className="space-y-6">
      {message.text && (
        <div className={`rounded-xl border px-4 py-3 text-sm ${message.type === 'error' ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
          {message.text}
        </div>
      )}

      <section className="rounded-2xl bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h3 className="font-serif text-2xl font-semibold">{trip.title}</h3>
            <p className="mt-1 text-sm text-slate-500">📍 {trip.destination}</p>
            <p className="mt-1 text-sm text-slate-500">📅 {formatDate(trip.start_date)} → {formatDate(trip.end_date)}</p>
            <span className="mt-3 inline-block rounded-full bg-sky-50 px-3 py-1 text-xs font-medium capitalize text-sky-700">
              {trip.visibility}
            </span>
          </div>

          {canManage && (
            <div className="flex gap-2">
              <button onClick={() => setIsEditing(true)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold hover:bg-slate-50">
                Edit
              </button>
              {isOwner && (
                <button onClick={handleDelete} className="rounded-xl border border-red-200 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50">
                  Delete
                </button>
              )}
            </div>
          )}
        </div>

        <div className="mt-6">
          <MapView
            lat={hasCoords ? Number(trip.dest_lat) : undefined}
            lng={hasCoords ? Number(trip.dest_lng) : undefined}
            title={trip.destination}
            className="h-80"
          />
        </div>
      </section>

      <section className="rounded-2xl bg-white p-6 shadow-sm">
        <h3 className="font-serif text-xl font-semibold">Members ({members.length})</h3>

        <ul className="mt-4 divide-y divide-slate-100">
          {members.map((m) => (
            <li key={m.membership_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-100 text-sm font-semibold text-sky-700">
                  {initials(m.users?.full_name)}
                </div>
                <div>
                  <p className="text-sm font-medium">
                    {m.users?.full_name || 'Member'} {m.user_id === user.id && <span className="text-slate-400">(you)</span>}
                  </p>
                  <p className="text-xs text-slate-500">{m.users?.email}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {isOwner && m.role !== 'owner' ? (
                  <select
                    value={m.role}
                    onChange={(e) => handleRole(m, e.target.value)}
                    className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                  >
                    <option value="editor">Editor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                ) : (
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium capitalize text-slate-600">{m.role}</span>
                )}

                {m.role !== 'owner' && (canManage || m.user_id === user.id) && (
                  <button onClick={() => handleRemove(m)} className="text-xs font-semibold text-red-600 hover:underline">
                    {m.user_id === user.id ? 'Leave' : 'Remove'}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>

        {canManage && (
          <form onSubmit={handleInvite} className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row">
            <input
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="Invite by email (they must have a Journiq account)"
              className={inputClass}
            />
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className={`${inputClass} sm:w-36`}>
              <option value="editor">Editor</option>
              <option value="viewer">Viewer</option>
            </select>
            <button
              type="submit"
              disabled={isInviting}
              className="shrink-0 rounded-xl bg-[#102d4e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60"
            >
              {isInviting ? 'Adding…' : 'Add member'}
            </button>
          </form>
        )}
      </section>

      {canManage && <InviteLinks tripId={trip.trip_id} />}
    </div>
  )
}

export default TripOverview
