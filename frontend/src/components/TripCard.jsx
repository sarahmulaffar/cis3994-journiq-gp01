import { Link } from 'react-router-dom'
import { formatDate } from '../utils/format'

function TripCard({ trip }) {
  return (
    <Link
      to={`/trips/${trip.trip_id}`}
      className="group rounded-2xl border border-slate-100 bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-md"
    >
      <div className="flex items-start justify-between">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-100 text-2xl">🌍</div>
        <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-medium capitalize text-sky-700">
          {trip.visibility || 'private'}
        </span>
      </div>

      <h2 className="mt-6 font-serif text-xl font-semibold group-hover:text-sky-700">{trip.title}</h2>
      <p className="mt-2 text-sm text-slate-500">📍 {trip.destination}</p>

      {(trip.start_date || trip.end_date) && (
        <p className="mt-3 text-sm text-slate-500">
          📅 {formatDate(trip.start_date)} → {formatDate(trip.end_date)}
        </p>
      )}
    </Link>
  )
}

export default TripCard
