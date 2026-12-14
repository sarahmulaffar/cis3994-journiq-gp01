import express from 'express';
import { verifySession } from '../middleware/sessionMiddleware.js';
import { requireMember } from '../utils/tripAccess.js';
import { getMessages, sendMessage } from '../controllers/chatController.js';

const router = express.Router({ mergeParams: true });
router.use(verifySession, requireMember);

router.get('/', getMessages);
router.post('/', sendMessage);

export default router;
