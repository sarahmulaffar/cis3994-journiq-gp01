import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { inviteApi } from '../services/api'

function JoinTrip() {
  const { token } = useParams()
  const { accessToken } = useAuth()
  const navigate = useNavigate()

  const [invite, setInvite] = useState(null)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isJoining, setIsJoining] = useState(false)

  useEffect(() => {
    const load = async () => {
      try {
        const result = await inviteApi.preview(accessToken, token)
        setInvite(result.data.invite)
      } catch (err) {
        setError(err.message)
      } finally {
        setIsLoading(false)
      }
    }
    if (accessToken) load()
  }, [accessToken, token])

  const join = async () => {
    try {
      setIsJoining(true)
      const result = await inviteApi.join(accessToken, token)
      navigate(`/trips/${result.data.tripId}`, { replace: true })
    } catch (err) {
      setError(err.message)
      setIsJoining(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f3f7fb] px-6 text-[#173653]">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-sm">
        {isLoading && <p className="text-slate-500">Checking your invite…</p>}

        {!isLoading && error && (
          <>
            <div className="text-4xl">🔗</div>
            <h1 className="mt-4 font-serif text-xl font-semibold">Invite not available</h1>
            <p className="mt-2 text-sm text-slate-500">{error}</p>
            <p className="mt-1 text-xs text-slate-400">Ask the trip owner for a new link.</p>
            <Link to="/trips" className="mt-6 inline-block text-sm font-semibold text-sky-700 hover:underline">Go to my trips</Link>
          </>
        )}

        {!isLoading && !error && invite && (
          <>
            <div className="text-4xl">✈️</div>
            <p className="mt-4 text-xs uppercase tracking-widest text-slate-500">You are invited to join</p>
            <h1 className="mt-1 font-serif text-2xl font-semibold">{invite.title}</h1>
            <p className="mt-1 text-sm text-slate-500">📍 {invite.destination}</p>
            <p className="mt-3 text-xs text-slate-500">
              {invite.already_member ? 'You are already a member of this trip.' : <>You will join as <span className="font-semibold capitalize">{invite.role}</span>.</>}
            </p>
            <button
              onClick={invite.already_member ? () => navigate(`/trips/${invite.trip_id}`, { replace: true }) : join}
              disabled={isJoining}
              className="mt-6 w-full rounded-xl bg-[#102d4e] px-6 py-3 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60"
            >
              {invite.already_member ? 'Open trip' : isJoining ? 'Joining…' : 'Join trip'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export default JoinTrip
