import express from 'express';
import { verifySession } from '../middleware/sessionMiddleware.js';
import { requireMember } from '../utils/tripAccess.js';
import { getDocuments, uploadDocument, deleteDocument } from '../controllers/documentController.js';

const router = express.Router({ mergeParams: true });
router.use(verifySession, requireMember);

router.get('/', getDocuments);
router.post('/', uploadDocument);
router.delete('/:documentId', deleteDocument);

export default router;
