import express from 'express'
import { verifySession } from '../middleware/sessionMiddleware.js'
import { requireAdmin } from '../middleware/adminMiddleware.js'
import {
  getAdminTrips, getTripReports, reviewTripReport,
  getAdminActivity, getExpenseReview, reviewExpenseFlag, getTaskStats,
  getUsers, updateUserStatus, getAnalytics,
} from '../controllers/adminController.js'

const router = express.Router()
router.use(verifySession, requireAdmin)

router.get('/users', getUsers)
router.patch('/users/:userId', updateUserStatus)
router.get('/analytics', getAnalytics)
router.get('/trips', getAdminTrips)
router.get('/reports', getTripReports)
router.patch('/reports/:reportId', reviewTripReport)
router.get('/activity', getAdminActivity)
router.get('/task-stats', getTaskStats)
router.get('/expenses', getExpenseReview)
router.patch('/expense-flags/:flagId', reviewExpenseFlag)

export default router
