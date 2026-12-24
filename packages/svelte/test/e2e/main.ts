import { mount } from 'svelte';
import type { Blok, BlokConfig } from '@/types';
import App from './App.svelte';

export interface AppProps {
  tools: BlokConfig['tools'];
  /** Turn the page title on and place it with BlokTitle. */
  withTitle: boolean;
  /** Start with the blocks of tools.ts in the document. */
  withBlocks: boolean;
  onEditor: (editor: Blok) => void;
}

/** The page passes the tools in, so they come from the same core build as the editor. */
export const start = (target: HTMLElement, props: AppProps): void => {
  mount(App, { target, props });
};
