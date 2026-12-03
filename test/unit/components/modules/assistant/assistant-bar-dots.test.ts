import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { within } from '@testing-library/dom';

import { AssistantBar } from '../../../../../src/components/modules/assistant/assistant-bar';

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

describe('assistant bar: the dots of a step line', () => {
  let bar: AssistantBar;

  const status = (): HTMLElement => within(bar.element).getByRole('status', { hidden: true });
  const dots = (): Element[] => [...status().querySelectorAll('[data-blok-assistant-dot]')];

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

  it('draws the line\'s "…" as three dots that can move one by one', () => {
    bar.render({ kind: 'working', status: 'Thinking…' });

    expect(dots()).toHaveLength(3);
    dots().forEach((dot) => expect(dot.textContent).toBe(''));
    expect(status().querySelector('[data-blok-assistant-dots]')?.getAttribute('aria-hidden')).toBeNull();
  });

  it('keeps the line\'s text whole, for screen readers, find and copy', () => {
    bar.render({ kind: 'working', status: 'Writing a paragraph…' });

    expect(status().textContent).toBe('Writing a paragraph…');
    expect(status().querySelector('[data-blok-assistant-ellipsis]')?.textContent).toBe('…');
  });

  it('leaves a line without "…" as plain text', () => {
    bar.render({ kind: 'working', status: 'Working' });

    expect(status().textContent).toBe('Working');
    expect(status().childElementCount).toBe(0);
  });

  it('swaps the line without piling up dots', () => {
    bar.render({ kind: 'working', status: 'Thinking…' });
    bar.render({ kind: 'working', status: 'Reading the page…' });

    expect(status().textContent).toBe('Reading the page…');
    expect(dots()).toHaveLength(3);
  });

  it('is empty again when the run ends, so the empty line hides', () => {
    bar.render({ kind: 'working', status: 'Thinking…' });
    bar.render({ kind: 'prompt' });

    expect(status().childNodes).toHaveLength(0);
  });
});
