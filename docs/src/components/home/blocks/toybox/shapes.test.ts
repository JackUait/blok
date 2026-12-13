import { describe, expect, it } from 'vitest';
import { SHAPE, TOY_PIECES, TRAIT } from './shapes';

/** Matter.js gives a body this density when none is set. */
const PLAIN_DENSITY = 0.001;

/** The parts each block moves while it is held. */
const HELD_PARTS: Record<string, string[]> = {
  Heading: ['h'],
  Text: ['caret'],
  'To-do': ['check'],
  Table: ['sel'],
  Image: ['sun'],
  Code: ['lt', 'gt'],
  Callout: ['bang'],
  Quote: ['q1', 'q2'],
  Toggle: ['arrow', 'more'],
  Columns: ['a', 'b'],
  Database: ['r0', 'r1', 'r2'],
  Video: ['screen'],
  Tabs: ['p0', 'p1', 'p2', 'c0', 'c1', 'c2'],
  File: ['doc'],
  Audio: ['b0', 'b1', 'b2', 'b3', 'b4'],
  Page: ['icon'],
};

describe('toy box blocks', () => {
  it('has sixteen blocks, each with a shape of its own', () => {
    expect(TOY_PIECES).toHaveLength(16);
    expect(new Set(TOY_PIECES.map(([label]) => label)).size).toBe(16);
    TOY_PIECES.forEach(([label]) => expect(SHAPE[label], label).toBeDefined());
  });

  it('keeps the weights within three to one, so a light block does not tremble under a heavy one', () => {
    const weights = TOY_PIECES.map(([label]) => TRAIT[label]?.density ?? PLAIN_DENSITY);

    expect(Math.max(...weights) / Math.min(...weights)).toBeLessThanOrEqual(3);
  });

  it('gives every held animation the moving parts it reaches for on a face with no eyes', () => {
    Object.entries(HELD_PARTS).forEach(([label, ids]) => {
      const present = new Set((SHAPE[label].marks ?? []).filter((mark) => mark.only !== 'eyes').map((mark) => mark.id));

      ids.forEach((id) => expect(present.has(id), `${label}.${id}`).toBe(true));
    });
  });
});
