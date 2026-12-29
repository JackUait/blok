/**
 * A field that saves on blur (a caption) holds typing that is not in history
 * yet. An undo key pressed in it must first land that typing as its own step,
 * then undo, so the press takes back the typing and not an older edit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KeyboardController } from '../../../src/components/modules/uiControllers/controllers/keyboard';
import { EventsDispatcher } from '../../../src/components/utils/events';
import type { BlokEventMap } from '../../../src/components/events';
import type { BlokModules } from '../../../src/types-internal/blok-modules';

const controllers: KeyboardController[] = [];

const mount = (): { field: HTMLElement; calls: string[]; settle: () => void } => {
  const calls: string[] = [];
  const settled: Array<() => void> = [];
  const wrapper = document.createElement('div');

  wrapper.setAttribute('data-blok-testid', 'blok-editor');
  document.body.appendChild(wrapper);
  const redactor = document.createElement('div');

  wrapper.appendChild(redactor);
  const field = document.createElement('div');

  field.setAttribute('contenteditable', 'true');
  // jsdom focuses only elements with a tabindex.
  field.tabIndex = 0;
  field.addEventListener('blur', () => calls.push('blur'));
  redactor.appendChild(field);

  const blok = {
    BlockManager: { currentBlock: undefined, noteUserInput: vi.fn(), unsetCurrentBlock: vi.fn() },
    BlockSelection: { navigationModeEnabled: false, anyBlockSelected: false },
    BlockSettings: { contains: vi.fn(() => false) },
    BlockEvents: { keydown: vi.fn(), handleSelectionKey: vi.fn(() => false) },
    Toolbar: { close: vi.fn(), hideUntilPointerMoves: vi.fn(), toolbox: { opened: false, close: vi.fn() } },
    DragManager: { isDragging: false },
    YjsManager: {
      isDestroying: false,
      undo: vi.fn(() => calls.push('undo') > 0),
      redo: vi.fn(() => calls.push('redo') > 0),
      markCaretBeforeChange: vi.fn(),
      beginGesture: vi.fn((kind: string) => calls.push(`gesture:${kind}`)),
      onPendingBlockWritesSettled: vi.fn((callback: () => void) => {
        settled.push(callback);

        return (): void => {};
      }),
    },
    I18n: { t: (key: string) => key },
  } as unknown as BlokModules;
  const controller = new KeyboardController({
    config: { holder: document.createElement('div') },
    eventsDispatcher: new EventsDispatcher<BlokEventMap>(),
    someToolbarOpened: (): boolean => false,
  });

  controller.state = blok;
  controller.setRedactorElement(redactor);
  controller.setWrapperElement(wrapper);
  controller.enable();
  controllers.push(controller);

  return { field, calls, settle: () => settled.splice(0).forEach((callback) => callback()) };
};

const press = (target: EventTarget, init: KeyboardEventInit): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
};

describe('history keys in a field that saves on blur', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    controllers.forEach((controller) => controller.disable());
    controllers.length = 0;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('Ctrl+Z blurs the field as a new step, then undoes once its write lands', () => {
    const { field, calls, settle } = mount();

    field.setAttribute('data-blok-draft-field', '');
    field.focus();
    press(field, { key: 'z', ctrlKey: true });

    expect(calls).toEqual(['gesture:discrete', 'blur']);
    settle();
    expect(calls).toEqual(['gesture:discrete', 'blur', 'undo']);
  });

  it('Ctrl+Shift+Z does the same for redo', () => {
    const { field, calls, settle } = mount();

    field.setAttribute('data-blok-draft-field', '');
    field.focus();
    press(field, { key: 'z', ctrlKey: true, shiftKey: true });
    settle();

    expect(calls).toEqual(['gesture:discrete', 'blur', 'redo']);
  });

  it('a plain editable undoes at once, with no blur and no new step', () => {
    const { field, calls } = mount();

    field.focus();
    press(field, { key: 'z', ctrlKey: true });

    expect(calls).toEqual(['undo']);
  });
});
