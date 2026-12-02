import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alert, confirm, prompt, getWrapper, CSS, createDismissButton, NOTIFIER_DISMISS_KEY, drawResolved } from '../../../../src/components/utils/notifier/draw';
import { destroyAnnouncer } from '../../../../src/components/utils/announcer';
import { show } from '../../../../src/components/utils/notifier/index';
import { IconCross20 } from '../../../../src/components/icons';

describe('Notifier draw', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('alert', () => {
    it('does not render an icon element (dark pill has no icon)', () => {
      const el = alert({ message: 'Hello' });
      const icon = el.querySelector('[data-blok-testid="notification-icon"]');

      expect(icon).toBeNull();
    });

    it('does not render a close button (dark pill has no close button)', () => {
      const el = alert({ message: 'Test' });
      const cross = el.querySelector('[data-blok-testid="notification-cross"]');

      expect(cross).toBeNull();
    });

    it('uses flex layout for message alignment', () => {
      const el = alert({ message: 'Layout test' });

      expect(el.className).toContain('flex');
    });

    it('preserves existing data-blok-testid behavior for styled alerts', () => {
      const success = alert({ message: 'ok', style: 'success' });

      expect(success.getAttribute('data-blok-testid')).toBe('notification-success');

      const error = alert({ message: 'fail', style: 'error' });

      expect(error.getAttribute('data-blok-testid')).toBe('notification-error');

      const plain = alert({ message: 'plain' });

      expect(plain.getAttribute('data-blok-testid')).toBe('notification');
    });

    it('removes notification when close button is clicked', () => {
      // Dark pill has no cross button; notification is dismissed by timeout only.
      // This test verifies that no spurious close button exists.
      const el = alert({ message: 'removeme' });

      document.body.appendChild(el);
      const cross = el.querySelector('[data-blok-testid="notification-cross"]');

      expect(cross).toBeNull();
      el.remove();
    });
  });

  describe('alert accessibility', () => {
    it('renders a live region announcing the message politely', async () => {
      const el = alert({ message: 'hi' });

      expect(el.getAttribute('role')).toBe('status');

      const live = el.querySelector('[aria-live]');

      expect(live?.getAttribute('aria-live')).toBe('polite');

      // The live region text lands a microtask after the node is connected.
      document.body.appendChild(el);
      await Promise.resolve();

      expect(live?.textContent).toBe('hi');
      el.remove();
    });

    it('announces error-style alerts assertively', () => {
      const el = alert({ message: 'bad', style: 'error' });
      const live = el.querySelector('[aria-live]');

      expect(live?.getAttribute('aria-live')).toBe('assertive');
    });

    it('inserts the live region empty and populates it only after insertion + a microtask', async () => {
      const el = alert({ message: 'deferred hi' });
      const live = el.querySelector('[aria-live]');

      expect(live).not.toBeNull();

      // Connect the node the way index.ts appendNotify would.
      document.body.appendChild(el);

      // Present but still empty at insertion time so screen readers announce the mutation.
      expect(live?.textContent).toBe('');
      expect(live?.getAttribute('aria-live')).toBe('polite');

      await Promise.resolve();

      expect(live?.textContent).toBe('deferred hi');
      el.remove();
    });

    it('populates an error alert live region assertively after a microtask', async () => {
      const el = alert({ message: 'bad', style: 'error' });
      const live = el.querySelector('[aria-live]');

      expect(live?.getAttribute('aria-live')).toBe('assertive');

      document.body.appendChild(el);
      expect(live?.textContent).toBe('');

      await Promise.resolve();

      expect(live?.textContent).toBe('bad');
      el.remove();
    });
  });

  describe('alert with separate screen-reader text (announce)', () => {
    const announcerText = (politeness: 'polite' | 'assertive'): string | null | undefined =>
      [...document.querySelectorAll('[data-blok-announcer]')]
        .find((region) => region.getAttribute('aria-live') === politeness)?.textContent;

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      destroyAnnouncer();
      vi.useRealTimers();
      document.body.innerHTML = '';
    });

    it('reads the announce text, never the visible message', async () => {
      const el = alert({ message: 'Moved to Trash', announce: '2 blocks deleted' });

      document.body.appendChild(el);
      await Promise.resolve();
      vi.advanceTimersByTime(0);

      expect(announcerText('polite')).toBe('2 blocks deleted');
      expect(el.hasAttribute('role')).toBe(false);
      expect(el.querySelector('[aria-live]')).toBeNull();
      expect(el.textContent).toContain('Moved to Trash');
    });

    it('announces error-style alerts assertively', async () => {
      const el = alert({ message: 'Failed', style: 'error', announce: 'Delete failed' });

      document.body.appendChild(el);
      await Promise.resolve();
      vi.advanceTimersByTime(0);

      expect(announcerText('assertive')).toBe('Delete failed');
    });

    it('says nothing for a toast that never connected', async () => {
      alert({ message: 'Moved to Trash', announce: 'never said' });
      await Promise.resolve();
      vi.advanceTimersByTime(0);

      expect(announcerText('polite') ?? '').toBe('');
    });

    it('a confirm dialog ignores announce: its label is the message', async () => {
      const el = confirm({ type: 'confirm', message: 'Delete it?', announce: 'never said' });

      document.body.appendChild(el);
      await Promise.resolve();
      vi.advanceTimersByTime(0);

      expect(announcerText('polite') ?? '').toBe('');
      el.remove();
    });

    it('announces the resolved message of a card, which has no live region', async () => {
      const el = alert({ message: 'Moved to Trash', announce: '1 block deleted', actions: [{ label: 'Restore', onClick: () => {} }] });

      document.body.appendChild(el);
      await Promise.resolve();
      vi.advanceTimersByTime(1000);
      drawResolved(el, 'Restored');
      vi.advanceTimersByTime(0);

      expect(announcerText('polite')).toBe('Restored');
    });
  });

  describe('createDismissButton', () => {
    it('exposes the namespaced i18n key for the dismiss label', () => {
      expect(NOTIFIER_DISMISS_KEY).toBe('notifier.dismiss');
    });

    it('renders a real <button> with a caller-supplied localized accessible label', () => {
      const localizedLabel = 'বন্ধ করুন';
      const btn = createDismissButton(vi.fn(), localizedLabel);

      expect(btn.tagName).toBe('BUTTON');
      expect(btn.getAttribute('type')).toBe('button');
      expect(btn.getAttribute('data-blok-testid')).toBe('notification-dismiss');

      expect(btn.getAttribute('aria-label')).toBe(localizedLabel);
    });

    it('draws the shared cross icon, not a text glyph', () => {
      const btn = createDismissButton(vi.fn(), 'Dismiss');
      const glyph = btn.querySelector('[aria-hidden="true"]');

      const cross = new DOMParser().parseFromString(IconCross20, 'image/svg+xml').querySelector('path');

      expect(btn.textContent?.trim()).toBe('');
      expect(glyph?.querySelector('svg path')?.getAttribute('d')).toBe(cross?.getAttribute('d'));
    });

    it('invokes the dismiss callback on click', () => {
      const onDismiss = vi.fn();
      const btn = createDismissButton(onDismiss, 'Dismiss');

      btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(onDismiss).toHaveBeenCalledTimes(1);
    });
  });

  describe('confirm', () => {
    afterEach(() => {
      document.querySelectorAll('[data-blok-testid^="notification"]').forEach((el) => el.remove());
    });

    it('preserves confirm/cancel buttons (no icon in dark pill)', () => {
      const el = confirm({
        message: 'Sure?',
        okHandler: vi.fn(),
        cancelHandler: vi.fn(),
      });
      const icon = el.querySelector('[data-blok-testid="notification-icon"]');
      const okBtn = el.querySelector('[data-blok-testid="notification-confirm-button"]');
      const cancelBtn = el.querySelector('[data-blok-testid="notification-cancel-button"]');

      expect(icon).toBeNull();
      expect(okBtn).not.toBeNull();
      expect(cancelBtn).not.toBeNull();
    });

    it('is a modal alertdialog labelled by the message', () => {
      const el = confirm({ message: 'Sure?', okHandler: vi.fn() });

      expect(el.getAttribute('role')).toBe('alertdialog');
      expect(el.getAttribute('aria-modal')).toBe('true');

      const labelledBy = el.getAttribute('aria-labelledby');

      expect(labelledBy).toBeTruthy();
      expect(el.querySelector(`#${labelledBy}`)?.textContent).toBe('Sure?');
    });

    it('moves focus to the OK button on show', async () => {
      const el = confirm({ message: 'Sure?', okHandler: vi.fn() });

      document.body.appendChild(el);
      await Promise.resolve();

      expect(el.querySelector('[data-blok-testid="notification-confirm-button"]')).toHaveFocus();
    });

    it('cancels on Escape and restores focus', () => {
      const cancelHandler = vi.fn();
      const trigger = document.createElement('button');

      document.body.appendChild(trigger);
      trigger.focus();

      const el = confirm({ message: 'Sure?', okHandler: vi.fn(), cancelHandler });

      document.body.appendChild(el);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(cancelHandler).toHaveBeenCalledTimes(1);
      expect(el.isConnected).toBe(false);
      expect(trigger).toHaveFocus();

      trigger.remove();
    });

    it('traps focus, wrapping at both ends with Tab', () => {
      const el = confirm({ message: 'Sure?', okHandler: vi.fn(), cancelHandler: vi.fn() });

      document.body.appendChild(el);

      const focusables = el.querySelectorAll<HTMLElement>('button, input, [tabindex]');
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      last.focus();
      last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      expect(first).toHaveFocus();

      first.focus();
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
      expect(last).toHaveFocus();
    });

    it('excludes disabled and tabindex="-1" nodes from the focus-trap wrap targets', () => {
      const el = confirm({ message: 'Sure?', okHandler: vi.fn(), cancelHandler: vi.fn() });

      document.body.appendChild(el);

      const okBtn = el.querySelector<HTMLElement>('[data-blok-testid="notification-confirm-button"]');
      const cancelBtn = el.querySelector<HTMLElement>('[data-blok-testid="notification-cancel-button"]');

      if (okBtn === null || cancelBtn === null) {
        throw new Error('confirm buttons not found');
      }

      // Inject non-focusable candidates AFTER the real buttons so a naive
      // "last matching element" trap would wrongly wrap onto them.
      const disabledBtn = document.createElement('button');

      disabledBtn.disabled = true;
      disabledBtn.textContent = 'nope';

      const negTabNode = document.createElement('div');

      negTabNode.setAttribute('tabindex', '-1');

      const hiddenBtn = document.createElement('button');

      hiddenBtn.setAttribute('aria-hidden', 'true');

      el.appendChild(disabledBtn);
      el.appendChild(negTabNode);
      el.appendChild(hiddenBtn);

      // Tab from the last REAL focusable (cancelBtn) wraps to the first REAL focusable (okBtn).
      cancelBtn.focus();
      cancelBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      expect(okBtn).toHaveFocus();

      // Shift+Tab from the first REAL focusable wraps to the last REAL focusable (cancelBtn).
      okBtn.focus();
      okBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
      expect(cancelBtn).toHaveFocus();

      el.remove();
    });
  });

  describe('prompt', () => {
    afterEach(() => {
      document.querySelectorAll('[data-blok-testid^="notification"]').forEach((el) => el.remove());
    });

    it('preserves input field (no icon in dark pill)', () => {
      const el = prompt({
        message: 'Name?',
        okHandler: vi.fn(),
      });
      const icon = el.querySelector('[data-blok-testid="notification-icon"]');
      const input = el.querySelector('[data-blok-testid="notification-input"]');

      expect(icon).toBeNull();
      expect(input).not.toBeNull();
    });

    it('is a modal alertdialog with the input labelled by the message', () => {
      const el = prompt({ message: 'Name?', okHandler: vi.fn() });

      expect(el.getAttribute('role')).toBe('alertdialog');
      expect(el.getAttribute('aria-modal')).toBe('true');

      const input = el.querySelector('[data-blok-testid="notification-input"]');
      const messageId = el.getAttribute('aria-labelledby');

      expect(messageId).toBeTruthy();
      expect(input?.getAttribute('aria-labelledby')).toBe(messageId);
    });

    it('moves focus to the input on show', async () => {
      const el = prompt({ message: 'Name?', okHandler: vi.fn() });

      document.body.appendChild(el);
      await Promise.resolve();

      expect(el.querySelector('[data-blok-testid="notification-input"]')).toHaveFocus();
    });

    it('submits with the input value when Enter is pressed', () => {
      const okHandler = vi.fn();
      const el = prompt({ message: 'Name?', okHandler });

      document.body.appendChild(el);

      const input = el.querySelector<HTMLInputElement>('[data-blok-testid="notification-input"]');

      if (input === null) {
        throw new Error('input not found');
      }

      input.value = 'Ada';
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

      expect(okHandler).toHaveBeenCalledWith('Ada');
      expect(el.isConnected).toBe(false);
    });

    it('renders a Cancel button wired to the cancel handler', () => {
      const cancelHandler = vi.fn();
      const el = prompt({ message: 'Name?', okHandler: vi.fn(), cancelHandler });
      const cancelBtn = el.querySelector<HTMLButtonElement>('[data-blok-testid="notification-cancel-button"]');

      expect(cancelBtn).not.toBeNull();

      document.body.appendChild(el);
      cancelBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

      expect(cancelHandler).toHaveBeenCalledTimes(1);
      expect(el.isConnected).toBe(false);
    });

    it('renders a consumer-supplied cancel label', () => {
      const el = prompt({
        message: 'Name?',
        okHandler: vi.fn(),
        cancelText: 'Never mind',
      });
      const cancelBtn = el.querySelector<HTMLButtonElement>('[data-blok-testid="notification-cancel-button"]');

      expect(cancelBtn?.textContent).toBe('Never mind');
    });

    it('cancels on Escape', () => {
      const cancelHandler = vi.fn();
      const el = prompt({ message: 'Name?', okHandler: vi.fn(), cancelHandler });

      document.body.appendChild(el);
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

      expect(cancelHandler).toHaveBeenCalledTimes(1);
      expect(el.isConnected).toBe(false);
    });
  });

  describe('modal replacement cleanup (via show)', () => {
    afterEach(() => {
      // Dismiss any surviving toast so its dismissal layer/timer do not leak
      // into other tests, then drop the wrapper.
      document
        .querySelectorAll<HTMLElement>('[data-blok-testid="notification-dismiss"]')
        .forEach((btn) => btn.click());
      document
        .querySelectorAll('[data-blok-testid="notifier-container"]')
        .forEach((el) => el.remove());
    });

    it('closing an open confirm via toast replacement removes the background inert and mounts the toast', async () => {
      const sibling = document.createElement('div');

      document.body.appendChild(sibling);

      show({ message: 'Delete block?', type: 'confirm', okHandler: vi.fn(), cancelHandler: vi.fn() });

      // openModalDialog defers inert to a microtask when the surface is not yet
      // connected at open time (the notifier appends after building).
      await Promise.resolve();

      expect(sibling.hasAttribute('inert')).toBe(true);

      const confirmEl = document.querySelector<HTMLElement>('[data-blok-testid^="notification"]');

      expect(confirmEl).not.toBeNull();

      // Any toast fired while the confirm is open replaces it. The confirm's
      // modal handle must be closed, or the page-wide inert leaks forever.
      show({ message: 'saved' });

      expect(sibling.hasAttribute('inert')).toBe(false);
      expect(confirmEl?.isConnected).toBe(false);

      // The replacement toast still mounts even though the modal removed
      // itself synchronously (there is nothing left to swap-animate).
      const toast = document.querySelector('[data-blok-testid="notification"]');

      expect(toast).not.toBeNull();

      sibling.remove();
    });
  });

  describe('getWrapper', () => {
    it('creates a wrapper element with correct class and testid', () => {
      const wrapper = getWrapper();

      expect(wrapper.getAttribute('data-blok-testid')).toBe('notifier-container');
      expect(wrapper.className).toContain('fixed');
    });

    /**
     * The wrapper is promoted to the CSS Top Layer, where the
     * `[data-blok-top-layer][popover] { inset: auto }` reset (specificity 0,2,0)
     * outranks the Tailwind `bottom-5 left-1/2` utilities (0,1,0) and drops the
     * toast into the top-left corner. Inline styles (specificity 1,0,0,0) win, so
     * corner placement must be applied inline — not via utility classes alone.
     */
    it('applies bottom-center inset via inline styles so the top-layer reset cannot clobber it', () => {
      const wrapper = getWrapper('bottom-center');

      expect(wrapper.style.bottom).toBe('1.25rem');
      expect(wrapper.style.left).toBe('50%');
      // Centering stays on the `-translate-x-1/2` utility (its `translate` survives
      // the reset); an inline transform here would double-shift the toast.
      expect(wrapper.style.transform).toBe('');
      expect(wrapper.className).toContain('-translate-x-1/2');
    });

    /**
     * The wrapper is appended to document.body, outside the editor root.
     * Compiled Tailwind utilities and the preflight reset are scoped to
     * `[data-blok-interface]`/`[data-blok-popover]` roots, so without a bare
     * scope attribute every toast utility (bg, padding, rounded, flex, …)
     * dies in consumer apps. See body-mount-scope-law.test.ts.
     */
    it('carries a bare scope attribute so scoped utilities apply outside the editor', () => {
      const wrapper = getWrapper();

      expect(wrapper.matches('[data-blok-interface], [data-blok-popover]')).toBe(true);
    });

    it('applies top-right placement via inline styles', () => {
      const wrapper = getWrapper('top-right');

      expect(wrapper.style.top).toBe('1.25rem');
      expect(wrapper.style.right).toBe('1.25rem');
    });

    /**
     * The wrapper is a bare positioning container — the visible pill background
     * lives on the inner notification. Promoted to the Top Layer, the UA
     * `[popover] { background: Canvas }` default paints an opaque box around the
     * pill unless the wrapper opts out. An author `bg-transparent` (any origin
     * author declaration) beats the UA default, so it must be on the wrapper.
     */
    it('keeps the wrapper background transparent so the UA popover Canvas box does not show', () => {
      const wrapper = getWrapper('bottom-center');

      expect(wrapper.className).toContain('bg-transparent');
    });
  });

  describe('CSS', () => {
    it('rounds the toast as a surface, its ~28px buttons by the dialog corner 8px away, and its input as a field', () => {
      expect(CSS.surface).toBe('rounded-(--blok-radius-surface)');
      expect(CSS.dialog).toBe('rounded-(--blok-radius-dialog)');
      expect(CSS.notification).not.toMatch(/(^|\s)rounded/);
      expect(CSS.btnsWrapper.split(' ')).toContain('[--blok-radius-inner:max(var(--blok-radius-floor),calc(var(--blok-radius-dialog)-var(--blok-space-2)))]');
      expect(CSS.btn.split(' ')).toContain('rounded-(--blok-radius-inner,var(--blok-radius-control))');
      expect(CSS.input.split(' ')).toContain('rounded-(--blok-radius-field)');
    });

    it('rounds confirm and prompt as dialogs, with no surface radius left to fight it', () => {
      for (const el of [ confirm({ message: 'Sure?', okHandler: vi.fn() }), prompt({ message: 'Name?', okHandler: vi.fn() }) ]) {
        const classes = el.className.split(' ');

        expect(classes).toContain('rounded-(--blok-radius-dialog)');
        expect(classes.filter((c) => c.startsWith('rounded'))).toHaveLength(1);
      }
    });

    it('keeps a plain alert toast a surface', () => {
      const classes = alert({ message: 'Saved' }).className.split(' ');

      expect(classes.filter((c) => c.startsWith('rounded'))).toEqual([ 'rounded-(--blok-radius-surface)' ]);
    });

    it('suppresses native focus outline on action buttons', () => {
      // outline-hidden ensures buttons (OK/Cancel) do not show a browser focus ring on click
      expect(CSS.btn).toContain('outline-hidden');
    });
  });
});

