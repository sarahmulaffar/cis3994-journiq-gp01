import { sendError, sendOk, isUuid } from '../utils/http.js';
import { canManage, getActiveMemberIds } from '../utils/tripAccess.js';
import { logAudit } from './diagramController.js';

const STATUSES = ['pending', 'in_progress', 'completed'];

const parseDue = (value) => {
  if (value === undefined) return { skip: true };
  if (value === null || value === '') return { value: null };
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return { error: 'Invalid due date.' };
  return { value: d.toISOString() };
};

// GET /api/trips/:tripId/tasks
export const getTasks = async (req, res) => {
  try {
    const { status } = req.query;

    if (status && !STATUSES.includes(status)) {
      return sendError(res, 400, 'Invalid task status filter.');
    }

    let query = req.supabase
      .from('tasks')
      .select('*')
      .eq('trip_id', req.params.tripId)
      .order('created_at', { ascending: true });

    if (status) {
      query = query.eq('status', status);
    }

    const { data, error } = await query;

    if (error) return sendError(res, 400, error.message);

    return sendOk(res, 200, 'Tasks retrieved successfully.', {
      tasks: data || []
    });
  } catch (err) {
    console.error('Get tasks error:', err.message);
    return sendError(res, 500, 'Failed to retrieve tasks.');
  }
};

// POST /api/trips/:tripId/tasks
export const createTask = async (req, res) => {
  try {
    const { tripId } = req.params;
    const {
      title,
      description,
      assigned_to,
      due_date,
      status = 'pending'
    } = req.body;

    if (typeof title !== 'string' || !title.trim()) {
      return sendError(res, 400, 'Task title is required.');
    }

    if (title.trim().length > 200) {
      return sendError(res, 400, 'Task title is too long (max 200 characters).');
    }

    if (!STATUSES.includes(status)) {
      return sendError(res, 400, 'Invalid task status.');
    }

    const due = parseDue(due_date);

    if (due.error) {
      return sendError(res, 400, due.error);
    }

    if (assigned_to) {
      const active = await getActiveMemberIds(req.supabase, tripId);

      if (!active.has(assigned_to)) {
        return sendError(
          res,
          400,
          'Assignee must be an active member of this trip.'
        );
      }
    }

    const { data, error } = await req.supabase
      .from('tasks')
      .insert({
        trip_id: tripId,
        title: title.trim(),
        description: description?.trim() || null,
        assigned_to: assigned_to || null,
        due_date: due.skip ? null : due.value,
        status,
        created_by: req.membership.membership_id,
      })
      .select()
      .single();

    if (error) return sendError(res, 400, error.message);

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: 'task',
      entityId: data.task_id,
      action: 'task_created',
      details: {
        title: data.title,
        assigned_to: data.assigned_to,
        due_date: data.due_date,
        status: data.status
      }
    });

    return sendOk(res, 201, 'Task created successfully.', {
      task: data
    });
  } catch (err) {
    console.error('Create task error:', err.message);
    return sendError(res, 500, 'Failed to create task.');
  }
};

// PUT & PATCH /api/trips/:tripId/tasks/:taskId
export const updateTask = async (req, res) => {
  try {
    const { tripId, taskId } = req.params;

    if (!isUuid(taskId)) {
      return sendError(res, 400, 'Invalid task id.');
    }

    const {
      title,
      description,
      assigned_to,
      due_date,
      status
    } = req.body;

    const updates = {};

    if (title !== undefined) {
      if (typeof title !== 'string' || !title.trim()) {
        return sendError(res, 400, 'Task title cannot be empty.');
      }

      if (title.trim().length > 200) {
        return sendError(
          res,
          400,
          'Task title is too long (max 200 characters).'
        );
      }

      updates.title = title.trim();
    }

    if (description !== undefined) {
      updates.description = description?.trim() || null;
    }

    if (status !== undefined) {
      if (!STATUSES.includes(status)) {
        return sendError(res, 400, 'Invalid task status.');
      }

      updates.status = status;
    }

    const due = parseDue(due_date);

    if (due.error) {
      return sendError(res, 400, due.error);
    }

    if (!due.skip) {
      updates.due_date = due.value;
    }

    if (assigned_to !== undefined) {
      if (assigned_to) {
        const active = await getActiveMemberIds(req.supabase, tripId);

        if (!active.has(assigned_to)) {
          return sendError(
            res,
            400,
            'Assignee must be an active member of this trip.'
          );
        }
      }

      updates.assigned_to = assigned_to || null;
    }

    if (Object.keys(updates).length === 0) {
      return sendError(res, 400, 'No changes were provided.');
    }

    const { data, error } = await req.supabase
      .from('tasks')
      .update(updates)
      .eq('task_id', taskId)
      .eq('trip_id', tripId)
      .select()
      .maybeSingle();

    if (error) return sendError(res, 400, error.message);

    if (!data) {
      return sendError(res, 404, 'Task not found.');
    }

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: 'task',
      entityId: data.task_id,
      action: 'task_updated',
      details: updates
    });

    return sendOk(res, 200, 'Task updated successfully.', {
      task: data
    });
  } catch (err) {
    console.error('Update task error:', err.message);
    return sendError(res, 500, 'Failed to update task.');
  }
};

// DELETE /api/trips/:tripId/tasks/:taskId
// (owner/editor or the task's creator)
export const deleteTask = async (req, res) => {
  try {
    const { tripId, taskId } = req.params;

    if (!isUuid(taskId)) {
      return sendError(res, 400, 'Invalid task id.');
    }

    const { data: task, error: findError } = await req.supabase
      .from('tasks')
      .select('task_id, created_by')
      .eq('task_id', taskId)
      .eq('trip_id', tripId)
      .maybeSingle();

    if (findError) {
      return sendError(res, 400, findError.message);
    }

    if (!task) {
      return sendError(res, 404, 'Task not found.');
    }

    const isCreator =
      task.created_by === req.membership.membership_id;

    if (!canManage(req.membership) && !isCreator) {
      return sendError(
        res,
        403,
        'Only owners, editors or the task creator can delete this task.'
      );
    }

    const { error } = await req.supabase
      .from('tasks')
      .delete()
      .eq('task_id', taskId);

    if (error) {
      return sendError(res, 400, error.message);
    }

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: 'task',
      entityId: taskId,
      action: 'task_deleted'
    });

    return sendOk(res, 200, 'Task deleted successfully.');
  } catch (err) {
    console.error('Delete task error:', err.message);
    return sendError(res, 500, 'Failed to delete task.');
  }
};