import axios from "@services/axios";
import { getDownloadedSongs } from "@services/downloads/downloadService";

import { normalizeTracks } from "./trackNormalizer.js";
import { filterSongsByQuery } from "../utils/playlistUtils.js";
import {
  derivePageSeed,
  shuffleSongsWithSeed,
} from "../utils/smartSearchUtils.js";

const asPositiveNumber = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
};

const fetchLocalPage = async (descriptor) => {
  const actualPlaylistId = String(descriptor.playlistId || "").replace(
    /^local-/,
    "",
  );
  const downloadedSongs = await getDownloadedSongs(actualPlaylistId);
  const tracks = (downloadedSongs || []).map((song) => ({
    ...song,
    isLocal: true,
    url: song.localUrl || song.url,
  }));
  const normalized = await normalizeTracks(tracks);
  const searchQuery =
    typeof descriptor.search === "string"
      ? descriptor.search
      : typeof descriptor.filter === "string"
        ? descriptor.filter
        : "";
  return {
    tracks: searchQuery.trim()
      ? filterSongsByQuery(normalized, searchQuery.trim().toLowerCase())
      : normalized,
    nextPageParam: null,
    hasMore: false,
  };
};

const fetchHomePage = async (descriptor) => {
  const pageParam = descriptor.nextPageParam || { startAt: 0 };
  const startAt = Number.isFinite(Number(pageParam?.startAt))
    ? Number(pageParam.startAt)
    : 0;
  const cursor =
    pageParam?.cursor !== null && pageParam?.cursor !== undefined
      ? pageParam.cursor
      : startAt;
  const { data } = await axios.get("/getGlobalSongs", {
    params: { startAt, cursor },
  });
  const nextPageParam =
    data?.hasMore && data?.nextCursor !== null && data?.nextCursor !== undefined
      ? { startAt: 0, cursor: data.nextCursor }
      : null;
  return {
    tracks: await normalizeTracks(data?.musics ?? []),
    nextPageParam,
    hasMore: Boolean(nextPageParam),
  };
};

const fetchPlaylistPage = async (descriptor) => {
  const params = {
    playlistId: descriptor.playlistId,
    limit: asPositiveNumber(descriptor.limit, 50),
  };
  if (descriptor.artistName) params.artistName = descriptor.artistName;
  if (descriptor.nextPageParam !== null && descriptor.nextPageParam !== undefined) {
    params.cursor = descriptor.nextPageParam;
  }
  const searchValue =
    typeof descriptor.search === "string"
      ? descriptor.search
      : typeof descriptor.filter === "string"
        ? descriptor.filter
        : "";
  if (searchValue.trim()) params.search = searchValue.trim();
  if (descriptor.random) {
    params.random = true;
    const seed =
      descriptor.seed !== null && descriptor.seed !== undefined
        ? descriptor.seed
        : descriptor.randomSeed;
    if (seed !== null && seed !== undefined) {
      params.seed = seed;
    }
  }
  const { data } = await axios.get("/playlist/getSongs", { params });
  const nextPageParam = data?.nextCursor ?? null;
  return {
    tracks: await normalizeTracks(data?.musics ?? []),
    nextPageParam,
    hasMore: nextPageParam !== null,
  };
};

const fetchSearchPage = async (descriptor) => {
  const page = asPositiveNumber(descriptor.nextPageParam, 1);
  const { data } = await axios.get("/api/search/smart", {
    params: {
      q: descriptor.query,
      page,
      limit: asPositiveNumber(descriptor.limit, 25),
    },
  });
  const nextPageParam =
    data?.hasMore && data?.nextPage !== null && data?.nextPage !== undefined
      ? data.nextPage
      : null;
  return {
    tracks: await normalizeTracks(data?.songs ?? []),
    nextPageParam,
    hasMore: nextPageParam !== null,
  };
};

const fetchSmartVirtualPage = async (descriptor) => {
  const pageParam = descriptor.nextPageParam || {};
  const page = asPositiveNumber(pageParam.page, 1);
  const offset =
    typeof pageParam.offset === "number" && pageParam.offset >= 0
      ? pageParam.offset
      : typeof descriptor.initialOffset === "number" &&
          descriptor.initialOffset >= 0
        ? descriptor.initialOffset
        : undefined;
  const params = {
    q: descriptor.query,
    page,
    limit: asPositiveNumber(descriptor.limit, 50),
  };
  if (offset !== undefined) params.offset = offset;
  if (descriptor.group) params.group = descriptor.group;
  const { data } = await axios.get("/api/search/smart", { params });
  let nextPageParam = null;
  if (data?.hasMore) {
    if (
      typeof data?.nextOffset === "number" &&
      Number.isFinite(data.nextOffset) &&
      data.nextOffset >= 0
    ) {
      nextPageParam = { offset: data.nextOffset };
    } else if (data?.nextPage !== null && data?.nextPage !== undefined) {
      nextPageParam = { page: data.nextPage };
    }
  }
  const normalizedTracks = await normalizeTracks(data?.songs ?? []);
  const seenIds = new Set();
  let tracks = [];
  for (const track of normalizedTracks) {
    const id = track?.id || track?._id;
    if (!id) continue;
    const key = String(id);
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    tracks.push(track);
  }
  if (descriptor.random && tracks.length > 1) {
    const limit = asPositiveNumber(descriptor.limit, 50);
    let pageIndex = 1;
    if (
      typeof pageParam.page === "number" &&
      Number.isFinite(pageParam.page) &&
      pageParam.page > 0
    ) {
      pageIndex = Math.max(1, Math.floor(pageParam.page) - 1);
    } else if (
      typeof pageParam.offset === "number" &&
      Number.isFinite(pageParam.offset) &&
      pageParam.offset >= 0
    ) {
      const offset = Math.floor(pageParam.offset);
      const isAllGroup = !descriptor.group || descriptor.group === "all";
      pageIndex = isAllGroup
        ? Math.max(1, 1 + Math.floor(Math.max(0, offset - 100) / limit))
        : Math.max(1, Math.floor(offset / limit));
    }
    const seed = descriptor.seed ?? 0.5;
    tracks = shuffleSongsWithSeed(tracks, derivePageSeed(seed, pageIndex));
  }
  const searchValue =
    typeof descriptor.search === "string"
      ? descriptor.search
      : typeof descriptor.filter === "string"
        ? descriptor.filter
        : "";
  if (searchValue.trim()) {
    tracks = filterSongsByQuery(tracks, searchValue.trim().toLowerCase());
  }
  return {
    tracks,
    nextPageParam,
    hasMore: Boolean(nextPageParam),
  };
};

/**
 * Fetch one page using a serializable pagination descriptor stored by the
 * player. This deliberately avoids screen/React Query closures so queue-end
 * continuation can run after a screen unmounts.
 */
export const fetchQueuePaginationPage = async (descriptor) => {
  if (!descriptor || typeof descriptor !== "object") {
    throw new Error("Missing queue pagination descriptor");
  }
  switch (descriptor.source) {
    case "home":
      return fetchHomePage(descriptor);
    case "playlist":
    case "artist":
      return fetchPlaylistPage(descriptor);
    case "search":
      return fetchSearchPage(descriptor);
    case "smart-search":
      return fetchSmartVirtualPage(descriptor);
    case "local":
    case "local-random":
      return fetchLocalPage(descriptor);
    default:
      throw new Error(`Unsupported pagination source: ${descriptor.source}`);
  }
};

export const withNextPaginationCursor = (descriptor, page) => ({
  ...(descriptor || {}),
  nextPageParam:
    page?.nextPageParam !== undefined ? page.nextPageParam : null,
});
