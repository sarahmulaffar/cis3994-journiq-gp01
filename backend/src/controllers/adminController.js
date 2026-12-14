import { sendError, sendOk, isUuid } from '../utils/http.js'

export const getAdminUsers = async (req, res) => {
  try {
    const limit = Number(req.query.limit ?? 50)
    const offset = Number(req.query.offset ?? 0)
    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > Number.MAX_SAFE_INTEGER - limit
    ) {
      return sendError(res, 400, 'Invalid user list pagination.')
    }

    const { data, error, count } = await req.supabase
      .from('users')
      .select('user_id,email,full_name,username,is_admin,account_status,created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1)

    if (error) return sendError(res, 400, error.message)
    return sendOk(res, 200, 'Users retrieved successfully.', {
      users: data || [],
      total: count || 0,
      limit,
      offset,
    })
  } catch (err) {
    console.error('Admin users error:', err.message)
    return sendError(res, 500, 'Failed to load users.')
  }
}

export const updateAdminUser = async (req, res) => {
  try {
    const { userId } = req.params
    const body = req.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return sendError(res, 400, 'User update data is required.')
    }
    const { is_admin, account_status } = body

    if (!isUuid(userId)) return sendError(res, 400, 'Invalid user id.')
    if (userId === req.user.id) {
      return sendError(res, 400, 'You cannot change your own administrator account.')
    }
    if (
      (is_admin === undefined && account_status === undefined) ||
      (is_admin !== undefined && typeof is_admin !== 'boolean') ||
      (account_status !== undefined && !['active', 'suspended'].includes(account_status))
    ) {
      return sendError(res, 400, 'Provide a valid is_admin or account_status value.')
    }

    const { data: existingUser, error: findError } = await req.supabase
      .from('users')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle()

    if (findError) return sendError(res, 400, findError.message)
    if (!existingUser) return sendError(res, 404, 'User not found.')

    const { error } = await req.supabase.rpc('admin_update_user', {
      p_user_id: userId,
      p_is_admin: is_admin ?? null,
      p_account_status: account_status ?? null,
    })
    if (error) return sendError(res, 400, error.message)

    const { data: user, error: readError } = await req.supabase
      .from('users')
      .select('user_id,email,full_name,username,is_admin,account_status,created_at')
      .eq('user_id', userId)
      .maybeSingle()

    if (readError) return sendError(res, 400, readError.message)
    if (!user) return sendError(res, 404, 'User not found.')
    return sendOk(res, 200, 'User updated successfully.', { user })
  } catch (err) {
    console.error('Admin user update error:', err.message)
    return sendError(res, 500, 'Failed to update user.')
  }
}

export const getAdminTrips = async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('trips')
      .select('trip_id,title,destination,visibility,start_date,end_date,created_at,created_by,trip_members(membership_id,user_id,role,left_at,users(full_name,email))')
      .order('created_at', { ascending: false })
    if (error) return sendError(res, 400, error.message)

    const today = new Date().toISOString().slice(0, 10)
    const trips = (data || []).map((trip) => {
      const end = trip.end_date || trip.start_date
      const status = !trip.start_date ? 'planning' : end < today ? 'past' : trip.start_date > today ? 'upcoming' : 'active'
      const activeMembers = (trip.trip_members || []).filter((m) => !m.left_at).length
      return { ...trip, status, active_members: activeMembers }
    })

    return sendOk(res, 200, 'Admin trip list retrieved.', { trips })
  } catch (err) {
    console.error('Admin trips error:', err.message)
    return sendError(res, 500, 'Failed to load active trips.')
  }
}

export const getTripReports = async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('trip_reports')
      .select('*, trips(trip_id,title,destination), users!trip_reports_reporter_id_fkey(user_id,full_name,email)')
      .order('created_at', { ascending: false })
    if (error) return sendError(res, 400, error.message)
    return sendOk(res, 200, 'Trip reports retrieved.', { reports: data || [] })
  } catch (err) {
    console.error('Trip reports error:', err.message)
    return sendError(res, 500, 'Failed to load trip reports.')
  }
}

