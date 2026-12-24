/**
 * Checked by `yarn lint:svelte`, never run: the hand-written `types/index.d.ts`
 * must describe what `src/index.ts` exports.
 */
import type { ComponentProps } from 'svelte';
import type { BlockToolConstructable, InlineToolConstructable } from '@bloklabs/core';
import type * as published from '@bloklabs/svelte';
import type * as source from '../src/index.js';
import type { CreateSvelteBlockSpec, SvelteBlockRenderProps, SvelteBlockToolContext } from '../src/block-types.js';
import type { CreateSvelteInlineToolSpec, InlineToolHandle } from '../src/inline-tool.js';
import type { BlokEditorExports, BlokEditorProps, BlokViewProps, UseBlokConfig } from '../src/types.js';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Functions =
  | 'provideBlok'
  | 'useBlocks'
  | 'useBlok'
  | 'useBlokDefaults'
  | 'useBlokInstance'
  | 'useBlokReady'
  | 'useInlineTool'
  | 'getDirection'
  | 'normalizeLocale';

type Data = { text: string };
type Config = { accent: string };
type State = { color: string };

export const checks: {
  names: Same<keyof typeof published, keyof typeof source>;
  functions: { [K in Functions]: Same<(typeof published)[K], (typeof source)[K]> };
  config: Same<published.UseBlokConfig, UseBlokConfig>;
  editorProps: Same<published.BlokEditorProps, BlokEditorProps>;
  editorExports: Same<published.BlokEditorExports, BlokEditorExports>;
  viewProps: Same<published.BlokViewProps, BlokViewProps>;
  trail: Same<ComponentProps<typeof published.Breadcrumbs>['trail'], published.BreadcrumbsProps['trail']>;
  blockSpec: Same<published.CreateSvelteBlockSpec<Data, Config>, CreateSvelteBlockSpec<Data, Config>>;
  blockProps: Same<published.SvelteBlockRenderProps<Data, Config>, SvelteBlockRenderProps<Data, Config>>;
  blockContext: Same<published.SvelteBlockToolContext<Data, Config>, SvelteBlockToolContext<Data, Config>>;
  inlineSpec: Same<published.CreateSvelteInlineToolSpec<Config, State>, CreateSvelteInlineToolSpec<Config, State>>;
  inlineHandle: Same<published.InlineToolHandle<Config, State>, InlineToolHandle<Config, State>>;
  blockIsATool: ReturnType<typeof published.createSvelteBlock> extends BlockToolConstructable ? true : false;
  inlineIsATool: ReturnType<typeof published.createSvelteInlineTool> extends InlineToolConstructable ? true : false;
} = {
  names: true,
  functions: {
    provideBlok: true,
    useBlocks: true,
    useBlok: true,
    useBlokDefaults: true,
    useBlokInstance: true,
    useBlokReady: true,
    useInlineTool: true,
    getDirection: true,
    normalizeLocale: true,
  },
  config: true,
  editorProps: true,
  editorExports: true,
  viewProps: true,
  trail: true,
  blockSpec: true,
  blockProps: true,
  blockContext: true,
  inlineSpec: true,
  inlineHandle: true,
  blockIsATool: true,
  inlineIsATool: true,
};
