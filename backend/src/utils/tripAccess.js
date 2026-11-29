import { sendError, isUuid } from './http.js';

// Active membership of the logged-in user in a trip (or null)
export const getMembership = async (supabase, tripId, userId) => {
  const { data, error } = await supabase
    .from('trip_members')
    .select('membership_id, user_id, role')
    .eq('trip_id', tripId)
    .eq('user_id', userId)
    .is('left_at', null)
    .maybeSingle();

  if (error) throw error;
  return data;
};

export const canManage = (membership) =>
  Boolean(membership) && ['owner', 'editor'].includes(membership.role);

// Express middleware: requires :tripId and active membership. Sets req.membership.
export const requireMember = async (req, res, next) => {
  try {
    const { tripId } = req.params;
    if (!isUuid(tripId)) return sendError(res, 400, 'Invalid trip id.');

    const membership = await getMembership(req.supabase, tripId, req.user.id);
    if (!membership) return sendError(res, 403, 'You are not a member of this trip.');

    req.membership = membership;
    next();
  } catch (err) {
    console.error('Membership check error:', err.message);
    return sendError(res, 500, 'Failed to verify trip membership.');
  }
};

// Active member ids for a trip, as a Set
export const getActiveMemberIds = async (supabase, tripId) => {
  const { data, error } = await supabase
    .from('trip_members')
    .select('membership_id')
    .eq('trip_id', tripId)
    .is('left_at', null);
  if (error) throw error;
  return new Set((data || []).map((m) => m.membership_id));
};
