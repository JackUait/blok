/**
 * Canonical left-to-right order of the built-in Inline Tools.
 *
 * The Inline Toolbar renders tools in this sequence no matter what order a
 * consumer registered them in or listed them in an `inlineToolbar` array —
 * that array picks WHICH tools appear, never where. Tools missing from this
 * list (any third-party Inline Tool) are appended after all built-ins in
 * registration order.
 *
 * Laid out as Notion's grid: color and emphasis on the first row, link and
 * technical marks on the second.
 *
 * Adding an Inline Tool to `allTools` in `src/full.ts` without placing it here
 * fails `test/unit/components/modules/tools.test.ts`.
 *
 * Ask AI is not listed: `Tools.sortInlineTools` puts it after every tool, as
 * the card's last row.
 */
export const INLINE_TOOL_ORDER: readonly string[] = [
  'convertTo',
  'marker',
  'bold',
  'italic',
  'underline',
  'clearFormat',
  'link',
  'strikethrough',
  'inlineCode',
  'equation',
  'supSub',
  // Opt-in. Last in the grid, so it takes the free cell beside ⋯.
  'annotation',
];

/**
 * The row over the keyboard of a phone: what a person uses most stands first,
 * the wide rows with words stand last. These are popover item names.
 */
const PHONE_FIRST: readonly string[] = ['marker', 'bold', 'italic', 'underline', 'strikethrough', 'link', 'inlineCode'];
const PHONE_LAST: readonly string[] = ['more', 'convert-to', 'askAi', 'askAiSkills'];

/**
 * @param name - the item's name, or undefined for an item without one
 * @returns its place in the phone's row; items with the same place keep their order
 */
export const phoneToolPlace = (name: string | undefined): number => {
  const first = PHONE_FIRST.indexOf(name ?? '');

  return first === -1 ? PHONE_FIRST.length + 1 + PHONE_LAST.indexOf(name ?? '') : first;
};

/**
 * Built-in tools the inline toolbar moves out of its grid into the ⋯ menu.
 * These are popover item names (what a tool's render() calls itself), not
 * tool names: Superscript & subscript renders as 'sup-sub'.
 */
export const INLINE_TOOL_MORE_MENU: readonly string[] = ['equation', 'sup-sub'];
