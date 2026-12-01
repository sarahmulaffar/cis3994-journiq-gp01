import express from 'express';
import { getStops, createStop, updateStop, reorderStops, deleteStop } from '../controllers/stopController.js';
import { verifySession } from '../middleware/sessionMiddleware.js';
import { requireMember } from '../utils/tripAccess.js';

// Mounted at /api/trips/:tripId/stops
const router = express.Router({ mergeParams: true });
router.use(verifySession, requireMember);

router.get('/', getStops);
router.post('/', createStop);
router.put('/', reorderStops);
router.put('/:stopId', updateStop);
router.patch('/:stopId', updateStop);
router.delete('/:stopId', deleteStop);

export default router;