import { sendError, sendOk, isUuid } from '../utils/http.js'
import { canManage } from '../utils/tripAccess.js'
import { buildCalendarEvents, buildIcs, googleCalendarUrl } from '../utils/ics.js'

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
      .insert({ trip_id: tripId, requested_by: req.user.id, provider, status: 'ready' })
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

// Collects trip dates, task deadlines and timed route stops for the calendar export
async function collectCalendarEvents(supabase, tripId) {
  const [tripRes, tasksRes, stopsRes, membersRes] = await Promise.all([
    supabase.from('trips').select('trip_id,title,destination,start_date,end_date').eq('trip_id', tripId).maybeSingle(),
    supabase.from('tasks').select('task_id,title,description,status,due_date,assigned_to').eq('trip_id', tripId),
    supabase.from('itinerary_events').select('event_id,title,location,starts_at').eq('trip_id', tripId),
    supabase.from('trip_members').select('membership_id, users(full_name)').eq('trip_id', tripId),
  ])
  const failed = tripRes.error || tasksRes.error || stopsRes.error
  if (failed) throw new Error(failed.message)
  if (!tripRes.data) throw new Error('Trip not found.')

  const memberNames = Object.fromEntries((membersRes.data || []).map((m) => [m.membership_id, m.users?.full_name || 'Member']))
  return {
    trip: tripRes.data,
    events: buildCalendarEvents({ trip: tripRes.data, tasks: tasksRes.data || [], stops: stopsRes.data || [], memberNames }),
  }
}

// GET /api/trips/:tripId/calendar-events  -> events + "Add to Google Calendar" links
export const getCalendarEvents = async (req, res) => {
  try {
    const { events } = await collectCalendarEvents(req.supabase, req.params.tripId)
    return sendOk(res, 200, 'Calendar events retrieved.', {
      events: events.map((e) => ({
        uid: e.uid,
        kind: e.kind,
        title: e.title,
        location: e.location,
        all_day: e.allDay,
        start: e.start.toISOString(),
        end: e.end.toISOString(),
        google_url: googleCalendarUrl(e),
      })),
    })
  } catch (err) {
    console.error('Calendar events error:', err.message)
    return sendError(res, 500, err.message || 'Failed to load calendar events.')
  }
}

// GET /api/trips/:tripId/calendar.ics  -> importable into Google / Apple / Outlook calendar
export const downloadCalendar = async (req, res) => {
  try {
    const { trip, events } = await collectCalendarEvents(req.supabase, req.params.tripId)
    const ics = buildIcs(events, { calendarName: trip.title })

    // Mark this member's open sync requests as completed
    await req.supabase
      .from('calendar_sync_requests')
      .update({ status: 'completed' })
      .eq('trip_id', req.params.tripId)
      .eq('requested_by', req.user.id)
      .in('status', ['requested', 'ready'])

    await logAudit(req.supabase, {
      tripId: req.params.tripId,
      actorUserId: req.user.id,
      entityType: 'calendar',
      action: 'calendar_exported',
      details: { events: events.length },
    })

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8')
    res.setHeader('Content-Disposition', 'attachment; filename="journiq-trip.ics"')
    return res.status(200).send(ics)
  } catch (err) {
    console.error('Calendar export error:', err.message)
    return sendError(res, 500, err.message || 'Failed to export the calendar.')
  }
}

export const getTripActivity = async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 300)
    let query = req.supabase
      .from('audit_logs')
      .select('*, users!audit_logs_actor_user_id_fkey(full_name,email)')
      .eq('trip_id', req.params.tripId)
      .order('created_at', { ascending: false })
      .limit(limit)
    if (typeof req.query.entity === 'string' && req.query.entity) query = query.eq('entity_type', req.query.entity)
    const { data, error } = await query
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
