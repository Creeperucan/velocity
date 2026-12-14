// Hides "Upgrade to Premium" buttons and banners.
__velocity.register("no-upsell", {
  name: "Hide Premium Upsells",
  description: "Removes Upgrade/Premium buttons and promo banners.",
  author: "Creeperucan",
  version: "1.1.0",
  settings: [],
  start(velocity) {
    const removeCss = velocity.css(`
      ytmusic-mealbar-promo-renderer,
      ytmusic-pivot-bar-item-renderer[tab-id="SPunlimited"],
      ytmusic-guide-entry-renderer[data-velocity-upsell],
      ytmusic-guide-entry-renderer:has(a[href*="music_premium"]),
      tp-yt-paper-item:has(a[href*="music_premium"]),
      a[href*="music_premium"] { display: none !important; }
    `);
    // The sidebar's Upgrade button has no link to match. It is recognized by the page it opens
    // ("SPunlimited"), which is the same in every language.
    let frame = 0;
    const mark = () => {
      frame = 0;
      document.querySelectorAll("ytmusic-guide-entry-renderer").forEach((el) => {
        const id = el.data?.navigationEndpoint?.browseEndpoint?.browseId;
        el.toggleAttribute("data-velocity-upsell", id === "SPunlimited"); // the page reuses entries
      });
    };
    const observer = new MutationObserver(() => { frame = frame || requestAnimationFrame(mark); });
    observer.observe(document, { childList: true, subtree: true });
    mark();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.querySelectorAll("[data-velocity-upsell]").forEach((el) => el.removeAttribute("data-velocity-upsell"));
      removeCss();
    };
  },
});
