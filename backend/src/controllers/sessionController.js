export const logout = async (req, res) => {
  try {
    // Revoke only this session on Supabase (the old code never revoked anything)
    const token = req.headers.authorization?.split(' ')[1];
    try {
      await fetch(`${process.env.SUPABASE_URL}/auth/v1/logout?scope=local`, {
        method: 'POST',
        headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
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


export const getSessionUser = (req, res) => {
  return res.status(200).json({
    success: true,
    message: 'User session is active.',
    data: {
      user: req.user
    }
  });
};
