"use no memo";
import React from "react";
import {
  FlexWidget,
  TextWidget,
  ImageWidget,
  ListWidget,
  SvgWidget,
  type ImageWidgetSource,
  type HexColor,
} from "react-native-android-widget";

export interface MusicWidgetProps {
  title?: string;
  artist?: string;
  isPlaying?: boolean;
  artworkUri?: string;
  trackBg?: string;
  isRandomOn?: boolean;
  isTimerOn?: boolean;
  timerLabel?: string;
  randomActiveColor?: string;
  widgetView?: "controls" | "playlists" | "songs";
  downloadedPlaylists?: Array<{ id: string; name: string }>;
  selectedPlaylistName?: string;
  downloadedSongs?: Array<{
    id: string;
    title: string;
    isPlaying: boolean;
  }>;
  hasMoreSongs?: boolean;
  isLoadingMore?: boolean;
  isLoadingInitial?: boolean;
  widgetWidth?: number;
  widgetHeight?: number;
}

function normalizeColor(color?: string, fallback = "#FFFFFF"): HexColor {
  if (!color) return fallback as HexColor;
  if (color.startsWith("#")) return color as HexColor;
  return `#${color}` as HexColor;
}

function getAlphaColor(color: string, alphaHex = "33"): HexColor {
  const clean = color.replace("#", "");
  if (clean.length === 6) {
    return `#${clean}${alphaHex}` as HexColor;
  }
  if (clean.length === 8) {
    return `#${clean.substring(0, 6)}${alphaHex}` as HexColor;
  }
  return `#38BDF8${alphaHex}` as HexColor;
}

function isValidImageSource(src?: string | number): src is ImageWidgetSource {
  if (typeof src === "number") return true;
  if (!src) return false;
  return (
    src.startsWith("http:") ||
    src.startsWith("https:") ||
    src.startsWith("data:image")
  );
}

const svgPlay = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M8 5.14v14l11-7-11-7z"/></svg>`;

const svgPause = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>`;

const svgPrev = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M6 6h2v12H6V6zm3.5 6l8.5 6V6l-8.5 6z"/></svg>`;

const svgNext = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>`;

const svgAlbum = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 14.5c-2.49 0-4.5-2.01-4.5-4.5S9.51 7.5 12 7.5s4.5 2.01 4.5 4.5-2.01 4.5-4.5 4.5zm0-5.5c-.55 0-1 .45-1 1s.45 1 1 1 1-.45 1-1-.45-1-1-1z"/></svg>`;

const svgDownload = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>`;

const svgFav = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;

const svgShuffle = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M10.59 9.17L5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41l-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/></svg>`;

const svgTimer = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M15 1H9v2h6V1zm-4 13h2V8h-2v6zm8.03-6.61l1.42-1.42c-.43-.51-.9-.99-1.41-1.41l-1.42 1.42A8.962 8.962 0 0012 4c-4.97 0-9 4.03-9 9s4.02 9 9 9 9-4.03 9-9c0-2.12-.74-4.07-1.97-5.61zM12 20c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z"/></svg>`;

const svgClose = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>`;

const svgBack = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${color}" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>`;

