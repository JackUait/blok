/**
 * The dark page is Notion's rgb(25, 25, 25) (research/21 §1d, research/37 §4).
 * Sticky database headers paint --blok-fill-page, so any other value shows a band on a Notion-dark page.
 */
import { describe, expect, it } from 'vitest';

import { resolveThemed } from './helpers/notion-color';

describe('page colour', () => {
  it('is white in light and Notion\'s #191919 in system dark and forced dark', () => {
    expect(resolveThemed(Array<string>(3).fill('var(--blok-fill-page)'))).toEqual(['rgb(255, 255, 255)', 'rgb(25, 25, 25)', 'rgb(25, 25, 25)']);
  });
});
