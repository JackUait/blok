import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openAltPopover } from '../../../src/tools/image/alt-popover';
import { simulateKeydown } from '../../helpers/simulate';
import { renderPopovers } from '../helpers/render-popovers';

/**
 * Dispatch a capture-phase pointerdown whose target is the given element.
 * The shared dismissal layer keys outside-dismiss off pointerdown.
 */
const pressPointerDown = (target: EventTarget): void => {
  const event = new PointerEvent('pointerdown', { bubbles: true });

  Object.defineProperty(event, 'target', { value: target });
  document.dispatchEvent(event);
};

beforeEach(() => {
  renderPopovers();
  if (!('popover' in HTMLElement.prototype)) {
    Object.defineProperty(HTMLElement.prototype, 'popover', {
      configurable: true,
      get(this: HTMLElement) { return this.getAttribute('popover'); },
      set(this: HTMLElement, v: string) { this.setAttribute('popover', v); },
    });
  }
  if (typeof (HTMLElement.prototype as unknown as { showPopover?: () => void }).showPopover !== 'function') {
    (HTMLElement.prototype as unknown as { showPopover: () => void }).showPopover = function showPopover() {};
    (HTMLElement.prototype as unknown as { hidePopover: () => void }).hidePopover = function hidePopover() {};
  }
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

interface OpenOverrides {
  anchor?: HTMLElement;
  value?: string;
  onSave?: (next: string) => void;
  onCancel?: () => void;
}

const open = (overrides: OpenOverrides = {}): (() => void) => {
  const anchor = overrides.anchor ?? (() => {
    const b = document.createElement('button');
    b.textContent = 'Alt';
    document.body.appendChild(b);
    return b;
  })();
  return openAltPopover({
    anchor,
    value: overrides.value ?? '',
    onSave: overrides.onSave ?? vi.fn(),
    onCancel: overrides.onCancel ?? vi.fn(),
  });
};

describe('openAltPopover', () => {
  it('mounts popover with dialog role + accessible label', () => {
    const detach = open();
    const popover = document.body.querySelector<HTMLElement>(
      '[data-role="image-alt-popover"]'
    );
    expect(popover).not.toBeNull();
    expect(popover!.getAttribute('role')).toBe('dialog');
    expect(popover!.getAttribute('aria-label')).toBe('Edit alt text');
    detach();
  });

  it('renders description text about accessibility', () => {
    const detach = open();
    const popover = document.body.querySelector<HTMLElement>(
      '[data-role="image-alt-popover"]'
    )!;
    expect(popover.textContent).toContain(
      'Describe this image for people who can’t see it.'
    );
    detach();
  });

  it('textarea prefilled with current value and focused', () => {
    const detach = open({ value: 'pretty flower' });
    const textarea = document.body.querySelector<HTMLTextAreaElement>(
      '[data-role="image-alt-popover"] textarea'
    )!;
    expect(textarea.value).toBe('pretty flower');
    expect(textarea).toHaveFocus();
    detach();
  });

  it('Enter key commits onSave and detaches', () => {
    const onSave = vi.fn();
    const detach = open({ onSave });
    const textarea = document.body.querySelector<HTMLTextAreaElement>(
      '[data-role="image-alt-popover"] textarea'
    )!;
    textarea.value = 'typed';
    simulateKeydown(textarea, 'Enter', { cancelable: true });
    expect(onSave).toHaveBeenCalledWith('typed');
    expect(document.body.querySelector('[data-role="image-alt-popover"]')).toBeNull();
    detach();
  });

  it('Shift+Enter inserts newline, does not commit', () => {
    const onSave = vi.fn();
    const detach = open({ onSave });
    const textarea = document.body.querySelector<HTMLTextAreaElement>(
      '[data-role="image-alt-popover"] textarea'
    )!;
    textarea.value = 'line one';
    simulateKeydown(textarea, 'Enter', { shiftKey: true, cancelable: true });
    expect(onSave).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-role="image-alt-popover"]')).not.toBeNull();
    detach();
  });

  it('Escape calls onCancel and detaches', () => {
    const onCancel = vi.fn();
    const onSave = vi.fn();
    const detach = open({ onCancel, onSave });
    const textarea = document.body.querySelector<HTMLTextAreaElement>(
      '[data-role="image-alt-popover"] textarea'
    )!;
    textarea.value = 'changed';
    simulateKeydown(textarea, 'Escape', { cancelable: true });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(document.body.querySelector('[data-role="image-alt-popover"]')).toBeNull();
    detach();
  });

  it('links the description via aria-describedby', () => {
    const detach = open();
    const popover = document.body.querySelector<HTMLElement>(
      '[data-role="image-alt-popover"]'
    )!;
    const describedBy = popover.getAttribute('aria-describedby');

    expect(describedBy).toBeTruthy();
    const description = popover.querySelector('.blok-image-alt-popover__description');
    expect(description?.id).toBe(describedBy);
    detach();
  });

  it('pressing outside commits onSave and detaches', () => {
    const onSave = vi.fn();
    const detach = open({ onSave });
    const textarea = document.body.querySelector<HTMLTextAreaElement>(
      '[data-role="image-alt-popover"] textarea'
    )!;
    textarea.value = 'committed';
    pressPointerDown(document.body);
    expect(onSave).toHaveBeenCalledWith('committed');
    expect(document.body.querySelector('[data-role="image-alt-popover"]')).toBeNull();
    detach();
  });

  it('removes its dismissal listeners on detach (H12 symmetry)', () => {
    const onCancel = vi.fn();
    const onSave = vi.fn();
    const detach = open({ onCancel, onSave });

    detach();

    // After teardown, neither Escape nor an outside press may fire callbacks —
    // the old code added the keydown to the textarea but tried to remove it from
    // document, leaking the listener.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    pressPointerDown(document.body);

    expect(onCancel).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('detach removes popover and is idempotent', () => {
    const detach = open();
    expect(document.body.querySelector('[data-role="image-alt-popover"]')).not.toBeNull();
    detach();
    expect(document.body.querySelector('[data-role="image-alt-popover"]')).toBeNull();
    expect(() => detach()).not.toThrow();
  });
});
