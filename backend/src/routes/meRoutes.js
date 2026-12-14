import express from 'express'
import { verifySession } from '../middleware/sessionMiddleware.js'
import { sendOk, sendError, isUuid } from '../utils/http.js'

const router = express.Router()
router.use(verifySession)

const isPhoto = (v) => typeof v === 'string' && v.startsWith('data:image/jpeg;base64,') && v.length < 700000
const fail = (res, error) => {
  console.error('Profile error:', error.code, error.message)
  return sendError(res, 500, ['42P01', 'PGRST205'].includes(error.code)
    ? 'Profile tables are missing. Run 20261212_chat_and_profile.sql in Supabase.'
    : 'Something went wrong. Please try again.')
}

router.get('/', async (req, res) => {
  const photo = await req.supabase.from('profile_photos').select('photo').eq('user_id', req.user.id).maybeSingle()
  const memories = await req.supabase.from('memories').select('*')
    .eq('user_id', req.user.id).order('created_at', { ascending: false })
  const error = photo.error || memories.error
  if (error) return fail(res, error)
  return sendOk(res, 200, 'Loaded.', { photo: photo.data?.photo || '', memories: memories.data })
})

router.put('/photo', async (req, res) => {
  if (!isPhoto(req.body?.photo)) return sendError(res, 400, 'Choose a smaller image.')
  const { error } = await req.supabase.from('profile_photos')
    .upsert({ user_id: req.user.id, photo: req.body.photo })
  return error ? fail(res, error) : sendOk(res, 200, 'Photo saved.')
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
