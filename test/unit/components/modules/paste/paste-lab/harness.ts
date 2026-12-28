/**
 * Paste lab oracle in jsdom: paste a captured clipboard into Blok and compare
 * the saved result with Blok's own save of the case's `expected` tree.
 *
 * A port of the lab harness (`paste-lab/harness/lib/tree.mjs` and `page.html`).
 * Keep the normalizer and invariants in step with it, or jsdom and Chromium
 * verdicts drift apart.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';

import Blok from '../../../../../../src/blok';
import * as Tools from '../../../../../../src/tools';
import { loadPasteEngine } from '../../../../helpers/paste-engine';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = Record<string, unknown>;

export interface PasteLabCase {
  id: string;
  copyMode: string;
  flavors: Record<string, string>;
  expected: unknown[];
  causes?: string[];
  skipped?: string;
}

export interface TreeNode {
  type: string;
  data: Obj;
  children?: TreeNode[];
  missingChildren?: string[];
  [key: string]: unknown;
}

export interface Diff {
  path: string;
  expected: unknown;
  actual: unknown;
}

export interface InvariantFailure {
  rule: string;
  at: string;
  detail: string;
}

interface FlatBlock {
  id: string;
  type: string;
  data: Obj;
  parent?: string;
  content?: string[];
  [key: string]: unknown;
}

const isObj = (value: unknown): value is Obj => typeof value === 'object' && value !== null && !Array.isArray(value);

const clone = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)) as T);

// ---------- expected tree -> flat hierarchical blocks ----------

/**
 * The case's `expected` tree as flat blocks with parent/content. A string table
 * cell becomes a paragraph child: a string cell makes the loader read the whole
 * document as legacy.
 */
export const treeToBlocks = (nodes: unknown[], prefix = 'x'): FlatBlock[] => {
  const out: FlatBlock[] = [];
  let n = 0;

  const add = (node: unknown, parent: string | undefined): string => {
    const tool = isObj(node) ? (node.tool ?? node.type) : undefined;

    if (!isObj(node) || typeof tool !== 'string') {
      throw new Error(`expected node has no tool: ${JSON.stringify(node).slice(0, 120)}`);
    }
    n += 1;
    const id = `${prefix}${n}`;
    const block: FlatBlock = { id, type: tool, data: isObj(node.data) ? clone(node.data) : {} };

    if (node.tunes !== undefined) {
      block.tunes = clone(node.tunes);
    }
    if (node.indent !== undefined) {
      block.indent = node.indent;
    }
    if (parent !== undefined) {
      block.parent = parent;
    }
    out.push(block);
    const content: string[] = [];

    if (block.type === 'table' && Array.isArray(block.data.content)) {
      block.data.content = block.data.content.map((row: unknown) => (Array.isArray(row) ? row : []).map((cell: unknown) => {
        const meta: Obj = isObj(cell) ? { ...cell } : {};
        const kids = cellKids(cell);

        if (kids === null) {
          return cell;
        }
        delete meta.children;
        delete meta.text;
        const ids = kids.map((kid) => add(kid, id));

        meta.blocks = ids;
        content.push(...ids);

        return meta;
      }));
    }

    (Array.isArray(node.children) ? node.children : []).forEach((child) => content.push(add(child, id)));
    if (content.length > 0) {
      block.content = content;
    }

    return id;
  };

  nodes.forEach((node) => add(node, undefined));

  return out;
};

const cellKids = (cell: unknown): unknown[] | null => {
  if (typeof cell === 'string') {
    return [{ tool: 'paragraph', data: { text: cell } }];
  }
  if (!isObj(cell)) {
    return null;
  }
  if (Array.isArray(cell.children)) {
    return cell.children as unknown[];
  }
  if (typeof cell.text === 'string' && !Array.isArray(cell.blocks)) {
    return [{ tool: 'paragraph', data: { text: cell.text } }];
  }

  return null;
};

// ---------- flat saved blocks -> normalized tree ----------

