import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { destroy } from '../../../../src/components/utils/tooltip';
import { ToggleItem } from '../../../../src/tools/toggle';
import { TOGGLE_ATTR } from '../../../../src/tools/toggle/constants';
import { createMemoryViewState } from '../../../helpers/view-state';
import { hover, shownHint } from '../database/hint-harness';

import type { API } from '../../../../types';

describe('the toggle arrow', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    destroy();
    document.body.replaceChildren();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ui-look.md, "Where a hint stands": the arrow never gets one.
  it('has a name for screen readers and no hint', () => {
    const api = {
      i18n: { t: (key: string) => key, has: () => false },
      events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
      blocks: { getChildren: () => [] },
      viewState: createMemoryViewState(),
    } as unknown as API;
    const element = new ToggleItem({ data: { text: 'Title' }, config: {}, api, readOnly: false, block: { id: 'b1' } as never }).render();

    document.body.append(element);
    const arrow = element.querySelector(`[${TOGGLE_ATTR.toggleArrow}]`);

    hover(arrow);
    vi.advanceTimersByTime(2000);

    expect(arrow?.getAttribute('aria-label')).toBe('tools.toggle.ariaLabelExpand');
    expect(shownHint()).toBeNull();
  });
});
