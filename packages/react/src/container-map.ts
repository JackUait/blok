/**
 * The element `BlokContent` put each editor's holder into. Weak, so it holds
 * no editor alive.
 */
const containers = new WeakMap<WeakKey, HTMLElement>();

export function setContainer(editor: WeakKey, container: HTMLElement): void {
  containers.set(editor, container);
}

export function getContainer(editor: WeakKey): HTMLElement | undefined {
  return containers.get(editor);
}
