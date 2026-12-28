import useProfilePhoto from '../hooks/useProfilePhoto'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import NotificationBell from './NotificationBell'
import logo from '../assets/journiq-logo.jpeg'

const links = [
  ['/trips/create', '➕', 'Create Trip'],
  ['/trips', '🧳', 'My Trips'],
  ['/profile', '👤', 'Profile'],
  ['/settings', '⚙️', 'Settings'],
  ['/dashboard', '🏠', 'Dashboard'],
]
const BANNER = 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=1600&q=80'

function AppShell({ title, subtitle, children }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const photo = useProfilePhoto()
  const item = 'flex items-center gap-3 whitespace-nowrap rounded-xl px-4 py-3 text-sm font-semibold'

  return (
    <div className="min-h-screen bg-[#eef3fb] text-[#0d2a4a] md:flex">
      <aside className="bg-gradient-to-b from-[#0b1f44] to-[#102d5e] p-4 text-white md:w-60 md:shrink-0">
        <img src={logo} alt="Journiq" className="mx-auto mb-4 h-20 w-20 rounded-full object-cover md:mb-8" />
        <nav className="flex gap-2 overflow-x-auto md:flex-col">
          {links.map(([to, icon, label]) => (
            <NavLink key={to} to={to} end className={({ isActive }) => `${item} ${isActive ? 'bg-[#1d5fd1] shadow-lg' : 'hover:bg-white/10'}`}>
              <span aria-hidden="true">{icon}</span>{label}
            </NavLink>
          ))}
          <button type="button" onClick={() => { logout(); navigate('/login') }} className={`${item} hover:bg-white/10`}>
            <span aria-hidden="true">↪</span>Logout
          </button>
        </nav>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="bg-cover bg-center px-6 pb-20 pt-6 text-white" style={{ backgroundImage: `linear-gradient(90deg, rgba(11,31,68,.85), rgba(11,31,68,.2)), url('${BANNER}')` }}>
          <div className="float-right flex items-center gap-3"><NotificationBell /><Link to="/profile" className="flex items-center gap-2 text-sm font-semibold">{photo && <img src={photo} alt="" className="h-9 w-9 rounded-full object-cover" />}{user?.user_metadata?.full_name || user?.email}</Link></div>
          <h1 className="clear-both pt-4 font-serif text-4xl font-bold italic">{title}</h1>
          <p className="mt-2">{subtitle}</p>
        </header>
        <main className="relative mx-auto -mt-12 max-w-5xl px-4 pb-10">{children}</main>
      </div>
    </div>
  )
}

export default AppShell
