/**
 * One Menus page card: mounts Blok in the asked language and opens one menu with the same opener
 * the menu geometry law runs (test/playwright/fixtures/menu-geometry/), through the in-browser shim.
 *
 * URL: menus-frame.html?id=<registry id>&locale=<code>. Reports to the parent with an event on
 * its iframe element, and on <html> (data-menu-state, data-menu-box, data-menu-error) so a script can read it too.
 */
import type { Page } from '@playwright/test';

import { Blok, Breadcrumbs } from '../blok';
import { enLocale, loadLocale } from '../components/i18n/locales';
import type { SupportedLocale } from '../../types/configs/i18n-config';
import { Audio, Bold, Bookmark, Breadcrumb, Callout, Code, Column, ColumnList, Convert, Database, DatabaseComment, DatabaseRow, Divider, Embed, File, Header, Image, InlineCode, Italic, Link, List, Marker, Page as PageTool, PageLink, Paragraph, Quote, Spacer, Strikethrough, Table, TableOfContents, TabTool, TabsTool, Toggle, Underline, Video } from '../tools';
import { MENU_SURFACES } from '../../test/playwright/fixtures/menu-geometry-surfaces';

import { MENU_FRAME_EVENT } from './menu-gallery';
import { localeVariants } from './menu-locale';
import { createShimPage, keepHostStill } from './menu-shim';

/** How long an opener step waits, and how long the card may keep animating. */
const STEP_TIMEOUT = 5000;
const SETTLE_TIMEOUT = 2000;

/** Mirrors test/playwright/fixtures/test.html, which the openers were written against. */
const defaultBlockTools = {
  paragraph: { class: Paragraph, inlineToolbar: true, config: { preserveBlank: true } },
  header: { class: Header, inlineToolbar: true },
  list: { class: List, inlineToolbar: true },
  table: { class: Table },
  toggle: { class: Toggle, inlineToolbar: true },
  callout: { class: Callout, inlineToolbar: true },
  database: { class: Database },
  'database-row': { class: DatabaseRow },
  'database-comment': { class: DatabaseComment },
  quote: { class: Quote, inlineToolbar: true },
  code: { class: Code },
  image: { class: Image },
  video: { class: Video },
  audio: { class: Audio },
  file: { class: File },
  divider: { class: Divider },
  spacer: { class: Spacer },
  table_of_contents: { class: TableOfContents },
  column_list: { class: ColumnList },
  column: { class: Column },
  tabs: { class: TabsTool },
  tab: { class: TabTool },
  embed: { class: Embed },
  bookmark: { class: Bookmark },
  page: { class: PageTool },
};

const defaultInlineTools = {
  bold: { class: Bold },
  italic: { class: Italic },
  link: { class: Link },
  marker: { class: Marker },
  underline: { class: Underline },
  strikethrough: { class: Strikethrough },
  inlineCode: { class: InlineCode },
  convertTo: { class: Convert },
};

type Report = { state: 'open'; box: { x: number; y: number; width: number; height: number } } | { state: 'error'; error: string };

const report = (id: string, locale: string, result: Report): void => {
  const root = document.documentElement;

  root.setAttribute('data-menu-state', result.state);
  if (result.state === 'open') {
    root.setAttribute('data-menu-box', JSON.stringify(result.box));
  } else {
    root.setAttribute('data-menu-error', result.error);
  }
  window.frameElement?.dispatchEvent(new CustomEvent(MENU_FRAME_EVENT, { detail: { id, locale, ...result } }));
};

/** Exposes what the openers read on window, with every editor in `locale`. */
const installGlobals = (locale: string): void => {
  const tools = { ...defaultBlockTools, ...defaultInlineTools };

  class BlokInLocale extends Blok {
    constructor(config: Record<string, unknown> = {}) {
      super({ ...config, tools: { ...tools, ...(config.tools as Record<string, unknown> | undefined) }, i18n: { locale } });
    }
  }
  Object.assign(window, {
    Blok: BlokInLocale,
    defaultBlockTools,
    defaultInlineTools,
    BlokDatabase: Database,
    BlokDatabaseRow: DatabaseRow,
    BlokPageLink: PageLink,
    BlokBreadcrumb: Breadcrumb,
    BlokBreadcrumbs: Breadcrumbs,
  });
};

const settle = (): Promise<unknown> => Promise.race([
  Promise.allSettled(document.getAnimations().map((animation) => animation.finished)),
  new Promise((resolve) => setTimeout(resolve, SETTLE_TIMEOUT)),
]);

const run = async (): Promise<void> => {
  const params = new URLSearchParams(location.search);
  const id = params.get('id') ?? '';
  const locale = params.get('locale') ?? 'en';
  const surface = MENU_SURFACES.find((entry) => entry.id === id);

  if (surface === undefined) {
    report(id, locale, { state: 'error', error: `no menu "${id}" in the registry` });

    return;
  }
  try {
    const dictionary = locale === 'en' ? enLocale.dictionary : (await loadLocale(locale as SupportedLocale)).dictionary;

    installGlobals(locale);
    const page = createShimPage({ timeout: STEP_TIMEOUT, translate: localeVariants(enLocale.dictionary, dictionary) });
    // The openers are typed for Playwright; the shim implements the part of Page they call.
    const card = await surface.open(page as unknown as Page);

    await card.waitFor();
    await settle();
    const box = await card.boundingBox();

    if (box === null) {
      throw new Error('the menu has no box');
    }
    report(id, locale, { state: 'open', box });
  } catch (error) {
    report(id, locale, { state: 'error', error: error instanceof Error ? error.message : String(error) });
  }
};

keepHostStill(window);
void run();
