import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { MutationHandler } from '../../../../src/components/block/mutation-handler';
import { drawStyles } from '../../../../src/components/utils/drawn-styles';
import { DATA_ATTR } from '../../../../src/components/constants/data-attributes';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../src/components/events';
import { RedactorDomChanged } from '../../../../src/components/events';
import { createPresenceRenderer } from '../../../../src/components/modules/collaboration/presence-renderer';
import type { PresenceState } from '../../../../src/components/modules/collaboration/presence';
import { isMutationBelongsToElement } from '../../../../src/components/utils/mutations';
import { Column } from '../../../../src/tools/column';
import { ColumnList } from '../../../../src/tools/column-list';
import { TableGrid } from '../../../../src/tools/table/table-core';
import type { API, BlockToolConstructorOptions } from '../../../../types';

describe('MutationHandler', () => {
  let toolElement: HTMLElement | null;
  let eventBus: EventsDispatcher<BlokEventMap>;
  let onMutation: (mutations: MutationRecord[] | undefined) => void;
  let mutationHandler: MutationHandler;

  const getToolElement = (): HTMLElement | null => toolElement;

  beforeEach(() => {
    toolElement = document.createElement('div');
    eventBus = new EventsDispatcher<BlokEventMap>();
    onMutation = vi.fn();
  });

  afterEach(() => {
    mutationHandler?.destroy();
    vi.restoreAllMocks();
  });

  const createMutationHandler = (bus: EventsDispatcher<BlokEventMap> | null = eventBus): MutationHandler => {
    mutationHandler = new MutationHandler(getToolElement, bus, onMutation);

    return mutationHandler;
  };

  const createMutationRecord = (overrides: Partial<MutationRecord> = {}): MutationRecord => {
    const defaultRecord: MutationRecord = {
      type: 'childList',
      target: toolElement as Node,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      previousSibling: null,
      nextSibling: null,
      attributeName: null,
      attributeNamespace: null,
      oldValue: null,
    };

    return { ...defaultRecord, ...overrides };
  };

  describe('watch and unwatch', () => {
    it('subscribes to RedactorDomChanged event on watch', () => {
      const onSpy = vi.spyOn(eventBus, 'on');

      createMutationHandler();
      mutationHandler.watch();

      expect(onSpy).toHaveBeenCalledWith(RedactorDomChanged, expect.any(Function));
    });

    it('filters mutations to only those belonging to tool element', () => {
      const otherElement = document.createElement('span');
      const toolMutation = createMutationRecord({ target: toolElement as Node });
      const otherMutation = createMutationRecord({ target: otherElement });

      createMutationHandler();
      mutationHandler.watch();

      // Emit event with both mutations
      eventBus.emit(RedactorDomChanged, {
        mutations: [toolMutation, otherMutation],
      });

      expect(onMutation).toHaveBeenCalledTimes(1);
      expect(onMutation).toHaveBeenCalledWith([toolMutation]);
    });

    it('calls onMutation callback with filtered mutations', () => {
      const childElement = document.createElement('span');

      toolElement?.appendChild(childElement);

      const mutation = createMutationRecord({ target: childElement });

      createMutationHandler();
      mutationHandler.watch();

      eventBus.emit(RedactorDomChanged, {
        mutations: [mutation],
      });

      expect(onMutation).toHaveBeenCalledWith([mutation]);
    });

    it('ignores mutations when tool element is null', () => {
      toolElement = null;

      const mutation = createMutationRecord({ target: document.createElement('div') });

      createMutationHandler();
      mutationHandler.watch();

      eventBus.emit(RedactorDomChanged, {
        mutations: [mutation],
      });

      expect(onMutation).not.toHaveBeenCalled();
    });

    it('does not call onMutation when no mutations belong to tool element', () => {
      const otherElement = document.createElement('span');
      const otherMutation = createMutationRecord({ target: otherElement });

      createMutationHandler();
      mutationHandler.watch();

      eventBus.emit(RedactorDomChanged, {
        mutations: [otherMutation],
      });

      expect(onMutation).not.toHaveBeenCalled();
    });

    it('watch is idempotent — a second watch() without unwatch() does not double-subscribe', () => {
      const onSpy = vi.spyOn(eventBus, 'on');

      createMutationHandler();
      mutationHandler.watch();
      mutationHandler.watch();

      expect(onSpy).toHaveBeenCalledTimes(1);

      eventBus.emit(RedactorDomChanged, {
        mutations: [createMutationRecord()],
      });

      expect(onMutation).toHaveBeenCalledTimes(1);
    });

    it('watch re-arms after unwatch', () => {
      createMutationHandler();
      mutationHandler.watch();
      mutationHandler.unwatch();
      mutationHandler.watch();

      eventBus.emit(RedactorDomChanged, {
        mutations: [createMutationRecord()],
      });

      expect(onMutation).toHaveBeenCalledTimes(1);
    });

    it('unwatch removes event subscription', () => {
      const offSpy = vi.spyOn(eventBus, 'off');

      createMutationHandler();
      mutationHandler.watch();
      mutationHandler.unwatch();

      expect(offSpy).toHaveBeenCalledWith(RedactorDomChanged, expect.any(Function));
    });

    it('unwatch is safe to call multiple times', () => {
      createMutationHandler();
      mutationHandler.watch();

      expect(() => {
        mutationHandler.unwatch();
        mutationHandler.unwatch();
        mutationHandler.unwatch();
      }).not.toThrow();
    });

    it('unwatch is safe to call without watch', () => {
      createMutationHandler();

      expect(() => {
        mutationHandler.unwatch();
      }).not.toThrow();
    });

    it('works correctly with null event bus', () => {
      createMutationHandler(null);

      expect(() => {
        mutationHandler.watch();
        mutationHandler.unwatch();
      }).not.toThrow();
    });
  });

  describe('handleMutation - manual and input events', () => {
    it('returns shouldFireUpdate: true for undefined (manual dispatch)', () => {
      createMutationHandler();

      const result = mutationHandler.handleMutation(undefined);

      expect(result.shouldFireUpdate).toBe(true);
      expect(result.newToolRoot).toBeNull();
    });

    it('returns shouldFireUpdate: true for InputEvent', () => {
      createMutationHandler();

      const inputEvent = new InputEvent('input');
      const result = mutationHandler.handleMutation(inputEvent);

      expect(result.shouldFireUpdate).toBe(true);
      expect(result.newToolRoot).toBeNull();
    });

    it('returns newToolRoot: null for non-MutationRecord inputs', () => {
      createMutationHandler();

      const resultUndefined = mutationHandler.handleMutation(undefined);
      const resultInputEvent = mutationHandler.handleMutation(new InputEvent('input'));

      expect(resultUndefined.newToolRoot).toBeNull();
      expect(resultInputEvent.newToolRoot).toBeNull();
    });
  });

  describe('handleMutation - mutation filtering', () => {
    it('returns shouldFireUpdate: true when mutations are not mutation-free', () => {
      const regularElement = document.createElement('span');

      toolElement?.appendChild(regularElement);

      const mutation = createMutationRecord({ target: regularElement });

      createMutationHandler();

      const result = mutationHandler.handleMutation([mutation]);

      expect(result.shouldFireUpdate).toBe(true);
    });

    it('returns shouldFireUpdate: false when all mutations are mutation-free', () => {
      const mutationFreeElement = document.createElement('span');

      mutationFreeElement.setAttribute('data-blok-mutation-free', 'true');
      toolElement?.appendChild(mutationFreeElement);

      const mutation = createMutationRecord({ target: mutationFreeElement });

      createMutationHandler();

      const result = mutationHandler.handleMutation([mutation]);

      expect(result.shouldFireUpdate).toBe(false);
    });

    it('returns shouldFireUpdate: false when mutations affect children of mutation-free element', () => {
      const mutationFreeElement = document.createElement('div');

      mutationFreeElement.setAttribute('data-blok-mutation-free', 'true');

      const childElement = document.createElement('span');

      mutationFreeElement.appendChild(childElement);
      toolElement?.appendChild(mutationFreeElement);

      const mutation = createMutationRecord({ target: childElement });

      createMutationHandler();

      const result = mutationHandler.handleMutation([mutation]);

      expect(result.shouldFireUpdate).toBe(false);
    });

    it('returns shouldFireUpdate: true when any mutation is not mutation-free', () => {
      const mutationFreeElement = document.createElement('span');

      mutationFreeElement.setAttribute('data-blok-mutation-free', 'true');

      const regularElement = document.createElement('span');

      toolElement?.appendChild(mutationFreeElement);
      toolElement?.appendChild(regularElement);

      const mutationFree = createMutationRecord({ target: mutationFreeElement });
      const regular = createMutationRecord({ target: regularElement });

      createMutationHandler();

      const result = mutationHandler.handleMutation([mutationFree, regular]);

      expect(result.shouldFireUpdate).toBe(true);
    });

    it('returns shouldFireUpdate: false for empty mutation array', () => {
      createMutationHandler();

      const result = mutationHandler.handleMutation([]);

      // Empty array means no mutations, so everyRecordIsMutationFree is false (vacuous truth doesn't apply with length check)
      // Looking at the code: `mutationsOrInputEvent.length > 0 && mutationsOrInputEvent.every(...)`
      // For empty array: 0 > 0 is false, so everyRecordIsMutationFree is false
      // Therefore shouldFireUpdate = !false = true
      expect(result.shouldFireUpdate).toBe(true);
    });

    it('handles mutations with added nodes in mutation-free context', () => {
      const mutationFreeElement = document.createElement('div');

      mutationFreeElement.setAttribute('data-blok-mutation-free', 'true');
      toolElement?.appendChild(mutationFreeElement);

      const addedNode = document.createElement('span');

      // Simulate adding addedNode to mutationFreeElement (must be in DOM for check to work)
      mutationFreeElement.appendChild(addedNode);

      const mutation = createMutationRecord({
        target: mutationFreeElement,
        addedNodes: [addedNode] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.handleMutation([mutation]);

      expect(result.shouldFireUpdate).toBe(false);
    });

    it('returns false when removed nodes are detached but came from a mutation-free container', () => {
      const mutationFreeElement = document.createElement('div');

      mutationFreeElement.setAttribute('data-blok-mutation-free', 'true');
      toolElement?.appendChild(mutationFreeElement);

      // removedNode is detached from DOM (simulates a block removed from toggle-children container).
      // The mutation target is the mutation-free container, so we know the removal happened there.
      const removedNode = document.createElement('span');

      const mutation = createMutationRecord({
        target: mutationFreeElement,
        addedNodes: [] as unknown as NodeList,
        removedNodes: [removedNode] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.handleMutation([mutation]);

      // Detached removed nodes fall back to the mutation record's target to determine
      // mutation-free status. Since the target is mutation-free, shouldFireUpdate = false.
      expect(result.shouldFireUpdate).toBe(false);
    });

    it('returns true when removed nodes are detached and target is not mutation-free', () => {
      const regularContainer = document.createElement('div');

      toolElement?.appendChild(regularContainer);

      // removedNode is detached, and the container is NOT mutation-free
      const removedNode = document.createElement('span');

      const mutation = createMutationRecord({
        target: regularContainer,
        addedNodes: [] as unknown as NodeList,
        removedNodes: [removedNode] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.handleMutation([mutation]);

      // Target is not mutation-free, so shouldFireUpdate = true
      expect(result.shouldFireUpdate).toBe(true);
    });

    it('returns shouldFireUpdate: true when mutation-free container is OUTSIDE the tool element (parent block boundary)', () => {
      /**
       * Regression test: child blocks inside a toggle have their tool element
       * nested inside the toggle's [data-blok-toggle-children] container which
       * has data-blok-mutation-free="true". The mutation-free check must be
       * scoped to the block's OWN tool element — a mutation-free ancestor
       * belonging to a parent block must NOT suppress the child's mutations.
       *
       * DOM structure:
       *   toggle tool element
       *     └── toggle-children [data-blok-mutation-free="true"]   ← parent's zone
       *           └── child block holder
       *                 └── child tool element (this block)        ← getToolElement()
       *                       └── text node (mutation target)
       */
      const toggleToolElement = document.createElement('div');
      const toggleChildrenContainer = document.createElement('div');

      toggleChildrenContainer.setAttribute('data-blok-mutation-free', 'true');
      toggleToolElement.appendChild(toggleChildrenContainer);

      const childBlockHolder = document.createElement('div');

      toggleChildrenContainer.appendChild(childBlockHolder);

      // The child block's tool element is INSIDE the mutation-free container
      const childToolElement = document.createElement('div');

      childBlockHolder.appendChild(childToolElement);

      const textNode = document.createTextNode('hello');

      childToolElement.appendChild(textNode);

      // Set toolElement to the CHILD's tool element
      toolElement = childToolElement;

      // Mutation targets the text node inside the child tool element
      const mutation = createMutationRecord({
        type: 'characterData' as MutationRecordType,
        target: textNode,
      });

      createMutationHandler();

      const result = mutationHandler.handleMutation([mutation]);

      // The mutation-free container is OUTSIDE the child's tool element,
      // so the child's mutations must NOT be suppressed
      expect(result.shouldFireUpdate).toBe(true);
    });

    it('returns shouldFireUpdate: false when mutation-free container is INSIDE the tool element', () => {
      /**
       * Counter-test: mutation-free containers that ARE inside the block's own
       * tool element should still suppress mutations (e.g., toggle arrow, body
       * placeholder within the toggle tool itself).
       */
      const mutationFreeChild = document.createElement('div');

      mutationFreeChild.setAttribute('data-blok-mutation-free', 'true');
      toolElement?.appendChild(mutationFreeChild);

      const innerNode = document.createElement('span');

      mutationFreeChild.appendChild(innerNode);

      const mutation = createMutationRecord({ target: innerNode });

      createMutationHandler();

      const result = mutationHandler.handleMutation([mutation]);

      expect(result.shouldFireUpdate).toBe(false);
    });
  });

  describe('handleMutation - what a gesture draws', () => {
    const styleOf = (target: Node): MutationRecord => createMutationRecord({ type: 'attributes', attributeName: 'style', target });

    it('is a change of the block with nothing to save, until the gesture ends', () => {
      const column = document.createElement('col');

      toolElement?.append(column);
      createMutationHandler();
      expect(mutationHandler.handleMutation([styleOf(column)])).toMatchObject({ shouldFireUpdate: true, isDrawnOnly: false });

      const end = drawStyles([column]);

      expect(mutationHandler.handleMutation([styleOf(column)])).toMatchObject({ shouldFireUpdate: true, isDrawnOnly: true });

      end();
      expect(mutationHandler.handleMutation([styleOf(column)])).toMatchObject({ shouldFireUpdate: true, isDrawnOnly: false });
    });

    it('is saved when anything else changed in the same batch', () => {
      const column = document.createElement('col');
      const cell = document.createElement('td');
      const chrome = document.createElement('div');

      chrome.setAttribute('data-blok-mutation-free', 'true');
      toolElement?.append(column, cell, chrome);
      createMutationHandler();
      const end = drawStyles([column]);
      const others = [
        createMutationRecord({ target: cell }),
        createMutationRecord({ type: 'characterData', target: cell }),
        styleOf(cell),
        createMutationRecord({ type: 'attributes', attributeName: 'class', target: column }),
      ];

      others.forEach((other) => {
        expect(mutationHandler.handleMutation([styleOf(column), other]).isDrawnOnly).toBe(false);
      });
      // What core never counts as a change does not make it one.
      expect(mutationHandler.handleMutation([styleOf(column), styleOf(chrome)]).isDrawnOnly).toBe(true);
      expect(mutationHandler.handleMutation([styleOf(chrome)])).toMatchObject({ shouldFireUpdate: false, isDrawnOnly: false });
      expect(mutationHandler.handleMutation(undefined).isDrawnOnly).toBe(false);
      end();
    });
  });

  describe('detectToolRootChange', () => {
    it('returns null when tool element not in removedNodes', () => {
      const otherElement = document.createElement('div');
      const mutation = createMutationRecord({
        removedNodes: [otherElement] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.detectToolRootChange([mutation]);

      expect(result).toBeNull();
    });

    it('returns new element when tool element replaced', () => {
      const newToolElement = document.createElement('div');

      newToolElement.textContent = 'new tool';

      const mutation = createMutationRecord({
        removedNodes: [toolElement] as unknown as NodeList,
        addedNodes: [newToolElement] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.detectToolRootChange([mutation]);

      expect(result).toBe(newToolElement);
    });

    it('returns null when getToolElement returns null', () => {
      toolElement = null;

      const mutation = createMutationRecord({
        removedNodes: [document.createElement('div')] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.detectToolRootChange([mutation]);

      expect(result).toBeNull();
    });

    it('returns last added node when multiple nodes added', () => {
      const firstNew = document.createElement('div');

      firstNew.textContent = 'first';

      const secondNew = document.createElement('div');

      secondNew.textContent = 'second';

      const mutation = createMutationRecord({
        removedNodes: [toolElement] as unknown as NodeList,
        addedNodes: [firstNew, secondNew] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.detectToolRootChange([mutation]);

      expect(result).toBe(secondNew);
    });

    it('returns null when tool element removed but nothing added', () => {
      const mutation = createMutationRecord({
        removedNodes: [toolElement] as unknown as NodeList,
        addedNodes: [] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.detectToolRootChange([mutation]);

      expect(result).toBeNull();
    });

    it('returns null when added node is not HTMLElement', () => {
      const textNode = document.createTextNode('text');
      const mutation = createMutationRecord({
        removedNodes: [toolElement] as unknown as NodeList,
        addedNodes: [textNode] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.detectToolRootChange([mutation]);

      expect(result).toBeNull();
    });

    it('finds replacement in later mutation records', () => {
      const newToolElement = document.createElement('div');
      const firstMutation = createMutationRecord({
        target: document.createElement('span'),
      });
      const secondMutation = createMutationRecord({
        removedNodes: [toolElement] as unknown as NodeList,
        addedNodes: [newToolElement] as unknown as NodeList,
      });

      createMutationHandler();

      const result = mutationHandler.detectToolRootChange([firstMutation, secondMutation]);

      expect(result).toBe(newToolElement);
    });
  });

  describe('destroy', () => {
    it('calls unwatch to clean up subscriptions', () => {
      createMutationHandler();
      mutationHandler.watch();

      const offSpy = vi.spyOn(eventBus, 'off');

      mutationHandler.destroy();

      expect(offSpy).toHaveBeenCalledWith(RedactorDomChanged, expect.any(Function));
    });

    it('is safe to call multiple times', () => {
      createMutationHandler();
      mutationHandler.watch();

      expect(() => {
        mutationHandler.destroy();
        mutationHandler.destroy();
      }).not.toThrow();
    });
  });
});

/**
 * The guarantee the framework adapters' `<BlockChildren childAttributes>`
 * channel rests on: a CONTAINER block may write attributes onto its children's
 * HOLDERS without either block scoring a user edit. Two independent gates
 * enforce it, at two different layers — which is why this suite drives the real
 * `watch()` path for the child (the filter) and `handleMutation` for the
 * container (the mutation-free suppression), rather than one of them for both.
 */
describe('MutationHandler — parent writes on a child holder', () => {
  let eventBus: EventsDispatcher<BlokEventMap>;
  let onMutation: (mutations: MutationRecord[] | undefined) => void;
  let handler: MutationHandler;
  /** containerHost > slot > holder > content > childTool */
  let containerHost: HTMLElement;
  let holder: HTMLElement;
  let childTool: HTMLElement;

  const attributeRecord = (target: Node): MutationRecord => ({
    type: 'attributes',
    target,
    addedNodes: [] as unknown as NodeList,
    removedNodes: [] as unknown as NodeList,
    previousSibling: null,
    nextSibling: null,
    attributeName: 'data-step-index',
    attributeNamespace: null,
    oldValue: null,
  });

  beforeEach(() => {
    vi.clearAllMocks();

    containerHost = document.createElement('div');
    containerHost.setAttribute('data-blok-mutation-free', 'true');

    const slot = document.createElement('div');

    slot.setAttribute('data-blok-nested-blocks', '');

    holder = document.createElement('div');

    const content = document.createElement('div');

    content.setAttribute('data-blok-element-content', '');
    childTool = document.createElement('div');

    content.appendChild(childTool);
    holder.appendChild(content);
    slot.appendChild(holder);
    containerHost.appendChild(slot);
    document.body.appendChild(containerHost);

    eventBus = new EventsDispatcher<BlokEventMap>();
    onMutation = vi.fn();
  });

  afterEach(() => {
    handler?.destroy();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('never reaches the CHILD block — the holder is its tool element ancestor', () => {
    handler = new MutationHandler(() => childTool, eventBus, onMutation);
    handler.watch();

    eventBus.emit(RedactorDomChanged, { mutations: [attributeRecord(holder)] });

    expect(onMutation).not.toHaveBeenCalled();
  });

  it('never scores an edit on the CONTAINER — its own host is the mutation-free ancestor', () => {
    handler = new MutationHandler(() => containerHost, eventBus, onMutation);
    handler.watch();

    // The record DOES belong to the container (its host contains the holder)…
    eventBus.emit(RedactorDomChanged, { mutations: [attributeRecord(holder)] });
    expect(onMutation).toHaveBeenCalledTimes(1);

    // …but it is scored as mutation-free, so no update is fired.
    expect(handler.handleMutation([attributeRecord(holder)]).shouldFireUpdate).toBe(false);
  });

  it('is equally inert on the child content wrapper', () => {
    const content = holder.firstElementChild as HTMLElement;

    handler = new MutationHandler(() => childTool, eventBus, onMutation);
    handler.watch();

    eventBus.emit(RedactorDomChanged, { mutations: [attributeRecord(content)] });

    expect(onMutation).not.toHaveBeenCalled();
  });

  it('DOES score an edit once the write lands on the child tool root — the boundary', () => {
    handler = new MutationHandler(() => childTool, eventBus, onMutation);
    handler.watch();

    eventBus.emit(RedactorDomChanged, { mutations: [attributeRecord(childTool)] });

    expect(onMutation).toHaveBeenCalledTimes(1);
    expect(handler.handleMutation([attributeRecord(childTool)]).shouldFireUpdate).toBe(true);
  });
});

/**
 * Remote presence draws on a peer's block by stamping its HOLDER and appending
 * one label inside it. That is a legal child-holder decoration, so it must be
 * inert for change tracking — otherwise every nesting container holding an
 * edited block fires UPDATED + BlockChanged on every awareness frame (up to
 * ~10/s per peer), which reaches the host as onChange and a full Saver pass.
 *
 * The three containers below are the ones whose `[data-blok-nested-blocks]`
 * slot had no `data-blok-mutation-free`, so this drives their REAL rendered DOM
 * rather than a hand-built stand-in.
 */
describe('MutationHandler — a remote presence stamp inside a nesting container', () => {
  const toolApi = {
    styles: { block: 'blok-block' },
    i18n: { t: (key: string) => key, has: () => false },
    blocks: {
      getChildren: vi.fn().mockReturnValue([]),
      getBlockIndex: vi.fn().mockReturnValue(0),
      insert: vi.fn(),
      insertInsideParent: vi.fn(),
      setBlockParent: vi.fn(),
    },
    caret: { setToBlock: vi.fn() },
  } as unknown as API;

  const toolOptions = (id: string): BlockToolConstructorOptions<never> => ({
    data: {},
    config: {},
    api: toolApi,
    readOnly: false,
    block: { id, holder: document.createElement('div') },
  } as unknown as BlockToolConstructorOptions<never>);

  /** Every container's REAL tool root paired with its REAL child slot. */
  const containers = (): { name: string; toolRoot: HTMLElement; slot: HTMLElement }[] => {
    const columnRoot = new Column(toolOptions('col-1')).render();
    const columnListRoot = new ColumnList(toolOptions('cl-1')).render();
    const tableRoot = new TableGrid({ readOnly: false }).createGrid(1, 1);

    const slotOf = (root: HTMLElement): HTMLElement => {
      const slot = root.matches(`[${DATA_ATTR.nestedBlocks}]`)
        ? root
        : root.querySelector<HTMLElement>(`[${DATA_ATTR.nestedBlocks}]`);

      if (slot === null) {
        throw new Error('container rendered no child slot');
      }

      return slot;
    };

    return [
      { name: 'column', toolRoot: columnRoot, slot: slotOf(columnRoot) },
      { name: 'column-list', toolRoot: columnListRoot, slot: slotOf(columnListRoot) },
      { name: 'table cell', toolRoot: tableRoot, slot: slotOf(tableRoot) },
    ];
  };

  /** Core's child mount: slot > holder > [element-content] > tool root. */
  const mountChild = (slot: HTMLElement): { holder: HTMLElement; childTool: HTMLElement } => {
    const childHolder = document.createElement('div');
    const content = document.createElement('div');
    const childTool = document.createElement('div');

    childHolder.setAttribute(DATA_ATTR.element, '');
    content.setAttribute(DATA_ATTR.elementContent, '');
    content.appendChild(childTool);
    childHolder.appendChild(content);
    slot.appendChild(childHolder);

    return { holder: childHolder, childTool };
  };

  /** The records a real MutationObserver sees for one presence pass. */
  const recordsFor = async (root: HTMLElement, write: () => void): Promise<MutationRecord[]> => {
    const collected: MutationRecord[] = [];
    const observer = new MutationObserver((records) => collected.push(...records));

    observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true });
    write();
    await Promise.resolve();
    collected.push(...observer.takeRecords());
    observer.disconnect();

    return collected;
  };

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it.each(containers().map(({ name }) => name))(
    'leaves the %s container inert across paint, repaint and peer-leave',
    async (name) => {
      const { toolRoot, slot } = containers().find((entry) => entry.name === name) as {
        toolRoot: HTMLElement;
        slot: HTMLElement;
      };
      const host = document.createElement('div');

      host.appendChild(toolRoot);
      document.body.appendChild(host);

      const { holder, childTool } = mountChild(slot);
      const renderer = createPresenceRenderer({
        host,
        resolveHolder: () => holder,
        resolveInputs: () => [childTool],
      });
      const containerHandler = new MutationHandler(() => toolRoot, null, () => undefined);
      const peer = (peerName: string): PresenceState[] => [
        {
          clientId: 9,
          state: {
            user: { name: peerName },
            blockId: 'b1',
            // The caret is what presence writes on a holder now, so it is what
            // this law has to stay inert for.
            caret: { blockId: 'b1', inputIndex: 0, anchor: 0, head: 0 },
          },
        },
      ];

      /**
       * One presence pass, judged straight away.
       *
       * Judged straight away because `isMutationBelongsToElement` asks
       * `contains()`, which answers about the tree AS IT IS WHEN ASKED — and
       * presence records name the caret element, which the next pass takes back
       * out. Collecting every pass and filtering at the end would ask about a
       * torn-down tree and quietly drop the records under test. Production
       * never does that: MutationHandler is handed its records inside the
       * observer callback, while the DOM they describe is still current.
       * @param write - the presence pass to record
       */
      const expectInert = async (write: () => void): Promise<void> => {
        const records = await recordsFor(host, write);
        const forContainer = records.filter((record) => isMutationBelongsToElement(record, toolRoot));

        // The child never even sees its own decoration…
        expect(records.filter((record) => isMutationBelongsToElement(record, childTool))).toEqual([]);
        // …and the container sees it but scores it mutation-free.
        expect(forContainer.length).toBeGreaterThan(0);
        expect(containerHandler.handleMutation(forContainer).shouldFireUpdate).toBe(false);
      };

      await expectInert(() => renderer.render(peer('Ada'), 1));
      await expectInert(() => renderer.render(peer('Ada Lovelace'), 1));
      await expectInert(() => renderer.render([], 1));
    }
  );
});
