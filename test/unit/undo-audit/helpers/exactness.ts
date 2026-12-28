import { expect } from 'vitest';

import { Blok } from '../../../../src/blok';
import {
  Paragraph, Header, List, Table, Toggle, Callout, Database, DatabaseRow, Divider, Spacer,
  TableOfContents, Quote, Code, Image, File, Audio, Video, ColumnList, Column, TabsTool, TabTool,
  Embed, Bookmark, Page, PageLink,
} from '../../../../src/tools';
import type { Block } from '../../../../src/components/block';
import type { OutputBlockData, OutputData, BlokConfig } from '../../../../types';

/**
 * Whole-document undo exactness for jsdom integration tests.
 *
 * "Exact" means three layers, each compared deep-equal:
 * - saved: `save()` blocks. `lastEditedAt`/`lastEditedBy`/`lastEditedWith` are stripped:
 *   undo is not meant to restore edit metadata timestamps.
 * - model: the Yjs document (`yjsManager.toJSON()` + page fields), same stripping.
 *   save() alone misses a block that is gone from the editor but still in Yjs, or the reverse.
 * - dom: per holder, in DOM order: id, parent holder id, depth, tool root tag and the
 *   holder's data-blok-* attributes, minus the focus/selection/hover ones in VOLATILE_ATTRS.
 *   data-blok-depth="0" counts as absent.
 */

/**
 * jsdom keeps `contentEditable` as a plain property and never writes the
 * attribute, so core code that finds editables with `[contenteditable="true"]`
 * silently skips them (e.g. splitBlockWithData's DOM write). Browsers reflect it.
 */
const reflectContentEditable = (): void => {
  const proto = HTMLElement.prototype as HTMLElement & { __blokReflectsCE?: boolean };

  if (proto.__blokReflectsCE === true) {
    return;
  }
  Object.defineProperty(proto, 'contentEditable', {
    configurable: true,
    get(this: HTMLElement): string {
      const value = this.getAttribute('contenteditable');

      if (value === null) {
        return 'inherit';
      }

      return value === '' ? 'true' : value;
    },
    set(this: HTMLElement, value: string) {
      if (String(value).toLowerCase() === 'inherit') {
        this.removeAttribute('contenteditable');
      } else {
        this.setAttribute('contenteditable', String(value));
      }
    },
  });
  Object.defineProperty(proto, 'isContentEditable', {
    configurable: true,
    get(this: HTMLElement): boolean {
      const host = this.closest('[contenteditable]');

      return host !== null && host.getAttribute('contenteditable') !== 'false';
    },
  });
  proto.__blokReflectsCE = true;
};

reflectContentEditable();

export interface ExactEditor {
  isReady: Promise<unknown>;
  save: () => Promise<OutputData>;
  destroy: () => void;
  history: {
    undo: () => void;
    redo: () => void;
    canUndo: () => boolean;
    canRedo: () => boolean;
  };
  blocks: {
    getById: (id: string) => unknown;
  } & Record<string, unknown>;
  module: {
    blockManager: { blocks: Block[]; getBlockById: (id: string) => Block | undefined; currentBlock?: Block };
    yjsManager: {
      stopCapturing: () => void;
      toJSON: () => OutputBlockData[];
      getPageFields: () => Record<string, unknown>;
      transactWithoutCapture: (fn: () => void) => void;
      getBlockById: (id: string) => { get: (k: string) => unknown; set: (k: string, v: unknown) => void } | undefined;
    };
  };
}

export interface Snapshot {
  saved: unknown[];
  model: { blocks: unknown[]; page: Record<string, unknown> };
  dom: unknown[];
}

const META_KEYS = new Set(['lastEditedAt', 'lastEditedBy', 'lastEditedWith']);

/** Holder attributes that track focus, pointer or selection, not document state. */
export const VOLATILE_ATTRS = new Set([
  'data-blok-selected',
  'data-blok-focused',
  'data-blok-hovered',
  'data-blok-stretched-hover',
  'data-blok-caret',
  'data-blok-drop-target',
  'data-blok-dragging',
  'data-blok-cross-block-selected',
  'data-blok-navigation-focused',
  // The holder the block toolbar rides on: pointer state.
  'data-blok-toolbar-target',
  // Selection plate paint (block-neighbors.ts markPlates): set only while a block or its
  // plate root is selected or fading out. Undo may keep a selection, and the 200ms fade
  // races settle(). plate-bottom copies the plate root's value on a joined child.
  'data-blok-plate-leaving',
  'data-blok-plate-join',
  'data-blok-plate-cover',
  'data-blok-plate-reach',
  'data-blok-plate-indent',
  'data-blok-plate-bottom',
]);

export const ALL_TOOLS: BlokConfig['tools'] = {
  paragraph: Paragraph,
  header: Header,
  list: List,
  table: Table,
  toggle: Toggle,
  callout: Callout,
  database: Database,
  'database-row': DatabaseRow,
  divider: Divider,
  spacer: Spacer,
  toc: TableOfContents,
  quote: Quote,
  code: Code,
  image: Image,
  file: File,
  audio: Audio,
  video: Video,
  column_list: ColumnList,
  column: Column,
  tabs: TabsTool,
  tab: TabTool,
  embed: Embed,
  bookmark: Bookmark,
  page: Page,
  'page-link': PageLink,
};

