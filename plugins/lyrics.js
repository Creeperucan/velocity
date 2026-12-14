// Fills the Lyrics tab of YouTube Music's player page with lyrics from lrclib.net.
// Lyrics with times follow the song (the line being sung is highlighted, click a line to jump there).
// Needs a version of Velocity that has __velocity.http (the page itself may not contact other sites).
__velocity.register("lyrics", {
  name: "Synced Lyrics",
  description: "Shows time-synced lyrics from LRCLIB in YouTube Music's own Lyrics tab, and fills the tab when YouTube Music has no lyrics for a song.",
  author: "Creeperucan",
  version: "1.0.0",
  settings: [
    { key: "offsetMs", label: "Timing offset (ms, higher = lines appear earlier)", type: "number", min: -3000, max: 3000, step: 100, default: 250 },
    { key: "fillMissing", label: "Also show lyrics when YouTube Music has none", type: "bool", default: true },
  ],
  start(velocity, s) {
    if (!velocity.http) {
      velocity.log("warn", "lyrics", "This plugin needs a newer version of Velocity (no web request support).");
      return () => {};
    }

    const cache = new Map(); // "title|artist" -> { lines, plain, error, at } (missing while loading)
    let song = null, sample = "", stable = 0, requested = "";
    let box = null, shownKey = "", els = [], activeIdx = -2, userScrollUntil = 0;
    let nativeMissing = false, forcedKey = "";

    const removeCss = velocity.css(`
      ytmusic-tab-renderer.vl-on > :not(.vl-box){display:none!important}
      .vl-box{box-sizing:border-box;overflow-y:auto;padding:12px 4px 40vh;scrollbar-width:thin;font-family:inherit;color:#fff}
      .vl-line{padding:6px 0;font-size:20px;line-height:1.35;font-weight:700;color:#ffffff55;cursor:pointer;
        transform-origin:left center;transition:color .25s,transform .25s}
      .vl-line:hover{color:#ffffffb3}
      .vl-line.on{color:#fff;transform:scale(1.04)}
      .vl-plain{white-space:pre-wrap;font-size:16px;line-height:1.6;color:#ffffffd9}
      .vl-note{opacity:.6;font-size:12px;padding-top:16px}
    `);

    // ---- finding the Lyrics tab on the player page ----
    const page = () => document.querySelector("ytmusic-player-page");
    const lyricsTab = () => { const p = page(); const tabs = p && p.querySelectorAll("tp-yt-paper-tab"); return (tabs && tabs[1]) || null; };
    const lyricsRenderer = () => {
      const p = page();
      if (!p) return null;
      return p.querySelector('ytmusic-tab-renderer[page-type="MUSIC_PAGE_TYPE_TRACK_LYRICS"]') || p.querySelectorAll("ytmusic-tab-renderer")[1] || null;
    };
    const isDisabled = (tab) => tab.hasAttribute("disabled") || tab.getAttribute("aria-disabled") === "true";

    // ---- the song that is playing ----
    function songInfo() {
      const p = velocity.player();
      if (p && p.classList.contains("ad-showing")) return song; // keep the song while an ad plays
      const md = navigator.mediaSession && navigator.mediaSession.metadata;
      if (!md || !md.title) return null;
      const video = velocity.video();
      return {
        key: md.title + "|" + (md.artist || ""),
        title: md.title,
        artist: md.artist || "",
        album: md.album || "",
        duration: video && isFinite(video.duration) ? Math.round(video.duration) : 0,
      };
    }

    // ---- getting the lyrics ----
    async function getJson(url) {
      const r = await velocity.http(url);
      if (r.status === 0) throw new Error(r.error || "Could not reach the lyrics service.");
      if (!r.ok) return null; // not found
      try { return JSON.parse(r.text); } catch (_) { return null; }
    }
    const usable = (r) => r && !r.instrumental && (r.syncedLyrics || r.plainLyrics);

    async function lookup(info) {
      const base = { track_name: info.title, artist_name: info.artist };
      const exact = new URLSearchParams(base);
      if (info.album) exact.set("album_name", info.album);
      if (info.duration > 0) exact.set("duration", String(info.duration));
      const hit = await getJson("https://lrclib.net/api/get?" + exact);
      if (usable(hit)) return hit;

      // Artist names are often written differently, so search by title and artist, then by one free-text query.
      const searches = [
        "https://lrclib.net/api/search?" + new URLSearchParams(base),
        "https://lrclib.net/api/search?" + new URLSearchParams({ q: info.title + " " + info.artist }),
      ];
      for (const url of searches) {
        const all = ((await getJson(url)) || []).filter(usable);
        // Prefer songs of about the same length: a different length is often another version of the song.
        const sameLength = all.filter((r) => info.duration > 0 && Math.abs((r.duration || 0) - info.duration) <= 5);
        const pool = sameLength.length ? sameLength : all;
        const best = pool.find((r) => r.syncedLyrics) || pool[0];
        if (best) return best;
      }
      return null;
    }

    function parseLrc(text) {
      const out = [];
      for (const raw of String(text || "").split(/\r?\n/)) {
        const stamps = [...raw.matchAll(/\[(\d{1,3}):(\d{2}(?:[.:]\d{1,3})?)\]/g)];
        if (!stamps.length) continue;
        const words = raw.replace(/\[[^\]]*\]/g, "").replace(/<[^>]*>/g, "").trim();
        for (const m of stamps) out.push({ t: Number(m[1]) * 60 + Number(m[2].replace(":", ".")), text: words });
      }
      return out.sort((a, b) => a.t - b.t);
    }

    function request(info) {
      requested = info.key + "|" + info.duration;
      lookup(info).then(
        (r) => cache.set(info.key, { lines: r ? parseLrc(r.syncedLyrics) : [], plain: (r && r.plainLyrics) || "", error: "", at: Date.now() }),
        (e) => cache.set(info.key, { lines: [], plain: "", error: String(e && e.message || e), at: Date.now() }));
    }

    // ---- showing them ----
    const el = (cls, text) => {
      const d = document.createElement("div");
      d.className = cls;
      if (text != null) d.textContent = text;
      return d;
    };

    function ensureBox(renderer) {
      if (!box) {
        box = el("vl-box");
        box.addEventListener("wheel", () => { userScrollUntil = Date.now() + 3000; }, { passive: true });
        box.addEventListener("touchmove", () => { userScrollUntil = Date.now() + 3000; }, { passive: true });
      }
      if (box.parentNode !== renderer) { renderer.appendChild(box); shownKey = ""; }
      // The box fills the rest of the window below its top edge, and scrolls by itself.
      const bar = document.querySelector("ytmusic-player-bar");
      const room = innerHeight - box.getBoundingClientRect().top - ((bar && bar.offsetHeight) || 72) - 8;
      box.style.height = Math.max(120, room) + "px";
    }

    function fillBox(entry, key) {
      if (shownKey === key) return;
      shownKey = key;
      activeIdx = -2;
      els = [];
      box.scrollTop = 0;
      if (entry.lines.length) {
        els = entry.lines.map((line, i) => {
          const d = el("vl-line", line.text || "♪");
          d.addEventListener("click", () => { const video = velocity.video(); if (video) video.currentTime = entry.lines[i].t; });
          return d;
        });
        box.replaceChildren(...els);
      } else {
        box.replaceChildren(el("vl-plain", entry.plain), el("vl-note", "Lyrics from LRCLIB"));
      }
    }

    function follow(entry) {
      const video = velocity.video();
      if (!els.length || !video) return;
      const now = video.currentTime + s.offsetMs / 1000;
      let idx = -1;
      for (let i = 0; i < entry.lines.length && entry.lines[i].t <= now; i++) idx = i;
      if (idx === activeIdx) return;
      if (els[activeIdx]) els[activeIdx].classList.remove("on");
      activeIdx = idx;
      const line = els[idx];
      if (!line) return;
      line.classList.add("on");
      if (Date.now() > userScrollUntil) {
        box.scrollTo({ top: line.offsetTop - box.clientHeight / 2 + line.offsetHeight / 2, behavior: "smooth" });
      }
    }

    // Puts the page back to what YouTube Music shows itself.
    function showNative() {
      const renderer = lyricsRenderer();
      if (renderer) renderer.classList.remove("vl-on");
      if (box && box.parentNode) box.remove();
      shownKey = "";
      els = [];
    }

    function tick() {
      const tab = lyricsTab(), renderer = lyricsRenderer();
      if (!tab || !renderer) return; // the player page is not open

      const now = songInfo();
      // A new song: wait until its details stop changing (the length can lag behind the title).
      const sig = now ? now.key + "|" + now.duration : "";
      if (sig !== sample) { sample = sig; stable = 0; } else if (stable < 5) stable++;
      if (!now || !song || now.key !== song.key) showNative();
      song = now;
      if (!song) return;

      // YouTube Music disables the tab when it has no lyrics. Remember that, also after this plugin enables the tab.
      if (isDisabled(tab)) nativeMissing = true;
      else if (forcedKey !== song.key) nativeMissing = false;

      const known = cache.get(song.key);
      if (known && known.error && Date.now() - known.at > 30000) { cache.delete(song.key); requested = ""; } // try again later
      if (stable >= 2 && requested !== song.key + "|" + song.duration && !cache.has(song.key)) request(song);

      const entry = cache.get(song.key);
      const ours = entry && !entry.error && (entry.lines.length || (entry.plain && nativeMissing && s.fillMissing));
      if (!ours) return showNative();

      if (isDisabled(tab)) { // there are lyrics after all: let the person open the tab
        forcedKey = song.key;
        tab.removeAttribute("disabled");
        tab.removeAttribute("aria-disabled");
      }
      renderer.classList.add("vl-on");
      ensureBox(renderer);
      fillBox(entry, song.key);
      follow(entry);
    }

    const stop = velocity.every(250, tick);
    return () => {
      stop();
      showNative();
      removeCss();
    };
  },
});
