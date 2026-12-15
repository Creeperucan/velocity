// Auto-clicks "Yes" on the "Video paused. Continue listening?" popup, and resumes playback when YouTube Music
// shows "Miniplayer is off for content made for kids. Tap play to resume".
__velocity.register("keep-listening", {
  name: "Auto-confirm \"Still listening?\"",
  description: "Keeps music playing by dismissing the inactivity popup and resuming after the \"Miniplayer is off for content made for kids\" message.",
  author: "Creeperucan",
  version: "1.1.0",
  settings: [{ key: "pollMs", label: "Check interval (ms)", type: "number", min: 500, max: 10000, step: 500, default: 2000 }],
  start(velocity, s) {
    // Where YouTube Music can show the kids message (player overlay, toast, popup).
    const KIDS_HOSTS = ".ytp-error, #movie_player, ytmusic-player, tp-yt-paper-toast, yt-notification-action-renderer, ytmusic-popup-container";
    const KIDS_TEXT = /miniplayer is off for content made for kids/i;
    let lastResume = 0;

    const visible = (el) => !!(el.offsetParent || (el.getClientRects && el.getClientRects().length));
    const kidsMessageShown = () => {
      for (const host of document.querySelectorAll(KIDS_HOSTS)) {
        const text = host.textContent || "";
        if (text.length < 4000 && KIDS_TEXT.test(text) && visible(host)) return true;
      }
      return false;
    };
    // "Tap play": start the player; if it still is not playing, press the play button of the player bar.
    const resume = () => {
      const now = Date.now();
      if (now - lastResume < 4000) return; // give the player time before trying again
      lastResume = now;
      const player = velocity.player();
      if (player && player.playVideo) player.playVideo();
      setTimeout(() => {
        const v = velocity.video();
        if (v && v.paused && kidsMessageShown()) velocity.click("ytmusic-player-bar .play-pause-button");
      }, 800);
    };

    return velocity.every(s.pollMs, () => {
      const box = document.querySelector("ytmusic-you-there-renderer");
      if (box && box.offsetParent !== null) {
        const btn = box.querySelector("button, tp-yt-paper-button");
        if (btn) btn.click();
      }
      if (kidsMessageShown()) resume();
    });
  },
});
