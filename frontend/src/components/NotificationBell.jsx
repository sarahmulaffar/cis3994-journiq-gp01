import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { notificationApi } from '../services/api'
import usePolling from '../hooks/usePolling'

const ICONS = { expense: '💸', task: '✅', document: '📄' }

function NotificationBell() {
  const { accessToken } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState({ notifications: [], unread: 0 })

  const load = useCallback(() => notificationApi.list(accessToken).then((r) => setData(r.data)).catch(() => {}), [accessToken])
  usePolling(load, 30000)

  const openOne = async (n) => {
    setOpen(false)
    if (!n.read_at) await notificationApi.read(accessToken, n.notification_id).catch(() => {})
    load()
    if (n.trip_id) navigate(`/trips/${n.trip_id}`)
  }

  const readAll = async () => {
    await notificationApi.readAll(accessToken).catch(() => {})
    load()
  }

  return (
    <div className="relative inline-block text-left">
      <button type="button" onClick={() => setOpen(!open)} aria-label={`Notifications, ${data.unread} unread`} aria-expanded={open} className="relative rounded-full bg-white/90 p-2 text-lg text-[#0d2a4a]">
        🔔
        {data.unread > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{data.unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 max-w-[85vw] rounded-2xl bg-white p-3 text-[#0d2a4a] shadow-2xl">
          <div className="flex items-center justify-between px-1 pb-2">
            <p className="font-semibold">Notifications <span className="rounded-full bg-blue-50 px-2 text-xs">{data.unread} unread</span></p>
            <button type="button" onClick={readAll} className="text-xs font-semibold text-[#1d5fd1]">Mark all as read</button>
          </div>
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {data.notifications.map((n) => (
              <li key={n.notification_id}>
                <button type="button" onClick={() => openOne(n)} className={`flex w-full gap-3 px-2 py-3 text-left text-sm hover:bg-slate-50 ${n.read_at ? '' : 'bg-blue-50/60'}`}>
                  <span aria-hidden="true">{ICONS[n.type] || '🔔'}</span>
                  <span className="flex-1">{n.message}<span className="block text-xs text-slate-500">{new Date(n.created_at).toLocaleString()}</span></span>
                </button>
              </li>
            ))}
            {data.notifications.length === 0 && <li className="px-2 py-6 text-center text-sm text-slate-500">You're all caught up.</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

export default NotificationBell
