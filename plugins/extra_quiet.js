// Makes the volume go lower than the player's own volume bar allows.
__velocity.register("extra-quiet", {
  name: "Extra Quiet Volume",
  description: "Lowers the volume below what the volume bar can do. The volume bar still works as usual, but everything is played at the percentage set here (25% is about 12 dB quieter).",
  author: "Creeperucan",
  version: "1.0.0",
  settings: [{ key: "percent", label: "Volume level (% of the normal volume)", type: "number", min: 1, max: 100, step: 1, default: 25 }],
  start(velocity, s) {
    const target = Math.min(1, Math.max(0.01, (Number(s.percent) || 25) / 100));
    const apply = () => {
      const a = velocity.audio(); // the shared audio connection (see runtime.js); null while it is being set up
      if (a && Math.abs(a.gain.gain.value - target) > 1e-4) a.gain.gain.setValueAtTime(target, a.ctx.currentTime);
    };
    apply();
    const stop = velocity.every(250, apply);
    return () => {
      stop();
      const a = velocity.audio(true); // switched off: back to the normal volume
      if (a) a.gain.gain.setValueAtTime(1, a.ctx.currentTime);
    };
  },
});
