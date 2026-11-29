import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { tripApi } from '../services/api'
import TripForm from '../components/TripForm'

function CreateTrip() {
  const { accessToken } = useAuth()
  const navigate = useNavigate()

  const handleCreate = async (values) => {
    const result = await tripApi.createTrip(accessToken, values)
    navigate(`/trips/${result.data.trip.trip_id}`)
  }

  return (
    <div className="min-h-screen bg-[#f3f7fb] text-[#173653]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-6 py-5">
          <div>
            <h1 className="font-serif text-2xl font-bold">Create a trip</h1>
            <p className="mt-1 text-sm text-slate-500">Set the destination and dates, then invite your group.</p>
          </div>
          <Link to="/trips" className="text-sm font-semibold text-sky-700 hover:underline">← My trips</Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-8">
        <div className="rounded-2xl bg-white p-6 shadow-sm sm:p-8">
          <TripForm onSubmit={handleCreate} onCancel={() => navigate('/trips')} submitLabel="Create trip" />
        </div>
      </main>
    </div>
  )
}

export default CreateTrip
