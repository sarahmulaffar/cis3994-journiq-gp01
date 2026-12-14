import express from 'express'
import { verifySession } from '../middleware/sessionMiddleware.js'
import { requireMember } from '../utils/tripAccess.js'
import { sendOk, sendError } from '../utils/http.js'

const router = express.Router({ mergeParams: true })
router.use(verifySession, requireMember)

// Full history, read in pages because Supabase caps each query
router.get('/', async (req, res) => {
  const messages = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await req.supabase.from('trip_messages').select('*')
      .eq('trip_id', req.params.tripId).order('created_at').range(from, from + 999)
    if (error) {
      console.error('Chat load error:', error.code, error.message)
      const missing = ['42P01', 'PGRST205'].includes(error.code)
      return sendError(res, 500, missing
        ? 'Chat is not set up yet. Run supabase/migrations/20261212_chat_and_profile.sql in the Supabase SQL Editor.'
        : `Could not load messages: ${error.message}`)
    }
    messages.push(...data)
    if (data.length < 1000) break
  }
  return sendOk(res, 200, 'Messages loaded.', { messages })
})

router.post('/', async (req, res) => {
  const body = String(req.body?.body || '').trim()
  if (!body || body.length > 2000) return sendError(res, 400, 'Message must be 1 to 2000 characters.')
  const { error } = await req.supabase.from('trip_messages')
    .insert({ trip_id: req.params.tripId, sender_id: req.user.id, body })
  if (error) return sendError(res, 500, 'Could not send the message.')
  return sendOk(res, 201, 'Message sent.')
})

export default router
