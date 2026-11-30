import { validateTripInput, validateTripUpdate } from "../utils/tripValidation.js";
import { sendError, sendOk, isUuid } from "../utils/http.js";
import { getMembership, canManage } from "../utils/tripAccess.js";
import { logAudit } from "./diagramController.js";

// Turn a database error into a message that says what to fix
const explainTripError = (e) => {
  const m = (e.message || "").toLowerCase();

  if (
    e.code === "PGRST204" ||
    (m.includes("column") &&
      /dest_lat|dest_lng|place_id|cover_image/.test(m))
  ) {
    return "The database is missing the new trip columns. Ask the DBA to run 20261125_modules_2_3_4.sql and 20261130_fix_profile_and_create_trip.sql in the Supabase SQL Editor.";
  }

  if (e.code === "23503" || m.includes("foreign key")) {
    return "Your user profile is missing in public.users. Ask the DBA to run 20261126_auto_create_user_profile.sql, then log in again.";
  }

  if (e.code === "42501" || m.includes("row-level security")) {
    return "The database refused the request (row-level security). Ask the DBA to run 20261125_modules_2_3_4.sql, which adds the access rules.";
  }

  return "Unable to create the trip.";
};

// Explain WHY the profile step failed so the fix is obvious
const explainProfileError = (e) => {
  const m = (e.message || "").toLowerCase();
  const detail = ` [${e.code || "error"}: ${e.message || "unknown"}]`;

  if (e.code === "42501" || m.includes("row-level security")) {
    return "Unable to prepare the trip creator profile: the database blocked it (row-level security). Run 20261130_fix_profile_and_create_trip.sql in the Supabase SQL Editor." + detail;
  }

  if (e.code === "23505") {
    return "Unable to prepare the trip creator profile: an old profile row already uses your email. Run 20261130_fix_profile_and_create_trip.sql in the Supabase SQL Editor, then try again." + detail;
  }

  if (e.code === "PGRST205" || e.code === "42P01") {
    return "Unable to prepare the trip creator profile: the users table was not found. Check SUPABASE_URL and that 20261108_init_schema.sql was run." + detail;
  }

  return "Unable to prepare the trip creator profile." + detail;
};

