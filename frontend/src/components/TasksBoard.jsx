import { useCallback, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { taskApi, diagramApi } from '../services/api'
import usePolling from '../hooks/usePolling'
import useRealtimeRefresh from '../hooks/useRealtimeRefresh'
import { dateInputToIso, formatDate, toDateInput } from '../utils/format'

const COLUMNS = [
  {
    id: 'pending',
    label: 'To do',
    tone: 'bg-slate-100 text-slate-700',
  },
  {
    id: 'in_progress',
    label: 'In progress',
    tone: 'bg-amber-100 text-amber-800',
  },
  {
    id: 'completed',
    label: 'Done',
    tone: 'bg-emerald-100 text-emerald-800',
  },
]

const inputClass =
  'w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100'

function TaskModal({ task, members, onClose, onSave }) {
  const [form, setForm] = useState({
    title: task?.title || '',
    description: task?.description || '',
    assigned_to: task?.assigned_to || '',
    due_date: toDateInput(task?.due_date),
    status: task?.status || 'pending',
  })

  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const set = (f) => (e) =>
    setForm((s) => ({
      ...s,
      [f]: e.target.value,
    }))

  const submit = async (e) => {
    e.preventDefault()

    if (!form.title.trim()) {
      return setError('Task title is required.')
    }

    try {
      setIsSaving(true)

      await onSave({
        title: form.title,
        description: form.description,
        assigned_to: form.assigned_to || null,
        due_date: dateInputToIso(form.due_date),
        status: form.status,
      })
    } catch (err) {
      setError(err.message)
      setIsSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <form
        onSubmit={submit}
        className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <h3 className="font-serif text-xl font-semibold">
          {task ? 'Edit task' : 'New task'}
        </h3>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <div>
          <label className="mb-1 block text-sm font-medium">
            Title
          </label>

          <input
            className={inputClass}
            value={form.title}
            onChange={set('title')}
            maxLength={200}
            placeholder="Book the tuk-tuk to the waterfall"
            autoFocus
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">
            Description (optional)
          </label>

          <textarea
            className={inputClass}
            rows={3}
            value={form.description}
            onChange={set('description')}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-sm font-medium">
              Assign to
            </label>

            <select
              className={inputClass}
              value={form.assigned_to}
              onChange={set('assigned_to')}
            >
              <option value="">Unassigned</option>

              {members.map((m) => (
                <option
                  key={m.membership_id}
                  value={m.membership_id}
                >
                  {m.users?.full_name || m.users?.email}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium">
              Due date
            </label>

            <input
              type="date"
              className={inputClass}
              value={form.due_date}
              onChange={set('due_date')}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium">
            Status
          </label>

          <select
            className={inputClass}
            value={form.status}
            onChange={set('status')}
          >
            {COLUMNS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>

          <button
            type="submit"
            disabled={isSaving}
            className="rounded-xl bg-[#102d4e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b466d] disabled:opacity-60"
          >
            {isSaving ? 'Saving…' : 'Save task'}
          </button>
        </div>
      </form>
    </div>
  )
}

function TasksBoard({
  tripId,
  members,
  myMembershipId,
  canManage,
}) {
  const { accessToken } = useAuth()

  const [tasks, setTasks] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState(null)
  const [filter, setFilter] = useState('all')

  const load = useCallback(async () => {
    try {
      const result = await taskApi.list(
        accessToken,
        tripId
      )

      setTasks(result.data.tasks)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setIsLoading(false)
    }
  }, [accessToken, tripId])

  // Live updates through Supabase Realtime;
  // polling is only a slow safety net.
  const live = useRealtimeRefresh({
    tables: ['tasks'],
    tripId,
    accessToken,
    onChange: load,
  })

  usePolling(
    load,
    live ? 30000 : 10000,
    Boolean(accessToken)
  )

  const nameOf = useMemo(
    () =>
      Object.fromEntries(
        members.map((m) => [
          m.membership_id,
          m.users?.full_name ||
            m.users?.email ||
            'Member',
        ])
      ),
    [members]
  )

  const visible =
    filter === 'mine'
      ? tasks.filter(
          (t) => t.assigned_to === myMembershipId
        )
      : tasks

  const doneCount = tasks.filter(
    (t) => t.status === 'completed'
  ).length

  const progress = tasks.length
    ? Math.round((doneCount / tasks.length) * 100)
    : 0

  const handleSave = async (values) => {
    if (modal?.task_id) {
      await taskApi.update(
        accessToken,
        tripId,
        modal.task_id,
        values
      )
    } else {
      await taskApi.create(
        accessToken,
        tripId,
        values
      )
    }

    setModal(null)
    load()
  }

  const move = async (task, status) => {
    const previous = tasks

    setTasks((list) =>
      list.map((t) =>
        t.task_id === task.task_id
          ? { ...t, status }
          : t
      )
    )

    try {
      await taskApi.update(
        accessToken,
        tripId,
        task.task_id,
        { status }
      )
    } catch (err) {
      setTasks(previous)
      setError(err.message)
    }
  }

  const remove = async (task) => {
    if (
      !window.confirm(
        `Delete “${task.title}”?`
      )
    ) {
      return
    }

    try {
      await taskApi.remove(
        accessToken,
        tripId,
        task.task_id
      )

      load()
    } catch (err) {
      setError(err.message)
    }
  }

  const isOverdue = (t) =>
    t.due_date &&
    t.status !== 'completed' &&
    new Date(t.due_date) < new Date()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-white p-5 shadow-sm">
        <div className="min-w-[220px] flex-1">
          <div className="mb-2 flex justify-between text-sm">
            <span className="font-medium">
              Trip progress
            </span>

            <span className="text-slate-500">
              {doneCount} of {tasks.length} done ·{' '}
              {progress}%
            </span>
          </div>

          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{
                width: `${progress}%`,
              }}
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex overflow-hidden rounded-xl border border-slate-300 text-sm">
            {[
              ['all', 'All'],
              ['mine', 'Mine'],
            ].map(([id, label]) => (
              <button
                key={id}
                onClick={() => setFilter(id)}
                className={`px-4 py-2 ${
                  filter === id
                    ? 'bg-[#102d4e] text-white'
                    : 'bg-white text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Calendar sync feature from create-trip-fixes */}
          <button
            onClick={async () => {
              try {
                await diagramApi.requestCalendarSync(
                  accessToken,
                  tripId,
                  'ics'
                )

                window.alert(
                  'Calendar sync request created. You can use the trip calendar export when it is ready.'
                )
              } catch (err) {
                setError(err.message)
              }
            }}
            className="rounded-xl border border-[#102d4e] px-4 py-2.5 text-sm font-semibold text-[#102d4e] hover:bg-slate-50"
          >
            📅 Sync calendar
          </button>

          <button
            onClick={() => setModal({})}
            className="rounded-xl bg-[#102d4e] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b466d]"
          >
            + Add task
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {isLoading && (
        <p className="text-center text-sm text-slate-500">
          Loading tasks…
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {COLUMNS.map((col) => {
          const items = visible.filter(
            (t) => t.status === col.id
          )

          return (
            <section
              key={col.id}
              className="rounded-2xl bg-slate-100/70 p-4"
            >
              <div className="mb-3 flex items-center justify-between">
                <h4 className="font-semibold">
                  {col.label}
                </h4>

                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${col.tone}`}
                >
                  {items.length}
                </span>
              </div>

              <div className="space-y-3">
                {items.length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-400">
                    Nothing here
                  </p>
                )}

                {items.map((t) => (
                  <article
                    key={t.task_id}
                    className="rounded-xl bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h5 className="text-sm font-semibold">
                        {t.title}
                      </h5>

                      <button
                        onClick={() => setModal(t)}
                        className="text-xs text-sky-700 hover:underline"
                      >
                        Edit
                      </button>
                    </div>

                    {t.description && (
                      <p className="mt-1 line-clamp-3 text-xs text-slate-500">
                        {t.description}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-full bg-sky-50 px-2.5 py-1 text-sky-700">
                        👤{' '}
                        {t.assigned_to
                          ? nameOf[t.assigned_to] ||
                            'Former member'
                          : 'Unassigned'}
                      </span>

                      {t.due_date && (
                        <span
                          className={`rounded-full px-2.5 py-1 ${
                            isOverdue(t)
                              ? 'bg-red-50 text-red-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          📅 {formatDate(t.due_date)}
                          {isOverdue(t) &&
                            ' · overdue'}
                        </span>
                      )}
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
                      <div className="flex gap-1">
                        {COLUMNS.filter(
                          (c) => c.id !== t.status
                        ).map((c) => (
                          <button
                            key={c.id}
                            onClick={() =>
                              move(t, c.id)
                            }
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                          >
                            → {c.label}
                          </button>
                        ))}
                      </div>

                      {(canManage ||
                        t.created_by ===
                          myMembershipId) && (
                        <button
                          onClick={() => remove(t)}
                          className="text-[11px] font-semibold text-red-600 hover:underline"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )
        })}
      </div>

      {modal && (
        <TaskModal
          task={modal.task_id ? modal : null}
          members={members}
          onClose={() => setModal(null)}
          onSave={handleSave}
        />
      )}
    </div>
  )
}

export default TasksBoard