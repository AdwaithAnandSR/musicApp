import "dotenv/config";

import express from "express";
import cors from "cors";
import cron from "node-cron";
const app = express();

const PORT = process.env.PORT || 5000;

import { connectDB } from "./config/mongodb.config.js";
import indexRoutes from "./routes/index.routes.js";
import authRoutes from "./routes/auth.routes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";
import playlistRoutes from "./routes/playlist.routes.js";
import adminRoutes from "./routes/admin.routes.js";
import userRoutes from "./routes/user.routes.js";
import lyrics from "./routes/lyrics.js";
import temp from "./routes/temp.routes.js";
import streamRoutes from "./routes/stream.routes.js";
import statusRoutes from "./routes/status.routes.js";
import videoStatusRoutes from "./routes/videoStatus.routes.js";
import internalRoutes from "./routes/internal.routes.js";
import { updateChannels } from "./scripts/channelWorker.js";
import { syncFavoriteVideos } from "./scripts/videoSync.js";
import { resumePendingTasks } from "./scripts/resumeTasks.js";
import { initVideoChangeListener } from "./scripts/videoChangeListener.js";

import {
    requireAuth,
    requireAdmin,
    requireInternalSecret,
    requireStatusAuth,
} from "./moddileware/auth.js";

const DEFAULT_ORIGINS = [
    "exp://127.0.0.1:8081",
    "http://10.32.129.27:4321",
    "exp://100.104.246.3:8081",
];
const ALLOWED_ORIGINS = process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(",")
          .map((o) => o.trim())
          .filter(Boolean)
    : DEFAULT_ORIGINS;

app.use(express.json({ limit: "5mb" }));
app.use(
    cors({
        origin(origin, callback) {
            if (!origin || ALLOWED_ORIGINS.includes(origin)) {
                return callback(null, true);
            }
            return callback(null, false);
        },
    })
);

let isWorkerRunning = false;

app.get("/health", (req, res) => {
    res.status(200).send("OK");
});

app.use("/auth", authRoutes);
app.use("/temp", requireAuth, requireAdmin, temp);

if (!process.env.VERCEL) {
    app.use("/stream", requireAuth, streamRoutes);
    app.use("/internal", requireInternalSecret, internalRoutes);
    app.use("/status/video", requireStatusAuth, videoStatusRoutes);
    app.use("/status", requireStatusAuth, statusRoutes);
}

app.use("/", requireAuth, indexRoutes);
app.use("/lyrics", requireAuth, lyrics);
app.use("/dashboard", requireAuth, dashboardRoutes);
app.use("/playlist", requireAuth, playlistRoutes);

app.use("/admin", requireAuth, requireAdmin, adminRoutes);
app.use("/users", requireAuth, requireAdmin, userRoutes);

if (!process.env.VERCEL) {
    // Every day at 7:00 AM
    cron.schedule("0 7 * * *", async () => {
        if (isWorkerRunning) return;

        isWorkerRunning = true;

        try {
            console.log("[Cron] Triggering daily channel sync...");
            await updateChannels();

            console.log(
                "[Cron] Triggering daily video sync for favorited songs..."
            );
            await syncFavoriteVideos();

            console.log("[Daily Sync] Completed.");
        } catch (err) {
            console.error("[Daily Sync] Error:", err);
        } finally {
            isWorkerRunning = false;
        }
    });
}

// Global error handler
app.use((err, req, res, next) => {
    console.error("Unhandled error:", err);
    const status = err.status || 500;
    res.status(status).json({
        success: false,
        message: status >= 500 ? "Internal Server Error" : err.message || "Request failed",
    });
});

await connectDB();

if (!process.env.VERCEL) {
    app.listen(PORT, "0.0.0.0", () => {
        console.log(`Server running at http://localhost:${PORT}`);
        setTimeout(resumePendingTasks, 3000);

        // Start listening to real-time database changes
        initVideoChangeListener();
    });
}

export default app;
