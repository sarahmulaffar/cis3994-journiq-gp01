import express from 'express';
import {
  getExpenses, getExpense, createExpense, updateExpense, deleteExpense,
  getBalances, getOptimalSettlements, createSettlement, updateSettlement,
} from '../controllers/expenseController.js';
import { verifySession } from '../middleware/sessionMiddleware.js';
import { requireMember } from '../utils/tripAccess.js';

// Mounted at /api/trips/:tripId
const router = express.Router({ mergeParams: true });

// Authenticated + must be an active member of the trip
const guard = [verifySession, requireMember];

router.get('/expenses', guard, getExpenses);
router.get('/expenses/:expenseId', guard, getExpense);
router.post('/expenses', guard, createExpense);
router.put('/expenses/:expenseId', guard, updateExpense);
router.patch('/expenses/:expenseId', guard, updateExpense);
router.delete('/expenses/:expenseId', guard, deleteExpense);

router.get('/balances', guard, getBalances);
router.get('/settlements/optimal', guard, getOptimalSettlements);
router.post('/settlements', guard, createSettlement);
router.patch('/settlements/:settlementId', guard, updateSettlement);

export default router;