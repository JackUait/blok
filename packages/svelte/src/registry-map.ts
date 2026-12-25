import type { BlockPortalRegistry } from './block-portal-registry.svelte.js';

/** The component registry of each editor. */
const registries = new WeakMap<WeakKey, BlockPortalRegistry>();

export function setRegistry(editor: WeakKey, registry: BlockPortalRegistry): void {
  registries.set(editor, registry);
}

export function getRegistry(editor: WeakKey): BlockPortalRegistry | undefined {
  return registries.get(editor);
}

export function removeRegistry(editor: WeakKey): void {
  registries.delete(editor);
}
