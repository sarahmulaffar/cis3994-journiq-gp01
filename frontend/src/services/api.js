const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000'

// ---- Session bridge ---------------------------------------------------
// AuthContext registers these so api.js can renew an expired access token
// (JWT) with the refresh token and retry the request once, automatically.
let bridge = null

export const registerSessionBridge = (b) => {
  bridge = b
}

let refreshing = null

async function send(endpoint, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' }

  if (token) {
    headers.Authorization = `Bearer ${token}`
  }

  let response

  try {
    response = await fetch(`${API_URL}${endpoint}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    // The browser could not reach the backend at all.
    const error = new Error(
      `Cannot reach the Journiq server at ${API_URL}. Start the backend (npm run dev in the backend folder) and check that VITE_API_URL is correct.`
    )

    error.status = 0
    throw error
  }

  const result = await response.json().catch(() => ({}))

  return { response, result }
}

// Ask the backend for a fresh token pair.
// Only one refresh runs at a time.
function refreshAccessToken() {
  const refreshToken = bridge?.getRefreshToken?.()

  if (!refreshToken) {
    return Promise.resolve(null)
  }

  if (!refreshing) {
    refreshing = send('/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken },
    })
      .then(({ response, result }) => {
        if (!response.ok || !result.success) {
          bridge?.onExpired?.()
          return null
        }

        bridge?.onRefreshed?.(result.data)

        return result.data.accessToken
      })
      .catch(() => null)
      .finally(() => {
        refreshing = null
      })
  }

  return refreshing
}

const NO_REFRESH = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
]

// Reusable API request function
async function apiRequest(endpoint, options = {}) {
  let { response, result } = await send(endpoint, options)

  // Expired access token:
  // renew it once and retry the request.
  if (
    response.status === 401 &&
    options.token &&
    !NO_REFRESH.includes(endpoint)
  ) {
    const newToken = await refreshAccessToken()

    if (newToken) {
      ;({ response, result } = await send(endpoint, {
        ...options,
        token: newToken,
      }))
    }
  }

  if (!response.ok || !result.success) {
    const error = new Error(
      result.message || 'Something went wrong.'
    )

    error.status = response.status

    throw error
  }

  return result
}

// ---------------------------------------------------------------------
// Authentication API
// ---------------------------------------------------------------------

export const authApi = {
  register: (userData) =>
    apiRequest('/api/auth/register', {
      method: 'POST',
      body: userData,
    }),

  login: (credentials) =>
    apiRequest('/api/auth/login', {
      method: 'POST',
      body: credentials,
    }),

  getSession: (token) =>
    apiRequest('/api/auth/session', {
      token,
    }),

  forgotPassword: (email) =>
    apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
    }),

  // accessToken comes from the recovery link in the email
  resetPassword: (accessToken, password) =>
    apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: { accessToken, password },
    }),

  changePassword: (token, currentPassword, newPassword) =>
    apiRequest('/api/auth/change-password', {
      method: 'POST',
      token,
      body: { currentPassword, newPassword },
    }),

  tripHistory: (token) =>
    apiRequest('/api/auth/trip-history', {
      token,
    }),

  logout: (token) =>
    apiRequest('/api/auth/logout', {
      method: 'POST',
      token,
    }),

  updateProfile: (token, fullName) =>
    apiRequest('/api/auth/profile', {
      method: 'PATCH',
      token,
      body: { fullName },
    }),
}

// ---------------------------------------------------------------------
// Trip field conversion
// ---------------------------------------------------------------------
// The trip API uses camelCase fields:
// startDate, endDate, destLat, destLng, placeId, coverImage.
//
// The forms use the database column names, so convert them here.

const TRIP_FIELDS = {
  start_date: 'startDate',
  end_date: 'endDate',
  dest_lat: 'destLat',
  dest_lng: 'destLng',
  place_id: 'placeId',
  cover_image: 'coverImage',
}

const toApiTrip = (trip) =>
  Object.fromEntries(
    Object.entries(trip).map(([key, value]) => [
      TRIP_FIELDS[key] || key,
      value,
    ])
  )

// ---------------------------------------------------------------------
// Module 2 - Trip Management API
// ---------------------------------------------------------------------

export const tripApi = {
  getTrips: (token) =>
    apiRequest('/api/trips', {
      token,
    }),

  getTrip: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}`, {
      token,
    }),

  createTrip: (token, tripData) =>
    apiRequest('/api/trips', {
      method: 'POST',
      token,
      body: toApiTrip(tripData),
    }),

  updateTrip: (token, tripId, tripData) =>
    apiRequest(`/api/trips/${tripId}`, {
      method: 'PUT',
      token,
      body: toApiTrip(tripData),
    }),

  deleteTrip: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}`, {
      method: 'DELETE',
      token,
    }),

  getMembers: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}/members`, {
      token,
    }),

  // memberData: { email, role } or { username, role } or { userId, role }
  addMember: (token, tripId, memberData) =>
    apiRequest(`/api/trips/${tripId}/members`, {
      method: 'POST',
      token,
      body: memberData,
    }),

  updateMemberRole: (token, tripId, userId, role) =>
    apiRequest(`/api/trips/${tripId}/members/${userId}`, {
      method: 'PATCH',
      token,
      body: { role },
    }),

  removeMember: (token, tripId, userId) =>
    apiRequest(`/api/trips/${tripId}/members/${userId}`, {
      method: 'DELETE',
      token,
    }),
}

