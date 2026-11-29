import express from "express";
import { createTrip } from "../controllers/tripController.js";
import { verifySession } from "../middleware/sessionMiddleware.js";

const router = express.Router();

router.post("/", verifySession, createTrip);

export default router;
