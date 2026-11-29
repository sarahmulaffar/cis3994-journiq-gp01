import express from "express";
import cors from "cors";
import helmet from "helmet";
import authRoutes from './routes/authRoutes.js';
import tripRoutes from './routes/tripRoutes.js';

const app = express();

app.use(helmet());

app.use(cors({
    origin: process.env.CLIENT_URL,
    credentials: true
}));

app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/trips', tripRoutes);

app.get("/", (req, res) => {
    res.status(200).json({
        message: "Journiq API is running!"
    });
});

export default app;