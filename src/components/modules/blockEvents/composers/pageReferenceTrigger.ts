import { PAGE_REFERENCE_ATTR, PAGE_REFERENCE_FALLBACK } from '../../../../shared/page-reference';
import { DATE_MENTION_ATTR, parseDateKey, storedDateLabel } from '../../../../shared/date-mention';
import { PERSON_MENTION_ATTR } from '../../../../shared/person-mention';
import { matchDateQuery, shownDateLabel } from '../../../../shared/date-mention-labels';
import { DATA_ATTR } from '../../../constants/data-attributes';
import type { PagePicker, PagePickerDate, PagePickerNewPage, PagePickerPerson } from '../../../../tools/page/page-picker';
import { createdId } from '../../../../tools/page/page-values';
import type { PageConfig, PageSearchResult } from '../../../../tools/page/types';
import type { Block } from '../../../block';
import { Dom } from '../../../dom';
import { getCaretOffset } from '../../../utils/caret';
import { generateBlockId } from '../../../utils/id-generator';
import { isInsideKeyboardOwner } from '../utils/keyboard';
import { isTextLikeBlock } from '../utils/text-like-block';
import { BlockEventComposer } from './__base';
import { paintMentionQuery } from './mention-query-highlight';
import { loadPagePickerKit } from './load-page-picker-kit';
import type * as PagePickerKit from './page-picker-kit';
import { logLabeled } from '../../../utils/logger';
import { menuWidthPx } from '../../../utils/popover/menu-width';
import { TODO_KEYS } from '../../../../tools/list/constants';

/** A to-do draws its assignee and due date box (src/tools/list/todo-box.ts). */
const isTodo = (block: Block): boolean => block.name === 'list' && block.holder.querySelector('[data-blok-todo-box]') !== null;

interface ActiveQuery {
  block: Block;
  input: HTMLElement;
  start: number;
  end: number;
  text: string;
}

/**
 * Notion's "@" menu, measured 2026-12-16: the card starts 7.62px left of the
 * "@" and 9.5px under its line, or 9.5px over it when it opens above.
 */
const MENU_INSET_X = 7.62;
const MENU_GAP_Y = 9.5;

/** People rows shown at most, like the pages before "N more results". */
const MAX_PEOPLE = 6;

