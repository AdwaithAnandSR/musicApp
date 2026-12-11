import { Dimensions } from "react-native";

const { height: vh, width: vw } = Dimensions.get("window");

export const VIEWPORT_WIDTH = vw;
export const VIEWPORT_HEIGHT = vh;

export const CARD_BORDER_RADIUS = 26;

// NavBar
export const NAVBAR_HEIGHT = "13%";
export const NAVBAR_PADDING_X = vw * 0.05;
export const NAVBAR_GAP = vw * 0.05;
export const NAVBAR_ICON_SIZE = 24;

// TrackTitle
export const TITLE_FONT_SIZE = vw * 0.045;
export const TITLE_LINE_HEIGHT = Math.ceil(TITLE_FONT_SIZE * 1.3);
export const TITLE_ROW_MARGIN_TOP = vh * 0.03;
// Lock wrapper height to 2 lines + top spacing so 1-line and 2-line titles never shift lower sections.
export const TITLE_WRAPPER_HEIGHT = Math.max(
  vh * 0.08,
  TITLE_ROW_MARGIN_TOP + TITLE_LINE_HEIGHT * 2 + 4,
);
export const TITLE_ROW_GAP = vw * 0.015;
export const TITLE_VIDEO_ICON_SIZE = vw * 0.04;

// OptionsContainer
export const OPTIONS_CONTAINER_HEIGHT = Math.max(vh * 0.05, 32);
export const OPTIONS_PADDING_X = vw * 0.075;
export const OPTIONS_RIGHT_GAP = vw * 0.03;
export const OPTIONS_PILL_PADDING_X = vw * 0.02;
export const OPTIONS_PILL_PADDING_Y = vh * 0.004;
export const OPTIONS_PILL_RADIUS = 22;
export const OPTIONS_TEXT_SIZE = 11;
export const OPTIONS_TEXT_LINE_HEIGHT = 14;
export const OPTIONS_USER_ICON_SIZE = 15;
export const OPTIONS_LYRIC_ICON_SIZE = 12;

// CoverArtwork
export const ARTWORK_SIZE = vw * 0.85;
export const ARTWORK_RADIUS = vw * 0.1;
export const ARTWORK_MARGIN_Y = vh * 0.03;

export const BLURHASH_PLACEHOLDER = {
  blurhash:
    "|rF?hV%2WCj[ayj[a|j[az_NaeWBj@ayfRayfQfQM{M|azj[azf6fQfQfQIpWXofj[ayj[j[fQayWCoeoeaya}j[ayfQa{oLj?j[WVj[ayayj[fQoff7azayj[ayj[j[ayofayayayj[fQj[ayayj[ayfjj[j[ayjuayj[",
};

// SliderContainer
export const SLIDER_WIDTH = vw * 0.65;
export const SLIDER_MARGIN_Y = Math.round(vh * 0.014);
export const SLIDER_HIT_HEIGHT = 40;
export const SLIDER_TRACK_HEIGHT = 4;
export const SLIDER_THUMB_SIZE = 15;
export const SLIDER_TIME_WIDTH = 45;
export const SLIDER_TIME_FONT_SIZE = 12;
export const SLIDER_TIME_LINE_HEIGHT = 16;

// ControllersContainer
export const CONTROLS_HEIGHT = 60;
export const CONTROLS_MARGIN_Y = 10;
export const CONTROLS_ROW_WIDTH = "70%";
export const CONTROLS_PLAY_ICON_SIZE = 28;
export const CONTROLS_PAUSE_ICON_SIZE = CONTROLS_PLAY_ICON_SIZE + 5;
export const CONTROLS_BTN_PADDING = 12;
export const CONTROLS_SKIP_ICON_SIZE = 33;

// Footer & Recommended Next Bar
export const FOOTER_PADDING_X = 50;
export const FOOTER_GAP = 50;
export const FOOTER_MARGIN_TOP = 25;
export const FOOTER_BUTTON_SIZE = 32;
export const FOOTER_ICON_SIZE = 25;
export const FOOTER_HEART_ICON_SIZE = FOOTER_ICON_SIZE + 5;
export const RECOMMENDED_BAR_HEIGHT = 54;
export const RECOMMENDED_BAR_MARGIN_TOP = 10;
export const RECOMMENDED_BAR_MARGIN_X = OPTIONS_PADDING_X;



export const formatTrackTime = (seconds) => {
  if (!seconds || seconds < 0) return "00:00";
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds - minutes * 60);
  return (
    (minutes < 10 ? `0${minutes}` : minutes) +
    ":" +
    (secs < 10 ? `0${secs}` : secs)
  );
};

