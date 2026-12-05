import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InlineKeyboardHandler } from '../../../../../../src/components/modules/toolbar/inline/keyboard-handler';
import type { PopoverInline } from '../../../../../../src/components/utils/popover/popover-inline';

/**
 * Tab over a text selection that spans blocks belongs to the editor: it
 * indents those blocks. The inline toolbar steps aside so its Flipper does not
 * take the key. A selection inside one block keeps Tab for the toolbar.
 */

interface Setup {
  handler: InlineKeyboardHandler;
  closeToolbar: ReturnType<typeof vi.fn>;
}

const setup = (options: { crossBlock: boolean; flipperFocused?: boolean; nestedOpen?: boolean; popover?: boolean }): Setup => {
  const closeToolbar = vi.fn();
  const popover = {
    flipper: { hasFocus: () => options.flipperFocused ?? false },
    hasNestedPopoverOpen: options.nestedOpen ?? false,
    closeNestedPopover: vi.fn(),
    hasNode: () => false,
  } as unknown as PopoverInline;

  const handler = new InlineKeyboardHandler(
    () => (options.popover === false ? null : popover),
    closeToolbar,
    () => options.crossBlock
  );

  return { handler, closeToolbar };
};

const key = (name: string, shiftKey = false): KeyboardEvent =>
  new KeyboardEvent('keydown', { key: name, shiftKey, cancelable: true });

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('InlineKeyboardHandler — Tab over a cross-block text selection', () => {
  it('closes the toolbar on Tab so the editor can indent the blocks', () => {
    const { handler, closeToolbar } = setup({ crossBlock: true });
    const event = key('Tab');

    handler.handle(event, true);

    expect(closeToolbar).toHaveBeenCalledTimes(1);
    // The editor still has to see the key.
    expect(event.defaultPrevented).toBe(false);
  });

  it('closes the toolbar on Shift+Tab too', () => {
    const { handler, closeToolbar } = setup({ crossBlock: true });

    handler.handle(key('Tab', true), true);

    expect(closeToolbar).toHaveBeenCalledTimes(1);
  });

  it('keeps Tab for the toolbar when the selection is inside one block', () => {
    const { handler, closeToolbar } = setup({ crossBlock: false });

    handler.handle(key('Tab'), true);

    expect(closeToolbar).not.toHaveBeenCalled();
  });

  it('keeps Tab for the toolbar once the user is walking its items', () => {
    const { handler, closeToolbar } = setup({ crossBlock: true, flipperFocused: true });

    handler.handle(key('Tab'), true);

    expect(closeToolbar).not.toHaveBeenCalled();
  });

  it('keeps Tab for an open submenu', () => {
    const { handler, closeToolbar } = setup({ crossBlock: true, nestedOpen: true });

    handler.handle(key('Tab'), true);

    expect(closeToolbar).not.toHaveBeenCalled();
  });

  it('does nothing when the toolbar is closed', () => {
    const { handler, closeToolbar } = setup({ crossBlock: true });

    handler.handle(key('Tab'), false);

    expect(closeToolbar).not.toHaveBeenCalled();
  });

  it('leaves other keys alone', () => {
    const { handler, closeToolbar } = setup({ crossBlock: true });

    handler.handle(key('Enter'), true);
    handler.handle(key('b'), true);

    expect(closeToolbar).not.toHaveBeenCalled();
  });

  it('ignores a Tab another handler already took', () => {
    const { handler, closeToolbar } = setup({ crossBlock: true });
    const event = key('Tab');

    event.preventDefault();
    handler.handle(event, true);

    expect(closeToolbar).not.toHaveBeenCalled();
  });
});
