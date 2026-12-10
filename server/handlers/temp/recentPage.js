const esc = value => {
    if (value == null) return "";
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
};

const asArray = value => (Array.isArray(value) ? value.filter(Boolean) : []);

const textList = value => {
    const items = asArray(value);
    return items.length ? items.map(esc).join(", ") : "—";
};

const tagList = value => {
    const items = asArray(value);
    if (!items.length) return '<span class="muted">—</span>';
    return items.map(item => `<span class="tag">${esc(item)}</span>`).join("");
};

const field = (label, value) =>
    `<div class="meta-item"><span class="meta-k">${label}</span><span class="meta-v">${value || "—"}</span></div>`;

const isoDate = value => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const readableDate = value => {
    const iso = isoDate(value);
    if (!iso) return "—";
    return new Date(iso).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
};

const timeTag = value => {
    const iso = isoDate(value);
    if (!iso) return '<span class="muted">—</span>';
    return `<time datetime="${iso}" data-time="${iso}">${esc(
        readableDate(iso),
    )}</time>`;
};

const formatDuration = seconds => {
    const total = Number(seconds);
    if (!Number.isFinite(total) || total <= 0) return null;
    const minutes = Math.floor(total / 60);
    const remaining = Math.floor(total % 60);
    return `${minutes}:${String(remaining).padStart(2, "0")}`;
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, Number(value)));

const meter = (label, value, min = 0, max = 10) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return "";
    const percent = clamp(((numeric - min) / (max - min)) * 100, 0, 100);
    const display = Number.isInteger(numeric) ? numeric : numeric.toFixed(2);
    return `<div class="meter">
        <div class="meter-head"><span>${label}</span><b>${display}</b></div>
        <div class="meter-track"><div class="meter-fill" style="width:${percent}%"></div></div>
    </div>`;
};

const renderMetadata = metadata => {
    if (!metadata || typeof metadata !== "object") {
        return '<div class="meta-empty">No metadata has been generated for this song yet.</div>';
    }

    const identifiers = [
        field("Title", esc(metadata.title)),
        field("Original title", esc(metadata.original_title)),
        field("Artists", textList(metadata.artists)),
        field("Composers", textList(metadata.composers)),
        field("Lyricists", textList(metadata.lyricists)),
        field("Album / Movie", esc(metadata.album_or_movie)),
        field("Release year", esc(metadata.release_year)),
        field("Decade", esc(metadata.decade)),
        field("Language", esc(metadata.language)),
        field("Region / Scene", esc(metadata.region_or_scene)),
        field("Genre", esc(metadata.genre)),
        field("Sub-genres", tagList(metadata.sub_genres)),
        field("Track type", esc(metadata.track_type)),
        field("Vocal style", esc(metadata.vocal_style)),
    ].join("");

    const mood = [
        field("Moods", tagList(metadata.moods)),
        field("Vibe", tagList(metadata.vibe_descriptors)),
        field("Lyrical themes", tagList(metadata.lyrical_themes)),
        field("Instrumentation", tagList(metadata.instrumentation_tags)),
        field("Production style", esc(metadata.production_style)),
        field("Perceived tempo", esc(metadata.perceived_tempo)),
        field("Best time of day", tagList(metadata.best_time_of_day)),
        field("Activities", tagList(metadata.activities)),
        field("Weather / Atmosphere", tagList(metadata.weather_or_atmosphere)),
        field("Social context", esc(metadata.social_context)),
    ].join("");

    const meters = [
        meter("Sentiment", metadata.sentiment_score, -1, 1),
        meter("Energy", metadata.perceived_energy, 1, 10),
        meter("Danceability", metadata.danceability_estimate, 1, 10),
    ]
        .filter(Boolean)
        .join("");

    const discovery = [
        field("Similar artists", tagList(metadata.similar_artists)),
        field("Similar tracks", tagList(metadata.similar_tracks)),
    ].join("");

    return `
        <div class="meta-group">
            <h4>Identity &amp; Classification</h4>
            <div class="meta-grid">${identifiers}</div>
        </div>
        <div class="meta-group">
            <h4>Mood, Energy &amp; Context</h4>
            ${meters ? `<div class="meters">${meters}</div>` : ""}
            <div class="meta-grid">${mood}</div>
        </div>
        <div class="meta-group">
            <h4>Discovery</h4>
            <div class="meta-grid">${discovery}</div>
        </div>
        ${
            metadata.semantic_summary
                ? `<div class="summary"><span class="meta-k">Semantic summary</span><p>${esc(
                      metadata.semantic_summary,
                  )}</p></div>`
                : ""
        }
        <div class="generated">Metadata generated ${timeTag(
            metadata.generated_at,
        )}</div>
    `;
};

