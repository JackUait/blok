import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The barrel imports `@bloklabs/core/view` and `@bloklabs/core/locales`. The
 * root vitest config has no alias for them, so the source is read instead. The
 * E2E fixture imports the built package.
 */
const source = readFileSync(join(__dirname, '../../../packages/angular/src/index.ts'), 'utf-8');

const exported = new Map(
  Array.from(source.matchAll(/export \{([^}]*)\} from '([^']+)'/g)).flatMap(([, names, from]) =>
    names.split(',').map((name) => name.trim()).filter(Boolean).map((name) => [name, from] as const)
  )
);

describe('@bloklabs/angular exports', () => {
  it.each([
    ['BlokEditorComponent', './blok-editor.component'],
    ['BlokContentDirective', './blok-content.directive'],
    ['BlokViewComponent', './blok-view.component'],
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
    ['getDirection', '@bloklabs/core/locales'],
    ['normalizeLocale', '@bloklabs/core/locales'],
  ])('%s comes from %s', (name, from) => {
    expect(exported.get(name)).toBe(from);
  });
});
