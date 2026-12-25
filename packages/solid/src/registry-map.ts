import type { BlockRegistry } from './block-registry';

/** The component registry of each editor. */
const registries = new WeakMap<WeakKey, BlockRegistry>();

export function setRegistry(editor: WeakKey, registry: BlockRegistry): void {
  registries.set(editor, registry);
}

export function getRegistry(editor: WeakKey): BlockRegistry | undefined {
  return registries.get(editor);
}

export function removeRegistry(editor: WeakKey): void {
  registries.delete(editor);
}
