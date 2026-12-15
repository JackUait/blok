/**
 * Other HTML sources (paste lab, Lane D) through the real paste path: a real
 * Blok in jsdom, a paste event, the real sanitizer, then save.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pastedTree } from './paste-lab/harness';

describe('HTML paste from other sources', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps an image alt through the sanitizer', async () => {
    const html = '<p>before</p><img alt="Dice" src="https://example.com/dice.png"><p>after</p>';
    const { tree } = await pastedTree({ 'text/html': html, 'text/plain': 'before\nafter' });

    expect(tree.find((node) => node.type === 'image')?.data.alt).toBe('Dice');
  });
});
