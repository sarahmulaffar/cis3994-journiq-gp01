import {
  createAuthenticatedClient,
  supabase,
} from '../config/supabaseClient.js';

export const verifySession = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. No authentication token provided.',
        data: null
      });
    }

    const token = authHeader.split(' ')[1];

    // Verify the user's access token
    const { data: { user }, error } = await supabase.auth.getUser(token);

    if (error || !user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired session token.',
        data: null
      });
    }

    // Create a Supabase client using the authenticated user's token
    req.supabase = createAuthenticatedClient(token);

    req.user = user;

    // An admin can suspend / deactivate an account: stop that account straight away,
    // even if it still holds a valid token.
    const { data: profile } = await req.supabase
      .from('users')
      .select('account_status')
      .eq('user_id', user.id)
      .maybeSingle();

    if (profile?.account_status && profile.account_status !== 'active') {
      return res.status(403).json({
        success: false,
        message: `This account has been ${profile.account_status}. Contact a Journiq administrator.`,
        data: null
      });
    }

    next();

  } catch (err) {
    console.error('Session verification error:', err.message);

    return res.status(500).json({
      success: false,
      message: 'Internal server error during session verification.',
      data: null
    });
  }
};