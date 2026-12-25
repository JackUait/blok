import type { Blok } from '@/types';
import { getHolder } from './holder-map';
import { getRegistry } from './registry-map';
import type { Accessor, Scope } from './runtime-contract';
import { solid } from './solid-runtime';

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
 * Put an editor in a container and draw its Solid blocks.
 * @param editor - a ready editor
 * @param container - the element to put it in
 * @param scope - gives its blocks their contexts
 * @param instance - what `useBlokInstance` gives inside a block
 * @returns the detach, or undefined for an editor `createBlok` did not make
 */
const attachEditor = (
  editor: Blok,
  container: HTMLElement,
  scope: Scope,
  instance: Accessor<Blok | null>
): (() => void) | undefined => {
  const holder = getHolder(editor);

  if (holder === undefined) {
    return undefined;
  }
  container.appendChild(holder);
  const detach = getRegistry(editor)?.attach(scope, instance);

  scrollToHash(editor);

  return (): void => {
    detach?.();
    // Another container may have taken the holder already.
    if (holder.parentElement === container) {
      holder.remove();
    }
  };
};

/**
 * The div an editor lives in. Call it in a component body: its blocks see the
 * contexts of that body.
 * @param instance - reads the editor
 * @param attributes - what goes on the div. Leave `ref` and `children` out: on Solid 1 a changed `children` wipes core's element.
 * @param on.element - gets the div
 * @param on.attached - gets each editor once it is in the div. Not an effect of its own: Solid 2 could run that one first.
 */
export const editorDiv = (
  instance: Accessor<Blok | null>,
  attributes: WeakKey,
  on: { element?(element: HTMLDivElement): void; attached?(editor: Blok): void } = {}
): unknown => {
  const scope = solid.scope();
  const box: { element?: HTMLDivElement } = {};
  // A parent that spreads its props tells about every prop when one changes.
  const editor = solid.memo(instance);
  const view = solid.div(attributes, (element) => {
    box.element = element;
    on.element?.(element);
  });

  solid.effect(editor, (ready) => {
    if (ready === null || box.element === undefined) {
      return undefined;
    }
    const detach = attachEditor(ready, box.element, scope, instance);

    on.attached?.(ready);

    return detach;
  });

  return view;
};
