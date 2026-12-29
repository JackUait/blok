import { TABS_ACTION_HANDLERS } from '../../shared/tool-actions/tabs';
import { describeTabs } from '../../shared/tool-descriptions/tabs';
import type {
  API,
  BlockAPI,
  BlockOrigin,
  BlockTool,
  BlockToolConstructorOptions,
  MenuConfig,
  ToolboxConfig,
} from '../../../types';
import { PopoverEvent } from '@/types/utils/popover/popover-event';
import type { PopoverItemParams } from '@/types/utils/popover/popover-item';
import { DATA_ATTR } from '../../components/constants/data-attributes';
import { IconCheck20, IconEmojiSmile20, IconPencil20, IconPlus16, IconTabs20, IconTabsSide20, IconTrash20 } from '../../components/icons';
import { startInlineRename } from '../../components/utils/inline-rename';
import { recordActionKey } from '../../components/utils/input-modality';
import { popoverOrSheet } from '../../components/utils/popover';
import type { PopoverDesktop } from '../../components/utils/popover';
import { PopoverItemType } from '../../components/utils/popover/components/popover-item';
import { rovingRadioGroup, type RovingRadioGroup } from '../../components/utils/roving-radio-group';
import { emojiPickerCode, LateEmojiPicker } from '../../components/shared/late-emoji-picker';
import type { OnDemand } from '../../components/utils/on-demand';
import { mountChildBlocks } from '../nested-blocks';
import { TABS_ATTR, TAB_TOOL } from './constants';
import { attachPillGestures } from './pill-gestures';
import { flyFrom, foldPill, measurePill, moveIndicator, popInPill, revealIndicator, type PillBox, type StripAxis } from './motion';
import { renderTabsPreview } from './preview';
import { tabRegistry, type TabsHandle } from './registry';
import type { TabData, TabsData, TabsLayout } from './types';
import { layoutDraftOf, type LayoutDraft } from './draft';
import { overrideStatic } from '../../components/utils/override-static';
import { menuWidthPx } from '../../components/utils/popover/menu-width';

/** Origins that mean "the author just made this block". Only these seed tabs. */
const CREATION_ORIGINS: ReadonlySet<BlockOrigin | undefined> = new Set<BlockOrigin | undefined>([
  undefined,
  'user',
  'api',
  'convert',
]);

const SEEDED_TABS = 3;
// Narrower than this, a column of tabs leaves no room for the content.
const SIDE_MIN_WIDTH = 480;

const layoutOf = (data: unknown): TabsLayout =>
  (data as TabsData | undefined)?.layout === 'side' ? 'side' : 'top';

interface SeedData {
  noSeed?: boolean;
}

/**
 * Tabs block: a card with a strip of tabs and the open tab's content below.
 * Each tab is a `tab` child block. Which tab is open is UI state, not data.
 */
export class TabsTool implements BlockTool, TabsHandle {
  /** Core downloads these while an editable page is idle. */
  public static get 'blok.editingParts'(): Array<OnDemand<unknown>> {
    return [emojiPickerCode];
  }

  public static get 'blok.runtimePartsOwner'(): string {
    return 'tabs';
  }

  public static get describe(): typeof describeTabs {
    return describeTabs;
  }

  public static set describe(value: typeof describeTabs) {
    overrideStatic(this, 'describe', value);
  }

  public static get actionHandlers(): typeof TABS_ACTION_HANDLERS {
    return TABS_ACTION_HANDLERS;
  }

  public static set actionHandlers(value: typeof TABS_ACTION_HANDLERS) {
    overrideStatic(this, 'actionHandlers', value);
  }

  private readonly api: API;
  private readonly blockId: string;
  private readonly block: BlockAPI;
  private readonly isCreation: boolean;
  private readonly noSeed: boolean;
  private draft: LayoutDraft | undefined;
  private layout: TabsLayout;
  /** The view on screen: a saved side view shows on top in a narrow block. */
  private view: TabsLayout = 'top';
  private readOnly: boolean;
  private root: HTMLElement | null = null;
  private scroller: HTMLElement | null = null;
  private indicator: HTMLElement | null = null;
  private panels: HTMLElement | null = null;
  private pills = new Map<string, HTMLElement>();
  private stripSignature = '';
  private indicatorBox: PillBox | null = null;
  private roving: RovingRadioGroup | null = null;
  private menu: PopoverDesktop | null = null;
  private emojiPicker: LateEmojiPicker | null = null;
  private syncQueued = false;
  private evictionScheduled = false;
  private renaming = false;
  private detachGestures: (() => void) | null = null;
  /** Open tab when the block is not mounted in an editor yet. */
  private localActive: string | undefined;
  /** The open tab that was deleted: an undo that brings it back opens it again. */
  private removedActive: string | undefined;
  /** Tabs whose fold animation runs before their delete: already gone for counting. */
  private readonly pendingDeletes = new Set<string>();
  private appliedActive = '';
  private readonly isProbe: boolean;
  private panelsObserver: MutationObserver | null = null;
  private stripResizeObserver: ResizeObserver | null = null;
  /** Tabs the owning database hides here: another session's unapplied layout drafts. */
  private readonly hiddenTabs = new Set<string>();

