import { Dom } from '../../../../src/components/dom';
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, type Mock } from 'vitest';

import { Block } from '../../../../src/components/block';
import { ToolsCollection } from '../../../../src/components/tools/collection';
import type { BlockToolAdapter } from '../../../../src/components/tools/block';
import type { BlockTuneAdapter } from '../../../../src/components/tools/tune';
import type { API as ApiModules } from '../../../../src/components/modules/api';
import { PopoverItemType } from '@/types/utils/popover/popover-item-type';
import type { BlockToolData } from '@/types';
import type { BlockTuneData } from '@/types/block-tunes/block-tune-data';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { BlokEventMap } from '../../../../src/components/events';
import { FakeCursorAboutToBeToggled, FakeCursorHaveBeenSet, RedactorDomChanged } from '../../../../src/components/events';
import { SelectionUtils } from '../../../../src/components/selection';

interface MockToolInstance {
  render: Mock<() => HTMLElement>;
  save: Mock<(el: HTMLElement) => Promise<BlockToolData>>;
  validate: Mock<(data: BlockToolData) => Promise<boolean>>;
  renderSettings?: () => unknown;
  merge?: (data: BlockToolData) => void | Promise<void>;
  destroy?: () => void;
}

interface TuneFactoryResult {
  name: string;
  adapter: BlockTuneAdapter;
  instance: {
    render: Mock<() => HTMLElement | { title: string }>;
    wrap: Mock<(node: HTMLElement) => HTMLElement>;
    save: Mock<() => BlockTuneData>;
  };
}

interface CreateBlockOptions {
  id?: string;
  toolOverrides?: Partial<MockToolInstance>;
  renderSettings?: () => unknown;
  data?: BlockToolData;
  tunes?: TuneFactoryResult[];
  tunesData?: Record<string, BlockTuneData>;
  eventBus?: EventsDispatcher<BlokEventMap>;
  readOnly?: boolean;
  toolSetReadOnly?: (state: boolean) => void;
  lastEditedAt?: number;
  lastEditedBy?: string | null;
}

interface CreateBlockResult {
  block: Block;
  toolInstance: MockToolInstance;
  toolAdapter: BlockToolAdapter;
  tunes: TuneFactoryResult[];
  renderElement: HTMLElement;
}

const requestIdleCallbackMock = vi.fn((callback: IdleRequestCallback): number => {
  callback({
    didTimeout: false,
    timeRemaining: () => 1,
  });

  return 1;
});

const cancelIdleCallbackMock = vi.fn((_id: number): void => {});

beforeAll(() => {
  Object.defineProperty(window, 'requestIdleCallback', {
    configurable: true,
    writable: true,
    value: requestIdleCallbackMock,
  });

  Object.defineProperty(window, 'cancelIdleCallback', {
    configurable: true,
    writable: true,
    value: cancelIdleCallbackMock,
  });
});

afterEach(() => {
  document.body.innerHTML = '';
  requestIdleCallbackMock.mockClear();
  cancelIdleCallbackMock.mockClear();
});

afterAll(() => {
  vi.restoreAllMocks();
});

const createTuneAdapter = (name: string, {
  isInternal = false,
  renderReturn,
  saveReturn,
}: {
  isInternal?: boolean;
  renderReturn?: HTMLElement | { title: string };
  saveReturn?: BlockTuneData;
} = {}): TuneFactoryResult => {
  const instance = {
    render: vi.fn((): HTMLElement | { title: string } => renderReturn ?? { title: `${name}-action` }),
    wrap: vi.fn((node: HTMLElement): HTMLElement => node),
    save: vi.fn((): BlockTuneData => saveReturn ?? { [`${name}Enabled`]: true }),
  };

  const adapter = {
    name,
    isInternal,
    create: vi.fn(() => instance),
  } as unknown as BlockTuneAdapter;

  return {
    name,
    adapter,
    instance,
  };
};

const createBlock = (options: CreateBlockOptions = {}): CreateBlockResult => {
  const renderElement = document.createElement('div');

  renderElement.setAttribute('contenteditable', 'true');

  const toolInstance: MockToolInstance = {
    render: options.toolOverrides?.render ?? vi.fn((): HTMLElement => renderElement),
    save: options.toolOverrides?.save
      ?? vi.fn(async (_el: HTMLElement): Promise<BlockToolData> => ({ text: 'saved' })),
    validate: options.toolOverrides?.validate ?? vi.fn(async (_data: BlockToolData): Promise<boolean> => true),
    renderSettings: options.renderSettings ?? options.toolOverrides?.renderSettings,
    merge: options.toolOverrides?.merge,
    destroy: options.toolOverrides?.destroy,
  };

  const tunes = options.tunes ?? [];
  const tunesCollection = new ToolsCollection<BlockTuneAdapter>(
    tunes.map(({ adapter }) => [adapter.name, adapter] as [ string, BlockTuneAdapter ])
  );

  const toolAdapter = {
    name: 'paragraph',
    settings: { config: { placeholder: 'Test' } },
    create: vi.fn(() => toolInstance as unknown as Record<string, unknown>),
    tunes: tunesCollection,
    sanitizeConfig: {},
    inlineTools: new ToolsCollection(),
    conversionConfig: undefined,
  } as unknown as BlockToolAdapter;

  if (options.toolSetReadOnly !== undefined) {
    (toolInstance as unknown as Record<string, unknown>).setReadOnly = options.toolSetReadOnly;
  }

  const block = new Block({
    id: options.id ?? 'test-block',
    data: options.data ?? {},
    tool: toolAdapter,
    readOnly: options.readOnly ?? false,
    tunesData: options.tunesData ?? {},
    api: {} as ApiModules,
    lastEditedAt: options.lastEditedAt,
    lastEditedBy: options.lastEditedBy,
  }, options.eventBus);

  return {
    block,
    toolInstance,
    toolAdapter,
    tunes,
    renderElement,
  };
};

