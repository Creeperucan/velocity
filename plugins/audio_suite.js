// Audio Suite: volume wheel, extra quiet volume, a 10-band equalizer and loudness normalization in one plugin.
__velocity.register("audio-suite", {
  name: "Audio Suite",
  description: "Everything about the sound in one place: mouse wheel volume, extra quiet volume, a 10-band equalizer with presets, and loudness normalization that keeps every song at a similar volume.",
  author: "Creeperucan",
  version: "1.0.0",
  settings: [
    { key: "wheelOn", label: "Mouse wheel changes the volume over the player bar", type: "bool", default: true },
    { key: "wheelStep", label: "Wheel volume step (%)", type: "number", min: 1, max: 10, step: 1, default: 2 },

    { key: "quietOn", label: "Extra quiet volume", type: "bool", default: true },
    { key: "quietPercent", label: "Extra quiet level (% of the normal volume)", type: "number", min: 1, max: 100, step: 1, default: 25 },

    { key: "eqOn", label: "Equalizer", type: "bool", default: true },
    { key: "preset", label: "Equalizer preset", type: "select", options: ["Flat", "Bass Boost", "Treble Boost", "Vocal", "Rock", "Pop", "Electronic", "Classical", "Custom"], default: "Flat" },
    { key: "b31", label: "Custom 31 Hz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },
    { key: "b62", label: "Custom 62 Hz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },
    { key: "b125", label: "Custom 125 Hz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },
    { key: "b250", label: "Custom 250 Hz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },
    { key: "b500", label: "Custom 500 Hz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },
    { key: "b1k", label: "Custom 1 kHz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },
    { key: "b2k", label: "Custom 2 kHz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },
    { key: "b4k", label: "Custom 4 kHz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },
    { key: "b8k", label: "Custom 8 kHz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },
    { key: "b16k", label: "Custom 16 kHz (dB)", type: "number", min: -12, max: 12, step: 1, default: 0 },

    { key: "normOn", label: "Loudness normalization (even volume between songs)", type: "bool", default: false },
    { key: "normTarget", label: "Target loudness (dB, higher = louder)", type: "number", min: -30, max: -10, step: 1, default: -18 },
    { key: "normBoost", label: "Most it may make a song louder (dB)", type: "number", min: 0, max: 12, step: 1, default: 3 },
  ],
  start(velocity, s) {
    // dB per band: 31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k
    const PRESETS = {
      "Flat": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      "Bass Boost": [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
      "Treble Boost": [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
      "Vocal": [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1],
      "Rock": [5, 4, 2, -1, -2, 0, 2, 4, 5, 5],
      "Pop": [-1, 1, 3, 4, 3, 0, -1, -1, 1, 2],
      "Electronic": [5, 4, 1, 0, -2, 2, 1, 3, 4, 5],
      "Classical": [4, 3, 3, 2, -1, -1, 0, 2, 3, 4],
    };
    const KEYS = ["b31", "b62", "b125", "b250", "b500", "b1k", "b2k", "b4k", "b8k", "b16k"];
    const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
    const num = (x, d) => (Number.isFinite(Number(x)) ? Number(x) : d);

    const bands = !s.eqOn ? PRESETS.Flat
      : s.preset === "Custom" ? KEYS.map((k) => clamp(num(s[k], 0), -12, 12))
      : (PRESETS[s.preset] || PRESETS.Flat);
    const quiet = s.quietOn ? clamp(num(s.quietPercent, 25) / 100, 0.01, 1) : 1;
    // the equalizer lowers everything by its biggest boost, so boosted bands cannot make the sound distort
    const headroom = Math.pow(10, -Math.max(0, ...bands) / 20);

    // ----- mouse wheel volume -----
    const onWheel = (e) => {
      if (!e.target.closest || !e.target.closest("ytmusic-player-bar")) return;
      const p = velocity.player();
      if (!p || !p.getVolume) return;
      e.preventDefault();
      const step = clamp(num(s.wheelStep, 2), 1, 10);
      const vol = clamp(p.getVolume() + (e.deltaY < 0 ? step : -step), 0, 100);
      p.setVolume(vol);
      if (vol > 0 && p.isMuted && p.isMuted()) p.unMute();
      const slider = document.querySelector("ytmusic-player-bar #volume-slider");
      if (slider) slider.value = vol;
    };
    if (s.wheelOn) window.addEventListener("wheel", onWheel, { passive: false });

    // ----- equalizer, extra quiet volume and loudness normalization -----
    // Loudness: the average level of the song so far (silent parts do not count) is compared to the target, and the
    // song is made louder or quieter by the difference. It starts again for every new song.
    let warned = false, song = "", sumPower = 0, frames = 0, normGain = 1, buf = null;
    const frameMs = 250;

    const apply = () => {
      const a = velocity.audio(); // the shared audio connection (see runtime.js); null while it is being set up
      if (!a) return;
      const t = a.ctx.currentTime;
      // An older Velocity has no equalizer in its audio connection: only the extra quiet volume works then.
      if (!a.eq || !a.norm) {
        if (!warned) { warned = true; velocity.log("warn", "plugin:audio-suite", "Update Velocity to use the equalizer and loudness normalization."); }
        if (Math.abs(a.gain.gain.value - quiet) > 1e-4) a.gain.gain.setValueAtTime(quiet, t);
        return;
      }
      a.eq.forEach((f, i) => { if (Math.abs(f.gain.value - bands[i]) > 1e-4) f.gain.setTargetAtTime(bands[i], t, 0.05); });
      if (Math.abs(a.gain.gain.value - quiet) > 1e-4) a.gain.gain.setValueAtTime(quiet, t);

      let n = 1;
      if (s.normOn) {
        const v = velocity.video();
        const id = (v && (v.currentSrc || v.src)) || "";
        if (id !== song) { song = id; sumPower = 0; frames = 0; normGain = 1; }
        if (v && !v.paused) {
          const size = a.analyser.fftSize;
          if (!buf || buf.length !== size) buf = new Float32Array(size);
          a.analyser.getFloatTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < size; i++) sum += buf[i] * buf[i];
          const power = sum / size;
          if (10 * Math.log10(power || 1e-12) > -50) { sumPower += power; frames++; } // only count real music
        }
        if (frames >= 8) { // about 2 seconds of music
          const level = 10 * Math.log10(sumPower / frames);
          const db = clamp(num(s.normTarget, -18) - level, -12, clamp(num(s.normBoost, 3), 0, 12));
          normGain = Math.pow(10, db / 20);
        }
        n = normGain;
      }
      const want = n * headroom;
      if (Math.abs(a.norm.gain.value - want) > 1e-4) a.norm.gain.setTargetAtTime(want, t, 0.4);
    };
    apply();
    const stop = velocity.every(frameMs, apply);

    return () => {
      stop();
      window.removeEventListener("wheel", onWheel);
      const a = velocity.audio(true); // switched off: back to the normal sound
      if (a) {
        const t = a.ctx.currentTime;
        if (a.eq) a.eq.forEach((f) => f.gain.setValueAtTime(0, t));
        if (a.norm) a.norm.gain.setValueAtTime(1, t);
        a.gain.gain.setValueAtTime(1, t);
      }
    };
  },
});
