import { createClient } from "@supabase/supabase-js";

const ALLOWED_STATUSES = ["pending", "in_progress", "completed"];

// User ගේ JWT token එක attach කරලා RLS policies වලට ගැළපෙන Supabase client එකක් හදාගැනීම
const getAuthenticatedSupabase = (req) => {
  const token = req.headers.authorization?.split(" ")[1];
  return createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY,
    {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    }
  );
};

// අදාළ Trip එකේ active member කෙනෙක්ද බලා membership_id එක ගැනීම
const getActiveMembership = async (supabase, tripId, userId) => {
  const { data, error } = await supabase
    .from("trip_members")
    .select("membership_id, role")
    .eq("trip_id", tripId)
    .eq("user_id", userId)
    .is("left_at", null)
    .maybeSingle();

  if (error || !data) return null;
  return data;
};

// assigned_to සඳහා membership_id හෝ user_id දුන්නොත් නිවැරදි membership_id එක සොයාගැනීම
const resolveAssigneeMembershipId = async (supabase, tripId, assigneeId) => {
  if (!assigneeId) return null;

  const { data: byMembership } = await supabase
    .from("trip_members")
    .select("membership_id")
    .eq("trip_id", tripId)
    .eq("membership_id", assigneeId)
    .is("left_at", null)
    .maybeSingle();

  if (byMembership) return byMembership.membership_id;

  const { data: byUser } = await supabase
    .from("trip_members")
    .select("membership_id")
    .eq("trip_id", tripId)
    .eq("user_id", assigneeId)
    .is("left_at", null)
    .maybeSingle();

  return byUser ? byUser.membership_id : undefined;
};

// 1. GET /api/trips/:tripId/tasks - අදාළ Trip එකේ tasks ඔක්කොම ගැනීම
export const getTripTasks = async (req, res) => {
  try {
    const { tripId } = req.params;
    const { status } = req.query;

    if (status && !ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status filter. Allowed values: ${ALLOWED_STATUSES.join(", ")}.`,
        data: null,
      });
    }

    const supabase = getAuthenticatedSupabase(req);

    let query = supabase
      .from("tasks")
      .select("*")
      .eq("trip_id", tripId)
      .order("created_at", { ascending: true });

    if (status) {
      query = query.eq("status", status);
    }

    const { data, error } = await query;

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message,
        data: null,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Trip tasks fetched successfully.",
      data,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: "Internal server error while fetching tasks.",
      data: null,
    });
  }
};

// 2. POST /api/trips/:tripId/tasks - අලුත් Task එකක් නිර්මාණය කිරීම
export const createTask = async (req, res) => {
  try {
    const { tripId } = req.params;
    const { title, description, status, assigned_to, due_date } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({
        success: false,
        message: "Task title is required.",
        data: null,
      });
    }

    if (status !== undefined && !ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Allowed values: ${ALLOWED_STATUSES.join(", ")}.`,
        data: null,
      });
    }

    const supabase = getAuthenticatedSupabase(req);

    // RLS policy එකට අනුව creator ගේ membership_id එක ලබාගැනීම
    const membership = await getActiveMembership(supabase, tripId, req.user.id);

    if (!membership || !["owner", "editor"].includes(membership.role)) {
      return res.status(403).json({
        success: false,
        message: "Access denied. Only active trip owners or editors can create tasks.",
        data: null,
      });
    }

    const resolvedAssignee = await resolveAssigneeMembershipId(
      supabase,
      tripId,
      assigned_to
    );

    if (resolvedAssignee === undefined) {
      return res.status(400).json({
        success: false,
        message: "Assigned user must be an active member of this trip.",
        data: null,
      });
    }

    const newTask = {
      trip_id: tripId,
      title: title.trim(),
      description: description?.trim() || null,
      status: status || "pending",
      assigned_to: resolvedAssignee,
      due_date: due_date || null,
      created_by: membership.membership_id,
    };

    const { data, error } = await supabase
      .from("tasks")
      .insert([newTask])
      .select()
      .single();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message,
        data: null,
      });
    }

    return res.status(201).json({
      success: true,
      message: "Task created successfully.",
      data,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: "Internal server error while creating task.",
      data: null,
    });
  }
};

// 3. PATCH /api/tasks/:taskId - Task එකක විස්තර හෝ Status (pending/in_progress/completed) update කිරීම
export const updateTask = async (req, res) => {
  try {
    const { taskId } = req.params;
    const { title, description, status, assigned_to, due_date } = req.body;

    const supabase = getAuthenticatedSupabase(req);
    const updates = {};

    if (title !== undefined) {
      if (!title.trim()) {
        return res.status(400).json({
          success: false,
          message: "Task title cannot be empty.",
          data: null,
        });
      }
      updates.title = title.trim();
    }
    if (description !== undefined) updates.description = description?.trim() || null;
    if (status !== undefined) {
      if (!ALLOWED_STATUSES.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status. Allowed values: ${ALLOWED_STATUSES.join(", ")}.`,
          data: null,
        });
      }
      updates.status = status;
    }
    if (due_date !== undefined) updates.due_date = due_date || null;

    if (assigned_to !== undefined) {
      if (!assigned_to) {
        updates.assigned_to = null;
      } else {
        const { data: existingTask } = await supabase
          .from("tasks")
          .select("trip_id")
          .eq("task_id", taskId)
          .maybeSingle();

        if (!existingTask) {
          return res.status(404).json({
            success: false,
            message: "Task not found or you do not have permission to access it.",
            data: null,
          });
        }

        const resolvedAssignee = await resolveAssigneeMembershipId(
          supabase,
          existingTask.trip_id,
          assigned_to
        );

        if (resolvedAssignee === undefined) {
          return res.status(400).json({
            success: false,
            message: "Assigned user must be an active member of this trip.",
            data: null,
          });
        }
        updates.assigned_to = resolvedAssignee;
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No valid fields provided for update.",
        data: null,
      });
    }

    const { data, error } = await supabase
      .from("tasks")
      .update(updates)
      .eq("task_id", taskId)
      .select()
      .maybeSingle();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message,
        data: null,
      });
    }

    if (!data) {
      return res.status(404).json({
        success: false,
        message: "Task not found or you do not have permission to update it.",
        data: null,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Task updated successfully.",
      data,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: "Internal server error while updating task.",
      data: null,
    });
  }
};

// 4. DELETE /api/tasks/:taskId - Task එකක් delete කිරීම
export const deleteTask = async (req, res) => {
  try {
    const { taskId } = req.params;
    const supabase = getAuthenticatedSupabase(req);

    const { data, error } = await supabase
      .from("tasks")
      .delete()
      .eq("task_id", taskId)
      .select()
      .maybeSingle();

    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message,
        data: null,
      });
    }

    if (!data) {
      return res.status(404).json({
        success: false,
        message: "Task not found or you do not have permission to delete it.",
        data: null,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Task deleted successfully.",
      data,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: "Internal server error while deleting task.",
      data: null,
    });
  }
};