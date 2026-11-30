import { sendError, sendOk, isUuid } from '../utils/http.js'
import { canManage } from '../utils/tripAccess.js'

export const reportTrip = async (req, res) => {
  try {
    const { tripId } = req.params
    const { reason, details } = req.body
    if (!isUuid(tripId)) return sendError(res, 400, 'Invalid trip id.')
    if (typeof reason !== 'string' || !reason.trim()) return sendError(res, 400, 'A report reason is required.')

    const { data, error } = await req.supabase
      .from('trip_reports')
      .insert({ trip_id: tripId, reporter_id: req.user.id, reason: reason.trim().slice(0, 160), details: details?.trim().slice(0, 1000) || null })
      .select().single()
    if (error) return sendError(res, 400, error.message)
    return sendOk(res, 201, 'Trip report submitted.', { report: data })
  } catch (err) {
    console.error('Report trip error:', err.message)
    return sendError(res, 500, 'Failed to submit trip report.')
  }
}

export const requestCalendarSync = async (req, res) => {
  try {
    const { tripId } = req.params
    const provider = ['ics', 'google', 'outlook'].includes(req.body?.provider) ? req.body.provider : 'ics'
    const { data, error } = await req.supabase
      .from('calendar_sync_requests')
      .insert({ trip_id: tripId, requested_by: req.user.id, provider })
      .select().single()
    if (error) return sendError(res, 400, error.message)
    return sendOk(res, 201, 'Calendar sync request created.', { request: data })
  } catch (err) {
    console.error('Calendar sync request error:', err.message)
    return sendError(res, 500, 'Failed to request calendar sync.')
  }
}

export const getCalendarSyncRequests = async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('calendar_sync_requests')
      .select('*')
      .eq('trip_id', req.params.tripId)
      .order('created_at', { ascending: false })
    if (error) return sendError(res, 400, error.message)
    return sendOk(res, 200, 'Calendar sync requests retrieved.', { requests: data || [] })
  } catch (err) {
    return sendError(res, 500, 'Failed to load calendar sync requests.')
  }
}

export const getTripActivity = async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 300)
    const { data, error } = await req.supabase
      .from('audit_logs')
      .select('*, users!audit_logs_actor_user_id_fkey(full_name,email)')
      .eq('trip_id', req.params.tripId)
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) return sendError(res, 400, error.message)
    return sendOk(res, 200, 'Trip activity retrieved.', { logs: data || [] })
  } catch (err) {
    return sendError(res, 500, 'Failed to load trip activity.')
  }
}

export const flagExpense = async (req, res) => {
  try {
    const { tripId, expenseId } = req.params
    const { reason, details } = req.body
    if (!isUuid(expenseId)) return sendError(res, 400, 'Invalid expense id.')
    if (typeof reason !== 'string' || !reason.trim()) return sendError(res, 400, 'A flag reason is required.')

    const { data: expense, error: expenseError } = await req.supabase
      .from('expenses').select('expense_id').eq('expense_id', expenseId).eq('trip_id', tripId).maybeSingle()
    if (expenseError) return sendError(res, 400, expenseError.message)
    if (!expense) return sendError(res, 404, 'Expense not found.')

    const { data, error } = await req.supabase
      .from('expense_flags')
      .insert({ expense_id: expenseId, trip_id: tripId, reporter_id: req.user.id, reason: reason.trim().slice(0, 160), details: details?.trim().slice(0, 1000) || null })
      .select().single()
    if (error) return sendError(res, 400, error.message)
    return sendOk(res, 201, 'Expense flagged for review.', { flag: data })
  } catch (err) {
    console.error('Flag expense error:', err.message)
    return sendError(res, 500, 'Failed to flag expense.')
  }
}

export const logAudit = async (supabase, { tripId = null, actorUserId, entityType, entityId = null, action, details = {} }) => {
  try {
    await supabase.from('audit_logs').insert({
      trip_id: tripId,
      actor_user_id: actorUserId,
      entity_type: entityType,
      entity_id: entityId,
      action,
      details,
    })
  } catch (err) {
    console.error('Audit log error:', err.message)
  }
}
