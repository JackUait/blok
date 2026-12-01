import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import splitIconsPlugin from '../../../scripts/vite-plugin-split-icons.mjs';

const PREFIX = '\0blok-icon:';

/** Splits one icons source and returns the virtual module of one export. */
const moduleOf = (dir: string, source: string, name: string): string => {
  const file = join(dir, 'icons.ts');

  writeFileSync(file, source);

  const plugin = splitIconsPlugin(file, join(dir, 'blok.ts'));

  plugin.buildStart();

  const loaded: unknown = plugin.load(PREFIX + name);

  if (typeof loaded !== 'object' || loaded === null || !('code' in loaded) || typeof loaded.code !== 'string') {
    throw new Error(`no module for ${name}`);
  }

  return loaded.code;
};

describe('split-icons build plugin', () => {
  let dir = '';

  beforeEach(() => {
    vi.clearAllMocks();
    dir = mkdtempSync(join(tmpdir(), 'blok-split-icons-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  // Each export becomes its own module. An alias names another export, which is not in scope there.
  it('imports the icon an alias points at', () => {
    const code = moduleOf(dir, 'export const IconMenu20 = `<svg/>`;\nexport const IconRowGrip20 = IconMenu20;\n', 'IconRowGrip20');

    expect(code).toContain(`import { IconMenu20 } from ${JSON.stringify(`${PREFIX}IconMenu20`)};`);
    expect(code).toContain('export const IconRowGrip20 = IconMenu20;');
  });

  it('does not import an icon whose name is only part of another name', () => {
    const code = moduleOf(dir, 'export const IconMenu20 = `<svg/>`;\nexport const IconMenu16 = `<svg/>`;\n', 'IconMenu16');

    expect(code).not.toContain('import');
  });
});