// ---------------------------------------------------------------------
// Invite links
// ---------------------------------------------------------------------

export const inviteApi = {
  list: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}/invites`, {
      token,
    }),

  create: (token, tripId, options) =>
    apiRequest(`/api/trips/${tripId}/invites`, {
      method: 'POST',
      token,
      body: options,
    }),

  revoke: (token, tripId, inviteId) =>
    apiRequest(`/api/trips/${tripId}/invites/${inviteId}`, {
      method: 'DELETE',
      token,
    }),

  preview: (token, inviteToken) =>
    apiRequest(`/api/invites/${inviteToken}`, {
      token,
    }),

  join: (token, inviteToken) =>
    apiRequest(`/api/invites/${inviteToken}/join`, {
      method: 'POST',
      token,
    }),
}

// ---------------------------------------------------------------------
// Route stops - pins on the trip map
// ---------------------------------------------------------------------

export const stopApi = {
  list: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}/stops`, {
      token,
    }),

  create: (token, tripId, stop) =>
    apiRequest(`/api/trips/${tripId}/stops`, {
      method: 'POST',
      token,
      body: stop,
    }),

  remove: (token, tripId, stopId) =>
    apiRequest(`/api/trips/${tripId}/stops/${stopId}`, {
      method: 'DELETE',
      token,
    }),

  reorder: (token, tripId, order) =>
    apiRequest(`/api/trips/${tripId}/stops`, {
      method: 'PUT',
      token,
      body: { order },
    }),
}

// ---------------------------------------------------------------------
// Module 3 - Task Management API
// ---------------------------------------------------------------------

export const taskApi = {
  list: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}/tasks`, {
      token,
    }),

  create: (token, tripId, task) =>
    apiRequest(`/api/trips/${tripId}/tasks`, {
      method: 'POST',
      token,
      body: task,
    }),

  update: (token, tripId, taskId, changes) =>
    apiRequest(`/api/trips/${tripId}/tasks/${taskId}`, {
      method: 'PUT',
      token,
      body: changes,
    }),

  remove: (token, tripId, taskId) =>
    apiRequest(`/api/trips/${tripId}/tasks/${taskId}`, {
      method: 'DELETE',
      token,
    }),
}

// ---------------------------------------------------------------------
// Module 4 - Expense Tracking & Settlement API
// ---------------------------------------------------------------------

export const expenseApi = {
  list: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}/expenses`, {
      token,
    }),

  get: (token, tripId, expenseId) =>
    apiRequest(`/api/trips/${tripId}/expenses/${expenseId}`, {
      token,
    }),

  create: (token, tripId, expense) =>
    apiRequest(`/api/trips/${tripId}/expenses`, {
      method: 'POST',
      token,
      body: expense,
    }),

  update: (token, tripId, expenseId, changes) =>
    apiRequest(`/api/trips/${tripId}/expenses/${expenseId}`, {
      method: 'PATCH',
      token,
      body: changes,
    }),

  remove: (token, tripId, expenseId) =>
    apiRequest(`/api/trips/${tripId}/expenses/${expenseId}`, {
      method: 'DELETE',
      token,
    }),

  balances: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}/balances`, {
      token,
    }),

  recordPayment: (token, tripId, payment) =>
    apiRequest(`/api/trips/${tripId}/settlements`, {
      method: 'POST',
      token,
      body: payment,
    }),

  updatePayment: (token, tripId, settlementId, status) =>
    apiRequest(`/api/trips/${tripId}/settlements/${settlementId}`, {
      method: 'PATCH',
      token,
      body: { status },
    }),
}

// ---------------------------------------------------------------------
// Diagram-aligned Module 2 / 3 / 4 actions
// ---------------------------------------------------------------------

export const diagramApi = {
  reportTrip: (token, tripId, report) =>
    apiRequest(`/api/trips/${tripId}/report`, {
      method: 'POST',
      token,
      body: report,
    }),

  requestCalendarSync: (
    token,
    tripId,
    provider = 'ics'
  ) =>
    apiRequest(`/api/trips/${tripId}/calendar-sync`, {
      method: 'POST',
      token,
      body: { provider },
    }),

  calendarRequests: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}/calendar-sync`, {
      token,
    }),

  activity: (token, tripId, entity = '') =>
    apiRequest(
      `/api/trips/${tripId}/activity${entity ? `?entity=${encodeURIComponent(entity)}` : ''}`,
      { token }
    ),

  // Trip dates, task deadlines and timed stops, each with an "Add to Google Calendar" link
  calendarEvents: (token, tripId) =>
    apiRequest(`/api/trips/${tripId}/calendar-events`, {
      token,
    }),

  // Downloads the .ics file (opens in Google / Apple / Outlook calendar)
  downloadCalendar: async (token, tripId) => {
    const url = `${API_URL}/api/trips/${tripId}/calendar.ics`
    const get = (t) => fetch(url, { headers: { Authorization: `Bearer ${t}` } })

    let response
    try {
      response = await get(token)
      if (response.status === 401) {
        const fresh = await refreshAccessToken()
        if (fresh) response = await get(fresh)
      }
    } catch {
      throw new Error(`Cannot reach the Journiq server at ${API_URL}.`)
    }

    if (!response.ok) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.message || 'Could not export the calendar.')
    }

    const blob = await response.blob()
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = 'journiq-trip.ics'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(link.href)
  },

  flagExpense: (
    token,
    tripId,
    expenseId,
    flag
  ) =>
    apiRequest(
      `/api/trips/${tripId}/expenses/${expenseId}/flag`,
      {
        method: 'POST',
        token,
        body: flag,
      }
    ),
}

