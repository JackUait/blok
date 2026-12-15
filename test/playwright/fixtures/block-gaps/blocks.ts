import type { OutputBlockData } from '@/types';

/**
 * The block kinds Notion's gaps were measured for, in the keys the oracle uses.
 * TH is a toggle heading (level 2). COL is a column list with two columns.
 */
export type GapKind = 'P' | 'H1' | 'H2' | 'H3' | 'UL' | 'OL' | 'TD' | 'TG' | 'TH' | 'Q' | 'C' | 'CODE' | 'HR' | 'TBL' | 'IMG' | 'BM' | 'TOC' | 'PG' | 'COL';

/** Where the sequence is placed. */
export type GapContext = 'top' | 'toggle' | 'th' | 'callout' | 'quote' | 'column';

/**
 * A 4800 × 3203 gray PNG. Notion loaded its test photo at that size, and the
 * height of a top-level image depends on the ratio (see block-gaps.css).
 */
export const GAP_IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAEsAAAAyDAQMAAADQ5JH4AAAAA1BMVEWWoKrG4A+HAAAHYElEQVR42u3BMQEAAADCoPVPbQhfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOA1hPgABLAuK7AAAAABJRU5ErkJggg==';

/** The first text of a container. Its own children are the measured blocks. */
export const CONTAINER_TEXT = 'Container box';

/** Every block of the container itself has an id starting with this; no measured block's does. */
export const CONTAINER_ID = 'box';

type Block = OutputBlockData;

export const kindBlocks = (kind: GapKind, id: string, parent: string | undefined): Block[] => {
  const block = (type: string, data: Record<string, unknown>, content?: string[]): Block => ({
    id,
    type,
    data,
    ...(parent === undefined ? {} : { parent }),
    ...(content === undefined ? {} : { content }),
  });
  const child = (childId: string, text: string, childParent: string): Block => ({ id: childId, type: 'paragraph', data: { text }, parent: childParent });

  switch (kind) {
    case 'P': return [block('paragraph', { text: 'Plain paragraph text.' })];
    case 'H1': return [block('header', { text: 'Heading one', level: 1 })];
    case 'H2': return [block('header', { text: 'Heading two', level: 2 })];
    case 'H3': return [block('header', { text: 'Heading three', level: 3 })];
    case 'UL': return [block('list', { text: 'Bullet item', style: 'unordered' })];
    case 'OL': return [block('list', { text: 'Numbered item', style: 'ordered' })];
    case 'TD': return [block('list', { text: 'To-do item', style: 'checklist', checked: false })];
    case 'TG': return [block('toggle', { text: 'Toggle row', isOpen: false })];
    case 'TH': return [block('header', { text: 'Toggle heading', level: 2, isToggleable: true, isOpen: false })];
    case 'Q': return [block('quote', { text: 'Quote text', size: 'default' })];
    case 'C': return [block('callout', { emoji: '💡', textColor: null, backgroundColor: null }, [`${id}p`]), child(`${id}p`, 'Callout row', id)];
    case 'CODE': return [block('code', { code: 'code line', language: 'plain' })];
    case 'HR': return [block('divider', {})];
    // Narrow enough for a column: a wider table scrolls and Blok draws its scroll rail under it, which Notion has no counterpart for.
    case 'TBL': return [block('table', { withHeadings: true, withHeadingColumn: false, colWidths: [150, 150], content: [['A', 'B'], ['C', 'D']] })];
    case 'IMG': return [block('image', { url: GAP_IMAGE })];
    case 'BM': return [block('bookmark', { url: 'https://example.com', title: 'Example Domain', description: 'This domain is for use in documentation examples without needing permission.', domain: 'example.com' })];
    case 'TOC': return [block('table_of_contents', {})];
    // Notion's "page link" pages hold a link to page (alias), not a sub-page: its arrow sets the row's foot.
    case 'PG': return [block('page-link', { pageId: 'gap-lab' })];
    case 'COL': return [
      block('column_list', {}, [`${id}a`, `${id}b`]),
      { id: `${id}a`, type: 'column', data: {}, parent: id, content: [`${id}ap`] },
      { id: `${id}b`, type: 'column', data: {}, parent: id, content: [`${id}bp`] },
      child(`${id}ap`, 'Left column', `${id}a`),
      child(`${id}bp`, 'Right column', `${id}b`),
    ];
  }
};

/**
 * The sequence placed in a context: on the page, or as the children of one container.
 * Returns the blocks and the id whose children are the measured sequence (null on the page).
 */
export const buildGapDocument = (sequence: readonly GapKind[], context: GapContext): { blocks: Block[]; parentId: string | null } => {
  const box = CONTAINER_ID;
  // A column's blocks sit in its first column.
  const containerParent = context === 'column' ? `${box}a` : box;
  const parentId = context === 'top' ? null : containerParent;
  const ids: string[] = [];
  const children: Block[] = [];

  sequence.forEach((kind, index) => {
    const id = `${kind.toLowerCase()}-${index}`;

    ids.push(id);
    children.push(...kindBlocks(kind, id, parentId ?? undefined));
  });

  switch (context) {
    case 'top': return { blocks: children, parentId };
    case 'toggle': return { blocks: [{ id: box, type: 'toggle', data: { text: CONTAINER_TEXT, isOpen: true }, content: ids }, ...children], parentId };
    case 'th': return { blocks: [{ id: box, type: 'header', data: { text: CONTAINER_TEXT, level: 2, isToggleable: true, isOpen: true }, content: ids }, ...children], parentId };
    case 'quote': return { blocks: [{ id: box, type: 'quote', data: { text: CONTAINER_TEXT, size: 'default' }, content: ids }, ...children], parentId };
    case 'callout': return {
      blocks: [
        { id: box, type: 'callout', data: { emoji: '💡', textColor: null, backgroundColor: null }, content: [`${box}title`, ...ids] },
        { id: `${box}title`, type: 'paragraph', data: { text: CONTAINER_TEXT }, parent: box },
        ...children,
      ],
      parentId,
    };
    case 'column': return {
      blocks: [
        { id: box, type: 'column_list', data: {}, content: [`${box}a`, `${box}b`] },
        { id: `${box}a`, type: 'column', data: {}, parent: box, content: ids },
        { id: `${box}b`, type: 'column', data: {}, parent: box, content: [`${box}bp`] },
        { id: `${box}bp`, type: 'paragraph', data: { text: CONTAINER_TEXT }, parent: `${box}b` },
        ...children,
      ],
      parentId,
    };
  }
};
