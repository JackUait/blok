/**
 * Checked by `yarn lint:svelte`, never run: the hand-written `types/index.d.ts`
 * must describe what `src/index.ts` exports.
 */
import type { ComponentProps } from 'svelte';
import type * as published from '@bloklabs/svelte';
import type * as source from '../src/index.js';
import type { BlokEditorExports, BlokEditorProps, BlokViewProps, UseBlokConfig } from '../src/types.js';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Functions =
  | 'provideBlok'
  | 'useBlocks'
  | 'useBlok'
  | 'useBlokDefaults'
  | 'useBlokInstance'
  | 'useBlokReady'
  | 'getDirection'
  | 'normalizeLocale';

export const checks: {
  names: Same<keyof typeof published, keyof typeof source>;
  functions: { [K in Functions]: Same<(typeof published)[K], (typeof source)[K]> };
  config: Same<published.UseBlokConfig, UseBlokConfig>;
  editorProps: Same<published.BlokEditorProps, BlokEditorProps>;
  editorExports: Same<published.BlokEditorExports, BlokEditorExports>;
  viewProps: Same<published.BlokViewProps, BlokViewProps>;
  trail: Same<ComponentProps<typeof published.Breadcrumbs>['trail'], published.BreadcrumbsProps['trail']>;
} = {
  names: true,
  functions: {
    provideBlok: true,
    useBlocks: true,
    useBlok: true,
    useBlokDefaults: true,
    useBlokInstance: true,
    useBlokReady: true,
    getDirection: true,
    normalizeLocale: true,
  },
  config: true,
  editorProps: true,
  editorExports: true,
  viewProps: true,
  trail: true,
};