// Edit metadata: differs on every run.
const STRIP_KEYS = new Set(['id', 'lastEditedAt', 'lastEditedBy', 'lastEditedWith', 'createdAt', 'createdBy', 'createdWith']);
// Layout only: they differ by the width of the container.
const STRIP_DATA_KEYS = new Set(['initialColWidth', 'colWidths']);
const STRIP_CELL_KEYS = new Set(['id', 'rowId', 'blocks']);
// Read from the loaded file, so they differ by how far the media loaded.
const MEASURED_MEDIA_KEYS = ['naturalWidth', 'naturalHeight', 'aspectRatio', 'duration', 'peaks', 'motion'];
const MEDIA_TYPES = new Set(['image', 'video', 'audio']);

const isRichText = (value: unknown): value is Obj[] =>
  Array.isArray(value) && value.length > 0 && value.every((segment) => isObj(segment) && ('text' in segment || 'embed' in segment));

const canon = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(canon);
  }
  if (!isObj(value)) {
    return value;
  }
  const out: Obj = {};

  Object.keys(value).sort().forEach((key) => {
    if (value[key] !== null && value[key] !== undefined) {
      out[key] = canon(value[key]);
    }
  });

  return out;
};

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Canonical mark order, no empty runs, equal neighbours merged, whitespace runs collapsed. */
const normalizeRichText = (segments: Obj[]): Obj[] => {
  const out: Obj[] = [];

  segments.forEach((raw) => {
    const segment = canon(raw) as Obj;

    if (isObj(segment.marks) && Object.keys(segment.marks).length === 0) {
      delete segment.marks;
    }
    if (typeof segment.text === 'string') {
      segment.text = segment.text.replace(/[ \t ]+/g, ' ');
      if (segment.text === '') {
        return;
      }
      const prev = out[out.length - 1];

      if (prev !== undefined && typeof prev.text === 'string' && sameJson(prev.marks ?? null, segment.marks ?? null)) {
        prev.text = `${prev.text}${segment.text}`.replace(/ +/g, ' ');

        return;
      }
    }
    out.push(segment);
  });

  return out;
};

const normalizeData = (data: unknown): Obj => {
  const out: Obj = {};
  const source = isObj(data) ? data : {};

  Object.keys(source).sort().forEach((key) => {
    const value = source[key];

    if (value === null || value === undefined || STRIP_DATA_KEYS.has(key)) {
      return;
    }
    out[key] = isRichText(value) ? normalizeRichText(value) : canon(value);
  });

  return out;
};

const isEmptyParagraph = (node: TreeNode | undefined): boolean => {
  if (node === undefined || node.type !== 'paragraph' || (node.children?.length ?? 0) > 0) {
    return false;
  }
  const text = node.data.text;

  return text === undefined || text === '' || (Array.isArray(text) && text.length === 0);
};

/** One leading empty paragraph is the paste seed: a paste after it equals Blok to Blok. */
export const dropLeadingEmpty = (nodes: TreeNode[]): TreeNode[] =>
  nodes.length > 1 && isEmptyParagraph(nodes[0]) ? nodes.slice(1) : nodes;

