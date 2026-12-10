import axios from "@services/axios";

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

