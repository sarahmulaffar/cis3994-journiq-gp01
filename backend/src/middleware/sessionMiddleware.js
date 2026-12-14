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

    const { data: profile, error: profileError } = await req.supabase
      .from('users')
      .select('account_status')
      .eq('user_id', user.id)
      .maybeSingle();

    if (profileError) {
      console.error('Session profile lookup error:', profileError.message);
      return res.status(500).json({
        success: false,
        message: 'Could not verify the user account status.',
        data: null
      });
    }
    if (!profile || profile.account_status !== 'active') {
      return res.status(403).json({
        success: false,
        message: profile?.account_status
          ? `This account has been ${profile.account_status}. Contact a Journiq administrator.`
          : 'An active user account is required.',
        data: null
      });
    }

    req.user = user;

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