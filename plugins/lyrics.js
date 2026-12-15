// Fills the Lyrics tab of YouTube Music's player page with lyrics from lrclib.net.
// Lyrics with times follow the song (the line being sung is highlighted, click a line to jump there).
// Needs a version of Velocity that has __velocity.http (the page itself may not contact other sites).
__velocity.register("lyrics", {
  name: "Synced Lyrics",
  description: "Shows time-synced lyrics from LRCLIB in YouTube Music's own Lyrics tab, and fills the tab when YouTube Music has no lyrics for a song.",
  author: "Creeperucan",
  version: "1.1.0",
  settings: [
    { key: "offsetMs", label: "Timing offset (ms, higher = lines appear earlier)", type: "number", min: -3000, max: 3000, step: 100, default: 250 },
    { key: "fillMissing", label: "Also show lyrics when YouTube Music has none", type: "bool", default: true },
  ],
  start(velocity, s) {
    if (!velocity.http) {
      velocity.log("warn", "lyrics", "This plugin needs a newer version of Velocity (no web request support).");
      return () => {};
    }

    const cache = new Map(); // "title|artist" (lower case) -> { lines, plain, error, at } (missing while loading)
    const pending = new Set(); // keys being looked up
    const STORE = "velocity-lyrics-v1", KEEP = 100; // found lyrics are remembered between restarts
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (_) {}
    let song = null;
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
    const keyOf = (title, artist) => (title + "|" + artist).toLowerCase();
    function songInfo() {
      const p = velocity.player();
      if (p && p.classList.contains("ad-showing")) return song; // keep the song while an ad plays
      const md = navigator.mediaSession && navigator.mediaSession.metadata;
      if (!md || !md.title) return null;
      const video = velocity.video();
      return {
        key: keyOf(md.title, md.artist || ""),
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

    const toEntry = (r, error) => ({
      lines: r ? parseLrc(r.syncedLyrics) : [], plain: (r && r.plainLyrics) || "", error: error || "", at: Date.now(),
    });

    function remember(key, r) {
      delete saved[key]; // re-adding moves it to the end, so the oldest ones are dropped first
      saved[key] = { syncedLyrics: r.syncedLyrics || "", plainLyrics: r.plainLyrics || "" };
      for (const old of Object.keys(saved).slice(0, -KEEP)) delete saved[old];
      try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (_) {}
    }

    // Sends all requests at the same time and uses the first good answer.
    function request(info) {
      const key = info.key;
      if (cache.has(key) || pending.has(key)) return;
      if (saved[key]) { cache.set(key, toEntry(saved[key])); return; }
      pending.add(key);

      const base = { track_name: info.title, artist_name: info.artist };
      const exact = new URLSearchParams(base);
      if (info.album) exact.set("album_name", info.album);
      if (info.duration > 0) exact.set("duration", String(info.duration));
      const urls = [
        "https://lrclib.net/api/get?" + exact,
        "https://lrclib.net/api/search?" + new URLSearchParams(base),
        "https://lrclib.net/api/search?" + new URLSearchParams({ q: info.title + " " + info.artist }),
      ];

      // The player's length can lag behind the title, so read it again when an answer arrives.
      const length = () => (song && song.key === key && song.duration) || info.duration;
      const sameLength = (r) => length() > 0 && Math.abs((r.duration || 0) - length()) <= 5;
      const found = [];
      let left = urls.length, failed = 0, error = "", done = false;

      const finish = (r) => {
        done = true;
        pending.delete(key);
        cache.set(key, toEntry(r, !r && failed === urls.length ? error : ""));
        if (r) remember(key, r);
      };
      const settle = () => {
        left--;
        if (done) return;
        const synced = found.find((r) => r.syncedLyrics && sameLength(r));
        if (synced) return finish(synced);
        if (left) return;
        const close = found.filter(sameLength);
        const pool = close.length ? close : found;
        finish(pool.find((r) => r.syncedLyrics) || pool[0] || null);
      };
      for (const url of urls) {
        getJson(url).then(
          (data) => { found.push(...[].concat(data || []).filter(usable)); settle(); },
          (e) => { failed++; error = String((e && e.message) || e); settle(); });
      }
    }

    // ---- loading the next song's lyrics before it starts ----
    function prefetchNext() {
      const items = [...document.querySelectorAll("ytmusic-player-queue-item")].filter((i) => !i.closest("#counterpart-renderer"));
      const next = items[items.findIndex((i) => i.hasAttribute("selected")) + 1];
      if (!next || !items.some((i) => i.hasAttribute("selected"))) return;
      const read = (sel) => { const e = next.querySelector(sel); return e ? e.textContent.trim() : ""; };
      const title = read(".song-title"), artist = read(".byline").split("\u2022")[0].trim();
      if (!title || !artist) return;
      const duration = read(".duration").split(":").reduce((sum, part) => sum * 60 + (Number(part) || 0), 0);
      request({ key: keyOf(title, artist), title, artist, album: "", duration });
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
      // Lyrics are loaded right away, even while the player page is closed.
      const now = songInfo();
      if (!now || !song || now.key !== song.key) showNative();
      song = now;
      if (!song) return;

      const known = cache.get(song.key);
      if (known && known.error && Date.now() - known.at > 30000) cache.delete(song.key); // try again later
      request(song);

      const entry = cache.get(song.key);
      if (entry) prefetchNext(); // only after the current song is done, so it is never slowed down

      const tab = lyricsTab(), renderer = lyricsRenderer();
      if (!tab || !renderer) return; // the player page is not open

      // YouTube Music disables the tab when it has no lyrics. Remember that, also after this plugin enables the tab.
      if (isDisabled(tab)) nativeMissing = true;
      else if (forcedKey !== song.key) nativeMissing = false;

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
