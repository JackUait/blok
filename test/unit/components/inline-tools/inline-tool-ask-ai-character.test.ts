import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AskAiInlineTool } from '../../../../src/components/inline-tools/inline-tool-ask-ai';
import { mountCharacter } from '../../../../src/components/modules/assistant/character';
import { PopoverItemType } from '../../../../src/components/utils/popover';
import type { API } from '../../../../types';

vi.mock('../../../../src/components/modules/assistant/character', () => ({
  mountCharacter: vi.fn(() => ({ pressOn: vi.fn() })),
}));

describe('AskAiInlineTool: Blok in its row', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mounts him at 24px in the row\'s icon box, and he reacts to the whole row', () => {
    const api = {
      agent: { openAssistant: vi.fn() },
      inlineToolbar: { close: vi.fn() },
      i18n: { t: (key: string): string => key },
    } as unknown as API;
    const item = new AskAiInlineTool({ api }).render();

    if (Array.isArray(item) || !('type' in item) || item.type !== PopoverItemType.Html) {
      throw new Error('expected one html item');
    }

    const open = item.element.querySelector('[data-blok-ask-ai-open]');
    const made = vi.mocked(mountCharacter).mock.results[0]?.value as { pressOn: ReturnType<typeof vi.fn> } | undefined;

    expect(vi.mocked(mountCharacter).mock.calls).toEqual([[item.element.querySelector('[data-blok-ask-ai-blok]'), 24]]);
    expect(made?.pressOn).toHaveBeenCalledWith(open);
  });

  it('reacts when he himself is pressed, though he stands outside the button', () => {
    const api = {
      agent: { openAssistant: vi.fn() },
      inlineToolbar: { close: vi.fn() },
      i18n: { t: (key: string): string => key },
    } as unknown as API;
    const item = new AskAiInlineTool({ api }).render();

    if (Array.isArray(item) || !('type' in item) || item.type !== PopoverItemType.Html) {
      throw new Error('expected one html item');
    }

    const made = vi.mocked(mountCharacter).mock.results[0]?.value as { pressOn: ReturnType<typeof vi.fn> } | undefined;

    expect(made?.pressOn).toHaveBeenCalledWith(item.element.querySelector('[data-blok-ask-ai-blok]'));
  });
});
