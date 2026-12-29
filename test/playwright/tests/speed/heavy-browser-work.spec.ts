import { test } from '@playwright/test';
import { ensureBlokBundleBuilt } from '../helpers/ensure-build';
import { ALL_TEXT, EACH_PART, EXACT_COUNTS, laysOutNoMoreOften, MANY_AT_ONCE, noPartGrowsFaster, opensTheToolbar, stylesOnlyForThePaint } from './heavy-document';

test.use({ launchOptions: { args: [EXACT_COUNTS] } });

test.describe('a heavy document stays fast', () => {
  test.describe.configure({ timeout: 120_000 });

  test.beforeAll(() => {
    ensureBlokBundleBuilt();
  });

  for (const scenario of MANY_AT_ONCE) {
    test(`${scenario.name} makes the browser style the page only for the paint`, stylesOnlyForThePaint(scenario));
  }

  for (const scenario of ALL_TEXT) {
    test(`${scenario.name} lays out the page and makes ranges no more often in a long document`, laysOutNoMoreOften(scenario));
  }

  test('opening the toolbar over all text does almost nothing per block', opensTheToolbar);

  for (const scenario of EACH_PART) {
    test(`no part of ${scenario.name} grows faster than the document`, noPartGrowsFaster(scenario));
  }
});
