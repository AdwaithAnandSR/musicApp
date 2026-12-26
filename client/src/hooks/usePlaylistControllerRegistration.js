import { useEffect, useRef } from "react";

import { usePlayer } from "@store/player.js";

/**
 * Registers a stable playlist pagination controller in usePlayer only when
 * playlistId changes, keeping query callbacks/flags fresh via refs.
 */
export const usePlaylistControllerRegistration = (
    playlistId,
    { fetchNextPage, hasNextPage, isFetchingNextPage, pagination = null },
) => {
    const controllerStateRef = useRef({
        fetchNextPage,
        hasNextPage,
        isFetchingNextPage,
        pagination,
    });
    const controllerRef = useRef(null);
    const paginationKey =
        playlistId && pagination ? JSON.stringify(pagination) : "null";

    useEffect(() => {
        controllerStateRef.current = {
            fetchNextPage,
            hasNextPage,
            isFetchingNextPage,
            pagination,
        };
    }, [fetchNextPage, hasNextPage, isFetchingNextPage, pagination]);

    useEffect(() => {
        if (!playlistId) {
            controllerRef.current = null;
            return;
        }
        const controller = {
            fetchNextPage: (...args) =>
                controllerStateRef.current.fetchNextPage(...args),
            getHasNextPage: () => controllerStateRef.current.hasNextPage,
            getIsFetchingNextPage: () =>
                controllerStateRef.current.isFetchingNextPage,
            get pagination() {
                return controllerStateRef.current.pagination;
            },
        };
        controllerRef.current = controller;
        usePlayer.getState().setPlaylistController(playlistId, controller);

        return () => {
            if (controllerRef.current === controller) {
                controllerRef.current = null;
            }
            usePlayer.getState().unregisterPlaylistController(playlistId);
        };
    }, [playlistId]);

    useEffect(() => {
        if (!playlistId) return;
        usePlayer
            .getState()
            .setQueuePagination?.(playlistId, pagination, hasNextPage);
    }, [playlistId, hasNextPage, paginationKey]);

    useEffect(() => {
        if (!playlistId || !controllerRef.current) return;
        usePlayer.getState().syncLoopMode?.(playlistId);
    }, [playlistId, hasNextPage, paginationKey]);
};
