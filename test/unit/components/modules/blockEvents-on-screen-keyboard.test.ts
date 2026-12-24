import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockEvents } from '../../../../src/components/modules/blockEvents';
import { EmojiTrigger } from '../../../../src/components/modules/blockEvents/composers/emojiTrigger';
import { MarkdownShortcuts } from '../../../../src/components/modules/blockEvents/composers/markdownShortcuts';
import { BlockEventBinder } from '../../../../src/components/modules/blockManager/event-binder';
import { EventsDispatcher } from '../../../../src/components/utils/events';
import type { Block } from '../../../../src/components/block';
import type { BlokEventMap } from '../../../../src/components/events';
import type { BlokModules } from '../../../../src/types-internal/blok-modules';

const TEXT_TOOL = { name: 'paragraph', isDefault: true, isLineBreaksEnabled: false, enabledInlineTools: true };
const CODE_TOOL = { name: 'code', isDefault: false, isLineBreaksEnabled: true, enabledInlineTools: true };

const caretToEnd = (input: HTMLElement): void => {
  const range = document.createRange();

  range.selectNodeContents(input);
  range.collapse(false);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
};

/** A block wired as in the editor: events reach BlockEvents through its holder. */
const setup = (text: string, tool = TEXT_TOOL, inlineEmoji = false): {
  input: HTMLElement;
  toolboxOpen: ReturnType<typeof vi.fn>;
  startSubStep: ReturnType<typeof vi.fn>;
  insertContent: ReturnType<typeof vi.fn>;
  toolbox: { openedBySlash: boolean };
  destroy: () => void;
} => {
  const wrapper = document.createElement('div');
  const holder = document.createElement('div');
  const input = document.createElement('div');

  input.setAttribute('contenteditable', 'true');
  input.textContent = text;
  holder.append(input);
  wrapper.append(holder);
  document.body.append(wrapper);
  caretToEnd(input);

  const block = { id: 'b1', name: tool.name, holder, currentInput: input, tool, call: vi.fn() } as unknown as Block;
  const toolbox = { open: vi.fn(), opened: false, openedBySlash: false };
  const startSubStep = vi.fn();
  const insertContent = vi.fn();
  const eventsDispatcher = new EventsDispatcher<BlokEventMap>();
  const blockEvents = new BlockEvents({ config: { emojiPicker: false, inlineEmoji } as never, eventsDispatcher });

  toolbox.open.mockImplementation(() => {
    toolbox.openedBySlash = true;
  });
  blockEvents.state = {
    Toolbar: { opened: false, moveAndOpen: vi.fn(), discardPlusContext: vi.fn(), toolbox },
    BlockSelection: { anyBlockSelected: false, clearSelection: vi.fn(), selectedBlocks: [] },
    BlockManager: { currentBlock: block, setCurrentBlockByChildNode: vi.fn(() => block) },
    BlockSettings: { opened: false, contains: () => false },
    InlineToolbar: { opened: false },
    Caret: { resetGoalColumn: vi.fn(), insertContentAtCaretPosition: insertContent },
    CrossBlockSelection: { textSelection: null },
    ReadOnly: { isEnabled: false },
    Tools: { blockTools: new Map() },
    PersonMentions: { enabled: false, known: null, me: () => null },
    I18n: { t: (key: string) => key, getLocale: () => 'en' },
    UI: { nodes: { wrapper }, checkEmptiness: vi.fn() },
    YjsManager: { startSubStep, stopCapturing: vi.fn() },
  } as unknown as BlokModules;

  new BlockEventBinder({
    blockEvents,
    listeners: {
      on: (element, type, handler, options) => element.addEventListener(type, handler, options),
      clearAll: vi.fn(),
    },
    eventsDispatcher,
    getBlockIndex: () => 0,
    onBlockMutated: () => block,
  }).bindBlockEvents({ ...block, on: vi.fn() } as unknown as Block);

  return {
    input,
    toolboxOpen: toolbox.open,
    startSubStep,
    insertContent,
    toolbox,
    destroy: () => {
      (blockEvents as unknown as { listeners: { removeAll: () => void } }).listeners.removeAll();
      blockEvents.destroy();
    },
  };
};

const press = (input: HTMLElement, key: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });

  input.dispatchEvent(event);

  return event;
};

const insert = (input: HTMLElement, data: string, type: { inputType?: string; isComposing?: boolean } = {}): void => {
  const init = { inputType: 'insertText', data, bubbles: true, ...type };

  input.dispatchEvent(new InputEvent('beforeinput', { ...init, cancelable: true }));
  input.append(data);
  input.normalize();
  caretToEnd(input);
  input.dispatchEvent(new InputEvent('input', init));
};