export function MusicWidget(props: MusicWidgetProps) {
  const {
    title = "No track playing",
    artist = "Tap to open Music",
    isPlaying = false,
    artworkUri = "",
    trackBg = "",
    isRandomOn = false,
    isTimerOn = false,
    timerLabel = "",
    randomActiveColor = "#38BDF8",
    widgetView = "controls",
    downloadedPlaylists = [],
    selectedPlaylistName = "Songs",
    downloadedSongs = [],
    hasMoreSongs = false,
    isLoadingMore = false,
    isLoadingInitial = false,
    widgetWidth,
    widgetHeight,
  } = props;

  const cardBg = trackBg ? normalizeColor(trackBg, "#121214") : "#121214";
  const buttonBg: HexColor = "#FFFFFF14";
  const playButtonBg: HexColor = "#FFFFFF";
  const titleColor: HexColor = "#FFFFFF";
  const artistColor: HexColor = "#A1A1AA";
  const artworkPlaceholderBg: HexColor = "#1F1F23";
  const activeAccent = normalizeColor(randomActiveColor, "#FB2F98");
  const activeAccentBg = getAlphaColor(activeAccent, "33");

  const isCompact =
    (typeof widgetHeight === "number" && widgetHeight > 0 && widgetHeight < 120) ||
    (typeof widgetWidth === "number" && widgetWidth > 0 && widgetWidth < 280);

  const artworkView = (size: number) => (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        width: size,
        height: size,
        borderRadius: 10,
        backgroundColor: artworkPlaceholderBg,
        justifyContent: "center",
        alignItems: "center",
        overflow: "hidden",
      }}
    >
      {isValidImageSource(artworkUri) ? (
        <ImageWidget
          image={artworkUri}
          imageWidth={size}
          imageHeight={size}
          radius={10}
          resizeMode="cover"
        />
      ) : (
        <SvgWidget
          svg={svgAlbum(artistColor)}
          style={{ width: Math.round(size * 0.55), height: Math.round(size * 0.55) }}
        />
      )}
    </FlexWidget>
  );

  if (isCompact) {
    return (
      <FlexWidget
        style={{
          height: "match_parent",
          width: "match_parent",
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderRadius: 20,
          backgroundColor: cardBg,
        }}
      >
        {artworkView(40)}

        <FlexWidget
          clickAction="OPEN_APP"
          style={{
            flex: 1,
            marginLeft: 10,
            marginRight: 8,
            justifyContent: "center",
          }}
        >
          <TextWidget
            text={title}
            maxLines={1}
            truncate="END"
            style={{
              fontSize: 13,
              fontWeight: "bold",
              color: titleColor,
            }}
          />
          <TextWidget
            text={artist}
            maxLines={1}
            truncate="END"
            style={{
              fontSize: 11,
              color: artistColor,
              marginTop: 2,
            }}
          />
        </FlexWidget>

        <FlexWidget
          style={{
            flexDirection: "row",
            alignItems: "center",
          }}
        >
          <FlexWidget
            clickAction="PREV"
            style={{
              width: 30,
              height: 30,
              borderRadius: 15,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <SvgWidget svg={svgPrev(titleColor)} style={{ width: 20, height: 20 }} />
          </FlexWidget>

          <FlexWidget
            clickAction="PLAY_PAUSE"
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: playButtonBg,
              justifyContent: "center",
              alignItems: "center",
              marginHorizontal: 6,
            }}
          >
            <SvgWidget
              svg={isPlaying ? svgPause("#18181B") : svgPlay("#18181B")}
              style={{ width: 20, height: 20 }}
            />
          </FlexWidget>

          <FlexWidget
            clickAction="NEXT"
            style={{
              width: 30,
              height: 30,
              borderRadius: 15,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <SvgWidget svg={svgNext(titleColor)} style={{ width: 20, height: 20 }} />
          </FlexWidget>
        </FlexWidget>
      </FlexWidget>
    );
  }

  return (
    <FlexWidget
      style={{
        height: "match_parent",
        width: "match_parent",
        flexDirection: "row",
        alignItems: "center",
        padding: 10,
        borderRadius: 20,
        backgroundColor: cardBg,
      }}
    >
      {/* Left Section: Track Info and Playback Controls */}
      <FlexWidget
        style={{
          flex: 1,
          height: "match_parent",
          justifyContent: "center",
        }}
      >
        {/* Track Info Row */}
        <FlexWidget
          style={{
            flexDirection: "row",
            alignItems: "center",
            width: "match_parent",
          }}
        >
          {artworkView(44)}

          {/* Title and Artist Column */}
          <FlexWidget
            clickAction="OPEN_APP"
            style={{
              flex: 1,
              marginLeft: 10,
              justifyContent: "center",
            }}
          >
            <TextWidget
              text={title}
              maxLines={1}
              truncate="END"
              style={{
                fontSize: 13,
                fontWeight: "bold",
                color: titleColor,
              }}
            />
            <TextWidget
              text={artist}
              maxLines={1}
              truncate="END"
              style={{
                fontSize: 11,
                color: artistColor,
                marginTop: 2,
              }}
            />
          </FlexWidget>
        </FlexWidget>

        {/* Playback Controls Row */}
        <FlexWidget
          style={{
            flexDirection: "row",
            alignItems: "center",
            marginTop: 14,
          }}
        >
          {/* Prev Button */}
          <FlexWidget
            clickAction="PREV"
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <SvgWidget svg={svgPrev(titleColor)} style={{ width: 24, height: 24 }} />
          </FlexWidget>

          {/* Play/Pause Button */}
          <FlexWidget
            clickAction="PLAY_PAUSE"
            style={{
              width: 42,
              height: 42,
              borderRadius: 21,
              backgroundColor: playButtonBg,
              justifyContent: "center",
              alignItems: "center",
              marginHorizontal: 12,
            }}
          >
            <SvgWidget
              svg={isPlaying ? svgPause("#18181B") : svgPlay("#18181B")}
              style={{ width: 24, height: 24 }}
            />
          </FlexWidget>

          {/* Next Button */}
          <FlexWidget
            clickAction="NEXT"
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <SvgWidget svg={svgNext(titleColor)} style={{ width: 24, height: 24 }} />
          </FlexWidget>
        </FlexWidget>
      </FlexWidget>

      {/* Right Section: Controls, Playlists, or Songs */}
      <FlexWidget
        style={{
          flex: 1,
          height: "match_parent",
          marginLeft: 8,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        {widgetView === "songs" ? (
          <FlexWidget style={{ width: "match_parent", height: "match_parent" }}>
            {/* Header: Back + Playlist Title */}
            <FlexWidget
              style={{
                flexDirection: "row",
                alignItems: "center",
                width: "match_parent",
                marginBottom: 4,
              }}
            >
              <FlexWidget
                clickAction="BACK_TO_PLAYLISTS"
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  backgroundColor: buttonBg,
                  justifyContent: "center",
                  alignItems: "center",
                  marginRight: 4,
                }}
              >
                <SvgWidget svg={svgBack(titleColor)} style={{ width: 12, height: 12 }} />
              </FlexWidget>
              <FlexWidget style={{ flex: 1 }}>
                <TextWidget
                  text={selectedPlaylistName}
                  maxLines={1}
                  truncate="END"
                  style={{
                    fontSize: 10,
                    fontWeight: "bold",
                    color: titleColor,
                  }}
                />
              </FlexWidget>
            </FlexWidget>

            {/* Content: Initial loading, empty state, or list + pinned footer button */}
            {isLoadingInitial ? (
              <FlexWidget
                style={{
                  flex: 1,
                  width: "match_parent",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <TextWidget
                  text="Loading..."
                  style={{ fontSize: 10, color: activeAccent }}
                />
              </FlexWidget>
            ) : downloadedSongs.length === 0 ? (
              <FlexWidget
                style={{
                  flex: 1,
                  width: "match_parent",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <TextWidget
                  text="No songs"
                  style={{ fontSize: 10, color: artistColor }}
                />
              </FlexWidget>
            ) : (
              <FlexWidget
                style={{
                  flex: 1,
                  width: "match_parent",
                  flexDirection: "column",
                }}
              >
                <FlexWidget style={{ flex: 1, width: "match_parent" }}>
                  <ListWidget
                    style={{ height: "match_parent", width: "match_parent" }}
                  >
                    {downloadedSongs.map((s) => (
                      <FlexWidget
                        key={s.id}
                        clickAction="PLAY_SONG"
                        clickActionData={{ songId: s.id }}
                        style={{
                          width: "match_parent",
                          height: 26,
                          borderRadius: 6,
                          backgroundColor: s.isPlaying
                            ? activeAccentBg
                            : undefined,
                          justifyContent: "center",
                          paddingHorizontal: 4,
                          marginBottom: 2,
                        }}
                      >
                        <TextWidget
                          text={s.title}
                          maxLines={1}
                          truncate="END"
                          style={{
                            fontSize: 10,
                            fontWeight: s.isPlaying ? "bold" : "normal",
                            color: s.isPlaying ? activeAccent : titleColor,
                          }}
                        />
                      </FlexWidget>
                    ))}
                  </ListWidget>
                </FlexWidget>

                {hasMoreSongs && (
                  <FlexWidget
                    clickAction="LOAD_MORE_SONGS"
                    style={{
                      width: "match_parent",
                      height: 22,
                      borderRadius: 4,
                      backgroundColor: buttonBg,
                      justifyContent: "center",
                      alignItems: "center",
                      marginTop: 2,
                    }}
                  >
                    <TextWidget
                      text={isLoadingMore ? "Loading..." : "Load More ▾"}
                      style={{
                        fontSize: 9,
                        fontWeight: "bold",
                        color: titleColor,
                      }}
                    />
                  </FlexWidget>
                )}
              </FlexWidget>
            )}
          </FlexWidget>
        ) : widgetView === "playlists" ? (
          <FlexWidget style={{ width: "match_parent", height: "match_parent" }}>
            {/* Header: Title + Exit Button */}
            <FlexWidget
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                width: "match_parent",
                marginBottom: 4,
              }}
            >
              <TextWidget
                text="Playlists"
                maxLines={1}
                style={{
                  fontSize: 11,
                  fontWeight: "bold",
                  color: titleColor,
                }}
              />
              <FlexWidget
                clickAction="EXIT_TO_CONTROLS"
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  backgroundColor: buttonBg,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <SvgWidget svg={svgClose(titleColor)} style={{ width: 12, height: 12 }} />
              </FlexWidget>
            </FlexWidget>

            {downloadedPlaylists.length === 0 ? (
              <FlexWidget
                style={{
                  flex: 1,
                  width: "match_parent",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <TextWidget
                  text="No downloads"
                  style={{
                    fontSize: 10,
                    color: artistColor,
                  }}
                />
              </FlexWidget>
            ) : (
              <FlexWidget style={{ flex: 1, width: "match_parent" }}>
                <ListWidget
                  style={{ height: "match_parent", width: "match_parent" }}
                >
                  {downloadedPlaylists.map((p) => (
                    <FlexWidget
                      key={p.id}
                      clickAction="SELECT_PLAYLIST"
                      clickActionData={{ playlistId: p.id }}
                      style={{
                        width: "match_parent",
                        height: 28,
                        borderRadius: 6,
                        backgroundColor: buttonBg,
                        justifyContent: "center",
                        paddingHorizontal: 6,
                        marginBottom: 3,
                      }}
                    >
                      <TextWidget
                        text={p.name}
                        maxLines={1}
                        truncate="END"
                        style={{
                          fontSize: 10,
                          color: titleColor,
                        }}
                      />
                    </FlexWidget>
                  ))}
                </ListWidget>
              </FlexWidget>
            )}
          </FlexWidget>
        ) : (
          /* Default View: 2x2 Quick Actions (Download, Fav, Random, Timer) */
          <FlexWidget
            style={{ width: "match_parent", justifyContent: "center" }}
          >
            {/* Row 1: Download & Fav */}
            <FlexWidget
              style={{
                flexDirection: "row",
                alignItems: "center",
                width: "match_parent",
                justifyContent: "space-around",
              }}
            >
              <FlexWidget
                clickAction="DOWNLOAD"
                style={{
                  width: 48,
                  height: 46,
                  borderRadius: 12,
                  backgroundColor: buttonBg,
                  justifyContent: "center",
                  alignItems: "center",
                  marginRight: 8,
                }}
              >
                <SvgWidget svg={svgDownload(titleColor)} style={{ width: 22, height: 22 }} />
              </FlexWidget>

              <FlexWidget
                clickAction="FAV"
                style={{
                  width: 48,
                  height: 46,
                  borderRadius: 12,
                  backgroundColor: buttonBg,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <SvgWidget svg={svgFav(titleColor)} style={{ width: 22, height: 22 }} />
              </FlexWidget>
            </FlexWidget>

            {/* Row 2: Random & Timer */}
            <FlexWidget
              style={{
                flexDirection: "row",
                alignItems: "center",
                width: "match_parent",
                justifyContent: "space-around",
                marginTop: 8,
              }}
            >
              <FlexWidget
                clickAction="RANDOM"
                style={{
                  width: 48,
                  height: 46,
                  borderRadius: 12,
                  backgroundColor: isRandomOn ? activeAccentBg : buttonBg,
                  justifyContent: "center",
                  alignItems: "center",
                  marginRight: 8,
                }}
              >
                <SvgWidget
                  svg={svgShuffle(isRandomOn ? activeAccent : titleColor)}
                  style={{ width: 22, height: 22 }}
                />
              </FlexWidget>

              <FlexWidget
                clickAction="TIMER"
                style={{
                  width: 48,
                  height: 46,
                  borderRadius: 12,
                  backgroundColor: isTimerOn ? activeAccentBg : buttonBg,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                {isTimerOn && timerLabel ? (
                  <TextWidget
                    text={timerLabel}
                    style={{
                      fontSize: 9,
                      fontWeight: "bold",
                      color: activeAccent,
                      marginBottom: 1,
                    }}
                  />
                ) : null}
                <SvgWidget
                  svg={svgTimer(isTimerOn ? activeAccent : titleColor)}
                  style={{
                    width: isTimerOn ? 18 : 22,
                    height: isTimerOn ? 18 : 22,
                  }}
                />
              </FlexWidget>
            </FlexWidget>
          </FlexWidget>
        )}
      </FlexWidget>
    </FlexWidget>
  );
}

// Backward-compatibility export alias
export const MusicWidgetLayout = MusicWidget;
