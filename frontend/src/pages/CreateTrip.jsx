import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { tripApi, stopApi, documentApi } from '../services/api'
import { geocodeAddress, hasMapsKey } from '../services/googleMaps'
import {
  DOC_ACCEPT,
  MAX_DOC_BYTES,
  fileToBase64,
  formatFileSize,
  imageToCoverDataUrl,
} from '../utils/files'
import { initials } from '../utils/format'
import journiqLogo from '../assets/journiq-logo.jpeg'

// Layout follows the Figma "Create Trip" screen:
// cover image on top, then Trip Name / Destination / dates on the left and
// Add places / Add members / Upload Documents on the right.
// Optional background photo: put your Figma beach image at frontend/public/create-trip-bg.jpg
const pageStyle = {
  backgroundImage:
    "url('/create-trip-bg.jpg'), linear-gradient(to bottom, #8fc4f2 0%, #6aa9e0 35%, #3f86c4 60%, #2c6ea8 80%, #e7d8b8 100%)",
  backgroundSize: 'cover',
  backgroundPosition: 'center',
}

const labelClass =
  'font-serif text-base font-semibold text-[#0d2a4a]'

const inputClass =
  'w-full rounded-lg border border-white/70 bg-white/95 px-3 py-2 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-[#102d4e] focus:ring-2 focus:ring-sky-200'

