/**
 * The text node a character offset falls in, and the offset inside that node.
 * An offset between two nodes belongs to the first.
 * @param container - the element whose text the offset counts from
 * @param offset - characters from the start of that text
 * @returns null when the text is shorter
 */
export const textAtOffset = (container: HTMLElement, offset: number): { node: Text; offset: number } | null => {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
  const next = (): Text | null => walker.nextNode() as Text | null;
  const cursor = { node: next(), before: 0 };

  while (cursor.node !== null && cursor.before + cursor.node.length < offset) {
    cursor.before += cursor.node.length;
    cursor.node = next();
  }

  return cursor.node === null ? null : { node: cursor.node, offset: offset - cursor.before };
};
