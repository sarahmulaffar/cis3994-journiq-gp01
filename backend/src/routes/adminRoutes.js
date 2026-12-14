import express from 'express'
import { verifySession } from '../middleware/sessionMiddleware.js'
import { requireAdmin } from '../middleware/adminMiddleware.js'
import {
  getAdminUsers, updateAdminUser,
  getAdminTrips, getTripReports, reviewTripReport,
  getAdminActivity, getExpenseReview, reviewExpenseFlag, getTaskStats,
  getAnalytics,
} from '../controllers/adminController.js'

const router = express.Router()
router.use(verifySession, requireAdmin)

router.get('/users', getAdminUsers)
router.patch('/users/:userId', updateAdminUser)
router.get('/analytics', getAnalytics)
router.get('/trips', getAdminTrips)
router.get('/reports', getTripReports)
router.patch('/reports/:reportId', reviewTripReport)
router.get('/activity', getAdminActivity)
router.get('/task-stats', getTaskStats)
router.get('/expenses', getExpenseReview)
router.patch('/expense-flags/:flagId', reviewExpenseFlag)

export default router
