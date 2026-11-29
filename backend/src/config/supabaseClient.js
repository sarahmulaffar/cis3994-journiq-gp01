import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

const authOptions = {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

// Shared client: only used to verify tokens (getUser). Never use it to sign users in.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, authOptions);

// Client that acts as the logged-in user (row-level security applies)
export const createAuthenticatedClient = (accessToken) =>
    createClient(supabaseUrl, supabaseAnonKey, {
        ...authOptions,
        global: {
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
        },
    });

// A fresh client per sign-in / sign-up / refresh so one person's session
// can never leak into another person's request.
export const createAuthClient = () => createClient(supabaseUrl, supabaseAnonKey, authOptions);