  constructor({ data, api, block, readOnly, origin }: BlockToolConstructorOptions<TabsData & SeedData>) {
    this.api = api;
    this.block = block;
    this.blockId = block.id;
    this.readOnly = readOnly;
    this.isCreation = CREATION_ORIGINS.has(origin);
    this.noSeed = (data as SeedData | undefined)?.noSeed === true;
    this.draft = layoutDraftOf(data);
    this.layout = layoutOf(data);
    // A probe is never inserted, only read for its data: it must not listen.
    this.isProbe = origin === 'probe';

    if (!this.isProbe) {
      this.api.events.on('block changed', this.queueSync);
    }
  }

  public render(): HTMLElement {
    const root = document.createElement('div');

    root.setAttribute(TABS_ATTR.root, '');
    root.setAttribute(DATA_ATTR.frameSpans, '');
    root.setAttribute(DATA_ATTR.testid, 'tabs');
    tabRegistry.setContainer(root, this);

    const strip = document.createElement('div');

    strip.setAttribute(TABS_ATTR.strip, '');
    strip.setAttribute(DATA_ATTR.chrome, '');
    // Pills, the indicator and scroll fades are UI: never a block edit.
    strip.setAttribute(DATA_ATTR.mutationFree, 'true');
    strip.setAttribute('contenteditable', 'false');

    const scroller = document.createElement('div');

    scroller.setAttribute(TABS_ATTR.scroller, '');
    scroller.setAttribute('role', 'tablist');
    // Arrows, Home/End, Enter and the menu key belong to the strip.
    scroller.setAttribute(DATA_ATTR.keyboardOwner, '');
    scroller.addEventListener('scroll', this.updateOverflow, { passive: true });

    const indicator = document.createElement('div');

    indicator.setAttribute(TABS_ATTR.indicator, '');
    indicator.setAttribute('aria-hidden', 'true');
    scroller.appendChild(indicator);
    strip.appendChild(scroller);

    if (!this.readOnly) {
      strip.appendChild(this.buildAddButton());
    }

    const panels = document.createElement('div');

    panels.setAttribute(TABS_ATTR.panels, '');
    panels.setAttribute(DATA_ATTR.nestedBlocks, '');
    panels.setAttribute(DATA_ATTR.mutationFree, 'true');

    root.append(strip, panels);

    // Undo and remote replays move tab holders without a 'block changed' event.
    if (!this.isProbe && typeof MutationObserver !== 'undefined') {
      this.panelsObserver = new MutationObserver(this.queueSync);
      this.panelsObserver.observe(panels, { childList: true });
    }

    // A block that mounts hidden measures a zero-width strip, and a late web
    // font resizes the pills, not the strip: re-measure when either changes.
    if (!this.isProbe && typeof ResizeObserver !== 'undefined') {
      this.stripResizeObserver = new ResizeObserver(this.onStripResize);
      this.stripResizeObserver.observe(scroller);
      // The block's own width decides whether a side view fits.
      this.stripResizeObserver.observe(root);
    }

    this.detachGestures = attachPillGestures({
      strip,
      scroller,
      pills: () => Array.from(this.pills.values()),
      isReadOnly: () => this.readOnly,
      onReorder: (id, before) => this.moveTab({ id, before }),
      onDwell: id => this.select(id, { animate: true, focus: false }),
      axis: () => this.axis(),
      dock: {
        root,
        view: () => this.view,
        canLift: () => !this.readOnly && this.fitsColumn(),
        onDock: layout => this.setLayout({ layout }),
      },
    });

    this.root = root;
    this.scroller = scroller;
    this.indicator = indicator;
    this.panels = panels;
    this.applyView();

    return root;
  }

  public rendered(): void {
    if (this.panels === null) {
      return;
    }

    const children = this.api.blocks.getChildren(this.blockId);

    if (children.length === 0) {
      // Loads, undo and remote replays render before their tabs arrive, so
      // only a genuine creation may seed. See ColumnList.rendered().
      if (this.isCreation && !this.noSeed) {
        this.seedTabs();
      }

      return;
    }

    const tabs = children.filter(child => child.name === TAB_TOOL);

    mountChildBlocks(this.panels, tabs);

    if (tabs.length !== children.length) {
      this.scheduleRogueEviction();
    }

    this.sync();
  }

  /**
   * Center the block toolbar on the strip. The default anchor is the first
   * editable descendant, which may sit in a hidden tab with an empty rect.
   */
  public getToolbarAnchorElement(): HTMLElement | undefined {
    return this.pills.values().next().value ?? this.scroller ?? undefined;
  }

