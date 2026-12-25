/**
 * Type-level conformance test for the published React adapter surface.
 * Run via `tsc --noEmit` (part of `yarn lint:types`). NOT executed — only compiled.
 *
 * Each assertion forces a compile error if the published `packages/react/types/index.d.ts`
 * drifts from the source implementation in `packages/react/src`.
 */
import type {
  UseBlokConfig as PublishedUseBlokConfig,
  SavedWithKey as PublishedSavedWithKey,
  BlokContentProps as PublishedBlokContentProps,
  BlokTitleProps as PublishedBlokTitleProps,
  BreadcrumbsProps as PublishedBreadcrumbsProps,
  BlokEditorProps as PublishedBlokEditorProps,
  BlockNode as PublishedBlockNode,
  CaretTarget as PublishedCaretTarget,
  InsertPosition as PublishedInsertPosition,
  InsertSpec as PublishedInsertSpec,
  TreeInsertSpec as PublishedTreeInsertSpec,
  MoveTarget as PublishedMoveTarget,
  UseBlocksApi as PublishedUseBlocksApi,
  ReactBlockRenderProps as PublishedReactBlockRenderProps,
  CreateReactBlockSpec as PublishedCreateReactBlockSpec,
  PropSchema as PublishedPropSchema,
  PropSchemaEntry as PublishedPropSchemaEntry,
  BlockPortalEntry as PublishedBlockPortalEntry,
  BlockPortalRegistry as PublishedBlockPortalRegistry,
  BlockPortalHostProps as PublishedBlockPortalHostProps,
  ReactInlineToolRenderProps as PublishedReactInlineToolRenderProps,
  CreateReactInlineToolSpec as PublishedCreateReactInlineToolSpec,
  BlokEditorHandle as PublishedBlokEditorHandle,
  BlokViewProps as PublishedBlokViewProps,
} from '../../../packages/react/types/index';
import type { BlokViewProps as SourceBlokViewProps } from '../../../packages/react/src/BlokView';
import type { BlokEditorHandle as SourceBlokEditorHandle } from '../../../packages/react/src/useBlokHandle';
import type {
  ReactBlockRenderProps as SourceReactBlockRenderProps,
  CreateReactBlockSpec as SourceCreateReactBlockSpec,
  PropSchema as SourcePropSchema,
  PropSchemaEntry as SourcePropSchemaEntry,
} from '../../../packages/react/src/createReactBlock';
import type {
  ReactInlineToolRenderProps as SourceReactInlineToolRenderProps,
  CreateReactInlineToolSpec as SourceCreateReactInlineToolSpec,
} from '../../../packages/react/src/createReactInlineTool';
import type {
  BlockPortalEntry as SourceBlockPortalEntry,
  BlockPortalRegistry as SourceBlockPortalRegistry,
} from '../../../packages/react/src/block-portal-registry';
import type { BlockPortalHostProps as SourceBlockPortalHostProps } from '../../../packages/react/src/BlockPortalHost';
import type { SavedWithKey as SourceSavedWithKey, UseBlokConfig as SourceUseBlokConfig } from '../../../packages/react/src/types';
import type { BlokConfig } from '../../../types';
import type { BlokEditorProps as SourceBlokEditorProps } from '../../../packages/react/src/BlokEditor';
import type { BlokContentProps as SourceBlokContentProps } from '../../../packages/react/src/types';
import type { BlokTitleProps as SourceBlokTitleProps } from '../../../packages/react/src/types';
import type { BreadcrumbsProps as SourceBreadcrumbsProps } from '../../../packages/react/src/types';
import type {
  BlockNode as SourceBlockNode,
  CaretTarget as SourceCaretTarget,
  InsertPosition as SourceInsertPosition,
  InsertSpec as SourceInsertSpec,
  TreeInsertSpec as SourceTreeInsertSpec,
  MoveTarget as SourceMoveTarget,
  UseBlocksApi as SourceUseBlocksApi,
} from '../../../packages/react/src/blocks-snapshot';

/** Compile error unless A and B are mutually assignable. */
type AssertEqual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

/**
 * Compile error unless A and B are mutually assignable AND expose the exact same
 * key set. The key-set check is what catches a *missing optional* property
 * (e.g. an omitted `focus?:`), which plain assignability silently tolerates
 * because optional props stay mutually assignable.
 */
