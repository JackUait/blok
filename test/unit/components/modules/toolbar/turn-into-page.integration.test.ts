import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../../src/blok';
import type { Block } from '../../../../../src/components/block';
import { Callout, Code, Toggle } from '../../../../../src/tools';
import { ConvertInlineTool } from '../../../../../src/components/inline-tools/inline-tool-convert';
import { Header } from '../../../../../src/tools/header';
import { PageTool } from '../../../../../src/tools/page';
import type { PageConfig, PageCreateInit } from '../../../../../src/tools/page/types';
import { Paragraph } from '../../../../../src/tools/paragraph';
import type { API, OutputBlockData, OutputData } from '../../../../../types';

interface Row { name?: string; title?: string; onActivate?: () => unknown; children?: { items: Row[] } }

interface Runtime {
  isReady: Promise<unknown>;
  destroy: () => void;
  save: () => Promise<OutputData>;
  history: { undo: () => void; redo: () => void };
  blocks: Pick<API['blocks'], 'update' | 'delete'>;
  module: {
    blockManager: { blocks: Block[]; currentBlock?: Block };
    blockSelection: { selectBlock: (block: Block) => void };
    api: { methods: API };
    blocksAPI: Pick<API['blocks'], 'insertAt'>;
    blockSettings: { getTunesItems: (block: Block, common: Row[], tool?: Row[]) => Promise<Row[]> };
    yjsManager: { stopCapturing: () => void };
  };
}

let editor: Runtime | undefined;
let holder: HTMLDivElement | undefined;

const settle = (ms = 0): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, ms);
});

const BLOCKS: OutputBlockData[] = [
  { id: 'a', type: 'paragraph', data: { text: 'before' } },
  { id: 't', type: 'toggle', data: { text: 'Plan &amp; <b>dates</b>' }, content: ['c1', 'c2'] },
  { id: 'c1', type: 'toggle', parent: 't', data: { text: 'inside' }, content: ['g1'] },
  { id: 'g1', type: 'paragraph', parent: 'c1', data: { text: 'deep' } },
  { id: 'c2', type: 'paragraph', parent: 't', data: { text: 'last' } },
  { id: 'z', type: 'paragraph', data: { text: 'after' } },
];

const CALLOUT: OutputBlockData[] = [
  { id: 'box', type: 'callout', data: { emoji: '', textColor: null, backgroundColor: null }, content: ['l1', 'l2'] },
  { id: 'l1', type: 'paragraph', parent: 'box', data: { text: 'first line' }, content: ['l3'] },
  { id: 'l3', type: 'paragraph', parent: 'l1', data: { text: 'under it' } },
  { id: 'l2', type: 'paragraph', parent: 'box', data: { text: 'second line' } },
  { id: 'src', type: 'code', data: { code: 'a\nb', language: 'plain-text' } },
];

const boot = async (page: PageConfig, blocks: OutputBlockData[] = BLOCKS): Promise<Runtime> => {
  const instance = new Blok({
    holder,
    dataModel: 'hierarchical',
    tools: {
      paragraph: Paragraph,
      header: Header,
      toggle: Toggle,
      callout: Callout,
      code: Code,
      page: { class: PageTool, config: page },
    },
    data: { blocks: structuredClone(blocks) },
  } as never) as unknown as Runtime;

  editor = instance;
  await instance.isReady;
  await settle(50);
  instance.module.yjsManager.stopCapturing();

  return instance;
};

const blockOf = (instance: Runtime, id: string): Block => {
  const block = instance.module.blockManager.blocks.find((candidate) => candidate.id === id);

  if (block === undefined) {
    throw new Error(`no block ${id}`);
  }

  return block;
};

const turnRows = async (instance: Runtime, id: string): Promise<Row[]> => {
  const { blockManager, blockSettings } = instance.module;
  const block = blockOf(instance, id);

  blockManager.currentBlock = block;
  const items = await blockSettings.getTunesItems(block, []);

  return items.find((item) => item.name === 'convert-to')?.children?.items ?? [];
};

