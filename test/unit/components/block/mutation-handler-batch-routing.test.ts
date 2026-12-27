import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BlokEventMap } from '../../../../src/components/events';
import { RedactorDomChanged } from '../../../../src/components/events';
import { MutationHandler } from '../../../../src/components/block/mutation-handler';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import { isMutationBelongsToElement } from '../../../../src/components/utils/mutations';

const record = (fields: Partial<MutationRecord> & Pick<MutationRecord, 'type' | 'target'>): MutationRecord => ({
  addedNodes: [] as unknown as NodeList,
  removedNodes: [] as unknown as NodeList,
  previousSibling: null,
  nextSibling: null,
  attributeName: null,
  attributeNamespace: null,
  oldValue: null,
  ...fields,
});

const nodes = (...list: Node[]): NodeList => list as unknown as NodeList;

/**
 * Every block watches every DOM batch. A table adds a row of cell blocks per
 * drag step, so the batch must not be re-scanned once per block in the editor.
 */
describe('MutationHandler — one batch, many blocks', () => {
  let bus: EventsDispatcher<BlokEventMap>;
  let handlers: MutationHandler[];

  beforeEach(() => {
    vi.clearAllMocks();
    bus = new EventsDispatcher<BlokEventMap>();
    handlers = [];
  });

  afterEach(() => {
    handlers.forEach(handler => handler.destroy());
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const watch = (tool: Element): ReturnType<typeof vi.fn> => {
    const onMutation = vi.fn();
    const handler = new MutationHandler(() => tool as HTMLElement, bus, onMutation);

    handler.watch();
    handlers.push(handler);

    return onMutation;
  };

  it('hands each block exactly the records that belong to it, in order', () => {
    const table = document.createElement('div');
    const cellA = document.createElement('div');
    const cellB = document.createElement('div');
    const holderB = document.createElement('div');
    const text = document.createTextNode('hi');
    const removedTool = document.createElement('div');
    const outside = document.createElement('div');

    cellA.appendChild(text);
    holderB.appendChild(cellB);
    table.append(cellA, holderB);
    document.body.append(table, outside);

    const tools = [table, cellA, cellB, removedTool, outside];
    const mutations = [
      record({ type: 'characterData', target: text }),
      record({ type: 'attributes', target: cellB, attributeName: 'data-blok-empty' }),
      record({ type: 'attributes', target: cellB, attributeName: 'class' }),
      record({ type: 'childList', target: table, addedNodes: nodes(holderB) }),
      record({ type: 'childList', target: outside, removedNodes: nodes(removedTool) }),
      record({ type: 'childList', target: cellA, addedNodes: nodes(cellA) }),
      record({ type: 'attributes', target: document.body, attributeName: 'style' }),
    ];
    const spies = tools.map(watch);

    bus.emit(RedactorDomChanged, { mutations });

    tools.forEach((tool, index) => {
      const expected = mutations.filter(mutation => isMutationBelongsToElement(mutation, tool));

      if (expected.length === 0) {
        expect(spies[index]).not.toHaveBeenCalled();
      } else {
        expect(spies[index]).toHaveBeenCalledExactlyOnceWith(expected);
      }
    });
  });

  describe('selecting many blocks inside a block', () => {
    const cells = (size: number): { table: HTMLElement; holders: HTMLElement[]; contents: HTMLElement[] } => {
      const table = document.body.appendChild(document.createElement('div'));
      const holders = Array.from({ length: size }, () => table.appendChild(document.createElement('div')));
      const contents = holders.map((holder) => holder.appendChild(document.createElement('div')));

      holders.forEach((holder) => holder.setAttribute('data-blok-element', ''));
      contents.forEach((content) => content.setAttribute('data-blok-element-content', ''));

      return { table, holders, contents };
    };
    const marks = ({ holders, contents }: ReturnType<typeof cells>): MutationRecord[] => [
      ...holders.flatMap((target) => ['data-blok-selected', 'data-blok-plate-leaving'].map((attributeName) => record({ type: 'attributes', target, attributeName }))),
      ...contents.map((target) => record({ type: 'attributes', target, attributeName: 'data-blok-plate' })),
    ];

    it('asks no element about the marks', () => {
      const page = cells(40);
      const mutations = marks(page);
      const onMutation = watch(page.table);
      const asked = [vi.spyOn(Element.prototype, 'closest'), vi.spyOn(Element.prototype, 'matches')];

      bus.emit(RedactorDomChanged, { mutations });

      expect(asked.flatMap(({ mock }) => mock.calls)).toEqual([]);
      expect(onMutation).not.toHaveBeenCalled();
    });

    it('still reports the same attribute on an element of a tool, and every other change', () => {
      const page = cells(2);
      const own = page.contents[0].appendChild(document.createElement('div'));
      const others = [
        record({ type: 'attributes', target: own, attributeName: 'data-blok-selected' }),
        record({ type: 'attributes', target: page.holders[0], attributeName: 'data-host' }),
        record({ type: 'attributes', target: page.holders[0], attributeName: 'data-blok-selected-by-host' }),
        record({ type: 'attributes', target: page.contents[0], attributeName: 'data-blok-plate-note' }),
        record({ type: 'childList', target: page.contents[0], addedNodes: nodes(own) }),
        record({ type: 'attributes', target: page.contents[0], attributeName: 'class' }),
      ];
      const onMutation = watch(page.table);

      bus.emit(RedactorDomChanged, { mutations: [...marks(page), ...others] });

      expect(onMutation).toHaveBeenCalledExactlyOnceWith(others);
    });
  });

  it('looks for the text above each labeled element once, however many share it', () => {
    const asks = (size: number): number => {
      const tool = document.body.appendChild(document.createElement('div'));
      const labeled = Array.from({ length: size }, () => tool.appendChild(document.createElement('button')));
      const onMutation = watch(tool);
      const closest = vi.spyOn(Element.prototype, 'closest');
      const matches = vi.spyOn(Element.prototype, 'matches');
      const aboveTool = (): number => matches.mock.contexts.filter((element) => element === document.body).length;

      bus.emit(RedactorDomChanged, {
        mutations: labeled.flatMap((target) => ['role', 'aria-label'].map((attributeName) => record({ type: 'attributes', target, attributeName }))),
      });

      const count = closest.mock.calls.length + aboveTool();

      expect(onMutation).toHaveBeenCalledTimes(1);
      closest.mockRestore();
      matches.mockRestore();

      return count;
    };

    // One look for the text, one for Blok's own parts.
    expect([asks(5), asks(50)]).toEqual([2, 2]);
  });

  it('asks each element above a list of moved blocks once, not once per moved block', () => {
    const asks = (depth: number): number => {
      const tool = document.createElement('div');
      const free = Array.from({ length: depth }).reduce<HTMLElement>((parent) => parent.appendChild(document.createElement('div')), tool);
      const moved = Array.from({ length: 50 }, () => free.appendChild(document.createElement('div')));

      tool.setAttribute('data-blok-mutation-free', 'true');
      document.body.append(tool);

      const closest = Element.prototype.closest;
      const steps = { count: 0 };
      const step = vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
        steps.count++;

        return closest.call(this, selector) === this;
      });
      const walk = vi.spyOn(Element.prototype, 'closest').mockImplementation(function (this: Element, selector) {
        const found = closest.call(this, selector);
        const walked: { at: Element | null } = { at: this };

        while (walked.at !== null && walked.at !== found) {
          steps.count++;
          walked.at = walked.at.parentElement;
        }

        return found;
      });
      const handler = new MutationHandler(() => tool, bus, (mutations) => {
        expect(handler.handleMutation(mutations).shouldFireUpdate).toBe(false);
      });

      handler.watch();
      bus.emit(RedactorDomChanged, { mutations: moved.map((node) => record({ type: 'childList', target: free, addedNodes: nodes(node) })) });
      handler.destroy();
      step.mockRestore();
      walk.mockRestore();

      return steps.count;
    };
    const shallow = asks(2);

    // Two rules walk up: what Blok draws, and what is no part of the block.
    expect(asks(22) - shallow).toBeLessThanOrEqual(2 * 20);
  });

  it('reads a record a fixed number of times however many blocks watch', () => {
    const readsFor = (blocks: number): number => {
      const tools = Array.from({ length: blocks }, () => document.body.appendChild(document.createElement('div')));
      const target = tools[0].appendChild(document.createElement('span'));
      const reads = { count: 0 };
      const counted = record({ type: 'childList', target });

      Object.defineProperty(counted, 'target', {
        get: () => {
          reads.count++;

          return target;
        },
      });

      tools.forEach(watch);
      bus.emit(RedactorDomChanged, { mutations: [counted] });
      handlers.forEach(handler => handler.destroy());
      handlers = [];

      return reads.count;
    };

    expect(readsFor(100)).toBe(readsFor(1));
  });
});