export const blocksToTree = (blocks: FlatBlock[]): TreeNode[] => {
  const byId = new Map(blocks.map((block) => [block.id, block]));
  const used = new Set<string>();

  const build = (block: FlatBlock): TreeNode => {
    used.add(block.id);
    const node: TreeNode = { type: block.type, data: normalizeData(block.data) };

    if (MEDIA_TYPES.has(block.type)) {
      node.data = Object.fromEntries(Object.entries(node.data).filter(([key]) => !MEASURED_MEDIA_KEYS.includes(key)));
    }
    Object.keys(block).forEach((key) => {
      if (['type', 'data', 'parent', 'content'].includes(key) || STRIP_KEYS.has(key)) {
        return;
      }
      if (block[key] === null || block[key] === undefined || (key === 'indent' && block[key] === 0)) {
        return;
      }
      node[key] = canon(block[key]);
    });
    let childIds = Array.isArray(block.content)
      ? block.content
      : blocks.filter((other) => other.parent === block.id).map((other) => other.id);
    const missing = childIds.filter((id) => !byId.has(id));

    if (missing.length > 0) {
      node.missingChildren = missing;
    }

    if (block.type === 'table' && Array.isArray(block.data?.content)) {
      const inCells = new Set<string>();

      node.data.content = block.data.content.map((row: unknown) => (Array.isArray(row) ? row : []).map((cell: unknown) => {
        if (!isObj(cell)) {
          return cell;
        }
        const out: Obj = {};

        Object.keys(cell).sort().forEach((key) => {
          if (!STRIP_CELL_KEYS.has(key) && cell[key] !== null && cell[key] !== undefined) {
            out[key] = canon(cell[key]);
          }
        });
        const cellBlocks = Array.isArray(cell.blocks) ? cell.blocks.filter((id): id is string => typeof id === 'string') : [];

        out.children = cellBlocks.map((id) => {
          inCells.add(id);
          const child = byId.get(id);

          return child !== undefined ? build(child) : { type: '?missing', data: {}, id };
        });

        return out;
      }));
      childIds = childIds.filter((id) => !inCells.has(id));
    }

    const kids = childIds
      .filter((id) => byId.has(id) && !used.has(id))
      .map((id) => build(byId.get(id) as FlatBlock));

    if (kids.length > 0) {
      node.children = kids;
    }

    return node;
  };

  const roots = blocks.filter((block) => block.parent === undefined || !byId.has(block.parent)).map(build);
  const orphans = blocks.filter((block) => !used.has(block.id)).map(build);

  return orphans.length > 0 ? [...roots, { type: '?orphans', data: {}, children: orphans }] : roots;
};

// ---------- diff ----------

const show = (value: unknown): string => (value === undefined ? '(absent)' : JSON.stringify(value));

const fill = (nodes: TreeNode[]): TreeNode[] => nodes.map((node) => ({ ...node, children: fill(node.children ?? []) }));

/** Paths where two normalized trees differ. Children lists: [] and absent are the same. */
export const diffTrees = (expected: TreeNode[], actual: TreeNode[]): Diff[] => {
  const diffs: Diff[] = [];

  const walk = (e: unknown, a: unknown, path: string): void => {
    if (isRichText(e) || isRichText(a)) {
      if (!sameJson(e, a)) {
        diffs.push({ path, expected: e ?? '(absent)', actual: a ?? '(absent)' });
      }

      return;
    }
    if (Array.isArray(e) && Array.isArray(a)) {
      if (e.length !== a.length) {
        diffs.push({ path: `${path}.length`, expected: e.length, actual: a.length });
      }
      for (let i = 0; i < Math.max(e.length, a.length); i += 1) {
        walkItem(e, a, i, `${path}[${i}]`);
      }

      return;
    }
    if (isObj(e) && isObj(a)) {
      new Set([...Object.keys(e), ...Object.keys(a)]).forEach((key) => walk(e[key], a[key], `${path}.${key}`));

      return;
    }
    if (!sameJson(e, a)) {
      diffs.push({ path, expected: show(e).slice(0, 300), actual: show(a).slice(0, 300) });
    }
  };

  const walkItem = (e: unknown[], a: unknown[], i: number, path: string): void => {
    if (i >= e.length) {
      diffs.push({ path, expected: '(absent)', actual: show(a[i]).slice(0, 300) });
    } else if (i >= a.length) {
      diffs.push({ path, expected: show(e[i]).slice(0, 300), actual: '(absent)' });
    } else {
      walk(e[i], a[i], path);
    }
  };

  walk(fill(expected), fill(actual), '$');

  return diffs;
};

// ---------- invariants ----------

