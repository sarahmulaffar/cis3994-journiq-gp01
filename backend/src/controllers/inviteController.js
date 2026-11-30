import crypto from 'crypto';
import { sendError, sendOk, isUuid } from '../utils/http.js';
import { canManage } from '../utils/tripAccess.js';

const MAX_DAYS = 30;

// POST /api/trips/:tripId/invites   body: { role?, expiresInDays?, maxUses? }
export const createInvite = async (req, res) => {
  try {
    if (!canManage(req.membership)) {
      return sendError(res, 403, 'Only trip owners and editors can create invite links.');
    }
    const { role = 'viewer', expiresInDays = 7, maxUses = null } = req.body;

    if (!['editor', 'viewer'].includes(role)) return sendError(res, 400, 'Invalid member role.');

    const days = Number(expiresInDays);
    if (!Number.isFinite(days) || days < 1 || days > MAX_DAYS) {
      return sendError(res, 400, `Link expiry must be between 1 and ${MAX_DAYS} days.`);
    }
    let uses = null;
    if (maxUses !== null && maxUses !== '') {
      uses = Number(maxUses);
      if (!Number.isInteger(uses) || uses < 1 || uses > 1000) {
        return sendError(res, 400, 'Maximum uses must be a whole number between 1 and 1000.');
      }
    }

    const { data, error } = await req.supabase
      .from('trip_invites')
      .insert({
        trip_id: req.params.tripId,
        token: crypto.randomBytes(24).toString('base64url'),
        role,
        created_by: req.user.id,
        expires_at: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString(),
        max_uses: uses,
      })
      .select('invite_id, token, role, expires_at, max_uses, uses, revoked, created_at')
      .single();

    if (error) {
      console.error('Create invite error:', error.message);
      return sendError(res, 400, 'Could not create the invite link. Ask the DBA to run 20261129_invites_route_profile.sql.');
    }
    return sendOk(res, 201, 'Invite link created.', { invite: data });
  } catch (err) {
    console.error('Create invite error:', err.message);
    return sendError(res, 500, 'Failed to create invite link.');
  }
};

// GET /api/trips/:tripId/invites  -> active links only
export const listInvites = async (req, res) => {
  try {
    if (!canManage(req.membership)) {
      return sendError(res, 403, 'Only trip owners and editors can see invite links.');
    }
    const { data, error } = await req.supabase
      .from('trip_invites')
      .select('invite_id, token, role, expires_at, max_uses, uses, revoked, created_at')
      .eq('trip_id', req.params.tripId)
      .eq('revoked', false)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });
    if (error) return sendError(res, 400, error.message);

    const active = (data || []).filter((i) => i.max_uses === null || i.uses < i.max_uses);
    return sendOk(res, 200, 'Invite links retrieved.', { invites: active });
  } catch (err) {
    console.error('List invites error:', err.message);
    return sendError(res, 500, 'Failed to load invite links.');
  }
};

// DELETE /api/trips/:tripId/invites/:inviteId -> revoke
export const revokeInvite = async (req, res) => {
  try {
    if (!canManage(req.membership)) {
      return sendError(res, 403, 'Only trip owners and editors can revoke invite links.');
    }
    const { tripId, inviteId } = req.params;
    if (!isUuid(inviteId)) return sendError(res, 400, 'Invalid invite id.');

    const { data, error } = await req.supabase
      .from('trip_invites')
      .update({ revoked: true })
      .eq('invite_id', inviteId)
      .eq('trip_id', tripId)
      .select('invite_id')
      .maybeSingle();
    if (error) return sendError(res, 400, error.message);
    if (!data) return sendError(res, 404, 'Invite link not found.');

    return sendOk(res, 200, 'Invite link revoked.');
  } catch (err) {
    console.error('Revoke invite error:', err.message);
    return sendError(res, 500, 'Failed to revoke invite link.');
  }
};

const validToken = (t) => typeof t === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(t);

// GET /api/invites/:token  -> what the invite is for (any logged-in user)
export const previewInvite = async (req, res) => {
  try {
    if (!validToken(req.params.token)) return sendError(res, 404, 'This invite link is invalid or has expired.');

    const { data, error } = await req.supabase.rpc('get_invite_preview', { p_token: req.params.token });
    if (error) return sendError(res, 400, error.message);
    if (!data || data.length === 0) return sendError(res, 404, 'This invite link is invalid or has expired.');

    return sendOk(res, 200, 'Invite found.', { invite: data[0] });
  } catch (err) {
    console.error('Preview invite error:', err.message);
    return sendError(res, 500, 'Failed to read invite link.');
  }
};

// POST /api/invites/:token/join
export const joinWithInvite = async (req, res) => {
  try {
    if (!validToken(req.params.token)) return sendError(res, 404, 'This invite link is invalid or has expired.');

    const { data, error } = await req.supabase.rpc('join_trip_by_invite', { p_token: req.params.token });
    if (error) {
      const expired = /invalid or has expired/i.test(error.message);
      return sendError(res, expired ? 410 : 400, expired ? 'This invite link is invalid or has expired.' : error.message);
    }
    return sendOk(res, 200, 'You have joined the trip.', { tripId: data });
  } catch (err) {
    console.error('Join invite error:', err.message);
    return sendError(res, 500, 'Failed to join the trip.');
  }
};
