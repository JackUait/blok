// @vitest-environment node
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';

describe('Breadcrumbs on the server', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders an empty div and never reads the trail', async () => {
    expect(typeof window).toBe('undefined');
    // Checked first: importing core defines a global `window`.
    const { Breadcrumbs } = await import('../../../packages/react/src/Breadcrumbs');
    const trail = vi.fn(() => []);

    expect(renderToString(<Breadcrumbs trail={trail} id="crumbs" />)).toBe('<div id="crumbs"></div>');
    expect(trail).not.toHaveBeenCalled();
  }, 30_000);
});
