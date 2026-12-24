/**
 * Notion r14 (block-drag-undo-key-mid-drag): Cmd+Z and Cmd+Shift+Z run while a
 * block drag is held, and the drag goes on. A step that moves blocks under the
 * drag must not make the release drop at a stale place.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Core } from '../../../../../src/components/core';
import { destroy as destroyTooltip } from '../../../../../src/components/utils/tooltip';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { OutputBlockData } from '../../../../../types';

let holder: HTMLDivElement | undefined;
let core: Core | undefined;

const quiet = async (): Promise<void> => {
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  for (let frame = 0; frame < 3; frame++) {
    await new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
  }
  await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
};

const blocks: OutputBlockData[] = ['a', 'b', 'c', 'd'].map((id) => ({ id, type: 'paragraph', data: { text: id } }));

const boot = async (): Promise<Core> => {
  holder = document.createElement('div');
  document.body.appendChild(holder);
  const instance = new Core({
    holder, tabSync: false, dataModel: 'hierarchical', i18n: { locale: 'en' },
    tools: { paragraph: Paragraph },
    data: { blocks },
  });

  core = instance;
  await instance.isReady;
  await quiet();

  return instance;
};

const ids = (instance: Core): string[] => instance.moduleInstances.BlockManager.blocks.map((candidate) => candidate.id);

const blockOf = (instance: Core, id: string): NonNullable<ReturnType<Core['moduleInstances']['BlockManager']['getBlockById']>> => {
  const found = instance.moduleInstances.BlockManager.getBlockById(id);

  if (found === undefined) throw new Error(`missing block ${id}`);

  return found;
};

const holderOf = (instance: Core, id: string): HTMLElement => blockOf(instance, id).holder;

/** Each block's holder is 40 tall, stacked in its current order. */
const layOut = (instance: Core): void => {
  ids(instance).forEach((id, index) => {
    const rect = new DOMRect(0, index * 40, 600, 40);
    const target = holderOf(instance, id);
    const content = target.querySelector<HTMLElement>('[data-blok-element-content]');

    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue(rect);
    if (content !== null) vi.spyOn(content, 'getBoundingClientRect').mockReturnValue(rect);
  });
};

const press = (init: KeyboardEventInit): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'KeyZ', ...init });

  document.body.dispatchEvent(event);

  return event;
};

const hasMarkDestroyed = (value: unknown): value is { markDestroyed(): void } =>
  typeof value === 'object' && value !== null && 'markDestroyed' in value && typeof value.markDestroyed === 'function';
const hasDestroy = (value: unknown): value is { destroy(): void | Promise<void> } =>
  typeof value === 'object' && value !== null && 'destroy' in value && typeof value.destroy === 'function';

const destroyCore = async (instance: Core): Promise<void> => {
  const modules: unknown[] = Object.values(instance.moduleInstances);

  modules.filter(hasMarkDestroyed).forEach((module) => module.markDestroyed());
  await Promise.all(modules.filter(hasDestroy).map((module) => module.destroy()));
};

describe('undo and redo under a held block drag', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => null });
  });

  afterEach(async () => {
    if (core !== undefined) await destroyCore(core);
    core = undefined;
    holder?.remove();
    holder = undefined;
    destroyTooltip();
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'elementFromPoint');
    vi.restoreAllMocks();
  });

  it('runs the undo, keeps the drag, and drops where the pointer is after the step', async () => {
    const instance = await boot();
    const { DragManager, API, YjsManager } = instance.moduleInstances;

    API.methods.blocks.move(0, 3);
    YjsManager.stopCapturing();
    await quiet();
    expect(ids(instance)).toEqual(['d', 'a', 'b', 'c']);

    layOut(instance);
    // The pointer sits on the lower half of the third row.
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => holderOf(instance, ids(instance)[2]) });

    const handle = document.createElement('button');
    const cleanup = DragManager.setupDragHandle(handle, blockOf(instance, 'a'));

    document.body.appendChild(handle);
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 50, clientY: 300 }));
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 50, clientY: 110 }));
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 50, clientY: 115 }));
    expect(holderOf(instance, 'b').getAttribute('data-drop-indicator')).toBe('bottom');

    press({ key: 'z', metaKey: true, ctrlKey: true });
    await quiet();

    expect(ids(instance)).toEqual(['a', 'b', 'c', 'd']);
    expect(DragManager.isDragging).toBe(true);

    // The step moved the rows: the third row under the pointer is "c" now.
    layOut(instance);
    DragManager.retarget();
    expect(holderOf(instance, 'c').getAttribute('data-drop-indicator')).toBe('bottom');
    expect(holderOf(instance, 'b')).not.toHaveAttribute('data-drop-indicator');

    document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 50, clientY: 115 }));
    await quiet();
    cleanup();

    expect(ids(instance)).toEqual(['b', 'c', 'a', 'd']);
  }, 30_000);
});
