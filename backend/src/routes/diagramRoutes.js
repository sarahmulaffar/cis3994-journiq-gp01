import express from 'express'
import { verifySession } from '../middleware/sessionMiddleware.js'
import { requireMember } from '../utils/tripAccess.js'
import { reportTrip, requestCalendarSync, getCalendarSyncRequests, getTripActivity, flagExpense, getCalendarEvents, downloadCalendar } from '../controllers/diagramController.js'

const router = express.Router({ mergeParams: true })
router.use(verifySession, requireMember)

router.post('/report', reportTrip)
router.post('/calendar-sync', requestCalendarSync)
router.get('/calendar-sync', getCalendarSyncRequests)
router.get('/calendar-events', getCalendarEvents)
router.get('/calendar.ics', downloadCalendar)
router.get('/activity', getTripActivity)
router.post('/expenses/:expenseId/flag', flagExpense)

export default router
