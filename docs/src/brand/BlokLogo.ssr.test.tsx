import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';

// Every docs page is prerendered in node, where there is no document. The
// globals are taken away before the logo's modules load, so a top-level use
// of either fails here and not in the build.
describe('BlokLogo, prerendered', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.stubGlobal('document', undefined);
    vi.stubGlobal('window', undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('ships the whole logo as a still picture, so it shows before any script runs', async () => {
    const { BlokLogo } = await import('./BlokLogo');
    const html = renderToString(<BlokLogo />);

    expect(typeof document).toBe('undefined');
    expect(html.match(/data-letter="/g)).toHaveLength(3);
    expect(html).toContain('data-blok-character="rest"');
    expect(html.match(/data-blok-character-cut="eye"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Blok"');
  });
});
