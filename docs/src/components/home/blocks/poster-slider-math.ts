/**
 * Where the scroll is, as a card number with a fraction: 1.5 is halfway from the second card to the third.
 * `stops` is the scroll position each card rests at.
 */
export const placeOf = (x: number, stops: readonly number[]): number => {
  let k = 0;

  // Half a pixel of slack: a settled scroll position is rarely a whole number.
  stops.forEach((stop, n) => { if (stop <= x + .5) k = n; });
  if (k >= stops.length - 1) return stops.length - 1;

  return k + Math.max(0, Math.min(1, (x - stops[k]) / (stops[k + 1] - stops[k])));
};

/** The card a mouse drag lands on: the next one in its direction past 60px, else the nearest. */
export const dragTarget = (dx: number, place: number): number => {
  if (dx < -60) return Math.ceil(place - .02);
  if (dx > 60) return Math.floor(place + .02);

  return Math.round(place);
};
