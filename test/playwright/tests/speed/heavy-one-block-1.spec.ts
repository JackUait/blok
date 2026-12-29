import { test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { costsTheSame, EXACT_COUNTS, halvesOf, ONE_BLOCK, ONE_CELL } from './heavy-document';

test.use({ launchOptions: { args: [EXACT_COUNTS] } });

test.describe('a heavy document stays fast', () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const scenario of halvesOf([...ONE_BLOCK, ...ONE_CELL])[0]) {
    test(`${scenario.name} costs the same in a long document`, costsTheSame(scenario));
  }
});
