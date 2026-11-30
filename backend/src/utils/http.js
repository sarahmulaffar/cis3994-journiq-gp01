export const sendError = (res, status, message) =>
  res.status(status).json({ success: false, message, data: null });

export const sendOk = (res, status, message, data = null) =>
  res.status(status).json({ success: true, message, data });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