describe('BlockEvents — text from an on-screen keyboard', () => {
  let current: ReturnType<typeof setup> | undefined;
  const make = (...args: Parameters<typeof setup>): ReturnType<typeof setup> => {
    current = setup(...args);

    return current;
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    current?.destroy();
    document.body.replaceChildren();
    window.getSelection()?.removeAllRanges();
    vi.restoreAllMocks();
  });

  it.each(['', 'Boats '])('opens the menu for a "/" sent as text after "%s"', (text) => {
    const { input, toolboxOpen, insertContent } = make(text);

    press(input, 'Unidentified');
    insert(input, '/');

    expect(toolboxOpen).toHaveBeenCalledTimes(1);
    // The keyboard wrote the "/" itself.
    expect(insertContent).not.toHaveBeenCalled();
  });

  it('starts the undo step of the "/" before the "/" is in the text', () => {
    const { input, startSubStep } = make('Boats ');
    const texts: Array<string | null> = [];

    startSubStep.mockImplementation(() => texts.push(input.textContent));
    insert(input, '/');

    expect(texts).toEqual(['Boats ']);
  });

  it.each([
    ['right after a letter', 'and', TEXT_TOOL],
    ['in a code block', '', CODE_TOOL],
  ])('leaves a "/" %s as text', (_where, text, tool) => {
    const { input, toolboxOpen } = make(text, tool);

    insert(input, '/');

    expect(toolboxOpen).not.toHaveBeenCalled();
  });

  it('leaves a pasted "/" as text', () => {
    const { input, toolboxOpen } = make('');

    insert(input, '/', { inputType: 'insertFromPaste' });

    expect(toolboxOpen).not.toHaveBeenCalled();
  });

  it('does not open again for a "/" in the query of the open menu', () => {
    const { input, toolboxOpen, toolbox } = make('/');

    toolbox.openedBySlash = true;
    insert(input, '/');

    expect(toolboxOpen).not.toHaveBeenCalled();
  });

  it('opens once for a real key', () => {
    const { input, toolboxOpen, insertContent } = make('');
    const event = press(input, '/');

    expect(event.defaultPrevented).toBe(true);
    expect(insertContent).toHaveBeenCalledTimes(1);
    expect(toolboxOpen).toHaveBeenCalledTimes(1);
  });

  it('leaves a real "/" key that a tool kept to itself', () => {
    const { input, toolboxOpen } = make('');

    input.addEventListener('keydown', (event) => event.stopPropagation());
    press(input, '/');
    insert(input, '/');

    expect(toolboxOpen).not.toHaveBeenCalled();
  });

  it('waits for the end of a composition', () => {
    const { input, toolboxOpen } = make('');

    insert(input, '/', { inputType: 'insertCompositionText', isComposing: true });
    expect(toolboxOpen).not.toHaveBeenCalled();

    input.dispatchEvent(new CompositionEvent('compositionend', { data: '/', bubbles: true }));
    expect(toolboxOpen).toHaveBeenCalledTimes(1);
  });

  it('leaves a "/" that ends a composed word', () => {
    const { input, toolboxOpen } = make('and/');

    input.dispatchEvent(new CompositionEvent('compositionend', { data: 'and/', bubbles: true }));

    expect(toolboxOpen).not.toHaveBeenCalled();
  });

  it('gives the end of a composition to the markdown shortcuts', () => {
    const handleInput = vi.spyOn(MarkdownShortcuts.prototype, 'handleInput').mockReturnValue(false);
    const { input } = make('**boat**');

    input.dispatchEvent(new CompositionEvent('compositionend', { data: 'boat**', bubbles: true }));

    expect(handleInput).toHaveBeenCalledTimes(1);
    expect(handleInput.mock.calls[0][0]).toMatchObject({ inputType: 'insertText', data: '*' });
  });

  it.each([[true, 1], [false, 0]])('gives the end of a composition to the emoji menu when it is on: %s', (inlineEmoji, times) => {
    const handleInput = vi.spyOn(EmojiTrigger.prototype, 'handleInput').mockResolvedValue(false);
    const { input } = make(':fi', TEXT_TOOL, inlineEmoji);

    input.dispatchEvent(new CompositionEvent('compositionend', { data: 'fi', bubbles: true }));

    expect(handleInput).toHaveBeenCalledTimes(times);
  });
});
