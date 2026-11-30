export const logout = async (req, res) => {
  try {
    // Revoke only this session on Supabase
    const token = req.headers.authorization?.split(' ')[1];

    try {
      await fetch(`${process.env.SUPABASE_URL}/auth/v1/logout?scope=local`, {
        method: 'POST',
        headers: {
          apikey: process.env.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`
        },
        signal: AbortSignal.timeout(5000),
      });
    } catch (err) {
      console.error('Logout revoke failed (session discarded locally):', err.message);
    }

    return res.status(200).json({
      success: true,
      message: 'Successfully logged out.',
      data: null
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: 'Server error during logout.',
      data: null
    });
  }
};

export const getSessionUser = async (req, res) => {
  try {
    const { data: profile } = await req.supabase
      .from('users')
      .select('user_id, email, full_name, username, is_admin, account_status')
      .eq('user_id', req.user.id)
      .maybeSingle();

    return res.status(200).json({
      success: true,
      message: 'User session is active.',
      data: {
        user: {
          ...req.user,
          ...(profile
            ? {
                is_admin: profile.is_admin,
                account_status: profile.account_status,
                full_name: profile.full_name,
                username: profile.username
              }
            : {})
        }
      }
    });
  } catch (err) {
    return res.status(200).json({
      success: true,
      message: 'User session is active.',
      data: {
        user: req.user
      }
    });
  }
};