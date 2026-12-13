import { describe, expect, it } from 'vitest';
import config from '../react-router.config';

// Without the flag, @react-router/dev hands Vite no scan entries. The dev
// server then finds clsx, framer-motion, three and the rest only when a page
// loads, re-bundles them and reloads the page.
describe('react-router config', () => {
  it('lets Vite scan the routes for dependencies before the first page load', () => {
    expect(config.future?.unstable_optimizeDeps).toBe(true);
  });
});
