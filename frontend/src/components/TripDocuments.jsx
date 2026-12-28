import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { documentApi } from '../services/api'
import { DOC_ACCEPT, MAX_DOC_BYTES, fileToBase64, formatFileSize } from '../utils/files'
import { formatDate } from '../utils/format'

function TripDocuments({ tripId, canManage, kind = 'document' }) {
  const media = kind === 'media'
  const [search, setSearch] = useState('')
  const { accessToken } = useAuth()
  const inputRef = useRef(null)
  const [documents, setDocuments] = useState([])
  const [error, setError] = useState('')
  const [isUploading, setIsUploading] = useState(false)

  const [reloadKey, setReloadKey] = useState(0)
  const load = () => setReloadKey((k) => k + 1)

  useEffect(() => {
    let alive = true
    documentApi.list(accessToken, tripId, kind)
      .then((result) => {
        if (!alive) return
        setDocuments(result.data.documents || [])
        setError('')
      })
      .catch((err) => { if (alive) setError(err.message) })
    return () => { alive = false }
  }, [accessToken, tripId, kind, reloadKey])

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
          kind,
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

  const shown = documents.filter((d) => d.file_name.toLowerCase().includes(search.toLowerCase()))

  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div><h2 className="font-serif text-xl font-semibold">{media ? 'Trip Media' : 'Trip Document Vault'}</h2><p className="text-xs text-slate-500">{media ? 'Photos and videos, newest first (max 5 MB each)' : 'Your travel vault'} · {formatFileSize(documents.reduce((n, d) => n + (d.file_size || 0), 0))} used</p></div>
        {canManage && (
          <>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={isUploading}
              className="rounded-xl bg-[#102d4e] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60"
            >
              {isUploading ? 'Uploading…' : media ? '+ Upload photos or videos' : '+ Upload document'}
            </button>
            <input ref={inputRef} type="file" multiple accept={media ? 'image/*,video/mp4,video/webm' : DOC_ACCEPT} onChange={handleFiles} className="hidden" />
          </>
        )}
      </div>

      {error && <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">{error}</p>}

      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={media ? 'Search photos and videos…' : 'Search documents, tickets, receipts…'} aria-label="Search" className="mt-4 w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm outline-none focus:border-[#173e62]" />

      <ul className={media ? 'mt-4 grid grid-cols-2 gap-3 md:grid-cols-3' : 'mt-4 space-y-3'}>
        {shown.map((d) => (
          <li key={d.document_id} className={media ? 'overflow-hidden rounded-xl border border-slate-100 bg-slate-50' : 'flex items-center justify-between gap-3 rounded-xl border border-slate-100 p-3 shadow-sm'}>
            {media ? (
              <>
                {d.url && (d.file_type.startsWith('video/')
                  ? <video src={d.url} controls className="h-40 w-full object-cover" />
                  : <a href={d.url} target="_blank" rel="noreferrer"><img src={d.url} alt={d.file_name} className="h-40 w-full object-cover" /></a>)}
                <div className="flex items-center justify-between gap-2 p-2 text-xs">
                  <span className="truncate">{d.users?.full_name || 'Member'} · {formatDate(d.created_at)}</span>
                  {canManage && <button type="button" onClick={() => remove(d.document_id)} className="font-semibold text-red-600">Delete</button>}
                </div>
              </>
            ) : (
              <>
                <div className="flex min-w-0 items-center gap-3">
                  <span aria-hidden="true" className="rounded-lg bg-blue-50 p-2">{d.file_type.startsWith('image/') ? '🖼️' : '📄'}</span>
                  <div className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{d.file_name}</span>
                    <p className="text-xs text-slate-500">{formatFileSize(d.file_size || 0)} · Uploaded {formatDate(d.created_at)} by {d.users?.full_name || 'Member'}</p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-3 text-xs font-semibold">
                  {d.url && <a href={d.url} target="_blank" rel="noreferrer" className="text-[#1d5fd1]">View</a>}
                  {d.url && <a href={d.url} download={d.file_name} className="text-[#1d5fd1]">Download</a>}
                  {canManage && <button type="button" onClick={() => remove(d.document_id)} className="text-red-600">Delete</button>}
                </div>
              </>
            )}
          </li>
        ))}
        {shown.length === 0 && !error && <li className="col-span-full py-4 text-sm text-slate-500">{media ? 'No photos or videos yet.' : 'No documents uploaded yet.'}</li>}
      </ul>
    </section>
  )
}

export default TripDocuments
