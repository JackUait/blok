import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PopoverDesktop } from '../../../../../src/components/utils/popover/popover-desktop';

const key = (target: HTMLElement, name: 'ArrowUp' | 'ArrowDown' | 'Enter', keyCode: number): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, code: name, keyCode, bubbles: true }));
};

/** research/30 §B7c: the "/" menu's footer "Close menu  esc". */
describe('PopoverDesktop footer', () => {
  let popover: PopoverDesktop;
  let onActivate: ReturnType<typeof vi.fn<() => void>>;

  const footer = (): HTMLElement => {
    const el = popover.getElement().querySelector<HTMLElement>('[data-blok-testid="popover-footer-action"]');

    if (el === null) {
      throw new Error('no footer');
    }

    return el;
  };
  const focusedName = (): string | null => {
    const el = popover.getElement().querySelector('[data-blok-focused="true"]');

    return el === null ? null : el.getAttribute('data-blok-item-name') ?? el.getAttribute('data-blok-testid');
  };

  beforeEach(() => {
    vi.clearAllMocks();
    onActivate = vi.fn<() => void>();
    popover = new PopoverDesktop({
      items: [
        { title: 'Alpha', name: 'alpha', onActivate: vi.fn() },
        { title: 'Beta', name: 'beta', onActivate: vi.fn() },
      ],
    });
    popover.setFooter({ label: 'Close menu', shortcut: 'esc', onActivate });
    document.body.appendChild(popover.getElement());
  });

  afterEach(() => {
    popover.destroy();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('reads "Close menu" with "esc" on its right, outside the scrolling list', () => {
    const el = footer();

    expect(el.textContent).toBe('Close menuesc');
    expect(el.getAttribute('role')).toBe('button');
    expect(el.querySelector('[aria-hidden="true"]')?.textContent).toBe('esc');
    expect(el.closest('[data-blok-popover-items]')).toBeNull();
    expect(el.closest('[data-blok-popover-container]')).not.toBeNull();
  });

  // Notion's tertiary ink is 2.5:1 on white; small text keeps 4.5:1 (src/styles/COLOR-TOKENS.md).
  it('sets "Close menu" in regular weight and "esc" in secondary ink', () => {
    const [label, shortcut] = Array.from(footer().children);

    expect(label.classList.contains('font-normal')).toBe(true);
    expect(label.classList.contains('font-medium')).toBe(false);
    expect(shortcut.classList.contains('text-text-soft')).toBe(true);
    expect(shortcut.classList.contains('text-(--blok-text-faint)')).toBe(false);
  });

  it('is reached by ArrowUp from the first row, and ArrowUp from it goes to the last row', () => {
    popover.show();
    key(popover.getElement(), 'ArrowDown', 40);
    expect(focusedName()).toBe('alpha');

    key(popover.getElement(), 'ArrowUp', 38);
    expect(focusedName()).toBe('popover-footer-action');

    key(popover.getElement(), 'ArrowUp', 38);
    expect(focusedName()).toBe('beta');
  });

  it('runs its action on Enter and on click', () => {
    popover.show();
    key(popover.getElement(), 'ArrowUp', 38);
    key(popover.getElement(), 'Enter', 13);
    expect(onActivate).toHaveBeenCalledTimes(1);

    footer().click();
    expect(onActivate).toHaveBeenCalledTimes(2);
  });

  it('keeps the caret where it is on mousedown', () => {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

    footer().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('stays after a search that matches', () => {
    popover.show();
    popover.filterItems('beta');
    expect(focusedName()).toBe('beta');
    expect(footer().isConnected).toBe(true);
  });

  describe('a search that matches nothing', () => {
    const hidden = (selector: string): boolean => {
      const el = popover.getElement().querySelector<HTMLElement>(selector);

      if (el === null) {
        throw new Error(`no ${selector}`);
      }

      return el.classList.contains('hidden');
    };

    it('selects the footer row, so Enter runs it', () => {
      popover.show();
      popover.filterItems('zzz');

      expect(focusedName()).toBe('popover-footer-action');
      key(popover.getElement(), 'Enter', 13);
      expect(onActivate).toHaveBeenCalledTimes(1);
    });

    it('leaves the footer row alone in the card: no message, no list, no divider', () => {
      popover.show();
      popover.filterItems('zzz');

      expect(hidden('[data-blok-testid="popover-nothing-found"]')).toBe(true);
      expect(hidden('[data-blok-testid="popover-items"]')).toBe(true);
      expect(hidden('[data-blok-testid="popover-footer-divider"]')).toBe(true);
      expect(footer().isConnected).toBe(true);
    });

    it('still announces "Nothing found"', () => {
      popover.show();
      popover.filterItems('zzz');

      expect(popover.getElement().querySelector('[data-blok-testid="popover-results-announcer"]')?.textContent).toBe('Nothing found');
    });

    it('brings the list and the divider back when a query matches again', () => {
      popover.show();
      popover.filterItems('zzz');
      popover.filterItems('beta');

      expect(hidden('[data-blok-testid="popover-items"]')).toBe(false);
      expect(hidden('[data-blok-testid="popover-footer-divider"]')).toBe(false);
      expect(focusedName()).toBe('beta');

      popover.filterItems('zzz');
      popover.filterItems('');
      expect(hidden('[data-blok-testid="popover-items"]')).toBe(false);
      expect(hidden('[data-blok-testid="popover-footer-divider"]')).toBe(false);
    });
  });

  it('a menu with no footer still shows the "Nothing found" message', () => {
    const plain = new PopoverDesktop({ items: [{ title: 'Alpha', name: 'alpha', onActivate: vi.fn() }] });

    document.body.appendChild(plain.getElement());
    plain.show();
    plain.filterItems('zzz');

    const message = plain.getElement().querySelector('[data-blok-testid="popover-nothing-found"]');

    expect(message?.classList.contains('hidden')).toBe(false);
    expect(plain.getElement().querySelector('[data-blok-testid="popover-items"]')?.classList.contains('hidden')).toBe(false);
    plain.destroy();
  });

  it('has no hint and paints its highlight with the rows\' neutral tokens', () => {
    const classes = footer().className.split(' ');
    const row = popover.getElement().querySelector<HTMLElement>('[data-blok-item-name="alpha"]');

    expect(footer().hasAttribute('aria-describedby')).toBe(false);
    expect(classes).toContain('data-[blok-focused="true"]:bg-fill-row-hover-overlay');
    expect(classes).toContain('can-hover:hover:bg-fill-row-hover-overlay');
    expect(classes).toContain('text-text');
    expect(row?.className).toContain('data-[blok-focused="true"]:bg-fill-row-hover-overlay');
    expect(footer().className).not.toMatch(/blue|accent|link/);
  });
});
