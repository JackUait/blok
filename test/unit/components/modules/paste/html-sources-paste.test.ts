/**
 * Other HTML sources (paste lab, Lane D) through the real paste path: a real
 * Blok in jsdom, a paste event, the real sanitizer, then save.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { pastedTree, warmUp } from './paste-lab/harness';

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==';

// The first paste loads the paste module and tools lazily, after the save has settled.
beforeAll(warmUp, 60_000);

describe('HTML paste from other sources', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps an image alt through the sanitizer', async () => {
    // A data: url: an http one makes jsdom fetch, and a failed load drops the block.
    const html = `<p>before</p><img alt="Dice" src="${PIXEL}"><p>after</p>`;
    const { tree } = await pastedTree({ 'text/html': html, 'text/plain': 'before\nafter' });

    expect(tree.find((node) => node.type === 'image')?.data.alt).toBe('Dice');
  });
});

describe('HTML paste of rendered Markdown', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('pastes a GitHub note alert as a blue callout with its icon and body', async () => {
    const html = '<div class="markdown-alert markdown-alert-note" dir="auto"><p class="markdown-alert-title" dir="auto">Note</p><p dir="auto">Read this.</p></div>';
    const { tree } = await pastedTree({ 'text/html': html, 'text/plain': 'Note\nRead this.' });

    expect(tree).toHaveLength(1);
    expect(tree[0].type).toBe('callout');
    expect(tree[0].data).toMatchObject({ emoji: 'ℹ️', backgroundColor: 'blue' });
    expect(tree[0].children?.map((child) => child.type)).toEqual(['paragraph']);
  });

  it('pastes GitHub highlighted code with its language', async () => {
    const html = '<div class="highlight highlight-source-js notranslate" dir="auto"><pre><span class="pl-k">const</span> a = 1;</pre></div>';
    const { tree } = await pastedTree({ 'text/html': html, 'text/plain': 'const a = 1;' });

    expect(tree[0]).toMatchObject({ type: 'code', data: { code: 'const a = 1;', language: 'javascript' } });
  });
});
