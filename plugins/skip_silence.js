// Jumps to the end of the song when its last part is silent, so the song ends and the app moves on by itself.
__velocity.register("skip-silence", {
  name: "Skip Silence at Song End",
  description: "Jumps to the end of the song when its last part is silent, so you do not wait through the silence.",
  author: "Creeperucan",
  version: "1.1.0",
  settings: [
    { key: "silenceSec", label: "Silence before jumping to the end (seconds)", type: "number", min: 1, max: 15, step: 1, default: 3 },
    { key: "lastSec", label: "Only look in the last (seconds)", type: "number", min: 10, max: 300, step: 5, default: 60 },
    { key: "thresholdDb", label: "Silence level (dB)", type: "number", min: -80, max: -30, step: 5, default: -55 },
  ],
  start(velocity, s) {
    let quietSince = 0, skippedFor = "";
    let buf = null;

    return velocity.every(250, () => {
      const v = velocity.video(), p = velocity.player();
      if (!v || v.paused || !isFinite(v.duration) || v.duration < 20 || (p && p.classList.contains("ad-showing"))) { quietSince = 0; return; }
      const g = velocity.audio(); // the shared audio connection (see runtime.js); null while it is being set up
      if (!g) return;
      if (v.currentTime < 5) skippedFor = ""; // a song that starts again (repeat) may be skipped again
      const left = v.duration - v.currentTime;
      if (left > s.lastSec || left < 0.5) { quietSince = 0; return; }

      const n = g.analyser.fftSize;
      if (!buf || buf.length !== n) buf = new Float32Array(n);
      g.analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < n; i++) sum += buf[i] * buf[i];
      const db = 20 * Math.log10(Math.sqrt(sum / n) || 1e-9);

      if (db >= s.thresholdDb) { quietSince = 0; return; }
      const now = Date.now();
      if (!quietSince) quietSince = now;
      const data = p && p.getVideoData ? p.getVideoData() : null;
      const id = ((data && data.video_id) || "") + "|" + Math.round(v.duration);
      if (now - quietSince >= s.silenceSec * 1000 && skippedFor !== id) {
        skippedFor = id;
        quietSince = 0;
        v.currentTime = v.duration; // the song ends here; YouTube Music itself decides what plays next (queue, repeat)
      }
    });
  },
});
