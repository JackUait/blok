import { mount, type Component } from 'svelte';
import type { Blok, BlokConfig, OutputData } from '@/types';
import AppSource from './App.svelte';
import DocumentsSource from './Documents.svelte';
import FeaturesSource from './Features.svelte';
import LeaveSource from './Leave.svelte';
import UndoHostSource from './UndoHost.svelte';

export { BoxTool, CountTool } from './undo-tools.js';

/** The page passes the tools in, so they come from the same core build as the editor. */
export interface StartProps {
  tools: BlokConfig['tools'];
  onEditor: (editor: Blok) => void;
}

export interface AppProps extends StartProps {
  /** Turn the page title on and place it with BlokTitle. */
  withTitle: boolean;
  /** Start with the blocks of tools.ts in the document. */
  withBlocks: boolean;
}

export interface UndoHostProps {
  data: OutputData;
  tools: BlokConfig['tools'];
  id?: string;
  testid?: string;
  onReady: (editor: Blok) => void;
  /** Hears each write of `bind:data`. Without it `data` is one-way. */
  onBound?: (data: OutputData | undefined) => void;
}

// ESLint and the root tsc see a `.svelte` import as untyped.
const App = AppSource as unknown as Component<AppProps>;
const Documents = DocumentsSource as unknown as Component<StartProps>;
const Features = FeaturesSource as unknown as Component<StartProps>;
const Leave = LeaveSource as unknown as Component<StartProps>;
const UndoHost = UndoHostSource as unknown as Component<UndoHostProps, { setReadOnly(state: boolean): void }>;

export const start = (target: HTMLElement, props: AppProps): void => {
  mount(App, { target, props });
};

/** Two documents and one editor, which `recreateKey` replaces. */
export const startDocuments = (target: HTMLElement, props: StartProps): void => {
  mount(Documents, { target, props });
};

/** A block with every hook a gesture reaches, and the props that change it live. */
export const startFeatures = (target: HTMLElement, props: StartProps): void => {
  mount(Features, { target, props });
};

/** An editor of `useBlok` in a div of the page's own. */
export const startHooks = (target: HTMLElement, props: StartProps): void => {
  mount(Leave, { target, props });
};

/** One editor for the undo specs in test/playwright/tests/undo-audit. */
export const startUndo = (target: HTMLElement, props: UndoHostProps): { setReadOnly(state: boolean): void } =>
  mount(UndoHost, { target, props });
