import crypto from "crypto";
import jwt from "jsonwebtoken";
import User from "../models/users.js";
import { createTtlLruCache } from "../utils/ttlLruCache.js";

const authUserCache = createTtlLruCache({
    maxEntries: 500,
    ttlMs: 60 * 1000,
});

export function getJwtSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret || typeof secret !== "string") {
        throw new Error("JWT_SECRET environment variable is not configured");
    }
    return secret;
}

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex").slice(0, 16);
}

function safeEqual(a, b) {
    if (typeof a !== "string" || typeof b !== "string") return false;
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

export function evictAuthUserCache(userId) {
    if (!userId) return 0;
    return authUserCache.deleteByPrefix(`${String(userId)}:`);
}

export const requireAuth = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader?.startsWith("Bearer ")) {
            return res
                .status(401)
                .json({ success: false, message: "No token provided" });
        }

        const token = authHeader.slice(7).trim();
        if (!token) {
            return res
                .status(401)
                .json({ success: false, message: "No token provided" });
        }

        let decoded;
        try {
            decoded = jwt.verify(token, getJwtSecret(), {
                algorithms: ["HS256"],
            });
        } catch (err) {
            if (err.message?.includes("JWT_SECRET")) {
                console.error("requireAuth misconfigured:", err.message);
                return res
                    .status(500)
                    .json({ success: false, message: "Server auth misconfigured" });
            }
            if (err.name === "TokenExpiredError") {
                return res
                    .status(401)
                    .json({ success: false, message: "Token expired" });
            }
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
            if (user && user.isVerified && user.activeToken === token) {
                authUserCache.set(cacheKey, user);
            }
        }
        if (!user || user.activeToken !== token) {
            return res.status(401).json({
                success: false,
                message: "Session expired or signed in from another device",
            });
        }
        if (!user.isVerified) {
            authUserCache.delete(cacheKey);
            return res.status(403).json({
                success: false,
                message: "Account pending admin verification",
            });
        }

        req.user = {
            id: String(decoded.id),
            username: decoded.username,
            role: user.role,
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
    if (req.user?.role !== "admin") {
        return res
            .status(403)
            .json({ success: false, message: "Admin access required" });
    }
    next();
};

export const requireInternalSecret = (req, res, next) => {
    const expected = process.env.INTERNAL_API_SECRET;
    if (!expected) {
        return res.status(503).json({
            success: false,
            message: "INTERNAL_API_SECRET is not configured",
        });
    }

    const headerSecret = req.headers["x-internal-secret"];
    const authHeader = req.headers.authorization;
    const bearerSecret =
        typeof authHeader === "string" && authHeader.startsWith("Bearer ")
            ? authHeader.slice(7).trim()
            : null;
    const provided =
        typeof headerSecret === "string" ? headerSecret : bearerSecret;

    if (!provided || !safeEqual(provided, expected)) {
        return res
            .status(401)
            .json({ success: false, message: "Unauthorized" });
    }
    next();
};

export const requireStatusAuth = async (req, res, next) => {
    const statusToken = process.env.STATUS_TOKEN;
    const headerToken = req.headers["x-status-token"];
    const queryToken =
        typeof req.query?.token === "string" ? req.query.token : null;

    if (statusToken) {
        if (
            (typeof headerToken === "string" &&
                safeEqual(headerToken, statusToken)) ||
            (queryToken && safeEqual(queryToken, statusToken))
        ) {
            return next();
        }
        const authHeader = req.headers.authorization;
        if (typeof authHeader === "string" && authHeader.startsWith("Basic ")) {
            const decoded = Buffer.from(authHeader.slice(6), "base64").toString(
                "utf8"
            );
            const sep = decoded.indexOf(":");
            const password = sep >= 0 ? decoded.slice(sep + 1) : "";
            if (safeEqual(password, statusToken)) {
                return next();
            }
        }
    }

    if (
        typeof req.headers.authorization === "string" &&
        req.headers.authorization.startsWith("Bearer ")
    ) {
        return requireAuth(req, res, () => requireAdmin(req, res, next));
    }

    if (statusToken && req.method === "GET" && req.accepts("html") === "html") {
        res.setHeader("WWW-Authenticate", 'Basic realm="Status Dashboard"');
    }
    return res.status(401).json({ success: false, message: "Unauthorized" });
};
