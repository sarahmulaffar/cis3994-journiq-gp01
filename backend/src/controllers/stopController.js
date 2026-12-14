import { sendError, sendOk, isUuid } from '../utils/http.js';
import { canManage } from '../utils/tripAccess.js';

const FIELDS = 'event_id, title, location, lat, lng, place_id, starts_at, sort_order, created_at';

const parseCoords = (lat, lng) => {
  const la = Number(lat);
  const lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) {
    return null;
  }
  return { lat: la, lng: lo };
};

const needManager = (req, res) => {
  if (canManage(req.membership)) return false;
  sendError(res, 403, 'Only trip owners and editors can change the route.');
  return true;
};

// GET /api/trips/:tripId/stops
export const getStops = async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('itinerary_events').select(FIELDS)
      .eq('trip_id', req.params.tripId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) return sendError(res, 400, error.message);
    return sendOk(res, 200, 'Route stops retrieved.', { stops: data || [] });
  } catch (err) {
    console.error('Get stops error:', err.message);
    return sendError(res, 500, 'Failed to load route stops.');
  }
};

// POST /api/trips/:tripId/stops   body: { title, location?, lat, lng, place_id?, starts_at? }
export const createStop = async (req, res) => {
  try {
    if (needManager(req, res)) return;
    const { tripId } = req.params;
    const { title, location, lat, lng, place_id, starts_at } = req.body;

    if (typeof title !== 'string' || !title.trim()) return sendError(res, 400, 'Stop name is required.');
    if (title.trim().length > 120) return sendError(res, 400, 'Stop name is too long (max 120 characters).');

    const coords = parseCoords(lat, lng);
    if (!coords) return sendError(res, 400, 'A valid map location is required for each stop.');

    let startsAt = null;
    if (starts_at) {
      const d = new Date(starts_at);
      if (Number.isNaN(d.getTime())) return sendError(res, 400, 'Invalid date.');
      startsAt = d.toISOString();
    }

    const { data: last } = await req.supabase
      .from('itinerary_events').select('sort_order')
      .eq('trip_id', tripId).order('sort_order', { ascending: false }).limit(1).maybeSingle();

    const { data, error } = await req.supabase
      .from('itinerary_events')
      .insert({
        trip_id: tripId,
        title: title.trim(),
        location: typeof location === 'string' ? location.trim().slice(0, 300) || null : null,
        ...coords,
        place_id: place_id || null,
        starts_at: startsAt,
        sort_order: (last?.sort_order ?? -1) + 1,
      })
      .select(FIELDS).single();
    if (error) {
      console.error('Create stop error:', error.message);
      return sendError(res, 400, 'Could not add the stop. Ask the DBA to run 20261129_invites_route_profile.sql.');
    }
    return sendOk(res, 201, 'Stop added.', { stop: data });
  } catch (err) {
    console.error('Create stop error:', err.message);
    return sendError(res, 500, 'Failed to add stop.');
  }
};

// PUT & PATCH /api/trips/:tripId/stops/:stopId
export const updateStop = async (req, res) => {
  try {
    if (needManager(req, res)) return;
    const { tripId, stopId } = req.params;
    if (!isUuid(stopId)) return sendError(res, 400, 'Invalid stop id.');
    const { title, location, lat, lng, place_id, starts_at } = req.body;
    const updates = {};

    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim() || title.trim().length > 120) {
        return sendError(res, 400, 'Stop name must be 1-120 characters.');
      }
      updates.title = title.trim();
    }
    if (location !== undefined) updates.location = typeof location === 'string' ? location.trim().slice(0, 300) || null : null;
    if (lat !== undefined || lng !== undefined) {
      if (lat === undefined || lng === undefined) {
        return sendError(res, 400, 'Both latitude and longitude must be provided together.');
      }
      const coords = parseCoords(lat, lng);
      if (!coords) return sendError(res, 400, 'Invalid map location.');
      Object.assign(updates, coords);
    }
    if (place_id !== undefined) updates.place_id = place_id || null;
    if (starts_at !== undefined) {
      if (starts_at === null || starts_at === '') updates.starts_at = null;
      else {
        const d = new Date(starts_at);
        if (Number.isNaN(d.getTime())) return sendError(res, 400, 'Invalid date.');
        updates.starts_at = d.toISOString();
      }
    }
    if (Object.keys(updates).length === 0) return sendError(res, 400, 'No changes were provided.');

    const { data, error } = await req.supabase
      .from('itinerary_events').update(updates)
      .eq('event_id', stopId).eq('trip_id', tripId).select(FIELDS).maybeSingle();
    if (error) return sendError(res, 400, error.message);
    if (!data) return sendError(res, 404, 'Stop not found.');
    return sendOk(res, 200, 'Stop updated.', { stop: data });
  } catch (err) {
    console.error('Update stop error:', err.message);
    return sendError(res, 500, 'Failed to update stop.');
  }
};

// PUT /api/trips/:tripId/stops   body: { order: [stopId, stopId, ...] }  -> reorder the route
export const reorderStops = async (req, res) => {
  try {
    if (needManager(req, res)) return;
    const { tripId } = req.params;
    const { order } = req.body;
    if (!Array.isArray(order) || order.length === 0 || order.length > 50 || !order.every(isUuid)) {
      return sendError(res, 400, 'Provide the list of stop ids in the new order.');
    }
    if (new Set(order).size !== order.length) return sendError(res, 400, 'Duplicate stops in the list.');

    const { data: existing, error: fetchError } = await req.supabase
      .from('itinerary_events')
      .select('event_id')
      .eq('trip_id', tripId)
      .in('event_id', order);
    if (fetchError) return sendError(res, 400, fetchError.message);
    if ((existing?.length || 0) !== order.length) {
      return sendError(res, 400, 'One or more stops do not belong to this trip.');
    }

    for (let i = 0; i < order.length; i += 1) {
      const { error } = await req.supabase
        .from('itinerary_events').update({ sort_order: i })
        .eq('event_id', order[i]).eq('trip_id', tripId);
      if (error) return sendError(res, 400, error.message);
    }

    const { data: updatedStops } = await req.supabase
      .from('itinerary_events').select(FIELDS)
      .eq('trip_id', tripId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    return sendOk(res, 200, 'Route order saved.', { stops: updatedStops || [] });
  } catch (err) {
    console.error('Reorder stops error:', err.message);
    return sendError(res, 500, 'Failed to reorder stops.');
  }
};

// DELETE /api/trips/:tripId/stops/:stopId
export const deleteStop = async (req, res) => {
  try {
    if (needManager(req, res)) return;
    const { tripId, stopId } = req.params;
    if (!isUuid(stopId)) return sendError(res, 400, 'Invalid stop id.');
    const { data, error } = await req.supabase
      .from('itinerary_events')
      .delete()
      .eq('event_id', stopId)
      .eq('trip_id', tripId)
      .select('event_id')
      .maybeSingle();
    if (error) return sendError(res, 400, error.message);
    if (!data) return sendError(res, 404, 'Stop not found.');
    return sendOk(res, 200, 'Stop removed.');
  } catch (err) {
    console.error('Delete stop error:', err.message);
    return sendError(res, 500, 'Failed to remove stop.');
  }
};