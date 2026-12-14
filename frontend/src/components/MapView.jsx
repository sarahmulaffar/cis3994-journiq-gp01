import { useEffect, useRef, useState } from 'react'
import OsmEmbed from './OsmEmbed'
import {
  loadGoogleMaps, hasMapsKey, mapsSearchUrl, mapsKeyProblem, explainMapsError, AUTH_FAILURE_MESSAGE,
} from '../services/googleMaps'

const SRI_LANKA = { lat: 7.8731, lng: 80.7718 }

// Google Map with one marker. When `editable`, the marker can be dragged / the map clicked.
function MapView({ lat, lng, title, editable = false, onPick, className = 'h-72' }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const markerRef = useRef(null)
  const onPickRef = useRef(onPick)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)

  useEffect(() => { onPickRef.current = onPick }, [onPick])

  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng)

  // Google reports a bad key / billing / restriction problem through this event
  useEffect(() => {
    const onAuthFailure = () => setError(AUTH_FAILURE_MESSAGE)
    window.addEventListener('maps-auth-failure', onAuthFailure)
    return () => window.removeEventListener('maps-auth-failure', onAuthFailure)
  }, [])

  // Create the map once
  useEffect(() => {
    if (!hasMapsKey) return undefined
    let cancelled = false

    loadGoogleMaps()
      .then(async (maps) => {
        const { Map } = await maps.importLibrary('maps')
        const { AdvancedMarkerElement } = await maps.importLibrary('marker')
        if (cancelled || !containerRef.current) return

        const start = hasCoords ? { lat, lng } : SRI_LANKA
        const map = new Map(containerRef.current, {
          center: start,
          zoom: hasCoords ? 11 : 7,
          mapId: 'DEMO_MAP_ID',
          streetViewControl: false,
          mapTypeControl: false,
        })

        const marker = new AdvancedMarkerElement({
          map: hasCoords ? map : null,
          position: start,
          title: title || 'Destination',
          gmpDraggable: editable,
        })

        if (editable) {
          marker.addListener('dragend', () => {
            const p = marker.position
            onPickRef.current?.({ lat: Number(p.lat), lng: Number(p.lng) })
          })
          map.addListener('click', (e) => {
            marker.position = e.latLng
            marker.map = map
            onPickRef.current?.({ lat: e.latLng.lat(), lng: e.latLng.lng() })
          })
        }

        mapRef.current = map
        markerRef.current = marker
        setReady(true)
      })
      .catch((err) => !cancelled && setError(explainMapsError(err)))

    return () => {
      cancelled = true
      if (markerRef.current) markerRef.current.map = null
      mapRef.current = null
      markerRef.current = null
      setReady(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the marker in sync with new coordinates
  useEffect(() => {
    if (!ready || !hasCoords || !mapRef.current || !markerRef.current) return
    markerRef.current.position = { lat, lng }
    markerRef.current.map = mapRef.current
    mapRef.current.panTo({ lat, lng })
  }, [lat, lng, ready, hasCoords])

  if ((!hasMapsKey || error) && hasCoords) {
    // No Google map available: still show where the destination is (OpenStreetMap)
    return (
      <div>
        <OsmEmbed
          points={[{ lat, lng }]}
          className={className}
          note={error || mapsKeyProblem || 'Showing an OpenStreetMap preview. Add VITE_GOOGLE_MAPS_API_KEY for the interactive Google map.'}
        />
        {title && (
          <a href={mapsSearchUrl(title)} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-semibold text-sky-700 hover:underline">
            Open “{title}” in Google Maps ↗
          </a>
        )}
      </div>
    )
  }

  if (!hasMapsKey || error) {
    return (
      <div className={`grid ${className} place-content-center justify-items-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center`}>
        <p className="max-w-md text-sm text-slate-500">
          {error || mapsKeyProblem || 'Add VITE_GOOGLE_MAPS_API_KEY to show the interactive map.'}
        </p>
        {title && (
          <a
            href={mapsSearchUrl(title)}
            target="_blank"
            rel="noreferrer"
            className="mt-3 text-sm font-semibold text-sky-700 hover:underline"
          >
            Open “{title}” in Google Maps ↗
          </a>
        )}
      </div>
    )
  }

  return <div ref={containerRef} className={`${className} w-full overflow-hidden rounded-2xl border border-slate-200`} />
}

export default MapView
