import { createClient } from '@supabase/supabase-js'

// Used ONLY for live updates (Supabase Realtime). All data still goes through the Express API.
// The anon key is public by design; row-level security protects the data.
const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const realtimeEnabled = Boolean(url && anonKey && !String(url).includes('your_'))

export const realtimeClient = realtimeEnabled
  ? createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 10 } },
    })
  : null
