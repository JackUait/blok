/** The element each editor was built in. Weak, so a dead editor is not kept. */
const holders = new WeakMap<WeakKey, HTMLDivElement>();

export function setHolder(editor: WeakKey, holder: HTMLDivElement): void {
  holders.set(editor, holder);
}

export function getHolder(editor: WeakKey): HTMLDivElement | undefined {
  return holders.get(editor);
}

export function removeHolder(editor: WeakKey): void {
  holders.delete(editor);
}
