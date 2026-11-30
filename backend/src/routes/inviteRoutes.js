import express from 'express';
import { createInvite, listInvites, revokeInvite, previewInvite, joinWithInvite } from '../controllers/inviteController.js';
import { verifySession } from '../middleware/sessionMiddleware.js';
import { requireMember } from '../utils/tripAccess.js';

// Trip owners/editors manage links: mounted at /api/trips/:tripId/invites
export const tripInviteRouter = express.Router({ mergeParams: true });
tripInviteRouter.use(verifySession, requireMember);
tripInviteRouter.get('/', listInvites);
tripInviteRouter.post('/', createInvite);
tripInviteRouter.delete('/:inviteId', revokeInvite);

// Anyone logged in can open / use a link: mounted at /api/invites
export const inviteRouter = express.Router();
inviteRouter.use(verifySession);
inviteRouter.get('/:token', previewInvite);
inviteRouter.post('/:token/join', joinWithInvite);
