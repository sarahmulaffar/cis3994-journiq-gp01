import { createAuthClient, createAuthenticatedClient } from "../config/supabaseClient.js";
import { isValidEmail, validateFullName } from "../utils/validators.js";

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message, data: null });

// True when the problem is "we could not talk to Supabase" (not a wrong password etc.)
const isNetworkError = (error) =>
  error?.name === "AuthRetryableFetchError" ||
  /fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(error?.message || "") ||
  error?.status === 0 ||
  error?.status >= 500;

const SERVICE_DOWN =
  "Cannot reach the authentication service (Supabase). Check your internet connection and make sure the Supabase project is active, then try again.";

const DUPLICATE_EMAIL = "An account with this email already exists. Please log in instead.";

// POST /api/auth/register
export const register = async (req, res) => {
  try {
    const { fullName, username, email, password } = req.body || {};

    if (!fullName || !email || !password) {
      return fail(res, 400, "Full name, email, and password are required.");
    }
    if (!isValidEmail(email)) {
      return fail(res, 400, "Please provide a valid email address.");
    }
    if (typeof password !== "string" || password.length < 8) {
      return fail(res, 400, "Password must contain at least 8 characters.");
    }
    if (password.length > 72) {
      return fail(res, 400, "Password must be 72 characters or fewer.");
    }

    const name = validateFullName(fullName);
    if (name.error) return fail(res, 400, name.error);

    if (
      username !== undefined &&
      (typeof username !== "string" ||
        !/^[A-Za-z0-9_]{3,30}$/.test(username.trim()))
    ) {
      return fail(
        res,
        400,
        "Username must be 3-30 characters using letters, numbers, or underscores."
      );
    }

    const { data, error } = await createAuthClient().auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        data: {
          full_name: name.value,
          username: username?.trim() || undefined,
        },
      },
    });

    if (error) {
      console.error("Register error:", error.name, error.code, error.message);

      if (isNetworkError(error)) {
        return fail(res, 503, SERVICE_DOWN);
      }

      // DEF-001: reject duplicate emails when Supabase reports them as an error
      if (
        error.code === "user_already_exists" ||
        /already (registered|been registered|exists)/i.test(error.message)
      ) {
        return fail(res, 409, DUPLICATE_EMAIL);
      }

      return fail(res, 400, error.message);
    }

    // DEF-001: with "Confirm email" on, Supabase hides duplicates by returning a user
    // with no identities instead of an error. Detect that and reject it too.
    if (
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      return fail(res, 409, DUPLICATE_EMAIL);
    }

    return res.status(201).json({
      success: true,
      message: data.session
        ? "Registration successful."
        : "Registration successful. Please verify your email.",
      data: {
        user: data.user,
        accessToken: data.session?.access_token ?? null,
        refreshToken: data.session?.refresh_token ?? null,
      },
    });
  } catch (error) {
    console.error("Registration error:", error.message);
    return fail(res, 500, "An unexpected error occurred during registration.");
  }
};

// POST /api/auth/login
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return fail(res, 400, "Email and password are required.");
    }
    if (!isValidEmail(email)) {
      return fail(res, 400, "Please provide a valid email address.");
    }
    if (typeof password !== "string" || !password) {
      return fail(res, 400, "Please provide a valid password.");
    }

    const { data, error } = await createAuthClient().auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });

    if (error) {
      console.error("Login error:", error.name, error.message);

      if (isNetworkError(error)) {
        return fail(res, 503, SERVICE_DOWN);
      }

      if (/email not confirmed/i.test(error.message)) {
        return fail(
          res,
          401,
          "Please confirm your email address first (check your inbox), then log in."
        );
      }

      return fail(res, 401, "Invalid email or password.");
    }

    // Suspended / deactivated accounts (set by an admin) cannot log in
    const { data: profile } = await createAuthenticatedClient(data.session.access_token)
      .from("users")
      .select("account_status")
      .eq("user_id", data.user.id)
      .maybeSingle();
    if (profile && profile.account_status && profile.account_status !== "active") {
      return fail(
        res,
        403,
        profile.account_status === "suspended"
          ? "This account has been suspended. Contact a Journiq administrator."
          : "This account has been deactivated. Contact a Journiq administrator."
      );
    }

    return res.status(200).json({
      success: true,
      message: "Login successful.",
      data: {
        user: data.user,
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
      },
    });
  } catch (error) {
    console.error("Login error:", error.message);
    return fail(res, 500, "An unexpected error occurred during login.");
  }
};

