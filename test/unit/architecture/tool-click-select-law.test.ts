import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * RULES §1f: core decides what a click selects (`src/components/utils/click-layer.ts`).
 * A tool only declares: `static clickSelects = false`, or `data-blok-own-click` on a
 * part that acts. A tool that selects its own block from a press of its own
 * would drift from the click map the entry law checks.
 */
const TOOLS_DIR = path.resolve(__dirname, '../../../src/tools');

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const full = path.join(dir, name);

  if (statSync(full).isDirectory()) {
    return files(full);
  }

  return full.endsWith('.ts') ? [ full ] : [];
});

const SELECTS_A_BLOCK = /\bBlockSelection\b|\.selectBlock\s*\(/;

/** The file's code without its comments: a comment may name the module. */
const code = (file: string): string => readFileSync(file, 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

describe('tools never select their block on a press of their own', () => {
  it('no tool file reaches the block selection', () => {
    const offenders = files(TOOLS_DIR)
      .filter((file) => SELECTS_A_BLOCK.test(code(file)))
      .map((file) => path.relative(TOOLS_DIR, file));

    expect(offenders).toEqual([]);
  });
});
