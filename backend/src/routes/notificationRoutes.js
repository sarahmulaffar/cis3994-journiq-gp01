import express from 'express'
import { verifySession } from '../middleware/sessionMiddleware.js'
import { sendOk, sendError, isUuid } from '../utils/http.js'

const router = express.Router()
router.use(verifySession)

router.get('/', async (req, res) => {
  const { data, error } = await req.supabase.from('notifications').select('*')
    .eq('user_id', req.user.id).order('created_at', { ascending: false }).limit(30)
  if (error) return sendOk(res, 200, 'No notifications yet.', { notifications: [], unread: 0 })
  return sendOk(res, 200, 'Loaded.', { notifications: data, unread: data.filter((n) => !n.read_at).length })
})

router.post('/read-all', async (req, res) => {
  const { error } = await req.supabase.from('notifications').update({ read_at: new Date().toISOString() })
    .eq('user_id', req.user.id).is('read_at', null)
  return error ? sendError(res, 500, 'Could not update notifications.') : sendOk(res, 200, 'Marked as read.')
})

router.post('/:id/read', async (req, res) => {
  if (!isUuid(req.params.id)) return sendError(res, 400, 'Invalid id.')
  const { error } = await req.supabase.from('notifications').update({ read_at: new Date().toISOString() })
    .eq('notification_id', req.params.id).is('read_at', null)
  return error ? sendError(res, 500, 'Could not update the notification.') : sendOk(res, 200, 'Marked as read.')
})

export default router
