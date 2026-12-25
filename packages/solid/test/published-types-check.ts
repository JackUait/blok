/**
 * Checked by `yarn lint:solid`, never run: the hand-written types in `types/`
 * must describe what `src/index.ts` exports. `exports.test.ts` holds the types
 * for Solid 1 to the ones for Solid 2.
 */
import type { BlockToolConstructable, InlineToolConstructable } from '@bloklabs/core';
import type * as published from '@bloklabs/solid';
import type * as source from '../src/index';
import type {
  BlockChildrenProps,
  BlockToolStatics,
  ChildAttributes,
  CreateSolidBlockSpec,
  PropSchema,
  SolidBlockMountedContext,
  SolidBlockRenderProps,
  SolidBlockTool,
  SolidBlockToolContext,
  SolidBlockViewProps,
  SolidToolboxConfigEntry,
} from '../src/block-types';
import type {
  CreateSolidInlineToolSpec,
  InlineToolHandle,
  InlineToolMarkOps,
  InlineToolStatics,
  SolidInlineTool,
  SolidInlineToolRenderProps,
} from '../src/inline-tool';
import type { BlokEditorHandle, ContainerAttributes, CreateBlokConfig, SaveInfo } from '../src/types';
import type { UseBlocksOptions } from '../src/useBlocks';
import type { UseBlokReadyOptions } from '../src/useBlokReady';

/** Also false when one side has an optional member that the other one lacks. */
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/**
 * For types that hold components, named by `K`. In `src` a component gives
 * back `unknown`, since the two majors have different elements.
 */
type EqualBut<K extends PropertyKey, A, B> =
  Equal<keyof A, keyof B> extends true ? Equal<Omit<A, K>, Omit<B, K>> : false;
type Props<C> = C extends (props: infer P) => unknown ? P : never;
type Components =
  | 'BlokContent'
  | 'BlokEditor'
  | 'BlokProvider'
  | 'BlokTitle'
  | 'BlokView'
  | 'BlokViewContent'
  | 'Breadcrumbs';
type Functions =
  | 'createBlok'
  | 'useBlocks'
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
  names: Equal<keyof typeof published, keyof typeof source>;
  components: { [K in Components]: Equal<Props<(typeof published)[K]>, Props<(typeof source)[K]>> };
  functions: { [K in Functions]: Same<(typeof published)[K], (typeof source)[K]> };
  config: Equal<published.CreateBlokConfig, CreateBlokConfig>;
  configKeys: (typeof published.BLOK_CONFIG_KEYS)[number] extends keyof CreateBlokConfig ? true : false;
  saveInfo: Equal<published.SaveInfo, SaveInfo>;
  editorHandle: Equal<published.BlokEditorHandle, BlokEditorHandle>;
  attributes: Equal<published.ContainerAttributes, ContainerAttributes>;
  blocksApi: Equal<published.UseBlocksApi, ReturnType<typeof source.useBlocks>>;
  blocksOptions: Equal<published.UseBlocksOptions, UseBlocksOptions>;
  readyOptions: Equal<published.UseBlokReadyOptions, UseBlokReadyOptions>;
  blockSpec: EqualBut<
    'component' | 'viewComponent' | 'toolbox',
    published.CreateSolidBlockSpec<Data, Config>,
    CreateSolidBlockSpec<Data, Config>
  >;
  blockProps: EqualBut<'BlockChildren', published.SolidBlockRenderProps<Data, Config>, SolidBlockRenderProps<Data, Config>>;
  blockViewProps: EqualBut<'BlockChildren', published.SolidBlockViewProps<Data, Config>, SolidBlockViewProps<Data, Config>>;
  blockContext: Equal<published.SolidBlockToolContext<Data, Config>, SolidBlockToolContext<Data, Config>>;
  blockMounted: Equal<published.SolidBlockMountedContext, SolidBlockMountedContext>;
  blockStatics: Equal<published.BlockToolStatics, BlockToolStatics>;
  propSchema: Equal<published.PropSchema, PropSchema>;
  childAttributes: Equal<published.ChildAttributes, ChildAttributes>;
  childrenProps: Equal<published.BlockChildrenProps, BlockChildrenProps>;
  toolboxEntry: EqualBut<'icon' | 'title', published.SolidToolboxConfigEntry, SolidToolboxConfigEntry>;
  inlineSpec: EqualBut<
    'component',
    published.CreateSolidInlineToolSpec<Config, State>,
    CreateSolidInlineToolSpec<Config, State>
  >;
  inlineProps: Equal<published.SolidInlineToolRenderProps<Config>, SolidInlineToolRenderProps<Config>>;
  inlineHandle: Equal<published.InlineToolHandle<Config, State>, InlineToolHandle<Config, State>>;
  inlineMark: Equal<published.InlineToolMarkOps<State>, InlineToolMarkOps<State>>;
  inlineStatics: Equal<published.InlineToolStatics, InlineToolStatics>;
  // `__buildPortalToolbox` is internal, so the published class leaves it out.
  blockTool: Equal<keyof published.SolidBlockTool, Exclude<keyof SolidBlockTool, '__buildPortalToolbox'>>;
  blockInstance: Equal<keyof InstanceType<published.SolidBlockTool>, keyof InstanceType<SolidBlockTool>>;
  inlineTool: Same<published.SolidInlineTool<State>, SolidInlineTool<State>>;
  blockIsATool: ReturnType<typeof published.createSolidBlock> extends BlockToolConstructable ? true : false;
  inlineIsATool: ReturnType<typeof published.createSolidInlineTool> extends InlineToolConstructable ? true : false;
} = {
  names: true,
  components: {
    BlokContent: true,
    BlokEditor: true,
    BlokProvider: true,
    BlokTitle: true,
    BlokView: true,
    BlokViewContent: true,
    Breadcrumbs: true,
  },
  functions: {
    createBlok: true,
    useBlocks: true,
    useBlokDefaults: true,
    useBlokInstance: true,
    useBlokReady: true,
    useInlineTool: true,
    getDirection: true,
    normalizeLocale: true,
  },
  config: true,
  configKeys: true,
  saveInfo: true,
  editorHandle: true,
  attributes: true,
  blocksApi: true,
  blocksOptions: true,
  readyOptions: true,
  blockSpec: true,
  blockProps: true,
  blockViewProps: true,
  blockContext: true,
  blockMounted: true,
  blockStatics: true,
  propSchema: true,
  childAttributes: true,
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
