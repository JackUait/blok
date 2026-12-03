import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/dom';

import { AssistantBar } from '../../../../../src/components/modules/assistant/assistant-bar';
import { mountCharacter } from '../../../../../src/components/modules/assistant/character';

vi.mock('../../../../../src/components/modules/assistant/character', () => ({
  mountCharacter: vi.fn(() => ({
    setState: vi.fn(),
    touch: vi.fn(),
    cheer: vi.fn(),
    sadden: vi.fn(),
    lookAt: vi.fn(),
    pressOn: vi.fn(),
    destroy: vi.fn(),
  })),
}));

const callbacks = {
  onSubmit: vi.fn(),
  onStop: vi.fn(),
  onKeep: vi.fn(),
  onDiscard: vi.fn(),
  onContinue: vi.fn(),
  onInsert: vi.fn(),
  onEscape: vi.fn(),
  onThinking: vi.fn(),
};

describe('assistant bar: how it drives Blok', () => {
  let bar: AssistantBar;

  const blok = (index: number): ReturnType<typeof mountCharacter> => {
    const made = vi.mocked(mountCharacter).mock.results[index]?.value as ReturnType<typeof mountCharacter> | undefined;

    if (made === undefined) {
      throw new Error(`no character ${index}`);
    }

    return made;
  };
  const field = (): HTMLTextAreaElement => {
    const found = bar.element.querySelector('textarea');

    if (found === null) {
      throw new Error('no field');
    }

    return found;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    bar = new AssistantBar((key) => key, callbacks);
    document.body.append(bar.element);
  });

  afterEach(() => {
    bar.element.remove();
    vi.restoreAllMocks();
  });

  it('mounts one Blok in each mark, at 24px, and he reacts to presses on his own spot', () => {
    const marks = [...bar.element.querySelectorAll('[data-blok-assistant-icon]')];

    expect(vi.mocked(mountCharacter).mock.calls).toEqual([[marks[0], 24], [marks[1], 24]]);
    expect(blok(0).pressOn).toHaveBeenCalledWith(marks[0]);
    expect(blok(1).pressOn).toHaveBeenCalledWith(marks[1]);
  });

  it('keeps him awake on every key typed', () => {
    field().value = 'a';
    fireEvent.input(field());

    expect(blok(0).touch).toHaveBeenCalledTimes(1);
    expect(blok(1).touch).toHaveBeenCalledTimes(1);
  });

  it('points his eyes at the end of the typed text, inside the field', () => {
    const gaze = vi.mocked(blok(1).lookAt).mock.calls[0]?.[0];

    vi.spyOn(field(), 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 40, 300, 28));
    field().value = 'Write a plan';

    const point = gaze?.();

    expect(point?.[0]).toBeGreaterThanOrEqual(100);
    expect(point?.[0]).toBeLessThanOrEqual(400);
    expect(point?.[1]).toBe(54);
  });

  it('is pleased on Keep and looks down on Discard', () => {
    bar.render({ kind: 'answered', reply: 'Done.', changed: true, edited: true });

    fireEvent.click(bar.element.querySelector('[data-blok-assistant-keep]') as Element);
    expect(blok(0).cheer).toHaveBeenCalledTimes(1);
    expect(blok(1).cheer).toHaveBeenCalledTimes(1);
    expect(callbacks.onKeep).toHaveBeenCalledTimes(1);

    fireEvent.click(bar.element.querySelector('[data-blok-assistant-undo]') as Element);
    expect(blok(0).sadden).toHaveBeenCalledTimes(1);
    expect(callbacks.onDiscard).toHaveBeenCalledTimes(1);
  });

  it('lets both go on destroy', () => {
    bar.destroy();

    expect(blok(0).destroy).toHaveBeenCalledTimes(1);
    expect(blok(1).destroy).toHaveBeenCalledTimes(1);
  });
});