// ---------------------------------------------------------------------
// Admin use cases from Module 2 and Module 4 diagrams
// ---------------------------------------------------------------------

export const adminApi = {
  usage: (token) => apiRequest('/api/admin/usage', { token }),
  health: (token) => apiRequest('/api/admin/health', { token }),
  users: (token, searchOrPagination = '') => {
    const params = new URLSearchParams()
    if (typeof searchOrPagination === 'string') {
      if (searchOrPagination.trim()) {
        params.set('search', searchOrPagination.trim())
      }
    } else {
      Object.entries(searchOrPagination).forEach(([key, value]) => {
        params.set(key, value)
      })
    }

    const query = params.toString()
    return apiRequest(`/api/admin/users${query ? `?${query}` : ''}`, {
      token,
    })
  },

  updateUser: (token, userId, changes) =>
    apiRequest(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      token,
      body: changes,
    }),

  setUserStatus: (token, userId, account_status) =>
    adminApi.updateUser(token, userId, { account_status }),

  analytics: (token) =>
    apiRequest('/api/admin/analytics', {
      token,
    }),

  trips: (token) =>
    apiRequest('/api/admin/trips', {
      token,
    }),

  reports: (token) =>
    apiRequest('/api/admin/reports', {
      token,
    }),

  reviewReport: (
    token,
    reportId,
    status,
    review_note = ''
  ) =>
    apiRequest(`/api/admin/reports/${reportId}`, {
      method: 'PATCH',
      token,
      body: {
        status,
        review_note,
      },
    }),

  activity: (token, limit = 100, entity = '') =>
    apiRequest(
      `/api/admin/activity?limit=${limit}${entity ? `&entity=${encodeURIComponent(entity)}` : ''}`,
      { token }
    ),

  expenses: (token) =>
    apiRequest('/api/admin/expenses', {
      token,
    }),

  taskStats: (token) =>
    apiRequest('/api/admin/task-stats', {
      token,
    }),

  reviewExpenseFlag: (
    token,
    flagId,
    status,
    review_note = ''
  ) =>
    apiRequest(`/api/admin/expense-flags/${flagId}`, {
      method: 'PATCH',
      token,
      body: {
        status,
        review_note,
      },
    }),
}

// ---------------------------------------------------------------------
// Trip documents
// ---------------------------------------------------------------------

export const documentApi = {
  list: (token, tripId, kind = 'document') =>
    apiRequest(`/api/trips/${tripId}/documents?kind=${kind}`, {
      token,
    }),

  // doc: { fileName, fileType, data }
  // data is the file content as base64.
  upload: (token, tripId, doc) =>
    apiRequest(`/api/trips/${tripId}/documents`, {
      method: 'POST',
      token,
      body: doc,
    }),

  remove: (token, tripId, documentId) =>
    apiRequest(
      `/api/trips/${tripId}/documents/${documentId}`,
      {
        method: 'DELETE',
        token,
      }
    ),
}

export const chatApi = {
  list: (token, tripId) => apiRequest(`/api/trips/${tripId}/messages`, { token }),
  send: (token, tripId, body) =>
    apiRequest(`/api/trips/${tripId}/messages`, { method: 'POST', token, body: { body } }),
}

export const meApi = {
  getSettings: (token) => apiRequest('/api/me/settings', { token }),
  saveSettings: (token, settings) => apiRequest('/api/me/settings', { method: 'PUT', token, body: settings }),
  saveDetails: (token, details) => apiRequest('/api/me/details', { method: 'PUT', token, body: details }),
  get: (token) => apiRequest('/api/me', { token }),
  savePhoto: (token, photo) => apiRequest('/api/me/photo', { method: 'PUT', token, body: { photo } }),
  addMemory: (token, memory) => apiRequest('/api/me/memories', { method: 'POST', token, body: memory }),
  removeMemory: (token, id) => apiRequest(`/api/me/memories/${id}`, { method: 'DELETE', token }),
}

export const notificationApi = {
  list: (token) => apiRequest('/api/notifications', { token }),
  readAll: (token) => apiRequest('/api/notifications/read-all', { method: 'POST', token }),
  read: (token, id) => apiRequest(`/api/notifications/${id}/read`, { method: 'POST', token }),
}