const findQuery = (text: string): { start: number; query: string; text: string } | null => {
  const match = /(?:^|[\s([{])(@|\[\[)([^\n@\[\]]*)$/.exec(text);

  if (match === null) {
    return null;
  }

  const trigger = `${match[1]}${match[2]}`;

  return { start: text.length - trigger.length, query: match[2], text: trigger };
};

const textPosition = (input: HTMLElement, offset: number): { node: Text; offset: number } | null => {
  const walker = document.createTreeWalker(input, NodeFilter.SHOW_TEXT);
  const state = { consumed: 0, node: walker.nextNode() };

  while (state.node !== null) {
    const length = state.node.textContent?.length ?? 0;

    if (state.consumed + length >= offset) {
      return { node: state.node as Text, offset: offset - state.consumed };
    }
    state.consumed += length;
    state.node = walker.nextNode();
  }

  return null;
};

/**
 * The menu's top-left corner, from the trigger's first character, and how far
 * over that corner its bottom goes when it opens above. Null without a box.
 */
const menuCorner = (input: HTMLElement, start: number): { position: DOMRect; flipBy: number } | null => {
  const at = textPosition(input, start);

  if (at === null || at.node.length <= at.offset) {
    return null;
  }
  const range = document.createRange();

  range.setStart(at.node, at.offset);
  range.setEnd(at.node, at.offset + 1);
  const char = range.getBoundingClientRect();

  if (char.width === 0 && char.height === 0) {
    return null;
  }
  const lineHeight = parseFloat(getComputedStyle(input).lineHeight);
  const line = Number.isFinite(lineHeight) ? lineHeight : char.height;
  // The glyph box sits centred on its line.
  const lineBottom = char.top + char.height / 2 + line / 2;

  return {
    position: new DOMRect(char.left - MENU_INSET_X, lineBottom + MENU_GAP_Y, 0, 0),
    flipBy: line + 2 * MENU_GAP_Y,
  };
};

export class PageReferenceTrigger extends BlockEventComposer {
  private picker: PagePicker | null = null;
  private kit: typeof PagePickerKit | null = null;
  private active: ActiveQuery | null = null;
  private searchToken = 0;
  private resultGeneration = 0;
  private resultUnsubscribers: Array<() => void> = [];
  /** The "@query" whose parent step is showing: its search field holds the focus. */
  private parentStep: ActiveQuery | null = null;
  /** The editable wearing the "/" menu's pill, while "@query" is its only text. */
  private pillHost: HTMLElement | null = null;
  private activeTitle: string | null = null;

  public get opened(): boolean {
    return this.picker?.opened ?? false;
  }

  public async handleInput(event: InputEvent): Promise<boolean> {
    const block = this.Blok.BlockManager.currentBlock;
    const input = block?.currentInput;
    const page = this.pageConfig;

    // Composed text opens no menu, as it may still change. An open menu follows it: Android keyboards compose every word.
    if (event.isComposing && !this.opened) {
      return false;
    }

    if (this.Blok.ReadOnly.isEnabled ||
      block === undefined || input === undefined || !isTextLikeBlock(block.tool) ||
      Dom.isNativeInput(event.target) || isInsideKeyboardOwner(event.target) ||
      !(event.target instanceof Node) || !input.contains(event.target)) {
      this.close();

      return false;
    }

    const selection = window.getSelection();

    if (selection === null || !selection.isCollapsed || selection.rangeCount === 0 ||
      !input.contains(selection.getRangeAt(0).startContainer)) {
      this.close();

      return false;
    }

    const caretNode = selection.getRangeAt(0).startContainer;
    const caretElement = caretNode instanceof Element ? caretNode : caretNode.parentElement;
    const enclosingMark = caretElement?.closest('a,code');

    if (enclosingMark !== null && enclosingMark !== undefined && input.contains(enclosingMark)) {
      this.close();

      return false;
    }

    const end = getCaretOffset(input);
    const before = (input.textContent ?? '').slice(0, end);
    const query = findQuery(before);

    if (query === null) {
      this.close();

      return false;
    }

    const people = this.Blok.PersonMentions;
    // The list may be slow or down: "@" never waits for it.
    const peoplePending = people.enabled && people.known === null;

    // Without a page search, "@" offers only days and people, so it opens only when one may match.
    if (page?.search === undefined && this.dateRows(query.query).length === 0 &&
      !peoplePending && this.personRows(query.query).length === 0) {
      this.close();

      return false;
    }

    const kit = this.kit;

    if (kit === null) {
      return this.loadKitThenRetry(event);
    }

    const active = this.active;

    if (!this.opened || active === null || active.input !== input || active.start !== query.start) {
      this.close();
      const picker = new kit.PagePicker(
        this.Blok.I18n.t('toolNames.page'),
        this.Blok.I18n.t('tools.page.unresolved'),
        this.Blok.I18n.t('tools.page.draft'),
        this.Blok.I18n.t('popover.nothingFound'),
        (key, vars) => this.Blok.I18n.t(key, vars)
      );

      this.picker = picker;
      const todo = isTodo(block);

      picker.open(query.query, input, (pageId) => {
        void this.commit(pageId);
      }, {
        newPage: page === undefined ? undefined : this.newPageActions(page),
        ...(this.Blok.DateMentions.enabled ? {
          dates: {
            label: this.Blok.I18n.t('tools.database.propertyTypeDate'),
            ...(todo ? { hint: this.Blok.I18n.t(TODO_KEYS.setDueDate) } : {}),
            rows: (typed: string) => this.dateRows(typed),
            onPick: (key: string) => this.insertDate(key),
          },
        } : {}),
        ...(people.enabled ? {
          people: {
            label: this.Blok.I18n.t('tools.database.commentMentionPeople'),
            ...(todo ? { hint: this.Blok.I18n.t(TODO_KEYS.setAssignee) } : {}),
            you: this.Blok.I18n.t('tools.database.personYou'),
            guest: this.Blok.I18n.t('tools.page.mentionGuest'),
            rows: (typed: string) => this.personRows(typed),
            onPick: (id: string) => this.insertPerson(id),
          },
        } : {}),
        popover: { width: `min(${menuWidthPx('at-menu', this.Blok.I18n.getLocale())}, calc(100vw - 32px))`, ...this.menuSpot(input, query.start) },
        onClose: () => this.handlePickerClosed(picker),
        onActiveTitle: (title) => {
          this.activeTitle = title;
          this.paintPillHint();
        },
      });
      if (peoplePending) {
        this.awaitPeople(picker);
      }
    }

    this.active = { block, input, start: query.start, end, text: query.text };
    this.paintQuery(this.active);
    const token = ++this.searchToken;

    this.picker?.startSearch(query.query);
    if (page?.search === undefined) {
      this.picker?.setResults([]);

      return false;
    }
    try {
      const visible = await kit.searchVisiblePages(page, query.query);

      if (token !== this.searchToken || !this.opened) {
        return false;
      }
      this.clearResultSubscriptions();
      this.picker?.setResults(visible);

      return this.subscribeToResults(page, visible);
    } catch {
      if (token === this.searchToken) {
        this.close();
      }

      return false;
    }
  }

  /**
   * Loads the picker code, then reads the "@query" again from the page: the
   * user may have typed on, deleted the "@" or moved the caret meanwhile.
   * Only the newest input runs again; a close or a later input makes this
   * one stale.
   */
  private async loadKitThenRetry(event: InputEvent): Promise<boolean> {
    const token = ++this.searchToken;

    try {
      this.kit = await loadPagePickerKit();
    } catch (error: unknown) {
      if (token === this.searchToken) {
        logLabeled('The page picker failed to load', 'error', error);
      }

      return false;
    }

    return token === this.searchToken ? this.handleInput(event) : false;
  }

  /** Where the menu opens: at the trigger, as Notion places it, or under the whole input without a box. */
  private menuSpot(input: HTMLElement, start: number): { at?: { position: DOMRect; positionContext: HTMLElement; flipBy: number } } {
    const corner = menuCorner(input, start);

    return corner === null ? {} : { at: { position: corner.position, positionContext: input, flipBy: corner.flipBy } };
  }

  /** Asks for the people once per menu; the rows join the open menu when they arrive. */
  private awaitPeople(picker: PagePicker): void {
    this.Blok.PersonMentions.load().then(() => {
      if (this.picker === picker) {
        picker.refresh();
      }
    }, () => undefined);
  }

  public handleKeydown(event: KeyboardEvent): boolean {
    if (!this.opened) {
      return false;
    }

    const handled = this.picker?.handleKeydown(event) ?? false;

    if (!this.opened && event.key !== 'Enter') {
      this.close();
    }

    return handled;
  }

  public close(): void {
    const picker = this.picker;

    ++this.searchToken;
    this.clearResultSubscriptions();
    this.picker = null;
    this.active = null;
    this.parentStep = null;
    paintMentionQuery(this, null);
    this.clearPill();
    picker?.close();
    this.activeTitle = null;
  }

  public destroy(): void {
    this.close();
  }

  private subscribeToResults(page: PageConfig, results: readonly PageSearchResult[]): boolean {
    const generation = this.resultGeneration;

    for (const hit of results) {
      const unsubscribe = page.subscribe?.(hit.pageId, () => {
        if (generation === this.resultGeneration) {
          this.close();
        }
      });

      if (typeof unsubscribe === 'function' && generation === this.resultGeneration) {
        this.resultUnsubscribers.push(unsubscribe);
      }
      if (typeof unsubscribe === 'function' && generation !== this.resultGeneration) {
        unsubscribe();
      }
      if (generation !== this.resultGeneration) {
        return false;
      }
    }

    return true;
  }

  private clearResultSubscriptions(): void {
    ++this.resultGeneration;
    this.resultUnsubscribers.forEach((unsubscribe) => unsubscribe());
    this.resultUnsubscribers = [];
  }

  /** The day the query names: Today, Tomorrow or Yesterday. A bare "@" shows Today without its date, as Notion does. */
  private dateRows(query: string): PagePickerDate[] {
    if (!this.Blok.DateMentions.enabled) {
      return [];
    }
    const now = new Date();
    const locale = this.Blok.I18n.getLocale();
    const format = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' });

    return matchDateQuery(query, now, locale).map((key) => ({
      key,
      label: shownDateLabel(key, now, locale, this.Blok.I18n.t.bind(this.Blok.I18n)),
      detail: query.trim() === '' ? undefined : format.format(parseDateKey(key) ?? now),
    }));
  }

  /** The people a query names, by name or email, the current user first. */
  private personRows(query: string): PagePickerPerson[] {
    const people = this.Blok.PersonMentions;
    const typed = query.trim().toLowerCase();
    const me = people.me();
    const found = (people.known ?? []).filter((person) => typed === '' ||
      person.name.toLowerCase().includes(typed) || (person.email?.toLowerCase().includes(typed) ?? false));
    const ordered = [...found.filter((person) => person.id === me), ...found.filter((person) => person.id !== me)];

    return ordered.slice(0, MAX_PEOPLE).map((person) => ({
      id: person.id,
      name: person.name,
      ...(person.avatarUrl === undefined ? {} : { avatarUrl: person.avatarUrl }),
      ...(person.id === me ? { you: true } : {}),
      ...(person.guest === true ? { guest: true } : {}),
    }));
  }

  private insertPerson(id: string): void {
    const active = this.active;
    const person = this.Blok.PersonMentions.known?.find((candidate) => candidate.id === id);

    if (active === null || person === undefined) {
      return;
    }
    const chip = document.createElement('span');

    chip.setAttribute(PERSON_MENTION_ATTR, id);
    chip.textContent = `@${person.name}`;
    // Non-breaking, as for a date: a plain space at the line's end collapses.
    this.insertInline(active, chip, '\u00a0', { addAssignee: id });
  }

  private insertDate(key: string): void {
    const active = this.active;

    if (active === null) {
      return;
    }
    const chip = document.createElement('time');

    chip.setAttribute(DATE_MENTION_ATTR, key);
    chip.textContent = storedDateLabel(key) ?? key;
    // Non-breaking, as the browser types it: a plain space at the line's end collapses and the next key eats it.
    this.insertInline(active, chip, '\u00a0', { due: key });
  }

  private get pageConfig(): PageConfig | undefined {
    return this.Blok.Tools.blockTools.get('page')?.settings;
  }

  private async commit(pageId: string): Promise<void> {
    const active = this.active;
    const token = this.searchToken;
    const page = this.pageConfig;

    if (active === null || page === undefined) {
      return;
    }

    try {
      const info = await page.resolve?.(pageId);

      if (page.resolve !== undefined && (info === null || info === undefined || info.access === 'none')) {
        this.close();

        return;
      }
    } catch {
      this.close();

      return;
    }

    if (token !== this.searchToken || this.active !== active) {
      return;
    }

    this.insertMention(active, pageId);
  }

  /**
   * The picker closed itself (Escape, Tab, a press outside). A close this
   * trigger started has already dropped the picker, so it is ignored here.
   */
  private handlePickerClosed(picker: PagePicker): void {
    if (this.picker !== picker) {
      return;
    }
    const step = this.parentStep;

    this.close();
    if (step !== null) {
      this.restoreCaret(step);
    }
  }

  /** The New page items, only for a host that opted in and can create pages. */
  private newPageActions(page: PageConfig): PagePickerNewPage | undefined {
    if (page.createFromMention !== true || page.create === undefined) {
      return undefined;
    }

    return {
      onSubPage: (query) => this.createAndMention(query),
      onPageIn: (query) => this.chooseParentFor(query),
    };
  }

  private chooseParentFor(title: string): void {
    const active = this.active;
    const page = this.pageConfig;
    const picker = this.picker;

    if (active === null || page === undefined || picker === null) {
      return;
    }

    const kit = this.kit;

    if (kit === null) {
      return;
    }

    const token = { value: 0 };

    // The field takes focus; leaving the step puts the caret back after "@query".
    picker.chooseParent({
      placeholder: this.Blok.I18n.t('tools.page.search'),
      onQuery: (query) => {
        const mine = ++token.value;

        void kit.searchVisiblePages(page, query).catch((): [] => []).then((results) => {
          if (mine === token.value && this.picker === picker) {
            picker.setResults(results);
          }
        });
      },
      onChoose: (parentId) => {
        this.restoreCaret(active);

        return this.createAndMention(title, parentId);
      },
    });
    this.parentStep = active;
  }

  /**
   * Creates a page titled `title` and mentions it in place of "@query".
   * If the "@query" text or the caret moved while `create` ran, the page
   * stays created but no mention is inserted: guessing a new spot could
   * drop a link into text the user is writing.
   */
  private async createAndMention(title: string, parentId?: string): Promise<void> {
    const active = this.active;
    const page = this.pageConfig;

    if (active === null || page?.create === undefined || !this.isIntact(active)) {
      this.close();

      return;
    }

    const minted = generateBlockId();
    const init = parentId === undefined ? { pageId: minted, title } : { pageId: minted, title, parentId };

    try {
      const pageId = createdId(await page.create(init)) ?? minted;

      if (this.active === active && this.isIntact(active)) {
        this.insertMention(active, pageId);
      }
    } catch {
      // A failed create inserts nothing; the host reports the error.
    }
    if (this.active === active) {
      this.close();
    }
  }

  /** The caret sits right after "@query" and the text is unchanged. */
  private isIntact({ input, start, end, text }: ActiveQuery): boolean {
    const selection = window.getSelection();
    const caret = selection?.rangeCount === 1 ? selection.getRangeAt(0) : null;

    return caret !== null && caret !== undefined && caret.collapsed && input.contains(caret.startContainer) &&
      getCaretOffset(input) === end && (input.textContent ?? '').slice(start, end) === text;
  }

  private restoreCaret({ input, end }: ActiveQuery): void {
    const at = textPosition(input, end);
    const selection = window.getSelection();

    if (at === null || selection === null) {
      return;
    }
    input.focus();
    const range = document.createRange();

    range.setStart(at.node, at.offset);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  private paintQuery({ input, start, end, text }: ActiveQuery): void {
    // The same attribute and CSS as the "/" pill, so both look alike. An
    // attribute on the editable is not saved; a span around a mid-text query
    // would be content, so that case keeps the flat highlight.
    if (input.textContent === text) {
      paintMentionQuery(this, null);
      if (this.pillHost !== input) {
        this.clearPill();
      }
      this.pillHost = input;
      this.paintPillHint();

      return;
    }
    this.clearPill();

    const from = textPosition(input, start);
    const to = textPosition(input, end);

    if (from === null || to === null) {
      paintMentionQuery(this, null);

      return;
    }
    const range = document.createRange();

    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    paintMentionQuery(this, range);
  }

  /** The pill names the active page until a query is typed, as "/" shows its hint. */
  private paintPillHint(): void {
    const query = this.active?.text.replace(/^(@|\[\[)/, '') ?? '';

    this.pillHost?.setAttribute(DATA_ATTR.slashSearch, query === '' ? this.activeTitle ?? '' : '');
  }

  private clearPill(): void {
    this.pillHost?.removeAttribute(DATA_ATTR.slashSearch);
    this.pillHost = null;
  }

  /** Replaces "@query" with an inline page reference and closes the menu. */
  private insertMention(active: ActiveQuery, pageId: string): void {
    const anchor = document.createElement('a');

    anchor.setAttribute(PAGE_REFERENCE_ATTR, pageId);
    anchor.textContent = PAGE_REFERENCE_FALLBACK;
    this.insertInline(active, anchor);
  }

  /** Replaces "@query" with `node`, puts the caret after it and closes the menu. */
  /**
   * @param trailing - text put after `node`, with the caret after it
   * @param todo - in a to-do, also set its due date or add its assignee, in the same undo step, as Notion does
   */
  private insertInline(active: ActiveQuery, node: HTMLElement, trailing = '', todo?: Record<string, string>): void {
    const { input, block, start, end } = active;
    const selection = window.getSelection();

    if (selection === null || !this.isIntact(active)) {
      this.close();

      return;
    }

    const from = textPosition(input, start);
    const to = textPosition(input, end);

    if (from === null || to === null) {
      this.close();

      return;
    }

    this.clearPill();
    this.Blok.YjsManager.startSubStep();
    const range = document.createRange();

    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    range.deleteContents();
    range.insertNode(node);

    const after = document.createRange();

    if (trailing === '') {
      after.setStartAfter(node);
    } else {
      const text = document.createTextNode(trailing);

      node.after(text);
      after.setStart(text, text.length);
    }
    after.collapse(true);
    selection.removeAllRanges();
    selection.addRange(after);
    if (todo !== undefined && isTodo(block)) {
      block.call('setTodoMeta', todo);
    }
    block.dispatchChange();
    this.Blok.YjsManager.stopCapturing();
    this.close();
  }
}
