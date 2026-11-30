/**
 * Wide tables and databases scroll out to the editor's edges (table-bleed.ts,
 * database.css). Notion's page has no width cap, so they reach the window's
 * edges there. The playground's editor sheet must not cap the editor either,
 * or they clip in mid-air; Blok centres the text column itself.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const INDEX_HTML = readFileSync(resolve(__dirname, '../../../index.html'), 'utf-8');

/** The body of the last plain `selector { ... }` rule in the page's styles. */
const lastRule = (selector: string): string | undefined => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&');
  const matches = [...INDEX_HTML.matchAll(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'g'))];

  return matches.at(-1)?.[1];
};

describe('playground editor sheet', () => {
  it('spans the window, so wide blocks scroll out to its edges', () => {
    expect(lastRule('#editor-sheet')).toMatch(/max-width:\s*none/);
  });

  it('keeps the side-by-side Blok View comparison capped', () => {
    expect(lastRule('#editor-sheet.is-split')).toMatch(/max-width:\s*1400px/);
  });
});
