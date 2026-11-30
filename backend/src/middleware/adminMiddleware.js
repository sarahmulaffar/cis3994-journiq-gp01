import { sendError } from '../utils/http.js'

// Requires an authenticated user whose public.users.is_admin flag is true.
export const requireAdmin = async (req, res, next) => {
  try {
    const { data, error } = await req.supabase
      .from('users')
      .select('user_id, is_admin, account_status')
      .eq('user_id', req.user.id)
      .maybeSingle()

    if (error) return sendError(res, 500, 'Could not verify administrator access.')
    if (!data?.is_admin || data.account_status !== 'active') {
      return sendError(res, 403, 'Administrator access is required.')
    }

    req.adminProfile = data
    next()
  } catch (err) {
    console.error('Admin check error:', err.message)
    return sendError(res, 500, 'Failed to verify administrator access.')
  }
}
