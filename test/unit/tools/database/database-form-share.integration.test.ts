import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Blok } from '../../../../src/blok';
import { DatabaseTool } from '../../../../src/tools/database';
import { DatabaseRowTool } from '../../../../src/tools/database-row';
import type { DatabaseConfig, DatabaseData, FormSettings, PropertyDefinition } from '../../../../src/tools/database/types';
import type { Blok as PublicBlok, OutputBlockData } from '../../../../types';

let editor: PublicBlok | undefined;
let holder: HTMLDivElement | undefined;

const q = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const byTestId = (id: string): string => `[data-blok-testid="${id}"]`;
const need = <T extends Element = HTMLElement>(selector: string): T => {
  const element = q<T>(selector);

  if (element === null) throw new Error(`Missing ${selector}`);

  return element;
};
const escape = (): void => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
};

const schema: PropertyDefinition[] = [{ id: 'title', name: 'Name', type: 'title', position: 'a0' }];

const blocks = (form?: FormSettings): OutputBlockData[] => [{
  id: 'db', type: 'database', content: [],
  data: {
    schema,
    views: [
      {
        id: 'form', name: 'Form', type: 'form', position: 'a0', sorts: [], filters: [], visibleProperties: [],
        properties: [{ id: 'title', visible: true }], ...(form === undefined ? {} : { form }),
      },
      { id: 'table', name: 'Table', type: 'table', position: 'a1', sorts: [], filters: [], visibleProperties: [] },
    ],
    activeViewId: 'form',
  } satisfies DatabaseData,
}];

const mount = async (
  data: OutputBlockData[],
  forms?: DatabaseConfig['forms'],
  readOnly = false,
  extra: { user?: { id: string }; config?: DatabaseConfig } = {},
): Promise<void> => {
  editor?.destroy();
  class ConfiguredDatabase extends DatabaseTool {
    constructor(options: ConstructorParameters<typeof DatabaseTool>[0]) {
      super({ ...options, config: { ...extra.config, ...(forms === undefined ? {} : { forms }) } });
    }
  }

  editor = new Blok({
    holder, readOnly, dataModel: 'hierarchical',
    ...(extra.user === undefined ? {} : { user: extra.user }),
    tools: { database: ConfiguredDatabase, 'database-row': DatabaseRowTool },
    data: { blocks: data },
  }) as unknown as PublicBlok;
  await editor.isReady;
  await vi.waitFor(() => expect(q('[data-blok-database-form]')).not.toBeNull());
};

const savedForm = async (): Promise<FormSettings | undefined> => {
  const saved = await editor?.save();

  return (saved?.blocks.find((block) => block.id === 'db')?.data as DatabaseData).views.find((view) => view.id === 'form')?.form;
};

const host = (extra: Partial<NonNullable<DatabaseConfig['forms']>> = {}): NonNullable<DatabaseConfig['forms']> => ({
  onSubmit: vi.fn(),
  workspaceName: 'Personal',
  link: () => 'https://forms.example.test/f/123',
  ...extra,
});

const shareShown = (): boolean => {
  const button = q(byTestId('database-toolbar-share-form'));

  return button !== null && button.closest('[hidden]') === null;
};

const share = (): HTMLElement => {
  need(byTestId('database-toolbar-share-form')).click();

  return need(byTestId('database-form-share'));
};

// The builder has no Submit: an editor answers through Preview, a dialog whose fields reuse the builder's ids.
const PREVIEW = '[data-blok-database-form-preview]';
const preview = (): HTMLElement => {
  need(byTestId('database-toolbar-preview-form')).click();

  return need(byTestId('database-form-preview'));
};