const turnIntoPage = async (instance: Runtime, id: string): Promise<void> => {
  const row = (await turnRows(instance, id)).find((item) => item.name === 'page');

  if (row === undefined) {
    throw new Error('no Page row');
  }
  await row.onActivate?.();
  await settle(50);
  instance.module.yjsManager.stopCapturing();
};

/** id, parent, type and data of every saved block. */
const saved = async (instance: Runtime): Promise<string> =>
  JSON.stringify((await instance.save()).blocks.map((block) => [block.id, block.parent ?? null, block.type, block.data]));

describe('Page in Turn into', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('NODE_ENV', 'test');
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(async () => {
    editor?.destroy();
    await settle();
    holder?.remove();
    editor = undefined;
    holder = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('stands after the headings, before the toggle', async () => {
    const instance = await boot({ turnIntoPage: true, create: vi.fn() });
    const names = (await turnRows(instance, 'a')).map((row) => row.name);

    expect(names).toContain('page');
    expect(names.indexOf('page')).toBeGreaterThan(names.indexOf('header-4'));
    expect(names.indexOf('page')).toBeLessThan(names.indexOf('toggle'));
  }, 30_000);

  it('is not there when the host did not turn it on, or cannot create pages', async () => {
    const instance = await boot({ create: vi.fn() });

    expect((await turnRows(instance, 'a')).map((row) => row.name)).not.toContain('page');
    instance.destroy();
    const second = await boot({ turnIntoPage: true });

    expect((await turnRows(second, 'a')).map((row) => row.name)).not.toContain('page');
  }, 30_000);

  it('names the page after the text, moves what is inside, and undoes as one step', async () => {
    const create = vi.fn().mockResolvedValue({ pageId: 'host-id' });
    const instance = await boot({ turnIntoPage: true, create });
    const before = await saved(instance);

    await turnIntoPage(instance, 't');

    expect(create).toHaveBeenCalledTimes(1);
    const init = create.mock.calls[0][0] as PageCreateInit;

    expect(init.title).toBe('Plan & dates');
    expect(init.document?.title).toBe('Plan & dates');
    expect(init.document?.blocks.map((block) => [block.id, block.parent ?? null])).toEqual([['c1', null], ['g1', 'c1'], ['c2', null]]);

    const after = await instance.save();

    expect(after.blocks.map((block) => [block.type, block.parent ?? null])).toEqual([['paragraph', null], ['page', null], ['paragraph', null]]);
    expect(after.blocks[1].data).toEqual({ pageId: 'host-id' });
    expect(instance.module.blockManager.blocks.find((block) => block.name === 'page')?.selected).toBe(true);

    instance.history.undo();
    await settle(50);
    expect(await saved(instance)).toBe(before);

    instance.history.redo();
    await settle(50);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['paragraph', 'page', 'paragraph']);
    expect(create).toHaveBeenCalledTimes(1);
  }, 30_000);

  it('changes nothing when the host cannot make the page', async () => {
    const instance = await boot({ turnIntoPage: true, create: vi.fn().mockRejectedValue(new Error('no')) });
    const before = await saved(instance);

    await turnIntoPage(instance, 't');

    expect(await saved(instance)).toBe(before);
  }, 30_000);

  /** Turns `t` into a page and changes the document before the host answers. */
  const changeMeanwhile = async (page: PageConfig, change: (instance: Runtime) => unknown): Promise<Runtime> => {
    const answer: { give?: () => void } = {};
    const create = vi.fn(() => new Promise<{ pageId: string }>((resolve) => {
      answer.give = () => resolve({ pageId: 'made' });
    }));
    const instance = await boot({ turnIntoPage: true, create, ...page });
    const row = (await turnRows(instance, 't')).find((item) => item.name === 'page');
    const done = row?.onActivate?.();

    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    await change(instance);
    answer.give?.();
    await done;
    await settle(50);

    return instance;
  };

  it('keeps a block whose content changed meanwhile, and gives the host the page to clean up', async () => {
    const discard = vi.fn();
    const rename = vi.fn();
    const instance = await changeMeanwhile({ discard, rename }, ({ blocks }) => blocks.update('c2', { text: 'typed meanwhile' }));
    const after = await instance.save();

    expect(after.blocks.map((block) => block.type)).not.toContain('page');
    expect(JSON.stringify(after.blocks.find((block) => block.id === 'c2')?.data)).toContain('typed meanwhile');
    expect(rename).not.toHaveBeenCalled();
    expect(discard.mock.calls).toEqual([['made']]);
  }, 30_000);

  it('gives the page newer words when only they changed, then puts the link in', async () => {
    const discard = vi.fn();
    const rename = vi.fn().mockResolvedValue(undefined);
    const instance = await changeMeanwhile({ discard, rename }, ({ blocks }) => blocks.update('t', { text: 'Newer <i>words</i>' }));

    expect(rename.mock.calls).toEqual([['made', 'Newer words']]);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['paragraph', 'page', 'paragraph']);
    expect(discard).not.toHaveBeenCalled();
  }, 30_000);

  /** The text field of `t`. jsdom does not reflect `contentEditable`, so `Block.inputs` is empty here. */
  const fieldOf = (instance: Runtime): HTMLElement => {
    const field = blockOf(instance, 't').holder.querySelector<HTMLElement>('[data-blok-toggle-content]');

    if (field === null) throw new Error('no field');

    return field;
  };

  /** Types at the end of `t`, as a browser reports it. */
  const typeAtEnd = (instance: Runtime, text: string): void => {
    const input = fieldOf(instance);

    input.focus();
    document.getSelection()?.selectAllChildren(input);
    document.getSelection()?.collapseToEnd();
    const init = { inputType: 'insertText', data: text, bubbles: true, cancelable: true };

    input.dispatchEvent(new InputEvent('beforeinput', init));
    input.append(text);
    document.getSelection()?.collapse(input, input.childNodes.length);
    input.dispatchEvent(new InputEvent('input', init));
  };

  it.each([
    ['in the same task', false],
    ['while an input method composes', true],
  ])('keeps words typed as the host answers, %s, in a step of their own', async (_case, composes) => {
    const rename = vi.fn().mockResolvedValue(undefined);
    const words = async (instance: Runtime): Promise<string> =>
      JSON.stringify((await instance.save()).blocks.find((block) => block.id === 't')?.data);
    const instance = await changeMeanwhile({ rename }, async (current) => {
      if (composes) {
        const input = fieldOf(current);

        input.focus();
        document.getSelection()?.selectAllChildren(input);
        document.getSelection()?.collapseToEnd();
        input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      }
      typeAtEnd(current, ' for May');
      // Past the key's own task, only the composition holds the step.
      if (composes) await settle(20);
    });

    document.body.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(rename.mock.calls).toEqual([['made', 'Plan & dates for May']]);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['paragraph', 'page', 'paragraph']);

    instance.history.undo();
    await settle(50);
    expect(await words(instance)).toContain('for May');

    instance.history.undo();
    await settle(50);
    expect(await words(instance)).not.toContain('for May');
    expect(await words(instance)).toContain('dates');

    instance.history.redo();
    await settle(50);
    instance.history.redo();
    await settle(50);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['paragraph', 'page', 'paragraph']);
  }, 30_000);

  it('gives the page words typed while it was renamed', async () => {
    const running: { instance?: Runtime } = {};
    const rename = vi.fn(async (_pageId: string, title: string) => {
      if (title === 'one') await running.instance?.blocks.update('t', { text: 'two' });
    });
    const instance = await changeMeanwhile({ rename }, (current) => {
      running.instance = current;

      return current.blocks.update('t', { text: 'one' });
    });

    expect(rename.mock.calls.map(([, title]) => title)).toEqual(['one', 'two']);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['paragraph', 'page', 'paragraph']);
  }, 30_000);

  it.each([
    ['has no rename', undefined],
    ['cannot rename', vi.fn().mockRejectedValue(new Error('no'))],
  ])('keeps a block with newer words when the host %s', async (_case, rename) => {
    const discard = vi.fn();
    const instance = await changeMeanwhile({ discard, rename }, ({ blocks }) => blocks.update('t', { text: 'newer' }));
    const after = await instance.save();

    expect(after.blocks.map((block) => block.type)).not.toContain('page');
    expect(JSON.stringify(after.blocks.find((block) => block.id === 't')?.data)).toContain('newer');
    expect(discard.mock.calls).toEqual([['made']]);
  }, 30_000);

  it('gives the host the page when the block is gone', async () => {
    const discard = vi.fn().mockRejectedValue(new Error('no'));
    const instance = await changeMeanwhile({ discard }, (current) => current.blocks.delete(1, false));

    expect((await instance.save()).blocks.map((block) => block.type)).not.toContain('page');
    expect(discard.mock.calls).toEqual([['made']]);
  }, 30_000);

  it('gives the host the page when the link cannot be put in', async () => {
    const discard = vi.fn();
    const instance = await boot({ turnIntoPage: true, create: vi.fn().mockResolvedValue({ pageId: 'made' }), discard });

    vi.spyOn(instance.module.blocksAPI, 'insertAt').mockImplementation(() => {
      throw new Error('no');
    });
    await turnIntoPage(instance, 't');

    expect((await instance.save()).blocks.map((block) => block.id)).toEqual(BLOCKS.map((block) => block.id));
    expect(discard.mock.calls).toEqual([['made']]);
  }, 30_000);

  it('is not offered for several blocks at once', async () => {
    const instance = await boot({ turnIntoPage: true, create: vi.fn() });

    instance.module.blockSelection.selectBlock(blockOf(instance, 'a'));
    instance.module.blockSelection.selectBlock(blockOf(instance, 'z'));

    expect((await turnRows(instance, 'a')).map((row) => row.name)).not.toContain('page');
  }, 30_000);

  it('names the page after the first line of a callout, which leaves the content', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const instance = await boot({ turnIntoPage: true, create }, CALLOUT);

    await turnIntoPage(instance, 'box');

    const init = create.mock.calls[0][0] as PageCreateInit;

    expect(init.title).toBe('first line');
    expect(init.document?.blocks.map((block) => [block.id, block.parent ?? null])).toEqual([['l3', null], ['l2', null]]);
    expect((await instance.save()).blocks.map((block) => block.type)).toEqual(['page', 'code']);
  }, 30_000);

  it('is not offered on code, whose lines are no title', async () => {
    const instance = await boot({ turnIntoPage: true, create: vi.fn() }, CALLOUT);

    expect((await turnRows(instance, 'src')).map((row) => row.name)).not.toContain('page');
  }, 30_000);

  it('is in the text toolbar too', async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const instance = await boot({ turnIntoPage: true, create });
    const text = blockOf(instance, 'a').holder.querySelector('[data-blok-tool="paragraph"]')?.firstChild;

    if (text === null || text === undefined) {
      throw new Error('no text');
    }
    document.getSelection()?.selectAllChildren(text.parentElement ?? text);
    const menu = await new ConvertInlineTool({ api: instance.module.api.methods }).render() as Row;
    const row = menu.children?.items.find((item) => item.name === 'page');

    expect(row).toBeDefined();
    await row?.onActivate?.();
    await settle(50);

    expect((create.mock.calls[0][0] as PageCreateInit).title).toBe('before');
    expect((await instance.save()).blocks[0].type).toBe('page');
  }, 30_000);
});
