import express from 'express'
import { verifySession } from '../middleware/sessionMiddleware.js'
import { sendOk, sendError, isUuid } from '../utils/http.js'

const router = express.Router()
router.use(verifySession)

const isPhoto = (v) => typeof v === 'string' && v.startsWith('data:image/jpeg;base64,') && v.length < 700000
const fail = (res, error) => {
  console.error('Profile error:', error.code, error.message)
  return sendError(res, 500, ['42P01', 'PGRST205'].includes(error.code)
    ? 'Profile tables are missing. Run the profile SQL files in Supabase.'
    : 'Something went wrong. Please try again.')
}

router.get('/', async (req, res) => {
  const photo = await req.supabase.from('profile_photos').select('photo').eq('user_id', req.user.id).maybeSingle()
  const memories = await req.supabase.from('memories').select('*')
    .eq('user_id', req.user.id).order('created_at', { ascending: false })
  const error = photo.error || memories.error
  if (error) return fail(res, error)
  // Optional: stays empty until the profile_details SQL has been run
  const details = await req.supabase.from('profile_details')
    .select('phone, location, preferences').eq('user_id', req.user.id).maybeSingle()
  return sendOk(res, 200, 'Loaded.', { details: details.data, photo: photo.data?.photo || '', memories: memories.data })
})

router.put('/photo', async (req, res) => {
  if (!isPhoto(req.body?.photo)) return sendError(res, 400, 'Choose a smaller image.')
  const { error } = await req.supabase.from('profile_photos')
    .upsert({ user_id: req.user.id, photo: req.body.photo })
  return error ? fail(res, error) : sendOk(res, 200, 'Photo saved.')
})

router.put('/details', async (req, res) => {
  const phone = String(req.body?.phone || '').trim().slice(0, 20)
  const location = String(req.body?.location || '').trim().slice(0, 80)
  const preferences = (Array.isArray(req.body?.preferences) ? req.body.preferences : [])
    .filter((p) => ['Nature', 'Beaches', 'Culture', 'Adventure'].includes(p))
  if (phone && !/^\+?[\d\s-]{7,20}$/.test(phone)) return sendError(res, 400, 'Enter a valid phone number.')
  const { error } = await req.supabase.from('profile_details')
    .upsert({ user_id: req.user.id, phone, location, preferences })
  return error ? fail(res, error) : sendOk(res, 200, 'Details saved.')
})

const KEYS = ['notify_expenses', 'notify_tasks', 'notify_documents']

router.get('/settings', async (req, res) => {
  const { data } = await req.supabase.from('user_settings').select(KEYS.join(',')).eq('user_id', req.user.id).maybeSingle()
  return sendOk(res, 200, 'Loaded.', { settings: { notify_expenses: true, notify_tasks: true, notify_documents: true, ...data } })
})

router.put('/settings', async (req, res) => {
  const row = { user_id: req.user.id }
  for (const k of KEYS) row[k] = req.body?.[k] !== false
  const { error } = await req.supabase.from('user_settings').upsert(row)
  return error ? fail(res, error) : sendOk(res, 200, 'Settings saved.')
})

router.post('/memories', async (req, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 120)
  const note = String(req.body?.note || '').trim().slice(0, 1000)
  const photo = req.body?.photo || null
  if (!title) return sendError(res, 400, 'Give your memory a title.')
  if (photo && !isPhoto(photo)) return sendError(res, 400, 'Choose a smaller image.')
  const { error } = await req.supabase.from('memories').insert({ user_id: req.user.id, title, note, photo })
  return error ? fail(res, error) : sendOk(res, 201, 'Memory saved.')
})

router.delete('/memories/:id', async (req, res) => {
  if (!isUuid(req.params.id)) return sendError(res, 400, 'Invalid memory id.')
  const { error } = await req.supabase.from('memories').delete().eq('memory_id', req.params.id)
  return error ? fail(res, error) : sendOk(res, 200, 'Memory removed.')
})

export default router