// Make sure the logged-in user has a row in public.users.
// Preferred: the ensure_my_profile() database function.
// Fallback: look the row up and insert it only if missing.
const ensureProfile = async (supabase, user, email, fullName) => {
  const { error: rpcError } = await supabase.rpc("ensure_my_profile", {
    p_full_name: fullName
  });

  if (!rpcError) return null;

  const missingFn =
    rpcError.code === "PGRST202" ||
    /ensure_my_profile/i.test(rpcError.message || "");

  if (!missingFn) return rpcError;

  const { data: existing, error: lookupError } = await supabase
    .from("users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (lookupError) return lookupError;
  if (existing) return null;

  const { error: insertError } = await supabase
    .from("users")
    .insert({
      user_id: user.id,
      email,
      full_name: fullName
    });

  return insertError || null;
};

export const createTrip = async (req, res) => {
  const { value, error: validationError } = validateTripInput(req.body);

  if (validationError) {
    return res.status(400).json({
      success: false,
      message: validationError,
      data: null
    });
  }

  const email = req.user.email;

  if (!email) {
    return res.status(400).json({
      success: false,
      message: "An email address is required to create a trip.",
      data: null
    });
  }

  const userMetadata = req.user.user_metadata ?? {};

  const fullNameFromMetadata =
    typeof userMetadata.full_name === "string"
      ? userMetadata.full_name.trim()
      : "";

  const nameFromMetadata =
    typeof userMetadata.name === "string"
      ? userMetadata.name.trim()
      : "";

  const fullName =
    fullNameFromMetadata ||
    nameFromMetadata ||
    email.split("@")[0];

  try {
    const profileError = await ensureProfile(
      req.supabase,
      req.user,
      email,
      fullName
    );

    if (profileError) {
      console.error(
        "Trip creator profile error:",
        profileError.code,
        profileError.message
      );

      return res.status(500).json({
        success: false,
        message: explainProfileError(profileError),
        data: null
      });
    }

    const { data: trip, error: tripError } = await req.supabase
      .from("trips")
      .insert({
        title: value.title,
        destination: value.destination,
        start_date: value.startDate,
        end_date: value.endDate,
        visibility: value.visibility,

        // Optional Google Maps location
        ...(value.destLat !== undefined
          ? {
              dest_lat: value.destLat,
              dest_lng: value.destLng,
              place_id: value.placeId
            }
          : {}),

        ...(value.coverImage
          ? { cover_image: value.coverImage }
          : {}),

        created_by: req.user.id
      })
      .select()
      .single();

    if (tripError) {
      console.error(
        "Trip creation error:",
        tripError.code,
        tripError.message
      );

      return res.status(500).json({
        success: false,
        message: explainTripError(tripError),
        data: null
      });
    }

    const { data: membership, error: membershipError } =
      await req.supabase
        .from("trip_members")
        .insert({
          trip_id: trip.trip_id,
          user_id: req.user.id,
          role: "owner"
        })
        .select()
        .single();

    if (membershipError) {
      const { error: cleanupError } = await req.supabase
        .from("trips")
        .delete()
        .eq("trip_id", trip.trip_id);

      console.error(
        "Trip owner membership error:",
        membershipError.message
      );

      if (cleanupError) {
        console.error(
          "Trip cleanup error:",
          cleanupError.message
        );
      }

      return res.status(500).json({
        success: false,
        message: "Unable to finish creating the trip.",
        data: null
      });
    }

    await logAudit(req.supabase, {
      tripId: trip.trip_id,
      actorUserId: req.user.id,
      entityType: "trip",
      entityId: trip.trip_id,
      action: "trip_created",
      details: {
        title: trip.title,
        destination: trip.destination
      }
    });

    return res.status(201).json({
      success: true,
      message: "Trip created successfully.",
      data: {
        trip,
        membership
      }
    });
  } catch (error) {
    console.error(
      "Unexpected trip creation error:",
      error.message
    );

    return res.status(500).json({
      success: false,
      message: "An unexpected error occurred while creating the trip.",
      data: null
    });
  }
};

// GET /api/trips
export const getTrips = async (req, res) => {
  try {
    const supabase = req.supabase;
    const userId = req.user.id;

    const { data: memberships, error: memberError } =
      await supabase
        .from("trip_members")
        .select("trip_id")
        .eq("user_id", userId)
        .is("left_at", null);

    if (memberError) {
      return sendError(res, 400, memberError.message);
    }

    const tripIds = (memberships || []).map(
      (m) => m.trip_id
    );

    if (tripIds.length === 0) {
      return sendOk(
        res,
        200,
        "Trips retrieved successfully.",
        { trips: [] }
      );
    }

    const { data, error } = await supabase
      .from("trips")
      .select("*")
      .in("trip_id", tripIds)
      .order("created_at", { ascending: false });

    if (error) {
      return sendError(res, 400, error.message);
    }

    return sendOk(
      res,
      200,
      "Trips retrieved successfully.",
      { trips: data || [] }
    );
  } catch (error) {
    console.error("Get trips error:", error.message);
    return sendError(
      res,
      500,
      "Failed to retrieve trips."
    );
  }
};

// GET /api/trips/:tripId
// Also returns the caller's role
export const getTrip = async (req, res) => {
  try {
    const { tripId } = req.params;

    if (!isUuid(tripId)) {
      return sendError(res, 400, "Invalid trip id.");
    }

    const membership = await getMembership(
      req.supabase,
      tripId,
      req.user.id
    );

    if (!membership) {
      return sendError(
        res,
        403,
        "You do not have access to this trip."
      );
    }

    const { data: trip, error } = await req.supabase
      .from("trips")
      .select("*")
      .eq("trip_id", tripId)
      .maybeSingle();

    if (error) {
      return sendError(res, 400, error.message);
    }

    if (!trip) {
      return sendError(res, 404, "Trip not found.");
    }

    return sendOk(
      res,
      200,
      "Trip retrieved successfully.",
      {
        trip,
        membership
      }
    );
  } catch (error) {
    console.error("Get trip error:", error.message);

    return sendError(
      res,
      500,
      "Failed to retrieve trip."
    );
  }
};

// PUT /api/trips/:tripId
// body: title, destination, visibility, startDate,
// endDate, destLat, destLng, placeId
export const updateTrip = async (req, res) => {
  try {
    const { tripId } = req.params;

    if (!isUuid(tripId)) {
      return sendError(res, 400, "Invalid trip id.");
    }

    const supabase = req.supabase;

    const membership = await getMembership(
      supabase,
      tripId,
      req.user.id
    );

    if (!canManage(membership)) {
      return sendError(
        res,
        403,
        "Only trip owners and editors can update this trip."
      );
    }

    const {
      value: updates,
      error: validationError
    } = validateTripUpdate(req.body);

    if (validationError) {
      return sendError(
        res,
        400,
        validationError
      );
    }

    // When only one date changes, check the new range
    // against the stored date.
    if (
      ("start_date" in updates) !==
      ("end_date" in updates)
    ) {
      const { data: current } = await supabase
        .from("trips")
        .select("start_date, end_date")
        .eq("trip_id", tripId)
        .maybeSingle();

      const s =
        "start_date" in updates
          ? updates.start_date
          : current?.start_date;

      const e =
        "end_date" in updates
          ? updates.end_date
          : current?.end_date;

      if (s && e && e < s) {
        return sendError(
          res,
          400,
          "End date must be on or after the start date."
        );
      }
    }

    const { data, error } = await supabase
      .from("trips")
      .update(updates)
      .eq("trip_id", tripId)
      .select()
      .single();

    if (error) {
      return sendError(res, 400, error.message);
    }

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: "trip",
      entityId: tripId,
      action: "trip_updated",
      details: updates
    });

    return sendOk(
      res,
      200,
      "Trip updated successfully.",
      { trip: data }
    );
  } catch (error) {
    console.error(
      "Update trip error:",
      error.message
    );

    return sendError(
      res,
      500,
      "Failed to update trip."
    );
  }
};

