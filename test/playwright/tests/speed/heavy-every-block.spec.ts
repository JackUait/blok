import { test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { EVERY_BLOCK, EXACT_COUNTS, growsNoFaster } from './heavy-document';

test.use({ launchOptions: { args: [EXACT_COUNTS] } });

test.describe('a heavy document stays fast', () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const scenario of EVERY_BLOCK) {
    test(`${scenario.name} grows no faster than the document`, growsNoFaster(scenario));
  }
});
