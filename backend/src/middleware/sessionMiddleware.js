
import { createClient } from '@supabase/supabase-js';
import { supabase } from '../config/supabaseClient.js';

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
    req.supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_ANON_KEY,
      {
        global: {
          headers: {
            Authorization: `Bearer ${token}`
          }
        },
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false
        }
      }
    );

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
