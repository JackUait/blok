import { untrack } from 'svelte';
import type { Blok } from '@/types';
import { getHolder } from './holder-map.js';
import { getRegistry } from './registry-map.js';

/** Editors whose URL hash scroll is done, so showing one again does not jump. */
const scrolled = new WeakSet();

const decodeHash = (raw: string): string => {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

/**
 * Core looks for the URL hash target while the holder is still outside the
 * document, so it finds none. Scroll once the holder is in.
 */
const scrollToHash = (editor: Blok): void => {
  const raw = window.location.hash.slice(1);

  if (scrolled.has(editor)) {
    return;
  }
  scrolled.add(editor);

  if (raw !== '') {
    editor.blocks.scrollToBlock?.(decodeHash(raw));
  }
};

/**
 * Put an editor in a container and mount its Svelte blocks.
 * @param editor - a ready editor
 * @param container - the element to put it in
 * @param context - the contexts its blocks see
 * @returns the detach, or undefined for an editor `useBlok` did not create
 */
export const attachEditor = (
  editor: Blok,
  container: HTMLElement,
  context: Map<unknown, unknown>
): (() => void) | undefined =>
  untrack(() => {
    const holder = getHolder(editor);

    if (holder === undefined) {
      return undefined;
    }
    container.appendChild(holder);
    const detach = getRegistry(editor)?.attach(context);

    scrollToHash(editor);

    return (): void => {
      detach?.();
      // Another container may have taken the holder already.
      if (holder.parentElement === container) {
        holder.remove();
      }
    };
  });
