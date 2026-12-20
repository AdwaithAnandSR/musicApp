import axios from "@services/axios";
import rawAxios from "axios";
import { getToken } from "@services/storage.js";

const WORKER_BASE_URL =
    process.env.EXPO_PUBLIC_WORKER_API ??
    "https://p01--musicapp--87699hjhjdrd.code.run";

/**
 * Fetch all users (admin only).
 * @returns {Promise<Array>} array of user objects
 */
export const fetchAllUsers = async () => {
    const res = await axios.get("/auth/allUsers");
    return res.data; // array
};

/**
 * Set a user's verified status (admin only).
 * @param {string}  userId
 * @param {boolean} isVerified
 * @returns {Promise<object>} updated user
 */
export const setUserVerified = async (userId, isVerified) => {
    const res = await axios.post("/users/verify", { userId, isVerified });
    return res.data.user;
};

/**
 * Permanently delete a user account (admin only).
 * @param {string} userId
 * @returns {Promise<object>} { success, message }
 */
export const removeUser = async userId => {
    const res = await axios.post(`/users/delete`, { userId });
    return res.data;
};

/**
 * Permanently delete a song from database (admin only).
 * @param {string} songId
 * @returns {Promise<object>} { success }
 */
export const deleteSongPermanent = async songId => {
    const res = await axios.post("/admin/deleteSong", { id: songId });
    return res.data;
};

/**
 * Permanently delete multiple songs from database (admin only).
 * @param {Array<string>} songIds
 * @returns {Promise<object>} { success }
 */
export const deleteSongsPermanentBatch = async songIds => {
    const res = await axios.post("/admin/deleteSong", { ids: songIds });
    return res.data;
};

/**
 * Fetch a stable batch of songs that do not have generated metadata.
 * @param {{ skip: number, limit: number }} options
 */
export const fetchSongsWithoutMetadata = async ({ skip, limit }) => {
    const res = await axios.post("/admin/metadata/export", { skip, limit });
    return res.data;
};

/**
 * Save metadata produced for an exported batch of songs (admin only).
 * @param {Array<{ _id: string, metadata: object }>} items
 */
export const saveSongsMetadata = async items => {
    const res = await axios.post(
        "/admin/metadata/import",
        { items },
        { timeout: 60000 },
    );
    return res.data;
};

/**
 * Trigger background video generation for a song (admin only).
 * Calls the worker server because video processing uses yt-dlp and internal callbacks.
 * @param {{ songId: string, ytId?: string }} payload
 * @returns {Promise<{ success: boolean, message: string, songId?: string, ytId?: string }>}
 */
export const triggerVideoDownload = async ({ songId, ytId }) => {
    if (!songId) {
        throw new Error("songId is required");
    }
    const token = getToken();
    const res = await rawAxios.post(
        `${WORKER_BASE_URL}/admin/video-download`,
        { songId, ...(ytId ? { ytId } : {}) },
        {
            timeout: 15000,
            headers: {
                "Content-Type": "application/json",
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
        },
    );
    return res.data;
};

