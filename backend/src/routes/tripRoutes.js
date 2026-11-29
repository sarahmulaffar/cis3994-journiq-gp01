import express from "express";
import {
  createTrip, getTrips, getTrip, updateTrip, deleteTrip,
  getTripMembers, addTripMember, updateMemberRole, removeTripMember,
} from "../controllers/tripController.js";
import { verifySession } from "../middleware/sessionMiddleware.js";

const router = express.Router();

// All trip routes require authentication
router.use(verifySession);

// Trip CRUD
router.get("/", getTrips);
router.post("/", createTrip);
router.get("/:tripId", getTrip);
router.put("/:tripId", updateTrip);
router.delete("/:tripId", deleteTrip);

// Members
router.get("/:tripId/members", getTripMembers);
router.post("/:tripId/members", addTripMember);
router.patch("/:tripId/members/:userId", updateMemberRole);
router.delete("/:tripId/members/:userId", removeTripMember);

export default router;
