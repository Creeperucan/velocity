// Auto-clicks "Yes" on the "Video paused. Continue listening?" popup.
__velocity.register("keep-listening", {
  name: "Auto-confirm \"Still listening?\"",
  description: "Keeps music playing by dismissing the inactivity popup.",
  settings: [{ key: "pollMs", label: "Check interval (ms)", type: "number", min: 500, max: 10000, step: 500, default: 2000 }],
  start(velocity, s) {
    return velocity.every(s.pollMs, () => {
      const box = document.querySelector("ytmusic-you-there-renderer");
      if (box && box.offsetParent !== null) {
        const btn = box.querySelector("button, tp-yt-paper-button");
        if (btn) btn.click();
      }
    });
  },
});
