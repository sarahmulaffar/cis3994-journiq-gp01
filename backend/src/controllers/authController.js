import { createAuthClient } from "../config/supabaseClient.js";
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