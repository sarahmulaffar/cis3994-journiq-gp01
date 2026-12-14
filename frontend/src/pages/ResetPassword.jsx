import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AuthLayout from '../components/AuthLayout'
import { authApi } from '../services/api'

const inputClass =
  'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100'

// The email link opens  /reset-password#access_token=...&type=recovery
function readRecoveryToken() {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  if (params.get('error_description')) {
    return { token: '', problem: params.get('error_description').replace(/\+/g, ' ') }
  }
  const token = params.get('access_token') || ''
  return { token, problem: token ? '' : 'This reset link is missing or invalid. Request a new one.' }
}

function ResetPassword() {
  const navigate = useNavigate()
  const { token, problem } = useMemo(() => readRecoveryToken(), [])
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState(problem)
  const [success, setSuccess] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (password.length < 8) return setError('Password must be at least 8 characters.')
    if (password !== confirm) return setError('The two passwords do not match.')

    try {
      setLoading(true)
      await authApi.resetPassword(token, password)
      setSuccess('Password updated. Redirecting to log in…')
      window.history.replaceState(null, '', window.location.pathname) // drop the token from the address bar
      setTimeout(() => navigate('/login', { replace: true }), 1800)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      title="Choose a new password"
      subtitle="Use at least 8 characters."
      footer={
        <Link to="/login" className="text-sm font-semibold text-[#173e62] hover:underline">
          ← Back to log in
        </Link>
      }
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div>
          <label className="mb-1.5 block text-sm font-medium">New password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" disabled={!token} className={inputClass} />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium">Confirm new password</label>
          <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" disabled={!token} className={inputClass} />
        </div>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-600">{error}</p>}
        {success && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-700">{success}</p>}

        {token ? (
          <button
            type="submit"
            disabled={loading || Boolean(success)}
            className="w-full rounded-xl bg-[#102d4e] py-3 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60"
          >
            {loading ? 'Saving…' : 'Update password'}
          </button>
        ) : (
          <Link to="/forgot-password" className="block w-full rounded-xl bg-[#102d4e] py-3 text-center text-sm font-semibold text-white">
            Request a new link
          </Link>
        )}
      </form>
    </AuthLayout>
  )
}

export default ResetPassword
