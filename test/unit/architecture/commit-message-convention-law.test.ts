import { describe, expect, it } from 'vitest';
import load from '@commitlint/load';
import lint from '@commitlint/lint';

// CLAUDE.md asks for these shapes. A commitlint or preset bump that adds a
// rule (e.g. header-breaking-change in 21.3) must not start rejecting them.
const REQUIRED_SHAPES = [
  'fix(table): keep merged cells on paste',
  'feat(menu)!: BREAKING drop the legacy width option\n\nBREAKING CHANGE: old menus took `width`; now they size themselves. Remove the option.',
  'feat(menu): BREAKING rename the toolbar token\n\nBREAKING CHANGE: `--blok-a` is now `--blok-b`. Rename it in your CSS.',
  'chore(deps): bump the root-minor-and-patch group across 1 directory with 55 updates',
];

describe('commit message convention law', () => {
  it.each(REQUIRED_SHAPES)('the repo commitlint config accepts %j', async (message) => {
    const config = await load({}, { cwd: process.cwd() });
    const result = await lint(message, config.rules, {
      parserOpts: config.parserPreset?.parserOpts,
      plugins: config.plugins,
    });

    expect(result.errors.map((error) => error.message)).toEqual([]);
  });
});
