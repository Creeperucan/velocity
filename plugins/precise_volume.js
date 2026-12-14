// Scroll the mouse wheel over the player bar to change the volume.
__velocity.register("precise-volume", {
  name: "Precise Volume",
  description: "Mouse wheel over the player bar changes the volume in small steps.",
  author: "Creeperucan",
  version: "1.0.0",
  settings: [{ key: "step", label: "Volume step (%)", type: "number", min: 1, max: 10, step: 1, default: 2 }],
  start(velocity, s) {
    const onWheel = (e) => {
      if (!e.target.closest || !e.target.closest("ytmusic-player-bar")) return;
      const p = velocity.player();
      if (!p || !p.getVolume) return;
      e.preventDefault();
      const vol = Math.max(0, Math.min(100, p.getVolume() + (e.deltaY < 0 ? s.step : -s.step)));
      p.setVolume(vol);
      if (vol > 0 && p.isMuted && p.isMuted()) p.unMute();
      const slider = document.querySelector("ytmusic-player-bar #volume-slider");
      if (slider) slider.value = vol;
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  },
});
