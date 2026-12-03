import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { openAutofillSetup } from '../../../../src/tools/database/database-autofill-setup';
import { PopoverDesktop } from '../../../../src/components/utils/popover/popover-desktop';
import { PopoverRegistry } from '../../../../src/components/utils/popover/popover-registry';
import { menuWidthPx } from '../../../../src/components/utils/popover/menu-width';

describe('AI Autofill setup → Summarize menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    PopoverRegistry.resetForTests();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('is its menu width table width, not its rows\' width', () => {
    vi.spyOn(PopoverDesktop.prototype, 'size', 'get').mockReturnValue({ width: 400, height: 100 });
    openAutofillSetup({
      i18n: { t: (key: string) => key, getLocale: () => 'en' },
      property: () => ({ id: 'p', name: 'Summary', type: 'text', position: 'a0' }),
      name: 'Summary',
      draft: undefined,
      onDraft: vi.fn(),
      writable: () => true,
      hasRows: () => true,
      triggerProperties: () => [],
      onSave: vi.fn(),
      onDelete: vi.fn(),
      onGenerate: vi.fn(),
      onRunNow: vi.fn(),
      onClose: vi.fn(),
    });
    const summarize = [...document.querySelectorAll<HTMLElement>('[data-blok-database-autofill-action]')]
      .find((el) => el.textContent === 'tools.database.aiAutofillSummarize');

    summarize?.click();

    expect(document.querySelector<HTMLElement>('[data-blok-popover-opened]')?.style.getPropertyValue('--width')).toBe(menuWidthPx('db-autofill-summarize-menu', 'en'));
  });
});
