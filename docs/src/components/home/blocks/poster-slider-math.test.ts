import { describe, expect, it } from 'vitest';
import { dragTarget, placeOf } from './poster-slider-math';

describe('placeOf', () => {
  const stops = [0, 1004, 1896];

  it('names the card the scroll rests on', () => {
    expect(placeOf(0, stops)).toBe(0);
    expect(placeOf(1004, stops)).toBe(1);
    expect(placeOf(1896, stops)).toBe(2);
  });

  it('gives a fraction between two cards', () => {
    expect(placeOf(502, stops)).toBe(.5);
    expect(placeOf(1004 + 223, stops)).toBe(1.25);
  });

  it('forgives half a pixel of rounding in the scroll position', () => {
    expect(placeOf(1003.6, stops)).toBe(1);
  });

  it('stays inside the cards when the scroll overshoots an end', () => {
    expect(placeOf(-40, stops)).toBe(0);
    expect(placeOf(2400, stops)).toBe(2);
  });
});

describe('dragTarget', () => {
  it('goes on to the next card after a drag of more than 60px to the left', () => {
    expect(dragTarget(-61, .1)).toBe(1);
    expect(dragTarget(-200, 1.4)).toBe(2);
  });

  it('goes back a card after a drag of more than 60px to the right', () => {
    expect(dragTarget(61, .9)).toBe(0);
    expect(dragTarget(200, 1.6)).toBe(1);
  });

  it('settles on the nearest card after a short drag', () => {
    expect(dragTarget(-40, .04)).toBe(0);
    expect(dragTarget(40, .96)).toBe(1);
  });

  it('does not skip a card the drag has only just reached', () => {
    expect(dragTarget(-300, 1.01)).toBe(1);
    expect(dragTarget(300, .99)).toBe(1);
  });
});