type AssertExact<A, B> = AssertEqual<A, B> extends true
  ? AssertEqual<keyof A, keyof B>
  : never;

/**
 * Compile error unless A and B are the same type. Mutual assignability is blind
 * to a method gaining an optional parameter; this is not.
 */
type AssertIdentical<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : never;

const _useBlokConfig: AssertEqual<PublishedUseBlokConfig, SourceUseBlokConfig> = true;
const _useBlokConfigKeys: AssertEqual<keyof PublishedUseBlokConfig, keyof SourceUseBlokConfig> = true;
const _savedWithKey: AssertIdentical<PublishedSavedWithKey, SourceSavedWithKey> = true;
// onSave stays the core one: a third argument breaks host code that spreads its parameters.
const _onSave: AssertIdentical<PublishedUseBlokConfig['onSave'], BlokConfig['onSave']> = true;
const _sourceOnSave: AssertIdentical<SourceUseBlokConfig['onSave'], BlokConfig['onSave']> = true;
const _editorHandle: AssertEqual<keyof PublishedBlokEditorHandle, keyof SourceBlokEditorHandle> = true;
const _contentProps: AssertEqual<PublishedBlokContentProps, SourceBlokContentProps> = true;
const _titleProps: AssertExact<PublishedBlokTitleProps, SourceBlokTitleProps> = true;
const _breadcrumbsProps: AssertExact<PublishedBreadcrumbsProps, SourceBreadcrumbsProps> = true;
const _editorProps: AssertEqual<PublishedBlokEditorProps, SourceBlokEditorProps> = true;
const _viewProps: AssertEqual<keyof PublishedBlokViewProps, keyof SourceBlokViewProps> = true;

// useBlocks block-creation surface — the published declarations must not drift
// from the source of truth in packages/react/src/blocks-snapshot.ts.
const _blockNode: AssertExact<PublishedBlockNode, SourceBlockNode> = true;
// CaretTarget is otherwise only reachable indirectly (InsertSpec.caret /
// convert options); assert it directly so a missing-optional drift on the caret
// shape itself is caught, not just on the fields that embed it.
const _caretTarget: AssertExact<PublishedCaretTarget, SourceCaretTarget> = true;
const _insertPosition: AssertEqual<PublishedInsertPosition, SourceInsertPosition> = true;
const _insertSpec: AssertExact<PublishedInsertSpec, SourceInsertSpec> = true;
const _treeInsertSpec: AssertExact<PublishedTreeInsertSpec, SourceTreeInsertSpec> = true;
const _moveTarget: AssertEqual<PublishedMoveTarget, SourceMoveTarget> = true;
const _useBlocksApi: AssertIdentical<PublishedUseBlocksApi, SourceUseBlocksApi> = true;

// Block-authoring surface (createReactBlock + portal host) — published
// declarations must not drift from the source of truth.
const _renderProps: AssertExact<
  PublishedReactBlockRenderProps<{ text: string }>,
  SourceReactBlockRenderProps<{ text: string }>
> = true;
const _blockSpec: AssertExact<PublishedCreateReactBlockSpec, SourceCreateReactBlockSpec> = true;
const _propSchema: AssertEqual<PublishedPropSchema, SourcePropSchema> = true;
const _propSchemaEntry: AssertExact<PublishedPropSchemaEntry, SourcePropSchemaEntry> = true;
const _portalEntry: AssertExact<PublishedBlockPortalEntry, SourceBlockPortalEntry> = true;
const _portalRegistry: AssertExact<PublishedBlockPortalRegistry, SourceBlockPortalRegistry> = true;
const _portalHostProps: AssertExact<PublishedBlockPortalHostProps, SourceBlockPortalHostProps> = true;

// Inline-tool-authoring surface (createReactInlineTool) — published
// declarations must not drift from the source of truth.
const _inlineToolRenderProps: AssertExact<
  PublishedReactInlineToolRenderProps<{ palette: string }>,
  SourceReactInlineToolRenderProps<{ palette: string }>
> = true;
const _inlineToolSpec: AssertExact<PublishedCreateReactInlineToolSpec, SourceCreateReactInlineToolSpec> = true;
