import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/dom';

import { AssistantBar } from '../../../../../src/components/modules/assistant/assistant-bar';
import { LOOPS } from '../../../../../src/components/modules/assistant/character/drawing';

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

describe('assistant bar: its mark', () => {
  let bar: AssistantBar;

  const marks = (): Element[] => [...bar.element.querySelectorAll('[data-blok-assistant-icon]')];
  const states = (): Array<string | null | undefined> => marks().map((mark) => mark.querySelector('svg')?.getAttribute('data-blok-character'));
  const type = (text: string): void => {
    const field = bar.element.querySelector('textarea');

    if (field === null) {
      throw new Error('no field');
    }
    field.value = text;
    fireEvent.input(field);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    bar = new AssistantBar((key) => key, callbacks);
    document.body.append(bar.element);
  });

  afterEach(() => {
    bar.destroy();
    bar.element.remove();
    vi.restoreAllMocks();
  });

  it('draws one Blok at 28px, as the bar\'s own child: outside the field row and the answer', () => {
    expect(marks()).toHaveLength(1);
    expect(marks()[0].parentElement).toBe(bar.element);
    expect(marks()[0].querySelectorAll('svg')).toHaveLength(1);
    expect(marks()[0].querySelector('svg')?.getAttribute('width')).toBe('28');
    expect(marks()[0].querySelector('[data-blok-character-part="doodle"]')?.getAttribute('d')).toBe(LOOPS);
    expect(bar.element.querySelector('[data-blok-assistant-row] [data-blok-assistant-icon], [data-blok-assistant-head] [data-blok-assistant-icon]')).toBeNull();
  });

  it('peeks over the edge only while he rests on an empty field, and sits up for everything else', () => {
    const peeking = (): boolean => bar.element.hasAttribute('data-blok-assistant-peeking');

    expect(peeking()).toBe(true);

    type('Write a plan');
    expect(peeking()).toBe(false);

    type('');
    expect(peeking()).toBe(true);

    bar.render({ kind: 'working', status: 'Thinking…' });
    expect(peeking()).toBe(false);

    bar.render({ kind: 'answered', reply: 'Done.', changed: true, edited: true });
    expect(peeking()).toBe(false);

    bar.render({ kind: 'error', message: 'Stopped.', changed: false });
    expect(peeking()).toBe(false);

    bar.render({ kind: 'prompt' });
    expect(peeking()).toBe(true);
  });

  it('has no rose and no light left', () => {
    expect(bar.element.querySelector('[data-blok-assistant-light]')).toBeNull();
    expect(bar.element.querySelector('linearGradient')).toBeNull();
  });

  it('rests on an empty field and listens once something is typed', () => {
    expect(states()).toEqual(['rest']);

    type('Write a plan');
    expect(states()).toEqual(['listen']);

    type('');
    expect(states()).toEqual(['rest']);
  });

  it('thinks while the model thinks or reads, and writes while it writes', () => {
    bar.render({ kind: 'working', status: 'Thinking…' });
    expect(states()).toEqual(['think']);

    bar.render({ kind: 'working', status: 'Writing a paragraph…', writing: true });
    expect(states()).toEqual(['write']);

    bar.render({ kind: 'working', status: 'Reading the page…', writing: false });
    expect(states()).toEqual(['think']);
  });

  it('is done when the answer lands and stopped when the run fails or is stopped', () => {
    bar.render({ kind: 'answered', reply: 'Done.', changed: true, edited: true });
    expect(states()).toEqual(['done']);

    bar.render({ kind: 'error', message: 'Stopped.', changed: false });
    expect(states()).toEqual(['stop']);
  });

  it('listens again as soon as a follow-up is typed after an answer', () => {
    bar.render({ kind: 'answered', reply: 'Done.', changed: true, edited: true });
    type('And a table');

    expect(states()).toEqual(['listen']);
  });

  it('goes back to rest for a new prompt', () => {
    bar.render({ kind: 'error', message: 'Stopped.', changed: false });
    bar.render({ kind: 'prompt' });

    expect(states()).toEqual(['rest']);
  });
});
