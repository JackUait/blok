/**
 * Keeps a player with no controls (a converted GIF) playing while it is on screen.
 *
 * Chrome pauses a video that stays out of the document past a task, even one
 * only moved between detached nodes, and that pause also takes away its autoplay.
 * Hosts build the editor off the page (blok-react does) or move it later, so the
 * `autoplay` attribute alone can leave the player stuck on its first frame. Nothing
 * else could start it: the player has no controls.
 *
 * Plays it whenever it shows, and pauses it when it does not, so a player removed
 * for good never plays unseen.
 * @param video - a muted player
 * @returns a cancel; call it when the player is thrown away
 */
export function keepPlayingWhileShown(video: HTMLVideoElement): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => undefined;
  const state = { shown: false };
  const sync = (): void => {
    if (!state.shown || !video.isConnected) {
      if (!video.paused) video.pause();

      return;
    }
    // An ended player without loop stays ended, as the browser leaves it.
    if (video.paused && !video.ended) void video.play().catch(() => undefined);
  };
  const observer = new IntersectionObserver((entries) => {
    state.shown = entries[entries.length - 1].isIntersecting;
    sync();
  });

  observer.observe(video);
  // A move that is over before the next frame never reaches the observer:
  // `pause` covers a playing player, `canplay` one whose file was still loading.
  video.addEventListener('pause', sync);
  video.addEventListener('canplay', sync);

  return () => {
    observer.disconnect();
    video.removeEventListener('pause', sync);
    video.removeEventListener('canplay', sync);
  };
}
