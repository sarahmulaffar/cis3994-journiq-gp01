import { useEffect, useRef } from 'react'

// Calls `fn` on mount and then every `ms` while the tab is visible.
// Gives the shared trip workspace near real-time updates until Realtime is added.
export default function usePolling(fn, ms = 10000, enabled = true) {
  const saved = useRef(fn)
  useEffect(() => { saved.current = fn }, [fn])

  useEffect(() => {
    if (!enabled) return undefined
    saved.current()
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') saved.current()
    }, ms)
    return () => clearInterval(id)
  }, [ms, enabled])
}
