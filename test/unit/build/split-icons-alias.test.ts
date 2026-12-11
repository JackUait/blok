import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import splitIconsPlugin from '../../../scripts/vite-plugin-split-icons.mjs';

const PREFIX = '\0blok-icon:';
const PART = '\0blok-icon-part:';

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

/** Splits one icons source and returns the virtual module of one shared helper. */
const partOf = (dir: string, source: string, name: string): string => {
  const file = join(dir, 'icons.ts');

  writeFileSync(file, source);

  const plugin = splitIconsPlugin(file, join(dir, 'blok.ts'));

  plugin.buildStart();

  const loaded: unknown = plugin.load(PART + name);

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

  // Builders such as chevron() are shared by many icons. Copying one into every icon's module would repeat its code in
  // every chunk, and a helper that another helper calls would be missing.
  it('imports a shared helper from its own module instead of copying it', () => {
    const source = "const num = (v: number): string => String(v);\nconst chevron = (x: number): string => `M${num(x)}`;\nexport const IconA20 = `${chevron(1)}`;\n";
    const icon = moduleOf(dir, source, 'IconA20');

    expect(icon).toContain(`import { chevron } from ${JSON.stringify(`${PART}chevron`)};`);
    expect(icon).not.toContain('const chevron');
  });

  it('gives a helper the helpers it calls', () => {
    const source = "const num = (v: number): string => String(v);\nconst chevron = (x: number): string => `M${num(x)}`;\nexport const IconA20 = `${chevron(1)}`;\n";
    const helper = partOf(dir, source, 'chevron');

    expect(helper).toContain(`import { num } from ${JSON.stringify(`${PART}num`)};`);
    expect(helper).toContain('export const chevron');
  });

  it('does not import an icon whose name is only part of another name', () => {
    const code = moduleOf(dir, 'export const IconMenu20 = `<svg/>`;\nexport const IconMenu16 = `<svg/>`;\n', 'IconMenu16');

    expect(code).not.toContain('import');
  });
});