describe('alert with actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders one button per action and runs its handler', () => {
    const onRetry = vi.fn();
    const notify = alert({ message: 'Image failed to load', actions: [ { label: 'Retry', onClick: onRetry }, { label: 'Show', onClick: vi.fn() } ] });
    const buttons = notify.querySelectorAll<HTMLButtonElement>('[data-blok-testid="notification-action"]');

    expect(Array.from(buttons, (b) => b.textContent)).toEqual([ 'Retry', 'Show' ]);
    buttons[0].click();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('adds a labelled close button only when actions exist', () => {
    const withActions = alert({ message: 'm', dismissText: 'Close', actions: [ { label: 'Retry', onClick: vi.fn() } ] });
    const plain = alert({ message: 'm' });

    expect(withActions.querySelector('[data-blok-testid="notification-dismiss"]')?.getAttribute('aria-label')).toBe('Close');
    expect(plain.querySelector('[data-blok-testid="notification-dismiss"]')).toBeNull();
  });

  it('sets action text as text, not HTML', () => {
    const notify = alert({ message: 'm', actions: [ { label: '<b>x</b>', onClick: vi.fn() } ] });

    expect(notify.querySelector('[data-blok-testid="notification-action"] b')).toBeNull();
  });
});

describe('alert as a media card', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const retry = { label: 'Retry', onClick: (): void => undefined, primary: true, busyOnClick: true };
  const showAction = { label: 'Show', onClick: (): void => undefined };
  const byId = (root: HTMLElement, id: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-blok-testid="${id}"]`);

  it('marks a toast with actions as a card and leaves a plain toast alone', () => {
    expect(alert({ message: 'm', actions: [ showAction ] }).getAttribute('data-blok-toast')).toBe('card');
    expect(alert({ message: 'm' }).hasAttribute('data-blok-toast')).toBe(false);
  });

  it('draws the picked image as a tile', () => {
    const card = alert({ message: 'm', actions: [ retry ], thumbnails: [ 'blob:https://x/1' ] });
    const thumb = byId(card, 'notification-thumb')?.querySelector('img');

    expect(thumb?.getAttribute('src')).toBe('blob:https://x/1');
    expect(thumb?.getAttribute('alt')).toBe('');
  });

  it('draws a broken-image glyph for a missing or unsafe source', () => {
    const card = alert({ message: 'm', actions: [ retry ], thumbnails: [ null, 'javascript:alert(1)', 'https://evil.test/a.png' ] });
    const thumbs = card.querySelectorAll('[data-blok-testid="notification-thumb"]');

    expect(thumbs).toHaveLength(3);
    expect(card.querySelector('[data-blok-testid="notification-thumb"] img')).toBeNull();
    thumbs.forEach((thumb) => expect(thumb.querySelector('svg')).not.toBeNull());
  });

  it('draws the glyph for an svg data source', () => {
    const card = alert({ message: 'm', actions: [ retry ], thumbnails: [ 'data:image/svg+xml;base64,PHN2Zy8+' ] });

    expect(card.querySelector('[data-blok-testid="notification-thumb"] img')).toBeNull();
  });

  it('accepts a data:image source', () => {
    const card = alert({ message: 'm', actions: [ retry ], thumbnails: [ 'data:image/png;base64,AAAA' ] });

    expect(card.querySelector('[data-blok-testid="notification-thumb"] img')).not.toBeNull();
  });

  it('fans out at most three tiles and counts them all', () => {
    const card = alert({ message: 'm', actions: [ retry ], thumbnails: [ null, null, null, null, null ] });

    expect(card.querySelectorAll('[data-blok-testid="notification-thumb"]')).toHaveLength(3);
    expect(byId(card, 'notification-count')?.textContent).toBe('5');
  });

  it('shows no count for a single tile and no tile without thumbnails', () => {
    expect(byId(alert({ message: 'm', actions: [ retry ], thumbnails: [ null ] }), 'notification-count')).toBeNull();
    expect(byId(alert({ message: 'm', actions: [ retry ] }), 'notification-tile')).toBeNull();
  });

  it('writes the detail line as text', () => {
    const card = alert({ message: 'm', actions: [ retry ], detail: '<b>The link isn’t responding</b>' });

    expect(byId(card, 'notification-detail')?.textContent).toBe('<b>The link isn’t responding</b>');
  });

  it('marks the primary action', () => {
    const card = alert({ message: 'm', actions: [ retry, showAction ] });
    const [ first, second ] = Array.from(card.querySelectorAll('[data-blok-testid="notification-action"]'));

    expect(first.getAttribute('data-primary')).toBe('true');
    expect(second.hasAttribute('data-primary')).toBe(false);
  });

  it('turns a busy-on-click action into a spinner and blocks a second click', () => {
    const onClick = vi.fn();
    const card = alert({ message: 'm', actions: [ { ...retry, onClick } ] });
    const button = byId(card, 'notification-action') as HTMLButtonElement;

    button.click();
    button.click();

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(byId(card, 'notification-spinner')).not.toBeNull();
    expect(button.getAttribute('aria-label')).toBe('Retry');
  });
});