// DELETE /api/trips/:tripId
export const deleteTrip = async (req, res) => {
  try {
    const { tripId } = req.params;

    if (!isUuid(tripId)) {
      return sendError(res, 400, "Invalid trip id.");
    }

    const membership = await getMembership(
      req.supabase,
      tripId,
      req.user.id
    );

    if (
      !membership ||
      membership.role !== "owner"
    ) {
      return sendError(
        res,
        403,
        "Only the trip owner can delete this trip."
      );
    }

    const { error } = await req.supabase
      .from("trips")
      .delete()
      .eq("trip_id", tripId);

    if (error) {
      return sendError(res, 400, error.message);
    }

    return sendOk(
      res,
      200,
      "Trip deleted successfully."
    );
  } catch (error) {
    console.error(
      "Delete trip error:",
      error.message
    );

    return sendError(
      res,
      500,
      "Failed to delete trip."
    );
  }
};

// GET /api/trips/:tripId/members
export const getTripMembers = async (req, res) => {
  try {
    const { tripId } = req.params;

    if (!isUuid(tripId)) {
      return sendError(res, 400, "Invalid trip id.");
    }

    const membership = await getMembership(
      req.supabase,
      tripId,
      req.user.id
    );

    if (!membership) {
      return sendError(
        res,
        403,
        "You are not a member of this trip."
      );
    }

    const { data, error } = await req.supabase
      .from("trip_members")
      .select(
        "membership_id, user_id, role, joined_at, users(full_name, email)"
      )
      .eq("trip_id", tripId)
      .is("left_at", null)
      .order("joined_at", {
        ascending: true
      });

    if (error) {
      return sendError(res, 400, error.message);
    }

    return sendOk(
      res,
      200,
      "Trip members retrieved successfully.",
      { members: data || [] }
    );
  } catch (error) {
    console.error(
      "Get trip members error:",
      error.message
    );

    return sendError(
      res,
      500,
      "Failed to retrieve trip members."
    );
  }
};

// POST /api/trips/:tripId/members
// body: { email } or { userId }, role?
export const addTripMember = async (req, res) => {
  try {
    const { tripId } = req.params;

    if (!isUuid(tripId)) {
      return sendError(res, 400, "Invalid trip id.");
    }

    const {
      userId,
      email,
      role = "viewer"
    } = req.body;

    const supabase = req.supabase;

    const membership = await getMembership(
      supabase,
      tripId,
      req.user.id
    );

    if (!canManage(membership)) {
      return sendError(
        res,
        403,
        "Only trip owners and editors can add members."
      );
    }

    if (!["editor", "viewer"].includes(role)) {
      return sendError(
        res,
        400,
        "Invalid member role."
      );
    }

    // Resolve the person being invited
    let targetId = userId;

    if (!targetId) {
      if (
        !email ||
        typeof email !== "string"
      ) {
        return sendError(
          res,
          400,
          "Provide an email address or username to invite."
        );
      }

      let found = [];
      let findError = null;

      if (email.includes("@")) {
        const result = await supabase.rpc(
          "find_user_by_email",
          { p_email: email }
        );

        found = result.data || [];
        findError = result.error;
      } else {
        const result = await supabase.rpc(
          "find_user_by_username",
          { p_username: email }
        );

        found = result.data || [];
        findError = result.error;
      }

      if (findError) {
        return sendError(
          res,
          400,
          findError.message
        );
      }

      if (found.length === 0) {
        return sendError(
          res,
          404,
          "No Journiq account found with that email or username. Ask them to sign up first."
        );
      }

      targetId = found[0].user_id;
    } else if (!isUuid(targetId)) {
      return sendError(
        res,
        400,
        "Invalid user id."
      );
    }

    // Existing row? Re-activate if the person previously left.
    const {
      data: existing,
      error: existingError
    } = await supabase
      .from("trip_members")
      .select("membership_id, left_at")
      .eq("trip_id", tripId)
      .eq("user_id", targetId)
      .maybeSingle();

    if (existingError) {
      return sendError(
        res,
        400,
        existingError.message
      );
    }

    if (
      existing &&
      !existing.left_at
    ) {
      return sendError(
        res,
        409,
        "That person is already a member of this trip."
      );
    }

    let result;

    if (existing) {
      result = await supabase
        .from("trip_members")
        .update({
          left_at: null,
          role,
          joined_at: new Date().toISOString()
        })
        .eq(
          "membership_id",
          existing.membership_id
        )
        .select()
        .single();
    } else {
      result = await supabase
        .from("trip_members")
        .insert({
          trip_id: tripId,
          user_id: targetId,
          role
        })
        .select()
        .single();
    }

    if (result.error) {
      return sendError(
        res,
        400,
        "Could not add member."
      );
    }

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: "trip_member",
      entityId: result.data.membership_id,
      action: "member_added",
      details: {
        user_id: targetId,
        role
      }
    });

    return sendOk(
      res,
      201,
      "Trip member added successfully.",
      { member: result.data }
    );
  } catch (error) {
    console.error(
      "Add trip member error:",
      error.message
    );

    return sendError(
      res,
      500,
      "Failed to add trip member."
    );
  }
};

