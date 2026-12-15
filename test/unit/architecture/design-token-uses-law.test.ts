/**
 * Color token use law: every color token says when to use it.
 *
 * `scripts/design-token-uses.json` maps each plain token name to one short
 * sentence. `scripts/design-tokens.json` (the token manifest) merges it into
 * each token's `use`. Rules for picking a token: `src/styles/COLOR-TOKENS.md`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const MANIFEST = resolve(ROOT, 'scripts/design-tokens.json');
const USES = resolve(ROOT, 'scripts/design-token-uses.json');

interface ManifestToken {
  name: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isManifestToken = (value: unknown): value is ManifestToken =>
  isRecord(value) && typeof value.name === 'string';

const readManifestNames = (): string[] => {
  const parsed: unknown = JSON.parse(readFileSync(MANIFEST, 'utf8'));

  if (!Array.isArray(parsed) || !parsed.every(isManifestToken)) {
    throw new Error('scripts/design-tokens.json must be an array of { name, ... }');
  }

  return parsed.map((token) => token.name);
};

const readUses = (): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(readFileSync(USES, 'utf8'));

  if (!isRecord(parsed)) {
    throw new Error('scripts/design-token-uses.json must be an object');
  }

  return parsed;
};

/**
 * The hand-written jobs from Notion's measured rules. A regenerated file
 * must keep them, so each text must still name its job.
 */
const RULE_JOBS: Record<string, string> = {
  '--blok-text': 'Main text',
  '--blok-text-soft': 'Supporting text',
  '--blok-text-faint': 'Quiet text',
  '--blok-text-off': 'Disabled',
  '--blok-text-off-overlay': 'Placeholder',
  '--blok-text-on-accent': 'on a solid dark or accent fill',
  '--blok-text-on-accent-soft': 'inside a tooltip',
  '--blok-text-accent': 'Accent text',
  '--blok-icon-soft': 'Most icons',
  '--blok-icon-faint': 'Quieter icons',
  '--blok-icon': 'Strong icons',
  '--blok-icon-off': 'Disabled icons',
  '--blok-icon-accent': 'Accent icons',
  '--blok-fill-page': 'Page and app canvas',
  '--blok-fill-soft': 'Sidebar',
  '--blok-fill-strong': 'Badges',
  '--blok-fill-raised': 'Raised surfaces',
  '--blok-fill-accent': 'Tooltips',
  '--blok-fill-hover-overlay': 'Hover on a row',
  '--blok-fill-soft-overlay': 'Hover on a neutral button',
  '--blok-fill-strong-overlay': 'Press on a neutral button',
  '--blok-blue-fill-soft-overlay': 'Hover on a blue button',
  '--blok-blue-fill-strong-overlay': 'Press on a blue button',
  '--blok-blue-line-accent': 'Selected option',
  '--blok-line': 'Card and input outlines',
  '--blok-line-soft-overlay': 'Table cell lines',
  '--blok-line-soft': 'Section dividers',
  '--blok-line-overlay': 'Control outlines',
  '--blok-line-strong': 'Breadcrumb separator',
  '--blok-line-strong-overlay': 'Scrollbar thumb',
  '--blok-button-blue-focus-ring': 'focus ring on a button',
  '--blok-input-blue-focus-ring': 'focus ring on a field',
  '--blok-shadow-outline-lg': 'Popups and menus',
  '--blok-shadow-outline-md': 'Tooltips, page cards',
  '--blok-shadow-outline-sm': 'Small cards',
  '--blok-shadow-outline-scrim': 'Modal dialogs',
  '--blok-shadow-base-sm': 'Selected or raised item',
  '--blok-red-text-accent': 'Error',
  '--blok-yellow-fill-page': 'Warning',
  '--blok-green-text-accent': 'Success',
  '--blok-blue-text-accent': 'Link',
  '--blok-orange-text-soft': 'Light warning',
  '--blok-purple-text-soft': 'Automation',
  '--blok-blue-text': 'Tag text',
  '--blok-blue-fill-page-overlay': 'Board column fill',
  '--blok-blue-fill-raised': 'Board card on a blue column',
  '--blok-blue-icon-accent': 'Number bar and ring',
};

/** Tokens that carry two measured jobs; the text must keep both. */
const SECOND_JOBS: Record<string, string> = {
  '--blok-fill-hover-overlay': 'Current sidebar item',
  '--blok-blue-fill-strong-overlay': 'Tag fill',
};

/**
 * Where a standing user decision beats Notion, the token's text must say
 * what Blok uses instead (src/styles/COLOR-TOKENS.md lists the decisions).
 */
const USER_OVERRIDES: Record<string, string> = {
  '--blok-fill-hover-overlay': '--blok-item-hover-bg',
  '--blok-text-soft': '--blok-text-secondary',
  '--blok-blue-line-accent': 'never blue',
  '--blok-blue-text-accent': 'never blue',
  '--blok-button-blue-focus-ring': '--blok-focus-ring',
  '--blok-input-blue-focus-ring': '--blok-focus-ring',
};

describe('Color token use law: every color token says when to use it', () => {
  it('the token manifest exists', () => {
    expect(existsSync(MANIFEST), 'scripts/design-tokens.json is missing').toBe(true);
  });

  it('the uses file exists', () => {
    expect(existsSync(USES), 'scripts/design-token-uses.json is missing; run scripts/generate-design-token-uses.mjs').toBe(true);
  });

  it('has a use for every token in the manifest, and none for a token that is gone', () => {
    const names = readManifestNames();
    const uses = Object.keys(readUses());

    // 615: the 420 tokens in Blok plus the 195 kept only on the playground page.
    expect(names.length).toBe(615);
    expect(names.filter((name) => !uses.includes(name)), 'tokens with no use').toEqual([]);
    expect(uses.filter((name) => !names.includes(name)), 'uses for unknown tokens').toEqual([]);
  });

  it('every use is one non-empty line', () => {
    const bad = Object.entries(readUses())
      .filter(([, text]) => typeof text !== 'string' || text.trim() === '' || text.includes('\n'))
      .map(([name]) => name);

    expect(bad).toEqual([]);
  });

  it('keeps every measured job from Notion', () => {
    const uses = readUses();
    const lost = Object.entries({ ...RULE_JOBS })
      .concat(Object.entries(SECOND_JOBS))
      .filter(([name, job]) => {
        const text = uses[name];

        return typeof text !== 'string' || !text.toLowerCase().includes(job.toLowerCase());
      })
      .map(([name, job]) => `${name}: ${job}`);

    expect(lost).toEqual([]);
  });

  it('says what Blok uses where a user decision beats Notion', () => {
    const uses = readUses();
    const missing = Object.entries(USER_OVERRIDES)
      .filter(([name, note]) => {
        const text = uses[name];

        return typeof text !== 'string' || !text.includes(`In Blok`) || !text.includes(note);
      })
      .map(([name, note]) => `${name}: ${note}`);

    expect(missing).toEqual([]);
  });

  it('applies a colored job to every color, not only blue', () => {
    const uses = readUses();
    const colors = ['gray', 'brown', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'red'];
    const missing = colors
      // Shipped --blok-gray-text keeps its own job, so gray's main text is --blok-gray-text-main.
      .map((color) => (color === 'gray' ? '--blok-gray-text-main' : `--blok-${color}-text`))
      .map((name) => [name, uses[name]] as const)
      .filter(([, text]) => typeof text !== 'string' || !text.includes('Tag text'))
      .map(([name]) => name);

    expect(missing).toEqual([]);
  });
});
