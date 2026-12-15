// Shows the album cover instead of the music video.
__velocity.register("audio-only", {
  name: "Album Art Only",
  description: "Hides the music video and shows the album cover instead.",
  author: "Creeperucan",
  version: "1.0.0",
  settings: [],
  start(velocity) {
    return velocity.css(`
      ytmusic-player #song-video { display: none !important; }
      ytmusic-player #song-image { display: block !important; }
    `);
  },
});