const renderSong = song => {
    const metadata =
        song.metadata && typeof song.metadata === "object" ? song.metadata : null;
    const title = metadata?.title || song.title || "Untitled";
    const primaryArtist =
        song.artist && song.artist !== "Unknown"
            ? song.artist
            : asArray(metadata?.artists)[0] || "Unknown artist";
    const updatedAt = song.updatedAt || metadata?.generated_at || song.createdAt;
    const duration = formatDuration(song.duration);
    const cover = song.cover
        ? song.cover
        : song.ytId
          ? `https://i.ytimg.com/vi/${encodeURIComponent(song.ytId)}/hqdefault.jpg`
          : null;

    const chips = [
        metadata?.language || song.lang,
        metadata?.genre,
        metadata?.release_year,
        metadata?.track_type,
        metadata?.vocal_style && metadata.vocal_style !== "None"
            ? metadata.vocal_style
            : null,
        duration,
    ]
        .filter(Boolean)
        .map(chip => `<span class="chip">${esc(chip)}</span>`)
        .join("");

    const searchBlob = [
        title,
        primaryArtist,
        song.title,
        song.artist,
        song.lang,
        ...(metadata
            ? Object.values(metadata).flatMap(value =>
                  Array.isArray(value) ? value : [value],
              )
            : []),
    ]
        .filter(value => value != null)
        .join(" ")
        .toLowerCase();

    const coverMarkup = cover
        ? `<img class="cover" src="${esc(cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentElement.classList.add('cover-failed');this.remove()" />`
        : "";

    return `<article class="song-card${
        metadata ? "" : " no-meta"
    }" data-search="${esc(searchBlob)}">
        <div class="song-main">
            <div class="cover-wrap${cover ? "" : " cover-failed"}">
                ${coverMarkup}
                <span class="cover-fallback">♪</span>
            </div>
            <div class="song-info">
                <div class="song-heading">
                    <h2 class="song-title" title="${esc(title)}">${esc(title)}</h2>
                    <span class="status-badge ${
                        metadata ? "ready" : "pending"
                    }">${metadata ? "Metadata" : "Not generated"}</span>
                </div>
                <p class="song-artist">${esc(primaryArtist)}</p>
                <div class="chips">${chips}</div>
                <div class="song-links">
                    <span class="updated">Updated ${timeTag(updatedAt)}</span>
                    ${
                        song.url
                            ? `<a class="link-btn" href="${esc(
                                  song.url,
                              )}" target="_blank" rel="noreferrer noopener">Play</a>`
                            : ""
                    }
                    ${
                        song.ytId
                            ? `<a class="link-btn ghost" href="https://www.youtube.com/watch?v=${encodeURIComponent(
                                  song.ytId,
                              )}" target="_blank" rel="noreferrer noopener">YouTube</a>`
                            : ""
                    }
                </div>
            </div>
        </div>
        <details class="meta">
            <summary><span>View metadata</span><span class="chevron">▾</span></summary>
            ${renderMetadata(metadata)}
        </details>
    </article>`;
};

const CSS = `
:root {
    --bg: #0a0a0f;
    --surface: rgba(255,255,255,0.04);
    --surface-hover: rgba(255,255,255,0.07);
    --glass: rgba(255,255,255,0.06);
    --glass-border: rgba(255,255,255,0.08);
    --text: #e8e8ed;
    --text-secondary: #a1a1aa;
    --text-tertiary: #71717a;
    --accent: #7c6aef;
    --accent-soft: rgba(124,106,239,0.14);
    --green: #30d158;
    --green-bg: rgba(48,209,88,0.12);
    --orange: #ff9f0a;
    --orange-bg: rgba(255,159,10,0.12);
    --radius: 18px;
    --radius-sm: 12px;
    --radius-xs: 8px;
    --shadow: 0 18px 50px rgba(0,0,0,0.35);
}
* { margin: 0; padding: 0; box-sizing: border-box; }
[hidden] { display: none !important; }
body {
    font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', system-ui, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.55;
    min-height: 100vh;
    -webkit-font-smoothing: antialiased;
}
a { color: inherit; }
.bg-glow {
    position: fixed; top: -240px; left: 50%; transform: translateX(-50%);
    width: 720px; height: 720px;
    background: radial-gradient(circle, rgba(124,106,239,0.11) 0%, transparent 68%);
    pointer-events: none; z-index: 0;
}
.container {
    max-width: 1120px; margin: 0 auto;
    padding: 28px 18px 72px;
    position: relative; z-index: 1;
}
.page-header {
    display: flex; align-items: flex-end; justify-content: space-between;
    gap: 20px; flex-wrap: wrap; padding: 16px 0 22px;
}
.eyebrow {
    font-size: 0.7rem; font-weight: 700; letter-spacing: 0.14em;
    text-transform: uppercase; color: var(--accent); margin-bottom: 6px;
}
.page-header h1 {
    font-size: clamp(1.8rem, 4vw, 2.35rem); font-weight: 700;
    letter-spacing: -0.035em; line-height: 1.1;
}
.page-header .subtitle {
    color: var(--text-tertiary); font-size: 0.88rem; margin-top: 7px;
}
.header-actions { display: flex; align-items: center; gap: 8px; }
.action {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 8px 14px; border-radius: 999px;
    border: 1px solid var(--glass-border); background: var(--surface);
    color: var(--text-secondary); text-decoration: none;
    font-size: 0.76rem; font-weight: 600;
    transition: 0.2s ease;
}
.action:hover { background: var(--surface-hover); color: var(--text); border-color: rgba(124,106,239,0.35); }
.stats-grid {
    display: grid; grid-template-columns: repeat(4, 1fr);
    gap: 10px; margin-bottom: 22px;
}
.stat-card {
    background: var(--glass); border: 1px solid var(--glass-border);
    border-radius: var(--radius-sm); padding: 15px 16px;
    backdrop-filter: blur(12px);
}
.stat-value {
    font-size: 1.3rem; font-weight: 700; line-height: 1.2;
    font-variant-numeric: tabular-nums;
}
.stat-value.accent { color: var(--accent); }
.stat-label {
    font-size: 0.67rem; color: var(--text-tertiary);
    text-transform: uppercase; letter-spacing: 0.07em; margin-top: 3px;
}
.toolbar {
    display: flex; align-items: center; gap: 12px;
    margin-bottom: 18px; flex-wrap: wrap;
}
.search-wrap {
    position: relative; flex: 1 1 320px;
}
.search-wrap svg {
    position: absolute; left: 14px; top: 50%; transform: translateY(-50%);
    width: 16px; height: 16px; color: var(--text-tertiary); pointer-events: none;
}
#search {
    width: 100%; padding: 12px 16px 12px 40px;
    background: var(--glass); border: 1px solid var(--glass-border);
    border-radius: 999px; color: var(--text); font: inherit; font-size: 0.88rem;
    outline: none; transition: 0.2s ease;
}
#search::placeholder { color: var(--text-tertiary); }
#search:focus { border-color: rgba(124,106,239,0.55); box-shadow: 0 0 0 4px var(--accent-soft); }
.result-count {
    font-size: 0.78rem; color: var(--text-tertiary);
    font-variant-numeric: tabular-nums; white-space: nowrap;
}
.song-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.song-card {
    background: var(--glass); border: 1px solid var(--glass-border);
    border-radius: var(--radius); padding: 16px;
    backdrop-filter: blur(14px); overflow: hidden;
    transition: border-color 0.2s ease, background 0.2s ease, transform 0.2s ease;
    align-self: start;
}
.song-card:hover { background: var(--surface-hover); border-color: rgba(124,106,239,0.25); transform: translateY(-1px); }
.song-card.no-meta { border-style: dashed; }
.song-main { display: flex; gap: 14px; }
.cover-wrap {
    position: relative; flex: 0 0 88px; width: 88px; height: 88px;
    border-radius: var(--radius-xs); overflow: hidden;
    background: linear-gradient(135deg, rgba(124,106,239,0.28), rgba(191,90,242,0.1));
    display: flex; align-items: center; justify-content: center;
}
.cover-wrap .cover { width: 100%; height: 100%; object-fit: cover; display: block; }
.cover-fallback { display: none; font-size: 1.6rem; color: rgba(255,255,255,0.55); }
.cover-wrap.cover-failed .cover-fallback { display: block; }
.song-info { min-width: 0; flex: 1; }
.song-heading { display: flex; align-items: flex-start; gap: 8px; justify-content: space-between; }
.song-title {
    font-size: 1.02rem; font-weight: 650; letter-spacing: -0.015em;
    line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2;
    -webkit-box-orient: vertical; overflow: hidden;
}
.status-badge {
    flex-shrink: 0; padding: 3px 9px; border-radius: 999px;
    font-size: 0.6rem; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.05em;
}
.status-badge.ready { color: var(--green); background: var(--green-bg); border: 1px solid rgba(48,209,88,0.2); }
.status-badge.pending { color: var(--orange); background: var(--orange-bg); border: 1px solid rgba(255,159,10,0.2); }
.song-artist {
    font-size: 0.82rem; color: var(--text-secondary); margin-top: 2px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 9px; }