export const getTrackArtists = (artist) => {
  if (!artist || typeof artist !== "string") return [];
  const trimmed = artist.trim();
  if (!trimmed || trimmed.toLowerCase() === "unknown") return [];
  return trimmed
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && part.toLowerCase() !== "unknown");
};

const getItemId = (track) => track?._id || track?.id;

export const buildTrackExcludeIds = (trackId, playNextQueue = []) => {
  const exclude = new Set();
  if (trackId) exclude.add(String(trackId));
  if (Array.isArray(playNextQueue)) {
    for (const item of playNextQueue) {
      const id = getItemId(item);
      if (id) exclude.add(String(id));
    }
  }
  return Array.from(exclude);
};

export const pickHighlightedRecommendation = (
  recommendations = [],
  playNextQueue = [],
) => {
  const queuedIdSet = new Set(
    Array.isArray(playNextQueue)
      ? playNextQueue.map((item) => getItemId(item)).filter(Boolean)
      : [],
  );
  if (!Array.isArray(recommendations) || recommendations.length === 0) {
    return { queuedIdSet, highlightedTrack: null, isHighlightedQueued: false };
  }
  const firstUnqueued = recommendations.find(
    (item) => !queuedIdSet.has(getItemId(item)),
  );
  const highlightedTrack = firstUnqueued || recommendations[0] || null;
  const isHighlightedQueued = highlightedTrack
    ? queuedIdSet.has(getItemId(highlightedTrack))
    : false;
  return { queuedIdSet, highlightedTrack, isHighlightedQueued };
};

export const formatRecommendedArtist = (track) => {
  const metaArtists = track?.metadata?.artists;
  if (Array.isArray(metaArtists) && metaArtists.length > 0) {
    return metaArtists.join(", ");
  }
  return track?.artist || track?.metadata?.album_or_movie || "";
};

export const buildRecommendedSheetRows = ({
  playNextQueue = [],
  recommendations = [],
  queuedIdSet = new Set(),
  queue = [],
  currentTrackIndex = -1,
  smartQueueEnabled = false,
  smartNextTrack = null,
} = {}) => {
  const rows = [];
  const smartNextId = smartNextTrack ? getItemId(smartNextTrack) : null;

  if (smartQueueEnabled && smartNextTrack) {
    rows.push({
      type: "header",
      key: "header-best-pick",
      title: "Best Pick Next · Smart Queue",
    });
    rows.push({
      type: "smartPick",
      key: `smart-pick-${smartNextId || "next"}`,
      item: smartNextTrack,
    });
  }

  if (playNextQueue.length > 0) {
    rows.push({
      type: "playNextHeader",
      key: "header-play-next",
      title: smartQueueEnabled
        ? `Manual Queue First (${playNextQueue.length})`
        : `Playing Next (${playNextQueue.length})`,
    });
    playNextQueue.forEach((item, idx) => {
      const id = getItemId(item) || idx;
      rows.push({
        type: "playNext",
        key: `pn-${id}-${idx}`,
        item,
        trackId: id,
        order: idx + 1,
      });
    });
  }

  const remainingSuggestions =
    smartQueueEnabled && smartNextId
      ? recommendations.filter((item) => getItemId(item) !== smartNextId)
      : recommendations;

  if (remainingSuggestions.length > 0) {
    rows.push({
      type: "header",
      key: "header-suggestions",
      title:
        smartQueueEnabled || playNextQueue.length > 0
          ? "More Suggestions"
          : "Up Next Suggestions",
    });

    remainingSuggestions.forEach((item, idx) => {
      const id = getItemId(item) || idx;
      rows.push({
        type: "suggestion",
        key: `rec-${id}-${idx}`,
        item,
        isQueued: Boolean(id && queuedIdSet.has(id)),
      });
    });
  }

  const upcomingStart = currentTrackIndex >= 0 ? currentTrackIndex + 1 : 0;
  const upcomingSlice = Array.isArray(queue)
    ? queue.slice(upcomingStart, upcomingStart + 15)
    : [];
  if (upcomingSlice.length > 0) {
    rows.push({
      type: "header",
      key: "header-queue",
      title: smartQueueEnabled
        ? `Playlist Queue (${queue.length - upcomingStart} · Paused)`
        : `In Queue (${queue.length - upcomingStart})`,
    });
    upcomingSlice.forEach((item, offset) => {
      const id = getItemId(item) || offset;
      rows.push({
        type: "queue",
        key: `q-${id}-${upcomingStart + offset}`,
        item,
        queueIndex: upcomingStart + offset,
      });
    });
  }

  return rows;
};
