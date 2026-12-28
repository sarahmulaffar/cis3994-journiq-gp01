import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRoutes from './routes/authRoutes.js';
import tripRoutes from './routes/tripRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import expenseRoutes from './routes/expenseRoutes.js';
import diagramRoutes from './routes/diagramRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import stopRoutes from './routes/stopRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import meRoutes from './routes/meRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import { tripInviteRouter, inviteRouter } from './routes/inviteRoutes.js';

const app = express();

app.use(helmet());

const allowedOrigins = [
    process.env.CLIENT_URL,
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost:3000"
].filter(Boolean);

app.use(cors({
    origin: (origin, callback) => {
        // Postman/curl වගේ no-origin requests සහ allowed frontend ports වලට ඉඩ දෙනවා
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            callback(new Error(`CORS blocked for origin: ${origin}`));
        }
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));

// Documents are sent as base64 JSON (max 5 MB file ~ 7 MB body)
app.use(express.json({ limit: '8mb' }));

// Health check: is the API up, and can it reach Supabase?
app.get('/api/health', async (req, res) => {
    try {
        const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/health`, {
            headers: { apikey: process.env.SUPABASE_ANON_KEY || '' },
            signal: AbortSignal.timeout(5000),
        });

        return res.status(r.ok ? 200 : 502).json({
            success: r.ok,
            api: 'running',
            supabase: r.ok ? 'reachable' : `responded with status ${r.status}`,
        });
    } catch (err) {
        return res.status(503).json({
            success: false,
            api: 'running',
            supabase: 'unreachable',
            detail: err.cause?.code || err.message,
            hint: 'The API is running but cannot reach Supabase. Check SUPABASE_URL, your internet/DNS, and that the Supabase project is not paused.',
        });
    }
});

app.use('/api/auth', authRoutes);

// More specific trip sub-routes must come BEFORE the general /api/trips router
app.use('/api/trips/:tripId/tasks', taskRoutes);
app.use('/api/trips/:tripId/documents', documentRoutes);
app.use('/api/me', meRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/trips/:tripId/messages', chatRoutes);
app.use('/api/trips/:tripId/stops', stopRoutes);
app.use('/api/trips/:tripId/invites', tripInviteRouter);
app.use('/api/invites', inviteRouter);
app.use('/api/trips/:tripId', diagramRoutes);
app.use('/api/trips/:tripId', expenseRoutes);
app.use('/api/trips', tripRoutes);
app.use('/api/admin', adminRoutes);

app.get("/", (req, res) => {
    res.status(200).json({
        message: "Journiq API is running!"
    });
});

export default app;