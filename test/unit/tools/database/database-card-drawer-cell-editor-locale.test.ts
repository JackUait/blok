import { beforeAll, describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

import { DatabaseCardDrawer } from '../../../../src/tools/database/database-card-drawer';
import type { CardDrawerOptions } from '../../../../src/tools/database/database-card-drawer';
import type * as Cells from '../../../../src/tools/database/cells';
import type { CellContext } from '../../../../src/tools/database/cells';
import { PopoverRegistry } from '../../../../src/components/utils/popover/popover-registry';
import type { DatabaseRow, PropertyDefinition } from '../../../../src/tools/database/types';
import type { I18n } from '../../../../types/api';
import { loadCellEditors } from './cells/helpers';

beforeAll(loadCellEditors);

const opened = vi.hoisted(() => ({ contexts: [] as unknown[] }));

vi.mock('../../../../src/tools/database/cells', async (importOriginal) => {
  const actual = await importOriginal<typeof Cells>();

  return {
    ...actual,
    openCellEditor: (...args: Parameters<typeof actual.openCellEditor>) => {
      opened.contexts.push(args[3]);

      return actual.openCellEditor(...args);
    },
  };
});

vi.mock('../../../../src/blok', () => ({
  Blok: vi.fn(function stubBlok() {
    return { isReady: Promise.resolve(), save: vi.fn().mockResolvedValue({ blocks: [] }), destroy: vi.fn() };
  }),
}));

const SCHEMA: PropertyDefinition[] = [
  { id: 'prop-title', name: 'Title', type: 'title', position: 'a0' },
  { id: 'prop-score', name: 'Score', type: 'number', position: 'a1' },
];

const row: DatabaseRow = { id: 'row-1', position: 'a0', properties: { 'prop-title': 'Task', 'prop-score': 3 } };

const i18n = { t: (key: string) => key, has: () => true, getEnglishTranslation: (key: string) => key, getLocale: () => 'nl' } satisfies I18n;

const makeOptions = (): CardDrawerOptions => {
  const wrapper = document.createElement('div');

  document.body.appendChild(wrapper);

  return {
    wrapper,
    readOnly: false,
    titlePropertyId: 'prop-title',
    schema: SCHEMA,
    i18n,
    onTitleChange: vi.fn(),
    onDescriptionChange: vi.fn(),
    onClose: vi.fn(),
    onPropertyValueChange: vi.fn(),
    onOptionsChange: vi.fn(),
  };
};

// A closed side peek finishes on a 300ms fallback timer; let it run before jsdom goes.
afterAll(async () => {
  await new Promise((resolve) => setTimeout(resolve, 350));
});

describe('DatabaseCardDrawer — cell editor locale', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    opened.contexts.length = 0;
    PopoverRegistry.resetForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  // The editors size their menus from the menu width table by this locale (a Dutch Remind menu is 288, not 250).
  it('hands a value editor the drawer\'s locale', () => {
    const options = makeOptions();

    new DatabaseCardDrawer(options).open(row);
    options.wrapper.querySelector<HTMLElement>('[data-blok-database-drawer-prop-value][data-property-id="prop-score"]')?.click();

    const context = opened.contexts[0] as CellContext | undefined;

    expect(context?.i18n.getLocale?.()).toBe('nl');
  });
});