  public save(): TabsData {
    return {
      ...(this.layout === 'side' ? { layout: 'side' as const } : {}),
      ...(this.draft === undefined ? {} : { draft: { ...this.draft } }),
    };
  }

  /** Replaces the data in place: undo and peers turn the strip without a re-render. */
  public setData(data: TabsData): boolean {
    this.draft = layoutDraftOf(data);
    this.layout = layoutOf(data);

    if (this.applyView()) {
      this.sync();
    }

    return true;
  }

  /** The block menu starts with the two views; the current one is checked. */
  public renderSettings(): MenuConfig {
    if (this.readOnly) {
      return [];
    }

    const row = (layout: TabsLayout, icon: string, key: string): PopoverItemParams => ({
      name: `tabs-layout-${layout}`,
      icon,
      title: this.api.i18n.t(key),
      trailingIcon: this.layout === layout ? IconCheck20 : undefined,
      closeOnActivate: true,
      onActivate: (): void => this.setLayout({ layout }),
    });

    return [
      row('top', IconTabs20, 'tools.tabs.layoutTop'),
      row('side', IconTabsSide20, 'tools.tabs.layoutSide'),
    ];
  }

  /**
   * Put the tabs on top or on the side. Saved with the block, so every reader sees it.
   * @param params - the view
   * @param params.layout - 'top' or 'side'
   */
  public setLayout({ layout }: { layout: TabsLayout }): void {
    if (this.readOnly || layout === this.layout || (layout !== 'top' && layout !== 'side')) {
      return;
    }

    this.layout = layout;
    this.turn();
    this.block.dispatchChange();
  }

  /**
   * Called by the database whose row-page layout this block holds. A hidden
   * tab's holder is marked chrome, so find-in-page never reaches it.
   * @param param - every tab to hide; the rest are shown
   * @param param.ids - their block ids
   */
  public hideTabs(param: { ids: string[] }): void {
    this.hiddenTabs.clear();
    param.ids.forEach((id) => this.hiddenTabs.add(id));
    this.markHiddenTabs();
  }

  /** On this block's own child holders (decoration law); inert, as the panels are mutation-free. */
  private markHiddenTabs(): void {
    this.api.blocks.getChildren(this.blockId).forEach((tab) => tab.holder.toggleAttribute(DATA_ATTR.chrome, this.hiddenTabs.has(tab.id)));
  }

  /** The live data, before the next save: a database reads the draft mark from it. */
  public readData(param: { receive: (data: TabsData) => void }): void {
    param.receive(this.save());
  }

  public validate(_data: TabsData): boolean {
    return true;
  }

  public setReadOnly(state: boolean): void {
    this.readOnly = state;
    this.closeMenu();
    this.emojiPicker?.close();
    // Blur commits an open rename before the strip turns read-only.
    this.root?.querySelector<HTMLElement>(`[${TABS_ATTR.renameInput}]`)?.blur();

    const strip = this.root?.querySelector(`[${TABS_ATTR.strip}]`);
    const add = strip?.querySelector(`[${TABS_ATTR.add}]`);

    if (state) {
      // The button may own the visible tooltip; it would outlive the button.
      this.api.tooltip.hide();
      add?.remove();
    } else if (strip !== null && strip !== undefined && (add === null || add === undefined)) {
      strip.appendChild(this.buildAddButton());
    }

    this.stripSignature = '';
    this.sync();
  }

  public removed(): void {
    this.teardown();
  }

  public destroy(): void {
    this.teardown();
  }

  /**
   * Show a tab. Public through the registry: a tab asks for this when
   * find-in-page reveals a match inside it.
   * @param tabId - the tab to open
   */
  public activate(tabId: string): void {
    this.select(tabId, { animate: true, focus: false });
  }

  /**
   * Rebuild the strip from the tab children, then show the open tab.
   * Cheap when nothing changed: pills are rebuilt only when titles, icons or
   * order changed.
   */
  public sync(): void {
    this.markHiddenTabs();
    if (this.scroller === null || this.panels === null || this.renaming) {
      return;
    }

    const tabs = this.tabBlocks();

    if (tabs.length === 0) {
      // Every tab is gone (a peer deleted them): drop pills that point nowhere.
      this.pills.forEach(pill => pill.remove());
      this.pills.clear();
      this.stripSignature = '';

      return;
    }

    const signature = JSON.stringify([this.readOnly, this.view, ...tabs.map(tab => [tab.id, this.tabData(tab)])]);
    const stored = this.activeId();
    const storedShown = stored !== undefined && tabs.some(tab => tab.id === stored);

    if (stored !== undefined && !storedShown) {
      this.removedActive = stored;
    }

    const back = tabs.find(tab => tab.id === this.removedActive)?.id;

    if (back !== undefined) {
      this.removedActive = undefined;
    }

    const activeId = back ?? (storedShown ? stored : tabs[0].id);
    const rebuilt = signature !== this.stripSignature;

    if (rebuilt) {
      this.stripSignature = signature;
      this.buildPills(tabs);
    }

    // Pin the fallback, so reordering never swaps the open tab under the user.
    this.setActiveId(activeId);

    // Most 'block changed' events are typing elsewhere: skip the layout reads.
    if (!rebuilt && activeId === this.appliedActive) {
      return;
    }

    this.applyActive(activeId, { animate: false });
  }

