import { getContext } from 'svelte';
import type { Blok } from '@/types';
import { BLOK_INSTANCE } from './keys.js';

const NO_EDITOR: { readonly current: Blok | null } = Object.freeze({ current: null });

/**
 * The editor this component is inside. In a Svelte block that is the block's own
 * editor, so `useBlocks(() => instance.current)` follows its child tree. `current`
 * is null before the editor is ready, and always null outside an editor. Call it
 * during component init.
 */
export function useBlokInstance(): { readonly current: Blok | null } {
  return getContext<{ readonly current: Blok | null } | undefined>(BLOK_INSTANCE) ?? NO_EDITOR;
}
