import express from "express";
const router = express.Router();

import {
    register,
    login,
    logout,
    me,
    allUsers,
    verifyUser
} from "../handlers/auth.handler.js";
import { requireAuth, requireAdmin } from "../moddileware/auth.js";

const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 20;
const MAX_TRACKED_IPS = 2000;
const authAttempts = new Map();

function rateLimitAuth(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    let entry = authAttempts.get(ip);

    if (!entry || now > entry.resetAt) {
        if (authAttempts.size >= MAX_TRACKED_IPS) {
            const firstKey = authAttempts.keys().next().value;
            if (firstKey !== undefined) authAttempts.delete(firstKey);
        }
        entry = { count: 0, resetAt: now + AUTH_WINDOW_MS };
        authAttempts.set(ip, entry);
    }

    entry.count += 1;
    if (entry.count > AUTH_MAX_ATTEMPTS) {
        return res.status(429).json({
            success: false,
            message: "Too many attempts. Please try again later."
        });
    }
    next();
}

// ── Public ─────────────────────────────────────────────
router.post("/register", rateLimitAuth, register);
router.post("/login", rateLimitAuth, login);

// ── Authenticated ───────────────────────────────────────
router.post("/logout", requireAuth, logout);
router.get("/me", requireAuth, me); // client uses this on startup to validate stored token

// ── Admin only ──────────────────────────────────────────
router.get("/allUsers", requireAuth, requireAdmin, allUsers);
router.post("/verify", requireAuth, requireAdmin, verifyUser); // { userId, isVerified: true/false }

export default router;