  /**
   * @param params - the tab and its new title; blank leaves it untitled
   * @param params.id - tab id
   * @param params.title - the new title
   */
  public renameTab({ id, title }: { id: string; title: string }): void {
    const trimmed = title.trim();
    const tab = this.tabBlocks().find(block => block.id === id);

    if (this.readOnly || tab === undefined || trimmed === this.tabData(tab).title) {
      return;
    }

    void this.api.blocks.update(id, { title: trimmed });
  }

  /**
   * Delete a tab and its content. Deleting the last tab deletes the whole block.
   * @param params - the tab to delete
   * @param params.id - tab id
   */
  public deleteTab({ id }: { id: string }): void {
    const tabs = this.tabBlocks();
    const index = tabs.findIndex(tab => tab.id === id);

    if (this.readOnly || index < 0) {
      return;
    }

    if (tabs.length === 1) {
      const blockIndex = this.api.blocks.getBlockIndex(this.blockId);

      this.closeMenu();

      if (blockIndex !== undefined) {
        void this.api.blocks.delete(blockIndex);
      }

      return;
    }

    if ((this.activeId() ?? tabs[0].id) === id) {
      const neighbour = tabs[index + 1] ?? tabs[index - 1];

      this.removedActive = id;
      this.setActiveId(neighbour.id);
    }

    const closing = tabs[index].holder;

    this.pendingDeletes.add(id);

    const remove = (): void => {
      this.pendingDeletes.delete(id);

      const flatIndex = this.api.blocks.getBlockIndex(id);

      if (flatIndex !== undefined) {
        // false: the caret stays put, so a keyboard delete keeps focus on the tabs.
        void this.api.blocks.delete(flatIndex, false);
      }
    };
    const pill = this.pills.get(id);

    if (pill === undefined) {
      remove();

      return;
    }

    pill.setAttribute('aria-hidden', 'true');
    this.select(this.activeId() ?? id, { animate: true, focus: false, closing });
    foldPill(pill, remove);
  }

  /**
   * Move a tab, with its content, before another tab or to the end.
   * @param params - the tab and where it goes
   * @param params.id - tab id
   * @param params.before - the tab it lands before; omitted = last
   */
  public moveTab({ id, before }: { id: string; before?: string }): void {
    if (this.readOnly || id === before) {
      return;
    }

    this.api.blocks.moveTo(id, {
      parentId: this.blockId,
      position: before === undefined ? 'end' : { before },
    });
    this.sync();
  }

  /** Append a tab named after its position, open it, and start renaming it. */
  public addTab(): void {
    if (this.readOnly || this.panels === null) {
      return;
    }

    const number = this.tabBlocks().length + 1;
    const title = this.api.i18n.t('tools.tabs.defaultTitle', { number: String(number) });
    const tab = this.api.blocks.insertAt(TAB_TOOL, { title }, { parentId: this.blockId, position: 'end' });

    this.panels.appendChild(tab.holder);
    this.setActiveId(tab.id);
    this.sync();
    this.select(tab.id, { animate: true, focus: false });

    const pill = this.pills.get(tab.id);

    if (pill !== undefined) {
      popInPill(pill);
      pill.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }

    this.startRename(tab.id);
  }

  public static get toolbox(): ToolboxConfig {
    return {
      icon: IconTabs20,
      titleKey: 'tabs',
      searchTerms: ['tabs', 'tab', 'tabbed', 'switch', 'sections'],
      searchTermKeys: ['tabs'],
      section: 'advanced',
      preview: { render: renderTabsPreview, descriptionKey: 'toolbox.preview.tabs' },
    };
  }

  public static get isReadOnlySupported(): boolean {
    return true;
  }

  public static get frameRadius(): string {
    return 'var(--blok-radius-tabs)';
  }

  /** The children ARE the tabs: a user gesture must never adopt another block. */
  public static get ownsChildren(): boolean {
    return true;
  }

  /** Enter inside never unwraps the tabs and strands a line beside the card. */
  public static get keepsChildrenOnEnter(): boolean {
    return true;
  }

  /** Deleting the block deletes every tab and its content. */
  public static get deletesChildren(): boolean {
    return true;
  }

  public static get childTools(): { allow: string[] } {
    return { allow: [TAB_TOOL] };
  }

