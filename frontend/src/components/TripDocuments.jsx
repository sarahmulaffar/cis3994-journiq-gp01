import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { documentApi } from '../services/api'
import { DOC_ACCEPT, MAX_DOC_BYTES, fileToBase64, formatFileSize } from '../utils/files'
import { formatDate } from '../utils/format'

function TripDocuments({ tripId, canManage }) {
  const { accessToken } = useAuth()
  const inputRef = useRef(null)
  const [documents, setDocuments] = useState([])
  const [error, setError] = useState('')
  const [isUploading, setIsUploading] = useState(false)

  const [reloadKey, setReloadKey] = useState(0)
  const load = () => setReloadKey((k) => k + 1)

  useEffect(() => {
    let alive = true
    documentApi.list(accessToken, tripId)
      .then((result) => {
        if (!alive) return
        setDocuments(result.data.documents || [])
        setError('')
      })
      .catch((err) => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [accessToken, tripId, reloadKey])

  const handleFiles = async (event) => {
    const files = [...event.target.files]
    event.target.value = ''
    if (files.length === 0) return
    setError('')
    setIsUploading(true)
    for (const file of files) {
      if (file.size > MAX_DOC_BYTES) {
        setError(`${file.name} is larger than 5 MB.`)
        continue
      }
      try {
        await documentApi.upload(accessToken, tripId, {
          fileName: file.name,
          fileType: file.type,
          data: await fileToBase64(file),
        })
      } catch (err) {
        setError(`${file.name}: ${err.message}`)
      }
    }
    setIsUploading(false)
    load()
  }

  const remove = async (documentId) => {
    if (!window.confirm('Delete this document?')) return
    try {
      await documentApi.remove(accessToken, tripId, documentId)
      load()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-serif text-xl font-semibold">Documents</h2>
        {canManage && (
          <>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={isUploading}
              className="rounded-xl bg-[#102d4e] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60"
            >
              {isUploading ? 'Uploading…' : 'Upload documents'}
            </button>
            <input ref={inputRef} type="file" multiple accept={DOC_ACCEPT} onChange={handleFiles} className="hidden" />
          </>
        )}
      </div>

      {error && <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</p>}

      <ul className="mt-4 divide-y divide-slate-100">
        {documents.map((d) => (
          <li key={d.document_id} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              {d.url ? (
                <a href={d.url} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium text-sky-700 hover:underline">{d.file_name}</a>
              ) : (
                <span className="block truncate text-sm font-medium">{d.file_name}</span>
              )}
              <p className="mt-0.5 text-xs text-slate-500">
                {formatFileSize(d.file_size || 0)} · {d.users?.full_name || 'Member'} · {formatDate(d.created_at)}
              </p>
            </div>
            {canManage && (
              <button type="button" onClick={() => remove(d.document_id)} className="shrink-0 text-xs font-semibold text-red-600 hover:underline">Delete</button>
            )}
          </li>
        ))}
        {documents.length === 0 && !error && <li className="py-4 text-sm text-slate-500">No documents uploaded yet.</li>}
      </ul>
    </section>
  )
}

export default TripDocuments
