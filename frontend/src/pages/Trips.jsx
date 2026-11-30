import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { tripApi } from '../services/api'
import TripCard from '../components/TripCard'

function Trips() {
  const { accessToken } = useAuth()

  const [trips, setTrips] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const loadTrips = async () => {
      try {
        setIsLoading(true)
        setError('')
        const result = await tripApi.getTrips(accessToken)
        setTrips(result.data?.trips || [])
      } catch (err) {
        console.error('Failed to load trips:', err)
        setError(err.message || 'Failed to load trips.')
      } finally {
        setIsLoading(false)
      }
    }

    if (accessToken) loadTrips()
  }, [accessToken])

  return (
    <div className="min-h-screen bg-[#f3f7fb] text-[#173653]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
          <div>
            <h1 className="font-serif text-2xl font-bold">My Trips</h1>
            <p className="mt-1 text-sm text-slate-500">Plan and manage your journeys.</p>
          </div>

          <div className="flex items-center gap-4">
            <Link to="/dashboard" className="text-sm font-semibold text-sky-700 hover:underline">Dashboard</Link>
            <Link to="/trips/create" className="rounded-xl bg-[#102d4e] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1b466d]">
              + Create Trip
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8">
        {isLoading && (
          <div className="rounded-2xl bg-white p-10 text-center shadow-sm">
            <p className="text-slate-500">Loading your trips...</p>
          </div>
        )}

        {!isLoading && error && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-red-700">{error}</div>
        )}

        {!isLoading && !error && trips.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center shadow-sm">
            <div className="text-5xl">✈️</div>
            <h2 className="mt-5 font-serif text-2xl font-semibold">No trips yet</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
              Start planning your next adventure by creating your first trip.
            </p>
            <Link to="/trips/create" className="mt-6 inline-block rounded-xl bg-[#102d4e] px-6 py-3 text-sm font-semibold text-white">
              Create Your First Trip
            </Link>
          </div>
        )}

        {!isLoading && !error && trips.length > 0 && (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {trips.map((trip) => <TripCard key={trip.trip_id} trip={trip} />)}
          </div>
        )}
      </main>
    </div>
  )
}

export default Trips
