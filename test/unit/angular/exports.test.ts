import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = join(__dirname, '../../../packages/angular/src');

/**
 * The view entry imports `@bloklabs/core/view` and `@bloklabs/core/locales`. The
 * root vitest config has no alias for them, so the source is read instead. The
 * E2E fixture imports the built package.
 */
const exportsOf = (entry: string): Map<string, string> => new Map(
  Array.from(readFileSync(join(src, entry), 'utf-8').matchAll(/export \{([^}]*)\} from '([^']+)'/g)).flatMap(([, names, from]) =>
    names.split(',').map((name) => name.trim()).filter(Boolean).map((name) => [name, from] as const)
  )
);

const exported = exportsOf('index.ts');

describe('@bloklabs/angular exports', () => {
  it.each([
    ['BlokEditorComponent', './blok-editor.component'],
    ['BlokContentDirective', './blok-content.directive'],
    ['BlokTitleComponent', './blok-title.component'],
    ['BreadcrumbsComponent', './breadcrumbs.component'],
    ['provideBlok', './provide-blok'],
    ['BLOK_DEFAULT_CONFIG', './provide-blok'],
    ['createAngularBlock', './createAngularBlock'],
    ['createAngularInlineTool', './createAngularInlineTool'],
    ['injectInlineTool', './createAngularInlineTool'],
    ['injectBlocks', './useBlocks'],
    ['injectBlokReady', './useBlokReady'],
    ['injectBlokInstance', './blok-instance'],
    ['BLOK_EDITOR_INSTANCE', './blok-instance'],
    ['BLOK_BLOCK_CONTEXT', './block-context'],
  ])('%s comes from %s', (name, from) => {
    expect(exported.get(name)).toBe(from);
  });

  // An app with an import map and no bundler stops loading when the main entry needs one more core file.
  it('the main entry imports only the core files it needed in 3.0.2', () => {
    const files = readdirSync(src).filter((name) => name.endsWith('.ts'));
    const imported = files.flatMap((name) =>
      Array.from(readFileSync(join(src, name), 'utf-8').matchAll(/from '(@bloklabs\/core[^']*)'/g)).map(([, from]) => from)
    );

    expect(Array.from(new Set(imported)).sort()).toEqual(['@bloklabs/core', '@bloklabs/core/adapters']);
  });
});

describe('@bloklabs/angular/view exports', () => {
  it.each([
    ['BlokViewComponent', './blok-view.component'],
    ['getDirection', '@bloklabs/core/locales'],
    ['normalizeLocale', '@bloklabs/core/locales'],
  ])('%s comes from %s', (name, from) => {
    expect(exportsOf('view/index.ts').get(name)).toBe(from);
  });
});