// POST /api/auth/refresh
// body: { refreshToken } -> new access + refresh tokens
export const refresh = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken || typeof refreshToken !== "string") {
      return fail(res, 400, "Refresh token is required.");
    }

    const { data, error } = await createAuthClient().auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (error || !data?.session) {
      if (error && isNetworkError(error)) {
        return fail(res, 503, SERVICE_DOWN);
      }

      return fail(
        res,
        401,
        "Your session has expired. Please log in again."
      );
    }

    return res.status(200).json({
      success: true,
      message: "Session refreshed.",
      data: {
        user: data.user,
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
      },
    });
  } catch (error) {
    console.error("Refresh error:", error.message);
    return fail(
      res,
      500,
      "An unexpected error occurred while refreshing the session."
    );
  }
};

// PATCH /api/auth/profile
// body: { fullName } (DEF-002: validated update)
export const updateProfile = async (req, res) => {
  try {
    const allowed = ["fullName"];

    const unknown = Object.keys(req.body || {}).filter(
      (k) => !allowed.includes(k)
    );

    if (unknown.length) {
      return fail(
        res,
        400,
        `You can only update: ${allowed.join(", ")}.`
      );
    }

    const name = validateFullName(req.body?.fullName);

    if (name.error) {
      return fail(res, 400, name.error);
    }

    // 1) profile row used by the app
    // Only full_name can change, via a safe database function
    const { error: rpcError } = await req.supabase.rpc(
      "update_my_profile",
      { p_full_name: name.value }
    );

    if (rpcError) {
      console.error(
        "Profile update error:",
        rpcError.code,
        rpcError.message
      );

      const missingFn =
        rpcError.code === "PGRST202" ||
        /update_my_profile/i.test(rpcError.message || "");

      return fail(
        res,
        400,
        missingFn
          ? "Could not update your profile: the update_my_profile database function is missing. Run supabase/RUN_ALL_IN_ORDER.sql (or 20261130_fix_profile_and_create_trip.sql) in the Supabase SQL Editor."
          : `Could not update your profile: ${rpcError.message}`
      );
    }

    // 2) name stored in the login account (shown on the dashboard)
    const token = req.headers.authorization.split(" ")[1];

    const response = await fetch(
      `${process.env.SUPABASE_URL}/auth/v1/user`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          apikey: process.env.SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          data: { full_name: name.value },
        }),
      }
    );

    if (!response.ok) {
      return fail(
        res,
        502,
        "Your profile was saved, but the login account name could not be updated."
      );
    }

    const user = await response.json();

    return res.status(200).json({
      success: true,
      message: "Profile updated.",
      data: { user },
    });
  } catch (error) {
    console.error("Profile update error:", error.message);

    return fail(
      res,
      500,
      "An unexpected error occurred while updating your profile."
    );
  }
};

// ---------------------------------------------------------------------
// Module 1: password recovery, change password, trip history
// ---------------------------------------------------------------------

const MIN_PASSWORD = 8;

const passwordProblem = (p) =>
  typeof p !== "string" || p.length < MIN_PASSWORD
    ? `Password must be at least ${MIN_PASSWORD} characters.`
    : p.length > 72
      ? "Password must be 72 characters or fewer."
      : "";

// Sets a new password for whoever owns `accessToken` (GoTrue: PUT /auth/v1/user)
async function setPasswordWithToken(accessToken, password) {
  const response = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      apikey: process.env.SUPABASE_ANON_KEY || "",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ password }),
    signal: AbortSignal.timeout(10000),
  });
  const body = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, message: body.msg || body.message || body.error_description || "" };
}

