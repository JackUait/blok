/**
 * Paste Lab runner for jsdom: the lab harness's `top` target. Renders a
 * case's `expected` tree (native), pastes every captured flavor into one
 * empty paragraph (actual), and diffs the two with the lab oracle.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';

import Blok from '../../../../../../src/blok';
import * as Tools from '../../../../../../src/tools';
import type { OutputData } from '../../../../../../types';

import {
  blocksToTree,
  checkInvariants,
  diffTrees,
  dropLeadingEmpty,
  treeToBlocks,
} from './tree';
import type { CaseNode, Diff, FlatBlock, InvariantFailure, TreeNode } from './tree';

export interface PasteLabCase {
  id: string;
  copyMode?: string;
  flavors: Record<string, string>;
  expected: CaseNode[];
  causes?: string[];
  skipped?: string;
  note?: string;
}

export interface PasteLabResult {
  diffs: Diff[];
  invariantFailures: InvariantFailure[];
  nativeTree: TreeNode[];
  actualTree: TreeNode[];
}

interface LabEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
}

// The host knows one page, like the lab page: a pasted link to any other page is unlinked.
const HOST_PAGES: Record<string, { title: string }> = { 'page-roadmap': { title: 'Roadmap' } };
const HOST_PAGE_URL = /^https:\/\/app\.example\.com\/pages\/([\w-]+)$/;
const pageConfig = {
  search: (): Promise<never[]> => Promise.resolve([]),
  resolve: (id: string): { title: string } | null => HOST_PAGES[id] ?? null,
  href: (id: string): string => `#${id}`,
  pageIdFromHref: (href: string): string | null => HOST_PAGE_URL.exec(href)?.[1] ?? null,
  open: (): void => undefined,
};

const TOOLS = {
  paragraph: { class: Tools.Paragraph, inlineToolbar: true, config: { preserveBlank: true } },
  header: { class: Tools.Header, inlineToolbar: true },
  list: { class: Tools.List, inlineToolbar: true },
  table: { class: Tools.Table },
  toggle: { class: Tools.Toggle, inlineToolbar: true },
  callout: { class: Tools.Callout, inlineToolbar: true },
  database: { class: Tools.Database },
  'database-row': { class: Tools.DatabaseRow },
  'database-comment': { class: Tools.DatabaseComment },
  quote: { class: Tools.Quote, inlineToolbar: true },
  code: { class: Tools.Code },
  image: { class: Tools.Image },
  video: { class: Tools.Video },
  audio: { class: Tools.Audio },
  file: { class: Tools.File },
  divider: { class: Tools.Divider },
  spacer: { class: Tools.Spacer },
  table_of_contents: { class: Tools.TableOfContents },
  column_list: { class: Tools.ColumnList },
  column: { class: Tools.Column },
  tabs: { class: Tools.TabsTool },
  tab: { class: Tools.TabTool },
  embed: { class: Tools.Embed },
  // Port 1 is closed: unfurl fails fast and the same way in both editors.
  bookmark: { class: Tools.Bookmark, config: { endpoint: 'http://127.0.0.1:1/__unfurl' } },
  page: { class: Tools.Page, config: pageConfig },
  'page-link': { class: Tools.PageLink, config: pageConfig },
  breadcrumb: { class: Tools.Breadcrumb, config: pageConfig },
  bold: { class: Tools.Bold },
  italic: { class: Tools.Italic },
  link: { class: Tools.Link },
  marker: { class: Tools.Marker },
  underline: { class: Tools.Underline },
  strikethrough: { class: Tools.Strikethrough },
  inlineCode: { class: Tools.InlineCode },
  equation: { class: Tools.Equation },
  clearFormat: { class: Tools.ClearFormat },
  supSub: { class: Tools.SupSub },
  convertTo: { class: Tools.Convert },
};

const CORPUS_DIR = join(__dirname, '..', '..', '..', '..', '..', 'fixtures', 'paste-lab');
const corpusCache = new Map<string, PasteLabCase[]>();

/**
 * Every captured case of one source, from test/fixtures/paste-lab/<source>.json.br
 * (written by scripts/paste-lab-fixtures.mjs).
 */
export const loadCorpus = (source: string): PasteLabCase[] => {
  const cached = corpusCache.get(source);

  if (cached !== undefined) {
    return cached;
  }
  const rows = JSON.parse(brotliDecompressSync(readFileSync(join(CORPUS_DIR, `${source}.json.br`))).toString('utf8')) as PasteLabCase[];

  corpusCache.set(source, rows);

  return rows;
};

