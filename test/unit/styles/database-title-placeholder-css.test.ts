/**
 * The database title placeholder ("New database") takes Notion's page-title placeholder ink,
 * rgba(55, 53, 47, 0.15) in light (highlight-lab select-collection_view, USER 2026-12-16).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const database = readFileSync(resolve(__dirname, '../../../src/styles/database.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');

/** A Notion token's light value in notion-colors.css. */
const NOTION_SHEET = readFileSync(resolve(__dirname, '../../../src/styles/notion-colors.css'), 'utf8');
const lightValue = (name: string): string | undefined => NOTION_SHEET.match(new RegExp(`${name}: ([^;]+);`))?.[1].trim();

describe('database title placeholder ink', () => {
  it('paints the placeholder with Notion\'s page-title placeholder token', () => {
    expect(database).toMatch(/\[data-blok-database-title\]\[data-placeholder\]::before \{[^}]*color: var\(--blok-page-title-placeholder-text-color\)/);
  });

  it('is Notion\'s rgba(55, 53, 47, 0.15) in light', () => {
    expect(lightValue('--blok-page-title-placeholder-text-color')).toBe('#37352f26');
  });
});
