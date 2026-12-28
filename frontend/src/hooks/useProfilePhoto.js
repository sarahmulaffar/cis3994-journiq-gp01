import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { meApi } from '../services/api'

// One shared copy of the picture, so every screen shows the same one
let cached = null
const listeners = new Set()

export const setSharedPhoto = (photo) => {
  cached = photo
  listeners.forEach((fn) => fn(photo))
}

export default function useProfilePhoto() {
  const { accessToken } = useAuth()
  const [photo, setPhoto] = useState(cached || '')

  useEffect(() => {
    listeners.add(setPhoto)
    if (cached === null && accessToken) {
      meApi.get(accessToken).then((r) => setSharedPhoto(r.data.photo || '')).catch(() => {})
    }
    return () => listeners.delete(setPhoto)
  }, [accessToken])

  return photo
}
