import type { Page } from '@playwright/test';
import type { Blok, OutputData } from '@/types';

import { expect, gotoTestPage } from './shared-page';
import { openFixtureToggles } from './toggle-open';

/**
 * Whole-document undo exactness for real gestures. Same three layers as
 * test/unit/undo-audit/helpers/exactness.ts:
 * - saved: save() blocks without lastEdited* metadata;
 * - model: the Yjs document and page fields, same stripping;
 * - dom: per holder in DOM order: id, parent holder, margin, tool root tag,
 *   data-blok-* attributes minus focus/selection/hover ones.
 */

declare global {
  interface Window {
    blokInstance?: Blok;
  }
}

type Block = OutputData['blocks'][number];

export const UNDO = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
export const REDO = process.platform === 'darwin' ? 'Meta+Shift+z' : 'Control+Shift+z';
/** Longer than the typing window, so the next gesture opens its own step. */
export const STEP_GAP_MS = 800;

export interface ExactSnapshot {
  saved: unknown;
  model: unknown;
  dom: unknown;
}

export const pause = (page: Page, ms = STEP_GAP_MS): Promise<void> => page.evaluate((t) => new Promise<void>((r) => {
  window.setTimeout(r, t);
}), ms);

export const mountExact = async (
  page: Page,
  blocks: Block[],
  config: Record<string, unknown> = {}
): Promise<void> => {
  await gotoTestPage(page);
  await page.waitForFunction(() => typeof window.Blok === 'function');
  await page.evaluate(async ({ list, extra }) => {
    if (window.blokInstance) {
      await window.blokInstance.destroy?.();
      window.blokInstance = undefined;
    }
    document.getElementById('blok')?.remove();
    window.localStorage.clear();
    const holder = document.createElement('div');

    holder.id = 'blok';
    document.body.appendChild(holder);
    // A function cannot cross into the page, so `people` comes as the list itself.
    const people = Array.isArray(extra.people) ? { people: { list: () => extra.people } } : {};
    const blok = new window.Blok({ holder: 'blok', ...extra, ...people, data: { blocks: list } });

    window.blokInstance = blok;
    await blok.isReady;
  }, { list: blocks, extra: config });
  // A loaded toggle starts collapsed; isOpen: true fixtures open as personal state, no undo step.
  await openFixtureToggles(page, { blocks });
  await pause(page);
};

