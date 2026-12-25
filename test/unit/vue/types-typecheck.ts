/**
 * Compile-only drift guard (never executed; checked by `tsc --noEmit`).
 *
 * The published `packages/vue/types/index.d.ts` is hand-authored (the repo emits no declaration
 * files), so it can silently diverge from `packages/vue/src`. These assertions red under
 * `tsc` if the published `UseBlokConfig` / `BlokContentProps` stop matching the
 * source, or if the public exports lose a member.
 */
import type { UseBlokConfig as PublishedConfig, BlokContentProps as PublishedContentProps } from '../../../packages/vue/types/index';
import type { UseBlokConfig as InternalConfig } from '../../../packages/vue/src/types';
import type { BlokContentProps as InternalContentProps } from '../../../packages/vue/src/types';
import type { BlokTitleProps as PublishedTitleProps } from '../../../packages/vue/types/index';
import type { BlokTitleProps as InternalTitleProps } from '../../../packages/vue/src/types';
import type { BreadcrumbsProps as PublishedBreadcrumbsProps } from '../../../packages/vue/types/index';
import type { BreadcrumbsProps as InternalBreadcrumbsProps } from '../../../packages/vue/src/types';
import type { BlokConfig, OutputData } from '@/types';
import type { UseBlocksApi as PublishedBlocksApi } from '../../../packages/vue/types/index';
import type { UseBlocksApi as InternalBlocksApi } from '../../../packages/vue/src/blocks-snapshot';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type _ConfigMatches = Expect<Equal<PublishedConfig, InternalConfig>>;
type _ContentPropsMatch = Expect<Equal<PublishedContentProps, InternalContentProps>>;
type _TitlePropsMatch = Expect<Equal<PublishedTitleProps, InternalTitleProps>>;
type _BreadcrumbsPropsMatch = Expect<Equal<PublishedBreadcrumbsProps, InternalBreadcrumbsProps>>;
type _BlocksApiMatches = Expect<Equal<PublishedBlocksApi, InternalBlocksApi>>;

// Every published export name must exist in the runtime entry (and vice-versa for
// the value/function exports — type-only exports are excluded by construction).
import type * as Published from '../../../packages/vue/types/index';
import type * as Source from '../../../packages/vue/src/index';

type PublishedValueExports = Exclude<
  keyof typeof Published,
  | 'UseBlokConfig'
  | 'BlokContentProps'
  | 'BlokTitleProps'
  | 'BreadcrumbsProps'
  | 'BlokEditorProps'
  | 'BlokEditorEmits'
  | 'BlokEditorExposed'
  | 'UseBlocksApi'
  | 'BlockNode'
  | 'CaretTarget'
  | 'InsertPosition'
  | 'InsertSpec'
  | 'MoveTarget'
  | 'CreateVueBlockSpec'
  | 'PropSchema'
  | 'PropSchemaEntry'
  | 'VueBlockRenderProps'
>;
type _ExportsCovered = Expect<Equal<PublishedValueExports, keyof typeof Source>>;

export type { _ConfigMatches, _ContentPropsMatch, _TitlePropsMatch, _BreadcrumbsPropsMatch, _BlocksApiMatches, _ExportsCovered };

// The exposed facade must carry confirmLeave, the ref-side route to Blok.confirmLeave.
const _exposedConfirmLeave: ReturnType<Published.BlokEditorExposed['confirmLeave']> extends Promise<boolean> ? true : never = true;

// The rendered events carry their real payload: a string must not be accepted.
type Accepts<Name extends string, Payload> =
  Published.BlokEditorEmits extends (event: Name, payload: Payload) => void ? true : false;

type _RenderedPayloads = [
  Expect<Accepts<'blocks-rendered', { count: number }>>,
  Expect<Equal<Accepts<'blocks-rendered', string>, false>>,
  Expect<Accepts<'block-rendered', { blockId: string }>>,
  Expect<Equal<Accepts<'block-rendered', string>, false>>,
];

export type { _RenderedPayloads };

// onSave stays the core one. The key comes in its own callback, with one payload.
type _SaveTypes = [
  Expect<Equal<PublishedConfig['onSave'], BlokConfig['onSave']>>,
  Expect<Equal<Published.SavedWithKey, Source.SavedWithKey>>,
  Expect<Equal<Parameters<NonNullable<PublishedConfig['onSaveWithKey']>>, [saved: Published.SavedWithKey]>>,
  Expect<Accepts<'save', OutputData>>,
  Expect<Accepts<'save-with-key', Published.SavedWithKey>>,
  Expect<Equal<Accepts<'save-with-key', OutputData>, false>>,
  Expect<Equal<Extract<keyof Published.BlokEditorProps, 'onSave' | 'onSaveWithKey'>, never>>,
];

export type { _SaveTypes };

// The spec a host writes must be one the source accepts, hook by hook.
type PublishedSpec = Published.CreateVueBlockSpec<{ text: string }, { size: number }>;
type InternalSpec = Source.CreateVueBlockSpec<{ text: string }, { size: number }>;
type SameHook<Name extends keyof PublishedSpec & keyof InternalSpec> = Equal<PublishedSpec[Name], InternalSpec[Name]>;

type _SpecKeysMatch = Expect<Equal<keyof PublishedSpec, keyof InternalSpec>>;
type _HooksMatch = Expect<Equal<SameHook<
  | 'onPaste' | 'merge' | 'validate' | 'renderSettings' | 'getContentOffset' | 'onNavigationEscape'
  | 'pageHeaderActions' | 'confirmDelete' | 'contentBlockIds' | 'isLocked' | 'onMoved' | 'onMounted' | 'toolbox'
>, true>>;
type _InlineSpecMatches = Expect<Equal<
  Published.CreateVueInlineToolSpec<{ color: string }, string>,
  Source.CreateVueInlineToolSpec<{ color: string }, string>
>>;
type _InlineHandleMatches = Expect<Equal<Published.InlineToolHandle<{ color: string }>, Source.InlineToolHandle<{ color: string }>>>;
type _LocaleIsAProp = Expect<Equal<Published.BlokEditorProps['locale'], string | undefined>>;

export type { _SpecKeysMatch, _HooksMatch, _InlineSpecMatches, _InlineHandleMatches, _LocaleIsAProp };

// An interface has no index signature, so a published `Data extends BlockToolData` refuses it.
interface NoteData {
  text: string;
}
type _InterfaceData = Expect<Equal<Published.CreateVueBlockSpec<NoteData>['type'], string>>;
type _FactoryTakesInterfaceData = Expect<
  typeof Published.createVueBlock<NoteData> extends (spec: Published.CreateVueBlockSpec<NoteData>) => unknown ? true : false
>;

export type { _InterfaceData, _FactoryTakesInterfaceData };
