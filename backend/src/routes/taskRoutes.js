import express from "express";
import {
  getTripTasks,
  createTask,
  updateTask,
  deleteTask,
} from "../controllers/taskController.js";
import { verifySession } from "../middleware/sessionMiddleware.js";

const router = express.Router();

// Trip Task Board CRUD Routes (Protected by JWT session middleware)
router.get("/trips/:tripId/tasks", verifySession, getTripTasks);
router.post("/trips/:tripId/tasks", verifySession, createTask);
router.patch("/tasks/:taskId", verifySession, updateTask);
router.delete("/tasks/:taskId", verifySession, deleteTask);

export default router;