import express from "express";

import { register, login, refresh, updateProfile } from "../controllers/authController.js";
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

// Protected session routes
router.post("/logout", verifySession, logout);
router.get("/session", verifySession, getSessionUser);
router.patch("/profile", verifySession, updateProfile);

export default router;
