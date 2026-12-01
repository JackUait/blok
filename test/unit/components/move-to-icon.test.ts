import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { IconArrowDiagonal, IconMoveTo, IconMoveTo16, IconReturn } from '../../../src/components/icons';

const source = (path: string): string => readFileSync(resolve(__dirname, '../../../src', path), 'utf8');

/** The `icon:` nearest to the menu row whose title uses the given i18n key. */
const iconOfRow = (text: string, key: string): string | undefined => {
  const at = text.indexOf(`'${key}'`);
  const around = text.slice(Math.max(0, at - 120), at + 160);

  return /icon: (Icon\w+),/.exec(around)?.[1];
};

describe('Move to has its own icon', () => {
  it('the block menu row uses it', () => {
    expect(iconOfRow(source('components/modules/toolbar/blockSettings.ts'), 'blockSettings.moveTo')).toBe('IconMoveTo');
  });

  it('the database row menu uses it', () => {
    expect(iconOfRow(source('tools/database/database-table-menus.ts'), 'tools.database.tableMoveTo')).toBe('IconMoveTo');
  });

  it('is not the diagonal arrow or the return arrow', () => {
    expect(IconMoveTo).not.toBe(IconArrowDiagonal);
    expect(IconMoveTo).not.toBe(IconReturn);
    expect(IconMoveTo16).toContain('viewBox="0 0 16 16"');
  });
});