const GRAY = /gray|grey|^#?([0-9a-f]{2})\1\1$|^rgba?\(\s*(\d+),\s*\2,\s*\2/i;
const STRAY = /<span\b|\bstyle\s*=/i;
// USER RULE: a pasted color is a preset name or a preset color token, never a literal.
const COLOR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i;
// Q13c: a table cell keeps Blok's own picker format. Same list as the lab harness.
const PICKER_HEXES = new Set([
  '#787774', '#f1f1ef', '#9f6b53', '#f4eeee', '#d9730d', '#fbecdd', '#cb9b00', '#fbf3db', '#448361', '#edf3ec',
  '#337ea9', '#e7f3f8', '#9065b0', '#f6f3f9', '#c14c8a', '#f9f0f5', '#d44c47', '#fdebec',
  '#9b9b9b', '#2f2f2f', '#c59177', '#452a1c', '#dc8c47', '#4d2f14', '#d4ab49', '#544012', '#5db184', '#1e432f',
  '#5c9fcc', '#123a54', '#a67dca', '#341d49', '#d45e99', '#4b1b33', '#dd5e5a', '#4e1a18',
]);
const COLOR_KEY = /color|background/i;
const STYLE_ATTR = /\bstyle\s*=\s*"([^"]*)"|\bstyle\s*=\s*'([^']*)'/gi;

const cellsOf = (node: TreeNode): Obj[][] =>
  node.type === 'table' && Array.isArray(node.data.content)
    ? node.data.content.map((row: unknown) => (Array.isArray(row) ? row.filter(isObj) : []))
    : [];

const walkNodes = (nodes: TreeNode[], fn: (node: TreeNode, path: string) => void, path = '$'): void => {
  nodes.forEach((node, index) => {
    const at = `${path}[${index}]`;

    fn(node, at);
    cellsOf(node).forEach((row, r) => row.forEach((cell, c) => {
      walkNodes(Array.isArray(cell.children) ? cell.children as TreeNode[] : [], fn, `${at}.cell[${r},${c}]`);
    }));
    walkNodes(node.children ?? [], fn, `${at}.children`);
  });
};

const grayBackgrounds = (tree: TreeNode[]): string[] => {
  const hits: string[] = [];

  walkNodes(tree, (node, at) => {
    Object.entries(node.data).forEach(([key, value]) => {
      if (/background/i.test(key) && typeof value === 'string' && GRAY.test(value)) {
        hits.push(`${at}.data.${key}=${value}`);
      }
      if (isRichText(value)) {
        value.forEach((segment, i) => {
          const background = isObj(segment.marks) ? segment.marks.background : undefined;

          if (typeof background === 'string' && GRAY.test(background)) {
            hits.push(`${at}.data.${key}[${i}] background=${background}`);
          }
        });
      }
    });
    cellsOf(node).flat().forEach((cell, i) => {
      if (typeof cell.color === 'string' && GRAY.test(cell.color)) {
        hits.push(`${at}.cell#${i}.color=${cell.color}`);
      }
    });
  });

  return hits;
};

const colorLiterals = (tree: TreeNode[]): InvariantFailure[] => {
  const hits: InvariantFailure[] = [];
  const styleHits = (html: string, at: string): void => {
    for (const match of html.matchAll(STYLE_ATTR)) {
      const style = match[1] ?? match[2] ?? '';

      if (COLOR_LITERAL.test(style)) {
        hits.push({ rule: 'no-color-literal', at, detail: style.slice(0, 120) });
      }
    }
  };

  walkNodes(tree, (node, at) => {
    Object.entries(node.data).forEach(([key, value]) => {
      if (isRichText(value)) {
        value.forEach((segment, i) => {
          Object.entries(isObj(segment.marks) ? segment.marks : {}).forEach(([markKey, markValue]) => {
            const text = typeof markValue === 'string' ? markValue : JSON.stringify(markValue);

            if (COLOR_KEY.test(markKey) && COLOR_LITERAL.test(text)) {
              hits.push({ rule: 'no-color-literal', at: `${at}.data.${key}[${i}].marks.${markKey}`, detail: text.slice(0, 120) });
            }
          });
          const embedHtml = isObj(segment.embed) ? segment.embed.html : undefined;

          if (typeof embedHtml === 'string') {
            styleHits(embedHtml, `${at}.data.${key}[${i}].embed.html`);
          }
        });
      } else if (typeof value === 'string' && key !== 'code') {
        if (COLOR_KEY.test(key) && COLOR_LITERAL.test(value)) {
          hits.push({ rule: 'no-color-literal', at: `${at}.data.${key}`, detail: value.slice(0, 120) });
        }
        styleHits(value, `${at}.data.${key}`);
      }
    });
    cellsOf(node).forEach((row, r) => row.forEach((cell, c) => {
      ['color', 'textColor'].forEach((cellKey) => {
        const value = cell[cellKey];

        if (typeof value === 'string' && COLOR_LITERAL.test(value) && !PICKER_HEXES.has(value.toLowerCase())) {
          hits.push({ rule: 'no-color-literal', at: `${at}.cell[${r},${c}].${cellKey}`, detail: value });
        }
      });
    }));
  });

  return hits;
};

