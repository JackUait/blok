/**
 * Checked by `yarn lint:svelte`, never run: the hand-written `types/index.d.ts`
 * must describe what `src/index.ts` exports.
 */
import type { ComponentProps } from 'svelte';
import type { BlockToolConstructable, InlineToolConstructable } from '@bloklabs/core';
import type * as published from '@bloklabs/svelte';
import type * as source from '../src/index.js';
import type {
  BlockChildrenProps,
  BlockToolStatics,
  CreateSvelteBlockSpec,
  SvelteBlockMountedContext,
  SvelteBlockRenderProps,
  SvelteBlockToolContext,
  SvelteBlockViewProps,
  SvelteToolboxConfigEntry,
} from '../src/block-types.js';
import type { SvelteBlockTool } from '../src/createSvelteBlock.js';
import type { SvelteInlineTool } from '../src/createSvelteInlineTool.js';
import type {
  CreateSvelteInlineToolSpec,
  InlineToolHandle,
  InlineToolMarkOps,
  InlineToolStatics,
  SvelteInlineToolRenderProps,
} from '../src/inline-tool.js';
import type {
  BlokContentProps,
  BlokEditorExports,
  BlokEditorProps,
  BlokTitleProps,
  BlokViewProps,
  BreadcrumbsProps,
  UseBlokConfig,
} from '../src/types.js';
import type { UseBlocksOptions } from '../src/useBlocks.svelte.js';
import type { UseBlokResult } from '../src/useBlok.svelte.js';
import type { UseBlokReadyOptions } from '../src/useBlokReady.svelte.js';

/** Also false when one side has an optional member that the other one lacks. */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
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
type Components = 'BlokContent' | 'BlokEditor' | 'BlokTitle' | 'BlokView' | 'Breadcrumbs';

type Data = { text: string };
type Config = { accent: string };
type State = { color: string };

export const checks: {
  names: Equal<keyof typeof published, keyof typeof source>;
  functions: { [K in Functions]: Same<(typeof published)[K], (typeof source)[K]> };
  components: { [K in Components]: Same<ComponentProps<(typeof published)[K]>, ComponentProps<(typeof source)[K]>> };
  config: Equal<published.UseBlokConfig, UseBlokConfig>;
  editorProps: Equal<published.BlokEditorProps, BlokEditorProps>;
  editorExports: Equal<published.BlokEditorExports, BlokEditorExports>;
  contentProps: Equal<published.BlokContentProps, BlokContentProps>;
  titleProps: Equal<published.BlokTitleProps, BlokTitleProps>;
  breadcrumbsProps: Equal<published.BreadcrumbsProps, BreadcrumbsProps>;
  viewProps: Equal<published.BlokViewProps, BlokViewProps>;
  editorResult: Equal<published.UseBlokResult, UseBlokResult>;
  blocksApi: Equal<published.UseBlocksApi, ReturnType<typeof source.useBlocks>>;
  blocksOptions: Equal<published.UseBlocksOptions, UseBlocksOptions>;
  readyOptions: Equal<published.UseBlokReadyOptions, UseBlokReadyOptions>;
  blockSpec: Equal<published.CreateSvelteBlockSpec<Data, Config>, CreateSvelteBlockSpec<Data, Config>>;
  blockProps: Equal<published.SvelteBlockRenderProps<Data, Config>, SvelteBlockRenderProps<Data, Config>>;
  blockViewProps: Equal<published.SvelteBlockViewProps<Data, Config>, SvelteBlockViewProps<Data, Config>>;
  blockContext: Equal<published.SvelteBlockToolContext<Data, Config>, SvelteBlockToolContext<Data, Config>>;
  blockMounted: Equal<published.SvelteBlockMountedContext, SvelteBlockMountedContext>;
  blockStatics: Equal<published.BlockToolStatics, BlockToolStatics>;
  childrenProps: Equal<published.BlockChildrenProps, BlockChildrenProps>;
  toolboxEntry: Equal<published.SvelteToolboxConfigEntry, SvelteToolboxConfigEntry>;
  inlineSpec: Equal<published.CreateSvelteInlineToolSpec<Config, State>, CreateSvelteInlineToolSpec<Config, State>>;
  inlineProps: Equal<published.SvelteInlineToolRenderProps<Config>, SvelteInlineToolRenderProps<Config>>;
  inlineHandle: Equal<published.InlineToolHandle<Config, State>, InlineToolHandle<Config, State>>;
  inlineMark: Equal<published.InlineToolMarkOps<State>, InlineToolMarkOps<State>>;
  inlineStatics: Equal<published.InlineToolStatics, InlineToolStatics>;
  // `__buildPortalToolbox` is internal, so the published class leaves it out.
  blockTool: Equal<keyof published.SvelteBlockTool, Exclude<keyof SvelteBlockTool, '__buildPortalToolbox'>>;
  blockInstance: Equal<keyof InstanceType<published.SvelteBlockTool>, keyof InstanceType<SvelteBlockTool>>;
  inlineTool: Same<published.SvelteInlineTool<State>, SvelteInlineTool<State>>;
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
  components: {
    BlokContent: true,
    BlokEditor: true,
    BlokTitle: true,
    BlokView: true,
    Breadcrumbs: true,
  },
  config: true,
  editorProps: true,
  editorExports: true,
  contentProps: true,
  titleProps: true,
  breadcrumbsProps: true,
  viewProps: true,
  editorResult: true,
  blocksApi: true,
  blocksOptions: true,
  readyOptions: true,
  blockSpec: true,
  blockProps: true,
  blockViewProps: true,
  blockContext: true,
  blockMounted: true,
  blockStatics: true,
  childrenProps: true,
  toolboxEntry: true,
  inlineSpec: true,
  inlineProps: true,
  inlineHandle: true,
  inlineMark: true,
  inlineStatics: true,
  blockTool: true,
  blockInstance: true,
  inlineTool: true,
  blockIsATool: true,
  inlineIsATool: true,
};