const settle = (ms = 0): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const boot = async (blocks: FlatBlock[], hierarchical: boolean): Promise<{ editor: LabEditor; holder: HTMLElement }> => {
  // Toggle open state is personal and kept in storage: start clean.
  localStorage.clear();
  sessionStorage.clear();
  const holder = document.createElement('div');

  document.body.appendChild(holder);
  const config = {
    holder,
    tools: TOOLS,
    data: { blocks },
    ...(hierarchical ? { dataModel: 'hierarchical' as const } : {}),
  };
  // save() is added to the instance at runtime, so the class type lacks it.
  const editor = new Blok(config) as unknown as LabEditor;

  await editor.isReady;
  await settle();

  return { editor, holder };
};

const asFlat = (data: OutputData): FlatBlock[] => data.blocks.map((b) => ({ ...b, id: b.id ?? '', data: { ...b.data } }));

// Warm rule (TESTS.md): two saves 25 ms apart agree, after at least 4 rounds.
const stableSave = async (editor: LabEditor): Promise<FlatBlock[]> => {
  const first = await editor.save();
  const state = { prev: JSON.stringify(first.blocks), last: first };

  for (let i = 0; i < 40; i++) {
    await settle(25);
    const cur = await editor.save();
    const json = JSON.stringify(cur.blocks);

    if (json === state.prev && i > 2) {
      return asFlat(cur);
    }
    state.prev = json;
    state.last = cur;
  }

  return asFlat(state.last);
};

const CHANGE_CAP_MS = 5000;

const waitForChange = async (editor: LabEditor, before: string): Promise<void> => {
  const start = Date.now();

  while (Date.now() - start < CHANGE_CAP_MS) {
    if (JSON.stringify((await editor.save()).blocks) !== before) {
      return;
    }
    await settle(25);
  }
};

const holderIds = (holder: HTMLElement): string => Array.from(holder.querySelectorAll('[data-blok-id]'))
  .map((h) => h.getAttribute('data-blok-id') ?? '')
  .sort()
  .join(',');

const firstEditable = (holder: HTMLElement): HTMLElement => {
  const blockHolder = holder.querySelector('[data-blok-id="seed"]');
  const editable = blockHolder?.querySelector<HTMLElement>('[contenteditable="true"]')
    ?? blockHolder?.querySelector<HTMLElement>('[data-blok-element-content] > *');

  if (editable === null || editable === undefined) {
    throw new Error('no editable in the seed block');
  }

  return editable;
};

const dispatchPaste = (target: HTMLElement, flavors: Record<string, string>): void => {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  const clipboardData = {
    types: Object.keys(flavors),
    getData: (type: string): string => flavors[type] ?? '',
    files: [] as File[],
    items: [] as DataTransferItem[],
  };

  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  target.dispatchEvent(event);
};

export const pasteCase = async (labCase: PasteLabCase): Promise<PasteLabResult> => {
  const native = await boot(treeToBlocks(labCase.expected, 'n'), true);
  const nativeTree = dropLeadingEmpty(blocksToTree(await stableSave(native.editor)));

  native.editor.destroy();
  native.holder.remove();

  const actual = await boot([{ id: 'seed', type: 'paragraph', data: { text: '' } }], false);
  const editable = firstEditable(actual.holder);

  editable.setAttribute('contenteditable', 'true');
  editable.focus();
  const idsBefore = holderIds(actual.holder);
  const before = JSON.stringify((await actual.editor.save()).blocks);

  dispatchPaste(editable, labCase.flavors);
  await settle();
  await settle(20);
  // Under load a paste can take longer than the stable-save window; when
  // something is expected, wait for the document to change first.
  if (labCase.expected.length > 0) {
    await waitForChange(actual.editor, before);
  }
  const saved = await stableSave(actual.editor);
  const idsAfter = holderIds(actual.holder);

  actual.editor.destroy();
  actual.holder.remove();
  const actualTree = dropLeadingEmpty(blocksToTree(saved));

  const invariantFailures = checkInvariants(actualTree, nativeTree);

  // Nothing to insert: the seed blocks must still be the same blocks.
  if (labCase.expected.length === 0 && idsAfter !== idsBefore) {
    invariantFailures.push({ rule: 'paste-noop-keeps-seed', at: '$', detail: `block ids before ${idsBefore}, after ${idsAfter}` });
  }

  return { diffs: diffTrees(nativeTree, actualTree), invariantFailures, nativeTree, actualTree };
};

/**
 * Load the lazy paste chunks (Markdown converter, tool chunks) once per worker.
 * A cold first paste can finish after the saves agree, and would save nothing.
 */
export const warmUp = async (): Promise<void> => {
  await pasteCase({ id: 'warm/html', flavors: { 'text/html': '<p>warm <b>up</b></p>', 'text/plain': 'warm up' }, expected: [] });
  await pasteCase({ id: 'warm/markdown', flavors: { 'text/plain': '# Warm\n\n- up\n- [ ] task\n\n| a | b |\n|---|---|\n| 1 | 2 |' }, expected: [] });
};