  private teardown(): void {
    this.api.events.off('block changed', this.queueSync);
    this.roving?.destroy();
    this.roving = null;
    this.detachGestures?.();
    this.detachGestures = null;
    this.panelsObserver?.disconnect();
    this.panelsObserver = null;
    this.stripResizeObserver?.disconnect();
    this.stripResizeObserver = null;
    this.closeMenu();
    this.emojiPicker?.destroy();
    this.emojiPicker = null;
  }

  private tabBlocks(): BlockAPI[] {
    return this.api.blocks.getChildren(this.blockId)
      .filter(child => child.name === TAB_TOOL && !this.pendingDeletes.has(child.id));
  }

  private tabData(tab: BlockAPI): TabData {
    return tabRegistry.tab(tab.holder.querySelector(`[${TABS_ATTR.tab}]`))?.data ?? { title: '' };
  }

  /** The editor this block is mounted in; open tabs are kept per editor. */
  private editor(): Element | null {
    return this.root?.closest(`[${DATA_ATTR.editor}]`) ?? null;
  }

  private activeId(): string | undefined {
    const editor = this.editor();

    return editor === null ? this.localActive : tabRegistry.activeTab(editor, this.blockId) ?? this.localActive;
  }

  private setActiveId(tabId: string): void {
    const editor = this.editor();

    this.localActive = tabId;

    if (editor !== null) {
      tabRegistry.setActiveTab(editor, this.blockId, tabId);
    }
  }

  private readonly queueSync = (): void => {
    if (this.syncQueued) {
      return;
    }

    this.syncQueued = true;
    queueMicrotask(() => {
      this.syncQueued = false;
      this.sync();
    });
  };

  private seedTabs(): void {
    const panels = this.panels;

    if (panels === null || this.api.blocks.getBlockIndex(this.blockId) === undefined) {
      return;
    }

    const seeded = Array.from({ length: SEEDED_TABS }, (_, i) => {
      const title = this.api.i18n.t('tools.tabs.defaultTitle', { number: String(i + 1) });
      const tab = this.api.blocks.insertAt(TAB_TOOL, { title }, { parentId: this.blockId, position: 'end' });

      panels.appendChild(tab.holder);

      return tab;
    });

    this.setActiveId(seeded[0].id);
    this.sync();
  }

  /** Evict non-tab children once Yjs replay settles. See ColumnList. */
  private scheduleRogueEviction(): void {
    if (this.evictionScheduled) {
      return;
    }

    this.evictionScheduled = true;

    const run = (): void => {
      if (this.api.blocks.isSyncingFromYjs) {
        requestAnimationFrame(run);

        return;
      }

      this.evictionScheduled = false;

      // Strays stay in the tabs block's container. Last first: each one lands
      // right after the tabs block, so the reverse keeps their order.
      const tabs = this.api.blocks.getById(this.blockId);
      const parentId = tabs?.parentId ?? null;
      const subtree = (id: string): BlockAPI[] =>
        this.api.blocks.getChildren(id).flatMap(child => [child, ...subtree(child.id)]);

      const evict = (): void => this.api.blocks.getChildren(this.blockId)
        .filter(child => child.name !== TAB_TOOL)
        .reverse()
        .forEach(child => {
          this.api.blocks.setBlockParent(child.id, parentId);

          // A table parent keeps the holders where they are (inside this
          // block's panels) and only adopts the id into the tabs block's cell.
          // A holder inside a moved one rides along, so it is checked late.
          if (tabs !== undefined && tabs !== null) {
            [child, ...subtree(child.id)].reduce<Element>((anchor, member) => {
              if (!tabs.holder.contains(member.holder)) {
                return anchor.contains(member.holder) ? anchor : member.holder;
              }

              anchor.after(member.holder);

              return member.holder;
            }, tabs.holder);
          }
        });

      // A repair of the stored tree, not the user's edit: it is no undo step.
      if (this.api.blocks.transactWithoutCapture !== undefined) {
        this.api.blocks.transactWithoutCapture(evict);
      } else {
        evict();
      }
    };

    requestAnimationFrame(run);
  }

  private buildAddButton(): HTMLElement {
    const add = document.createElement('button');
    const label = this.api.i18n.t('tools.tabs.addTab');

    add.type = 'button';
    add.setAttribute(TABS_ATTR.add, '');
    add.setAttribute('aria-label', label);
    add.innerHTML = IconPlus16;

    const name = document.createElement('span');

    name.setAttribute(TABS_ATTR.addLabel, '');
    name.textContent = label;
    add.appendChild(name);
    add.addEventListener('click', (event) => {
      event.preventDefault();
      this.addTab();
    });
    // Must be added before onHover: on the side the row shows its name, so the hint is held back.
    add.addEventListener('mouseenter', (event) => {
      if (this.view === 'side') {
        event.stopImmediatePropagation();
      }
    });
    this.api.tooltip?.onHover?.(add, label, { placement: 'top' });

    return add;
  }

