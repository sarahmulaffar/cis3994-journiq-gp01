import express from "express";

import { register, login, refresh, updateProfile, forgotPassword, resetPassword, changePassword, getTripHistory } from "../controllers/authController.js";
import {
  logout,
  getSessionUser,
} from "../controllers/sessionController.js";

import { verifySession } from "../middleware/sessionMiddleware.js";

const router = express.Router();

// Public authentication routes
router.post("/register", register);
router.post("/login", login);
router.post("/refresh", refresh);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

// Protected session routes
router.post("/logout", verifySession, logout);
router.get("/session", verifySession, getSessionUser);
router.patch("/profile", verifySession, updateProfile);
router.post("/change-password", verifySession, changePassword);
router.get("/trip-history", verifySession, getTripHistory);

export default router;