/** The lab's invariants on a pasted tree (container rules stay in the Chromium lab). */
export const checkInvariants = (actualTree: TreeNode[], nativeTree: TreeNode[]): InvariantFailure[] => {
  const fails: InvariantFailure[] = [];

  walkNodes(actualTree, (node, at) => {
    Object.entries(node.data).forEach(([key, value]) => {
      if (isRichText(value)) {
        value.forEach((segment, i) => {
          if (typeof segment.text === 'string' && STRAY.test(segment.text)) {
            fails.push({ rule: 'no-stray-span-or-style', at: `${at}.data.${key}[${i}]`, detail: segment.text.slice(0, 120) });
          }
          const embedHtml = isObj(segment.embed) ? segment.embed.html : undefined;

          if (typeof embedHtml === 'string' && STRAY.test(embedHtml)) {
            fails.push({ rule: 'no-stray-span-or-style', at: `${at}.data.${key}[${i}].embed.html`, detail: embedHtml.slice(0, 120) });
          }
          Object.keys(isObj(segment.marks) ? segment.marks : {}).forEach((markKey) => {
            if (/^tag:span$/i.test(markKey)) {
              fails.push({ rule: 'no-stray-span-or-style', at: `${at}.data.${key}[${i}].marks`, detail: markKey });
            }
          });
        });
      } else if (typeof value === 'string' && STRAY.test(value) && key !== 'code') {
        fails.push({ rule: 'no-stray-span-or-style', at: `${at}.data.${key}`, detail: value.slice(0, 120) });
      }
    });
    if (node.type === 'callout') {
      ['text', 'title'].forEach((key) => {
        const value = node.data[key];

        if ((typeof value === 'string' && value.trim() !== '') || (Array.isArray(value) && value.length > 0)) {
          fails.push({ rule: 'callout-body-is-child-paragraph', at: `${at}.data.${key}`, detail: JSON.stringify(value).slice(0, 120) });
        }
      });
    }
    if (node.type === 'toggleList' || (node.type === 'list' && Array.isArray(node.data.items)) || (node.type === 'callout' && node.data.body !== undefined)) {
      fails.push({ rule: 'no-legacy-shape', at, detail: node.type });
    }
    if (node.type.startsWith('?')) {
      fails.push({ rule: 'tree-integrity', at, detail: node.type });
    }
    if (node.missingChildren !== undefined) {
      fails.push({ rule: 'tree-integrity', at, detail: `missing children ${node.missingChildren.join(',')}` });
    }
  });
  fails.push(...colorLiterals(actualTree));
  const grayActual = grayBackgrounds(actualTree);

  if (grayActual.length > grayBackgrounds(nativeTree).length) {
    fails.push({ rule: 'no-spurious-gray-background', at: '$', detail: grayActual.join('; ') });
  }

  return fails;
};

// ---------- editors ----------

