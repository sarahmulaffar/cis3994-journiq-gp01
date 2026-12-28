import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { meApi } from '../services/api'
import AppShell from '../components/AppShell'

const OPTIONS = [
  ['notify_expenses', 'New expenses', 'When someone logs an expense in your trips'],
  ['notify_tasks', 'New tasks', 'When a task is added to a trip board'],
  ['notify_documents', 'Documents and media', 'When files, photos or videos are uploaded'],
]

function Settings() {
  const { accessToken } = useAuth()
  const [settings, setSettings] = useState(null)
  const [message, setMessage] = useState('')

  useEffect(() => {
    meApi.getSettings(accessToken).then((r) => setSettings(r.data.settings)).catch((e) => setMessage(e.message))
  }, [accessToken])

  const toggle = async (key) => {
    const next = { ...settings, [key]: !settings[key] }
    setSettings(next)
    try {
      await meApi.saveSettings(accessToken, next)
      setMessage('Settings saved.')
    } catch (err) {
      setSettings(settings)
      setMessage(err.message)
    }
  }

  return (
    <AppShell title="Settings" subtitle="Choose which trip updates you want to be notified about.">
      <section className="rounded-2xl bg-white p-6 shadow-lg shadow-blue-900/5">
        <h2 className="mb-1 text-xl font-bold">🔔 Notifications</h2>
        <p role="status" className="mb-3 min-h-5 text-sm text-slate-600">{message}</p>
        {!settings && <p className="text-sm text-slate-500">Loading…</p>}
        {settings && OPTIONS.map(([key, label, hint]) => (
          <label key={key} className="flex cursor-pointer items-center justify-between gap-4 border-t border-slate-100 py-4">
            <span><span className="block font-semibold">{label}</span><span className="text-sm text-slate-500">{hint}</span></span>
            <input type="checkbox" checked={settings[key]} onChange={() => toggle(key)} className="h-5 w-5 accent-[#1d5fd1]" />
          </label>
        ))}
        <p className="mt-6 text-sm text-slate-600">Name, picture and password are in <Link to="/profile" className="font-semibold text-[#1d5fd1] underline">My profile</Link>.</p>
      </section>
    </AppShell>
  )
}

export default Settings
