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
  const state = { shown: false, ownPause: false, held: false };
  const sync = (): void => {
    if (!state.shown || !video.isConnected) {
      if (video.paused) return;
      state.ownPause = true;
      video.pause();

      return;
    }
    // An ended player without loop stays ended, as the browser leaves it.
    if (video.paused && !video.ended && !state.held) void video.play().catch(() => undefined);
  };
  // Chrome's own menu on a read-only player offers Pause, so a pause on screen is the
  // reader's: keep it until something plays the video. Chrome's pause of a removed
  // player lands while it is out of the page, so it is not held.
  const onPause = (): void => {
    const own = state.ownPause;

    state.ownPause = false;
    if (!own && !video.ended && state.shown && video.isConnected) {
      state.held = true;

      return;
    }
    sync();
  };
  const onPlay = (): void => {
    state.held = false;
  };
  const observer = new IntersectionObserver((entries) => {
    state.shown = entries[entries.length - 1].isIntersecting;
    sync();
  });

  observer.observe(video);
  // A file still loading when the player came back never fires `pause`.
  video.addEventListener('canplay', sync);
  video.addEventListener('pause', onPause);
  video.addEventListener('play', onPlay);

  return () => {
    observer.disconnect();
    video.removeEventListener('canplay', sync);
    video.removeEventListener('pause', onPause);
    video.removeEventListener('play', onPlay);
  };
}