// The lab page's host: it knows one page, so a mention of it stays linked.
const HOST_PAGES: Record<string, { title: string }> = { 'page-roadmap': { title: 'Roadmap' } };
const HOST_PAGE_URL = /^https:\/\/app\.example\.com\/pages\/([\w-]+)$/;
const pageConfig = {
  search: (): Promise<never[]> => Promise.resolve([]),
  resolve: (id: string): { title: string } | null => HOST_PAGES[id] ?? null,
  href: (id: string): string => `#${id}`,
  pageIdFromHref: (href: string): string | null => HOST_PAGE_URL.exec(href)?.[1] ?? null,
  open: (): void => undefined,
};

/** The lab page's tool set (`harness/page.html`). */
export const LAB_TOOLS = {
  paragraph: { class: Tools.Paragraph, config: { preserveBlank: true } },
  header: Tools.Header,
  list: Tools.List,
  table: Tools.Table,
  toggle: Tools.Toggle,
  callout: Tools.Callout,
  database: Tools.Database,
  'database-row': Tools.DatabaseRow,
  'database-comment': Tools.DatabaseComment,
  quote: Tools.Quote,
  code: Tools.Code,
  image: Tools.Image,
  video: Tools.Video,
  audio: Tools.Audio,
  file: Tools.File,
  divider: Tools.Divider,
  spacer: Tools.Spacer,
  table_of_contents: Tools.TableOfContents,
  column_list: Tools.ColumnList,
  column: Tools.Column,
  tabs: Tools.TabsTool,
  tab: Tools.TabTool,
  embed: Tools.Embed,
  // Port 1 is closed: unfurl fails fast and the same way in both editors.
  bookmark: { class: Tools.Bookmark, config: { endpoint: 'http://127.0.0.1:1/__unfurl' } },
  page: { class: Tools.Page, config: pageConfig },
  'page-link': { class: Tools.PageLink, config: pageConfig },
  breadcrumb: { class: Tools.Breadcrumb, config: pageConfig },
  bold: Tools.Bold,
  italic: Tools.Italic,
  link: Tools.Link,
  marker: Tools.Marker,
  underline: Tools.Underline,
  strikethrough: Tools.Strikethrough,
  inlineCode: Tools.InlineCode,
  equation: Tools.Equation,
  supSub: Tools.SupSub,
};

interface LabEditor {
  isReady: Promise<unknown>;
  save: () => Promise<{ blocks: FlatBlock[] }>;
  destroy: () => void;
}

const settle = (ms = 0): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const boot = async (blocks: FlatBlock[], hierarchical: boolean): Promise<{ editor: LabEditor; holder: HTMLElement }> => {
  localStorage.clear();
  sessionStorage.clear();
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const config = { holder, tools: LAB_TOOLS, data: { blocks }, ...(hierarchical ? { dataModel: 'hierarchical' } : {}) };
  const editor = new Blok(config as ConstructorParameters<typeof Blok>[0]) as unknown as LabEditor;

  await editor.isReady;
  await settle();

  return { editor, holder };
};

/** Two equal saves 25ms apart, after at least four rounds (the measured "warm slow" rule). */
const stableSave = async (editor: LabEditor): Promise<FlatBlock[]> => {
  let prev = JSON.stringify((await editor.save()).blocks);

  for (let round = 0; round < 40; round += 1) {
    await settle(25);
    const cur = JSON.stringify((await editor.save()).blocks);

    if (cur === prev && round > 2) {
      return JSON.parse(cur) as FlatBlock[];
    }
    prev = cur;
  }

  return (await editor.save()).blocks;
};

const SEED = 'seed';

/** Blok's own save of the expected tree. */
export const nativeTree = async (expected: unknown[]): Promise<TreeNode[]> => {
  const { editor, holder } = await boot(treeToBlocks(expected, 'n'), true);

  try {
    return dropLeadingEmpty(blocksToTree(await stableSave(editor)));
  } finally {
    editor.destroy();
    holder.remove();
  }
};

interface Pasted {
  tree: TreeNode[];
  blocks: FlatBlock[];
  changed: boolean;
  idsBefore: string;
  idsAfter: string;
}

