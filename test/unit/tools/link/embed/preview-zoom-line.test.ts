import { describe, expect, it } from 'vitest';

import { renderEmbedPreview } from '../../../../../src/tools/link/embed/preview';

describe('the zoom buttons of the map preview', () => {
  // media.css draws the line with `span:not(:first-child)`, which needs a group of nothing but spans.
  it('are two spans, so the line is over the second one', () => {
    const zoom = renderEmbedPreview().querySelector('[data-part="zoom"]');

    expect([...zoom?.childNodes ?? []].map((node) => node.nodeName)).toEqual(['SPAN', 'SPAN']);
    expect([...zoom?.querySelectorAll(':scope > span:not(:first-child)') ?? []]).toEqual([...zoom?.querySelectorAll(':scope > span + span') ?? []]);
  });
});
