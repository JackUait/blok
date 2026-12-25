/**
 * Every component the tests mount, with its type. ESLint and the root `tsc` see
 * a `.svelte` import as untyped, so a test takes components from here.
 */
import type { Component } from 'svelte';
import type { Blok, OutputData } from '@/types';
import BlokContentSource from '../../src/BlokContent.svelte';
import BlokEditorSource from '../../src/BlokEditor.svelte';
import BlokTitleSource from '../../src/BlokTitle.svelte';
import BlokViewSource from '../../src/BlokView.svelte';
import BreadcrumbsSource from '../../src/Breadcrumbs.svelte';
import BlockChildrenSource from '../../src/BlockChildren.svelte';
import type { BlockChildrenProps, SvelteBlockRenderProps, SvelteBlockViewProps } from '../../src/block-types.js';
import type { SvelteInlineToolRenderProps } from '../../src/inline-tool.js';
import type { UseBlocksApi } from '@bloklabs/core/adapters';
import type {
  BlokContentProps,
  BlokEditorExports,
  BlokEditorProps,
  BlokTitleProps,
  BlokViewProps,
  BreadcrumbsProps,
  UseBlokConfig,
} from '../../src/types.js';
import BindHostSource from './BindHost.svelte';
import BlocksProbeSource from './BlocksProbe.svelte';
import ContainerBlockSource from './ContainerBlock.svelte';
import CounterBlockSource from './CounterBlock.svelte';
import InlineIconSource from './InlineIcon.svelte';
import InlineNestedSource from './InlineNested.svelte';
import InstanceProbeSource from './InstanceProbe.svelte';
import LegacyHostSource from './LegacyHost.svelte';
import ListBlockSource from './ListBlock.svelte';
import EffectHostSource from './EffectHost.svelte';
import NoteHostSource from './NoteHost.svelte';
import ProvidedEditorSource from './ProvidedEditor.svelte';
import ReadyProbeSource from './ReadyProbe.svelte';
import RecreateHostSource from './RecreateHost.svelte';
import ThrowOnDestroySource from './ThrowOnDestroy.svelte';
import ToolIconSource from './ToolIcon.svelte';
import ToolTitleSource from './ToolTitle.svelte';
import TwoEditorsSource from './TwoEditors.svelte';
import UseBlokHostSource from './UseBlokHost.svelte';
import ViewBlockSource from './ViewBlock.svelte';

type NoExports = Record<string, never>;

export interface BindHostProps {
  idFromSave?: boolean;
  docs: Record<string, OutputData>;
  variant: 'one' | 'deep' | 'map' | 'one-way';
  swap?: 'recreate' | 'key' | 'none';
  tools?: BlokEditorProps['tools'];
  onSave?: (id: string, data: OutputData) => void;
  onReady?: (sameAsRef: boolean) => void;
}

export interface BindHostExports {
  editor(): BlokEditorExports | undefined;
  read(): { docs: Record<string, OutputData>; doc: OutputData; deep: OutputData };
  switchTo(id: string): void;
  bump(): void;
  setDoc(next: OutputData): void;
  editDeep(change: (target: OutputData) => void): void;
  show(value: boolean): void;
}

export interface UseBlokHostProps {
  config: UseBlokConfig;
  recreateKey?: unknown;
  defaults?: Partial<UseBlokConfig>;
  shown?: boolean;
  mode?: 'content' | 'attach';
  theme?: string;
}

export interface BlocksProbeProps {
  editor: Blok | null;
  parent?: string | null;
  within?: string | null;
  onEvaluate?: () => void;
}

export interface ProvidedEditorProps extends BlokEditorProps {
  defaults: Partial<UseBlokConfig>;
}

export interface NoteHostProps {
  first: { doc: OutputData };
  onSave: (data: OutputData) => void;
}

export interface TwoEditorsProps {
  tools: BlokEditorProps['tools'];
  first: OutputData;
  second: OutputData;
  showFirst?: boolean;
}

export interface TwoEditorsExports {
  editors(): (BlokEditorExports | undefined)[];
}

export interface EffectHostProps extends BlokEditorProps {
  write: ((blocks: UseBlocksApi) => void) | null;
}

export interface EffectHostExports {
  editor(): BlokEditorExports | undefined;
}

export interface ReadyProbeProps {
  scoped: boolean;
  settleOn?: 'ready' | 'rendered';
  resolved?: boolean;
}

export interface LegacyHostProps {
  doc: OutputData;
  theme?: UseBlokConfig['theme'];
}

export const BlokContent = BlokContentSource as unknown as Component<BlokContentProps, NoExports>;
export const BlokEditor = BlokEditorSource as unknown as Component<BlokEditorProps, BlokEditorExports>;
export const BlokTitle = BlokTitleSource as unknown as Component<BlokTitleProps, NoExports>;
export const BlokView = BlokViewSource as unknown as Component<BlokViewProps, NoExports>;
export const Breadcrumbs = BreadcrumbsSource as unknown as Component<BreadcrumbsProps, NoExports>;
export const BindHost = BindHostSource as unknown as Component<BindHostProps, BindHostExports>;
export const UseBlokHost = UseBlokHostSource as unknown as Component<UseBlokHostProps, { current(): Blok | null }>;
export const BlocksProbe = BlocksProbeSource as unknown as Component<BlocksProbeProps, { blocks(): UseBlocksApi }>;
export const ReadyProbe = ReadyProbeSource as unknown as Component<ReadyProbeProps, { isReady(): boolean }>;
export const RecreateHost = RecreateHostSource as unknown as Component<{ recreateKey: number }, { count(): number }>;
export const LegacyHost = LegacyHostSource as unknown as Component<LegacyHostProps, NoExports>;
export const EffectHost = EffectHostSource as unknown as Component<EffectHostProps, EffectHostExports>;
export const NoteHost = NoteHostSource as unknown as Component<NoteHostProps, { close(): void }>;
export const ProvidedEditor = ProvidedEditorSource as unknown as Component<ProvidedEditorProps, NoExports>;
export const TwoEditors = TwoEditorsSource as unknown as Component<TwoEditorsProps, TwoEditorsExports>;
export const ThrowOnDestroy = ThrowOnDestroySource as unknown as Component<Record<string, unknown>, NoExports>;
export const InstanceProbe = InstanceProbeSource as unknown as Component<Record<string, unknown>, NoExports>;

export type CounterData = { count: number; label: string };
export type ContainerData = { open: boolean; mark: string };
export type ListData = { rows: { name: string }[] };

export const BlockChildren = BlockChildrenSource as unknown as Component<BlockChildrenProps, NoExports>;
export const CounterBlock = CounterBlockSource as unknown as Component<SvelteBlockRenderProps<CounterData>>;
export const ContainerBlock = ContainerBlockSource as unknown as Component<SvelteBlockRenderProps<ContainerData>>;
export const ListBlock = ListBlockSource as unknown as Component<SvelteBlockRenderProps<ListData>>;
export const ViewBlock = ViewBlockSource as unknown as Component<SvelteBlockViewProps<CounterData>>;
export const ToolIcon = ToolIconSource as unknown as Component;
export const ToolTitle = ToolTitleSource as unknown as Component;
export const InlineIcon = InlineIconSource as unknown as Component<SvelteInlineToolRenderProps>;
export const InlineNested = InlineNestedSource as unknown as Component;
