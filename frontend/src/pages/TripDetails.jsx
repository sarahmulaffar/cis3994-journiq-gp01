import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { tripApi } from '../services/api'
import usePolling from '../hooks/usePolling'
import TripSidebar from '../components/TripSidebar'
import TripOverview from '../components/TripOverview'
import TasksBoard from '../components/TasksBoard'
import ExpensesPanel from '../components/ExpensesPanel'
import ChatPanel from '../components/ChatPanel'
import TripDocuments from '../components/TripDocuments'
import RoutePanel from '../components/RoutePanel'

const TITLES = { overview: 'Trip overview', route: 'Route & map pins', tasks: 'Task board', expenses: 'Expenses & settlement', chat: 'Group chat', documents: 'Documents', media: 'Media' }

function TripDetails() {
  const { tripId } = useParams()
  const { accessToken, user } = useAuth()

  const [tab, setTab] = useState('overview')
  const [trip, setTrip] = useState(null)
  const [members, setMembers] = useState([])
  const [myRole, setMyRole] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  const loadTrip = useCallback(async () => {
    try {
      const result = await tripApi.getTrip(accessToken, tripId)
      setTrip(result.data.trip)
      setMyRole(result.data.membership?.role || null)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }, [accessToken, tripId])

  const loadMembers = useCallback(async () => {
    try {
      const result = await tripApi.getMembers(accessToken, tripId)
      setMembers(result.data.members)
    } catch (err) {
      console.error('Failed to load members:', err)
    }
  }, [accessToken, tripId])

  // Shared workspace: members and trip details refresh automatically
  usePolling(loadMembers, 15000, Boolean(accessToken))
  usePolling(loadTrip, 30000, Boolean(accessToken))

  const me = members.find((m) => m.user_id === user?.id)
  const myMembershipId = me?.membership_id
  const canManage = ['owner', 'editor'].includes(myRole)

  if (isLoading) {
    return <div className="flex min-h-screen items-center justify-center text-slate-500">Loading trip…</div>
  }

  if (error || !trip) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#f3f7fb] px-6 text-center">
        <p className="rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-700">{error || 'Trip not found.'}</p>
        <Link to="/trips" className="text-sm font-semibold text-sky-700 hover:underline">← Back to my trips</Link>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#f3f7fb] text-[#173653]">
      <TripSidebar trip={trip} active={tab} onChange={setTab} />

      <div className="md:ml-64">
        <header className="border-b border-slate-200 bg-white px-6 py-5 md:px-10">
          <h1 className="font-serif text-xl font-semibold md:text-2xl">{TITLES[tab]}</h1>
          <p className="mt-1 text-xs text-slate-500">{trip.title} · your role: <span className="capitalize">{myRole}</span></p>
        </header>

        <main className="mx-auto max-w-6xl px-6 py-8 md:px-10">
          {tab === 'overview' && (
            <TripOverview trip={trip} members={members} myRole={myRole} onTripChanged={loadTrip} onMembersChanged={loadMembers} />
          )}

          {tab === 'chat' && myMembershipId && <ChatPanel tripId={tripId} members={members} />}

          {tab === 'media' && <TripDocuments tripId={tripId} canManage={canManage} kind="media" />}

          {tab === 'documents' && <TripDocuments tripId={tripId} canManage={canManage} />}

          {tab === 'route' && <RoutePanel tripId={tripId} canManage={canManage} />}

          {tab === 'tasks' && myMembershipId && (
            <TasksBoard tripId={tripId} members={members} myMembershipId={myMembershipId} canManage={canManage} />
          )}

          {tab === 'expenses' && myMembershipId && (
            <ExpensesPanel tripId={tripId} members={members} myMembershipId={myMembershipId} canManage={canManage} />
          )}

          {!['overview', 'documents', 'media'].includes(tab) && !myMembershipId && <p className="text-sm text-slate-500">Loading members…</p>}
        </main>
      </div>
    </div>
  )
}

export default TripDetails