/** Pastes every flavor into one empty paragraph and saves. */
export const pastedTree = async (flavors: Record<string, string>): Promise<Pasted> => {
  const { editor, holder } = await boot([{ id: SEED, type: 'paragraph', data: { text: '' } }], false);
  // Save leaves an empty editor's blocks out, so the block ids come from the DOM.
  const ids = (): string => [...holder.querySelectorAll('[data-blok-id]')].map((el) => el.getAttribute('data-blok-id') ?? '').sort().join(',');

  try {
    const editable = holder.querySelector<HTMLElement>(`[data-blok-id="${SEED}"] [data-blok-element-content] > *`);

    if (editable === null) {
      throw new Error('seed paragraph has no editable');
    }
    // jsdom does not report the paragraph as editable until the attribute is set.
    editable.setAttribute('contenteditable', 'true');
    const beforePaste = JSON.stringify(blocksToTree((await editor.save()).blocks));
    const idsBefore = ids();
    const event = new Event('paste', { bubbles: true, cancelable: true });

    Object.defineProperty(event, 'clipboardData', {
      value: { getData: (type: string): string => flavors[type] ?? '', types: Object.keys(flavors) },
    });
    await loadPasteEngine();
    editable.focus();
    editable.dispatchEvent(event);
    await settle();
    await settle(20);
    const blocks = await stableSave(editor);

    return {
      tree: dropLeadingEmpty(blocksToTree(blocks)),
      blocks,
      changed: JSON.stringify(blocksToTree(blocks)) !== beforePaste,
      idsBefore,
      idsAfter: ids(),
    };
  } finally {
    editor.destroy();
    holder.remove();
  }
};

/** Diffs and invariant failures for one case on the top target, judged like `harness/run.mjs`. */
export const pasteCase = async (testCase: PasteLabCase): Promise<{ diffs: Diff[]; invariants: InvariantFailure[] }> => {
  const expectedTree = await nativeTree(testCase.expected);
  const pasted = await pastedTree(testCase.flavors);
  const invariants = checkInvariants(pasted.tree, expectedTree);
  const { editor, holder } = await boot(pasted.blocks, true);

  try {
    const roundDiffs = diffTrees(pasted.tree, dropLeadingEmpty(blocksToTree(await stableSave(editor))));

    if (roundDiffs.length > 0) {
      invariants.push({ rule: 'paste-save-render-save-stable', at: '$', detail: JSON.stringify(roundDiffs.slice(0, 5)) });
    }
  } finally {
    editor.destroy();
    holder.remove();
  }
  if (testCase.expected.length === 0) {
    // A no-op paste must keep the seed block itself, not swap in a new empty one.
    if (pasted.idsAfter !== pasted.idsBefore) {
      invariants.push({ rule: 'paste-noop-keeps-seed', at: '$', detail: `${pasted.idsBefore} -> ${pasted.idsAfter}` });
    }
  } else if (!pasted.changed) {
    invariants.push({ rule: 'paste-changed-document', at: '$', detail: 'document is unchanged after the paste' });
  }

  return { diffs: diffTrees(expectedTree, pasted.tree), invariants };
};

/** Every case of one source, from test/fixtures/paste-lab/<source>.json.br (scripts/paste-lab-fixtures.mjs). */
export const loadCorpus = (source: string): PasteLabCase[] =>
  JSON.parse(
    brotliDecompressSync(readFileSync(resolve(__dirname, '../../../../../fixtures/paste-lab', `${source}.json.br`))).toString('utf8')
  ) as PasteLabCase[];

/** Loads lazy chunks (tools, converters) once, so the first measured case is not a cold one. */
export const warmUp = async (): Promise<void> => {
  await pasteCase({ id: 'warm/html', copyMode: 'blocks', flavors: { 'text/html': '<p><b>a</b></p>', 'text/plain': 'a' }, expected: [] });
  await pasteCase({ id: 'warm/md', copyMode: 'blocks', flavors: { 'text/plain': '# a\n\n- b\n- c' }, expected: [] });
};

export type { Json };
