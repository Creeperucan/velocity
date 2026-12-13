// Hides "Upgrade to Premium" buttons and banners.
__velocity.register("no-upsell", {
  name: "Hide Premium Upsells",
  description: "Removes Upgrade/Premium buttons and promo banners.",
  settings: [],
  start(velocity) {
    return velocity.css(`
      ytmusic-mealbar-promo-renderer,
      ytmusic-guide-entry-renderer:has(a[href*="music_premium"]),
      tp-yt-paper-item:has(a[href*="music_premium"]),
      a[href*="music_premium"] { display: none !important; }
    `);
  },
});
