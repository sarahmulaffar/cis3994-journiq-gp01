import { useCallback, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { stopApi } from '../services/api'
import { geocodeAddress, hasMapsKey } from '../services/googleMaps'
import usePolling from '../hooks/usePolling'
import useRealtimeRefresh from '../hooks/useRealtimeRefresh'
import RouteMap from './RouteMap'

const point = (s) => `${s.lat},${s.lng}`

// Opens the whole route (real roads) in Google Maps - no extra API needed
const directionsUrl = (stops) => {
  if (stops.length < 2) return null
  const waypoints = stops.slice(1, -1).slice(0, 8).map(point).join('|')
  return (
    `https://www.google.com/maps/dir/?api=1&origin=${point(stops[0])}&destination=${point(stops[stops.length - 1])}` +
    (waypoints ? `&waypoints=${encodeURIComponent(waypoints)}` : '') +
    '&travelmode=driving'
  )
}

function RoutePanel({ tripId, canManage }) {
  const { accessToken } = useAuth()
  const [stops, setStops] = useState([])
  const [name, setName] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isAdding, setIsAdding] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const result = await stopApi.list(accessToken, tripId)
      setStops(result.data.stops)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }, [accessToken, tripId])

  const live = useRealtimeRefresh({ tables: ['itinerary_events'], tripId, accessToken, onChange: load })
  usePolling(load, live ? 30000 : 10000, Boolean(accessToken))

  const handleAdd = async (e) => {
    e.preventDefault()
    const text = name.trim()
    if (!text) return
    try {
      setIsAdding(true)
      setError('')
      const place = await geocodeAddress(text) // finds the pin location on Google Maps
      await stopApi.create(accessToken, tripId, {
        title: text,
        location: place.formattedAddress,
        lat: place.lat,
        lng: place.lng,
        place_id: place.placeId,
      })
      setName('')
      load()
    } catch (err) {
      setError(err.message)
    } finally {
      setIsAdding(false)
    }
  }

  const move = async (index, direction) => {
    const next = [...stops]
    const target = index + direction
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    setStops(next) // show the new order immediately
    try {
      await stopApi.reorder(accessToken, tripId, next.map((s) => s.event_id))
    } catch (err) {
      setError(err.message)
      load()
    }
  }

  const remove = async (stop) => {
    if (!window.confirm(`Remove “${stop.title}” from the route?`)) return
    try {
      await stopApi.remove(accessToken, tripId, stop.event_id)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const url = directionsUrl(stops)

  return (
    <div className="space-y-6">
      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <section className="rounded-2xl bg-white p-6 shadow-sm">
        <RouteMap stops={stops} />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            The blue line joins your stops in order. Use the button for road directions.
          </p>
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="rounded-xl border border-[#102d4e] px-4 py-2 text-sm font-semibold text-[#102d4e] hover:bg-[#102d4e] hover:text-white">
              Open route in Google Maps ↗
            </a>
          )}
        </div>
      </section>

      <section className="rounded-2xl bg-white p-6 shadow-sm">
        <h3 className="font-serif text-xl font-semibold">Stops ({stops.length})</h3>

        {canManage && (
          <form onSubmit={handleAdd} className="mt-4 flex flex-col gap-3 sm:flex-row">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              placeholder="Search a place, e.g. Nine Arches Bridge, Ella"
              className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100"
            />
            <button
              type="submit"
              disabled={isAdding || !hasMapsKey}
              title={hasMapsKey ? '' : 'A Google Maps key is needed to pin stops'}
              className="shrink-0 rounded-xl bg-[#102d4e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60"
            >
              {isAdding ? 'Finding…' : '+ Pin stop'}
            </button>
          </form>
        )}
        {!canManage && <p className="mt-2 text-xs text-slate-500">Only owners and editors can change the route.</p>}

        {isLoading && <p className="mt-6 text-sm text-slate-500">Loading stops…</p>}
        {!isLoading && stops.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-500">No stops yet. Search a place above to pin your first stop.</p>
        )}

        <ol className="mt-4 divide-y divide-slate-100">
          {stops.map((s, i) => (
            <li key={s.event_id} className="flex items-center justify-between gap-3 py-3">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#102d4e] text-sm font-semibold text-white">{i + 1}</span>
                <div>
                  <p className="text-sm font-medium">{s.title}</p>
                  {s.location && <p className="text-xs text-slate-500">{s.location}</p>}
                </div>
              </div>
              {canManage && (
                <div className="flex shrink-0 items-center gap-1 text-sm">
                  <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="rounded-lg border border-slate-200 px-2 py-1 disabled:opacity-30">↑</button>
                  <button onClick={() => move(i, 1)} disabled={i === stops.length - 1} aria-label="Move down" className="rounded-lg border border-slate-200 px-2 py-1 disabled:opacity-30">↓</button>
                  <button onClick={() => remove(s)} className="ml-2 text-xs font-semibold text-red-600 hover:underline">Remove</button>
                </div>
              )}
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}

export default RoutePanel
