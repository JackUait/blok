import { test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { EACH_PART, EXACT_COUNTS, MANY_AT_ONCE, noLookupReadsMore } from './heavy-document';

test.use({ launchOptions: { args: [EXACT_COUNTS] } });

test.describe('a heavy document stays fast', () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const scenario of [...EACH_PART, ...MANY_AT_ONCE]) {
    test(`no lookup of ${scenario.name} reads more per block in a long document`, noLookupReadsMore(scenario));
  }
});
