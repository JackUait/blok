/** Longer than any sideways scroll. The keyframe and the range share it, so 1px scrolled moves 1px. */
const RIDE_LENGTH = 100000;

/**
 * Moves `element` 1px for each px that `scroller` scrolls sideways, as if it were part of its content.
 *
 * The timeline is made here, not named in CSS: a named one needs `timeline-scope` on a shared parent,
 * and giving a scroller such a name restyles everything in it, a whole table.
 *
 * @returns stops the ride and puts the element back
 */
export const rideScroll = (element: HTMLElement, scroller: HTMLElement): (() => void) => {
  if (typeof ScrollTimeline === 'function') {
    // Not the computed direction: that read would settle the styles of the page here.
    const towards = element.closest('[dir="rtl"]') === null ? -1 : 1;
    // Runs on the compositor, in the same frame as the scroll. A scroll handler lags a frame behind.
    const ride = element.animate({ translate: `${towards * RIDE_LENGTH}px 0` }, {
      fill: 'both',
      timeline: new ScrollTimeline({ source: scroller, axis: 'inline' }),
      rangeStart: '0px',
      rangeEnd: `${RIDE_LENGTH}px`,
    });

    return () => ride.cancel();
  }

  // In the scroll event itself, not a frame later.
  const follow = (): void => {
    element.style.setProperty('translate', `${-scroller.scrollLeft}px 0`);
  };

  follow();
  scroller.addEventListener('scroll', follow, { passive: true });

  return () => {
    scroller.removeEventListener('scroll', follow);
    element.style.removeProperty('translate');
  };
};
