// Loads the Google Maps JavaScript API once and exposes small helpers.
// In Google Cloud enable "Maps JavaScript API" and "Geocoding API", turn billing on,
// and allow http://localhost:5173/* in the key's website restrictions.

const RAW_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim()

// Real browser keys start with "AIza". Blank values and placeholders such as
// "your_maps_key" (copied from .env.example) are treated as "no key".
const KEY = /^AIza[0-9A-Za-z_-]{30,}$/.test(RAW_KEY) ? RAW_KEY : ''

export const hasMapsKey = Boolean(KEY)

// Place search always works: with a Google key it uses Google's Geocoder, without one it
// falls back to OpenStreetMap's free Nominatim search.
export const canGeocode = true

export const mapsKeyProblem =
  RAW_KEY && !KEY
    ? 'The Google Maps key in frontend/.env is still a placeholder. Paste your real key (it starts with "AIza") or leave the value empty.'
    : ''

export const AUTH_FAILURE_MESSAGE =
  'Google rejected the Maps API key. In Google Cloud: enable "Maps JavaScript API" and "Geocoding API", turn billing on, and allow http://localhost:5173/* in the key\'s website restrictions. Then reload this page.'

let loader = null
let authFailed = false

// Google calls this global when the key is invalid, restricted or billing is off
if (typeof window !== 'undefined') {
  window.gm_authFailure = () => {
    authFailed = true
    window.dispatchEvent(new Event('maps-auth-failure'))
  }
}

export const explainMapsError = (err) =>
  authFailed ? AUTH_FAILURE_MESSAGE : err?.message || 'Google Maps could not be loaded.'

export function loadGoogleMaps() {
  if (!KEY) {
    return Promise.reject(new Error(mapsKeyProblem || 'Google Maps API key is missing (VITE_GOOGLE_MAPS_API_KEY).'))
  }
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google.maps)

  if (!loader) {
    loader = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = `https://maps.googleapis.com/maps/api/js?key=${KEY}&loading=async&v=weekly`
      script.async = true
      script.onload = () => resolve(window.google.maps)
      script.onerror = () => {
        loader = null
        reject(new Error('Failed to load Google Maps. Check your internet connection.'))
      }
      document.head.appendChild(script)
    })
  }
  return loader
}

// Free OpenStreetMap search used when there is no Google Maps key
async function geocodeWithNominatim(address) {
  let response
  try {
    response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(address)}`,
      { headers: { Accept: 'application/json' } }
    )
  } catch (err) {
    throw new Error('Could not reach the place search. Check your internet connection.', { cause: err })
  }
  if (!response.ok) throw new Error('The place search is busy right now. Try again in a moment.')
  const results = await response.json().catch(() => [])
  const best = results?.[0]
  if (!best) throw new Error('Could not find that place on the map.')
  return {
    lat: Number(best.lat),
    lng: Number(best.lon),
    placeId: best.osm_id ? `osm:${best.osm_type || 'x'}:${best.osm_id}` : null,
    formattedAddress: best.display_name,
  }
}

// Turn "Ella, Sri Lanka" into coordinates
export async function geocodeAddress(address) {
  if (!KEY) return geocodeWithNominatim(address)
  try {
    const maps = await loadGoogleMaps()
    const { Geocoder } = await maps.importLibrary('geocoding')
    const response = await new Geocoder().geocode({ address })

    if (!response?.results?.length) {
      throw new Error(authFailed ? AUTH_FAILURE_MESSAGE : 'Could not find that place on the map.')
    }

    const best = response.results[0]
    return {
      lat: best.geometry.location.lat(),
      lng: best.geometry.location.lng(),
      placeId: best.place_id,
      formattedAddress: best.formatted_address,
    }
  } catch (err) {
    if (err?.code === 'ZERO_RESULTS') throw new Error('Could not find that place on the map.', { cause: err })
    if (err?.code === 'REQUEST_DENIED') {
      throw new Error('Google denied the request. Enable the "Geocoding API" for your key and make sure billing is on.', { cause: err })
    }
    throw new Error(explainMapsError(err), { cause: err })
  }
}

export const mapsSearchUrl = (query) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
