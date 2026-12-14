// Skips songs that you disliked (thumbs down) as soon as they start playing.
__velocity.register("disliked-skipper", {
  name: "Skip Disliked Songs",
  description: "Automatically skips to the next song when the song that starts playing is one you disliked.",
  author: "Creeperucan",
  version: "1.0.0",
  settings: [
    { key: "waitMs", label: "Wait after a song starts (ms)", type: "number", min: 500, max: 5000, step: 250, default: 1500 },
    { key: "notify", label: "Show a message when a song is skipped", type: "bool", default: false },
  ],
  start(velocity, s) {
    let currentId = "", changedAt = 0, handled = false;

    // "LIKE", "DISLIKE" or "INDIFFERENT"; empty while the player bar is not ready.
    const likeStatus = () => {
      const el = document.querySelector("ytmusic-player-bar ytmusic-like-button-renderer");
      return (el && (el.getAttribute("like-status") || el.likeStatus)) || "";
    };

    return velocity.every(500, () => {
      const p = velocity.player();
      if (!p || p.classList.contains("ad-showing")) return;
      const data = p.getVideoData ? p.getVideoData() : null;
      const id = (data && data.video_id) || "";
      if (!id) return;

      // A new song: wait a moment, because the thumbs buttons can still show the previous song's rating.
      if (id !== currentId) {
        currentId = id;
        changedAt = Date.now();
        handled = false;
        return;
      }
      if (handled || Date.now() - changedAt < s.waitMs) return;
      if (likeStatus() !== "DISLIKE") return;

      handled = true; // once per song, so a one-song queue on repeat cannot get stuck in a loop
      if (s.notify) velocity.toast("Skipped a disliked song");
      const next = document.querySelector("ytmusic-player-bar .next-button");
      if (next) next.click();
      else if (p.nextVideo) p.nextVideo();
    });
  },
});