  private buildPills(tabs: BlockAPI[]): void {
    const scroller = this.scroller;

    if (scroller === null) {
      return;
    }

    // A rebuild replaces the pills; keep keyboard focus on the same tab.
    const focusedId = Array.from(this.pills.entries())
      .find(([, pill]) => pill.contains(document.activeElement))?.[0];

    this.roving?.destroy();
    this.pills.forEach((pill) => {
      this.stripResizeObserver?.unobserve(pill);
      pill.remove();
    });
    this.pills.clear();

    const elements = tabs.map((tab) => {
      const pill = this.buildPill(tab.id, this.tabData(tab));

      scroller.appendChild(pill);
      this.pills.set(tab.id, pill);
      this.stripResizeObserver?.observe(pill);

      return pill;
    });

    this.roving = rovingRadioGroup({
      radios: elements,
      getSelectedIndex: () => elements.findIndex(pill => pill.getAttribute('aria-selected') === 'true'),
      onSelect: (index) => {
        const id = tabs[index]?.id;

        if (id !== undefined) {
          this.select(id, { animate: true, focus: false });
        }
      },
      orientation: this.view === 'side' ? 'vertical' : 'horizontal',
    });
    this.updateOverflow();

    if (focusedId !== undefined) {
      this.pills.get(focusedId)?.focus();
    }
  }

  private buildPill(id: string, data: TabData): HTMLElement {
    const pill = document.createElement('button');

    pill.type = 'button';
    pill.id = `blok-tab-${id}`;
    pill.setAttribute(TABS_ATTR.pill, '');
    pill.setAttribute('role', 'tab');
    pill.setAttribute('aria-controls', `blok-tab-panel-${id}`);
    pill.setAttribute('aria-selected', 'false');
    pill.setAttribute('data-tab-id', id);
    // A block dragged onto the pill drops at the end of this tab (core drag reads it).
    pill.setAttribute(DATA_ATTR.dropInto, id);

    if (!this.readOnly) {
      pill.setAttribute('aria-haspopup', 'menu');
    }

    if (data.icon !== undefined) {
      const icon = document.createElement('span');

      icon.setAttribute(TABS_ATTR.pillIcon, '');
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = data.icon;
      pill.appendChild(icon);
    }

    const label = document.createElement('span');

    label.textContent = data.title === '' ? this.api.i18n.t('tools.tabs.untitled') : data.title;
    // The value feeds the CSS twin that holds the pill at its widest weight.
    label.setAttribute(TABS_ATTR.pillLabel, label.textContent);
    label.setAttribute('dir', 'auto');
    pill.appendChild(label);
    pill.setAttribute('aria-label', label.textContent);

    pill.addEventListener('click', (event) => {
      const isActive = pill.getAttribute('aria-selected') === 'true';

      // The second click of a double-click keeps the menu the first one opened.
      if (event.detail > 1 && pill.getAttribute('aria-expanded') === 'true') {
        return;
      }

      if (isActive && !this.readOnly) {
        this.openMenu(id);

        return;
      }

      this.select(id, { animate: true, focus: false });
    });
    pill.addEventListener('contextmenu', (event) => {
      if (this.readOnly) {
        return;
      }
      event.preventDefault();
      // The editor opens Block Settings on a right-click; the tab menu replaces it here.
      event.stopPropagation();
      this.select(id, { animate: true, focus: false });
      this.openMenu(id);
    });
    pill.addEventListener('keydown', (event) => {
      const opensMenu = event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey);
      if (opensMenu && !this.readOnly) {
        event.preventDefault();
        this.openMenu(id);
      } else if (event.key === 'F2' && !this.readOnly) {
        event.preventDefault();
        this.startRename(id);
      }
    });