.chip {
    padding: 2px 8px; border-radius: 999px; font-size: 0.66rem; font-weight: 600;
    color: var(--text-secondary); background: var(--surface); border: 1px solid var(--glass-border);
}
.song-links {
    display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
    margin-top: 11px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.05);
}
.updated { font-size: 0.68rem; color: var(--text-tertiary); margin-right: auto; }
.updated time { color: var(--text-secondary); }
.link-btn {
    text-decoration: none; font-size: 0.68rem; font-weight: 650;
    padding: 5px 11px; border-radius: 999px;
    background: var(--accent-soft); color: #a99bff;
    border: 1px solid rgba(124,106,239,0.25);
    transition: 0.2s ease;
}
.link-btn:hover { background: rgba(124,106,239,0.24); color: #c4baff; }
.link-btn.ghost { background: transparent; color: var(--text-secondary); border-color: var(--glass-border); }
.link-btn.ghost:hover { color: var(--text); border-color: rgba(255,255,255,0.2); }
details.meta { margin-top: 12px; }
details.meta summary {
    list-style: none; display: flex; align-items: center; justify-content: space-between;
    cursor: pointer; user-select: none;
    padding: 9px 12px; border-radius: var(--radius-xs);
    background: var(--surface); border: 1px solid var(--glass-border);
    font-size: 0.74rem; font-weight: 600; color: var(--text-secondary);
    transition: 0.2s ease;
}
details.meta summary::-webkit-details-marker { display: none; }
details.meta summary:hover { background: var(--surface-hover); color: var(--text); }
.chevron { transition: transform 0.25s ease; color: var(--text-tertiary); }
details[open] .chevron { transform: rotate(180deg); }
.meta-group { margin-top: 14px; }
.meta-group h4 {
    font-size: 0.62rem; text-transform: uppercase; letter-spacing: 0.1em;
    color: var(--accent); margin-bottom: 7px; font-weight: 700;
}
.meta-grid {
    display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1px; background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.05);
    border-radius: var(--radius-xs); overflow: hidden;
}
.meta-item {
    background: #101017; padding: 8px 10px; min-width: 0;
    display: flex; flex-direction: column; gap: 2px;
}
.meta-k {
    font-size: 0.61rem; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--text-tertiary); font-weight: 600;
}
.meta-v { font-size: 0.78rem; color: var(--text); overflow-wrap: anywhere; }
.muted { color: var(--text-tertiary); }
.meters { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 10px; }
.meter { background: #101017; border-radius: var(--radius-xs); padding: 8px 10px; }
.meter-head { display: flex; justify-content: space-between; font-size: 0.66rem; color: var(--text-secondary); margin-bottom: 5px; }
.meter-head b { color: var(--text); font-variant-numeric: tabular-nums; }
.meter-track { height: 4px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden; }
.meter-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #7c6aef, #bf5af2); }
.tag {
    display: inline-block; padding: 1px 7px; margin: 1px 4px 1px 0;
    border-radius: 999px; background: var(--accent-soft);
    color: #b4a8ff; font-size: 0.68rem; font-weight: 600;
}
.summary {
    margin-top: 14px; padding: 11px 12px; border-radius: var(--radius-xs);
    background: #101017; border: 1px solid rgba(255,255,255,0.05);
}
.summary p { font-size: 0.8rem; color: var(--text-secondary); margin-top: 4px; }
.generated { margin-top: 12px; font-size: 0.66rem; color: var(--text-tertiary); }
.meta-empty {
    margin-top: 12px; padding: 12px; border-radius: var(--radius-xs);
    background: var(--orange-bg); border: 1px solid rgba(255,159,10,0.15);
    color: var(--orange); font-size: 0.78rem;
}
.empty-state {
    text-align: center; padding: 60px 20px; color: var(--text-tertiary);
    border: 1px dashed var(--glass-border); border-radius: var(--radius);
}
.empty-state strong { display: block; color: var(--text-secondary); font-size: 1rem; margin-bottom: 4px; }
.footer {
    display: flex; align-items: center; justify-content: space-between;
    gap: 14px; flex-wrap: wrap; margin-top: 26px;
    color: var(--text-tertiary); font-size: 0.78rem;
}
.load-more {
    text-decoration: none; padding: 9px 16px; border-radius: 999px;
    background: var(--accent-soft); border: 1px solid rgba(124,106,239,0.3);
    color: #b4a8ff; font-weight: 650; font-size: 0.76rem;
}
@media (max-width: 900px) {
    .song-grid { grid-template-columns: 1fr; }
    .stats-grid { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 520px) {
    .container { padding: 18px 13px 56px; }
    .page-header { align-items: flex-start; }
    .song-main { gap: 11px; }
    .cover-wrap { flex-basis: 70px; width: 70px; height: 70px; }
    .meta-grid { grid-template-columns: 1fr; }
    .meters { grid-template-columns: 1fr; }
    .updated { flex-basis: 100%; }
}
`;

export const renderRecentPage = ({
    songs,
    total,
    withMetadata,
    updated24h,
    limit,
    latestUpdate,
}) => {
    const coverage = total > 0 ? Math.round((withMetadata / total) * 100) : 0;
    const hasMore = songs.length >= limit && limit < 200;
    const nextLimit = Math.min(limit + 40, 200);

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>Recently Updated Music</title>
    <style>${CSS}</style>
</head>
<body>
    <div class="bg-glow"></div>
    <div class="container">
        <header class="page-header">
            <div>
                <div class="eyebrow">Music Library</div>
                <h1>Recently Updated</h1>
                <div class="subtitle">Newest songs and latest metadata enrichment, sorted by update time.</div>
            </div>
            <div class="header-actions">
                <a class="action" href="?format=json&amp;limit=${limit}">JSON</a>
                <a class="action" href="/temp/recent">Refresh</a>
            </div>
        </header>

        <section class="stats-grid" aria-label="Library summary">
            <div class="stat-card">
                <div class="stat-value">${total.toLocaleString("en-US")}</div>
                <div class="stat-label">Songs</div>
            </div>
            <div class="stat-card">
                <div class="stat-value accent">${withMetadata.toLocaleString("en-US")}</div>
                <div class="stat-label">With metadata · ${coverage}%</div>
            </div>
            <div class="stat-card">
                <div class="stat-value">${updated24h.toLocaleString("en-US")}</div>
                <div class="stat-label">Updated in 24h</div>
            </div>
            <div class="stat-card">
                <div class="stat-value" style="font-size:0.86rem;line-height:1.5">${timeTag(latestUpdate)}</div>
                <div class="stat-label">Latest update</div>
            </div>
        </section>

        <div class="toolbar">
            <div class="search-wrap">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                <input id="search" type="search" placeholder="Filter by title, artist, language, genre, mood…" autocomplete="off" />
            </div>
            <div class="result-count" id="result-count">${songs.length} shown</div>
        </div>

        <main class="song-grid" id="song-grid">
            ${
                songs.length
                    ? songs.map(renderSong).join("")
                    : `<div class="empty-state"><strong>No songs yet</strong>Recently added or updated songs will appear here.</div>`
            }
        </main>

        <div class="empty-state" id="no-results" hidden>
            <strong>No matches</strong>
            Try a different title, artist, language or mood.
        </div>

        <footer class="footer">
            <span>Showing ${songs.length.toLocaleString(
                "en-US",
            )} most recent${total > songs.length ? ` of ${total.toLocaleString("en-US")}` : ""}.</span>
            ${
                hasMore
                    ? `<a class="load-more" href="/temp/recent?limit=${nextLimit}">Load more</a>`
                    : ""
            }
        </footer>
    </div>

    <script>
        (function () {
            var relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
            var units = [
                ["year", 31536000000],
                ["month", 2592000000],
                ["week", 604800000],
                ["day", 86400000],
                ["hour", 3600000],
                ["minute", 60000],
            ];

            document.querySelectorAll("time[data-time]").forEach(function (el) {
                var date = new Date(el.getAttribute("data-time"));
                if (isNaN(date.getTime())) return;
                el.title = date.toLocaleString();
                var diff = date.getTime() - Date.now();
                var label = "just now";
                for (var i = 0; i < units.length; i++) {
                    if (Math.abs(diff) >= units[i][1]) {
                        label = relative.format(Math.round(diff / units[i][1]), units[i][0]);
                        break;
                    }
                }
                el.textContent = label;
            });

            var input = document.getElementById("search");
            var cards = Array.prototype.slice.call(document.querySelectorAll(".song-card"));
            var counter = document.getElementById("result-count");
            var noResults = document.getElementById("no-results");

            function applyFilter() {
                var query = (input.value || "").trim().toLowerCase();
                var shown = 0;
                cards.forEach(function (card) {
                    var match = !query || (card.getAttribute("data-search") || "").indexOf(query) !== -1;
                    card.hidden = !match;
                    if (match) shown++;
                });
                counter.textContent = query ? shown + " match" + (shown === 1 ? "" : "es") : cards.length + " shown";
                noResults.hidden = shown !== 0 || cards.length === 0;
            }

            input.addEventListener("input", applyFilter);
        })();
    </script>
</body>
</html>`;
};
