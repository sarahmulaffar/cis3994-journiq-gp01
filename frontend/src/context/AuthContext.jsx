import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { authApi, registerSessionBridge } from '../services/api'

const AuthContext = createContext(null)

const STORAGE_KEY = 'journiq_session'

const readStored = () => {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY)
    return saved ? JSON.parse(saved) : null
  } catch {
    sessionStorage.removeItem(STORAGE_KEY)
    return null
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readStored)
  const [isLoading, setIsLoading] = useState(true)
  const sessionRef = useRef(session)

  const store = useCallback((next) => {
    sessionRef.current = next

    if (next) {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } else {
      sessionStorage.removeItem(STORAGE_KEY)
    }

    setSession(next)
  }, [])

  // Lets api.js renew an expired access token and retry the request
  useEffect(() => {
    registerSessionBridge({
      getRefreshToken: () => sessionRef.current?.refreshToken || null,

      onRefreshed: (data) =>
        store({
          user: data.user || sessionRef.current?.user,
          accessToken: data.accessToken,
          refreshToken: data.refreshToken,
        }),

      onExpired: () => store(null),
    })
  }, [store])

  // Restore and verify the user's session when the app loads
  useEffect(() => {
    const restoreSession = async () => {
      const current = sessionRef.current

      if (!current?.accessToken) {
        setIsLoading(false)
        return
      }

      try {
        // If the token has expired, api.js refreshes it automatically first
        const result = await authApi.getSession(current.accessToken)

        const latest = sessionRef.current || current

        store({
          ...latest,
          user: result.data.user,
        })
      } catch (error) {
        console.error('Session restoration failed:', error)

        // Only drop the session if the server rejects it
        if (error.status === 401 || error.status === 403) {
          store(null)
        }
      } finally {
        setIsLoading(false)
      }
    }

    restoreSession()
  }, [store])

  // Save the authenticated user's session
  const login = (authData) => {
    const { user, accessToken, refreshToken } = authData

    if (!user || !accessToken) {
      throw new Error('Invalid login session.')
    }

    store({
      user,
      accessToken,
      refreshToken,
    })

    // The login response has no admin flag:
    // fetch the profile so the Admin button shows for admins
    authApi
      .getSession(accessToken)
      .then((result) => {
        const current = sessionRef.current

        if (
          current?.accessToken === accessToken ||
          current?.refreshToken === refreshToken
        ) {
          store({
            ...current,
            user: {
              ...current.user,
              ...result.data.user,
            },
          })
        }
      })
      .catch(() => {})
  }

  // Clear the local session and revoke it on the server
  // (best effort)
  const logout = () => {
    const token = sessionRef.current?.accessToken

    if (token) {
      authApi.logout(token).catch(() => {})
    }

    store(null)
  }

  // Used by the profile page after the name changes
  // Keep fields such as is_admin and username
  const updateUser = (user) => {
    if (sessionRef.current) {
      store({
        ...sessionRef.current,
        user: {
          ...sessionRef.current.user,
          ...user,
        },
      })
    }
  }

  const value = {
    user: session?.user || null,
    accessToken: session?.accessToken || null,
    isAuthenticated: Boolean(
      session?.user && session?.accessToken
    ),
    isLoading,
    login,
    logout,
    updateUser,
  }

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext)

  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider')
  }

  return context
}