/**
 * A 100x100 table resize mounts ~10k cell blocks in one batch with ~1M
 * records. Routing must cost about one step per distinct node, not one
 * ancestor walk per record.
 */
describe('MutationHandler — routing cost of a big batch', () => {
  let bus: EventsDispatcher<BlokEventMap>;
  let handlers: MutationHandler[];

  beforeEach(() => {
    vi.clearAllMocks();
    bus = new EventsDispatcher<BlokEventMap>();
    handlers = [];
  });

  afterEach(() => {
    handlers.forEach(handler => handler.destroy());
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  const watch = (getTool: () => HTMLElement): ReturnType<typeof vi.fn> => {
    const onMutation = vi.fn();
    const handler = new MutationHandler(getTool, bus, onMutation);

    handler.watch();
    handlers.push(handler);

    return onMutation;
  };

  it('walks each ancestor once per batch, not once per record', () => {
    const depth = 30;
    const top = Array.from({ length: depth }).reduce<HTMLElement>((parent) => {
      return parent.appendChild(document.createElement('div'));
    }, document.body);
    const table = top.appendChild(document.createElement('div'));
    const cells = Array.from({ length: 100 }, () => table.appendChild(document.createElement('div')));
    const mutations = cells.flatMap(cell => Array.from({ length: 50 }, () => record({ type: 'attributes', target: cell, attributeName: 'data-x' })));
    const tableSpy = watch(() => table);

    cells.forEach(cell => watch(() => cell));

    const parentReads = vi.spyOn(Node.prototype, 'parentNode', 'get');

    bus.emit(RedactorDomChanged, { mutations });

    // 100 cells + table + the chain above it + body/html/document.
    expect(parentReads.mock.calls.length).toBeLessThan(cells.length + depth + 10);
    expect(tableSpy).toHaveBeenCalledExactlyOnceWith(mutations);
  });

  it('still routes a record to a tool element an earlier block swapped during the same batch', () => {
    const toolA = document.body.appendChild(document.createElement('div'));
    const oldB = document.body.appendChild(document.createElement('div'));
    const newB = document.body.appendChild(document.createElement('div'));
    const state = { toolB: oldB };
    const editA = record({ type: 'attributes', target: toolA, attributeName: 'class' });
    const editB = record({ type: 'characterData', target: newB.appendChild(document.createTextNode('x')) });

    watch(() => toolA).mockImplementation(() => {
      state.toolB = newB;
    });
    const spyB = watch(() => state.toolB);

    bus.emit(RedactorDomChanged, { mutations: [editA, editB] });

    expect(spyB).toHaveBeenCalledExactlyOnceWith([editB]);
  });

  it('subscribes to the bus once however many blocks watch', () => {
    const on = vi.spyOn(bus, 'on');
    const tools = Array.from({ length: 50 }, () => document.body.appendChild(document.createElement('div')));

    tools.forEach(tool => watch(() => tool));

    expect(on).toHaveBeenCalledTimes(1);
  });

  it('skips a block an earlier one stopped watching, and one that started watching during the batch', () => {
    const toolA = document.body.appendChild(document.createElement('div'));
    const toolB = document.body.appendChild(document.createElement('div'));
    const toolC = document.body.appendChild(document.createElement('div'));
    const mutations = [toolA, toolB, toolC].map(target => record({ type: 'attributes', target, attributeName: 'class' }));
    const late: Array<ReturnType<typeof vi.fn>> = [];

    watch(() => toolA).mockImplementation(() => {
      handlers[1].unwatch();
      late.push(watch(() => toolC));
    });
    const spyB = watch(() => toolB);

    bus.emit(RedactorDomChanged, { mutations });

    expect(spyB).not.toHaveBeenCalled();
    expect(late[0]).not.toHaveBeenCalled();
  });

  it('calls blocks in the order they started watching, not in record order', () => {
    const outer = document.body.appendChild(document.createElement('div'));
    const inner = outer.appendChild(document.createElement('div'));
    const order: string[] = [];

    watch(() => outer).mockImplementation(() => order.push('outer'));
    watch(() => inner).mockImplementation(() => order.push('inner'));
    handlers[0].unwatch();
    handlers[0].watch();

    bus.emit(RedactorDomChanged, { mutations: [record({ type: 'attributes', target: inner, attributeName: 'class' })] });

    expect(order).toEqual(['inner', 'outer']);
  });

  it('looks for a replaced tool root only in records that removed nodes', () => {
    const tool = document.body.appendChild(document.createElement('div'));
    const reads = { count: 0 };
    const attributeRecords = Array.from({ length: 1000 }, () => {
      const counted = record({ type: 'attributes', target: tool, attributeName: 'data-x' });

      Object.defineProperty(counted, 'removedNodes', {
        get: () => {
          reads.count++;

          return nodes();
        },
      });

      return counted;
    });
    const replacement = document.createElement('div');
    const swap = record({ type: 'childList', target: document.body, removedNodes: nodes(tool), addedNodes: nodes(replacement) });
    const handler = new MutationHandler(() => tool, null, vi.fn());

    expect(handler.detectToolRootChange([...attributeRecords, swap])).toBe(replacement);
    expect(reads.count).toBe(0);
  });
});

describe('MutationHandler — placeholder writes are not edits', () => {
  let bus: EventsDispatcher<BlokEventMap>;
  let handlers: MutationHandler[];

  beforeEach(() => {
    vi.clearAllMocks();
    bus = new EventsDispatcher<BlokEventMap>();
    handlers = [];
  });

  afterEach(() => {
    handlers.forEach(handler => handler.destroy());
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it.each(['data-blok-placeholder-active', 'data-blok-placeholder-visible'])('a container stripping %s from new cell blocks fires no block change', (attributeName) => {
    const tools = Array.from({ length: 20 }, () => document.body.appendChild(document.createElement('div')));
    const spies = tools.map((tool) => {
      const onMutation = vi.fn();
      const handler = new MutationHandler(() => tool, bus, onMutation);

      handler.watch();
      handlers.push(handler);

      return onMutation;
    });

    bus.emit(RedactorDomChanged, { mutations: tools.map(target => record({ type: 'attributes', target, attributeName })) });

    spies.forEach(spy => expect(spy).not.toHaveBeenCalled());
  });

  describe('blocks that give their holder', () => {
    const watchHeld = (): { holder: HTMLElement; tool: HTMLElement; element: ReturnType<typeof vi.fn>; onMutation: ReturnType<typeof vi.fn> } => {
      const holder = document.body.appendChild(document.createElement('div'));
      const tool = holder.appendChild(document.createElement('div'));
      const element = vi.fn(() => tool);
      const onMutation = vi.fn();
      const handler = new MutationHandler(element, bus, onMutation, holder);

      handler.watch();
      handlers.push(handler);

      return { holder, tool, element, onMutation };
    };

    it('asks only the changed block, however many watch', () => {
      const [first, second] = [watchHeld(), watchHeld()];
      const change = record({ type: 'childList', target: second.tool.appendChild(document.createElement('b')) });

      bus.emit(RedactorDomChanged, { mutations: [ change ] });

      expect(second.onMutation).toHaveBeenCalledExactlyOnceWith([ change ]);
      expect(first.element).not.toHaveBeenCalled();
    });

    it('reaches a parent block, in the order the blocks started watching', () => {
      const [child, parent] = [watchHeld(), watchHeld()];
      const calls: string[] = [];

      parent.tool.append(child.holder);
      child.onMutation.mockImplementation(() => calls.push('child'));
      parent.onMutation.mockImplementation(() => calls.push('parent'));
      bus.emit(RedactorDomChanged, { mutations: [ record({ type: 'childList', target: child.tool }) ] });

      expect(calls).toEqual(['child', 'parent']);
    });

    it('still reaches a block whose tool element left its holder', () => {
      const block = watchHeld();
      const change = record({ type: 'childList', target: block.tool });

      block.tool.remove();
      bus.emit(RedactorDomChanged, { mutations: [ change ] });

      expect(block.onMutation).toHaveBeenCalledExactlyOnceWith([ change ]);
    });

    it('stops when the block stops watching', () => {
      const block = watchHeld();

      handlers[0].destroy();
      bus.emit(RedactorDomChanged, { mutations: [ record({ type: 'childList', target: block.tool }) ] });

      expect(block.onMutation).not.toHaveBeenCalled();
    });
  });
});
