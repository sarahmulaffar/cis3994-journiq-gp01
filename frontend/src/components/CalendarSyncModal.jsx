import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { diagramApi } from '../services/api'

const KIND_LABEL = { trip: 'Trip', task: 'Task deadline', stop: 'Route stop' }

const formatWhen = (ev) => {
  const opts = ev.all_day
    ? { dateStyle: 'medium' }
    : { dateStyle: 'medium', timeStyle: 'short' }
  const start = new Date(ev.start)
  if (ev.all_day) {
    // all-day end is exclusive, so show the last real day
    const end = new Date(new Date(ev.end).getTime() - 86400000)
    return end > start
      ? `${start.toLocaleDateString(undefined, opts)} → ${end.toLocaleDateString(undefined, opts)}`
      : start.toLocaleDateString(undefined, opts)
  }
  return start.toLocaleString(undefined, opts)
}

// Calendar sync (Module 03 "request calendar sync"): download an .ics file for the whole
// trip, or add single events straight to Google Calendar.
function CalendarSyncModal({ tripId, onClose }) {
  const { accessToken } = useAuth()
  const [events, setEvents] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [isDownloading, setIsDownloading] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  useEffect(() => {
    let alive = true
    diagramApi
      .requestCalendarSync(accessToken, tripId, 'ics')
      .catch(() => null) // the request log is best-effort; the export below still works
      .then(() => diagramApi.calendarEvents(accessToken, tripId))
      .then((result) => alive && setEvents(result.data.events || []))
      .catch((err) => alive && setError(err.message))
      .finally(() => alive && setIsLoading(false))
    return () => { alive = false }
  }, [accessToken, tripId])

  const download = async () => {
    try {
      setIsDownloading(true)
      setError('')
      await diagramApi.downloadCalendar(accessToken, tripId)
      setDone('Calendar file downloaded. Open it to add these events to your calendar.')
    } catch (err) {
      setError(err.message)
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <h3 className="font-serif text-2xl font-semibold text-[#102d4e]">Sync to your calendar</h3>
        <p className="mt-1 text-sm text-slate-500">
          Trip dates, task deadlines and timed route stops. Download one file for Google, Apple or
          Outlook Calendar, or add events one at a time to Google Calendar.
        </p>

        {error && <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {done && <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{done}</div>}

        {isLoading && <p className="mt-6 text-sm text-slate-500">Collecting events…</p>}

        {!isLoading && events.length === 0 && (
          <p className="mt-6 rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">
            Nothing to sync yet. Set trip dates or give tasks a due date first.
          </p>
        )}

        <ul className="mt-4 divide-y divide-slate-100">
          {events.map((ev) => (
            <li key={ev.uid} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{ev.title}</p>
                <p className="text-xs text-slate-500">{KIND_LABEL[ev.kind] || 'Event'} · {formatWhen(ev)}</p>
              </div>
              <a
                href={ev.google_url}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 text-xs font-semibold text-sky-700 hover:underline"
              >
                Add to Google ↗
              </a>
            </li>
          ))}
        </ul>

        <div className="mt-6 flex justify-end gap-3">
          <button onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold">
            Close
          </button>
          <button
            onClick={download}
            disabled={isDownloading || events.length === 0}
            className="rounded-xl bg-[#102d4e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60"
          >
            {isDownloading ? 'Preparing…' : 'Download .ics file'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default CalendarSyncModal
