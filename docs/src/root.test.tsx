import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { links, meta } from './root';

// Read from disk: the page links /brand/site.webmanifest, and its theme colour
// must match the meta tag. Vite refuses an import from public/.
const manifest = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/brand/site.webmanifest'), 'utf8')
) as { theme_color: string };

describe('root html element', () => {
  // THEME_FLASH and INPUT_MODALITY_SCRIPT set data-theme, the theme class and
  // data-modality on <html> before React hydrates, so they never match the
  // server HTML. React's escape hatch covers that one element's attributes only.
  it('lets the inline head scripts write on <html> without a hydration error', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/root.tsx'), 'utf8');

    expect(source).toMatch(/<html\b[^>]*\bsuppressHydrationWarning\b/);
  });
});

describe('root imports', () => {
  // Vite serves public/ as is and warns on every dev start when code imports from it.
  it('imports nothing from public/', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/root.tsx'), 'utf8');

    expect(source).not.toMatch(/from\s+['"][./]*public\//);
  });
});

describe('root links', () => {
  it('preloads no fonts: the site uses the system ones', () => {
    expect(links().filter((l) => 'as' in l && l.as === 'font')).toEqual([]);
  });
});

describe('root meta', () => {
  // The manifest already declared a brand colour, but no page carried the tag
  // that paints the browser UI with it, so mobile Chrome/Safari showed the
  // default grey chrome on all 151 pages.
  it('paints the browser chrome with the manifest theme colour', () => {
    const descriptors = meta({ location: { pathname: '/docs/table' } });

    expect(descriptors).toContainEqual({ name: 'theme-color', content: manifest.theme_color });
  });

  it('keeps the per-route descriptors it wraps', () => {
    const descriptors = meta({ location: { pathname: '/docs/table' } });

    expect(descriptors).toContainEqual(
      expect.objectContaining({ tagName: 'link', rel: 'canonical' })
    );
  });
});
