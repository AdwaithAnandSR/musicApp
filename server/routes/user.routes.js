import express from "express";
import mongoose from "mongoose";
import User from "../models/users.js";
import { verifyUser } from "../handlers/auth.handler.js";
import { evictAuthUserCache } from "../moddileware/auth.js";

const router = express.Router();

router.post("/delete", async (req, res) => {
    try {
        const { userId } = req.body || {};

        if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
            return res
                .status(400)
                .json({ success: false, message: "Valid userId is required" });
        }

        // Prevent admins from deleting themselves
        if (String(userId) === String(req.user.id)) {
            return res.status(400).json({
                success: false,
                message: "You cannot delete your own account",
            });
        }

        const user = await User.findByIdAndDelete(userId);

        if (!user) {
            return res
                .status(404)
                .json({ success: false, message: "User not found" });
        }

        evictAuthUserCache(userId);
        res.json({ success: true, message: `User "${user.username}" deleted` });
    } catch (error) {
        console.error("deleteUser error:", error);
        res.status(500).json({ success: false, message: "Server error" });
    }
});

// POST /users/verify  (requires admin; delegates to shared handler)
router.post("/verify", verifyUser);

export default router;
