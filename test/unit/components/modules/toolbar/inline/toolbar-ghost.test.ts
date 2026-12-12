import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountToolbarGhost, TOOLBAR_GHOST_ATTR } from '../../../../../../src/components/modules/toolbar/inline/toolbar-ghost';

describe('mountToolbarGhost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('strips the direct-menu marker so a fading menu never replays its entrance', () => {
    const parent = document.createElement('div');
    const wrapper = document.createElement('div');
    const root = document.createElement('div');

    root.setAttribute('data-blok-inline-direct-menu', 'toolbar');
    root.setAttribute('data-blok-popover-inline', '');
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 192, 120));
    parent.append(wrapper, root);
    document.body.append(parent);

    mountToolbarGhost(root, wrapper, null);

    const ghost = parent.querySelector(`[${TOOLBAR_GHOST_ATTR}]`);

    expect(ghost).not.toBeNull();
    expect(ghost?.querySelector('[data-blok-inline-direct-menu]')).toBeNull();
    expect(ghost?.querySelector('[data-blok-popover-inline]')).not.toBeNull();
  });
  /** Builds a positioned parent holding the toolbar wrapper and its card. */
  const setup = (position: string): { parent: HTMLElement; wrapper: HTMLElement; root: HTMLElement; reads: boolean[] } => {
    const parent = document.createElement('div');
    const wrapper = document.createElement('div');
    const root = document.createElement('div');
    const reads: boolean[] = [];
    const ghostIn = (): boolean => parent.querySelector(`[${TOOLBAR_GHOST_ATTR}]`) !== null;

    wrapper.style.position = position;
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(110, 60, 192, 40));
    vi.spyOn(parent, 'getBoundingClientRect').mockImplementation(() => {
      reads.push(ghostIn());

      return new DOMRect(100, 50, 600, 400);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => {
      reads.push(ghostIn());

      return parent;
    });
    wrapper.append(root);
    parent.append(wrapper);
    document.body.append(parent);

    return { parent, wrapper, root, reads };
  };

  it('measures before the copy goes in when the toolbar is absolute', () => {
    const { parent, wrapper, root, reads } = setup('absolute');

    mountToolbarGhost(root, wrapper, null);

    const ghost = parent.querySelector<HTMLElement>(`[${TOOLBAR_GHOST_ATTR}]`);

    expect(reads).not.toContain(true);
    expect(ghost?.style.left).toBe('10px');
    expect(ghost?.style.top).toBe('10px');
  });

  it('measures after the copy goes in when the toolbar is fixed', () => {
    const { parent, wrapper, root } = setup('fixed');

    mountToolbarGhost(root, wrapper, null);

    const ghost = parent.querySelector<HTMLElement>(`[${TOOLBAR_GHOST_ATTR}]`);

    expect(ghost?.style.left).toBe('10px');
    expect(ghost?.style.top).toBe('10px');
  });
});
