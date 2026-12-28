import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Blok } from '../../../../../src/blok';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { API, OutputData } from '../../../../../types';

class TestEditor extends Blok {
  declare public readonly blocks: API['blocks'];
  declare public readonly history: API['history'];
  declare public readonly readOnly: API['readOnly'];
  declare public save: () => Promise<OutputData>;
}

let editor: TestEditor | undefined;
let holder: HTMLDivElement | undefined;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve();
  }
};

const settle = async (): Promise<void> => {
  await flush();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await flush();
};

const boot = async (): Promise<TestEditor> => {
  const instance = new TestEditor({
    holder,
    tools: { paragraph: Paragraph },
    data: {
      blocks: [
        { id: 'a', type: 'paragraph', data: { text: 'A' } },
        { id: 'b', type: 'paragraph', data: { text: 'B' } },
        { id: 'c', type: 'paragraph', data: { text: 'C' } },
      ],
    },
  });

  editor = instance;
  await instance.isReady;
  await settle();

  return instance;
};

const ids = async (instance: TestEditor): Promise<Array<string | undefined>> => (await instance.save()).blocks.map((block) => block.id);

describe('history.beginDraft / history.discardDraft', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(async () => {
    editor?.destroy();
    await flush();
    holder?.remove();
    editor = undefined;
    holder = undefined;
    vi.restoreAllMocks();
  });

  it('takes back every step made in the draft and leaves no undo or redo for them', async () => {
    const instance = await boot();
    const draft = instance.history.beginDraft();

    await instance.blocks.delete(2);
    await settle();
    await instance.blocks.delete(1);
    await settle();
    expect(await ids(instance)).toEqual(['a']);

    instance.history.discardDraft(draft);
    await settle();

    expect(await ids(instance)).toEqual(['a', 'b', 'c']);
    expect(instance.history.canUndo()).toBe(false);
    expect(instance.history.canRedo()).toBe(false);
  });

  it('keeps the steps made before the draft began', async () => {
    const instance = await boot();

    await instance.blocks.delete(2);
    await settle();
    const draft = instance.history.beginDraft();

    await instance.blocks.delete(1);
    await settle();
    instance.history.discardDraft(draft);
    await settle();

    expect(await ids(instance)).toEqual(['a', 'b']);
    expect(instance.history.canUndo()).toBe(true);
    instance.history.undo();
    await settle();
    expect(await ids(instance)).toEqual(['a', 'b', 'c']);
  });

  it('does nothing once the step it began on is gone from the undo stack', async () => {
    const instance = await boot();

    await instance.blocks.delete(2);
    await settle();
    const draft = instance.history.beginDraft();

    instance.history.undo();
    await settle();
    await instance.blocks.delete(0);
    await settle();
    instance.history.discardDraft(draft);
    await settle();

    expect(await ids(instance)).toEqual(['b', 'c']);
  });

  it('starts a new step inside the gesture that began the draft', async () => {
    const instance = await boot();

    // Both deletes run in one task, so only the draft parts them.
    void instance.blocks.delete(2);
    instance.history.beginDraft();
    void instance.blocks.delete(1);
    await settle();
    expect(await ids(instance)).toEqual(['a']);

    instance.history.undo();
    await settle();
    expect(await ids(instance)).toEqual(['a', 'b']);
  });
});