// PATCH /api/trips/:tripId/members/:userId
// body: { role } (owner only)
export const updateMemberRole = async (
  req,
  res
) => {
  try {
    const {
      tripId,
      userId
    } = req.params;

    const { role } = req.body;

    if (
      !isUuid(tripId) ||
      !isUuid(userId)
    ) {
      return sendError(
        res,
        400,
        "Invalid id."
      );
    }

    const membership = await getMembership(
      req.supabase,
      tripId,
      req.user.id
    );

    if (
      !membership ||
      membership.role !== "owner"
    ) {
      return sendError(
        res,
        403,
        "Only the trip owner can change roles."
      );
    }

    if (
      !["editor", "viewer"].includes(role)
    ) {
      return sendError(
        res,
        400,
        "Invalid member role."
      );
    }

    if (userId === req.user.id) {
      return sendError(
        res,
        400,
        "You cannot change your own role."
      );
    }

    const {
      data,
      error
    } = await req.supabase
      .from("trip_members")
      .update({ role })
      .eq("trip_id", tripId)
      .eq("user_id", userId)
      .is("left_at", null)
      .select()
      .maybeSingle();

    if (error) {
      return sendError(
        res,
        400,
        error.message
      );
    }

    if (!data) {
      return sendError(
        res,
        404,
        "Trip member not found."
      );
    }

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: "trip_member",
      entityId: data.membership_id,
      action: "member_role_updated",
      details: {
        user_id: userId,
        role
      }
    });

    return sendOk(
      res,
      200,
      "Member role updated.",
      { member: data }
    );
  } catch (error) {
    console.error(
      "Update member role error:",
      error.message
    );

    return sendError(
      res,
      500,
      "Failed to update member role."
    );
  }
};

// DELETE /api/trips/:tripId/members/:userId
// owner/editor removes anyone but the owner;
// anyone can leave
export const removeTripMember = async (
  req,
  res
) => {
  try {
    const {
      tripId,
      userId
    } = req.params;

    if (
      !isUuid(tripId) ||
      !isUuid(userId)
    ) {
      return sendError(
        res,
        400,
        "Invalid id."
      );
    }

    const supabase = req.supabase;

    const membership = await getMembership(
      supabase,
      tripId,
      req.user.id
    );

    const leavingSelf =
      userId === req.user.id;

    if (
      !membership ||
      (!leavingSelf &&
        !canManage(membership))
    ) {
      return sendError(
        res,
        403,
        "Only trip owners and editors can remove members."
      );
    }

    const {
      data: target,
      error: findError
    } = await supabase
      .from("trip_members")
      .select("membership_id, role")
      .eq("trip_id", tripId)
      .eq("user_id", userId)
      .is("left_at", null)
      .maybeSingle();

    if (findError) {
      return sendError(
        res,
        400,
        findError.message
      );
    }

    if (!target) {
      return sendError(
        res,
        404,
        "Trip member not found."
      );
    }

    if (target.role === "owner") {
      return sendError(
        res,
        400,
        "The trip owner cannot be removed."
      );
    }

    const { error } = await supabase
      .from("trip_members")
      .update({
        left_at: new Date().toISOString()
      })
      .eq(
        "membership_id",
        target.membership_id
      );

    if (error) {
      return sendError(
        res,
        400,
        error.message
      );
    }

    await logAudit(req.supabase, {
      tripId,
      actorUserId: req.user.id,
      entityType: "trip_member",
      entityId: target.membership_id,
      action: "member_removed",
      details: {
        user_id: userId
      }
    });

    return sendOk(
      res,
      200,
      "Trip member removed successfully."
    );
  } catch (error) {
    console.error(
      "Remove trip member error:",
      error.message
    );

    return sendError(
      res,
      500,
      "Failed to remove trip member."
    );
  }
};