describe('Block', () => {
  describe('call', () => {
    it('invokes tool method when present', () => {
      const { block, toolInstance } = createBlock();
      const customMethod = vi.fn();

      (toolInstance as unknown as { custom: typeof customMethod }).custom = customMethod;

      block.call('custom', { foo: 'bar' });

      expect(customMethod).toHaveBeenCalledWith({ foo: 'bar' });
    });

    it('skips invocation for missing methods', () => {
      const { block } = createBlock();

      expect(() => {
        block.call('unknown');
      }).not.toThrow();
    });
  });

  describe('confirmDelete', () => {
    it('asks the tool and passes its answer on', async () => {
      const { block, toolInstance } = createBlock();

      (toolInstance as unknown as { confirmDelete: () => Promise<boolean> }).confirmDelete = vi.fn(async () => false);

      expect(block.asksBeforeDelete).toBe(true);
      await expect(block.confirmDelete()).resolves.toBe(false);
    });

    it('answers yes when the tool does not ask', async () => {
      const { block } = createBlock();

      expect(block.asksBeforeDelete).toBe(false);
      await expect(block.confirmDelete()).resolves.toBe(true);
    });

    it('answers yes when the question fails, so the menu Delete still works', async () => {
      const { block, toolInstance } = createBlock();

      (toolInstance as unknown as { confirmDelete: () => Promise<boolean> }).confirmDelete = vi.fn(async () => {
        throw new Error('no dialog');
      });

      await expect(block.confirmDelete()).resolves.toBe(true);
    });
  });

  describe('mergeWith', () => {
    it('throws when tool does not support merging', async () => {
      const { block } = createBlock();

      await expect(block.mergeWith({})).rejects.toThrow('does not support merging');
    });

    it('delegates merge to tool when supported', async () => {
      const merge = vi.fn();
      const { block } = createBlock({
        toolOverrides: {
          merge,
        },
      });

      const payload = { text: 'merge me' } as BlockToolData;

      await block.mergeWith(payload);

      expect(merge).toHaveBeenCalledWith(payload);
    });
  });

  describe('save', () => {
    it('collects tool data and tunes data including unavailable ones', async () => {
      const userTune = createTuneAdapter('userTune');
      const internalTune = createTuneAdapter('internalTune', { isInternal: true });
      const { block, toolInstance } = createBlock({
        tunes: [userTune, internalTune],
        tunesData: {
          missingTune: { collapsed: true },
        },
      });

      const performanceSpy = vi.spyOn(window.performance, 'now');

      performanceSpy.mockReturnValueOnce(100);
      performanceSpy.mockReturnValueOnce(160);

      const result = await block.save();

      expect(toolInstance.save).toHaveBeenCalledWith(block.pluginsContent);
      expect(result).toMatchObject({
        id: 'test-block',
        tool: 'paragraph',
        data: { text: 'saved' },
        tunes: {
          userTune: { userTuneEnabled: true },
          internalTune: { internalTuneEnabled: true },
          missingTune: { collapsed: true },
        },
        time: 60,
      });

      performanceSpy.mockRestore();
    });
  });

  describe('getTunes', () => {
    it('splits tool-specific and common tunes including html entries', () => {
      const htmlButton = document.createElement('button');
      const userTune = createTuneAdapter('userTune');
      const internalTune = createTuneAdapter('internalTune', {
        isInternal: true,
        renderReturn: htmlButton,
      });

      const renderSettings = (): Array<{ title: string }> => [ { title: 'Tool Action' } ];
      const { block } = createBlock({
        tunes: [userTune, internalTune],
        renderSettings,
      });

      const tunes = block.getTunes();

      expect(tunes.toolTunes).toEqual([ { title: 'Tool Action' } ]);

      expect(tunes.commonTunes).toEqual([
        expect.objectContaining({ title: 'userTune-action' }),
        expect.objectContaining({
          type: PopoverItemType.Html,
          element: htmlButton,
        }),
      ]);
    });
  });

  describe('inputs handling', () => {
    it('caches inputs until cache is dropped', () => {
      const { block } = createBlock();
      const content = block.pluginsContent;
      const cachedInputs = block.inputs;
      const firstInput = document.createElement('div');

      firstInput.setAttribute('contenteditable', 'true');
      content.appendChild(firstInput);

      expect(block.inputs).toBe(cachedInputs);

      // Trigger cache invalidation via dispatchChange
      block.dispatchChange();

      const refreshedInputs = block.inputs;

      expect(refreshedInputs).not.toBe(cachedInputs);
      expect(refreshedInputs).toContain(firstInput);

      const secondInput = document.createElement('div');

      secondInput.setAttribute('contenteditable', 'true');
      content.appendChild(secondInput);

      expect(block.inputs).toBe(refreshedInputs);

      // Trigger cache invalidation via dispatchChange
      block.dispatchChange();

      const refreshedInputsAgain = block.inputs;

      expect(refreshedInputsAgain).not.toBe(refreshedInputs);
      expect(refreshedInputsAgain).toContain(firstInput);
      expect(refreshedInputsAgain).toContain(secondInput);
    });
  });

  describe('dispatchChange', () => {
    // A table sends one for each cell block taken from it, and holds thousands of inputs.
    it('does not read the inputs again when the change is said to leave the text alone', () => {
      const { block } = createBlock();
      const search = vi.spyOn(Dom, 'findAllInputs');
      const onChange = vi.fn();

      block.on('didMutated', onChange);
      block.dispatchChange({ textUnchanged: true });

      expect(search).not.toHaveBeenCalled();
      expect(onChange).toHaveBeenCalledTimes(1);

      block.dispatchChange();
      expect(search).toHaveBeenCalled();
    });

    it('reports a derived change as derived only while its listeners run', () => {
      const { block } = createBlock();
      const seen: boolean[] = [];

      block.on('didMutated', (changed) => {
        seen.push(changed.isDerivedChange);
      });

      block.dispatchChange({ derived: true });
      block.dispatchChange();

      expect(seen).toEqual([true, false]);
      expect(block.isDerivedChange).toBe(false);
    });

    it('reports an edit: false change as a non-edit only while its listeners run', () => {
      const { block } = createBlock();
      const seen: Array<[boolean, boolean]> = [];

      block.on('didMutated', (changed) => {
        seen.push([changed.isNonEditChange, changed.isDerivedChange]);
      });

      block.dispatchChange({ edit: false });
      block.dispatchChange();

      expect(seen).toEqual([[true, false], [false, false]]);
      expect(block.isNonEditChange).toBe(false);
    });
  });

  describe('setData', () => {
    it('clears contenteditable content when called with empty object on paragraph block', async () => {
      const { block, renderElement } = createBlock({ data: { text: 'initial content' } });

      renderElement.innerHTML = 'hello';

      const result = await block.setData({});

      expect(result).toBe(true);
      expect(renderElement.innerHTML).toBe('');
    });

    it('updates contenteditable content when called with text property', async () => {
      const { block, renderElement } = createBlock({ data: { text: 'initial content' } });

      renderElement.innerHTML = 'old text';

      const result = await block.setData({ text: 'new text' });

      expect(result).toBe(true);
      expect(renderElement.innerHTML).toBe('new text');
    });

    it('keeps the live root after the tool swaps its root twice in one observer batch', async () => {
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const { block, toolInstance } = createBlock({ eventBus });
      const swaps: MutationRecord[] = [];
      const setData = (): void => {
        const content = block.holder.querySelector('[data-blok-element-content]');
        const old = content?.firstElementChild;
        const next = document.createElement('div');

        if (content === null || old === null || old === undefined) {
          throw new Error('no tool root');
        }
        content.replaceChild(next, old);
        swaps.push({
          type: 'childList',
          target: content,
          addedNodes: [next] as unknown as NodeList,
          removedNodes: [old] as unknown as NodeList,
        } as unknown as MutationRecord);
      };

      Object.assign(toolInstance, { setData });
      document.body.appendChild(block.holder);

      await block.setData({ text: 'one' });
      await block.setData({ text: 'two' });
      eventBus.emit(RedactorDomChanged, { mutations: swaps });

      expect(block.pluginsContent.isConnected).toBe(true);
    });

    it('returns false for non-paragraph blocks with empty data', async () => {
      const renderElement = document.createElement('div');

      renderElement.setAttribute('contenteditable', 'true');

      const toolInstance = {
        render: vi.fn((): HTMLElement => renderElement),
        save: vi.fn(async (): Promise<BlockToolData> => ({ src: 'image.png' })),
        validate: vi.fn(async (): Promise<boolean> => true),
      };

      const toolAdapter = {
        name: 'image', // Not a paragraph
        settings: { config: {} },
        create: vi.fn(() => toolInstance as unknown as Record<string, unknown>),
        tunes: new ToolsCollection<BlockTuneAdapter>(),
        sanitizeConfig: {},
        inlineTools: new ToolsCollection(),
        conversionConfig: undefined,
      } as unknown as BlockToolAdapter;

      const block = new Block({
        id: 'test-image-block',
        data: { src: 'image.png' },
        tool: toolAdapter,
        readOnly: false,
        tunesData: {},
        api: {} as ApiModules,
      });

      renderElement.innerHTML = 'caption text';

      const result = await block.setData({});

      // Should return false because it's not a paragraph block
      expect(result).toBe(false);
      // Content should remain unchanged
      expect(renderElement.innerHTML).toBe('caption text');
    });
  });

  describe('currentInputIndex', () => {
    it('returns the default input index', () => {
      const { block } = createBlock();

      // Default should be 0
      expect(block.currentInputIndex).toBe(0);
    });

    it('returns the updated input index when currentInput is changed', () => {
      const { block } = createBlock();
      const content = block.pluginsContent;

      // Add additional inputs to the block (as siblings, not nested)
      const secondInput = document.createElement('div');

      secondInput.setAttribute('contenteditable', 'true');

      const thirdInput = document.createElement('div');

      thirdInput.setAttribute('contenteditable', 'true');

      // Get the parent of pluginsContent to add siblings
      const parent = content.parentElement;

      if (parent === null) {
        throw new Error('Expected parent element');
      }

      parent.appendChild(secondInput);
      parent.appendChild(thirdInput);

      // Trigger cache invalidation via dispatchChange
      block.dispatchChange();

      // Verify we now have 3 inputs
      expect(block.inputs.length).toBe(3);

      // Set current input to second element
      block.currentInput = secondInput;
      expect(block.currentInputIndex).toBe(1);

      // Set current input to third element
      block.currentInput = thirdInput;
      expect(block.currentInputIndex).toBe(2);
    });
  });

  describe('block state helpers', () => {
    it('detects empty state based on text and media content', () => {
      const { block } = createBlock();

      block.pluginsContent.textContent = '';
      expect(block.isEmpty).toBe(true);

      block.pluginsContent.textContent = 'filled';
      expect(block.isEmpty).toBe(false);

      block.pluginsContent.textContent = '';
      const image = document.createElement('img');

      block.holder.appendChild(image);
      expect(block.hasMedia).toBe(true);
      expect(block.isEmpty).toBe(false);
    });

    // Highlighted code is tens of thousands of elements, and this is read after every letter.
    it('does not look for media in a block that has text', () => {
      const { block } = createBlock();

      block.pluginsContent.textContent = 'filled';

      const one = vi.spyOn(block.holder, 'querySelector');
      const all = vi.spyOn(block.holder, 'querySelectorAll');

      expect(block.isEmpty).toBe(false);
      expect(one).not.toHaveBeenCalled();
      expect(all).not.toHaveBeenCalled();
    });

    it('treats a slash-only block as non-empty', () => {
      const { block } = createBlock();

      block.pluginsContent.textContent = '/';
      expect(block.isEmpty).toBe(false);

      block.pluginsContent.textContent = '//';
      expect(block.isEmpty).toBe(false);

      block.pluginsContent.textContent = '/cmd';
      expect(block.isEmpty).toBe(false);
    });

    it('toggles selection class and emits fake cursor events', () => {
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const emitSpy = vi.spyOn(eventBus, 'emit');
      const { block } = createBlock({ eventBus });

      const isRangeInsideContainerSpy = vi.spyOn(SelectionUtils, 'isRangeInsideContainer').mockReturnValue(true);
      const isFakeCursorInsideContainerSpy = vi.spyOn(SelectionUtils, 'isFakeCursorInsideContainer').mockReturnValue(true);
      const addFakeCursorSpy = vi.spyOn(SelectionUtils, 'addFakeCursor').mockImplementation(() => {});
      const removeFakeCursorSpy = vi.spyOn(SelectionUtils, 'removeFakeCursor').mockImplementation(() => {});

      block.selected = true;

      expect(block.holder).toHaveAttribute('data-blok-selected', 'true');
      expect(emitSpy).toHaveBeenCalledWith(FakeCursorAboutToBeToggled, { state: true });
      expect(emitSpy).toHaveBeenCalledWith(FakeCursorHaveBeenSet, { state: true });

      block.selected = false;

      expect(emitSpy).toHaveBeenCalledWith(FakeCursorAboutToBeToggled, { state: false });
      expect(emitSpy).toHaveBeenCalledWith(FakeCursorHaveBeenSet, { state: false });
      expect(addFakeCursorSpy).toHaveBeenCalledTimes(1);
      expect(removeFakeCursorSpy).toHaveBeenCalledTimes(1);

      isRangeInsideContainerSpy.mockRestore();
      isFakeCursorInsideContainerSpy.mockRestore();
      addFakeCursorSpy.mockRestore();
      removeFakeCursorSpy.mockRestore();
    });
  });

  describe('InputManager integration', () => {
    it('delegates input navigation to InputManager', () => {
      const { block, renderElement } = createBlock();

      // The render element is contenteditable, so it's an input
      expect(block.firstInput).toBe(renderElement);
      expect(block.lastInput).toBe(renderElement);
      expect(block.currentInput).toBe(renderElement);
    });

    it('exposes input navigation through Block interface', () => {
      const { block } = createBlock();
      const content = block.pluginsContent;
      const parent = content.parentElement;

      if (parent === null) {
        throw new Error('Expected parent element');
      }

      const secondInput = document.createElement('div');

      secondInput.setAttribute('contenteditable', 'true');
      parent.appendChild(secondInput);

      // Drop cache to pick up new input
      block.dispatchChange();

      expect(block.inputs).toHaveLength(2);
      expect(block.firstInput).toBe(content);
      expect(block.lastInput).toBe(secondInput);
      expect(block.nextInput).toBe(secondInput);
      expect(block.previousInput).toBeUndefined();

      block.currentInput = secondInput;

      expect(block.previousInput).toBe(content);
      expect(block.nextInput).toBeUndefined();
    });

    it('updateCurrentInput delegates to InputManager', () => {
      const { block, renderElement } = createBlock();

      // Focus the element to make it active
      renderElement.focus();

      // Should not throw
      expect(() => block.updateCurrentInput()).not.toThrow();
    });

    it('cleans up InputManager on destroy', () => {
      const { block, renderElement } = createBlock();
      const removeEventListenerSpy = vi.spyOn(renderElement, 'removeEventListener');

      block.destroy();

      // InputManager should have removed its event listeners
      expect(removeEventListenerSpy).toHaveBeenCalledWith('focus', expect.any(Function));
    });
  });

  describe('MutationHandler integration', () => {
    it('emits didMutated event on dispatchChange', () => {
      const { block } = createBlock();
      const mutationHandler = vi.fn();

      block.on('didMutated', mutationHandler);
      block.dispatchChange();

      expect(mutationHandler).toHaveBeenCalledWith(block);
    });

    it('unwatchBlockMutations stops mutation observation', () => {
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const { block } = createBlock({ eventBus });

      const mutationHandler = vi.fn();

      block.on('didMutated', mutationHandler);

      // Create a mock mutation record that belongs to the block's content element
      const mockMutation = {
        type: 'childList' as MutationRecordType,
        target: block.pluginsContent,
        addedNodes: [],
        removedNodes: [],
      } as unknown as MutationRecord;

      // Trigger a DOM mutation event - should trigger didMutated
      eventBus.emit(RedactorDomChanged, {
        mutations: [mockMutation],
      });
      expect(mutationHandler.mock.calls.length).toBe(1);

      // Unwatch mutations
      block.unwatchBlockMutations();

      // After unwatch, DOM mutation events should not trigger didMutated
      eventBus.emit(RedactorDomChanged, {
        mutations: [mockMutation],
      });
      expect(mutationHandler.mock.calls.length).toBe(1);
    });

    it('cleans up MutationHandler on destroy', () => {
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const { block } = createBlock({ eventBus });

      const mutationHandler = vi.fn();

      block.on('didMutated', mutationHandler);

      // Create a mock mutation record that belongs to the block's content element
      const mockMutation = {
        type: 'childList' as MutationRecordType,
        target: block.pluginsContent,
        addedNodes: [],
        removedNodes: [],
      } as unknown as MutationRecord;

      // Trigger a DOM mutation event - should trigger didMutated
      eventBus.emit(RedactorDomChanged, {
        mutations: [mockMutation],
      });
      expect(mutationHandler.mock.calls.length).toBe(1);

      // Destroy the block
      block.destroy();

      // After destroy, DOM mutation events should not trigger didMutated
      eventBus.emit(RedactorDomChanged, {
        mutations: [mockMutation],
      });
      expect(mutationHandler.mock.calls.length).toBe(1);
    });

    it('refreshToolRootElement updates internal reference', () => {
      const { block, renderElement } = createBlock();

      // Initially pluginsContent should be the render element
      expect(block.pluginsContent).toBe(renderElement);

      // Simulate tool replacing its content by modifying the content node
      const contentNode = block.holder.querySelector('[data-blok-element-content]');

      if (contentNode === null) {
        throw new Error('Expected content node');
      }

      const newElement = document.createElement('div');

      newElement.textContent = 'new content';
      contentNode.innerHTML = '';
      contentNode.appendChild(newElement);

      // Refresh should pick up the new element
      block.refreshToolRootElement();

      expect(block.pluginsContent).toBe(newElement);
    });
  });

  describe('destroy', () => {
    it('cleans up all components including InputManager and MutationHandler', () => {
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const { block, renderElement, toolInstance } = createBlock({
        eventBus,
        toolOverrides: {
          destroy: vi.fn(),
        },
      });

      const removeEventListenerSpy = vi.spyOn(renderElement, 'removeEventListener');
      const eventBusOffSpy = vi.spyOn(eventBus, 'off');

      block.destroy();

      // InputManager cleanup
      expect(removeEventListenerSpy).toHaveBeenCalledWith('focus', expect.any(Function));

      // MutationHandler cleanup
      expect(eventBusOffSpy).toHaveBeenCalled();

      // Tool cleanup
      expect(toolInstance.destroy).toHaveBeenCalled();
    });

    it('cleans up draggable if set up', () => {
      const { block } = createBlock();
      const dragHandle = document.createElement('div');

      // Mock DragManager that tracks cleanup state
      let isDragActive = false;
      const mockCleanup = vi.fn(() => {
        isDragActive = false;
      });
      const mockDragManager = {
        setupDragHandle: vi.fn(() => {
          isDragActive = true;
          return mockCleanup;
        }),
      };

      block.setupDraggable(dragHandle, mockDragManager as unknown as Parameters<typeof block.setupDraggable>[1]);

      // Verify setup was called and drag is active
      expect(mockDragManager.setupDragHandle.mock.calls.length).toBe(1);
      expect(isDragActive).toBe(true);

      block.destroy();

      // Verify cleanup was called and drag is no longer active
      expect(mockCleanup.mock.calls.length).toBe(1);
      expect(isDragActive).toBe(false);
    });

    it('invokes registered destroy callbacks so external subscribers (e.g. in-flight drag) can cancel', () => {
      const { block } = createBlock();
      const invocationLog: string[] = [];

      block.addDestroyCallback(() => invocationLog.push('cb1'));
      block.addDestroyCallback(() => invocationLog.push('cb2'));

      block.destroy();

      expect(invocationLog).toEqual(['cb1', 'cb2']);
    });

    // A tune that listens on document (Copy link's Ctrl+Cmd+L) keeps the whole
    // editor alive after destroy unless its own destroy runs.
    it('destroys user and internal tune instances', () => {
      const userTune = createTuneAdapter('userTune');
      const internalTune = createTuneAdapter('internalTune', { isInternal: true });
      const userDestroy = vi.fn();
      const internalDestroy = vi.fn();

      Object.assign(userTune.instance, { destroy: userDestroy });
      Object.assign(internalTune.instance, { destroy: internalDestroy });
      const { block } = createBlock({ tunes: [userTune, internalTune] });

      block.destroy();

      expect(userDestroy).toHaveBeenCalledTimes(1);
      expect(internalDestroy).toHaveBeenCalledTimes(1);
    });

    it('allows unregistering a destroy callback before destroy', () => {
      const { block } = createBlock();
      const cb = vi.fn();

      const unregister = block.addDestroyCallback(cb);

      unregister();
      block.destroy();

      expect(cb).not.toHaveBeenCalled();
    });
  });

  describe('exportDataAsString', () => {
    it('exports data using tool save and conversion config', async () => {
      const toolAdapter = {
        name: 'paragraph',
        settings: {},
        create: vi.fn(() => ({
          render: vi.fn(() => document.createElement('div')),
          save: vi.fn(async () => ({ text: 'hello world' })),
          validate: vi.fn(async () => true),
        })),
        tunes: new ToolsCollection<BlockTuneAdapter>(),
        sanitizeConfig: {},
        inlineTools: new ToolsCollection(),
        conversionConfig: { export: 'text' },
      } as unknown as BlockToolAdapter;

      const block = new Block({
        id: 'test-block',
        data: { text: 'initial' },
        tool: toolAdapter,
        readOnly: false,
        tunesData: {},
        api: {} as ApiModules,
      });

      const result = await block.exportDataAsString();

      expect(result).toBe('hello world');
    });

    it('uses fresh data from tool save, not cached preservedData', async () => {
      const toolInstance = {
        render: vi.fn(() => {
          const el = document.createElement('div');
          el.setAttribute('contenteditable', 'true');
          return el;
        }),
        save: vi.fn(async () => ({ text: 'initial content' })),
        validate: vi.fn(async () => true),
      };

      const toolAdapter = {
        name: 'paragraph',
        settings: {},
        create: vi.fn(() => toolInstance),
        tunes: new ToolsCollection<BlockTuneAdapter>(),
        sanitizeConfig: {},
        inlineTools: new ToolsCollection(),
        conversionConfig: { export: 'text' },
      } as unknown as BlockToolAdapter;

      const block = new Block({
        id: 'test-block',
        data: { text: 'initial data' },
        tool: toolAdapter,
        readOnly: false,
        tunesData: {},
        api: {} as ApiModules,
      });

      // First export uses the initial save result
      const firstResult = await block.exportDataAsString();
      expect(firstResult).toBe('initial content');

      // Simulate user editing the block - update the tool's save to return new content
      toolInstance.save.mockResolvedValueOnce({ text: 'updated content' });

      // Second export should use the fresh data from tool.save(), not the cached preservedData
      const secondResult = await block.exportDataAsString();
      expect(secondResult).toBe('updated content');
    });

    it('handles empty conversion config gracefully', async () => {
      const toolAdapter = {
        name: 'paragraph',
        settings: {},
        create: vi.fn(() => ({
          render: vi.fn(() => document.createElement('div')),
          save: vi.fn(async () => ({ text: 'test' })),
          validate: vi.fn(async () => true),
        })),
        tunes: new ToolsCollection<BlockTuneAdapter>(),
        sanitizeConfig: {},
        inlineTools: new ToolsCollection(),
        conversionConfig: undefined,
      } as unknown as BlockToolAdapter;

      const block = new Block({
        id: 'test-block',
        data: {},
        tool: toolAdapter,
        readOnly: false,
        tunesData: {},
        api: {} as ApiModules,
      });

      const result = await block.exportDataAsString();

      // When conversion config is undefined/empty, convertBlockDataToString returns empty string
      expect(result).toBe('');
    });
  });

  describe('bindMutationWatchersImmediately flag', () => {
    it('binds mutation watchers immediately when flag is true', async () => {
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const onMutationSpy = vi.fn();

      const toolAdapter = {
        name: 'paragraph',
        settings: {},
        create: vi.fn(() => ({
          render: vi.fn(() => {
            const el = document.createElement('div');
            el.setAttribute('contenteditable', 'true');
            return el;
          }),
          save: vi.fn(async () => ({ text: 'test' })),
          validate: vi.fn(async () => true),
        })),
        tunes: new ToolsCollection<BlockTuneAdapter>(),
        sanitizeConfig: {},
        inlineTools: new ToolsCollection(),
        conversionConfig: undefined,
      } as unknown as BlockToolAdapter;

      // Create a custom block that overrides the didMutated callback for spying
      const block = new Block({
        id: 'test-block-immediate',
        data: {},
        tool: toolAdapter,
        readOnly: false,
        tunesData: {},
        api: {} as ApiModules,
        bindMutationWatchersImmediately: true,
      }, eventBus);

      // Spy on the didMutated event
      block.on('didMutated', onMutationSpy);

      // Simulate a DOM mutation immediately after block creation
      const contentElement = block.pluginsContent;
      contentElement.innerHTML = 'mutated content';

      // Trigger a RedactorDomChanged event
      eventBus.emit(RedactorDomChanged, {
        mutations: [{
          type: 'childList',
          target: contentElement,
          addedNodes: [] as unknown as NodeList,
          removedNodes: [] as unknown as NodeList,
          previousSibling: null,
          nextSibling: null,
          attributeName: null,
          attributeNamespace: null,
          oldValue: null,
        }],
      });

      // With bindMutationWatchersImmediately=true, mutation should be detected
      expect(onMutationSpy).toHaveBeenCalledWith(block);
    });

    it('reports a tool DOM mutation made before the idle callback when flag is false', () => {
      // The idle callback never runs: under load a browser can starve it.
      requestIdleCallbackMock.mockImplementationOnce(() => 1);
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const onMutationSpy = vi.fn();

      const toolAdapter = {
        name: 'paragraph',
        settings: {},
        create: vi.fn(() => ({
          render: vi.fn(() => {
            const el = document.createElement('div');
            el.setAttribute('contenteditable', 'true');
            return el;
          }),
          save: vi.fn(async () => ({ text: 'test' })),
          validate: vi.fn(async () => true),
        })),
        tunes: new ToolsCollection<BlockTuneAdapter>(),
        sanitizeConfig: {},
        inlineTools: new ToolsCollection(),
        conversionConfig: undefined,
      } as unknown as BlockToolAdapter;

      // Create block without bindMutationWatchersImmediately (default is false)
      const block = new Block({
        id: 'test-block-deferred',
        data: {},
        tool: toolAdapter,
        readOnly: false,
        tunesData: {},
        api: {} as ApiModules,
        bindMutationWatchersImmediately: false,
      }, eventBus);

      block.on('didMutated', onMutationSpy);

      // Trigger a DOM mutation immediately after block creation
      const contentElement = block.pluginsContent;
      contentElement.innerHTML = 'mutated content';

      eventBus.emit(RedactorDomChanged, {
        mutations: [{
          type: 'childList',
          target: contentElement,
          addedNodes: [] as unknown as NodeList,
          removedNodes: [] as unknown as NodeList,
          previousSibling: null,
          nextSibling: null,
          attributeName: null,
          attributeNamespace: null,
          oldValue: null,
        }],
      });

      expect(onMutationSpy).toHaveBeenCalledWith(block);
      expect(requestIdleCallbackMock).toHaveBeenCalled();
    });
  });

  describe('hierarchical relationships (parentId/contentIds)', () => {
    it('accepts and stores parentId in constructor', () => {
      const toolAdapter = {
        name: 'paragraph',
        settings: {},
        create: vi.fn(() => ({
          render: vi.fn(() => {
            const el = document.createElement('div');
            el.setAttribute('contenteditable', 'true');
            return el;
          }),
          save: vi.fn(async () => ({ text: 'test' })),
          validate: vi.fn(async () => true),
        })),
        tunes: new ToolsCollection<BlockTuneAdapter>(),
        sanitizeConfig: {},
        inlineTools: new ToolsCollection(),
        conversionConfig: undefined,
      } as unknown as BlockToolAdapter;

      const parentId = 'parent-block-id';

      const block = new Block({
        id: 'child-block',
        data: {},
        tool: toolAdapter,
        readOnly: false,
        tunesData: {},
        api: {} as ApiModules,
        parentId,
      });

      expect(block.parentId).toBe(parentId);
    });

    it('defaults parentId to null when not provided', () => {
      const { block } = createBlock();

      expect(block.parentId).toBe(null);
    });

    it('accepts and stores contentIds in constructor', () => {
      const toolAdapter = {
        name: 'paragraph',
        settings: {},
        create: vi.fn(() => ({
          render: vi.fn(() => {
            const el = document.createElement('div');
            el.setAttribute('contenteditable', 'true');
            return el;
          }),
          save: vi.fn(async () => ({ text: 'test' })),
          validate: vi.fn(async () => true),
        })),
        tunes: new ToolsCollection<BlockTuneAdapter>(),
        sanitizeConfig: {},
        inlineTools: new ToolsCollection(),
        conversionConfig: undefined,
      } as unknown as BlockToolAdapter;

      const contentIds = ['child-1', 'child-2', 'child-3'];

      const block = new Block({
        id: 'parent-block',
        data: {},
        tool: toolAdapter,
        readOnly: false,
        tunesData: {},
        api: {} as ApiModules,
        contentIds,
      });

      expect(block.contentIds).toEqual(contentIds);
    });

    it('defaults contentIds to empty array when not provided', () => {
      const { block } = createBlock();

      expect(block.contentIds).toEqual([]);
    });

    it('stores both parentId and contentIds for hierarchical structure', () => {
      const toolAdapter = {
        name: 'paragraph',
        settings: {},
        create: vi.fn(() => ({
          render: vi.fn(() => {
            const el = document.createElement('div');
            el.setAttribute('contenteditable', 'true');
            return el;
          }),
          save: vi.fn(async () => ({ text: 'test' })),
          validate: vi.fn(async () => true),
        })),
        tunes: new ToolsCollection<BlockTuneAdapter>(),
        sanitizeConfig: {},
        inlineTools: new ToolsCollection(),
        conversionConfig: undefined,
      } as unknown as BlockToolAdapter;

      const parentId = 'grandparent-id';
      const contentIds = ['child-1', 'child-2'];

      const block = new Block({
        id: 'V1StGXR8_Z',
        data: {},
        tool: toolAdapter,
        readOnly: false,
        tunesData: {},
        api: {} as ApiModules,
        parentId,
        contentIds,
      });

      expect(block.parentId).toBe(parentId);
      expect(block.contentIds).toEqual(contentIds);
      expect(block.id).toBe('V1StGXR8_Z');
    });

    it('allows contentIds to be mutated for dynamic hierarchy', () => {
      const { block } = createBlock();

      expect(block.contentIds).toEqual([]);

      block.contentIds.push('new-child-1', 'new-child-2');

      expect(block.contentIds).toEqual(['new-child-1', 'new-child-2']);
    });

    it('allows parentId to be changed for reparenting', () => {
      const { block } = createBlock();

      expect(block.parentId).toBe(null);

      block.parentId = 'new-parent-id';

      expect(block.parentId).toBe('new-parent-id');
    });
  });

  describe('draggable setup and cleanup', () => {
    it('sets up draggable behavior with drag handle', () => {
      const { block } = createBlock();
      const dragHandle = document.createElement('div');
      const mockDragManager = {
        setupDragHandle: vi.fn(() => vi.fn()),
      };

      block.setupDraggable(dragHandle, mockDragManager as unknown as Parameters<typeof block.setupDraggable>[1]);

      expect(mockDragManager.setupDragHandle).toHaveBeenCalledWith(dragHandle, block);
    });

    it('cleans up draggable when destroyed', () => {
      const { block } = createBlock();
      const dragHandle = document.createElement('div');
      const cleanupSpy = vi.fn();
      const mockDragManager = {
        setupDragHandle: vi.fn(() => cleanupSpy),
      };

      block.setupDraggable(dragHandle, mockDragManager as unknown as Parameters<typeof block.setupDraggable>[1]);
      block.destroy();

      expect(mockDragManager.setupDragHandle).toHaveBeenCalledWith(dragHandle, block);
      expect(cleanupSpy).toHaveBeenCalled();
    });

    it('cleans up existing draggable when setting up new one', () => {
      const { block } = createBlock();
      const dragHandle1 = document.createElement('div');
      const dragHandle2 = document.createElement('div');
      const cleanupSpy1 = vi.fn();
      const cleanupSpy2 = vi.fn();
      const mockDragManager = {
        setupDragHandle: vi.fn((handle) => {
          return handle === dragHandle1 ? cleanupSpy1 : cleanupSpy2;
        }),
      };

      block.setupDraggable(dragHandle1, mockDragManager as unknown as Parameters<typeof block.setupDraggable>[1]);
      block.setupDraggable(dragHandle2, mockDragManager as unknown as Parameters<typeof block.setupDraggable>[1]);

      expect(mockDragManager.setupDragHandle).toHaveBeenCalledWith(dragHandle1, block);
      expect(mockDragManager.setupDragHandle).toHaveBeenCalledWith(dragHandle2, block);
      expect(cleanupSpy1).toHaveBeenCalled();
      expect(cleanupSpy2).not.toHaveBeenCalled();
    });

    it('cleanupDraggable removes drag behavior', () => {
      const { block } = createBlock();
      const dragHandle = document.createElement('div');
      const cleanupSpy = vi.fn();
      const mockDragManager = {
        setupDragHandle: vi.fn(() => cleanupSpy),
      };

      block.setupDraggable(dragHandle, mockDragManager as unknown as Parameters<typeof block.setupDraggable>[1]);

      expect(cleanupSpy).not.toHaveBeenCalled();
      expect(mockDragManager.setupDragHandle).toHaveBeenCalledWith(dragHandle, block);

      block.cleanupDraggable();

      expect(cleanupSpy).toHaveBeenCalled();
    });

    it('cleanupDraggable is safe to call multiple times', () => {
      const { block } = createBlock();
      const dragHandle = document.createElement('div');
      const cleanupSpy = vi.fn();
      const mockDragManager = {
        setupDragHandle: vi.fn(() => cleanupSpy),
      };

      block.setupDraggable(dragHandle, mockDragManager as unknown as Parameters<typeof block.setupDraggable>[1]);
      expect(mockDragManager.setupDragHandle).toHaveBeenCalledWith(dragHandle, block);

      expect(() => {
        block.cleanupDraggable();
        block.cleanupDraggable();
        block.cleanupDraggable();
      }).not.toThrow();

      expect(cleanupSpy).toHaveBeenCalledTimes(1);
    });

    it('cleanupDraggable is safe to call without setup', () => {
      const { block } = createBlock();

      expect(() => {
        block.cleanupDraggable();
      }).not.toThrow();
    });
  });

  describe('id handling', () => {
    it('uses a provided valid nanoid as the block id', () => {
      const block = createBlock({ id: 'V1StGXR8_Z' }).block;
      expect(block.id).toBe('V1StGXR8_Z');
    });

    it('preserves a human-readable string id from input data', () => {
      const block = createBlock({ id: 'Hello World' }).block;
      expect(block.id).toBe('Hello World');
    });

    it('generates a nanoid when id is an empty string', () => {
      const block = createBlock({ id: '' }).block;
      expect(block.id).toMatch(/^[A-Za-z0-9_-]{10}$/);
    });

    it('preserves a slug-style id from input data', () => {
      const block = createBlock({ id: 'my-intro-section' }).block;
      expect(block.id).toBe('my-intro-section');
    });

    it('preserves a legacy EditorJS-style id from input data', () => {
      const block = createBlock({ id: 'toggle-example-1' }).block;
      expect(block.id).toBe('toggle-example-1');
    });

    it('generates a nanoid when id is undefined', () => {
      const block = createBlock({ id: undefined }).block;
      expect(block.id).toMatch(/^[A-Za-z0-9_-]{10}$/);
    });
  });

  describe('setReadOnly', () => {
    it('stops propagating mutations when entering readonly', () => {
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const { block } = createBlock({ readOnly: false, eventBus });

      const mutationHandler = vi.fn();

      block.on('didMutated', mutationHandler);

      // Verify mutations propagate before readonly
      const mockMutation = {
        type: 'childList',
        target: block.pluginsContent,
        addedNodes: [] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
        previousSibling: null,
        nextSibling: null,
        attributeName: null,
        attributeNamespace: null,
        oldValue: null,
      } as MutationRecord;

      eventBus.emit(RedactorDomChanged, { mutations: [mockMutation] });
      expect(mutationHandler).toHaveBeenCalledTimes(1);

      // Enter readonly
      block.setReadOnly(true);
      mutationHandler.mockClear();

      // Mutations should no longer propagate
      eventBus.emit(RedactorDomChanged, { mutations: [mockMutation] });
      expect(mutationHandler.mock.calls).toHaveLength(0);

      // Calling setReadOnly again with same state is a no-op (early return)
      block.setReadOnly(true);
      eventBus.emit(RedactorDomChanged, { mutations: [mockMutation] });
      expect(mutationHandler.mock.calls).toHaveLength(0);
    });

    it('resumes propagating mutations when exiting readonly', () => {
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const { block } = createBlock({ readOnly: true, eventBus });

      const mutationHandler = vi.fn();

      block.on('didMutated', mutationHandler);

      const mockMutation = {
        type: 'childList',
        target: block.pluginsContent,
        addedNodes: [] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
        previousSibling: null,
        nextSibling: null,
        attributeName: null,
        attributeNamespace: null,
        oldValue: null,
      } as MutationRecord;

      // In readonly, mutations should not propagate
      eventBus.emit(RedactorDomChanged, { mutations: [mockMutation] });
      expect(mutationHandler.mock.calls).toHaveLength(0);

      // Exit readonly
      block.setReadOnly(false);

      // Mutations should now propagate
      eventBus.emit(RedactorDomChanged, { mutations: [mockMutation] });
      expect(mutationHandler).toHaveBeenCalledTimes(1);

      // Calling setReadOnly again with same state is a no-op (early return)
      mutationHandler.mockClear();
      block.setReadOnly(false);
      eventBus.emit(RedactorDomChanged, { mutations: [mockMutation] });
      expect(mutationHandler.mock.calls).toHaveLength(1);
    });

    it('calls tool.setReadOnly when tool implements it', () => {
      const setReadOnlySpy = vi.fn();
      const { block } = createBlock({
        readOnly: false,
        toolSetReadOnly: setReadOnlySpy,
      });

      block.setReadOnly(true);

      expect(setReadOnlySpy).toHaveBeenCalledWith(true);
    });

    it('does not throw when tool does not implement setReadOnly', () => {
      const { block } = createBlock({ readOnly: false });

      expect(() => block.setReadOnly(true)).not.toThrow();
    });

    it('is a no-op when state matches current state', () => {
      const eventBus = new EventsDispatcher<BlokEventMap>();
      const setReadOnlySpy = vi.fn();
      const { block } = createBlock({
        readOnly: true,
        eventBus,
        toolSetReadOnly: setReadOnlySpy,
      });

      const mutationHandler = vi.fn();

      block.on('didMutated', mutationHandler);

      // Calling setReadOnly with the same state should be a no-op
      block.setReadOnly(true);

      expect(setReadOnlySpy).not.toHaveBeenCalled();

      // Verify the block's mutation state hasn't changed (still not watching)
      const mockMutation = {
        type: 'childList',
        target: block.pluginsContent,
        addedNodes: [] as unknown as NodeList,
        removedNodes: [] as unknown as NodeList,
        previousSibling: null,
        nextSibling: null,
        attributeName: null,
        attributeNamespace: null,
        oldValue: null,
      } as MutationRecord;

      eventBus.emit(RedactorDomChanged, { mutations: [mockMutation] });
      expect(mutationHandler).not.toHaveBeenCalled();
    });
  });

  describe('getToolbarAnchorElement', () => {
    it('delegates to tool instance when tool implements getToolbarAnchorElement', () => {
      const anchorElement = document.createElement('div');
      const getToolbarAnchorElement = vi.fn(() => anchorElement);

      const { block } = createBlock({
        toolOverrides: {
          render: vi.fn(() => {
            const el = document.createElement('div');

            el.setAttribute('contenteditable', 'true');

            return el;
          }),
        },
      });

      // Attach method to tool instance after creation (duck-typing, same as setReadOnly pattern)
      (block as unknown as { toolInstance: Record<string, unknown> }).toolInstance.getToolbarAnchorElement = getToolbarAnchorElement;

      const result = block.getToolbarAnchorElement();

      expect(getToolbarAnchorElement).toHaveBeenCalled();
      expect(result).toBe(anchorElement);
    });

    it('returns undefined when tool does not implement getToolbarAnchorElement', () => {
      const { block } = createBlock();

      const result = block.getToolbarAnchorElement();

      expect(result).toBeUndefined();
    });
  });

  describe('onNavigationEnter', () => {
    const keydown = (): KeyboardEvent => new KeyboardEvent('keydown', { key: 'Enter' });

    it('passes the event to the tool and reports that it handled it', () => {
      const { block } = createBlock();
      const onNavigationEnter = vi.fn(() => true);
      const event = keydown();

      (block as unknown as { toolInstance: Record<string, unknown> }).toolInstance.onNavigationEnter = onNavigationEnter;

      expect(block.onNavigationEnter(event)).toBe(true);
      expect(onNavigationEnter).toHaveBeenCalledWith(event);
    });

    it('reports false when the tool has no onNavigationEnter', () => {
      const { block } = createBlock();

      expect(block.onNavigationEnter(keydown())).toBe(false);
    });

    it('reports false when the tool returns anything but true', () => {
      const { block } = createBlock();

      (block as unknown as { toolInstance: Record<string, unknown> }).toolInstance.onNavigationEnter = vi.fn(() => 'yes');

      expect(block.onNavigationEnter(keydown())).toBe(false);
    });

    it('reports false when the tool throws', () => {
      const { block } = createBlock();

      (block as unknown as { toolInstance: Record<string, unknown> }).toolInstance.onNavigationEnter = vi.fn(() => {
        throw new Error('boom');
      });

      expect(block.onNavigationEnter(keydown())).toBe(false);
    });
  });

  describe('onNavigationActivate', () => {
    const cmdEnter = (): KeyboardEvent => new KeyboardEvent('keydown', { key: 'Enter', metaKey: true });
    const tool = (block: unknown): Record<string, unknown> => (block as { toolInstance: Record<string, unknown> }).toolInstance;

    it('asks the tool\'s own Cmd+Enter hook', () => {
      const { block } = createBlock();
      const onNavigationActivate = vi.fn(() => true);
      const onNavigationEnter = vi.fn(() => true);
      const event = cmdEnter();

      Object.assign(tool(block), { onNavigationActivate, onNavigationEnter });

      expect(block.onNavigationActivate(event)).toBe(true);
      expect(onNavigationActivate).toHaveBeenCalledWith(event);
      expect(onNavigationEnter).not.toHaveBeenCalled();
    });

    it('gives an older tool without it its Enter hook, which Cmd+Enter reached before', () => {
      const { block } = createBlock();
      const onNavigationEnter = vi.fn(() => true);
      const event = cmdEnter();

      Object.assign(tool(block), { onNavigationEnter });

      expect(block.onNavigationActivate(event)).toBe(true);
      expect(onNavigationEnter).toHaveBeenCalledWith(event);
    });

    it('never gives a read-only block the Enter hook, which opens an editor', () => {
      const { block } = createBlock({ readOnly: true });
      const onNavigationEnter = vi.fn(() => true);

      Object.assign(tool(block), { onNavigationEnter });

      expect(block.onNavigationActivate(cmdEnter())).toBe(false);
      expect(onNavigationEnter).not.toHaveBeenCalled();
    });

    it('stops the Enter fallback once the block turns read-only', () => {
      const { block } = createBlock();
      const onNavigationEnter = vi.fn(() => true);

      Object.assign(tool(block), { onNavigationEnter });
      block.setReadOnly(true);

      expect(block.onNavigationActivate(cmdEnter())).toBe(false);
      expect(onNavigationEnter).not.toHaveBeenCalled();
    });

    it('still asks a read-only block\'s own Cmd+Enter hook', () => {
      const { block } = createBlock({ readOnly: true });
      const onNavigationActivate = vi.fn(() => true);

      Object.assign(tool(block), { onNavigationActivate });

      expect(block.onNavigationActivate(cmdEnter())).toBe(true);
      expect(onNavigationActivate).toHaveBeenCalled();
    });

    it('does not fall back when the tool\'s own hook declines', () => {
      const { block } = createBlock();
      const onNavigationEnter = vi.fn(() => true);

      Object.assign(tool(block), { onNavigationActivate: vi.fn(() => false), onNavigationEnter });

      expect(block.onNavigationActivate(cmdEnter())).toBe(false);
      expect(onNavigationEnter).not.toHaveBeenCalled();
    });
  });

  describe('edit metadata', () => {
    it('should initialize lastEditedAt and lastEditedBy from constructor options', () => {
      const { block } = createBlock({
        lastEditedAt: 1712880000000,
        lastEditedBy: 'Jack Uait',
      });

      expect(block.lastEditedAt).toBe(1712880000000);
      expect(block.lastEditedBy).toBe('Jack Uait');
    });

    it('should leave lastEditedAt undefined when not provided — a load is not an edit', () => {
      // Minting a timestamp here made save() emit a key the loaded document
      // never had, so a merely-loaded document never compared equal to its
      // saved echo. The "Last edited" footer falls back to `createdAt` instead.
      const { block } = createBlock();

      expect(block.lastEditedAt).toBeUndefined();
      expect(block.lastEditedBy).toBeNull();
    });

    it('should stamp a non-persisted createdAt so the settings footer always has a date', () => {
      const before = Date.now();
      const { block } = createBlock();
      const after = Date.now();

      expect(block.createdAt).toBeGreaterThanOrEqual(before);
      expect(block.createdAt).toBeLessThanOrEqual(after);
    });
  });
});