export const snapshotExact = (page: Page): Promise<ExactSnapshot> => page.evaluate(async () => {
  const META = new Set(['lastEditedAt', 'lastEditedBy', 'lastEditedWith']);
  const VOLATILE = new Set([
    'data-blok-selected', 'data-blok-focused', 'data-blok-hovered', 'data-blok-stretched-hover',
    'data-blok-caret', 'data-blok-drop-target', 'data-blok-dragging', 'data-blok-cross-block-selected',
    'data-blok-navigation-focused', 'data-blok-toolbar-target',
    // Selection plate paint, as in the unit harness (test/unit/undo-audit/helpers/exactness.ts):
    // set only while a block or its plate root is selected or fading, and undo may keep a selection.
    'data-blok-plate-leaving', 'data-blok-plate-join', 'data-blok-plate-cover', 'data-blok-plate-reach',
    'data-blok-plate-indent', 'data-blok-plate-bottom',
  ]);
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(strip);
    }
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>)
        .filter(([k]) => !META.has(k))
        .map(([k, v]) => [k, strip(v)]));
    }

    return value;
  };
  const blok = window.blokInstance;

  if (blok === undefined) {
    throw new Error('no editor');
  }
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const saved = strip((await blok.save()).blocks);
  const yjs = (blok as unknown as {
    module: { yjsManager: { toJSON: () => unknown; getPageFields: () => unknown } };
  }).module.yjsManager;
  const model = { blocks: strip(yjs.toJSON()), page: strip(yjs.getPageFields()) };
  const ownContent = (content: HTMLElement | null): { text: string; values: string[] } => {
    if (content === null) {
      return { text: '', values: [] };
    }
    const copy = content.cloneNode(true) as HTMLElement;

    copy.querySelectorAll('[data-blok-id]').forEach(nested => nested.remove());
    // An icon can be drawn on first hover, and the line breaks in its markup would count as text.
    copy.querySelectorAll('svg').forEach(icon => {
      if ((icon.textContent ?? '').trim() === '') {
        icon.remove();
      }
    });
    const live = Array.from(content.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea'))
      .filter(field => field.closest('[data-blok-id]') === content.closest('[data-blok-id]'));

    return {
      // Mermaid gives each render a random element id; a re-render is not a state change.
      text: (copy.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/mermaid-[0-9a-f-]{8,}/g, 'mermaid-ID'),
      values: live.map(field => (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio') ? String(field.checked) : field.value)),
    };
  };
  const root = document.getElementById('blok');
  const holders = Array.from(root?.querySelectorAll<HTMLElement>('[data-blok-id]') ?? [])
    .filter(el => el.hasAttribute('data-blok-element') || el.closest('[data-blok-id]') === el);
  const dom = holders.map(holder => {
    const parent = holder.parentElement?.closest<HTMLElement>('[data-blok-id]') ?? null;
    const content = holder.querySelector<HTMLElement>(':scope > [data-blok-element-content]');
    const attrs: Record<string, string> = {};

    for (const attr of Array.from(holder.attributes)) {
      // Every reader treats a missing depth as 0.
      const sameAsAbsent = attr.name === 'data-blok-depth' && attr.value === '0';

      if (attr.name.startsWith('data-blok-') && !VOLATILE.has(attr.name) && !sameAsAbsent) {
        attrs[attr.name] = attr.value.replace(/mermaid-[0-9a-f-]{8,}/g, 'mermaid-ID');
      }
    }

    return {
      id: holder.getAttribute('data-blok-id'),
      parent: parent?.getAttribute('data-blok-id') ?? null,
      marginLeft: holder.style.marginLeft,
      // What the block itself shows: a tool whose save() reads internal state can
      // restore data while the DOM still shows the undone value.
      ...ownContent(content),
      // Written by hierarchy.ts reindent; main.css indents with them and reads unset as 0.
      blockDepth: holder.style.getPropertyValue('--_blok-block-depth').replace(/^0$/, ''),
      slotDepth: holder.style.getPropertyValue('--_blok-slot-depth').replace(/^0$/, ''),
      hidden: holder.hidden || holder.classList.contains('hidden') || getComputedStyle(holder).display === 'none',
      toolRoot: content?.firstElementChild?.tagName ?? null,
      attrs,
    };
  });

  return { saved, model, dom };
});

export interface ExactE2EOptions {
  /** Undo presses the gesture needs. Default 1. */
  steps?: number;
  /** After undoing to the loaded document nothing more is undoable. Default true. */
  freshLoad?: boolean;
  /** 'keys' presses Cmd/Ctrl+Z where focus is; 'api' calls blok.history. Default 'keys'. */
  via?: 'keys' | 'api';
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
const belowToggles = (dom: unknown, toggles: readonly string[]): Set<string | null> => {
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

const expectSame = (actual: ExactSnapshot, expected: ExactSnapshot, when: string, toggles: readonly string[] = [], dataOnly = false): void => {
  const domView = (dom: unknown): unknown => {
    const skip = belowToggles(dom, toggles);

    return (dom as DomEntry[]).map(entry => (skip.has(entry.id) ? { ...entry, hidden: 'not compared' } : entry));
  };

  expect(actual.saved, `${when}: saved`).toEqual(expected.saved);
  expect(actual.model, `${when}: model`).toEqual(expected.model);
  if (dataOnly) {
    return;
  }
  expect(domView(actual.dom), `${when}: dom`).toEqual(domView(expected.dom));
  for (const entry of actual.dom as DomEntry[]) {
    if (entry.parent !== null && toggles.includes(entry.parent)) {
      expect(entry.hidden, `${when}: ${entry.id} hidden, but undo leaves toggle ${entry.parent} open`).toBe(false);
    }
  }
};

const pressHistory = async (page: Page, kind: 'undo' | 'redo', via: 'keys' | 'api'): Promise<void> => {
  if (via === 'keys') {
    await page.keyboard.press(kind === 'undo' ? UNDO : REDO);
  } else {
    await page.evaluate((k) => {
      window.blokInstance?.history[k]();
    }, kind);
  }
  await pause(page, 300);
};

/**
 * Runs `gesture`, then checks undo lands exactly on the state before it, redo
 * exactly on the state after it, and a second undo on the before state again.
 */
export const expectExactUndoE2E = async (
  page: Page,
  gesture: () => Promise<void>,
  options: ExactE2EOptions = {}
): Promise<{ before: ExactSnapshot; after: ExactSnapshot }> => {
  const steps = options.steps ?? 1;
  const via = options.via ?? 'keys';
  const before = await snapshotExact(page);

  await gesture();
  await pause(page);
  const after = await snapshotExact(page);

  expect(after, 'the gesture changed nothing; the scenario tests nothing').not.toEqual(before);

  // A steps count that is too high would pass silently: extra presses do nothing.
  const pressSteps = async (kind: 'undo' | 'redo', target: ExactSnapshot, when: string): Promise<void> => {
    for (let i = 0; i < steps; i++) {
      if (i === steps - 1 && steps > 1) {
        expect(await snapshotExact(page), `${when}: reached after ${i} presses, not ${steps}`).not.toEqual(target);
      }
      await pressHistory(page, kind, via);
    }
  };

  await pressSteps('undo', before, 'undo');
  expectSame(await snapshotExact(page), before, 'undo', options.keepsOpen, options.dataOnly);
  if (options.freshLoad ?? true) {
    expect(await page.evaluate(() => window.blokInstance?.history.canUndo()), 'undo: a phantom step remains').toBe(false);
  }

  await pressSteps('redo', after, 'redo');
  expectSame(await snapshotExact(page), after, 'redo', [], options.dataOnly);

  await pressSteps('undo', before, 'undo after redo');
  expectSame(await snapshotExact(page), before, 'undo after redo', options.keepsOpen, options.dataOnly);

  return { before, after };
};
