import crypto from "crypto";
import jwt from "jsonwebtoken";
import User from "../models/users.js";
import { createTtlLruCache } from "../utils/ttlLruCache.js";

const JWT_SECRET = process.env.JWT_SECRET;
const authUserCache = createTtlLruCache({
    maxEntries: 500,
    ttlMs: 60 * 1000,
});

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex").slice(0, 16);
}

export const requireAuth = async (req, res, next) => {
    try {
        
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith("Bearer "))
            return res
                .status(401)
                .json({ success: false, message: "No token provided" });

        const token = authHeader.split(" ")[1];

        let decoded;
        try {
            decoded = jwt.verify(token, JWT_SECRET);
        
        } catch (err) {
            if (err.name === "TokenExpiredError")
                return res
                    .status(401)
                    .json({ success: false, message: "Token expired" });
            return res
                .status(401)
                .json({ success: false, message: "Invalid token" });
        }

        // Single-device check: reuse warm-instance 60s cache keyed by userId:tokenHash
        const cacheKey = `${decoded.id}:${hashToken(token)}`;
        let user = authUserCache.get(cacheKey);
        if (!user) {
            user = await User.findById(decoded.id)
                .select("activeToken role isVerified")
                .lean();
            if (user && user.activeToken === token) {
                authUserCache.set(cacheKey, user);
            }
        }
        if (!user || user.activeToken !== token)
            return res.status(401).json({
                success: false,
                message: "Session expired or signed in from another device"
            });

        req.user = {
            id: decoded.id,
            username: decoded.username,
            role: decoded.role
        };
        next();
    } catch (error) {
        console.error("requireAuth error:", error);
        return res
            .status(500)
            .json({ success: false, message: "Server error" });
    }
};

export const requireAdmin = (req, res, next) => {
    if (req.user?.role !== "admin")
        return res
            .status(403)
            .json({ success: false, message: "Admin access required" });
    next();
};
