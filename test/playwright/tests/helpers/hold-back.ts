import type { Page } from '@playwright/test';

/** The chunk of src/components/modules/editing/kit.ts. */
export const EDITING_KIT = /\/kit-[\w-]+\.mjs/;

/** Holds a chunk back, a sheet only when `isSheet`, until the returned call. */
export const holdBack = async (page: Page, chunk: RegExp, isSheet = false): Promise<() => void> => {
  const held = { open: (): void => undefined };
  const gate = new Promise<void>((resolve) => {
    held.open = resolve;
  });

  await page.route(chunk, async (route) => {
    const response = await route.fetch();

    if (!isSheet || (await response.text()).includes('tailwindcss v')) {
      await gate;
    }
    await route.fulfill({ response });
  });

  return () => held.open();
};