export const sleep = (ms = 0): Promise<void> => new Promise(resolve => {
  setTimeout(resolve, ms);
});

export const frames = async (count = 3): Promise<void> => {
  for (let i = 0; i < count; i++) {
    await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)));
  }
};

/** Lets async saves, derived writes and RAF tails finish. */
export const settle = async (): Promise<void> => {
  await sleep();
  await frames(3);
  await sleep(20);
  await frames(2);
};

const stripMeta = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(stripMeta);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !META_KEYS.has(key))
      .map(([key, inner]) => [key, stripMeta(inner)]));
  }

  return value;
};

const domSnapshot = (root: HTMLElement): unknown[] => {
  const ownContent = (content: HTMLElement | null): { text: string; values: string[] } => {
    if (content === null) {
      return { text: '', values: [] };
    }
    const copy = content.cloneNode(true) as HTMLElement;

    copy.querySelectorAll('[data-blok-id]').forEach(nested => nested.remove());
    // A cleared row pick's bar fades out for 200ms, inert and aria-hidden (database-table-view.ts).
    copy.querySelectorAll('[data-blok-database-table-selection-bar-leaving]').forEach(bar => bar.remove());
    // Drawn once a pointer or focus was in the row, so a rebuilt row lacks it (picture-when-shown.ts).
    copy.querySelectorAll('[data-blok-late-picture]').forEach(picture => picture.remove());
    const live = Array.from(content.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'))
      .filter(field => field.closest('[data-blok-id]') === content.closest('[data-blok-id]'));

    return {
      // Mermaid gives each render a random element id; a re-render is not a state change.
      text: (copy.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/mermaid-[0-9a-f-]{8,}/g, 'mermaid-ID'),
      values: live.map(field => (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio') ? String(field.checked) : field.value)),
    };
  };
  const holders = Array.from(root.querySelectorAll<HTMLElement>('[data-blok-id]'))
    .filter(el => el.hasAttribute('data-blok-element') || el.closest('[data-blok-id]') === el);

  return holders.map(holder => {
    const parentHolder = holder.parentElement?.closest<HTMLElement>('[data-blok-id]') ?? null;
    const content = holder.querySelector<HTMLElement>(':scope > [data-blok-element-content]');
    const toolRoot = content?.firstElementChild ?? null;
    const attrs: Record<string, string> = {};

    for (const attr of Array.from(holder.attributes)) {
      // Every reader treats a missing depth as 0 (markdownShortcuts, depthUtils, main.css).
      const sameAsAbsent = attr.name === 'data-blok-depth' && attr.value === '0';

      if (attr.name.startsWith('data-blok-') && !VOLATILE_ATTRS.has(attr.name) && !sameAsAbsent) {
        attrs[attr.name] = attr.value.replace(/mermaid-[0-9a-f-]{8,}/g, 'mermaid-ID');
      }
    }

    return {
      id: holder.getAttribute('data-blok-id'),
      parent: parentHolder?.getAttribute('data-blok-id') ?? null,
      marginLeft: holder.style.marginLeft,
      // What the block itself shows: a tool whose save() reads internal state can
      // restore data while the DOM still shows the undone value.
      ...ownContent(content),
      // Written by hierarchy.ts reindent; main.css indents with them and reads unset as 0.
      blockDepth: holder.style.getPropertyValue('--_blok-block-depth').replace(/^0$/, ''),
      slotDepth: holder.style.getPropertyValue('--_blok-slot-depth').replace(/^0$/, ''),
      hidden: holder.hidden || holder.classList.contains('hidden') || holder.style.display === 'none',
      toolRoot: toolRoot?.tagName ?? null,
      attrs,
    };
  });
};

export const snapshot = async (editor: ExactEditor, root: HTMLElement): Promise<Snapshot> => {
  await settle();
  const saved = stripMeta((await editor.save()).blocks) as unknown[];
  const model = {
    blocks: stripMeta(editor.module.yjsManager.toJSON()) as unknown[],
    page: stripMeta(editor.module.yjsManager.getPageFields()) as Record<string, unknown>,
  };

  return { saved, model, dom: domSnapshot(root) };
};

export interface Booted {
  editor: ExactEditor;
  root: HTMLElement;
  destroy: () => Promise<void>;
}

export const bootExact = async (
  blocks: OutputBlockData[],
  config: Partial<BlokConfig> = {}
): Promise<Booted> => {
  const root = document.createElement('div');

  document.body.appendChild(root);
  const editor = new Blok({
    holder: root,
    tools: ALL_TOOLS,
    ...config,
    data: { blocks },
  }) as unknown as ExactEditor;

  await editor.isReady;
  // A loaded toggle starts collapsed; isOpen: true fixtures open as personal state, no undo step.
  for (const block of blocks) {
    const toggleLike = block.type === 'toggle' || (block.type === 'header' && block.data?.isToggleable === true);

    if (toggleLike && block.data?.isOpen === true && block.id !== undefined) {
      (editor.blocks.getById(block.id) as { call?: (m: string) => void } | null)?.call?.('expand');
    }
  }
  await settle();
  editor.module.yjsManager.stopCapturing();

  return {
    editor,
    root,
    destroy: async () => {
      editor.destroy();
      await sleep();
      root.remove();
    },
  };
};

export interface ExactOptions {
  /** Undo presses one gesture needs. Default 1. */
  steps?: number;
  /** After undoing back to the loaded document, nothing more may be undoable. Default true. */
  freshLoad?: boolean;
  /** Fault injection for the harness's own negative controls. */
  afterUndo?: () => void | Promise<void>;
  /**
   * Drops model fields a case agreed not to compare. Saved output is always
   * compared in full; use it only for a field the saver never reads.
   */
  modelView?: (model: Snapshot['model']) => unknown;
  /**
   * Skip the DOM layer, for a gesture that opens or closes a row page. Notion keeps
   * view state out of undo (undo-exact-kit/notion-run/results.md case 9).
   */
  dataOnly?: boolean;
  /**
   * Toggles the gesture opened. Undo never closes a toggle, as in Notion, so the
   * undo checks skip `hidden` below them and require their children shown.
   */
  keepsOpen?: string[];
}

interface DomEntry { id: string | null; parent: string | null; hidden: boolean }

/** Holders below one of `toggles`, by the parent chain in the snapshot. */
const belowToggles = (dom: unknown[], toggles: readonly string[]): Set<string | null> => {
  const entries = dom as DomEntry[];
  const parentOf = new Map(entries.map(entry => [entry.id, entry.parent]));
  const below = (id: string | null): boolean => {
    for (let parent = parentOf.get(id) ?? null; parent !== null; parent = parentOf.get(parent) ?? null) {
      if (toggles.includes(parent)) {
        return true;
      }
    }

    return false;
  };

  return new Set(entries.filter(entry => below(entry.id)).map(entry => entry.id));
};

const expectSame = (actual: Snapshot, expected: Snapshot, when: string, options: ExactOptions = {}, undo = false): void => {
  const view = options.modelView ?? ((model: Snapshot['model']): unknown => model);
  const toggles = undo ? options.keepsOpen ?? [] : [];
  const domView = (dom: unknown[]): unknown[] => {
    const skip = belowToggles(dom, toggles);

    return (dom as DomEntry[]).map(entry => (skip.has(entry.id) ? { ...entry, hidden: 'not compared' } : entry));
  };

  expect(actual.saved, `${when}: saved`).toEqual(expected.saved);
  expect(view(actual.model), `${when}: model`).toEqual(view(expected.model));
  if (options.dataOnly === true) {
    return;
  }
  expect(domView(actual.dom), `${when}: dom`).toEqual(domView(expected.dom));
  for (const entry of actual.dom as DomEntry[]) {
    if (entry.parent !== null && toggles.includes(entry.parent)) {
      expect(entry.hidden, `${when}: ${entry.id} hidden, but undo leaves toggle ${entry.parent} open`).toBe(false);
    }
  }
};

/**
 * Runs `action` as one gesture, then checks: undo lands exactly on the state
 * before it, redo lands exactly on the state after it, and a second undo lands
 * on the before state again.
 */
export const expectExactUndo = async (
  booted: Booted,
  action: () => unknown,
  options: ExactOptions = {}
): Promise<{ before: Snapshot; after: Snapshot }> => {
  const { editor, root } = booted;
  const steps = options.steps ?? 1;
  const before = await snapshot(editor, root);

  await action();
  await settle();
  editor.module.yjsManager.stopCapturing();
  const after = await snapshot(editor, root);

  expect(after, 'the action changed nothing; the scenario tests nothing').not.toEqual(before);

  // A steps count that is too high would pass silently: extra presses do nothing.
  const press = async (fn: () => void, target: Snapshot, when: string): Promise<void> => {
    for (let i = 0; i < steps; i++) {
      if (i === steps - 1 && steps > 1) {
        expect(await snapshot(editor, root), `${when}: reached after ${i} presses, not ${steps}`).not.toEqual(target);
      }
      fn();
      await settle();
    }
  };

  await press(() => editor.history.undo(), before, 'undo');
  await options.afterUndo?.();
  expectSame(await snapshot(editor, root), before, 'undo', options, true);
  if (options.freshLoad ?? true) {
    expect(editor.history.canUndo(), 'undo: a phantom step remains below the action').toBe(false);
  }

  await press(() => editor.history.redo(), after, 'redo');
  expectSame(await snapshot(editor, root), after, 'redo', options);

  await press(() => editor.history.undo(), before, 'undo after redo');
  expectSame(await snapshot(editor, root), before, 'undo after redo', options, true);

  return { before, after };
};

export const P = (id: string, text: string, parent?: string): OutputBlockData =>
  ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });

export const holderOf = (root: HTMLElement, id: string): HTMLElement => {
  const el = root.querySelector<HTMLElement>(`[data-blok-id="${id}"]`);

  if (el === null) {
    throw new Error(`no holder for ${id}`);
  }

  return el;
};
