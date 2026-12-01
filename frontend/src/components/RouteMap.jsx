import { useEffect, useRef, useState } from 'react'
import OsmEmbed from './OsmEmbed'
import { loadGoogleMaps, hasMapsKey, explainMapsError, AUTH_FAILURE_MESSAGE } from '../services/googleMaps'

const SRI_LANKA = { lat: 7.8731, lng: 80.7718 }

// Map with numbered pins joined by a line, in route order.
function RouteMap({ stops, className = 'h-96' }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const libsRef = useRef(null)
  const overlaysRef = useRef({ markers: [], line: null })
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  // Create the map once
  useEffect(() => {
    if (!hasMapsKey) return undefined
    let cancelled = false
    const overlays = overlaysRef.current

    loadGoogleMaps()
      .then(async (maps) => {
        const { Map, Polyline } = await maps.importLibrary('maps')
        const { AdvancedMarkerElement } = await maps.importLibrary('marker')
        const { LatLngBounds } = await maps.importLibrary('core')
        if (cancelled || !containerRef.current) return

        mapRef.current = new Map(containerRef.current, {
          center: SRI_LANKA, zoom: 7, mapId: 'DEMO_MAP_ID',
          streetViewControl: false, mapTypeControl: false,
        })
        libsRef.current = { Polyline, AdvancedMarkerElement, LatLngBounds }
        setReady(true)
      })
      .catch((err) => !cancelled && setError(explainMapsError(err)))

    const onAuthFailure = () => setError(AUTH_FAILURE_MESSAGE)
    window.addEventListener('maps-auth-failure', onAuthFailure)

    return () => {
      cancelled = true
      window.removeEventListener('maps-auth-failure', onAuthFailure)
      overlays.markers.forEach((m) => { m.map = null })
      overlays.line?.setMap(null)
      overlays.markers = []
      overlays.line = null
      mapRef.current = null
      setReady(false)
    }
  }, [])

  // Redraw pins + route line whenever the stops change
  useEffect(() => {
    if (!ready || !mapRef.current) return
    const map = mapRef.current
    const { Polyline, AdvancedMarkerElement, LatLngBounds } = libsRef.current
    const overlays = overlaysRef.current

    overlays.markers.forEach((m) => { m.map = null })
    overlays.line?.setMap(null)
    overlays.markers = []

    const points = stops.map((s) => ({ lat: Number(s.lat), lng: Number(s.lng) }))

    overlays.markers = stops.map((stop, i) => {
      const pin = document.createElement('div')
      pin.textContent = String(i + 1)
      pin.style.cssText =
        'width:30px;height:30px;border-radius:50%;background:#102d4e;color:#fff;font:600 13px sans-serif;' +
        'display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)'
      return new AdvancedMarkerElement({ map, position: points[i], title: stop.title, content: pin })
    })

    overlays.line = points.length > 1
      ? new Polyline({ map, path: points, strokeColor: '#0ea5e9', strokeOpacity: 0.9, strokeWeight: 4, geodesic: true })
      : null

    if (points.length === 1) {
      map.setCenter(points[0])
      map.setZoom(12)
    } else if (points.length > 1) {
      const bounds = new LatLngBounds()
      points.forEach((p) => bounds.extend(p))
      map.fitBounds(bounds, 60)
    }
  }, [ready, stops])

  if ((!hasMapsKey || error) && stops.length > 0) {
    return (
      <OsmEmbed
        points={stops}
        className={className}
        note={error || 'Showing an OpenStreetMap preview of your stops. Add VITE_GOOGLE_MAPS_API_KEY for numbered pins and the route line.'}
      />
    )
  }

  if (!hasMapsKey || error) {
    return (
      <div className={`grid ${className} place-content-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center`}>
        <p className="max-w-md text-sm text-slate-500">
          {error || 'Add a valid VITE_GOOGLE_MAPS_API_KEY to see your stops on the map.'}
        </p>
      </div>
    )
  }

  return <div ref={containerRef} className={`${className} w-full overflow-hidden rounded-2xl border border-slate-200`} />
}

export default RouteMap
