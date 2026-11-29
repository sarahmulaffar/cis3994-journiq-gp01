export const formatMoney = (value) =>
  `Rs. ${Number(value || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

export const formatDate = (value) => {
  if (!value) return '—'
  // DATE columns arrive as YYYY-MM-DD; avoid timezone shifts
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

// Value for <input type="date"> from an ISO timestamp (local time)
export const toDateInput = (value) => (value ? new Date(value).toLocaleDateString('en-CA') : '')

// End of the chosen day in local time, as ISO (what the API stores)
export const dateInputToIso = (value) => (value ? new Date(`${value}T23:59:00`).toISOString() : null)

export const todayInput = () => new Date().toLocaleDateString('en-CA')

export const initials = (name = '') =>
  name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?'
