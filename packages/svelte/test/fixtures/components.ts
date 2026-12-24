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
import InstanceProbeSource from './InstanceProbe.svelte';
import LegacyHostSource from './LegacyHost.svelte';
import ReadyProbeSource from './ReadyProbe.svelte';
import RecreateHostSource from './RecreateHost.svelte';
import UseBlokHostSource from './UseBlokHost.svelte';

type NoExports = Record<string, never>;

export interface BindHostProps {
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
export const InstanceProbe = InstanceProbeSource as unknown as Component<Record<string, unknown>, NoExports>;
