import { Link } from 'react-router-dom'
import journiqLogo from '../assets/journiq-logo.jpeg'

const TABS = [
  { id: 'overview', label: 'Overview', icon: '🗺️' },
  { id: 'route', label: 'Route', icon: '📍' },
  { id: 'tasks', label: 'Tasks', icon: '✅' },
  { id: 'expenses', label: 'Expenses', icon: '💸' },
  { id: 'chat', label: 'Chat', icon: '💬' },
  { id: 'documents', label: 'Documents', icon: '📄' },
  { id: 'media', label: 'Media', icon: '🖼️' },
]

// Left navigation for the trip workspace (collapses into a top bar on mobile)
function TripSidebar({ trip, active, onChange }) {
  return (
    <>
      <aside className="fixed left-0 top-0 z-20 hidden h-screen w-64 flex-col bg-[#102d4e] p-6 text-white md:flex">
        <div className="mb-8 flex flex-col items-center">
          <img src={journiqLogo} alt="Journiq" className="h-16 w-16 rounded-full bg-white object-contain p-1" />
        </div>

        <div className="mb-6 border-b border-white/20 pb-5">
          <p className="text-xs uppercase tracking-widest text-sky-200">Trip</p>
          <p className="mt-1 break-words font-serif text-lg font-semibold">{trip?.title}</p>
          <p className="mt-1 text-sm text-sky-100">📍 {trip?.destination}</p>
        </div>

        <nav className="space-y-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => onChange(t.id)}
              className={`flex w-full items-center rounded-xl px-4 py-3 text-left text-sm font-medium transition ${
                active === t.id ? 'bg-white/15' : 'hover:bg-white/10'
              }`}
            >
              <span className="mr-3">{t.icon}</span>
              {t.label}
            </button>
          ))}
        </nav>

        <div className="mt-auto space-y-2 text-sm">
          <Link to="/trips" className="block rounded-xl px-4 py-3 text-sky-100 hover:bg-white/10">← All trips</Link>
          <Link to="/dashboard" className="block rounded-xl px-4 py-3 text-sky-100 hover:bg-white/10">⌂ Dashboard</Link>
        </div>
      </aside>

      {/* Mobile tab bar */}
      <nav className="sticky top-0 z-20 flex gap-1 overflow-x-auto bg-[#102d4e] px-3 py-2 text-white md:hidden">
        <Link to="/trips" className="shrink-0 rounded-lg px-3 py-2 text-sm text-sky-100">←</Link>
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            className={`shrink-0 rounded-lg px-4 py-2 text-sm font-medium ${active === t.id ? 'bg-white/20' : ''}`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </nav>
    </>
  )
}

export default TripSidebar
