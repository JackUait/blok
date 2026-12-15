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

const tokenValues = (name: string): string[] =>
  [...database.matchAll(new RegExp(`${name}: ([^;]+);`, 'g'))].map((m) => m[1].trim());

describe('database title placeholder ink', () => {
  it('paints the placeholder with its own token', () => {
    expect(database).toMatch(/\[data-blok-database-title\]\[data-placeholder\]::before \{[^}]*color: var\(--blok-database-title-placeholder\)/);
  });

  it('is Notion\'s page-title placeholder ink in every theme', () => {
    const values = tokenValues('--blok-database-title-placeholder');

    expect(values.length).toBeGreaterThanOrEqual(3);
    expect(new Set(values)).toEqual(new Set(['var(--blok-page-title-placeholder-text-color)']));
  });
});
