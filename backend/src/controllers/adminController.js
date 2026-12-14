import { sendError, sendOk, isUuid } from '../utils/http.js'

export const getAdminUsers = async (req, res) => {
  try {
    const paginated = req.query.limit !== undefined || req.query.offset !== undefined
    const limit = paginated ? Number(req.query.limit ?? 50) : null
    const offset = Number(req.query.offset ?? 0)
    if (paginated && (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > Number.MAX_SAFE_INTEGER - limit
    )) {
      return sendError(res, 400, 'Invalid user list pagination.')
    }

    const { data, error } = await req.supabase
      .from('users')
      .select('user_id,email,full_name,username,is_admin,account_status,created_at,trip_members(membership_id,left_at)')
      .order('created_at', { ascending: false })

    if (error) return sendError(res, 400, error.message)
    const term = String(req.query.search || '').trim().toLowerCase()
    const filtered = (data || [])
      .map(({ trip_members, ...user }) => ({
        ...user,
        account_status: user.account_status || 'active',
        trip_count: (trip_members || []).filter((member) => !member.left_at).length,
      }))
      .filter((user) =>
        !term ||
        [user.full_name, user.email, user.username].some((value) =>
          String(value || '').toLowerCase().includes(term)
        )
      )

    return sendOk(res, 200, 'Users retrieved successfully.', {
      users: paginated ? filtered.slice(offset, offset + limit) : filtered,
      total: filtered.length,
      limit: paginated ? limit : filtered.length,
      offset: paginated ? offset : 0,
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
      (account_status !== undefined && !['active', 'suspended', 'deactivated'].includes(account_status))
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
    const { error: auditError } = await req.supabase.from('audit_logs').insert({
      trip_id: null,
      actor_user_id: req.user.id,
      entity_type: 'user',
      entity_id: userId,
      action: `user_${user.account_status}`,
      details: {
        email: user.email,
        is_admin: user.is_admin,
      },
    })
    if (auditError) console.error('Admin user audit log error:', auditError.message)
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
    let query = req.supabase
      .from('audit_logs')
      .select('*, trips(title,destination), users!audit_logs_actor_user_id_fkey(full_name,email)')
      .order('created_at', { ascending: false })
      .limit(limit)
    // ?entity=task  -> task audit logs (Module 03), ?entity=expense, ?entity=trip ...
    if (typeof req.query.entity === 'string' && req.query.entity) query = query.eq('entity_type', req.query.entity)
    const { data, error } = await query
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
      req.supabase.from('expenses').select('expense_id,trip_id,payer_id,amount,description,category,expense_date,trips(title,destination)').order('expense_date', { ascending: false }),
      req.supabase.from('expense_flags').select('*, expenses(expense_id,description,amount,category,trip_id), trips(trip_id,title,destination), users!expense_flags_reporter_id_fkey(full_name,email)').order('created_at', { ascending: false }),
    ])
    if (summaryRes.error) return sendError(res, 400, summaryRes.error.message)
    if (flagsRes.error) return sendError(res, 400, flagsRes.error.message)

    const total = (summaryRes.data || []).reduce((sum, e) => sum + Number(e.amount || 0), 0)

    // Platform-wide summaries (Module 04: "Access expense summaries"), in cents to avoid float drift
    const byTrip = new Map()
    const byCategory = new Map()
    for (const e of summaryRes.data || []) {
      const cents = Math.round(Number(e.amount || 0) * 100)
      const t = byTrip.get(e.trip_id) || { trip_id: e.trip_id, title: e.trips?.title || 'Trip', destination: e.trips?.destination || '', count: 0, cents: 0 }
      t.count += 1; t.cents += cents
      byTrip.set(e.trip_id, t)
      const cat = e.category || 'other'
      const c = byCategory.get(cat) || { category: cat, count: 0, cents: 0 }
      c.count += 1; c.cents += cents
      byCategory.set(cat, c)
    }
    const flagged = new Set((flagsRes.data || []).map((f) => f.expense_id))
    const toRow = ({ cents, ...rest }) => ({ ...rest, total: cents / 100 })

    return sendOk(res, 200, 'Expense review data retrieved.', {
      total_expenses: summaryRes.data?.length || 0,
      total_amount: Number(total.toFixed(2)),
      flagged_expenses: flagged.size,
      summary_by_trip: [...byTrip.values()].sort((a, b) => b.cents - a.cents).map(toRow),
      summary_by_category: [...byCategory.values()].sort((a, b) => b.cents - a.cents).map(toRow),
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

// GET /api/admin/analytics -> platform-wide numbers for the Admin Dashboard
export const getAnalytics = async (req, res) => {
  try {
    const [usersRes, tripsRes, tasksRes, expensesRes, reportsRes, flagsRes] = await Promise.all([
      req.supabase.from('users').select('account_status,created_at'),
      req.supabase.from('trips').select('start_date,end_date,created_at'),
      req.supabase.from('tasks').select('status'),
      req.supabase.from('expenses').select('amount'),
      req.supabase.from('trip_reports').select('status'),
      req.supabase.from('expense_flags').select('status'),
    ])
    const failed = [usersRes, tripsRes, tasksRes, expensesRes].find((r) => r.error)
    if (failed) return sendError(res, 400, failed.error.message)

    const users = usersRes.data || []
    const trips = tripsRes.data || []
    const tasks = tasksRes.data || []
    const expenses = expensesRes.data || []
    const count = (rows, pred) => rows.filter(pred).length

    const today = new Date().toISOString().slice(0, 10)
    const dayMs = 86400000
    const since = (days) => Date.now() - days * dayMs

    // New sign-ups for each of the last 14 days
    const signups = []
    for (let i = 13; i >= 0; i--) {
      const day = new Date(Date.now() - i * dayMs).toISOString().slice(0, 10)
      signups.push({ date: day, count: count(users, (u) => String(u.created_at || '').slice(0, 10) === day) })
    }

    const spendCents = expenses.reduce((t, e) => t + Math.round(Number(e.amount || 0) * 100), 0)

    return sendOk(res, 200, 'Platform analytics retrieved.', {
      users: {
        total: users.length,
        active: count(users, (u) => (u.account_status || 'active') === 'active'),
        suspended: count(users, (u) => u.account_status === 'suspended'),
        deactivated: count(users, (u) => u.account_status === 'deactivated'),
        new_last_7_days: count(users, (u) => new Date(u.created_at).getTime() >= since(7)),
        new_last_30_days: count(users, (u) => new Date(u.created_at).getTime() >= since(30)),
      },
      trips: {
        total: trips.length,
        ongoing: count(trips, (t) => t.start_date && t.start_date <= today && (t.end_date || t.start_date) >= today),
        upcoming: count(trips, (t) => t.start_date && t.start_date > today),
        completed: count(trips, (t) => t.start_date && (t.end_date || t.start_date) < today),
      },
      tasks: {
        total: tasks.length,
        completed: count(tasks, (t) => t.status === 'completed'),
      },
      expenses: { total: expenses.length, total_amount: spendCents / 100 },
      moderation: {
        pending_trip_reports: count(reportsRes.data || [], (r) => r.status === 'pending'),
        pending_expense_flags: count(flagsRes.data || [], (f) => f.status === 'pending'),
      },
      signups_last_14_days: signups,
    })
  } catch (err) {
    console.error('Analytics error:', err.message)
    return sendError(res, 500, 'Failed to load platform analytics.')
  }
}