    return pill;
  }

  private select(tabId: string, options: { animate: boolean; focus: boolean; closing?: HTMLElement }): void {
    this.setActiveId(tabId);
    this.applyActive(tabId, options);

    if (options.focus) {
      this.pills.get(tabId)?.focus();
    }
  }

  /**
   * @param activeId - the tab to show
   * @param options - animate the switch; `closing` is a tab being deleted,
   *   which tabBlocks() already leaves out, so it is hidden here
   */
  private applyActive(activeId: string, options: { animate: boolean; closing?: HTMLElement }): void {
    const panels = this.panels;

    if (panels === null) {
      return;
    }

    this.appliedActive = activeId;

    const tabs = this.tabBlocks();
    const previousIndex = tabs.findIndex(tab => !tab.holder.classList.contains('hidden'));
    const nextIndex = tabs.findIndex(tab => tab.id === activeId);
    const switching = previousIndex !== nextIndex;

    options.closing?.classList.add('hidden');
    options.closing?.setAttribute('aria-hidden', 'true');

    tabs.forEach((tab) => {
      const isActive = tab.id === activeId;

      tab.holder.classList.toggle('hidden', !isActive);
      tab.holder.setAttribute('aria-hidden', String(!isActive));
    });
    this.pills.forEach((pill, id) => {
      pill.setAttribute('aria-selected', String(id === activeId));
    });
    this.roving?.refresh();

    const pill = this.pills.get(activeId);

    if (pill !== undefined && this.indicator !== null) {
      const box = measurePill(pill, this.axis());

      moveIndicator(this.indicator, options.animate ? this.indicatorBox : null, box, this.updateOverflow, this.axis());
      this.indicatorBox = box;
      this.indicator.toggleAttribute('data-placed', box.width > 0);
    }

    // The content swaps at once; only the tab moves.
    if (options.animate && switching) {
      pill?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
  }

  private readonly onStripResize = (): void => {
    if (this.applyView()) {
      this.sync();

      return;
    }

    this.updateOverflow();
    this.followIndicator(this.appliedActive);
  };

  /** Zero = not laid out yet: trust the saved view. */
  private fitsColumn(): boolean {
    const width = this.root?.clientWidth ?? 0;

    return width === 0 || width >= SIDE_MIN_WIDTH;
  }

  /** Where every moving part stands now: the tabs by id, the add button, the card. */
  private partBoxes(): Map<string, { element: HTMLElement; box: DOMRect }> {
    const add = this.root?.querySelector<HTMLElement>(`[${TABS_ATTR.add}]`);
    const parts: [string, HTMLElement | null | undefined][] = [
      ...Array.from(this.pills.entries()),
      ['add', add],
      ['panels', this.panels],
    ];

    return new Map(parts.flatMap(([key, element]) =>
      element === null || element === undefined ? [] : [[key, { element, box: element.getBoundingClientRect() }] as const]));
  }

  /** Turn the strip to the saved view; every part flies from where it stood. */
  private turn(): void {
    const before = this.partBoxes();
    const strip = this.scroller?.parentElement;

    // A lifted strip is put down first: the new places are read without its offset.
    this.scroller?.style.removeProperty('transform');
    strip?.removeAttribute('data-lifted');

    if (!this.applyView()) {
      return;
    }

    this.sync();

    const tabOrder = Array.from(this.pills.keys());

    this.partBoxes().forEach(({ element }, key) => {
      const from = before.get(key)?.box;

      if (from !== undefined) {
        flyFrom(element, from, Math.max(tabOrder.indexOf(key), 0));
      }
    });

    if (this.indicator !== null) {
      revealIndicator(this.indicator);
    }
  }

  private axis(): StripAxis {
    return this.view === 'side' ? 'block' : 'inline';
  }

  /**
   * Turn the strip to the saved view, or to the top in a block too narrow for a column.
   * The marks sit on the strip and the panels, both mutation-free: on the root
   * they would count as a content edit.
   * @returns true when the view on screen changed
   */
  private applyView(): boolean {
    const strip = this.scroller?.parentElement;
    const view: TabsLayout = this.layout === 'side' && this.fitsColumn() ? 'side' : 'top';
    const changed = view !== this.view;

    this.view = view;
    strip?.toggleAttribute(TABS_ATTR.side, view === 'side');
    strip?.toggleAttribute(TABS_ATTR.liftable, !this.readOnly && this.fitsColumn());
    this.panels?.toggleAttribute(TABS_ATTR.side, view === 'side');
    this.scroller?.setAttribute('aria-orientation', view === 'side' ? 'vertical' : 'horizontal');

    return changed;
  }

  private readonly updateOverflow = (): void => {
    const scroller = this.scroller;

    if (scroller === null) {
      return;
    }

    // A column shows every tab: nothing hides behind a fade.
    const max = this.view === 'side' ? 0 : scroller.scrollWidth - scroller.clientWidth;

    // Fractional tab widths round to a 1px scroll range. The rename caret then
    // scrolls it, and every tab jumps a pixel.
    if (max <= 1 && scroller.scrollLeft !== 0) {
      scroller.scrollLeft = 0;
    }

    const fromStart = Math.abs(scroller.scrollLeft);

    scroller.toggleAttribute('data-overflow-start', fromStart > 1);
    scroller.toggleAttribute('data-overflow-end', max - fromStart > 1);
  };

  private openMenu(id: string): void {
    const pill = this.pills.get(id);

    if (pill === undefined) {
      return;
    }

    this.closeMenu();

    const t = (key: string): string => this.api.i18n.t(key);
    const items = [
      {
        icon: IconPencil20,
        name: 'tabs-rename',
        title: t('tools.tabs.rename'),
        closeOnActivate: true,
        onActivate: () => this.startRename(id),
      },
      {
        icon: IconEmojiSmile20,
        name: 'tabs-edit-icon',
        title: t('tools.tabs.editIcon'),
        closeOnActivate: true,
        onActivate: () => this.openIconPicker(id),
      },
      { type: PopoverItemType.Separator as const },
      {
        icon: IconTrash20,
        name: 'tabs-delete',
        title: t('tools.tabs.delete'),
        isDestructive: true,
        closeOnActivate: true,
        onActivate: () => this.deleteTab({ id }),
      },
    ];

    const menu = popoverOrSheet({
      trigger: pill,
      offset: 4,
      width: menuWidthPx('tabs-tab-menu', this.api.i18n.getLocale?.()),
      autoFocusFirstItem: false,
      messages: { actions: t('tools.tabs.tabOptions') },
      items,
    }, { close: t('find.close'), back: t('a11y.back') });

    menu.getElement().setAttribute('data-blok-popover-dense', '');

    pill.setAttribute('aria-expanded', 'true');
    menu.on(PopoverEvent.Closed, () => {
      pill.removeAttribute('aria-expanded');

      if (this.menu === menu) {
        this.menu = null;
        menu.destroy();
      }
    });
    this.menu = menu;
    menu.show();
  }

  private closeMenu(): void {
    const menu = this.menu;

    this.menu = null;
    menu?.destroy();
  }

  private startRename(id: string): void {
    const pill = this.pills.get(id);
    const label = pill?.querySelector<HTMLElement>(`[${TABS_ATTR.pillLabel}]`);

    if (this.readOnly || pill === undefined || label === null || label === undefined) {
      return;
    }

    const tab = this.tabBlocks().find(block => block.id === id);
    const current = tab === undefined ? '' : this.tabData(tab).title;

    // A double-click on the open tab clicked it first, which opened its menu.
    this.closeMenu();
    this.renaming = true;
    pill.setAttribute('data-renaming', '');
    const untitled = this.api.i18n.t('tools.tabs.untitled');
    const removal = { armed: false };

    startInlineRename({
      target: label,
      currentValue: current,
      label: this.api.i18n.t('tools.tabs.titleLabel'),
      allowEmpty: true,
      configureInput: (input) => {
        input.setAttribute(TABS_ATTR.renameInput, '');
        input.setAttribute('dir', 'auto');
        input.setAttribute('placeholder', untitled);

        const fitSize = (): void => {
          input.setAttribute('size', String((input.value === '' ? untitled : input.value).length));
        };

        fitSize();
        input.addEventListener('input', () => {
          fitSize();
          this.followIndicator(id);
        });
        input.addEventListener('keydown', (event) => {
          event.stopPropagation();

          // A held key that just emptied the name must not go on to delete the tab.
          const removes = (event.key === 'Backspace' || event.key === 'Delete') && !event.repeat;

          // Only a tab with no blocks: the key must never throw content away.
          if (removes && input.value === '' && this.api.blocks.getChildren(id).length === 0) {
            event.preventDefault();
            removal.armed = true;
            // The blur commits, and onCommit deletes instead of renaming.
            input.blur();
          }
        });
        queueMicrotask(() => {
          input.focus();
          input.select();
        });
      },
      buildRestored: (value) => {
        const restored = document.createElement('span');

        restored.textContent = value === '' ? untitled : value;
        restored.setAttribute(TABS_ATTR.pillLabel, restored.textContent);
        restored.setAttribute('dir', 'auto');

        return restored;
      },
      onCommit: (value) => {
        this.endRename(pill);

        if (removal.armed) {
          this.deleteTab({ id });
          this.pills.get(this.activeId() ?? '')?.focus();
          recordActionKey();

          return;
        }

        this.renameTab({ id, title: value });
      },
      onCancel: () => this.endRename(pill),
    });
  }

  private endRename(pill: HTMLElement): void {
    this.renaming = false;
    pill.removeAttribute('data-renaming');
    this.stripSignature = '';
    queueMicrotask(() => this.sync());
  }

  /** Keep the indicator hugging the open pill when its width changes. */
  private followIndicator(id: string): void {
    const pill = this.pills.get(id);

    if (pill === undefined || this.indicator === null || pill.getAttribute('aria-selected') !== 'true') {
      return;
    }

    const box = measurePill(pill, this.axis());

    moveIndicator(this.indicator, null, box, undefined, this.axis());
    this.indicatorBox = box;
    this.indicator.toggleAttribute('data-placed', box.width > 0);
  }

  private openIconPicker(id: string): void {
    const pill = this.pills.get(id);

    if (pill === undefined || this.readOnly) {
      return;
    }

    const handlers = {
      onSelect: (native: string): void => {
        void this.api.blocks.update(id, { icon: native });
      },
      onRemove: (): void => {
        void this.api.blocks.update(id, { icon: '' });
      },
    };

    this.emojiPicker ??= new LateEmojiPicker({ i18n: this.api.i18n, locale: this.api.i18n.getLocale() });
    const current = pill.querySelector(`[${TABS_ATTR.pillIcon}]`)?.textContent ?? '';

    this.emojiPicker.open(pill, undefined, { ...handlers, current });
  }
}

export type { TabsData, TabsLayout };
