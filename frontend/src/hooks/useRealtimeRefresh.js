import { useEffect, useRef, useState } from 'react'
import { realtimeClient, realtimeEnabled } from '../services/supabaseClient'

// Subscribes to Supabase Realtime changes for one trip and calls `onChange`
// (usually the "reload data" function) whenever a row changes.
// Returns true while the live connection is active, so callers can slow down polling.
export default function useRealtimeRefresh({ tables, tripId, accessToken, onChange }) {
  const callback = useRef(onChange)
  const [connected, setConnected] = useState(false)
  const tableKey = tables.join(',')

  useEffect(() => { callback.current = onChange }, [onChange])

  useEffect(() => {
    if (!realtimeEnabled || !tripId || !accessToken) return undefined

    realtimeClient.realtime.setAuth(accessToken) // row-level security applies to this user

    let timer
    const fire = () => {
      clearTimeout(timer)
      timer = setTimeout(() => callback.current?.(), 250) // merge bursts of changes
    }

    const channel = realtimeClient.channel(`trip-${tripId}-${tableKey}`)
    tableKey.split(',').forEach((table) => {
      const filter = `trip_id=eq.${tripId}`
      channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter }, fire)
      channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter }, fire)
      // Supabase cannot filter DELETE events, so reload on any delete (cheap and safe)
      channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, fire)
    })
    channel.subscribe((status) => setConnected(status === 'SUBSCRIBED'))

    return () => {
      clearTimeout(timer)
      setConnected(false)
      realtimeClient.removeChannel(channel)
    }
  }, [tripId, accessToken, tableKey])

  return connected
}
