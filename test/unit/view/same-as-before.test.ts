// @vitest-environment node
import { expect, it } from 'vitest';

import { blocksToHtml as after } from '../../../src/view/blocks-to-html';
import { blocksToHtml as before } from '../../../src/view-before/blocks-to-html';

const random = (seed: number): (() => number) => {
  let state = seed;

  return () => {
    state = (state * 48271) % 2147483647;

    return state / 2147483647;
  };
};

it('writes 20000 random documents as before', () => {
  let lists = 0;

  for (let seed = 1; seed <= 20000; seed++) {
    const next = random(seed);
    const pick = <T,>(from: T[]): T => from[Math.floor(next() * from.length)];
    const count = 1 + Math.floor(next() * 14);
    const blocks = Array.from({ length: count }, (_, i) => ({
      id: next() < 0.1 ? undefined : `n${i}`,
      parent: i === 0 || next() < 0.4 ? undefined : `n${Math.floor(next() * i)}`,
      type: pick(['list', 'list', 'list', 'list', 'toggle', 'paragraph', 'page', 'tabs', 'tab', 'column', 'nope']),
      data: {
        text: `t${i} &amp; <b>b</b>`,
        style: pick(['unordered', 'ordered', 'checklist', undefined]),
        depth: pick([undefined, 0, 0, 1, 1, 2, 3, 7, -1, '2']),
        start: pick([undefined, 1, 3]),
        checked: next() < 0.5,
      },
    }));
    const options = { classes: next() < 0.5, toolAttributes: next() < 0.5, blockIds: next() < 0.5, direction: next() < 0.3 ? 'rtl' : undefined, onUnknownBlock: pick(['comment', 'skip'] as const) };
    const document = { blocks } as never;

    lists += blocks.filter((block) => block.type === 'list').length;
    expect(after(document, options as never), `seed ${seed}`).toBe(before(document, options as never));
  }
  expect(lists).toBeGreaterThan(20000);
}, 120_000);
