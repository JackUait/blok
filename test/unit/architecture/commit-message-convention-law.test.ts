import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// CLAUDE.md asks for these shapes. A commitlint or preset bump that adds a
// rule (e.g. header-breaking-change in 21.3) must not start rejecting them.
const REQUIRED_SHAPES = [
  'fix(table): keep merged cells on paste',
  'feat(menu)!: BREAKING drop the legacy width option\n\nBREAKING CHANGE: old menus took `width`; now they size themselves. Remove the option.',
  'feat(menu): BREAKING rename the toolbar token\n\nBREAKING CHANGE: `--blok-a` is now `--blok-b`. Rename it in your CSS.',
  'chore(deps): bump the root-minor-and-patch group across 1 directory with 55 updates',
];

// commitlint merges our rules over the preset. The merged rules must still reject bad messages.
const REJECTED_SHAPES = [
  ['a type outside our list', 'wip(table): keep merged cells on paste', 'type-enum'],
  ['a header over 100 characters', `fix(table): ${'a'.repeat(100)}`, 'header-max-length'],
  ['a missing subject', 'fix(table):', 'subject-empty'],
];

// The CLI the commit-msg hook runs, so the test reads the same config the hook does.
const cli = createRequire(import.meta.url).resolve('@commitlint/cli/cli.js');

describe('commit message convention law', () => {
  it.each(REQUIRED_SHAPES)('the repo commitlint config accepts %j', (message) => {
    const result = spawnSync(process.execPath, [cli], { input: message, encoding: 'utf-8', cwd: process.cwd() });

    expect(`${result.stdout}${result.stderr}`.trim()).toBe('');
    expect(result.status).toBe(0);
  });

  it.each(REJECTED_SHAPES)('the repo commitlint config rejects %s', (_name, message, rule) => {
    const result = spawnSync(process.execPath, [cli], { input: message, encoding: 'utf-8', cwd: process.cwd() });

    expect(`${result.stdout}${result.stderr}`).toContain(`[${rule}]`);
    expect(result.status).toBe(1);
  });
});