function CreateTrip() {
  const { accessToken, user } = useAuth()
  const navigate = useNavigate()

  const coverInputRef = useRef(null)
  const docInputRef = useRef(null)

  const [title, setTitle] = useState('')
  const [destination, setDestination] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [coverImage, setCoverImage] = useState('')
  const [places, setPlaces] = useState(['', ''])
  const [members, setMembers] = useState(['', ''])
  const [documents, setDocuments] = useState([])
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState([])
  const [createdTripId, setCreatedTripId] = useState(null)
  const [isSaving, setIsSaving] = useState(false)

  const displayName =
    user?.user_metadata?.full_name ||
    user?.full_name ||
    user?.name ||
    user?.email?.split('@')[0] ||
    ''

  const updateList = (setter) => (index, value) =>
    setter((list) =>
      list.map((item, i) => (i === index ? value : item))
    )

  const setPlace = updateList(setPlaces)
  const setMember = updateList(setMembers)

  const pickCover = async (event) => {
    const file = event.target.files[0]
    event.target.value = ''

    if (!file) return

    try {
      setError('')
      setCoverImage(await imageToCoverDataUrl(file))
    } catch (err) {
      setError(err.message)
    }
  }

  const pickDocuments = (event) => {
    const picked = [...event.target.files]
    event.target.value = ''

    const tooBig = picked.filter(
      (f) => f.size > MAX_DOC_BYTES
    )

    if (tooBig.length) {
      setError(
        `${tooBig.map((f) => f.name).join(', ')} is larger than 5 MB and was skipped.`
      )
    }

    setDocuments((current) => [
      ...current,
      ...picked.filter((f) => f.size <= MAX_DOC_BYTES),
    ])
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')

    if (!title.trim() || !destination.trim()) {
      setError('Trip name and destination are required.')
      return
    }

    if (startDate && endDate && endDate < startDate) {
      setError('End date cannot be earlier than start date.')
      return
    }

    setIsSaving(true)

    try {
      // Locate the destination on the map when a Google Maps key is configured
      const payload = {
        title: title.trim(),
        destination: destination.trim(),
        start_date: startDate || null,
        end_date: endDate || null,
        visibility: 'private',
      }

      if (coverImage) {
        payload.cover_image = coverImage
      }

      if (hasMapsKey) {
        try {
          const place = await geocodeAddress(
            destination.trim()
          )

          Object.assign(payload, {
            dest_lat: place.lat,
            dest_lng: place.lng,
            place_id: place.placeId,
          })
        } catch {
          // The trip can still be saved without map coordinates
        }
      }

      const result = await tripApi.createTrip(
        accessToken,
        payload
      )

      const tripId = result.data.trip.trip_id
      const problems = []

      // Places -> route stops on the trip map
      for (const name of places
        .map((p) => p.trim())
        .filter(Boolean)) {
        if (!hasMapsKey) {
          problems.push(
            `"${name}" was not added: add a Google Maps key to place stops on the map.`
          )
          continue
        }

        try {
          const place = await geocodeAddress(name)

          await stopApi.create(accessToken, tripId, {
            title: name,
            location: place.formattedAddress,
            lat: place.lat,
            lng: place.lng,
            place_id: place.placeId,
          })
        } catch (err) {
          problems.push(
            `Place "${name}": ${err.message}`
          )
        }
      }

      // Members -> invited by username or email
      for (const who of members
        .map((m) => m.trim())
        .filter(Boolean)) {
        try {
          await tripApi.addMember(accessToken, tripId, {
            email: who,
            role: 'editor',
          })
        } catch (err) {
          problems.push(
            `Member "${who}": ${err.message}`
          )
        }
      }

      // Documents -> trip document storage
      for (const file of documents) {
        try {
          await documentApi.upload(accessToken, tripId, {
            fileName: file.name,
            fileType: file.type,
            data: await fileToBase64(file),
          })
        } catch (err) {
          problems.push(
            `Document "${file.name}": ${err.message}`
          )
        }
      }

      if (problems.length === 0) {
        navigate(`/trips/${tripId}`)
        return
      }

      setWarnings(problems)
      setCreatedTripId(tripId)
    } catch (err) {
      setError(
        err.message || 'Could not create the trip.'
      )
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="min-h-screen" style={pageStyle}>
      <header className="flex items-center justify-between bg-[#102d4e]/95 px-5 py-3 shadow-md">
        <div className="flex items-center gap-3">
          <img
            src={journiqLogo}
            alt="Journiq"
            className="h-11 w-11 rounded-full bg-white object-contain p-0.5"
          />

          <h1 className="font-serif text-2xl font-bold text-white">
            Create Trip
          </h1>
        </div>

        <div className="flex items-center gap-4">
          <Link
            to="/trips"
            className="text-sm font-semibold text-sky-100 hover:underline"
          >
            ← My trips
          </Link>

          <Link
            to="/profile"
            title={displayName}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 text-sm font-bold text-[#102d4e]"
          >
            {initials(displayName) || '•'}
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-8">
        {createdTripId ? (
          <div className="rounded-2xl bg-white/95 p-6 shadow-lg">
            <h2 className="font-serif text-xl font-semibold text-[#0d2a4a]">
              Your trip was created
            </h2>

            <p className="mt-1 text-sm text-slate-600">
              A few extras could not be added:
            </p>

            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-800">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>

            <button
              type="button"
              onClick={() =>
                navigate(`/trips/${createdTripId}`)
              }
              className="mt-5 rounded-xl bg-[#102d4e] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#1b466d]"
            >
              Open the trip
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {error && (
              <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <div className="flex flex-col items-center">
              <button
                type="button"
                onClick={() =>
                  coverInputRef.current?.click()
                }
                className="overflow-hidden rounded-2xl bg-white p-4 shadow-lg transition hover:shadow-xl"
                aria-label="Add your cover image"
              >
                {coverImage ? (
                  <img
                    src={coverImage}
                    alt="Trip cover"
                    className="h-36 w-56 rounded-md object-cover"
                  />
                ) : (
                  <span className="flex h-36 w-56 items-center justify-center rounded-md border border-slate-500 text-6xl font-light text-black">
                    +
                  </span>
                )}
              </button>

              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                onChange={pickCover}
                className="hidden"
              />

              <p className="mt-2 font-serif text-sm font-semibold text-[#0d2a4a]">
                (Add your cover image)
              </p>
            </div>

            <div className="mt-8 grid gap-8 rounded-2xl bg-white/25 p-6 backdrop-blur-sm md:grid-cols-2">
              <div className="space-y-5">
                <div>
                  <label
                    className={labelClass}
                    htmlFor="trip-name"
                  >
                    Trip Name:
                  </label>

                  <input
                    id="trip-name"
                    className={`${inputClass} mt-1`}
                    value={title}
                    onChange={(e) =>
                      setTitle(e.target.value)
                    }
                    placeholder="Enter name"
                    maxLength={120}
                  />
                </div>

                <div>
                  <label
                    className={labelClass}
                    htmlFor="trip-destination"
                  >
                    Destination:
                  </label>

                  <input
                    id="trip-destination"
                    className={`${inputClass} mt-1`}
                    value={destination}
                    onChange={(e) =>
                      setDestination(e.target.value)
                    }
                    placeholder="Enter destination"
                    maxLength={160}
                  />
                </div>

                <div>
                  <label
                    className={labelClass}
                    htmlFor="trip-start"
                  >
                    Trip start date:
                  </label>

                  <input
                    id="trip-start"
                    type="date"
                    className={`${inputClass} mt-1`}
                    value={startDate}
                    onChange={(e) =>
                      setStartDate(e.target.value)
                    }
                  />
                </div>

                <div>
                  <label
                    className={labelClass}
                    htmlFor="trip-end"
                  >
                    Trip end date:
                  </label>

                  <input
                    id="trip-end"
                    type="date"
                    className={`${inputClass} mt-1`}
                    min={startDate || undefined}
                    value={endDate}
                    onChange={(e) =>
                      setEndDate(e.target.value)
                    }
                  />
                </div>
              </div>

              <div className="space-y-5">
                <div>
                  <p className={labelClass}>
                    Add places:
                  </p>

                  <div className="mt-1 space-y-2">
                    {places.map((place, i) => (
                      <input
                        key={i}
                        className={inputClass}
                        value={place}
                        onChange={(e) =>
                          setPlace(i, e.target.value)
                        }
                        placeholder={`Place ${i + 1}`}
                        maxLength={120}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setPlaces((l) => [...l, ''])
                    }
                    className="mt-1 text-xs font-semibold text-[#0d2a4a] hover:underline"
                  >
                    Add another place +
                  </button>
                </div>

                <div>
                  <p className={labelClass}>
                    Add members:
                  </p>

                  <div className="mt-1 space-y-2">
                    {members.map((member, i) => (
                      <input
                        key={i}
                        className={inputClass}
                        value={member}
                        onChange={(e) =>
                          setMember(i, e.target.value)
                        }
                        placeholder="Username or email"
                        maxLength={120}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setMembers((l) => [...l, ''])
                    }
                    className="mt-1 text-xs font-semibold text-[#0d2a4a] hover:underline"
                  >
                    Add another member +
                  </button>
                </div>

                <div>
                  <p className={labelClass}>
                    Upload Documents:
                  </p>

                  <button
                    type="button"
                    onClick={() =>
                      docInputRef.current?.click()
                    }
                    className="mt-1 w-full rounded-lg border border-dashed border-[#102d4e] bg-white/90 px-3 py-2 text-left text-sm text-slate-500 hover:bg-white"
                  >
                    Choose files (PDF, image, Word, Excel — max 5 MB each)
                  </button>

                  <input
                    ref={docInputRef}
                    type="file"
                    multiple
                    accept={DOC_ACCEPT}
                    onChange={pickDocuments}
                    className="hidden"
                  />

                  <ul className="mt-2 space-y-1">
                    {documents.map((file, i) => (
                      <li
                        key={`${file.name}-${i}`}
                        className="flex items-center justify-between rounded-md bg-white/90 px-3 py-1.5 text-xs"
                      >
                        <span className="truncate">
                          {file.name} ·{' '}
                          {formatFileSize(file.size)}
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            setDocuments((l) =>
                              l.filter(
                                (_, idx) => idx !== i
                              )
                            )
                          }
                          className="ml-3 font-semibold text-red-600 hover:underline"
                        >
                          Remove
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="mt-8 flex justify-center">
              <button
                type="submit"
                disabled={isSaving}
                className="rounded-xl bg-[#102d4e] px-12 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-[#1b466d] disabled:opacity-60"
              >
                {isSaving ? 'Creating…' : 'Create'}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  )
}

export default CreateTrip