export const reviewTripReport = async (req, res) => {
  try {
    const { reportId } = req.params
    const { status, review_note } = req.body
    if (!isUuid(reportId)) return sendError(res, 400, 'Invalid report id.')
    if (!['resolved', 'dismissed'].includes(status)) return sendError(res, 400, 'Invalid report status.')

    const { data, error } = await req.supabase
      .from('trip_reports')
      .update({ status, review_note: review_note?.trim() || null, reviewed_at: new Date().toISOString() })
      .eq('report_id', reportId)
      .select().maybeSingle()
    if (error) return sendError(res, 400, error.message)
    if (!data) return sendError(res, 404, 'Report not found.')
    return sendOk(res, 200, 'Trip report reviewed.', { report: data })
  } catch (err) {
    console.error('Review trip report error:', err.message)
    return sendError(res, 500, 'Failed to review trip report.')
  }
}

export const getAdminActivity = async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500)
    const { data, error } = await req.supabase
      .from('audit_logs')
      .select('*, trips(title,destination), users!audit_logs_actor_user_id_fkey(full_name,email)')
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) return sendError(res, 400, error.message)
    return sendOk(res, 200, 'Activity logs retrieved.', { logs: data || [] })
  } catch (err) {
    console.error('Admin activity error:', err.message)
    return sendError(res, 500, 'Failed to load activity logs.')
  }
}

export const getExpenseReview = async (req, res) => {
  try {
    const [summaryRes, flagsRes] = await Promise.all([
      req.supabase.from('expenses').select('expense_id,trip_id,payer_id,amount,description,category,expense_date').order('expense_date', { ascending: false }),
      req.supabase.from('expense_flags').select('*, expenses(expense_id,description,amount,category,trip_id), trips(trip_id,title,destination), users!expense_flags_reporter_id_fkey(full_name,email)').order('created_at', { ascending: false }),
    ])
    if (summaryRes.error) return sendError(res, 400, summaryRes.error.message)
    if (flagsRes.error) return sendError(res, 400, flagsRes.error.message)

    const total = (summaryRes.data || []).reduce((sum, e) => sum + Number(e.amount || 0), 0)
    return sendOk(res, 200, 'Expense review data retrieved.', {
      total_expenses: summaryRes.data?.length || 0,
      total_amount: Number(total.toFixed(2)),
      expenses: summaryRes.data || [],
      flags: flagsRes.data || [],
    })
  } catch (err) {
    console.error('Admin expense review error:', err.message)
    return sendError(res, 500, 'Failed to load expense summaries.')
  }
}

export const reviewExpenseFlag = async (req, res) => {
  try {
    const { flagId } = req.params
    const { status, review_note } = req.body
    if (!isUuid(flagId)) return sendError(res, 400, 'Invalid flag id.')
    if (!['reviewed', 'dismissed'].includes(status)) return sendError(res, 400, 'Invalid flag status.')

    const { data, error } = await req.supabase
      .from('expense_flags')
      .update({ status, review_note: review_note?.trim() || null, reviewed_at: new Date().toISOString() })
      .eq('flag_id', flagId)
      .select().maybeSingle()
    if (error) return sendError(res, 400, error.message)
    if (!data) return sendError(res, 404, 'Expense flag not found.')
    return sendOk(res, 200, 'Expense flag reviewed.', { flag: data })
  } catch (err) {
    console.error('Review expense flag error:', err.message)
    return sendError(res, 500, 'Failed to review expense flag.')
  }
}

// Module 03 admin use case: monitor task completion rates
export const getTaskStats = async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('tasks')
      .select('trip_id, status, trips(title, destination)')
    if (error) return sendError(res, 400, error.message)

    const byTrip = new Map()
    const overall = { total: 0, completed: 0, in_progress: 0, pending: 0 }
    for (const t of data || []) {
      const row = byTrip.get(t.trip_id) || {
        trip_id: t.trip_id, title: t.trips?.title || 'Trip', destination: t.trips?.destination || '',
        total: 0, completed: 0, in_progress: 0, pending: 0,
      }
      row.total += 1
      overall.total += 1
      if (row[t.status] !== undefined) { row[t.status] += 1; overall[t.status] += 1 }
      byTrip.set(t.trip_id, row)
    }

    const rate = (done, total) => (total ? Math.round((done / total) * 100) : 0)
    const trips = [...byTrip.values()]
      .map((r) => ({ ...r, completion_rate: rate(r.completed, r.total) }))
      .sort((a, b) => b.total - a.total)

    return sendOk(res, 200, 'Task completion rates retrieved.', {
      overall: { ...overall, completion_rate: rate(overall.completed, overall.total) },
      trips,
    })
  } catch (err) {
    console.error('Task stats error:', err.message)
    return sendError(res, 500, 'Failed to load task completion rates.')
  }
}
