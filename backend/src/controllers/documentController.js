import { randomUUID } from 'crypto';
import { sendError, sendOk, isUuid } from '../utils/http.js';
import { canManage } from '../utils/tripAccess.js';
import { logAudit } from './diagramController.js';

const BUCKET = 'trip-documents';
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB per file
const ALLOWED = new Set([
  'application/pdf',
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'text/plain', 'video/mp4', 'video/webm',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const safeName = (name) =>
  String(name || 'file').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+/, '').slice(0, 100) || 'file';

const explain = (e) => {
  const m = (e?.message || '').toLowerCase();
  if (e?.code === '42703' || m.includes('column') && m.includes('kind')) {
    return 'The documents table needs updating. Ask the DBA to run 20261227_media_notifications_settings.sql.';
  }
  if (e?.code === '42P01' || e?.code === 'PGRST205' || m.includes('trip_documents')) {
    return 'The documents table is missing. Ask the DBA to run 20261130_fix_profile_and_create_trip.sql.';
  }
  if (m.includes('bucket not found')) {
    return 'The "trip-documents" storage bucket is missing. Ask the DBA to run 20261130_fix_profile_and_create_trip.sql.';
  }
  if (e?.code === '42501' || m.includes('row-level security') || m.includes('policy')) {
    return 'The database refused the upload (row-level security). Ask the DBA to run 20261130_fix_profile_and_create_trip.sql.';
  }
  return null;
};

// GET /api/trips/:tripId/documents  -> list with short-lived download links
export const getDocuments = async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from('trip_documents')
      .select('document_id, file_name, file_type, file_size, storage_path, created_at, kind, users:uploaded_by(full_name)')
      .eq('trip_id', req.params.tripId)
      .eq('kind', req.query.kind === 'media' ? 'media' : 'document')
      .order('created_at', { ascending: false });
    if (error) return sendError(res, 400, explain(error) || error.message);

    const documents = await Promise.all((data || []).map(async (d) => {
      const { data: signed } = await req.supabase.storage.from(BUCKET).createSignedUrl(d.storage_path, 3600);
      const { storage_path, ...rest } = d;
      return { ...rest, url: signed?.signedUrl || null };
    }));
    return sendOk(res, 200, 'Documents retrieved.', { documents });
  } catch (err) {
    console.error('Get documents error:', err.message);
    return sendError(res, 500, 'Failed to load documents.');
  }
};

// POST /api/trips/:tripId/documents   body: { fileName, fileType, data (base64) }
export const uploadDocument = async (req, res) => {
  try {
    if (!canManage(req.membership)) return sendError(res, 403, 'Only trip owners and editors can upload documents.');
    const { fileName, fileType, data } = req.body || {};
    const kind = req.body?.kind === 'media' ? 'media' : 'document';
    if (kind === 'media' && !/^(image|video)\//.test(fileType)) return sendError(res, 400, 'Media must be a photo or a video.');

    if (typeof fileName !== 'string' || !fileName.trim()) return sendError(res, 400, 'A file name is required.');
    if (!ALLOWED.has(fileType)) return sendError(res, 400, 'Unsupported file type. Use PDF, image, text, Word or Excel files.');
    if (typeof data !== 'string' || !data) return sendError(res, 400, 'The file content is missing.');

    const buffer = Buffer.from(data, 'base64');
    if (buffer.length === 0) return sendError(res, 400, 'The file is empty.');
    if (buffer.length > MAX_BYTES) return sendError(res, 413, 'Each file must be 5 MB or smaller.');

    const { tripId } = req.params;
    const path = `${tripId}/${randomUUID()}-${safeName(fileName)}`;

    const { error: uploadError } = await req.supabase.storage
      .from(BUCKET).upload(path, buffer, { contentType: fileType, upsert: false });
    if (uploadError) {
      console.error('Document upload error:', uploadError.message);
      return sendError(res, 400, explain(uploadError) || 'Unable to upload the document.');
    }

    const { data: row, error } = await req.supabase
      .from('trip_documents')
      .insert({
        trip_id: tripId,
        uploaded_by: req.user.id,
        file_name: fileName.trim().slice(0, 200),
        file_type: fileType,
        file_size: buffer.length,
        storage_path: path,
        kind,
      })
      .select('document_id, file_name, file_type, file_size, created_at')
      .single();
    if (error) {
      await req.supabase.storage.from(BUCKET).remove([path]);
      console.error('Document record error:', error.message);
      return sendError(res, 400, explain(error) || 'Unable to save the document.');
    }

    await logAudit(req.supabase, { tripId, actorUserId: req.user.id, entityType: 'document', entityId: row.document_id, action: 'document_uploaded', details: { file_name: row.file_name } });
    return sendOk(res, 201, 'Document uploaded.', { document: row });
  } catch (err) {
    console.error('Upload document error:', err.message);
    return sendError(res, 500, 'Failed to upload the document.');
  }
};

// DELETE /api/trips/:tripId/documents/:documentId
export const deleteDocument = async (req, res) => {
  try {
    if (!canManage(req.membership)) return sendError(res, 403, 'Only trip owners and editors can delete documents.');
    const { tripId, documentId } = req.params;
    if (!isUuid(documentId)) return sendError(res, 400, 'Invalid document id.');

    const { data: doc, error: findError } = await req.supabase
      .from('trip_documents').select('storage_path').eq('trip_id', tripId).eq('document_id', documentId).maybeSingle();
    if (findError) return sendError(res, 400, explain(findError) || findError.message);
    if (!doc) return sendError(res, 404, 'Document not found.');

    await req.supabase.storage.from(BUCKET).remove([doc.storage_path]);
    const { error } = await req.supabase.from('trip_documents').delete().eq('document_id', documentId);
    if (error) return sendError(res, 400, error.message);

    return sendOk(res, 200, 'Document deleted.');
  } catch (err) {
    console.error('Delete document error:', err.message);
    return sendError(res, 500, 'Failed to delete the document.');
  }
};
