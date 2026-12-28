import { sendError, sendOk } from '../utils/http.js'

const started = Date.now()

// GET /api/admin/usage - counts only, produced by a database function that checks admin rights
export const getUsage = async (req, res) => {
  const { data, error } = await req.supabase.rpc('jq_admin_usage')
  if (error) {
    console.error('Usage error:', error.code, error.message)
    return sendError(res, 500, ['42883', 'PGRST202'].includes(error.code)
      ? 'Usage statistics are not set up. Run 20261228_admin_usage.sql in Supabase.'
      : 'Could not load usage statistics.')
  }
  return sendOk(res, 200, 'Usage loaded.', { usage: data })
}

// GET /api/admin/health - quick check of every part of the system
export const getHealth = async (req, res) => {
  const probe = async (name, run) => {
    const t = Date.now()
    try {
      const { error } = await run()
      return { name, ok: !error, ms: Date.now() - t }
    } catch {
      return { name, ok: false, ms: Date.now() - t }
    }
  }
  const head = (table) => () => req.supabase.from(table).select('*', { count: 'exact', head: true })
  const checks = await Promise.all([
    probe('Database: users', head('users')),
    probe('Database: trips', head('trips')),
    probe('Database: expenses', head('expenses')),
    probe('Group chat', head('trip_messages')),
    probe('Notifications', head('notifications')),
    probe('File storage', () => req.supabase.storage.from('trip-documents').list('', { limit: 1 })),
  ])
  return sendOk(res, 200, 'Health checked.', {
    api: { ok: true, uptime_seconds: Math.round((Date.now() - started) / 1000), node: process.version },
    checks,
    checked_at: new Date().toISOString(),
  })
}
