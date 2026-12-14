import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { chatApi } from '../services/api'
import usePolling from '../hooks/usePolling'
import useRealtimeRefresh from '../hooks/useRealtimeRefresh'

function ChatPanel({ tripId, members }) {
  const { accessToken, user } = useAuth()
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const end = useRef(null)

  const load = useCallback(async () => {
    try {
      const result = await chatApi.list(accessToken, tripId)
      setMessages(result.data.messages)
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }, [accessToken, tripId])

  const live = useRealtimeRefresh({ tables: ['trip_messages'], tripId, accessToken, onChange: load })
  usePolling(load, live ? 30000 : 2000)

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [messages.length])

  const nameOf = (id) => {
    const m = members.find((x) => x.user_id === id)
    return m?.users?.full_name || m?.users?.email || 'Former member'
  }

  const send = async (event) => {
    event.preventDefault()
    if (!text.trim() || sending) return
    setSending(true)
    try {
      const result = await chatApi.send(accessToken, tripId, text)
      setText('')
      if (result?.data?.message) {
        setMessages((prev) =>
          prev.some((m) => m.message_id === result.data.message.message_id)
            ? prev
            : [...prev, result.data.message]
        )
      } else {
        await load()
      }
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Trip Group Chat</span>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
          <span className={`h-2 w-2 rounded-full ${live ? 'bg-emerald-500' : 'bg-amber-400'}`} />
          {live ? 'Live' : 'Syncing'}
        </span>
      </div>
      <div className="h-[55vh] space-y-3 overflow-y-auto pr-2">
        {messages.length === 0 && <p className="text-sm text-slate-500">No messages yet. Say hello to your group.</p>}
        {messages.map((m) => {
          const mine = m.sender_id === user?.id
          return (
            <div key={m.message_id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${mine ? 'bg-[#102d4e] text-white' : 'bg-slate-100'}`}>
                {!mine && <p className="text-xs font-semibold text-[#315d80]">{nameOf(m.sender_id)}</p>}
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                <p className="mt-1 text-[10px] opacity-60">{new Date(m.created_at).toLocaleString()}</p>
              </div>
            </div>
          )
        })}
        <div ref={end} />
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      <form onSubmit={send} className="mt-3 flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="Write a message" aria-label="Message" className="min-w-0 flex-1 rounded-lg border border-[#bdcbd7] px-4 py-3 text-sm outline-none focus:border-[#173e62]" />
        <button disabled={sending} className="rounded-lg bg-[#102d4e] px-6 text-sm font-semibold text-white disabled:opacity-60">Send</button>
      </form>
    </section>
  )
}

export default ChatPanel