describe('form Share panel (research/19 §3d)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    holder = document.createElement('div');
    document.body.appendChild(holder);
  });

  afterEach(() => {
    escape();
    editor?.destroy();
    editor = undefined;
    holder?.remove();
    holder = undefined;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('the builder says who can fill out the form, with "Change" opening the Share panel', async () => {
    await mount(blocks(), host());

    expect(need('[data-blok-database-form-access]').textContent).toContain('Only members at Personal can fill out this form.');
    need(byTestId('database-form-access-change')).click();
    expect(q(byTestId('database-form-share'))).not.toBeNull();
  });

  it('"Share form" sits in the toolbar of a form view only', async () => {
    await mount(blocks(), host());

    expect(need(byTestId('database-toolbar-share-form')).textContent).toBe('Share form');
    need('[data-blok-database-tab][data-view-id="table"]').click();
    await vi.waitFor(() => expect(q('[data-blok-database-form]')).toBeNull());
    expect(shareShown()).toBe(false);
  });

  it('lists the measured rows and defaults: workspace, anonymous off, no access, the host\'s link', async () => {
    const panel = (await mount(blocks(), host()), share());

    expect(need(byTestId('database-form-share-who')).textContent).toContain('Who can fill out');
    expect(need(byTestId('database-form-share-who')).textContent).toContain('Anyone at Personal with link');
    expect(need(byTestId('database-form-share-anonymous')).getAttribute('aria-checked')).toBe('false');
    expect(need(byTestId('database-form-share-anonymous')).textContent).toContain('Anonymous responses');
    expect(need(byTestId('database-form-share-access')).textContent).toContain('Access to submission');
    expect(need(byTestId('database-form-share-access')).textContent).toContain('No access');
    const link = need<HTMLInputElement>(byTestId('database-form-share-link'));

    expect(link.readOnly).toBe(true);
    expect(link.value).toBe('https://forms.example.test/f/123');
    expect(panel.textContent).toContain('Copy form link');
  });

  it('"Copy form link" copies the host\'s link', async () => {
    const writeText = vi.fn(async () => undefined);

    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await mount(blocks(), host());
    share();
    need(byTestId('database-form-share-copy')).click();

    expect(writeText).toHaveBeenCalledWith('https://forms.example.test/f/123');
  });

  it('"Who can fill out" offers the workspace, Public and Closed; No access closes the form', async () => {
    await mount(blocks(), host());
    share();
    need(byTestId('database-form-share-who')).click();

    expect(need(byTestId('database-form-share-who-workspace')).getAttribute('aria-checked')).toBe('true');
    expect(need(byTestId('database-form-share-who-public')).textContent).toBe('Anyone on the web with linkPublic');
    expect(need(byTestId('database-form-share-who-closed')).textContent).toBe('No accessClosed');
    need(byTestId('database-form-share-who-closed')).click();
    escape();
    escape();

    expect(await savedForm()).toEqual({ closed: true });
    await vi.waitFor(() => expect(need('[data-blok-database-form-access]').textContent).toContain('No one can fill out this form.'));
    expect(q(byTestId('database-form-access-change'))).not.toBeNull();
  });

  it('"Anyone on the web with link" stores public', async () => {
    await mount(blocks({ closed: true }), host());
    share();
    need(byTestId('database-form-share-who')).click();
    need(byTestId('database-form-share-who-public')).click();
    escape();
    escape();

    expect(await savedForm()).toEqual({ public: true });
    await vi.waitFor(() => expect(need('[data-blok-database-form-access]').textContent).toContain('Anyone with the link can fill out this form.'));
  });

  it('stores anonymous responses and access to submission, and hands both to the host on submit', async () => {
    const forms = host();

    await mount(blocks(), forms);
    share();
    need(byTestId('database-form-share-anonymous')).click();
    need(byTestId('database-form-share-access')).click();
    expect([...document.querySelectorAll(`${byTestId('database-form-share')} [data-blok-testid^="database-form-share-access-"]`)]
      .map((row) => row.textContent?.trim())).toEqual(['No access', 'Can view', 'Can comment', 'Can edit', 'Full access']);
    need(byTestId('database-form-share-access-comment')).click();
    escape();
    escape();

    expect(await savedForm()).toEqual({ anonymous: true, submissionAccess: 'comment' });
    await vi.waitFor(() => expect(q(byTestId('database-form-share'))).toBeNull());
    preview();
    need<HTMLInputElement>(`${PREVIEW} [id="blok-form-form-title"]`).value = 'Ada';
    need(`${PREVIEW} [data-blok-database-form-submit]`).click();

    expect(forms.onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      sharing: { public: false, anonymous: true, submissionAccess: 'comment' },
    }));
  });

  it('without a forms host, only closing the form is offered, under a generic workspace label', async () => {
    await mount(blocks());

    expect(need('[data-blok-database-form-access]').textContent).toContain('Only workspace members can fill out this form.');
    share();
    expect(need(byTestId('database-form-share-who')).textContent).toContain('Anyone in the workspace with link');
    expect(q(byTestId('database-form-share-anonymous'))).toBeNull();
    expect(q(byTestId('database-form-share-access'))).toBeNull();
    expect(q(byTestId('database-form-share-link'))).toBeNull();
    need(byTestId('database-form-share-who')).click();
    expect(q(byTestId('database-form-share-who-public'))).toBeNull();
    expect(q(byTestId('database-form-share-who-closed'))).not.toBeNull();
  });

  it('a respondent in read-only sees no access bar and no Share form', async () => {
    await mount(blocks(), host(), true);

    expect(q('[data-blok-database-form-access]')).toBeNull();
    expect(shareShown()).toBe(false);
  });

  // research/23 §6: the respondent's form starts with the pill; the builder does not change.
  it('a respondent sees "Submitting response anonymously" first when answers are anonymous', async () => {
    await mount(blocks({ anonymous: true }), host(), true);

    const pill = need('[data-blok-database-form-anonymous]');

    expect(pill.textContent).toBe('Submitting response anonymously');
    expect(need('[data-blok-database-form]').firstElementChild).toBe(pill);
    need('[data-blok-database-form-submit]').click();
    expect(q('[data-blok-database-form-done]')).not.toBeNull();
    expect(q('[data-blok-database-form-anonymous]')).toBeNull();
  });

  // research/23 §6: the thank-you screen offers "View my response" and "Email me a copy".
  describe('thank-you screen', () => {
    // A respondent (read-only) answers inline; an editor answers in the Preview.
    const submitAs = (name: string, readOnly = false): void => {
      const scope = readOnly ? '' : (preview(), `${PREVIEW} `);

      need<HTMLInputElement>(`${scope}[id="blok-form-form-title"]`).value = name;
      need(`${scope}[data-blok-database-form-submit]`).click();
    };
    const viewResponse = (): HTMLButtonElement | null => q<HTMLButtonElement>(byTestId('database-form-view-response'));
    const emailCopy = (): HTMLButtonElement | null => q<HTMLButtonElement>(byTestId('database-form-email-copy'));

    it('"View my response" opens the row the answer became as a full page', async () => {
      await mount(blocks(), host());
      submitAs('Ada');

      expect(viewResponse()?.textContent).toBe('View my response');
      viewResponse()?.click();
      await vi.waitFor(() => expect(q('[data-blok-database-drawer][data-open]')).not.toBeNull());
      // research/36 §13: Notion opens the response as a full page.
      expect(need('[data-blok-database-drawer]').getAttribute('data-peek-mode')).toBe('full');
      expect(need<HTMLTextAreaElement>('[data-blok-database-drawer] [data-blok-database-drawer-title]').value).toBe('Ada');
    });

    it('offers no "View my response" in read-only, where Blok stores no row', async () => {
      await mount(blocks(), host(), true);
      submitAs('Ada', true);

      expect(q('[data-blok-database-form-done]')).not.toBeNull();
      expect(viewResponse()).toBeNull();
    });

    it('"Email me a copy" hands the submission to the host\'s emailCopy', async () => {
      const emailCopyHook = vi.fn();

      await mount(blocks({ anonymous: true }), host({ emailCopy: emailCopyHook }), true);
      submitAs('Ada', true);

      expect(emailCopy()?.textContent).toBe('Email me a copy');
      emailCopy()?.click();
      expect(emailCopyHook).toHaveBeenCalledWith(expect.objectContaining({
        databaseId: 'db',
        viewId: 'form',
        values: { title: 'Ada' },
        sharing: { public: false, anonymous: true, submissionAccess: 'none' },
      }));
    });

    it('offers no "Email me a copy" without the host\'s emailCopy', async () => {
      await mount(blocks(), host());
      submitAs('Ada');

      expect(q('[data-blok-database-form-done]')).not.toBeNull();
      expect(emailCopy()).toBeNull();
    });

    it('drops both after "Submit another response"', async () => {
      await mount(blocks(), host({ emailCopy: vi.fn() }));
      submitAs('Ada');
      need(`${PREVIEW} [data-blok-database-form-again]`).click();

      expect(viewResponse()).toBeNull();
      expect(emailCopy()).toBeNull();
    });
  });

  // research/23 §6: an anonymous answer is a row with no author; Created by reads "Anonymous".
  describe('anonymous answers', () => {
    const withAuthorColumns = (form?: FormSettings): OutputBlockData[] => blocks(form).map((block) => ({
      ...block,
      data: {
        ...(block.data as DatabaseData),
        schema: [
          ...schema,
          { id: 'who', name: 'Who', type: 'createdBy', position: 'a1' },
          { id: 'owner', name: 'Owner', type: 'person', position: 'a2', person: { default: 'createdBy' } },
        ],
      },
    }));
    const people = { list: async () => [{ id: 'u-ada', name: 'Ada' }], me: () => 'u-ada' };
    const submitAndSave = async (form?: FormSettings): Promise<OutputBlockData | undefined> => {
      await mount(withAuthorColumns(form), host(), false, { user: { id: 'u-ada' }, config: { people } });
      preview();
      need<HTMLInputElement>(`${PREVIEW} [id="blok-form-form-title"]`).value = 'Resp';
      need(`${PREVIEW} [data-blok-database-form-submit]`).click();
      const saved = await editor?.save();

      return saved?.blocks.find((block) => block.type === 'database-row');
    };

    it('stores the row with no author and marks it anonymous', async () => {
      const row = await submitAndSave({ anonymous: true });

      expect(row?.createdBy).toBeUndefined();
      expect(row?.lastEditedBy).toBeUndefined();
      expect(row?.data).toEqual(expect.objectContaining({ anonymous: true }));
      expect((row?.data as { properties: Record<string, unknown> }).properties.owner ?? []).toEqual([]);
    });

    it('keeps the author of an answer that is not anonymous', async () => {
      const row = await submitAndSave();

      expect(row?.createdBy).toBe('u-ada');
      expect(row?.data).not.toHaveProperty('anonymous');
      expect((row?.data as { properties: Record<string, unknown> }).properties.owner).toEqual([{ id: 'u-ada' }]);
    });

    it('shows "Anonymous" in the row\'s Created by cell', async () => {
      await submitAndSave({ anonymous: true });
      need('[data-blok-database-tab][data-view-id="table"]').click();

      await vi.waitFor(() => expect(q('[data-blok-database-cell="createdBy"]')).not.toBeNull());
      const cell = need('[data-blok-database-cell="createdBy"]');

      expect(cell.textContent).toBe('Anonymous');
      expect(cell.querySelector('[data-blok-database-person-chip][data-anonymous]')).not.toBeNull();
    });

    // A row saved before edits were kept unsigned may still carry ids: they are not shown.
    it('names nobody on an anonymous row that carries stray author ids', async () => {
      const [database] = withAuthorColumns();
      const data = database.data as DatabaseData;

      await mount([
        {
          ...database,
          content: ['r1'],
          data: {
            ...data,
            schema: [...data.schema, { id: 'edited', name: 'Edited', type: 'lastEditedBy', position: 'a3' }],
          },
        },
        {
          id: 'r1', type: 'database-row', parent: 'db', createdBy: 'u-ada', lastEditedBy: 'u-ada',
          data: { properties: { title: 'Resp' }, position: 'a0', title: 'Resp', anonymous: true },
        },
      ], host(), false, { user: { id: 'u-ada' }, config: { people } });
      need('[data-blok-database-tab][data-view-id="table"]').click();

      await vi.waitFor(() => expect(q('[data-blok-database-cell="lastEditedBy"]')).not.toBeNull());

      expect(need('[data-blok-database-cell="createdBy"]').textContent).toBe('Anonymous');
      expect(need('[data-blok-database-cell="lastEditedBy"]').textContent).toBe('');
    });
  });

  // research/36 §13: with anonymous off, the respondent sees who the answer is from.
  describe('respondent chip', () => {
    const people = { list: async () => [{ id: 'u-ada', name: 'Ada', avatarUrl: 'https://example.test/ada.png' }], me: () => 'u-ada' };
    const chip = (): HTMLElement | null => q('[data-blok-database-form-respondent]');
    // A locked database is editable but not the builder: the respondent's form, where submitting makes a row.
    const locked = (form?: FormSettings): OutputBlockData[] => blocks(form).map((block) => ({
      ...block,
      data: { ...(block.data as DatabaseData), schema: [{ ...schema[0], databaseLocked: true }] },
    }));

    it('shows no chip on a read-only form, where submitting makes no row', async () => {
      await mount(blocks(), host(), true, { user: { id: 'u-ada' }, config: { people } });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(chip()).toBeNull();
      expect(q('[data-blok-database-form-submit]')).not.toBeNull();
    });

    it('a respondent sees "Submitting response as" with the current person first', async () => {
      await mount(locked(), host(), false, { user: { id: 'u-ada' }, config: { people } });

      await vi.waitFor(() => expect(chip()).not.toBeNull());
      const shown = need('[data-blok-database-form-respondent]');

      expect(shown.textContent).toBe('Submitting response as Ada');
      expect(shown.querySelector('img[data-blok-database-person-avatar]')?.getAttribute('src')).toBe('https://example.test/ada.png');
      expect(shown.querySelector('img')?.getAttribute('loading')).toBe('lazy');
      expect(need('[data-blok-database-form]').firstElementChild).toBe(shown);
    });

    it('shows nothing without a current person the directory knows', async () => {
      await mount(locked(), host(), false, { user: { id: 'u-ada' }, config: { people: { list: async () => [{ id: 'u-bob', name: 'Bob' }], me: () => 'u-ada' } } });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(chip()).toBeNull();
    });

    it('shows nothing without a people directory', async () => {
      await mount(locked(), host(), false);

      expect(chip()).toBeNull();
    });

    it('gives way to the anonymous pill when answers are anonymous', async () => {
      await mount(locked({ anonymous: true }), host(), false, { user: { id: 'u-ada' }, config: { people } });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(chip()).toBeNull();
      expect(q('[data-blok-database-form-anonymous]')).not.toBeNull();
    });

    it('keeps the builder free of the chip', async () => {
      await mount(blocks(), host(), false, { user: { id: 'u-ada' }, config: { people } });
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(chip()).toBeNull();
    });
  });

  // research/36 §13: "Preview" shows the form as a respondent sees it, and its answer is a real row.
  describe('Preview', () => {
    const people = { list: async () => [{ id: 'u-ada', name: 'Ada' }], me: () => 'u-ada' };

    it('sits in a form view\'s toolbar beside "Share form", and not in read-only', async () => {
      await mount(blocks(), host());

      expect(need(byTestId('database-toolbar-preview-form')).getAttribute('aria-label')).toBe('Preview');
      // notion-motion.md Round 41 Part B: a labelled button, not a bare icon.
      expect(need(byTestId('database-toolbar-preview-form')).textContent?.trim()).toBe('Preview');
      expect(need(byTestId('database-toolbar-preview-form')).querySelector('svg')).not.toBeNull();
      expect(need(byTestId('database-toolbar-preview-form')).closest('[hidden]')).toBeNull();
      await mount(blocks(), host(), true);
      expect(q(byTestId('database-toolbar-preview-form'))?.closest('[hidden]') ?? null).not.toBeNull();
    });

    it('opens the respondent\'s form in a dialog: no access line, the chip first', async () => {
      await mount(blocks(), host(), false, { user: { id: 'u-ada' }, config: { people } });
      const dialog = preview();

      expect(dialog.getAttribute('role')).toBe('dialog');
      expect(dialog.querySelector('[data-blok-database-form-access]')).toBeNull();
      await vi.waitFor(() => expect(dialog.querySelector('[data-blok-database-form-respondent]')?.textContent).toBe('Submitting response as Ada'));
      expect(q('[data-blok-database-form-access]')).not.toBeNull();
    });

    it('submitting makes a row whose author is the respondent, and leaves the builder as it was', async () => {
      await mount(blocks(), host(), false, { user: { id: 'u-ada' }, config: { people } });
      const dialog = preview();

      need<HTMLInputElement>('[data-blok-database-form-preview] [id="blok-form-form-title"]').value = 'FormResp';
      need('[data-blok-database-form-preview] [data-blok-database-form-submit]').click();
      expect(dialog.querySelector('[data-blok-database-form-done]')).not.toBeNull();
      const saved = await editor?.save();
      const row = saved?.blocks.find((block) => block.type === 'database-row');

      expect(row?.createdBy).toBe('u-ada');
      expect((row?.data as { properties: Record<string, unknown> }).properties.title).toBe('FormResp');
      expect(document.querySelectorAll('[data-blok-database-form-done]')).toHaveLength(1);
    });

    // The chip names whoever Created by will record: the editor's user.id, never people.me().
    const submitFromPreview = async (): Promise<OutputBlockData | undefined> => {
      need<HTMLInputElement>('[data-blok-database-form-preview] [id="blok-form-form-title"]').value = 'FormResp';
      need('[data-blok-database-form-preview] [data-blok-database-form-submit]').click();

      return (await editor?.save())?.blocks.find((block) => block.type === 'database-row');
    };

    it('with only user.id set, the chip names that person and Created by records the same id', async () => {
      await mount(blocks(), host(), false, { user: { id: 'u-ada' }, config: { people: { list: people.list } } });
      const dialog = preview();

      await vi.waitFor(() => expect(dialog.querySelector('[data-blok-database-form-respondent]')?.textContent).toBe('Submitting response as Ada'));
      expect((await submitFromPreview())?.createdBy).toBe('u-ada');
    });

    it('with only people.me() set, Created by records nobody and the chip shows nobody', async () => {
      await mount(blocks(), host(), false, { config: { people } });
      const dialog = preview();

      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(dialog.querySelector('[data-blok-database-form-respondent]')).toBeNull();
      expect((await submitFromPreview())?.createdBy).toBeUndefined();
    });

    it('"View my response" closes the preview and opens the row as a full page', async () => {
      await mount(blocks(), host(), false, { user: { id: 'u-ada' }, config: { people } });
      preview();
      need<HTMLInputElement>('[data-blok-database-form-preview] [id="blok-form-form-title"]').value = 'FormResp';
      need('[data-blok-database-form-preview] [data-blok-database-form-submit]').click();
      need(`[data-blok-database-form-preview] ${byTestId('database-form-view-response')}`).click();

      await vi.waitFor(() => expect(q('[data-blok-database-drawer][data-open]')).not.toBeNull());
      expect(q(byTestId('database-form-preview'))).toBeNull();
      expect(need('[data-blok-database-drawer]').getAttribute('data-peek-mode')).toBe('full');
      expect(need<HTMLTextAreaElement>('[data-blok-database-drawer] [data-blok-database-drawer-title]').value).toBe('FormResp');
    });
  });

  it('shows no anonymous pill to a respondent of a form that is not anonymous', async () => {
    await mount(blocks(), host(), true);

    expect(q('[data-blok-database-form-anonymous]')).toBeNull();
  });

  it('keeps the builder free of the anonymous pill', async () => {
    await mount(blocks({ anonymous: true }), host());

    expect(q('[data-blok-database-form-access]')).not.toBeNull();
    expect(q('[data-blok-database-form-anonymous]')).toBeNull();
  });

  it('Escape leaves an option page first, then closes the panel', async () => {
    await mount(blocks(), host());
    share();
    need(byTestId('database-form-share-who')).click();
    escape();

    expect(q(byTestId('database-form-share-who-workspace'))).toBeNull();
    expect(q(byTestId('database-form-share'))).not.toBeNull();
    escape();
    expect(q(byTestId('database-form-share'))).toBeNull();
  });
});
