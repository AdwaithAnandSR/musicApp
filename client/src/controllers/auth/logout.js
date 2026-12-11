import api from "../../services/axios.js";
import queryClient from "../../services/queryClient.js";
import { removeToken, removeUser } from "../../services/storage.js";
import { useAppStatus } from "../../store/appState.store.js";
import { usePlayer } from "../../store/player.js";

const logout = async setIsAuthenticated => {
    try {
        await api.post("/auth/logout");
    } catch {
        // Clear locally even if server call fails
    } finally {
        usePlayer.getState().clearPlayer();
        removeToken();
        removeUser();
        useAppStatus.getState().removeUser();
        queryClient.clear();
        if (setIsAuthenticated) setIsAuthenticated(false);
    }
};

export default logout;

