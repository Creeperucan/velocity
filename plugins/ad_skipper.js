// Skips video ads and hides ad slots.
__velocity.register("ad-skipper", {
  name: "Ad Skipper",
  description: "Skips video ads automatically and hides ad banners.",
  author: "Creeperucan",
  version: "1.0.0",
  settings: [{ key: "pollMs", label: "Check interval (ms)", type: "number", min: 100, max: 2000, step: 50, default: 300 }],
  start(velocity, s) {
    const removeCss = velocity.css(`
      ytmusic-statement-banner-renderer, .ytp-ad-overlay-container,
      ytmusic-promoted-sparkles-web-renderer { display: none !important; }
    `);
    const stopLoop = velocity.every(s.pollMs, () => {
      const player = velocity.player();
      if (!player || !player.classList.contains("ad-showing")) return;
      velocity.click(".ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button");
      const v = velocity.video();
      if (v && isFinite(v.duration) && v.duration > 0) v.currentTime = v.duration;
    });
    return () => { removeCss(); stopLoop(); };
  },
});
