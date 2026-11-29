import { useState } from 'react'
import MapView from './MapView'
import { geocodeAddress, hasMapsKey } from '../services/googleMaps'

const inputClass =
  'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-sky-500 focus:ring-2 focus:ring-sky-100'

// Shared by "Create trip" and "Edit trip".
function TripForm({ initial = {}, onSubmit, onCancel, submitLabel = 'Save Trip' }) {
  const [form, setForm] = useState({
    title: initial.title || '',
    destination: initial.destination || '',
    start_date: initial.start_date || '',
    end_date: initial.end_date || '',
    visibility: initial.visibility || 'private',
    dest_lat: initial.dest_lat ?? null,
    dest_lng: initial.dest_lng ?? null,
    place_id: initial.place_id ?? null,
  })
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [isLocating, setIsLocating] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }))

  const locate = async () => {
    setError('')
    setInfo('')
    if (!form.destination.trim()) {
      setError('Enter a destination first.')
      return null
    }
    try {
      setIsLocating(true)
      const place = await geocodeAddress(form.destination.trim())
      setForm((f) => ({ ...f, dest_lat: place.lat, dest_lng: place.lng, place_id: place.placeId }))
      setInfo(`Found: ${place.formattedAddress}. Drag the pin to fine-tune.`)
      return place
    } catch (err) {
      setError(err.message)
      return null
    } finally {
      setIsLocating(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')

    if (!form.title.trim() || !form.destination.trim()) {
      setError('Trip title and destination are required.')
      return
    }
    if (form.start_date && form.end_date && form.end_date < form.start_date) {
      setError('End date cannot be earlier than start date.')
      return
    }

    let payload = { ...form }

    // Destination changed (or never located): try to locate it automatically
    const destinationChanged = form.destination.trim() !== (initial.destination || '')
    if (hasMapsKey && (form.dest_lat == null || destinationChanged) && !info) {
      try {
        const place = await geocodeAddress(form.destination.trim())
        payload = { ...payload, dest_lat: place.lat, dest_lng: place.lng, place_id: place.placeId }
      } catch {
        // Saving still works without map coordinates
      }
    }

    try {
      setIsSaving(true)
      await onSubmit({
        ...payload,
        start_date: payload.start_date || null,
        end_date: payload.end_date || null,
      })
    } catch (err) {
      setError(err.message || 'Could not save the trip.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      <div>
        <label className="mb-1.5 block text-sm font-medium">Trip title</label>
        <input className={inputClass} value={form.title} onChange={set('title')} placeholder="Ella weekend getaway" maxLength={120} />
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium">Destination</label>
        <div className="flex gap-2">
          <input className={inputClass} value={form.destination} onChange={set('destination')} placeholder="Ella, Sri Lanka" maxLength={160} />
          {hasMapsKey && (
            <button
              type="button"
              onClick={locate}
              disabled={isLocating}
              className="shrink-0 rounded-xl border border-[#102d4e] px-4 text-sm font-semibold text-[#102d4e] transition hover:bg-[#102d4e] hover:text-white disabled:opacity-60"
            >
              {isLocating ? 'Finding…' : 'Find on map'}
            </button>
          )}
        </div>
        {info && <p className="mt-2 text-xs text-emerald-700">{info}</p>}
      </div>

      <MapView
        lat={form.dest_lat ?? undefined}
        lng={form.dest_lng ?? undefined}
        title={form.destination}
        editable
        onPick={({ lat, lng }) => setForm((f) => ({ ...f, dest_lat: lat, dest_lng: lng }))}
        className="h-64"
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-sm font-medium">Start date</label>
          <input type="date" className={inputClass} value={form.start_date} onChange={set('start_date')} />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium">End date</label>
          <input type="date" className={inputClass} min={form.start_date || undefined} value={form.end_date} onChange={set('end_date')} />
        </div>
      </div>

      <div>
        <label className="mb-1.5 block text-sm font-medium">Visibility</label>
        <select className={inputClass} value={form.visibility} onChange={set('visibility')}>
          <option value="private">Private – only invited members</option>
          <option value="public">Public</option>
        </select>
      </div>

      <div className="flex justify-end gap-3 pt-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-600 hover:bg-slate-50">
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={isSaving}
          className="rounded-xl bg-[#102d4e] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#1b466d] disabled:opacity-60"
        >
          {isSaving ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  )
}

export default TripForm