// POST /api/auth/forgot-password   body: { email }
// Always answers the same way so nobody can probe which emails have accounts.
export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!isValidEmail(email)) return fail(res, 400, "Please provide a valid email address.");

    const redirectTo = `${process.env.CLIENT_URL || "http://localhost:5173"}/reset-password`;
    const { error } = await createAuthClient().auth.resetPasswordForEmail(
      email.trim().toLowerCase(),
      { redirectTo }
    );

    if (error) {
      console.error("Forgot password error:", error.message);
      if (isNetworkError(error)) return fail(res, 503, SERVICE_DOWN);
      if (error.status === 429) {
        return fail(res, 429, "Too many requests. Please wait a minute and try again.");
      }
    }

    return res.status(200).json({
      success: true,
      message: "If an account exists for that email, a password reset link has been sent.",
      data: null,
    });
  } catch (err) {
    console.error("Forgot password error:", err.message);
    return fail(res, 500, "Could not start password recovery.");
  }
};

// POST /api/auth/reset-password   body: { accessToken, password }
// accessToken comes from the recovery link in the email.
export const resetPassword = async (req, res) => {
  try {
    const { accessToken, password } = req.body;
    if (!accessToken || typeof accessToken !== "string") {
      return fail(res, 400, "This reset link is invalid. Request a new one.");
    }
    const problem = passwordProblem(password);
    if (problem) return fail(res, 400, problem);

    const result = await setPasswordWithToken(accessToken, password);
    if (!result.ok) {
      if (result.status === 401 || result.status === 403) {
        return fail(res, 401, "This reset link has expired. Request a new one.");
      }
      return fail(res, 400, result.message || "Could not reset the password.");
    }

    return res.status(200).json({ success: true, message: "Password updated. You can now log in.", data: null });
  } catch (err) {
    console.error("Reset password error:", err.message);
    return fail(res, 500, "Could not reset the password.");
  }
};

// POST /api/auth/change-password   (logged in)   body: { currentPassword, newPassword }
export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword) return fail(res, 400, "Enter your current password.");
    const problem = passwordProblem(newPassword);
    if (problem) return fail(res, 400, problem);
    if (newPassword === currentPassword) {
      return fail(res, 400, "The new password must be different from the current one.");
    }

    // Prove the person knows the current password
    const { error: signInError } = await createAuthClient().auth.signInWithPassword({
      email: req.user.email,
      password: currentPassword,
    });
    if (signInError) {
      if (isNetworkError(signInError)) return fail(res, 503, SERVICE_DOWN);
      return fail(res, 400, "Your current password is incorrect.");
    }

    const token = req.headers.authorization.split(" ")[1];
    const result = await setPasswordWithToken(token, newPassword);
    if (!result.ok) return fail(res, 400, result.message || "Could not change the password.");

    return res.status(200).json({ success: true, message: "Password changed.", data: null });
  } catch (err) {
    console.error("Change password error:", err.message);
    return fail(res, 500, "Could not change the password.");
  }
};

// GET /api/auth/trip-history   -> every trip the user has been part of
export const getTripHistory = async (req, res) => {
  try {
    const { data, error } = await createAuthenticatedClient(
      req.headers.authorization.split(" ")[1]
    )
      .from("trip_members")
      .select("role, joined_at, left_at, trips(trip_id, title, destination, start_date, end_date)")
      .eq("user_id", req.user.id)
      .order("joined_at", { ascending: false });

    if (error) return fail(res, 400, error.message);

    const today = new Date().toISOString().slice(0, 10);
    const trips = (data || [])
      .filter((m) => m.trips)
      .map((m) => {
        const t = m.trips;
        const end = t.end_date || t.start_date;
        const status = m.left_at
          ? "left"
          : !t.start_date ? "planning"
          : end < today ? "completed"
          : t.start_date > today ? "upcoming" : "ongoing";
        return { ...t, role: m.role, joined_at: m.joined_at, left_at: m.left_at, status };
      });

    return res.status(200).json({ success: true, message: "Trip history retrieved.", data: { trips } });
  } catch (err) {
    console.error("Trip history error:", err.message);
    return fail(res, 500, "Could not load your trip history.");
  }
};
