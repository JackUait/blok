import { IconBolt20, IconCalendar20, IconChevronUpDown20, IconCopy20, IconCross20, IconDatabase20, IconDotsHorizontal20, IconEyeSlash20, IconFilter20, IconGallery20, IconLink20, IconListBulleted20, IconLock20, IconPaintRoller20, IconPlus20, IconPreview20, IconReplace20, IconSort20, IconTable20, IconTrash20, IconWand20, IconArrowDiagonal16, IconCheck16, IconTrash16, IconChevronDown16, IconChevronRight16, IconEyeSlash16, IconFilter16, IconPin16, IconPinFilled16, IconPreview16 } from '../../components/icons';
import type { I18n } from '../../../types';
import { onHover } from '../../components/utils/tooltip';
import { isKeyboardModality } from '../../components/utils/input-modality';
import {
  DatabasePanel,
  panelCloseButton,
  panelInput,
  panelLabel,
  panelReorderList,
  panelRow,
  panelSeparator,
  panelSwitch,
  panelText,
} from './database-panel';
import type { PanelPage } from './database-panel';
import { editorLocale } from './cells/date-format';
import { newViewPage } from './database-linked-picker';
import { propertyGlyph, propertyGlyph16 } from './database-property-types';
import {
  FILTERABLE_TYPES,
  WITHIN_OPERATORS,
  defaultFilterFor,
  filterPillLabel,
  filterPillParts,
  filterValueText,
  longDay,
  isQuantifiedNumber,
  isQuantifiedText,
  joinOperator,
  keepLead,
  menuOperatorOf,
  colorRuleOperatorChoices,
  operatorChoicesFor,
  operatorLabelKey,
  operatorNeedsValue,
  quantifierChoices,
  relativeValueLabelKey,
  splitOperator,
  sortDirectionLabelKey,
  withinLabelKey,
} from './database-filter-labels';
import {
  MAX_FILTER_DEPTH,
  addFilterGroup,
  addFilterRule,
  canGroupFilterNode,
  countFilterRules,
  duplicateFilterNode,
  emptyFilterTree,
  filterGroupDepth,
  groupFilterNode,
  isFilterGroup,
  removeFilterNode,
  setFilterConjunction,
  unwrapFilterGroup,
  updateFilterRule,
  withEntryIds,
} from './filter-tree';
import { DEFAULT_RANGE, GROUPABLE_TYPES, defaultGroupSort, groupByChange, rangeOf, subGroupByChange } from './group-keys';
import { RELATIVE_DATE_UNITS, RELATIVE_DATE_VALUES, formatRelativeSpan, parseRelativeSpan } from './relative-dates';
import { ME_FILTER_VALUE, THIS_PAGE_FILTER_VALUE } from './database-query';
import { COLOR_RULE_LAYOUTS, COLOR_RULE_TYPES, MATCH_OPTION_COLOR, MATCH_OPTION_TYPES, isGroupHidden, isGroupPinned, withGroupFlags } from './view-data';
import {
  LOAD_LIMITS,
  resolveCardLayout,
  resolveLoadLimit,
  defaultOpenPagesIn,
  resolveOpenPagesIn,
  resolveShowVerticalLines,
  resolveViewProperties,
  resolveWrapCells,
  withPropertyOrder,
  withPropertyVisibility,
} from './view-settings';
import type { ViewChanges } from './database-model';
import type {
  ColorRule,
  DatabaseViewConfig,
  DependencySettings,
  FilterConfig,
  FilterGroup,
  FilterRule,
  GroupSettings,
  GroupSort,
  OpenPagesIn,
  PersonalViewPatch,
  PropertyDefinition,
  PropertyType,
  SortConfig,
  SubItemsDisplay,
  SubItemsFilter,
  ViewType,
} from './types';
import { nanoid } from 'nanoid';
import { menuWidth } from '../../components/utils/popover/menu-width';
import { CARD_LAYOUTS, resolveSubItemsDisplay, resolveSubItemsFilter } from './sub-items';
import type { PopoverItemParams } from '@/types/utils/popover/popover-item';
import { automationListPage } from './database-automations-panel';
import { PROPERTY_FLYOUT_WIDTH, openFlyout, openSortDirectionFlyout, openSortPropertyFlyout, sortChevron } from './database-sort-flyouts';
import { OPERATOR_FLYOUT_WIDTH, dateRuleControls, filterChip, openFilterChip, openRuleValueFlyout, operatorPick, optionPill } from './database-filter-chip';
import { VIEW_ICONS } from './database-tab-bar';
import type { AutomationSettings } from './database-automations-panel';
import { offersAutofill } from './property-values';
import { isNumberListRollup } from '../../shared/database/value-helpers';
import { createOptionPill } from './cells/display';
import { MAP_HEIGHTS, resolveMapBy, resolveMapHeight } from './database-map-view';

export interface ViewGroupEntry {
  key: string;
  label: string;
  count: number;
  /** The group's option pill, as its column header draws it. Absent: the plain name. */
  pill?: () => HTMLElement;
}

/** What the panels ask of the database tool. */
/** `typing`: a keystroke in a filter's value field, joining the open typing run in undo. */
export interface PersonalWriteOptions {
  typing?: boolean;
}

export interface ViewSettingsContext {
  /** `getLocale` dates the filter chips in the editor's language. */
  i18n: Pick<I18n, 't'> & Partial<Pick<I18n, 'getLocale'>>;
  /** The view as this person sees it: the saved view plus their unsaved filters and sorts. */
  view: () => DatabaseViewConfig;
  /** Localized schema. */
  schema: () => PropertyDefinition[];
  /** A property's saved type: `schema` shows a formula or rollup as its result type. */
  storedType?: (propertyId: string) => PropertyType | undefined;
  locked: () => boolean;
  /** Layouts Blok renders. */
  layouts: readonly ViewType[];
  canDeleteView: () => boolean;
  /** A shared, undoable write to the saved view. Ignored while locked. */
  updateView: (changes: ViewChanges) => void;
  /** A personal, unsaved filter or sort edit (D4). */
  updatePersonal: (patch: PersonalViewPatch, options?: PersonalWriteOptions) => void;
  setLayout: (type: ViewType) => void;
  setLocked: (locked: boolean) => void;
  /** A linked view: its lock reads "Lock views" (research 20 §2b). */
  linked?: () => boolean;
  /** The block's "Show data source titles", as the tab menu toggles it (research/30 §B17). Without it a database with its own rows has no such row. */
  dataSourceTitles?: { shown: () => boolean; toggle: () => void; views?: () => number };
  duplicateView: () => void;
  deleteView: () => void;
  copyViewLink: () => void;
  /** The host's "Manage in Calendar" (`config.calendar`). Without it there is no such row. */
  manageInCalendar?: { label: string; onClick: () => void };
  /** The groups of the view's grouping (`sub` for the board's sub-grouping). */
  groups: (sub: boolean) => ViewGroupEntry[];
  /**
   * Moves a group of the view's grouping as a board column drop does: `afterKey` and `beforeKey` are its new
   * neighbours. `enabled` is false where a drop would not show (a sorted grouping, no option groups).
   */
  moveGroup?: { enabled: () => boolean; move: (key: string, beforeKey: string | null, afterKey: string | null) => void };
  /** People the host lists, for person filters. */
  people?: () => Array<{ id: string; name: string }>;
  /** Rows a relation can point at, for relation filters. */
  relatedRows?: (property: PropertyDefinition) => Array<{ id: string; title: string }>;
  /** The database whose row page shows this view, or null: a relation to it can name "This page". */
  thisPageDatabase?: () => string | null;
  /**
   * The active layout's own rows (gallery, calendar), as menu items. A row
   * with children becomes a page of choices; one without becomes a switch.
   * Each item needs a `name`: it is the row's test id.
   */
  layoutItems?: () => PopoverItemParams[];
  /** Database settings: sub-items and dependencies. Without it, neither row shows. */
  structure?: StructureSettings;
  /** One-shot tool actions on the root page (CSV export and import, saving a chart). */
  actions?: () => ViewSettingsAction[];
  /** "Customize page layout": the last row of More settings (research/09 §1). */
  customizeLayout?: () => ViewSettingsAction | undefined;
  automations?: AutomationSettings;
  /** The host gave `config.ai.autofill`. Without it there is no AI Autofill row. */
  autofill?: AutofillPanelSettings;
  /** "Edit properties" (research/26 §1a). Without it there is no such row. */
  editProperties?: EditPropertiesSettings;
  /** "Undo … database" on a Tasks or Skills database, "Turn into" on any other (research/33 §3.10). */
  starterRow?: () => StarterRow | undefined;
  /** The database's data sources. With only one, the Source row is greyed (research/09 §1). */
  dataSources?: DataSourceSettings;
}

export type StarterRow =
  | { kind: 'undo'; label: string; onClick: () => void }
  | { kind: 'turnInto'; label: string; choices: Array<{ label: string; testId: string }> };

export interface DataSourceChoice {
  id: string;
  /** Empty when untitled. */
  title: string;
  /** False when a second source cannot draw this view's layout (a dashboard). */
  fits: boolean;
  /** Another database: the page it sits on. */
  parent?: string;
}

/** View settings "Source" (research/23 §10, 125-source-menu.png). */
export interface DataSourceSettings {
  /** The database's own data first, then its second sources. */
  list: () => DataSourceChoice[];
  /** The id of the source the view shows. */
  current: () => string;
  pick: (id: string) => void;
  /** Other databases of the document, under "Existing data sources". They do not make Source active. */
  existing?: () => DataSourceChoice[];
  /** "Manage data sources" (notion-motion.md Round 38 §4). Without it there is no such row. */
  manage?: ManageDataSources;
}

export interface ManageDataSources {
  /** How many of this block's views show the source. */
  viewCount: (id: string) => number;
  /** Other databases a view of this block shows, under "Linked". */
  linked: () => DataSourceChoice[];
  /** "New data source", as the view menu runs it. The panel is closed first. */
  add: () => void;
  /** A new Table view of that database, selected. Returns what the "New view" page lists, or undefined when refused. */
  link: (id: string) => LinkedSourceViews | undefined;
  /** Removes every view that shows that database, in one undo step. */
  unlink: (id: string) => void;
  /** Opens that database's own page. The panel is closed first. */
  open: (id: string) => void;
  /** `name` is what the row shows: the screen reader hears "<name> ID copied". */
  copyId: (id: string, name: string) => void;
}

/** The "New view" page after a link: the database's views, which the new view may copy. */
export interface LinkedSourceViews {
  views: DatabaseViewConfig[];
  copy: (view: DatabaseViewConfig) => void;
}

export interface AutofillPanelSettings {
  /** The saved schema, localized: a formula's value type must not make it look autofillable. */
  properties: () => PropertyDefinition[];
  writable: () => boolean;
  /** Opens the property's AI Autofill setup. The panel is closed first. */
  open: (propertyId: string) => void;
}

export interface EditPropertiesSettings {
  /** The saved schema, localized, in its order. */
  properties: () => PropertyDefinition[];
  writable: () => boolean;
  /** Opens the property's Edit property panel. The panel is closed first. */
  edit: (propertyId: string) => void;
  /** Opens the new property's name and type picker. The panel is closed first. */
  add: () => void;
}

/** Database-level sub-item and dependency settings (research/05 §11). */
export interface StructureSettings {
  subItems: () => boolean;
  setSubItems: (on: boolean) => void;
  /** The "Blocked by" settings, or undefined while dependencies are off. */
  dependencies: () => DependencySettings | undefined;
  setDependencies: (on: boolean) => void;
  updateDependency: (patch: Partial<DependencySettings>) => void;
}

export interface ViewSettingsAction {
  testId: string;
  label: string;
  icon: string;
  disabled?: boolean;
  onClick?: () => void;
  /** Opens a page instead of acting, and keeps the panel open. */
  page?: () => PanelPage;
  /** Listed under More settings instead of the root (CSV export, import, merge). */
  moreSettings?: boolean;
}

interface LayoutItem {
  name: string;
  title: string;
  description?: string;
  active: boolean;
  activate?: () => void;
  children?: LayoutItem[];
}

/** Reads the parts of a menu item the panel draws. Separators and unnamed items are skipped. */
const readLayoutItems = (items: PopoverItemParams[]): LayoutItem[] => items.flatMap((item): LayoutItem[] => {
  const record = item as {
    name?: string;
    title?: string;
    description?: string;
    isActive?: boolean | (() => boolean);
    onActivate?: (self: PopoverItemParams) => void;
    children?: { items?: PopoverItemParams[] };
  };

  if (typeof record.name !== 'string' || typeof record.title !== 'string') {
    return [];
  }
  const onActivate = record.onActivate;

  return [{
    name: record.name,
    title: record.title,
    ...(record.description !== undefined ? { description: record.description } : {}),
    active: typeof record.isActive === 'function' ? record.isActive() : record.isActive === true,
    ...(onActivate !== undefined ? { activate: () => onActivate(item) } : {}),
    ...(record.children?.items !== undefined ? { children: readLayoutItems(record.children.items) } : {}),
  }];
});

/** 11-notion-layout.png: the Layout page's tile order. Layouts it does not show go last. */
/** Notion's measured glide of a dropped colour-rule card into its slot. */
const COLOR_RULE_SETTLE_MS = 158;

const LAYOUT_TILE_ORDER: readonly ViewType[] = ['table', 'board', 'timeline', 'calendar', 'list', 'gallery', 'chart', 'feed', 'map', 'dashboard'];

/** "Shown in <layout>" (research/35:197; "Shown in table", 12-notion-propvis.png). Other layouts read "Properties". */
const SHOWN_IN_KEYS: Partial<Record<ViewType, string>> = {
  table: 'settingsShownInTable',
  board: 'settingsShownInBoard',
  list: 'settingsShownInList',
  gallery: 'settingsShownInGallery',
  calendar: 'settingsShownInCalendar',
  timeline: 'settingsShownInTimeline',
  feed: 'settingsShownInFeed',
};

/** notion-motion.md Round 35 §1 (r35-propvis.raw): "Hidden in table" under the shown list. Other layouts read "Hidden properties". */
const HIDDEN_IN_KEYS: Partial<Record<ViewType, string>> = {
  table: 'settingsHiddenInTable',
  board: 'settingsHiddenInBoard',
  list: 'settingsHiddenInList',
  gallery: 'settingsHiddenInGallery',
  calendar: 'settingsHiddenInCalendar',
  timeline: 'settingsHiddenInTimeline',
  feed: 'settingsHiddenInFeed',
};

const DATE_LIKE_TYPES: readonly PropertyType[] = ['date', 'createdTime', 'lastEditedTime'];
/** notion-motion.md Round 75 §2, Round 76 §4: types whose new colour rule leaves nothing focused. */
const BLUR_AFTER_NEW_COLOR_RULE: ReadonlySet<PropertyType> = new Set<PropertyType>(['text', 'number', 'select', 'date', 'status', 'multiSelect', 'checkbox']);

/** A picker's search text, kept across page redraws. */
interface QueryState {
  get: () => string;
  set: (value: string) => void;
}

const queryState = (): QueryState => {
  const box = { value: '' };

  return {
    get: () => box.value,
    set: (value) => {
      box.value = value;
    },
  };
};

/** The option colors Notion offers (research/08). */
const COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;


/** findings V12: Notion shows no value on an empty Filter, Sort, Group or Conditional color. */
const countValue = (count: number): { value?: string } => (count === 0 ? {} : { value: String(count) });
const nameValue = (property: PropertyDefinition | undefined): { value?: string } => (property === undefined ? {} : { value: property.name });
/** notion-motion.md Round 17 §5: one sort reads as its property's name. Two or more keep the count (Notion's is unread). */
const sortValue = (sorts: SortConfig[], schema: PropertyDefinition[]): { value?: string } => {
  const property = sorts.length === 1 ? schema.find((p) => p.id === sorts[0]?.propertyId) : undefined;

  return property === undefined ? countValue(sorts.length) : nameValue(property);
};

/**
 * notion-motion.md Round 18 §2: one filter reads as its property's name; two or more give the count.
 * Round 19 §1 (r19-settings.raw): an advanced filter counts once, however many rules it holds.
 */
const filterValue = (view: DatabaseViewConfig, schema: PropertyDefinition[]): { value?: string } => {
  const advanced = countFilterRules(view.filterTree) > 0 ? 1 : 0;
  const property = view.filters.length === 1 && advanced === 0 ? schema.find((p) => p.id === view.filters[0]?.propertyId) : undefined;

  return property === undefined ? countValue(view.filters.length + advanced) : nameValue(property);
};

const capital = (word: string): string => `${word.charAt(0).toUpperCase()}${word.slice(1)}`;

/** Whether `query`'s letters appear in `text` in order: Notion's "te" finds "Multi-select" (notion-motion.md Round 36 §1). */
const inSequence = (text: string, query: string): boolean =>
  [...query].reduce((at, letter) => (at === -1 ? -1 : text.indexOf(letter, at) + 1 || -1), 0) !== -1;

/** Builds the pages. One instance per open panel; every page reads `ctx` afresh on refresh. */
export class ViewSettingsPages {
  private readonly ctx: ViewSettingsContext;

  /** The New view page's name field: what is typed, and the name last saved from it. */
  private newName: { viewId: string; typed: string; saved: string } | undefined;

  constructor(ctx: ViewSettingsContext) {
    this.ctx = ctx;
  }

  /** notion-motion.md Round 32 §3: a database with its own rows lists "Show data source titles" first. */
  private ownSourceTitle(): HTMLButtonElement[] {
    const titles = this.ctx.dataSourceTitles;
    // Round 97 (notes), Round 98 §1 #4: linked or source, the label reads "title" with one view, "titles" with several.
    const singular = (titles?.views?.() ?? 1) < 2;

    return titles === undefined ? [] : [panelSwitch({
      label: this.t(singular ? 'settingsShowDataSourceTitle' : 'showDataSourceTitles'),
      testId: 'database-settings-data-source-title',
      checked: titles.shown(),
      disabled: !this.shared,
      onToggle: () => titles.toggle(),
    })];
  }

  private t(key: string, vars?: Record<string, string | number>): string {
    return this.ctx.i18n.t(`tools.database.${key}`, vars);
  }

  private personName(id: string): string | undefined {
    return this.ctx.people?.().find((person) => person.id === id)?.name;
  }

  private property(id: string | undefined): PropertyDefinition | undefined {
    return this.ctx.schema().find((p) => p.id === id);
  }

  private get shared(): boolean {
    return !this.ctx.locked();
  }

  // ─── Root ───

  root(): PanelPage {
    return {
      title: this.t('settingsTitle'),
      name: 'root',
      menu: 'db-view-settings',
      headerAction: (panel) => panelCloseButton(panel, this.t('close')),
      titleIsLabel: true,
      build: (panel) => {
        const view = this.ctx.view();
        const group = this.property(view.groupBy);
        const isMap = view.type === 'map';
        const nameRow = this.viewNameRow();
        const layoutRow = panelRow({
          label: this.t('settingsLayout'),
          testId: 'database-settings-layout',
            icon: VIEW_ICONS[view.type] ?? IconTable20,
          value: this.t(`viewType${capital(view.type)}`),
          opensPage: true,
          onClick: () => panel.push(this.layout()),
        });
        const filterRow = panelRow({
          label: this.t('settingsFilter'),
          testId: 'database-settings-filter',
            icon: IconFilter20,
          ...filterValue(view, this.ctx.schema()),
          opensPage: true,
          onClick: () => panel.push(this.filters()),
        });
        const isDashboard = view.type === 'dashboard';
        // A map has no Sort, Group or Property visibility (research/20 §1f).
        // A dashboard has none of the row settings (notion-motion Round 15 A): its widgets carry them.
        const mapRows = (): HTMLElement[] => [
          nameRow,
          layoutRow,
          panelLabel(this.t('settingsStyle')),
          panelRow({
            label: this.t('chartHeight'),
            testId: 'database-settings-map-height',
            icon: IconChevronUpDown20,
            value: this.t(`chartHeight${capital(resolveMapHeight(view))}`),
            opensPage: true,
            onClick: () => panel.push(this.mapHeight()),
          }),
          filterRow,
        ];
        const listRows = (): HTMLElement[] => [
          nameRow,
          layoutRow,
          panelRow({
            label: this.t('settingsPropertyVisibility'),
            testId: 'database-settings-properties',
            icon: IconPreview20,
            value: String(this.listedProperties().filter((p) => p.visible).length),
            opensPage: true,
            onClick: () => panel.push(this.properties()),
          }),
          filterRow,
          panelRow({
            label: this.t('settingsSort'),
            testId: 'database-settings-sort',
            icon: IconSort20,
            ...sortValue(view.sorts, this.ctx.schema()),
            opensPage: true,
            onClick: () => panel.push(this.sorts()),
          }),
          panelRow({
            label: this.t('settingsGroup'),
            testId: 'database-settings-group',
            icon: IconGallery20,
            ...nameValue(group),
            opensPage: true,
            onClick: () => panel.push(this.group(false)),
          }),
        ];
        const layoutRows = isMap ? mapRows() : listRows();
        const rows: HTMLElement[] = isDashboard ? [nameRow, layoutRow] : layoutRows;

        if (view.type === 'board') {
          rows.push(panelRow({
            label: this.t('settingsSubGroup'),
            testId: 'database-settings-subgroup',
            icon: IconGallery20,
            ...nameValue(this.property(view.subGroupBy)),
            opensPage: true,
            onClick: () => panel.push(this.group(true)),
          }));
        }
        if (COLOR_RULE_LAYOUTS.includes(view.type) && !isDashboard) {
          rows.push(panelRow({
            label: this.t('settingsConditionalColor'),
            testId: 'database-settings-color',
            icon: IconPaintRoller20,
            ...countValue(view.colorRules?.length ?? 0),
            opensPage: true,
            onClick: (event) => {
              panel.push(this.colors());
              // notion-motion.md Round 95 §1 #7: a click on the empty page leaves the focus on the page; Enter keeps it in.
              if (event.detail > 0 && (view.colorRules?.length ?? 0) === 0 && document.activeElement instanceof HTMLElement) document.activeElement.blur();
            },
          }));
        }
        rows.push(
          panelRow({ label: this.t('settingsCopyLink'), testId: 'database-settings-copy-link', icon: IconLink20, onClick: () => this.ctx.copyViewLink() }),
          ...this.loneViewDuplicate(panel),
          // Actions Notion has no row for (saving a chart) sit under Copy link.
          ...this.actionRows(panel, (this.ctx.actions?.() ?? []).filter((action) => action.moreSettings !== true))
        );
        const sourceGroupAt = rows.length;

        rows.push(...this.sourceRow(panel));
        const editProperties = this.ctx.editProperties;

        // research/28 L131: a map's settings have no Edit properties row.
        if (editProperties !== undefined && !isMap && !isDashboard) {
          rows.push(panelRow({
            label: this.t('settingsEditProperties'),
            testId: 'database-settings-edit-properties',
            icon: IconListBulleted20,
            opensPage: true,
            disabled: !editProperties.writable(),
            onClick: () => {
              if (editProperties.writable()) panel.push(this.editPropertiesPage(editProperties));
            },
          }));
        }
        const automations = this.ctx.automations;

        if (automations !== undefined) {
          const control = panelRow({
            label: this.t('automationTitle'),
            testId: 'database-settings-automations',
            icon: IconBolt20,
            opensPage: true,
            disabled: !automations.writable(),
            onClick: () => {
              if (control.isConnected && automations.writable()) panel.push(automationListPage(automations, this.ctx.i18n));
            },
          });

          rows.push(control);
        }
        const autofill = this.ctx.autofill;

        if (autofill !== undefined) {
          rows.push(panelRow({
            label: this.t('aiAutofill'),
            testId: 'database-settings-autofill',
            icon: IconWand20,
            ...countValue(autofill.properties().filter((p) => p.autofill !== undefined).length),
            opensPage: true,
            disabled: !autofill.writable(),
            onClick: () => {
              if (autofill.writable()) panel.push(this.autofillList(autofill));
            },
          }));
        }
        const starterRow = this.ctx.starterRow?.();

        if (starterRow?.kind === 'undo') {
          rows.push(panelRow({
            label: starterRow.label,
            testId: 'database-settings-undo-starter',
            icon: IconReplace20,
            disabled: !this.shared,
            onClick: () => {
              panel.close();
              starterRow.onClick();
            },
          }));
        }
        if (starterRow?.kind === 'turnInto') {
          rows.push(panelRow({
            label: starterRow.label,
            testId: 'database-settings-turn-into',
            icon: IconReplace20,
            opensPage: true,
            disabled: !this.shared,
            onClick: () => panel.push(this.turnInto(starterRow)),
          }));
        }
        if (this.ctx.structure !== undefined || this.ctx.customizeLayout?.() !== undefined || this.moreActions().length > 0) {
          rows.push(panelRow({
            label: this.t('settingsMoreSettings'),
            testId: 'database-settings-more',
            icon: IconDotsHorizontal20,
            opensPage: true,
            onClick: () => panel.push(this.moreSettings()),
          }));
        }
        // research/09 §1: Source, Automations, AI Autofill and More settings sit under "Data source settings".
        if (rows.length > sourceGroupAt) rows.splice(sourceGroupAt, 0, panelSeparator(), panelLabel(this.t('settingsDataSourceSettings')));
        const manageInCalendar = this.ctx.manageInCalendar;

        const sources = this.ctx.dataSources;
        const manage = sources?.manage;

        rows.push(
          panelSeparator(),
          // r10-vs-root-r10.raw: Manage data sources sits right above Lock database.
          ...(sources === undefined || manage === undefined ? [] : [panelRow({
            label: this.t('settingsManageSources'),
            testId: 'database-settings-manage-sources',
            icon: IconDatabase20,
            opensPage: true,
            onClick: () => panel.push(this.manageSources(sources, manage)),
          })]),
          panelSwitch({
            label: this.t(this.ctx.linked?.() === true ? 'settingsLockViews' : 'settingsLockDatabase'),
            testId: 'database-settings-lock',
            icon: IconLock20,
            checked: this.ctx.locked(),
            onToggle: (next) => {
              this.ctx.setLocked(next);
              panel.refresh();
            },
          }),
          ...(manageInCalendar === undefined ? [] : [panelRow({
            label: manageInCalendar.label,
            testId: 'database-settings-manage-calendar',
            icon: IconCalendar20,
            external: true,
            onClick: () => {
              panel.close();
              manageInCalendar.onClick();
            },
          })])
        );

        return rows;
      },
    };
  }

  /**
   * findings V10: the layout glyph and a "View name" field. It commits on
   * Enter or blur, trimmed, and a blank name keeps the old one, as the tab's
   * inline rename does. Notion's icon picker and description need saved
   * fields a view does not have, so the glyph is not a button.
   */
  private viewNameRow(isNew = false): HTMLElement {
    const draft = isNew ? this.newName : undefined;
    const view = this.ctx.view();
    const row = document.createElement('div');
    const icon = document.createElement('span');
    const input = panelInput({
      value: draft === undefined ? view.name : draft.typed,
      placeholder: this.t('layoutViewName'),
      label: this.t('layoutViewName'),
      testId: 'database-settings-view-name',
      onInput: (value) => {
        if (draft !== undefined) draft.typed = value;
      },
    });
    const commit = (): void => {
      if (draft !== undefined) {
        this.commitNewName();
        input.value = draft.typed;

        return;
      }
      const name = input.value.trim();
      const current = this.ctx.view().name;

      if (name === '') {
        input.value = current;

        return;
      }
      if (name !== current) this.ctx.updateView({ name });
    };

    row.setAttribute('data-blok-database-view-name-row', '');
    icon.setAttribute('data-blok-database-view-name-icon', '');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = VIEW_ICONS[view.type] ?? IconTable20;
    input.disabled = !this.shared;
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      commit();
    });
    // A press inside the panel that blurs the field waits for the press to
    // end: the redraw a rename makes would swallow that row's click.
    const pressed = { now: false };
    const onPress = (): void => {
      pressed.now = true;
    };
    const panelOf = (): HTMLElement | null => input.closest('[data-blok-database-panel]');

    input.addEventListener('focus', () => panelOf()?.addEventListener('pointerdown', onPress, true));
    input.addEventListener('blur', () => {
      panelOf()?.removeEventListener('pointerdown', onPress, true);
      if (!pressed.now) {
        commit();

        return;
      }
      pressed.now = false;
      document.addEventListener('pointerup', () => setTimeout(commit, 0), { capture: true, once: true });
    });
    row.append(icon, input);

    return row;
  }

  /** Saves a typed name of the new view. A blank one keeps what it has; another view on show is never renamed. */
  commitNewName(): void {
    const draft = this.newName;

    if (draft === undefined || this.ctx.view().id !== draft.viewId) return;
    const name = draft.typed.trim();

    draft.typed = name === '' ? draft.saved : name;
    if (draft.typed === draft.saved) return;
    draft.saved = draft.typed;
    this.ctx.updateView({ name: draft.saved });
  }

  /** One view hides its tab, and with it the tab menu's Duplicate: then it stays here. */
  private loneViewDuplicate(panel: DatabasePanel): HTMLElement[] {
    if (this.ctx.canDeleteView()) return [];

    return [panelRow({
      label: this.t('duplicateView'),
      testId: 'database-settings-duplicate',
      icon: IconCopy20,
      disabled: !this.shared,
      onClick: () => {
        panel.close();
        this.ctx.duplicateView();
      },
    })];
  }

  private moreActions(): ViewSettingsAction[] {
    return (this.ctx.actions?.() ?? []).filter((action) => action.moreSettings === true);
  }

  private actionRows(panel: DatabasePanel, actions: ViewSettingsAction[]): HTMLElement[] {
    return actions.map((action) => {
      const page = action.page;

      return panelRow({
        label: action.label,
        testId: action.testId,
        icon: action.icon,
        disabled: action.disabled === true,
        opensPage: page !== undefined,
        onClick: () => {
          if (page !== undefined) {
            panel.push(page());

            return;
          }
          panel.close();
          action.onClick?.();
        },
      });
    });
  }

  /** notion-motion.md Round 35: an untitled database's own source reads as the title placeholder, "New database". */
  private sourceName(choice: DataSourceChoice | undefined): string {
    if (choice !== undefined && choice.title.trim() !== '') return choice.title;

    return choice !== undefined && choice.id === this.ctx.dataSources?.list()[0]?.id ? this.t('titlePlaceholder') : this.t('newDataSource');
  }

  private sourceRow(panel: DatabasePanel): HTMLElement[] {
    const sources = this.ctx.dataSources;
    const choices = sources?.list() ?? [];

    if (sources === undefined || choices.length === 0) return [];
    const current = choices.find((choice) => choice.id === sources.current()) ?? sources.existing?.().find((choice) => choice.id === sources.current());
    const others = choices.filter((choice) => choice !== current && choice.fits);

    return [panelRow({
      label: this.t('settingsSource'),
      testId: 'database-settings-source',
      icon: IconDatabase20,
      value: this.sourceName(current),
      opensPage: true,
      disabled: !this.shared || others.length === 0,
      onClick: () => panel.push(this.sourcePicker(sources)),
    })];
  }

  // ─── Source: the other sources of this database, under "Suggested" (research/23 §10) ───

  sourcePicker(sources: DataSourceSettings): PanelPage {
    const state = { query: '' };
    const list = document.createElement('div');
    const fill = (panel: DatabasePanel): void => {
      const query = state.query.trim().toLowerCase();
      const matches = sources.list()
        .filter((choice) => choice.id !== sources.current() && choice.fits)
        .filter((choice) => this.sourceName(choice).toLowerCase().includes(query));
      const existing = (sources.existing?.() ?? [])
        .filter((choice) => choice.id !== sources.current() && choice.fits)
        .filter((choice) => this.sourceName(choice).toLowerCase().includes(query));
      const row = (choice: DataSourceChoice): HTMLElement => panelRow({
        label: this.sourceName(choice),
        ...(choice.parent === undefined ? {} : { description: choice.parent }),
        testId: `database-source-option-${choice.id}`,
        icon: IconDatabase20,
        onClick: () => {
          panel.close();
          sources.pick(choice.id);
        },
      });

      list.replaceChildren(
        ...(matches.length === 0 ? [] : [panelLabel(this.t('linkedSuggested')), ...matches.map(row)]),
        ...(existing.length === 0 ? [] : [panelLabel(this.t('layoutExistingDataSources')), ...existing.map(row)])
      );
    };

    return {
      title: this.t('settingsSource'),
      name: 'source-pick',
      menu: 'db-settings-source',
      build: (panel) => {
        const search = panelInput({
          value: state.query,
          placeholder: this.t('layoutLinkDataSourceSearch'),
          label: this.t('layoutLinkDataSourceSearch'),
          testId: 'database-source-search',
          // Only the list redraws, so the field keeps its caret.
          onInput: (value) => {
            state.query = value;
            fill(panel);
          },
        });

        fill(panel);

        return [search, list];
      },
    };
  }

  // ─── Manage data sources (notion-motion.md Round 38 §4, r38-manage-sources.raw) ───

  /**
   * Source: this block's sources, then Add data source; Linked: other databases its views show,
   * then Link existing data source. Notion's help row is a host link, so there is none.
   */
  private manageSources(sources: DataSourceSettings, manage: ManageDataSources): PanelPage {
    return {
      title: this.t('settingsManageSources'),
      name: 'manage-sources',
      menu: 'db-view-settings-manage-sources',
      returnFocus: 'database-settings-manage-sources',
      build: (panel) => {
        const act = (run: () => void): void => {
          panel.close();
          run();
        };

        return [
          panelLabel(this.t('settingsSource')),
          ...sources.list().map((choice) => this.manageSourceRow(panel, choice, manage)),
          panelRow({
            label: this.t('manageSourcesAdd'),
            testId: 'database-manage-sources-add',
            icon: IconPlus20,
            muted: true,
            disabled: !this.shared,
            onClick: () => act(manage.add),
          }),
          panelSeparator(),
          panelLabel(this.t('manageSourcesLinked')),
          ...manage.linked().map((choice) => this.linkedSourceRow(panel, choice, manage)),
          panelRow({
            label: this.t('manageSourcesLink'),
            testId: 'database-manage-sources-link',
            icon: IconPlus20,
            muted: true,
            disabled: !this.shared || (sources.existing?.() ?? []).length === 0,
            onClick: () => panel.push(this.linkSourcePage(sources, manage)),
          }),
        ];
      },
    };
  }

  /** A source with its view count and a ⋯. A click on the row does nothing, as in Notion (r39-mds-sourceclick.raw). */
  private manageSourceRow(panel: DatabasePanel, choice: DataSourceChoice, manage: ManageDataSources): HTMLElement {
    const wrap = document.createElement('div');
    const more = document.createElement('button');

    wrap.setAttribute('data-blok-database-manage-source', '');
    more.type = 'button';
    more.setAttribute('data-blok-database-manage-source-more', '');
    more.setAttribute('data-blok-testid', `database-manage-source-more-${choice.id}`);
    more.setAttribute('aria-label', this.t('manageSourcesActions'));
    more.innerHTML = IconDotsHorizontal20;
    more.addEventListener('click', () => {
      const menu = openFlyout(more, panel, 'database-manage-source-menu', MANAGE_SOURCE_MENU_WIDTH, (pick) => [
        panelRow({
          label: this.t('manageSourcesCopyId'),
          testId: 'database-manage-source-copy-id',
          icon: IconCopy20,
          onClick: () => pick(() => manage.copyId(choice.id, this.sourceName(choice))),
        }),
      ], { alignEnd: true });

      // database.css: Notion's 20px primary-ink glyphs, text at +40.
      menu.root.setAttribute('data-blok-database-manage-source-menu', '');
    });
    wrap.append(panelRow({
      label: this.sourceName(choice),
      testId: `database-manage-source-${choice.id}`,
      icon: IconDatabase20,
      value: this.t('manageSourcesViews', { count: manage.viewCount(choice.id) }),
      onClick: () => undefined,
    }), more);

    return wrap;
  }

  /**
   * Another database a view shows (r39-mds-linked.raw): the icon takes a ↗ badge, an × removes those
   * views, and there is no ⋯. A click opens that database's own page.
   */
  private linkedSourceRow(panel: DatabasePanel, choice: DataSourceChoice, manage: ManageDataSources): HTMLElement {
    const wrap = document.createElement('div');
    const unlink = document.createElement('button');
    const row = panelRow({
      label: this.sourceName(choice),
      testId: `database-manage-source-${choice.id}`,
      icon: IconDatabase20,
      value: this.t('manageSourcesViews', { count: manage.viewCount(choice.id) }),
      onClick: () => {
        panel.close();
        manage.open(choice.id);
      },
    });
    const badge = document.createElement('span');

    badge.setAttribute('data-blok-database-manage-source-badge', '');
    badge.innerHTML = IconArrowDiagonal16;
    row.querySelector('[data-blok-database-panel-icon]')?.append(badge);
    wrap.setAttribute('data-blok-database-manage-source', '');
    unlink.type = 'button';
    unlink.setAttribute('data-blok-database-manage-source-unlink', '');
    unlink.setAttribute('data-blok-testid', `database-manage-source-unlink-${choice.id}`);
    unlink.setAttribute('aria-label', this.t('manageSourcesDeleteLinked'));
    unlink.disabled = !this.shared;
    unlink.innerHTML = IconCross20;
    unlink.addEventListener('click', () => {
      manage.unlink(choice.id);
      panel.refresh();
    });
    wrap.append(row, unlink);

    return wrap;
  }

  /** The page's other databases, searchable, as the Source picker lists them. */
  private linkSourcePage(sources: DataSourceSettings, manage: ManageDataSources): PanelPage {
    const state = { query: '' };
    const list = document.createElement('div');
    const fill = (panel: DatabasePanel): void => {
      const query = state.query.trim().toLowerCase();

      list.replaceChildren(...(sources.existing?.() ?? [])
        .filter((choice) => this.sourceName(choice).toLowerCase().includes(query))
        .map((choice) => panelRow({
          label: this.sourceName(choice),
          ...(choice.parent === undefined ? {} : { description: choice.parent }),
          testId: `database-manage-link-option-${choice.id}`,
          icon: IconDatabase20,
          onClick: () => {
            const made = manage.link(choice.id);

            // r39-mds-after-link.raw: the panel turns into "New view"; its Back comes here.
            if (made === undefined) {
              panel.close();

              return;
            }
            panel.push(newViewPage(
              (key, vars) => this.ctx.i18n.t(key, vars),
              { id: choice.id, title: this.sourceName(choice), parent: choice.parent ?? '' },
              { label: this.t('linkedNewTableView'), testId: 'database-manage-new-table-view', onClick: () => undefined },
              made.views,
              made.copy,
              menuWidth('db-linked-new-view', this.ctx.i18n.getLocale?.())
            ));
          },
        })));
    };

    return {
      title: this.t('manageSourcesLink'),
      menu: 'db-settings-link-source',
      returnFocus: 'database-manage-sources-link',
      build: (panel) => {
        const search = panelInput({
          value: state.query,
          placeholder: this.t('layoutLinkDataSourceSearch'),
          label: this.t('layoutLinkDataSourceSearch'),
          testId: 'database-manage-link-search',
          onInput: (value) => {
            state.query = value;
            fill(panel);
          },
        });

        fill(panel);

        return [search, list];
      },
    };
  }

  // ─── AI Autofill: one row per set-up property, then "New AI Autofill" (research/12 §2) ───

  autofillList(autofill: AutofillPanelSettings): PanelPage {
    const open = (panel: DatabasePanel, id: string): void => {
      if (!autofill.writable()) return;
      panel.close();
      autofill.open(id);
    };

    return {
      title: this.t('aiAutofill'),
      menu: 'db-settings-autofill',
      build: (panel) => {
        const properties = autofill.properties();
        const rows = properties.filter((p) => p.autofill !== undefined).map((property) => panelRow({
          label: this.t('aiAutofillProperty', { name: property.name }),
          testId: `database-autofill-open-${property.id}`,
          icon: IconWand20,
          disabled: !autofill.writable(),
          onClick: () => open(panel, property.id),
        }));
        const candidates = (): PropertyDefinition[] => autofill.properties()
          .filter((p) => p.autofill === undefined && offersAutofill(p.type));

        rows.push(panelRow({
          label: this.t('aiAutofillNew'),
          testId: 'database-autofill-new',
          icon: IconPlus20,
          disabled: !autofill.writable() || candidates().length === 0,
          onClick: () => panel.push({
            title: this.t('aiAutofillNew'),
            build: () => candidates().map((property) => panelRow({
              label: property.name,
              testId: `database-autofill-pick-${property.id}`,
              disabled: !autofill.writable(),
              onClick: () => open(panel, property.id),
            })),
          }),
        }));

        return rows;
      },
    };
  }

  // ─── More settings: Sub-items, Dependencies, then Customize page layout (research/09 §1) ───

  /** What its entries do was not measured (research/33 §3.10), so they stay disabled. */
  private turnInto(row: Extract<StarterRow, { kind: 'turnInto' }>): PanelPage {
    return {
      title: row.label,
      menu: 'db-settings-turn-into',
      returnFocus: 'database-settings-turn-into',
      build: () => row.choices.map((choice) => panelRow({ label: choice.label, testId: choice.testId, disabled: true, onClick: () => undefined })),
    };
  }

  private moreSettings(): PanelPage {
    return {
      title: this.t('settingsMoreSettings'),
      menu: 'db-settings-more',
      build: (panel) => {
        const rows: HTMLElement[] = [];
        const structure = this.ctx.structure;
        const customize = this.ctx.customizeLayout?.();

        if (structure !== undefined) {
          rows.push(
            panelRow({
              label: this.t('settingsSubItems'),
              testId: 'database-settings-subitems',
              value: this.t(structure.subItems() ? 'settingsOn' : 'settingsOff'),
              opensPage: true,
              onClick: () => panel.push(this.subItems(structure)),
            }),
            panelRow({
              label: this.t('settingsDependencies'),
              testId: 'database-settings-dependencies',
              value: this.t(structure.dependencies() !== undefined ? 'settingsOn' : 'settingsOff'),
              opensPage: true,
              onClick: () => panel.push(this.dependencies(structure)),
            })
          );
        }
        if (customize !== undefined) {
          // Notion draws a chevron on every row here, this one included.
          rows.push(panelRow({
            label: customize.label,
            testId: customize.testId,
            icon: customize.icon,
            opensPage: true,
            disabled: customize.disabled === true,
            onClick: () => {
              panel.close();
              customize.onClick?.();
            },
          }));
        }
        rows.push(...this.actionRows(panel, this.moreActions()));

        return rows;
      },
    };
  }

  // ─── Sub-items and dependencies ───

  private subItems(structure: StructureSettings): PanelPage {
    return {
      title: this.t('settingsSubItems'),
      menu: 'db-settings-subitems',
      build: (panel) => {
        const view = this.ctx.view();
        const on = structure.subItems();
        const rows: HTMLElement[] = [
          panelSwitch({
            label: this.t('settingsSubItemsOn'),
            testId: 'database-settings-subitems-switch',
            checked: on,
            disabled: !this.shared,
            onToggle: (next) => {
              structure.setSubItems(next);
              panel.refresh();
            },
          }),
        ];

        if (!on) return rows;
        const display = resolveSubItemsDisplay(view);
        const displays: SubItemsDisplay[] = display === 'card' || CARD_LAYOUTS.has(view.type) ? ['card', 'flattened'] : ['nested', 'flattened'];
        const filters: SubItemsFilter[] = display === 'card' ? ['parents'] : ['parents', 'parentsAndSubItems', 'subItems'];
        const filter = resolveSubItemsFilter(view);

        rows.push(
          panelSeparator(),
          panelLabel(this.t('settingsSubItemsDisplay')),
          ...displays.map((choice) => panelRow({
            label: this.t(`settingsSubItemsDisplay${capital(choice)}`),
            testId: `database-settings-subitems-display-${choice}`,
            checked: display === choice,
            disabled: !this.shared,
            onClick: () => this.ctx.updateView({ subItemsDisplay: choice }),
          })),
          panelSeparator(),
          panelLabel(this.t('settingsSubItemsFilter')),
          ...filters.map((choice) => panelRow({
            label: this.t(`settingsSubItemsFilter${capital(choice)}`),
            testId: `database-settings-subitems-filter-${choice}`,
            checked: filter === choice,
            disabled: !this.shared,
            onClick: () => this.ctx.updateView({ subItemsFilter: choice }),
          }))
        );

        return rows;
      },
    };
  }

  private dependencies(structure: StructureSettings): PanelPage {
    return {
      title: this.t('settingsDependencies'),
      menu: 'db-settings-dependencies',
      build: (panel) => {
        const settings = structure.dependencies();
        const rows: HTMLElement[] = [
          panelSwitch({
            label: this.t('settingsDependenciesOn'),
            testId: 'database-settings-dependencies-switch',
            checked: settings !== undefined,
            disabled: !this.shared,
            onToggle: (next) => {
              structure.setDependencies(next);
              panel.refresh();
            },
          }),
        ];

        if (settings === undefined) return rows;
        const shift = settings.shift ?? 'none';

        rows.push(
          panelSeparator(),
          panelLabel(this.t('settingsDependencyShift')),
          ...(['overlap', 'maintain', 'none'] as const).map((choice) => panelRow({
            label: this.t(`settingsDependencyShift${capital(choice)}`),
            testId: `database-settings-dependencies-shift-${choice}`,
            checked: shift === choice,
            disabled: !this.shared,
            onClick: () => structure.updateDependency({ shift: choice }),
          })),
          panelSwitch({
            label: this.t('settingsDependencyWeekends'),
            testId: 'database-settings-dependencies-weekends',
            checked: settings.avoidWeekends === true,
            disabled: !this.shared,
            onToggle: (next) => structure.updateDependency({ avoidWeekends: next }),
          })
        );

        return rows;
      },
    };
  }

  // ─── Layout ───

  layout(): PanelPage {
    return {
      title: this.t('settingsLayout'),
      menu: 'db-view-settings-layout',
      // database.css: the measured row box (notion-motion.md Round 9).
      name: 'layout',
      build: (panel) => this.layoutParts(panel),
    };
  }

  /** notion-motion.md Round 28 §3: Add view's panel. It names the view, picks its layout and its source. */
  newView(): PanelPage {
    this.newName = { viewId: this.ctx.view().id, typed: '', saved: '' };

    return {
      title: this.t('newView'),
      name: 'new-view',
      menu: 'db-view-settings-layout',
      headerAction: (panel) => panelCloseButton(panel, this.t('close')),
      build: (panel) => {
        const done = document.createElement('button');

        done.type = 'button';
        done.setAttribute('data-blok-database-new-view-done', '');
        done.setAttribute('data-blok-testid', 'database-new-view-done');
        done.textContent = this.t('layoutSectionDone');
        done.addEventListener('click', () => panel.close());

        return [this.viewNameRow(true), ...this.layoutParts(panel, true), ...this.sourceRow(panel), done];
      },
    };
  }

  private layoutParts(panel: DatabasePanel, isNew = false): HTMLElement[] {
    const view = this.ctx.view();
    const tiles = this.layoutTiles(panel, view.type, isNew);

    if (isNew && view.type === 'dashboard') return [tiles];
    // notion-motion.md Round 97 §1 #5: one setting for the block, linked or not.
    const sourceTitle = this.ownSourceTitle();
    const pageIcon = panelSwitch({
      label: this.t('settingsShowPageIcon'),
      testId: 'database-settings-page-icon',
      checked: view.showPageIcon !== false,
      disabled: !this.shared,
      onToggle: (next) => this.ctx.updateView({ showPageIcon: next }),
    });
    const openPages = panelRow({
      label: this.t('settingsOpenPagesIn'),
      testId: 'database-settings-open-pages',
      value: this.t(`openPages${capital(resolveOpenPagesIn(view))}`),
      opensPage: true,
      onClick: () => panel.push(this.openPagesIn()),
    });
    const loadLimit = panelRow({
      label: this.t('settingsLoadLimit'),
      testId: 'database-settings-load-limit',
      value: String(resolveLoadLimit(view)),
      opensPage: true,
      onClick: () => panel.push(this.loadLimit()),
    });

    if (view.type === 'map') {
      // Measured order, no Wrap (research/20 §1f).
      return [
        tiles,
        ...sourceTitle,
        pageIcon,
        panelRow({
          label: this.t('settingsMapBy'),
          testId: 'database-settings-map-by',
          value: resolveMapBy(view, this.ctx.schema())?.name ?? this.t('settingsNone'),
          opensPage: true,
          onClick: () => panel.push(this.mapBy()),
        }),
        openPages,
        loadLimit,
      ];
    }
    const verticalLines = view.type === 'table'
      ? [panelSwitch({
        label: this.t('settingsVerticalLines'),
        testId: 'database-settings-vertical-lines',
        checked: resolveShowVerticalLines(view),
        disabled: !this.shared,
        onToggle: (next) => this.ctx.updateView({ showVerticalLines: next }),
      })]
      : [];
    const wrap = panelSwitch({
      // notion-motion.md Round 34 §3: a Feed's row reads "Wrap properties".
      label: this.t(view.type === 'feed' ? 'settingsWrapProperties' : 'settingsWrapAll'),
      testId: 'database-settings-wrap',
      checked: resolveWrapCells(view),
      disabled: !this.shared,
      onToggle: (next) => this.ctx.updateView({ wrapCells: next }),
    });

    // notion-motion.md Round 24 §4: Calendar and Timeline list their own rows before Open pages in.
    // List and Timeline have no Wrap row; Calendar has no Load limit (it shows every row).
    // Calendar calls its Wrap row "Wrap page titles" (Round 25 §5). Round 25 §7: no separator before their own rows.
    if (view.type === 'calendar' || view.type === 'timeline') {
      return [
        tiles,
        ...sourceTitle,
        pageIcon,
        ...(view.type === 'calendar' ? [panelSwitch({
          label: this.t('settingsWrapPageTitles'),
          testId: 'database-settings-wrap',
          checked: resolveWrapCells(view),
          disabled: !this.shared,
          onToggle: (next) => this.ctx.updateView({ wrapCells: next }),
        })] : []),
        ...this.layoutRows(panel, false),
        openPages,
        ...(view.type === 'timeline' ? [loadLimit] : []),
      ];
    }

    // 11-notion-layout.png: the switches, then Open pages in and Load limit.
    // notion-motion.md Round 25 §7: a board's Group by and Color columns sit before Open pages in.
    // notion-motion.md Round 24 §4, Round 25 §6: List has "Directly edit page name" (off) in the Wrap row's place.
    const directEdit = panelSwitch({
      label: this.t('settingsDirectEditPageName'),
      testId: 'database-settings-direct-edit',
      checked: view.directTitleEdit === true,
      disabled: !this.shared,
      onToggle: (next) => this.ctx.updateView({ directTitleEdit: next }),
    });

    return [
      tiles,
      ...sourceTitle,
      ...verticalLines,
      pageIcon,
      view.type === 'list' ? directEdit : wrap,
      // notion-motion.md Round 33 §5: Feed's own switch, after the Wrap row.
      ...(view.type === 'feed' ? [panelSwitch({
        label: this.t('settingsShowAuthorByline'),
        testId: 'database-settings-author-byline',
        checked: view.showAuthorByline !== false,
        disabled: !this.shared,
        onToggle: (next) => this.ctx.updateView({ showAuthorByline: next }),
      })] : []),
      ...(view.type === 'board' ? this.boardGroupRows(panel) : []),
      openPages,
      loadLimit,
      ...this.layoutRows(panel, true),
      ...(view.type === 'board' || view.type === 'gallery' ? [this.cardLayoutBox(panel)] : []),
    ];
  }

  /**
   * findings V13 (11-notion-layout.png): a 3-column grid of glyph-over-label
   * tiles in Notion's order. Notion rings the pick blue; Blok marks it gray
   * with a ✓ (no-blue law).
   */
  private layoutTiles(panel: DatabasePanel, current: ViewType, isNew = false): HTMLElement {
    const grid = document.createElement('div');
    const rank = (type: ViewType): number => {
      const at = LAYOUT_TILE_ORDER.indexOf(type);

      return at === -1 ? LAYOUT_TILE_ORDER.length : at;
    };
    // notion-motion.md Round 23 §6: Form is only in Add view. A Form view keeps its own tile (unread in Notion).
    // Round 23 §6: only a new view can become a dashboard.
    const types = [...this.ctx.layouts, ...(isNew ? ['dashboard' as const] : [])].filter((type) => type !== 'form' || current === 'form').sort((a, b) => rank(a) - rank(b));

    grid.setAttribute('data-blok-database-layout-tiles', '');
    grid.append(...types.map((type) => {
      const tile = document.createElement('button');
      const glyph = document.createElement('span');
      const label = document.createElement('span');

      tile.type = 'button';
      tile.setAttribute('data-blok-database-layout-tile', type);
      tile.setAttribute('data-blok-testid', `database-layout-${type}`);
      tile.setAttribute('role', 'menuitemradio');
      tile.setAttribute('aria-checked', String(current === type));
      tile.disabled = !this.shared;
      glyph.setAttribute('data-blok-database-layout-tile-glyph', '');
      glyph.innerHTML = VIEW_ICONS[type] ?? IconTable20;
      label.textContent = this.t(`viewType${capital(type)}`);
      tile.append(glyph, label);
      if (current === type) {
        const check = document.createElement('span');

        check.setAttribute('data-blok-database-panel-check', '');
        check.innerHTML = IconCheck16;
        tile.appendChild(check);
      }
      tile.addEventListener('click', () => {
        this.ctx.setLayout(type);
        panel.refresh();
      });

      return tile;
    }));

    return grid;
  }

  /**
   * research/30 §10d, §10f (shots 22, 24): the board's "Card layout" box, two
   * drawn tiles. Notion rings the pick blue; Blok rings it in primary ink (no-blue law).
   */
  private cardLayoutBox(panel: DatabasePanel): HTMLElement {
    const box = document.createElement('div');
    const label = document.createElement('div');
    const tiles = document.createElement('div');
    const current = resolveCardLayout(this.ctx.view());

    box.setAttribute('data-blok-database-card-layout', '');
    box.setAttribute('data-blok-testid', 'database-settings-card-layout');
    label.setAttribute('data-blok-database-card-layout-label', '');
    label.textContent = this.t('settingsCardLayout');
    tiles.setAttribute('data-blok-database-card-layout-tiles', '');
    tiles.append(...(['compact', 'list'] as const).map((layout) => {
      const tile = document.createElement('button');
      const drawing = document.createElement('span');
      const caption = document.createElement('span');

      tile.type = 'button';
      tile.setAttribute('data-blok-database-card-layout-tile', layout);
      tile.setAttribute('data-blok-testid', `database-card-layout-${layout}`);
      tile.setAttribute('aria-pressed', String(current === layout));
      tile.disabled = !this.shared;
      drawing.setAttribute('data-blok-database-card-layout-drawing', layout);
      drawing.setAttribute('aria-hidden', 'true');
      // The drawing: a dot, then bars side by side (Compact) or one per line (List).
      drawing.append(...Array.from({ length: layout === 'compact' ? 6 : 3 }, () => document.createElement('i')));
      caption.textContent = this.t(layout === 'compact' ? 'settingsCardLayoutCompact' : 'viewTypeList');
      tile.append(drawing, caption);
      tile.addEventListener('click', () => {
        this.ctx.updateView({ cardLayout: layout });
        panel.refresh();
      });

      return tile;
    }));
    box.append(label, tiles);

    return box;
  }

  private currentLayoutItems(): LayoutItem[] {
    return readLayoutItems(this.ctx.layoutItems?.() ?? []);
  }

  /**
   * notion-motion.md Round 25 §7: the board's Layout page names its grouping.
   * Round 26 §3: its Group by row opens the Group page.
   */
  private boardGroupRows(panel: DatabasePanel): HTMLElement[] {
    const view = this.ctx.view();
    const property = this.property(view.groupBy);
    const settings = view.groupSettings ?? {};
    const groupBy = panelRow({
      label: this.t('groupBy'),
      testId: 'database-settings-group-by',
      value: property?.name ?? this.t('settingsNone'),
      opensPage: true,
      disabled: !this.shared,
      onClick: () => panel.push(this.group(false)),
    });
    // The same rule as the Group page's Color columns.
    const colored = property !== undefined && (property.type === 'select' || property.type === 'multiSelect' || property.type === 'status');

    return [
      groupBy,
      ...(colored ? [panelSwitch({
        label: this.t('groupColorColumns'),
        testId: 'database-settings-color-columns',
        checked: settings.colorColumns !== false,
        disabled: !this.shared,
        onToggle: (next) => this.ctx.updateView({ groupSettings: { ...(this.ctx.view().groupSettings ?? {}), colorColumns: next } }),
      })] : []),
    ];
  }

  /** The view's own layout rows, read afresh on every refresh so a pick shows at once. */
  private layoutRows(panel: DatabasePanel, separated: boolean): HTMLElement[] {
    const items = this.currentLayoutItems();

    if (items.length === 0) {
      return [];
    }

    return [...(separated ? [panelSeparator()] : []), ...items.map((item) => {
      if (item.children === undefined) {
        return panelSwitch({
          label: item.title,
          testId: `database-${item.name}`,
          checked: item.active,
          disabled: !this.shared,
          onToggle: () => {
            item.activate?.();
            panel.refresh();
          },
        });
      }

      if (item.name === 'calendar-show-as') return this.layoutMenuRow(panel, item);
      // notion-motion.md Round 113 §1 #6, Round 114 §1 #4: Card preview and Card size open the same menu, above the row when it has no room under it.
      if (item.name.endsWith('-card-preview') || item.name.endsWith('-card-size')) return this.layoutMenuRow(panel, item, true);

      return panelRow({
        label: item.title,
        testId: `database-${item.name}`,
        value: item.children.find((child) => child.active)?.title ?? '',
        opensPage: true,
        disabled: !this.shared,
        onClick: () => panel.push(this.layoutChoices(item.name, item.title)),
      });
    })];
  }

  /**
   * notion-motion.md Round 14 (r14-cal-showas.png), Round 87 §2 (r87-n-calas-open-mo.raw): "Show calendar as"
   * opens a 250 menu under the row, end edges aligned, and its › turns down while it is open.
   */
  private layoutMenuRow(panel: DatabasePanel, item: LayoutItem, flip = false): HTMLElement {
    const opener = panelRow({
      label: item.title,
      testId: `database-${item.name}`,
      value: activeLayoutChild(item.children ?? [])?.title ?? '',
      opensPage: true,
      disabled: !this.shared,
      onClick: () => {
        opener.setAttribute('aria-expanded', 'true');
        const menu = openFlyout(opener, panel, `database-${item.name}-menu`, LAYOUT_MENU_WIDTH, (pick) => {
          const rows = (item.children ?? []).map((child) => {
            const write = (): void => {
              child.activate?.();
              panel.refresh();
            };

            if (child.children !== undefined) {
              // A group row (Card preview › Page properties) opens its own list beside it, centred on it
              // (notion-motion.md Round 114 §4: r114-n-cardpreview-pageprops.raw, left of the menu with no room on its right).
              const group = panelRow({
                label: child.title,
                testId: `database-${child.name}`,
                opensPage: true,
                onClick: () => openFlyout(group, menu, `database-${child.name}-menu`, LAYOUT_MENU_WIDTH, (pickInner) => (child.children ?? []).map((inner) => panelRow({
                  label: inner.title,
                  testId: `database-${inner.name}`,
                  checked: inner.active,
                  onClick: () => pickInner(() => pick(() => {
                    inner.activate?.();
                    panel.refresh();
                  })),
                })), { aside: { side: 'right', gap: 0, flip: true } }),
              });

              return group;
            }

            return panelRow({
              label: child.title,
              testId: `database-${child.name}`,
              ...(child.description !== undefined ? { description: child.description } : {}),
              checked: child.active,
              onClick: () => pick(write),
            });
          });

          // notion-motion.md Round 105 §1 #4: the first row opens filled (a keyboard open only: focus law); the one fill follows the pointer and the focus.
          const keyboard = isKeyboardModality();

          rows.forEach((row, index) => {
            const light = (): void => rows.forEach((other) => other.toggleAttribute('data-active', other === row));

            row.toggleAttribute('data-active', keyboard && index === 0);
            row.addEventListener('mousemove', light);
            // Opening focuses the first row; after a mouse open that focus must not fill it.
            row.addEventListener('focus', () => {
              if (isKeyboardModality()) light();
            });
          });

          return rows;
        }, { alignEnd: true, ...(flip ? { flip: true } : {}), onClose: () => opener.setAttribute('aria-expanded', 'false') });
      },
    });

    opener.setAttribute('aria-haspopup', 'menu');
    opener.setAttribute('aria-expanded', 'false');

    return opener;
  }

  private layoutChoices(name: string, title: string): PanelPage {
    return {
      title,
      menu: 'db-settings-layout-choices',
      build: (panel) => (this.currentLayoutItems().find((item) => item.name === name)?.children ?? []).map((child) => panelRow({
        label: child.title,
        testId: `database-${child.name}`,
        checked: child.active,
        disabled: !this.shared,
        onClick: () => {
          child.activate?.();
          panel.refresh();
        },
      })),
    };
  }

  private openPagesIn(): PanelPage {
    const modes: OpenPagesIn[] = ['side', 'center', 'full'];
    const type = this.ctx.view().type;
    // A dashboard (D6) has no layout label, so it gets no "Default for" line.
    const defaultMode = type === 'dashboard' ? null : defaultOpenPagesIn(type);

    return {
      title: this.t('settingsOpenPagesIn'),
      menu: 'db-settings-open-pages',
      build: (panel) => modes.flatMap((mode) => [
        panelRow({
          label: this.t(`openPages${capital(mode)}`),
          testId: `database-open-pages-${mode}`,
          checked: resolveOpenPagesIn(this.ctx.view()) === mode,
          disabled: !this.shared,
          onClick: () => {
            this.ctx.updateView({ openPagesIn: mode });
            panel.refresh();
          },
        }),
        panelText(this.t(`openPages${capital(mode)}Description`)),
        ...(mode === defaultMode ? [panelText(this.t('openPagesDefaultFor', { layout: this.t(`viewType${capital(type)}`) }))] : []),
      ]),
    };
  }

  private mapHeight(): PanelPage {
    return {
      title: this.t('chartHeight'),
      menu: 'db-settings-map-height',
      build: (panel) => MAP_HEIGHTS.map((height) => panelRow({
        label: this.t(`chartHeight${capital(height)}`),
        testId: `database-map-height-${height}`,
        checked: resolveMapHeight(this.ctx.view()) === height,
        disabled: !this.shared,
        onClick: () => {
          this.ctx.updateView({ mapHeight: height });
          panel.refresh();
        },
      })),
    };
  }

  private mapBy(): PanelPage {
    return {
      title: this.t('settingsMapBy'),
      menu: 'db-settings-map-by',
      build: (panel) => this.ctx.schema().filter((p) => p.type === 'place').map((property) => panelRow({
        label: property.name,
        testId: `database-map-by-${property.id}`,
        checked: resolveMapBy(this.ctx.view(), this.ctx.schema())?.id === property.id,
        disabled: !this.shared,
        onClick: () => {
          this.ctx.updateView({ mapBy: property.id });
          panel.refresh();
        },
      })),
    };
  }

  private loadLimit(): PanelPage {
    return {
      title: this.t('settingsLoadLimit'),
      menu: 'db-settings-load-limit',
      build: (panel) => LOAD_LIMITS.map((limit) => panelRow({
        label: this.t('settingsLoadLimitPages', { count: limit }),
        testId: `database-load-limit-${limit}`,
        checked: resolveLoadLimit(this.ctx.view()) === limit,
        disabled: !this.shared,
        onClick: () => {
          this.ctx.updateView({ loadLimit: limit });
          panel.refresh();
        },
      })),
    };
  }

  // ─── Property visibility ───

  /** research/35 §2.2: Feed's lists leave out the title property. */
  private listedProperties(): ReturnType<typeof resolveViewProperties> {
    const view = this.ctx.view();
    const schema = this.ctx.schema();
    const titleId = view.type === 'feed' ? schema.find((p) => p.type === 'title')?.id : undefined;

    return resolveViewProperties(view, schema).filter((entry) => entry.id !== titleId);
  }

  /**
   * 33-edit-properties.png, research/35 L196: "Properties", a focused search,
   * each property (type glyph, name, chevron), then "New property". A feed's
   * list leaves out the title.
   */
  private editPropertiesPage(settings: EditPropertiesSettings): PanelPage {
    const state = { query: '' };
    const list = document.createElement('div');
    const fill = (panel: DatabasePanel): void => {
      const query = state.query.trim().toLowerCase();
      const feed = this.ctx.view().type === 'feed';
      const rows = settings.properties()
        .filter((property) => !(feed && property.type === 'title') && property.name.toLowerCase().includes(query))
        .map((property) => panelRow({
          label: property.name,
          testId: `database-edit-property-${property.id}`,
          icon: propertyGlyph(property, this.ctx.storedType),
          opensPage: true,
          onClick: () => {
            panel.close();
            settings.edit(property.id);
          },
        }));

      list.replaceChildren(...(rows.length === 0 ? [panelText(this.ctx.i18n.t('find.noResults'))] : rows));
    };

    return {
      title: this.t('propertiesSection'),
      name: 'edit-properties',
      menu: 'db-view-settings-edit-properties',
      build: (panel) => {
        const search = panelInput({
          value: state.query,
          placeholder: this.t('settingsSearchProperty'),
          label: this.t('settingsSearchProperty'),
          testId: 'database-edit-properties-search',
          // Only the list redraws, so the field keeps its caret.
          onInput: (value) => {
            state.query = value;
            fill(panel);
          },
        });

        search.autofocus = true;
        list.setAttribute('data-blok-database-picker-list', '');
        fill(panel);

        return [
          search,
          list,
          panelSeparator(),
          panelRow({
            label: this.t('settingsNewProperty'),
            testId: 'database-edit-properties-new',
            icon: IconPlus20,
            muted: true,
            onClick: () => {
              panel.close();
              settings.add();
            },
          }),
        ];
      },
    };
  }

  properties(): PanelPage {
    const state = { query: '' };
    const list = document.createElement('div');
    const fill = (panel: DatabasePanel): void => {
      const schema = this.ctx.schema();
      const listed = this.listedProperties();
      const query = state.query.trim().toLowerCase();

      if (listed.length === 0) {
        list.replaceChildren(panelText(this.ctx.i18n.t('find.noResults')));

        return;
      }
      const titleId = schema.find((p) => p.type === 'title')?.id;
      const section = (visible: boolean): Array<{ id: string; element: HTMLElement }> => listed.flatMap((entry) => {
        const property = schema.find((p) => p.id === entry.id);
        const shown = entry.visible || entry.id === titleId;

        if (property === undefined || shown !== visible || !inSequence(property.name.toLowerCase(), query)) return [];

        return [{ id: property.id, element: this.propertyVisibilityRow(panel, property, entry.visible) }];
      });
      const reorderList = (testId: string, items: Array<{ id: string; element: HTMLElement }>): HTMLElement => panelReorderList({
        testId,
        handleLabel: this.t('settingsDragToReorder'),
        items,
        onMove: (id, beforeId) => {
          // A filtered list hides the neighbours a move is placed between.
          if (!this.shared || query !== '') return;
          this.ctx.updateView({ properties: withPropertyOrder(this.ctx.view(), this.ctx.schema(), id, beforeId) });
          panel.refresh();
        },
      });
      const hideable = listed.filter((entry) => entry.id !== titleId);
      const shown = section(true);
      const hidden = section(false);
      const type = this.ctx.view().type;
      const parts: HTMLElement[] = [];

      if (shown.length > 0) {
        parts.push(
          this.visibilityHeader(panel, SHOWN_IN_KEYS[type] ?? 'propertiesSection', query === '' ? hideable.filter((entry) => entry.visible) : null, false),
          reorderList('database-properties-list', shown)
        );
      }
      if (hidden.length > 0) {
        parts.push(
          this.visibilityHeader(panel, HIDDEN_IN_KEYS[type] ?? 'settingsHiddenProperties', query === '' ? hideable.filter((entry) => !entry.visible) : null, true),
          reorderList('database-properties-hidden-list', hidden)
        );
      }
      list.replaceChildren(...(parts.length === 0 ? [panelText(this.ctx.i18n.t('find.noResults'))] : parts));
    };

    return {
      title: this.t('settingsPropertyVisibility'),
      name: 'properties',
      menu: 'db-view-settings-properties',
      // notion-motion.md Round 64 §2: Notion's ⌘Z does nothing while this page is open.
      ignoresHistoryKeys: true,
      build: (panel) => {
        const search = panelInput({
          value: state.query,
          placeholder: this.t('settingsSearchProperty'),
          label: this.t('settingsSearchProperty'),
          testId: 'database-property-search',
          // Only the list redraws, so the field keeps its caret.
          onInput: (value) => {
            state.query = value;
            fill(panel);
          },
        });

        // 12-notion-propvis.png: the search has focus when the page opens.
        search.autofocus = true;

        fill(panel);

        return [search, list];
      },
    };
  }

  /** A type glyph, the name and an eye switch. The title's eye is grayed: it is always shown. */
  private propertyVisibilityRow(panel: DatabasePanel, property: PropertyDefinition, visible: boolean): HTMLElement {
    const row = document.createElement('div');
    const icon = document.createElement('span');
    const name = document.createElement('span');
    const eye = document.createElement('button');
    const isTitle = property.type === 'title';
    const shown = isTitle || visible;

    row.setAttribute('data-blok-database-property-visibility-row', '');
    icon.setAttribute('data-blok-database-panel-icon', '');
    icon.innerHTML = propertyGlyph(property, this.ctx.storedType);
    name.setAttribute('data-blok-database-panel-label', '');
    name.textContent = property.name;
    eye.type = 'button';
    eye.setAttribute('role', 'switch');
    eye.setAttribute('aria-checked', String(shown));
    eye.setAttribute('aria-label', property.name);
    eye.setAttribute('data-blok-database-property-eye', '');
    eye.setAttribute('data-blok-testid', `database-property-visible-${property.id}`);
    eye.innerHTML = shown ? IconPreview20 : IconEyeSlash20;
    eye.disabled = isTitle || !this.shared;
    eye.addEventListener('click', () => {
      this.ctx.updateView({ properties: withPropertyVisibility(this.ctx.view(), this.ctx.schema(), [property.id], !shown) });
      panel.refresh();
    });
    row.append(icon, name, eye);

    return row;
  }

  /**
   * The group's pill (or name), a board's pin and an eye. A hidden group's pill is faded and its eye gray (database.css).
   * notion-motion.md Round 24 §1 (r24-grp.raw): the 24px pin sits right before the eye and is named for what a click does.
   */
  private groupVisibilityRow(
    group: ViewGroupEntry,
    isHidden: boolean,
    disabled: boolean,
    onToggle: () => void,
    pin?: { pinned: boolean; onToggle: () => void }
  ): HTMLElement {
    const row = document.createElement('div');
    const name = document.createElement('span');
    const eye = document.createElement('button');

    row.setAttribute('data-blok-database-property-visibility-row', '');
    row.setAttribute('data-blok-database-group-visibility-row', '');
    row.toggleAttribute('data-hidden', isHidden);
    name.setAttribute('data-blok-database-panel-label', '');
    name.append(group.pill?.() ?? group.label);
    eye.type = 'button';
    // notion-motion.md, Round 8c: a plain button named for what a click does.
    eye.setAttribute('aria-label', this.t(isHidden ? 'groupShow' : 'groupHide'));
    eye.setAttribute('data-blok-database-property-eye', '');
    eye.setAttribute('data-blok-testid', `database-group-visible-${group.key}`);
    eye.innerHTML = isHidden ? IconEyeSlash16 : IconPreview16;
    eye.disabled = disabled;
    eye.addEventListener('click', onToggle);
    row.append(name);
    if (pin !== undefined) {
      const button = document.createElement('button');

      button.type = 'button';
      button.setAttribute('aria-label', this.t(pin.pinned ? 'groupUnpin' : 'groupPin'));
      button.setAttribute('data-blok-database-group-pin', '');
      button.setAttribute('data-blok-testid', `database-group-pin-${group.key}`);
      // notion-motion.md Round 25 §2 (r25-grp-pinbtn-hover.raw): hover swaps the glyph to the filled pin (database.css).
      const rest = document.createElement('span');
      const hover = document.createElement('span');

      rest.setAttribute('data-blok-database-group-pin-glyph', 'rest');
      rest.innerHTML = pin.pinned ? IconPinFilled16 : IconPin16;
      hover.setAttribute('data-blok-database-group-pin-glyph', 'hover');
      hover.innerHTML = IconPinFilled16;
      button.append(rest, hover);
      button.disabled = disabled;
      button.addEventListener('click', pin.onToggle);
      row.append(button);
    }
    row.append(eye);

    return row;
  }

  /**
   * research/35:197, 12-notion-propvis.png: "Shown in <layout>" with Hide all.
   * notion-motion.md Round 35 §1 (r35-propvis.raw): "Hidden in <layout>" with Show all.
   * `targets` are the properties the action flips, in one view update; `null` while searching drops the button.
   * Round 36 §1 (r36-pv-allhidden.raw): Hide all stays when only the title is left.
   */
  private visibilityHeader(panel: DatabasePanel, labelKey: string, targets: ReturnType<typeof resolveViewProperties> | null, show: boolean): HTMLElement {
    const header = document.createElement('div');

    header.setAttribute('data-blok-database-property-visibility-header', '');
    header.append(panelLabel(this.t(labelKey)));
    if (targets === null) return header;
    const toggle = document.createElement('button');

    toggle.type = 'button';
    toggle.setAttribute('data-blok-database-property-hide-all', '');
    toggle.setAttribute('data-blok-testid', show ? 'database-property-show-all' : 'database-property-hide-all');
    toggle.textContent = this.t(show ? 'groupShowAll' : 'groupHideAll');
    toggle.disabled = !this.shared;
    const search = (root: Element | null): HTMLElement | null =>
      root?.querySelector<HTMLElement>('[data-blok-testid="database-property-search"]') ?? null;

    // notion-motion.md Round 39 §5: a press from the search leaves focus there.
    toggle.addEventListener('mousedown', (event) => {
      if (document.activeElement !== null && document.activeElement === search(toggle.closest('[data-blok-database-panel]'))) event.preventDefault();
    });
    toggle.addEventListener('click', () => {
      if (targets.length === 0) return;
      // Read before refresh: it replaces this button.
      const root = toggle.closest('[data-blok-database-panel]');

      this.ctx.updateView({ properties: withPropertyVisibility(this.ctx.view(), this.ctx.schema(), targets.map((entry) => entry.id), show) });
      panel.refresh();
      // notion-motion.md Round 36 §1: focus goes to the search.
      search(root)?.focus();
    });
    header.append(toggle);

    return header;
  }

  // ─── Property picker ───

  /**
   * `measured`: the picker layout measured in notion-motion.md Round 10 (database.css "pick" page).
   * `used`: properties left out, as Notion's Add sort and Add filter leave out the ones already set.
   */
  private pickProperty(
    title: string,
    types: readonly PropertyType[],
    onPick: (property: PropertyDefinition) => void,
    options: { measured?: boolean; used?: () => string[]; footer?: (panel: DatabasePanel) => HTMLElement[] } = {}
  ): PanelPage {
    const query = queryState();

    return {
      title,
      ...(options.measured === true ? { name: 'pick' } : {}),
      build: (panel) => [...this.propertyPicker(query, types, onPick, { used: options.used?.() ?? [] }), ...(options.footer?.(panel) ?? [])],
    };
  }

  /**
   * findings V15: a search over the properties, Name first, then A→Z. Only
   * the list redraws on input, so the field keeps its caret.
   */
  private propertyPicker(
    query: QueryState,
    types: readonly PropertyType[],
    onPick: (property: PropertyDefinition) => void,
    options: { leading?: () => HTMLElement[]; disabled?: boolean; placeholder?: string; used?: string[] } = {}
  ): HTMLElement[] {
    const list = document.createElement('div');

    list.setAttribute('data-blok-database-property-picker-list', '');
    const fill = (): void => {
      const needle = query.get().trim().toLowerCase();
      const choices = this.ctx.schema()
        .filter((p) => types.includes(p.type) && p.name.toLowerCase().includes(needle) && options.used?.includes(p.id) !== true)
        .sort((a, b) => Number(b.type === 'title') - Number(a.type === 'title') || a.name.localeCompare(b.name));

      const leading = options.leading?.() ?? [];
      const rows = choices.map((property) => panelRow({
        label: property.name,
        testId: `database-pick-property-${property.id}`,
        icon: propertyGlyph(property, this.ctx.storedType),
        disabled: options.disabled === true,
        onClick: () => onPick(property),
      }));

      // notion-motion.md Round 18 §2: an empty list says "No results".
      list.replaceChildren(...leading, ...(leading.length + rows.length === 0 ? [panelText(this.ctx.i18n.t('find.noResults'))] : rows));
    };
    const placeholder = options.placeholder ?? this.t('settingsSearchProperty');
    const search = panelInput({
      value: query.get(),
      placeholder,
      label: placeholder,
      testId: 'database-property-picker-search',
      onInput: (value) => {
        query.set(value);
        fill();
      },
    });

    search.autofocus = true;
    fill();

    return [search, list];
  }

  // ─── Filters ───

  /** The Filter page: simple filters (reorderable), then the advanced filter. */
  filters(): PanelPage {
    const pickState = queryState();
    const empty = (): boolean => this.ctx.view().filters.length === 0 && countFilterRules(this.ctx.view().filterTree) === 0;
    const t = (key: string): string => this.t(key);

    // notion-motion.md Round 9 (r9-vs-filter.raw): with no filter yet the page reads "Add filter"; Round 88 (r88-n-settext.raw): then "Filters".
    return {
      menu: 'db-view-settings-filter',
      get title() {
        return t(empty() ? 'filterAdd' : 'settingsFiltersTitle');
      },
      get name() {
        return empty() ? 'pick' : 'filters';
      },
      build: (panel) => {
        const view = this.ctx.view();
        const schema = this.ctx.schema();
        const filters = withEntryIds(view.filters);

        // findings V15: with no filter yet, the page is the property picker, the advanced filter at its foot.
        if (filters.length === 0 && countFilterRules(view.filterTree) === 0) {
          return [
            ...this.propertyPicker(pickState, FILTERABLE_TYPES, (property) => {
              const filter = defaultFilterFor(property);

              this.ctx.updatePersonal({ filters: [filter] });
              panel.refresh();
              this.openRule(panel, filter.id);
            }, { placeholder: this.t('filterByPlaceholder') }),
            panelSeparator(),
            panelRow({
              label: this.t('filterAdvanced'),
              testId: 'database-filter-advanced',
              icon: IconPlus20,
              muted: true,
              onClick: () => panel.push(this.advanced()),
            }),
          ];
        }
        const items = filters.flatMap((filter) => {
          const property = schema.find((p) => p.id === filter.propertyId);

          if (property === undefined) return [];

          const translate = (key: string, vars?: Record<string, string | number>): string => this.ctx.i18n.t(key, vars);
          const rowTitle = (id: string): string | undefined => this.ctx.relatedRows?.(property).find((row) => row.id === id)?.title;
          const locale = editorLocale(this.ctx.i18n);
          const parts = filterPillParts(filter, property, translate, (id) => this.personName(id), rowTitle, locale);
          // notion-motion.md Round 18 §2: each filter is its chip; a click opens its rule popover under it, the page stays.
          const chip = filterChip(`database-filter-row-${filter.id}`, filterPillLabel(filter, property, translate, (id) => this.personName(id), rowTitle, locale), {
            glyph: propertyGlyph16(property, this.ctx.storedType),
            ...parts,
          });

          chip.toggleAttribute('data-active', parts.value !== '');
          chip.addEventListener('click', () => this.openRule(panel, filter.id));

          return [{ id: filter.id, element: chip }];
        });
        const rows: HTMLElement[] = [];

        if (items.length > 0) {
          rows.push(panelReorderList({
            testId: 'database-filters-list',
            handleLabel: this.t('settingsDragToReorder'),
            items,
            onMove: (id, beforeId) => {
              const moving = filters.find((f) => f.id === id);
              const rest = filters.filter((f) => f.id !== id);
              const at = beforeId === null ? rest.length : rest.findIndex((f) => f.id === beforeId);

              if (moving === undefined) return;
              this.ctx.updatePersonal({ filters: [...rest.slice(0, at), moving, ...rest.slice(at)] });
              panel.refresh();
            },
          }));
        }
        rows.push(
          panelRow({
            label: this.t('filterAdd'),
            testId: 'database-filter-add',
            icon: IconPlus20,
            onClick: () => panel.push(this.pickProperty(this.t('filterAdd'), FILTERABLE_TYPES, (property) => {
              const filter = defaultFilterFor(property);

              this.ctx.updatePersonal({ filters: [...withEntryIds(this.ctx.view().filters), filter] });
              panel.back();
              this.openRule(panel, filter.id);
            }, {
              measured: true,
              used: () => this.ctx.view().filters.map((f) => f.propertyId),
              // notion-motion.md Round 18 §2 (r18-settings-addfilter.raw): "Add advanced filter" at the foot.
              footer: (page) => [panelSeparator(), panelRow({
                label: this.t('filterAdvanced'),
                testId: 'database-filter-advanced',
                icon: IconPlus20,
                muted: true,
                onClick: () => page.push(this.advanced()),
              })],
            })),
          }),
        );
        const rules = countFilterRules(view.filterTree);

        // notion-motion.md Round 19 §1 (r19-settings-filterpage.raw, r19-settings-advchip.raw): the advanced filter
        // is its chip; a click opens its popover beside the page, which stays.
        if (rules > 0) {
          // Top-level items, as the bar chip counts them: a group is one.
          const label = this.t('filterRuleCount', { count: view.filterTree?.filterRules.length ?? 0 });
          const chip = filterChip('database-filter-advanced-chip', label, { glyph: IconFilter16, name: label });

          chip.setAttribute('data-active', '');
          chip.addEventListener('click', () => {
            openAdvancedFilter(chip, this.ctx, () => panel.refresh(), panel);
          });
          // Its own list: the ⠿ and the chip's place match the simple chips, and it cannot mix into their order.
          rows.unshift(panelReorderList({
            testId: 'database-filters-advanced',
            handleLabel: this.t('settingsDragToReorder'),
            items: [{ id: 'advanced', element: chip }],
            onMove: () => undefined,
          }));
        }

        return rows;
      },
    };
  }

  /**
   * A filter chip's rule popover over the Filters page, also right after a property pick (notion-motion.md Round 87
   * §1 #7). Round 87 §1 #6 (r87-n-settings-addadv.raw): after "Add to advanced filter" the page stays and the
   * advanced filter opens at its chip.
   */
  private openRule(panel: DatabasePanel, filterId: string): void {
    const chip = panel.root.querySelector<HTMLElement>(`[data-blok-testid="database-filter-row-${CSS.escape(filterId)}"]`);

    if (chip === null) return;
    // The toolbar refreshes only the settings panel on a write; the rule popover redraws itself, as the bar's does.
    const ctx: ViewSettingsContext = {
      ...this.ctx,
      updatePersonal: (patch, options) => {
        this.ctx.updatePersonal(patch, options);
        rule.refresh();
      },
    };
    const rule = openFilterChip(chip, ctx, filterId, () => panel.refresh(), panel, () => {
      panel.refresh();
      const advanced = panel.root.querySelector<HTMLElement>('[data-blok-testid="database-filter-advanced-chip"]');

      if (advanced !== null) openAdvancedFilter(advanced, this.ctx, () => panel.refresh(), panel);
    });
  }

  private valueControls(
    property: PropertyDefinition,
    filter: Pick<FilterConfig, 'operator' | 'value'>,
    update: (patch: Partial<Pick<FilterConfig, 'operator' | 'value'>>, typing?: boolean) => void,
    thisPage = true
  ): HTMLElement[] {
    const { value } = filter;
    const operator = splitOperator(filter.operator).operator;
    // filter-sort's relative and "Is between" editors (findings V18), shared with the chip.
    const dates = DATE_LIKE_TYPES.includes(property.type) ? dateRuleControls(this.ctx, filter, update) : undefined;

    if (dates !== undefined) return dates;
    if ((WITHIN_OPERATORS as readonly string[]).includes(operator)) {
      return WITHIN_OPERATORS.map((within) => panelRow({
        label: this.ctx.i18n.t(withinLabelKey(within)),
        testId: `database-filter-within-${within}`,
        checked: operator === within,
        onClick: () => update({ operator: within, value: null }),
      }));
    }
    if (!operatorNeedsValue(operator)) return [];
    if (operator === 'relative_to_today') return this.relativeControls(value, update);
    if (isQuantifiedText(property, filter.operator)) {
      return [panelInput({
        value: typeof value === 'string' ? value : '',
        placeholder: this.t('filterValuePlaceholder'),
        label: this.t('filterValue'),
        testId: 'database-filter-value',
        onInput: (text) => update({ value: text }, true),
      })];
    }

    switch (property.type) {
      case 'select':
      case 'multiSelect':
      case 'status': {
        const ids = idList(value);

        return (property.config?.options ?? []).map((option) => panelRow({
          label: option.label,
          testId: `database-filter-option-${option.id}`,
          checked: ids.includes(option.id),
          onClick: () => update({ value: ids.includes(option.id) ? ids.filter((id) => id !== option.id) : [...ids, option.id] }),
        }));
      }
      case 'checkbox':
        return [true, false].map((checked) => panelRow({
          label: this.t(checked ? 'filterChecked' : 'filterUnchecked'),
          testId: `database-filter-checkbox-${String(checked)}`,
          checked: value === checked,
          onClick: () => update({ value: checked }),
        }));
      case 'person':
      case 'createdBy':
      case 'lastEditedBy':
        return this.personControls(value, update);
      case 'relation':
        return this.relationControls(property, value, update, thisPage);
      case 'files':
      case 'formula':
      case 'rollup':
      case 'button':
      case 'verification':
        return [];
      case 'date':
      case 'createdTime':
      case 'lastEditedTime':
        return [
          ...RELATIVE_DATE_VALUES.map((relative) => panelRow({
            label: this.ctx.i18n.t(relativeValueLabelKey(relative)),
            testId: `database-filter-date-${relative}`,
            checked: value === relative,
            onClick: () => update({ value: relative }),
          })),
          panelInput({
            value: typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '',
            placeholder: 'YYYY-MM-DD',
            label: this.t('filterExactDate'),
            testId: 'database-filter-value',
            onInput: (text) => {
              if (/^\d{4}-\d{2}-\d{2}$/.test(text)) update({ value: text });
            },
          }),
        ];
      case 'number':
      case 'uniqueId':
        return [panelInput({
          value: typeof value === 'number' ? String(value) : '',
          placeholder: this.t('filterValuePlaceholder'),
          label: this.t('filterValue'),
          testId: 'database-filter-value',
          onInput: (text) => {
            const n = Number(text);

            update({ value: text.trim() === '' || !Number.isFinite(n) ? null : n });
          },
        })];
      case 'title':
      case 'text':
      case 'url':
      case 'richText':
      case 'email':
      case 'phone':
      case 'place':
        return [panelInput({
          value: typeof value === 'string' ? value : '',
          placeholder: this.t('filterValuePlaceholder'),
          label: this.t('filterValue'),
          testId: 'database-filter-value',
          onInput: (text) => update({ value: text }, true),
        })];
    }
  }

  /**
   * A relation filter: "This page" first on a row page (research/13 §1c), or
   * while chosen so it can be cleared, then the related database's rows.
   */
  private relationControls(property: PropertyDefinition, value: FilterConfig['value'], update: (patch: { value: string[] }) => void, thisPage: boolean): HTMLElement[] {
    const ids = idList(value);
    const pageDatabase = thisPage ? this.ctx.thisPageDatabase?.() ?? null : null;
    // Only a relation to the page's own database can hold the page's row.
    const page = ids.includes(THIS_PAGE_FILTER_VALUE) || (pageDatabase !== null && property.relation?.targetDatabaseId === pageDatabase)
      ? [panelRow({
        label: this.t('filterThisPage'),
        testId: 'database-filter-related-this-page',
        checked: ids.includes(THIS_PAGE_FILTER_VALUE),
        onClick: () => update({ value: ids.includes(THIS_PAGE_FILTER_VALUE) ? ids.filter((id) => id !== THIS_PAGE_FILTER_VALUE) : [...ids, THIS_PAGE_FILTER_VALUE] }),
      })]
      : [];

    return [...page, ...(this.ctx.relatedRows?.(property) ?? []).map((row) => panelRow({
      label: row.title === '' ? this.t('relationUntitled') : row.title,
      testId: `database-filter-related-${row.id}`,
      checked: ids.includes(row.id),
      onClick: () => update({ value: ids.includes(row.id) ? ids.filter((id) => id !== row.id) : [...ids, row.id] }),
    }))];
  }

  /**
   * A person filter: "Me" first (Notion API value `me`, resolved against the
   * people lever at query time), then everyone the host lists.
   */
  private personControls(value: FilterConfig['value'], update: (patch: { value: string[] }) => void): HTMLElement[] {
    const ids = idList(value);
    const toggle = (id: string): void => update({ value: ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id] });
    const me = panelRow({
      label: this.t('filterMe'),
      testId: 'database-filter-person-me',
      checked: ids.includes(ME_FILTER_VALUE),
      onClick: () => toggle(ME_FILTER_VALUE),
    });

    return [me, ...(this.ctx.people?.() ?? []).map((person) => panelRow({
      label: person.name,
      testId: `database-filter-person-${person.id}`,
      checked: ids.includes(person.id),
      onClick: () => toggle(person.id),
    }))];
  }

  private relativeControls(value: FilterConfig['value'], update: (patch: { value: string }) => void): HTMLElement[] {
    const span = parseRelativeSpan(value) ?? { direction: 'past' as const, count: 1, unit: 'week' as const };

    return [
      ...(['past', 'next'] as const).map((direction) => panelRow({
        label: this.t(`filterDirection${capital(direction)}`),
        testId: `database-filter-direction-${direction}`,
        checked: span.direction === direction,
        onClick: () => update({ value: formatRelativeSpan({ ...span, direction }) }),
      })),
      panelInput({
        value: String(span.count),
        placeholder: '1',
        label: this.t('filterCount'),
        testId: 'database-filter-count',
        onInput: (text) => {
          const count = Number(text);

          if (Number.isInteger(count) && count >= 1) update({ value: formatRelativeSpan({ ...span, count }) });
        },
      }),
      ...RELATIVE_DATE_UNITS.map((unit) => panelRow({
        label: this.t(`filterUnit${capital(unit)}`),
        testId: `database-filter-unit-${unit}`,
        checked: span.unit === unit,
        onClick: () => update({ value: formatRelativeSpan({ ...span, unit }) }),
      })),
    ];
  }

  // ─── Advanced filter ───

  /** `titled` false: the chip's popover, which Notion draws with no header (r18-adv-open.raw). */
  advanced(titled = true): PanelPage {
    // Keep rule ids stable until the first edit saves the tree.
    const view = this.ctx.view();
    const fallback = { ...emptyFilterTree(), filterRules: withEntryIds(view.filters) };
    const tree = (): FilterGroup => this.ctx.view().filterTree ?? fallback;
    const write = (next: FilterGroup, typing = false): void => this.ctx.updatePersonal({
      ...(view.filterTree === undefined ? { filters: [] } : {}),
      filterTree: next,
    }, typing ? { typing } : undefined);

    return {
      ...(titled ? { title: this.t('filterAdvanced') } : {}),
      // Empty, it is a menu at the table width. With rules it is a rule editor that fits them:
      // notion-motion.md Round 18 §2 (r18-adv-open.raw), 508.2 wide for one Name rule. At 290 the value and ⋯ fall off.
      get menu() {
        return tree().filterRules.length === 0 ? 'db-settings-advanced-filter' as const : undefined;
      },
      fitContent: true,
      build: (panel) => [
        ...this.groupRows(panel, tree(), 1, tree, write),
        panelSeparator(),
        panelRow({
          label: this.t('filterDeleteAdvanced'),
          testId: 'database-filter-delete-advanced',
          icon: IconTrash20,
          danger: true,
          onClick: () => {
            write({ ...tree(), filterRules: [] });
            panel.refresh();
          },
        }),
      ],
    };
  }

  private groupRows(
    panel: DatabasePanel,
    group: FilterGroup,
    layer: number,
    tree: () => FilterGroup,
    write: (next: FilterGroup, typing?: boolean) => void
  ): HTMLElement[] {
    const rows: HTMLElement[] = [];

    group.filterRules.forEach((node, index) => {
      const prefix = this.conjunctionLabel(panel, group, index, tree, write);

      if (isFilterGroup(node)) {
        const box = document.createElement('div');

        // notion-motion.md Round 19 §1 (r19-adv-groupmore.raw).
        const more = this.nodeMore(panel, node.id, { button: `database-filter-group-more-${node.id}`, menu: 'database-filter-group-more-menu', width: GROUP_MORE_WIDTH }, tree, write, (act) => [
          panelRow({
            label: this.t('filterTurnIntoFilter'),
            testId: 'database-filter-turn-into-filter',
            icon: IconReplace20,
            // Notion's was read on a group of one. Blok never drops rules, so a bigger group cannot turn.
            disabled: node.filterRules.length !== 1,
            onClick: () => act(() => unwrapFilterGroup(tree(), node.id)),
          }),
          panelRow({
            label: this.t('filterWrapInGroup'),
            description: this.t('filterWrapInGroupDescription'),
            testId: 'database-filter-wrap-in-group',
            icon: IconReplace20,
            disabled: !canGroupFilterNode(tree(), node.id),
            onClick: () => act(() => groupFilterNode(tree(), node.id, { id: nanoid(), conjunction: NEW_GROUP_CONJUNCTION })),
          }),
        ]);

        const line = document.createElement('div');

        more.setAttribute('data-blok-database-filter-group-more', '');
        box.setAttribute('data-blok-database-filter-group', '');
        box.setAttribute('data-blok-testid', `database-filter-group-${node.id}`);
        box.append(...this.groupRows(panel, node, layer + 1, tree, write));
        // notion-motion.md Round 19 §1 (r19-adv-group.raw): the box starts in the property column, its ⋯ in the rules' ⋯ column.
        line.setAttribute('data-blok-database-filter-group-line', '');
        line.append(prefix, box, more);
        rows.push(line);

        return;
      }
      rows.push(this.ruleLine(panel, node, prefix, tree, write));
    });

    const addRule = (): void => {
      write(addFilterRule(tree(), group.id, this.firstRule(group, tree())));
      panel.refresh();
    };
    const canAddGroup = layer < MAX_FILTER_DEPTH && filterGroupDepth(tree(), group.id) < MAX_FILTER_DEPTH;
    // notion-motion.md Round 18 §2 (r18-adv-addrule.raw): one "+ Add filter rule ⌄" button, its menu under it.
    // Round 20 §2 (r20-g-lvl3.png): a group that cannot hold a group gets a plain button that adds the rule at once.
    const add: HTMLElement = canAddGroup ? sortChevron(panelRow({
      label: this.t('filterAddRule'),
      testId: `database-filter-add-rule-${group.id}`,
      icon: IconPlus20,
      onClick: () => openFlyout(add, panel, 'database-filter-add-menu', ADD_MENU_WIDTH, (pick) => [
        // Round 19 §1 (r19-adv-two.raw): the rule comes at once as "Name · Contains", no property picker first.
        panelRow({
          label: this.t('filterAddRule'),
          testId: 'database-filter-add-rule',
          onClick: () => pick(addRule),
        }),
        panelRow({
          label: this.t('filterAddGroup'),
          description: this.t('filterAddGroupDescription'),
          testId: 'database-filter-add-group',
          onClick: () => pick(() => {
            // Round 19 §1 (r19-adv-group.raw): a new group holds one rule. Round 20 §5: its And/Or is the opposite of its parent's.
            write(addFilterGroup(tree(), group.id, { id: nanoid(), conjunction: group.conjunction === 'and' ? 'or' : 'and', filterRules: [this.firstRule(group, tree())] }));
            panel.refresh();
          }),
        }),
      ]),
    })) : panelRow({
      label: this.t('filterAddRule'),
      testId: `database-filter-add-rule-${group.id}`,
      icon: IconPlus20,
      onClick: addRule,
    });

    add.setAttribute('data-blok-database-filter-add-rule', '');
    rows.push(add);

    return rows;
  }

  /**
   * notion-motion.md Round 18 §2 (r18-adv-open.raw): "Where · property ⌄ · operator ⌄ · value · ⋯", edited in
   * place. The property and operator lists are flyouts under their buttons (r18-adv-prop.raw, r18-adv-op.raw).
   * A value that is not one text field (options, people, dates) still opens the rule page: Notion's is unread.
   */
  private ruleLine(
    panel: DatabasePanel,
    node: FilterConfig & { id: string },
    prefix: HTMLElement,
    tree: () => FilterGroup,
    write: (next: FilterGroup, typing?: boolean) => void
  ): HTMLElement {
    const id = node.id;
    const line = document.createElement('div');
    const property = this.property(node.propertyId);
    const save = (patch: Partial<Pick<FilterConfig, 'propertyId' | 'operator' | 'value'>>, typing = false): void => {
      write(updateFilterRule(tree(), id, patch), typing);
      panel.refresh();
    };
    const button = (testId: string, label: string, onClick: (self: HTMLElement) => void, icon?: string): HTMLElement => {
      const self: HTMLElement = sortChevron(panelRow({ label, testId, ...(icon !== undefined ? { icon } : {}), onClick: () => onClick(self) }));

      self.setAttribute('data-blok-database-filter-rule-button', '');

      return self;
    };
    // notion-motion.md Round 19 §1 (r19-adv-rulemore.raw): the menu sits under the ⋯.
    const more = this.nodeMore(panel, id, { button: `database-filter-rule-more-${id}`, menu: 'database-filter-rule-more-menu', width: RULE_MORE_WIDTH }, tree, write, (act) => [
      panelRow({
        label: this.t('filterTurnIntoGroup'),
        testId: 'database-filter-turn-into-group',
        icon: IconReplace20,
        disabled: !canGroupFilterNode(tree(), id),
        onClick: () => act(() => groupFilterNode(tree(), id, { id: nanoid(), conjunction: NEW_GROUP_CONJUNCTION })),
      }),
    ]);

    more.setAttribute('data-blok-database-filter-rule-more', '');
    line.setAttribute('data-blok-database-filter-rule', '');
    line.setAttribute('data-blok-testid', `database-filter-rule-${id}`);

    if (property === undefined) {
      line.append(prefix, panelText(this.t('filterGone')), more);

      return line;
    }
    const opKey = operatorLabelKey(property.type, node.operator);
    const filterable = this.ctx.schema().filter((p) => FILTERABLE_TYPES.includes(p.type));
    const ordered = [...filterable.filter((p) => p.type === 'title'), ...filterable.filter((p) => p.type !== 'title').sort((a, b) => a.name.localeCompare(b.name))];
    const propertyButton = button(`database-filter-rule-property-${id}`, property.name, (self) => {
      openFlyout(self, panel, 'database-filter-rule-property-picker', PROPERTY_FLYOUT_WIDTH, (pick) => ordered.map((p) => panelRow({
        label: p.name,
        icon: propertyGlyph(p, this.ctx.storedType),
        testId: `database-pick-property-${p.id}`,
        onClick: () => pick(() => {
          const { id: _fresh, ...condition } = defaultFilterFor(p);

          save(condition);
        }),
      })));
    }, propertyGlyph(property, this.ctx.storedType));
    const operatorButton = button(`database-filter-rule-operator-${id}`, opKey === undefined ? node.operator : this.ctx.i18n.t(opKey), (self) => {
      openFlyout(self, panel, 'database-filter-operator-picker', menuWidth('db-filter-operator-flyout', this.ctx.i18n.getLocale?.()), (pick) => operatorChoicesFor(property, node.operator).map((choice) => panelRow({
        label: this.ctx.i18n.t(choice.labelKey),
        testId: `database-filter-op-${choice.operator}`,
        checked: menuOperatorOf(node.operator) === choice.operator,
        onClick: () => pick(() => {
          const picked = operatorPick(property, choice.operator, node);

          // notion-motion.md Round 19 §1 (r19-adv-date*.raw): an advanced Date "Is" starts on Today.
          save(property.type === 'date' && choice.operator === 'equals' && (picked.value === null || picked.value === '') ? { ...picked, value: 'today' } : picked);
        }),
      })));
    });
    const controls = this.valueControls(property, node, (patch, typing) => {
      save(patch.operator === undefined ? patch : { ...patch, operator: keepLead(node.operator, patch.operator) }, typing);
    });
    const [only] = controls;

    line.append(prefix, propertyButton);
    // notion-motion.md Round 19 §1 (r19-adv-date*.raw): a Date row adds "Start date ⌄" before the operator.
    if (property.type === 'date') {
      const { lead, operator } = splitOperator(node.operator);

      const sideButton = button(`database-filter-rule-side-${id}`, this.t(lead === 'end' ? 'dateEnd' : 'dateStart'), (self) => {
        openFlyout(self, panel, 'database-filter-side-picker', menuWidth('db-filter-side-flyout', this.ctx.i18n.getLocale?.()), (pick) => (['start', 'end'] as const).map((side) => panelRow({
          label: this.t(side === 'end' ? 'dateEnd' : 'dateStart'),
          testId: `database-filter-side-${side}`,
          checked: (lead === 'end') === (side === 'end'),
          onClick: () => pick(() => save({ operator: joinOperator(side === 'end' ? 'end' : undefined, operator) })),
        })));
      });

      sideButton.setAttribute('data-blok-database-filter-rule-side', '');
      line.append(sideButton);
    }
    line.append(operatorButton);
    if (controls.length === 1 && only instanceof HTMLInputElement) {
      only.setAttribute('data-blok-testid', `database-filter-rule-value-${id}`);
      only.setAttribute('data-blok-database-filter-rule-value', '');
      // notion-motion.md Round 83 §5 (r83-n-af-one.raw): "Value" here; the simple chip keeps its own placeholder.
      only.placeholder = this.t('filterValue');
      line.append(only);
    } else if (controls.length > 0) {
      const valueText = (rule: Pick<FilterConfig, 'operator' | 'value'>): string => {
        const day = DATE_LIKE_TYPES.includes(property.type) && typeof rule.value === 'string' && ISO_DAY_VALUE.test(rule.value) ? rule.value : undefined;

        return day !== undefined ? longDay(day, editorLocale(this.ctx.i18n)) : filterValueText(rule, property, (key, vars) => this.ctx.i18n.t(key, vars), (person) => this.personName(person), (row) => this.ctx.relatedRows?.(property).find((r) => r.id === row)?.title, editorLocale(this.ctx.i18n));
      };
      const placeholder = this.ctx.i18n.t(VALUE_PLACEHOLDER_KEYS[property.type] ?? 'tools.database.filterValue');
      const shown = valueText(node);
      // notion-motion.md Round 23 §2 (r23-adv-btns.raw): a day editor gets "Custom date ⌄" before its "Select a date ⌄".
      // Not a relative span or a range: the flyout holds the day field and calendar (openRuleValueFlyout).
      const dayEditor = DATE_LIKE_TYPES.includes(property.type) && dateRuleControls(this.ctx, node, () => undefined) === undefined;
      const preset = RELATIVE_DATE_VALUES.find((relative) => relative === node.value);
      // notion-motion.md Round 20 §2 (r20-adv-st-val.raw), Round 39 §1 (r39-pm-nrules.png): picked options show as tokens.
      const paint = (self: HTMLElement, rule: Pick<FilterConfig, 'value'>, text: string): void => {
        const options = OPTION_TYPES.has(property.type) ? property.config?.options ?? [] : [];
        const tokens = idList(rule.value).flatMap((value) => options.filter((o) => o.id === value)).map((o) => optionPill(o, property.type));
        const label = self.querySelector('[data-blok-database-panel-label]');

        if (tokens.length > 0) label?.replaceChildren(...tokens);
        else if (label !== null) label.textContent = text || placeholder;
        if (tokens.length > 0) self.setAttribute('aria-label', text);
        else self.removeAttribute('aria-label');
        self.toggleAttribute('data-blok-database-filter-placeholder', text === '');
      };
      const valueButton = button(`database-filter-rule-value-${id}`, shown || placeholder, (self) => {
        openRuleValueFlyout(self, panel, this.ctx, () => findRule(tree(), id), (patch) => {
          write(updateFilterRule(tree(), id, patch.operator === undefined ? patch : { ...patch, operator: keepLead(findRule(tree(), id)?.operator ?? node.operator, patch.operator) }));
          // r23-adv-tab-btns.raw: the fixed-width day button reads a typed day at once, under the open flyout.
          // An option pick shows its token at once too: the flyout stays open (r20-adv-st-two.png).
          const rule = findRule(tree(), id);

          if (rule === undefined || !(dayEditor || OPTION_TYPES.has(property.type)) || RELATIVE_DATE_VALUES.some((relative) => relative === rule.value)) return;
          paint(self, rule, valueText(rule));
        });
      });

      paint(valueButton, node, shown);
      if (dayEditor) line.append(this.datePresetButton(panel, id, preset, save));
      // r22-adv-wk.raw: a preset leaves only the first button.
      if (!dayEditor || preset === undefined) line.append(valueButton);
      if (dayEditor) valueButton.setAttribute('data-blok-database-filter-rule-day', '');
    }
    line.append(more);

    return line;
  }

  /**
   * notion-motion.md Round 22 §2 (r22-adv-preset-rows.raw) and Round 23 §2 (r23-adv-preset.raw): a 180-wide presets
   * flyout under the button. Blok keeps its ✓ on the current row (user-approved). With a preset the button reads its name.
   */
  private datePresetButton(
    panel: DatabasePanel,
    id: string,
    preset: typeof RELATIVE_DATE_VALUES[number] | undefined,
    save: (patch: Partial<Pick<FilterConfig, 'value'>>) => void
  ): HTMLElement {
    const self: HTMLElement = sortChevron(panelRow({
      label: preset === undefined ? this.t('filterDateCustom') : this.ctx.i18n.t(relativeValueLabelKey(preset)),
      testId: `database-filter-rule-preset-${id}`,
      onClick: () => openFlyout(self, panel, 'database-filter-date-menu', DATE_PRESET_FLYOUT_WIDTH, (pick) => [
        ...RELATIVE_DATE_VALUES.map((relative) => panelRow({
          label: this.ctx.i18n.t(relativeValueLabelKey(relative)),
          testId: `database-filter-date-${relative}`,
          checked: preset === relative,
          onClick: () => pick(() => save({ value: relative })),
        })),
        // As in the simple popover (Round 22 §1, r22-d-t1-custom-ds.raw), Custom date clears the value.
        panelRow({
          label: this.t('filterDateCustom'),
          testId: 'database-filter-date-custom',
          checked: preset === undefined,
          onClick: () => pick(() => save({ value: null })),
        }),
      ]),
    }));

    self.setAttribute('data-blok-database-filter-rule-button', '');

    return self;
  }

  /** A rule's or group's ⋯: Remove (red), Duplicate, then the rows `extra` gives. A pick saves and redraws. */
  private nodeMore(
    panel: DatabasePanel,
    nodeId: string,
    ids: { button: string; menu: string; width: number },
    tree: () => FilterGroup,
    write: (next: FilterGroup) => void,
    extra: (act: (next: () => FilterGroup) => void) => HTMLElement[]
  ): HTMLElement {
    const more = document.createElement('button');

    more.type = 'button';
    more.setAttribute('data-blok-testid', ids.button);
    more.setAttribute('aria-label', this.t('tableMoreActions'));
    more.innerHTML = IconDotsHorizontal20;
    more.addEventListener('click', () => openFlyout(more, panel, ids.menu, ids.width, (pick) => {
      const act = (next: () => FilterGroup): void => pick(() => {
        write(next());
        panel.refresh();
      });

      return [
        panelRow({
          label: this.t('filterRemove'),
          testId: 'database-filter-remove',
          icon: IconTrash20,
          danger: true,
          onClick: () => act(() => removeFilterNode(tree(), nodeId)),
        }),
        panelRow({
          label: this.t('filterDuplicate'),
          testId: 'database-filter-duplicate',
          icon: IconCopy20,
          onClick: () => act(() => duplicateFilterNode(tree(), nodeId)),
        }),
        ...extra(act),
      ];
    }));

    return more;
  }

  /**
   * A new advanced rule on the property already in use: the last rule in `group`, else the
   * tree's first rule, else Name (Round 19 §1, Round 20 §2). Which rule Notion copies is unread.
   * Round 86 §1 #2 (r86-n-advrule-copy.raw): the new rule, and a new group's rule, also copy the
   * seed's operator and value, on any operator.
   */
  private firstRule(group: FilterGroup, tree: FilterGroup): FilterConfig & { id: string } {
    const filterable = this.ctx.schema().filter((p) => FILTERABLE_TYPES.includes(p.type));
    const seed = rulesOf(group).at(-1) ?? rulesOf(tree)[0];
    const property = filterable.find((p) => p.id === seed?.propertyId) ?? filterable.find((p) => p.type === 'title') ?? filterable[0];
    const { id: _id, ...condition } = defaultFilterFor(property);

    if (seed !== undefined && seed.propertyId === property.id) {
      return { id: nanoid(), ...condition, operator: seed.operator, value: structuredClone(seed.value) };
    }

    return { id: nanoid(), ...condition };
  }

  /** "Where" on the first rule, the And/Or choice on the second, plain text after (research/08). */
  private conjunctionLabel(
    panel: DatabasePanel,
    group: FilterGroup,
    index: number,
    tree: () => FilterGroup,
    write: (next: FilterGroup) => void
  ): HTMLElement {
    if (index === 0) {
      const where = panelText(this.t('filterWhere'));

      // notion-motion.md Round 25 §3: "Where" ends where And/Or ends. Rows 3+ keep their plain word (position unread).
      where.setAttribute('data-blok-database-filter-where', '');

      return where;
    }
    const label = this.t(group.conjunction === 'or' ? 'filterOr' : 'filterAnd');

    if (index > 1) return panelText(label);

    // notion-motion.md Round 19 §1 (r19-adv-andor.raw): a flyout under the button, two rows with a hint each.
    // Blok marks the current one with a checkmark; Notion only tints it.
    const button: HTMLElement = sortChevron(panelRow({
      label,
      testId: `database-filter-conjunction-${group.id}`,
      onClick: () => openFlyout(button, panel, 'database-filter-conjunction-picker', CONJUNCTION_FLYOUT_WIDTH, (pick) => (['and', 'or'] as const).map((conjunction) => panelRow({
        label: this.t(conjunction === 'or' ? 'filterOr' : 'filterAnd'),
        description: this.t(conjunction === 'or' ? 'filterOrDescription' : 'filterAndDescription'),
        testId: `database-filter-conjunction-${conjunction}`,
        checked: group.conjunction === conjunction,
        onClick: () => pick(() => {
          write(setFilterConjunction(tree(), group.id, conjunction));
          panel.refresh();
        }),
      }))),
    }));

    button.setAttribute('data-blok-database-filter-conjunction', '');
    // Round 25 §3 (r25-or-btn.raw): And/Or sizes to its word and ends where "Where" ends, so a cell holds the column.
    const cell = document.createElement('span');

    cell.setAttribute('data-blok-database-filter-conjunction-cell', '');
    cell.append(button);

    return cell;
  }

  // ─── Sorts ───

  sorts(): PanelPage {
    const pickState = queryState();
    const empty = (): boolean => this.ctx.view().sorts.length === 0;
    const t = (key: string): string => this.t(key);

    // notion-motion.md Round 9 (r9-vs-sort.raw): with no sort yet the page reads "New sort".
    return {
      menu: 'db-view-settings-sort',
      get title() {
        return t(empty() ? 'sortNew' : 'settingsSort');
      },
      get name() {
        return empty() ? 'pick' : undefined;
      },
      build: (panel) => {
        const schema = this.ctx.schema();
        const sorts = withEntryIds(this.ctx.view().sorts);
        const write = (next: SortConfig[]): void => {
          this.ctx.updatePersonal({ sorts: next });
          panel.refresh();
        };

        // findings V15: with no sort yet, the page is the property picker.
        if (sorts.length === 0) {
          return this.propertyPicker(pickState, GROUPABLE_TYPES, (property) => write([{ id: nanoid(), propertyId: property.id, direction: 'asc' }]), { placeholder: this.t('sortByPlaceholder') });
        }
        const items = sorts.flatMap((sort) => {
          const property = schema.find((p) => p.id === sort.propertyId);

          if (property === undefined) return [];
          const line = document.createElement('div');
          // Notion's "Remove sort rule" is an icon-only × (research/26 §3a).
          const remove = panelRow({
            label: this.t('sortRemove'),
            testId: `database-sort-remove-${sort.id}`,
            icon: IconCross20,
            onClick: () => write(sorts.filter((s) => s.id !== sort.id)),
          });

          remove.querySelector('[data-blok-database-panel-label]')?.remove();
          remove.setAttribute('aria-label', this.t('sortRemove'));
          remove.setAttribute('data-blok-database-sort-remove', '');
          line.setAttribute('data-blok-database-sort-row', '');
          line.setAttribute('data-blok-testid', `database-sort-row-${sort.id}`);
          // notion-motion.md Round 17 §5: both buttons open a flyout under them; the page stays.
          const propertyButton: HTMLElement = sortChevron(panelRow({
            label: property.name,
            testId: `database-sort-property-${sort.id}`,
            icon: propertyGlyph(property, this.ctx.storedType),
            onClick: () => openSortPropertyFlyout(
              propertyButton,
              panel,
              schema.filter((p) => GROUPABLE_TYPES.includes(p.type)),
              (picked) => write(withEntryIds(this.ctx.view().sorts).map((s) => (s.id === sort.id ? { ...s, propertyId: picked.id } : s))),
              this.ctx.storedType
            ),
          }));
          const directionButton: HTMLElement = sortChevron(panelRow({
            label: this.ctx.i18n.t(sortDirectionLabelKey(property.type, sort.direction)),
            testId: `database-sort-direction-${sort.id}`,
            onClick: () => openSortDirectionFlyout(
              directionButton,
              panel,
              (key) => this.ctx.i18n.t(key),
              property,
              sort.direction,
              (direction) => write(withEntryIds(this.ctx.view().sorts).map((s) => (s.id === sort.id ? { ...s, direction } : s)))
            ),
          }));

          line.append(propertyButton, directionButton, remove);

          return [{ id: sort.id, element: line }];
        });

        return [
          panelReorderList({
            testId: 'database-sorts-list',
            handleLabel: this.t('settingsDragToReorder'),
            items,
            onMove: (id, beforeId) => {
              const moving = sorts.find((s) => s.id === id);
              const rest = sorts.filter((s) => s.id !== id);
              const at = beforeId === null ? rest.length : rest.findIndex((s) => s.id === beforeId);

              if (moving !== undefined) write([...rest.slice(0, at), moving, ...rest.slice(at)]);
            },
          }),
          // notion-motion.md Round 17 §5: gone once every property is sorted.
          ...(schema.some((p) => GROUPABLE_TYPES.includes(p.type) && !sorts.some((s) => s.propertyId === p.id)) ? [panelRow({
            label: this.t('sortAdd'),
            testId: 'database-sort-add',
            muted: true,
            icon: IconPlus20,
            onClick: () => panel.push(this.pickProperty(this.t('sortAdd'), GROUPABLE_TYPES, (property) => {
              this.ctx.updatePersonal({ sorts: [...sorts, { id: nanoid(), propertyId: property.id, direction: 'asc' }] });
              panel.back();
            }, { measured: true, used: () => sorts.map((sort) => sort.propertyId) })),
          })] : []),
          panelRow({
            label: this.t('sortDeleteAll'),
            testId: 'database-sort-delete-all',
            muted: true,
            icon: IconTrash20,
            danger: true,
            disabled: sorts.length === 0,
            onClick: () => write([]),
          }),
        ];
      },
    };
  }

  // ─── Group ───

  /** `sub` edits the board's sub-grouping: `subGroupBy`, `subGroupSettings` and `sub:` group states. */
  group(sub: boolean): PanelPage {
    const settingsKey = sub ? 'subGroupSettings' : 'groupSettings';
    const settings = (): GroupSettings => this.ctx.view()[settingsKey] ?? {};
    const setSettings = (patch: Partial<GroupSettings>): void =>
      this.ctx.updateView({ [settingsKey]: { ...settings(), ...patch } });
    const stateKey = (key: string): string => (sub ? `sub:${key}` : key);
    const pickState = queryState();

    const ungrouped = (): boolean => this.property(sub ? this.ctx.view().subGroupBy : this.ctx.view().groupBy) === undefined;
    const t = (key: string): string => this.t(key);

    // notion-motion.md Round 10 "Group by list": ungrouped, the page is the property list titled "Group by".
    return {
      menu: sub ? 'db-settings-subgroup' : 'db-view-settings-group',
      get title() {
        if (sub) return t(ungrouped() ? 'subGroupBy' : 'settingsSubGroup');

        return t(ungrouped() ? 'groupBy' : 'settingsGroup');
      },
      get name() {
        if (sub) return ungrouped() ? 'sub-pick' : undefined;

        return ungrouped() ? 'pick' : 'group';
      },
      build: (panel) => {
        const view = this.ctx.view();
        const property = this.property(sub ? view.subGroupBy : view.groupBy);
        const disabled = !this.shared;

        // findings V15 (26-notion-group.png): ungrouped, the page is None, then the property picker.
        // Round 82 §3 (r82-n-a2-subgroup.raw): with no sub-group, Sub-group opens the same way.
        if (property === undefined) {
          return this.propertyPicker(pickState, GROUPABLE_TYPES, (picked) => {
            this.ctx.updateView(sub ? subGroupByChange(this.ctx.view(), picked) : groupByChange(this.ctx.view(), picked));
            panel.refresh();
          }, {
            disabled,
            leading: () => [panelRow({ label: this.t('settingsNone'), testId: sub ? 'database-subgroup-none' : 'database-group-none', checked: true, onClick: () => undefined })],
          });
        }
        const refreshAfter = (write: () => void): (() => void) => () => {
          write();
          panel.refresh();
        };
        const rows: HTMLElement[] = [
          panelRow({
            label: this.t(sub ? 'subGroupBy' : 'groupBy'),
            testId: sub ? 'database-subgroup-by' : 'database-group-by',
            value: property.name,
            opensPage: true,
            disabled,
            onClick: () => panel.push(this.pickProperty(this.t(sub ? 'subGroupBy' : 'groupBy'), GROUPABLE_TYPES, (picked) => {
              this.ctx.updateView(sub ? subGroupByChange(this.ctx.view(), picked) : groupByChange(this.ctx.view(), picked));
              panel.back();
            }, { measured: true })),
          }),
        ];

        if (property.type === 'status' && !sub) {
          const statusBy = view.groupByStatus ?? 'option';

          rows.push(panelRow({
            label: this.t('groupStatusBy'),
            testId: 'database-group-status-by',
            value: this.t(statusBy === 'group' ? 'groupStatusGroup' : 'groupStatusOption'),
            opensPage: true,
            disabled,
            onClick: () => panel.push({
              title: this.t('groupStatusBy'),
              build: (inner) => (['group', 'option'] as const).map((by) => panelRow({
                label: this.t(by === 'group' ? 'groupStatusGroup' : 'groupStatusOption'),
                testId: `database-group-status-by-${by}`,
                checked: (this.ctx.view().groupByStatus ?? 'option') === by,
                onClick: () => {
                  this.ctx.updateView({ groupByStatus: by });
                  inner.back();
                },
              })),
            }),
          }));
        }
        rows.push(...this.groupTypeRows(panel, property, settings, setSettings, disabled));
        const sortChoices = groupSortChoices(property.type);

        if (sortChoices.length > 0) {
          const current = settings().sort ?? defaultGroupSort(property.type);

          rows.push(panelRow({
            label: this.t('groupSort'),
            testId: 'database-group-sort',
            value: this.t(sortChoices.find(([sort]) => sort === current)?.[1] ?? 'groupSortManual'),
            opensPage: true,
            disabled,
            onClick: () => panel.push({
              title: this.t('groupSort'),
              build: (inner) => sortChoices.map(([sort, key]) => panelRow({
                label: this.t(key),
                testId: `database-group-sort-${sort}`,
                checked: (settings().sort ?? defaultGroupSort(property.type)) === sort,
                onClick: () => {
                  setSettings({ sort });
                  inner.back();
                },
              })),
            }),
          }));
        }
        rows.push(panelSwitch({
          label: this.t('groupHideEmpty'),
          testId: 'database-group-hide-empty',
          checked: settings().hideEmptyGroups === true,
          disabled,
          onToggle: (next) => setSettings({ hideEmptyGroups: next }),
        }));
        if (view.type === 'board' && !sub && (property.type === 'select' || property.type === 'multiSelect' || property.type === 'status')) {
          rows.push(panelSwitch({
            label: this.t('groupColorColumns'),
            testId: 'database-group-color-columns',
            checked: settings().colorColumns !== false,
            disabled,
            onToggle: (next) => setSettings({ colorColumns: next }),
          }));
        }

        const groups = this.ctx.groups(sub);
        const hidden = (key: string): boolean =>
          isGroupHidden(this.ctx.view(), stateKey(key));
        const allHidden = groups.length > 0 && groups.every((g) => hidden(g.key));

        // notion-motion.md, Round 8c "Hidden groups": Hide all on the Groups label, then each group's pill and eye.
        const header = document.createElement('div');
        const hideAll = document.createElement('button');

        header.setAttribute('data-blok-database-property-visibility-header', '');
        hideAll.type = 'button';
        hideAll.setAttribute('data-blok-database-property-hide-all', '');
        hideAll.setAttribute('data-blok-testid', 'database-group-hide-all');
        hideAll.textContent = this.t(allHidden ? 'groupShowAll' : 'groupHideAll');
        hideAll.disabled = disabled;
        hideAll.addEventListener('click', refreshAfter(() => this.ctx.updateView({
          ...withGroupFlags(this.ctx.view(), groups.map((g) => stateKey(g.key)), { hidden: !allHidden }),
        })));
        header.append(panelLabel(this.t('groupGroups')), hideAll);
        rows.push(panelSeparator(), header);
        const groupRow = (group: ViewGroupEntry): HTMLElement => {
          const row = this.groupVisibilityRow(group, hidden(group.key), disabled, refreshAfter(() => this.ctx.updateView({
            ...withGroupFlags(this.ctx.view(), [stateKey(group.key)], { hidden: !hidden(group.key) }),
          })), view.type === 'board' && !sub ? {
            pinned: isGroupPinned(this.ctx.view(), group.key),
            onToggle: refreshAfter(() => this.ctx.updateView({
              ...withGroupFlags(this.ctx.view(), [group.key], { pinned: !isGroupPinned(this.ctx.view(), group.key) }),
            })),
          } : undefined);

          // Round 82: Status group names keep 14/400, the rest are 14/500 (database.css).
          row.toggleAttribute('data-status', property.type === 'status');

          return row;
        };
        // notion-motion.md Round 82 (r82-n-a2-hidden-eye.raw): hidden groups are listed last. The saved order stays.
        const sections = [groups.filter((g) => !hidden(g.key)), groups.filter((g) => hidden(g.key))].filter((section) => section.length > 0);
        const mover = sub || disabled ? undefined : this.ctx.moveGroup;

        if (mover === undefined || !mover.enabled()) {
          rows.push(...sections.flat().map(groupRow));
        } else {
          // Round 92 §1 #4: every row has a handle, hidden ones too (Round 23, r23-grp.raw). Shown and hidden rows
          // are two lists: their neighbours across the split are not neighbours in the saved order.
          rows.push(...sections.map((section) => panelReorderList({
            testId: 'database-group-list',
            handleLabel: this.t('settingsDragToReorder'),
            // dnd lab db-group-reorder-in-menu: Notion's "No Stage" has a handle and moves like any group.
            items: section.map((group) => ({ id: group.key, element: groupRow(group) })),
            onMove: (key, beforeKey) => {
              const rest = section.map((group) => group.key).filter((other) => other !== key);
              const after = beforeKey === null ? rest.at(-1) : rest[rest.indexOf(beforeKey) - 1];

              mover.move(key, beforeKey, after ?? null);
              panel.refresh();
            },
          })));
        }
        if (view.type !== 'board' || sub) {
          rows.push(panelSeparator(), panelRow({
            label: this.t('groupRemove'),
            testId: sub ? 'database-subgroup-remove' : 'database-group-remove',
            icon: IconTrash20,
            danger: true,
            disabled,
            onClick: () => {
              this.ctx.updateView(sub ? { subGroupBy: undefined } : { groupBy: undefined });
              panel.back();
            },
          }));
        }

        return rows;
      },
    };
  }

  /**
   * research/22 §7, shots 37/38: "Number by" opens its own page, and the Range
   * fields sit there, never on the Group page. Notion's Range page shows no
   * Unique/Range rows; how it switches back is unmeasured, so Blok keeps them.
   */
  private numberByRow(
    panel: DatabasePanel,
    settings: () => GroupSettings,
    set: (patch: Partial<GroupSettings>) => void,
    disabled: boolean
  ): HTMLElement {
    const choices = [['unique', 'groupNumberUnique'], ['range', 'groupNumberRange']] as const;
    const numberBy = (): 'unique' | 'range' => settings().numberBy ?? 'unique';

    return panelRow({
      label: this.t('groupNumberBy'),
      testId: 'database-group-number-by',
      value: this.t(numberBy() === 'range' ? 'groupNumberRange' : 'groupNumberUnique'),
      opensPage: true,
      disabled,
      onClick: () => panel.push({
        title: this.t('groupNumberBy'),
        returnFocus: 'database-group-number-by',
        build: (inner) => {
          const rows: HTMLElement[] = choices.map(([value, key]) => panelRow({
            label: this.t(key),
            testId: `database-group-number-by-${value}`,
            checked: numberBy() === value,
            disabled,
            onClick: () => {
              set({ numberBy: value });
              inner.refresh();
            },
          }));

          if (numberBy() === 'range') rows.push(...this.rangeFields(settings(), set));

          return rows;
        },
      }),
    });
  }

  private rangeFields(settings: GroupSettings, set: (patch: Partial<GroupSettings>) => void): HTMLElement[] {
    const defaults = { rangeStart: DEFAULT_RANGE.start, rangeEnd: DEFAULT_RANGE.end, rangeSize: DEFAULT_RANGE.size };
    const current = { ...settings };
    // rangeOf, as the group keys and names use, so the line matches the real groups.
    const example = (): string => {
      const { start, size } = rangeOf(current);

      return this.t('groupRangeExample', { start, middle: start + size, end: start + 2 * size });
    };
    const note = panelText(example());

    note.setAttribute('data-blok-testid', 'database-group-range-example');

    const numberInput = (field: 'rangeStart' | 'rangeEnd' | 'rangeSize', labelKey: string): HTMLElement => panelInput({
      value: String(typeof settings[field] === 'number' ? settings[field] : defaults[field]),
      placeholder: this.t(labelKey),
      label: this.t(labelKey),
      testId: `database-group-${field}`,
      onInput: (text) => {
        const n = Number(text);

        if (text.trim() === '' || !Number.isFinite(n)) return;
        current[field] = n;
        note.textContent = example();
        set({ [field]: n });
      },
    });
    const pair = document.createElement('div');
    const dash = document.createElement('span');

    pair.setAttribute('data-blok-database-range-pair', '');
    dash.setAttribute('aria-hidden', 'true');
    dash.textContent = '–';
    pair.append(numberInput('rangeStart', 'groupRangeStart'), dash, numberInput('rangeEnd', 'groupRangeEnd'));

    return [panelLabel(this.t('groupRange')), pair, panelLabel(this.t('groupRangeEvery')), numberInput('rangeSize', 'groupRangeEvery'), note];
  }

  private groupTypeRows(
    panel: DatabasePanel,
    property: PropertyDefinition,
    liveSettings: () => GroupSettings,
    set: (patch: Partial<GroupSettings>) => void,
    disabled: boolean
  ): HTMLElement[] {
    const settings = liveSettings();
    const choice = <K extends keyof GroupSettings>(
      testId: string,
      labelKey: string,
      field: K,
      options: ReadonlyArray<readonly [NonNullable<GroupSettings[K]>, string]>,
      fallback: NonNullable<GroupSettings[K]>
    ): HTMLElement => {
      const current = settings[field] ?? fallback;

      return panelRow({
        label: this.t(labelKey),
        testId,
        value: this.t(options.find(([value]) => value === current)?.[1] ?? labelKey),
        opensPage: true,
        disabled,
        onClick: () => panel.push({
          title: this.t(labelKey),
          build: (inner) => options.map(([value, key]) => panelRow({
            label: this.t(key),
            testId: `${testId}-${String(value)}`,
            checked: (settings[field] ?? fallback) === value,
            onClick: () => {
              set({ [field]: value });
              inner.back();
            },
          })),
        }),
      });
    };

    switch (property.type) {
      case 'date':
        return [
          choice('database-group-date-by', 'groupDateBy', 'dateBy', [
            ['relative', 'groupDateRelative'], ['day', 'groupDateDay'], ['week', 'groupDateWeek'], ['month', 'groupDateMonth'], ['year', 'groupDateYear'],
          ], 'relative'),
          // Round 84b §3, Round 85c §2: Notion shows it for Week only.
          ...(settings.dateBy !== 'week'
            ? []
            : [choice('database-group-week-start', 'groupWeekStart', 'weekStart', [[0, 'groupWeekSunday'], [1, 'groupWeekMonday']], 0)]),
        ];
      case 'number':
        return [this.numberByRow(panel, liveSettings, set, disabled)];
      case 'title':
      case 'text':
      case 'url':
      case 'email':
      case 'phone':
        return [choice('database-group-text-by', 'groupTextBy', 'textBy', [['exact', 'groupTextExact'], ['alphabet', 'groupTextAlphabet']], 'exact')];
      case 'createdTime':
      case 'lastEditedTime':
        return [
          choice('database-group-date-by', 'groupDateBy', 'dateBy', [
            ['relative', 'groupDateRelative'], ['day', 'groupDateDay'], ['week', 'groupDateWeek'], ['month', 'groupDateMonth'], ['year', 'groupDateYear'],
          ], 'relative'),
        ];
      // research/08: select, multi-select, checkbox and person have no "by" row; status's
      // "Status by" is built by the caller because it writes the view, not these settings.
      case 'select':
      case 'multiSelect':
      case 'status':
      case 'checkbox':
      case 'person':
      case 'createdBy':
      case 'lastEditedBy':
      case 'relation':
        return [];
      // Not groupable (GROUPABLE_TYPES): Notion leaves Files and ID out of "Group by".
      case 'files':
      case 'uniqueId':
      case 'richText':
      // The panel gets formula and rollup as their result type.
      case 'formula':
      case 'rollup':
      case 'button':
      case 'place':
      case 'verification':
        return [];
    }
  }

  // ─── Conditional color ───

  /**
   * A color rule card's head, the simple filter popover's (notion-motion.md Round 20 §4, r20-cc-sel.raw):
   * "Select is not empty ⌄", the operator in a 190-wide flyout, then a trash that deletes at once.
   * A Date rule leads with "Start date ⌄" and a Name rollup with "any ⌄", as the advanced filter's rule.
   */
  private colorRuleHeader(
    panel: DatabasePanel,
    rule: ColorRule,
    property: PropertyDefinition | undefined,
    disabled: boolean,
    update: (change: Partial<ColorRule>) => void,
    remove: () => void
  ): HTMLElement {
    const header = document.createElement('div');
    const lead = document.createElement('span');
    const trash = document.createElement('button');
    // A flyout list under the button, 190 wide, as the filter popover's operator (Round 18 §2).
    const headerButton = (testId: string, label: string, flyoutId: string, rows: (pick: (write: () => void) => void) => HTMLElement[]): HTMLButtonElement => {
      const button = document.createElement('button');
      const text = document.createElement('span');
      const chevron = document.createElement('span');

      button.type = 'button';
      button.disabled = disabled;
      button.setAttribute('data-blok-database-chip-operator', '');
      button.setAttribute('data-blok-testid', testId);
      text.setAttribute('data-blok-database-chip-operator-label', '');
      text.textContent = label;
      chevron.setAttribute('aria-hidden', 'true');
      chevron.innerHTML = IconChevronDown16;
      button.append(text, chevron);
      // notion-motion.md Round 22 §6 (r22-flip-cc-op.raw): above the button, its bottom on the button's top, when it does not fit below.
      button.addEventListener('click', () => openFlyout(button, panel, flyoutId, OPERATOR_FLYOUT_WIDTH, rows, { flip: true }));

      return button;
    };
    const choice = (testId: string, label: string, checked: boolean, change: Partial<ColorRule>, pick: (write: () => void) => void): HTMLElement => panelRow({
      label,
      testId,
      checked,
      onClick: () => pick(() => {
        update(change);
        panel.refresh();
      }),
    });

    // notion-motion.md Round 21 §1: the name is plain text before the buttons, not inside one.
    const name = (): HTMLElement => {
      const span = marked(document.createElement('span'), 'data-blok-database-color-rule-name');

      span.textContent = property?.name ?? '';

      return span;
    };

    header.setAttribute('data-blok-database-chip-header', '');
    header.setAttribute('data-blok-database-color-rule-header', '');
    lead.setAttribute('data-blok-database-color-rule-lead', '');
    if (property === undefined) {
      lead.textContent = this.t('filterGone');
    } else {
      const { lead: part, operator: inner } = splitOperator(rule.operator);
      const opKey = operatorLabelKey(property.type, rule.operator);
      // r21-cc-date-cc.raw: "Date is not empty" until the operator takes a value; an End date side keeps its button.
      const plainDate = property.type === 'date' && part !== 'end' && !operatorNeedsValue(rule.operator);

      header.toggleAttribute('data-blok-database-color-rule-plain-date', plainDate);
      if (plainDate) {
        lead.append(name());
      } else if (property.type === 'date') {
        lead.append(headerButton(`database-color-side-${rule.id}`, this.t(part === 'end' ? 'dateEnd' : 'dateStart'), 'database-filter-side-picker', (pick) => (['start', 'end'] as const).map((side) =>
          choice(`database-filter-side-${side}`, this.t(side === 'end' ? 'dateEnd' : 'dateStart'), (part === 'end') === (side === 'end'), { operator: joinOperator(side === 'end' ? 'end' : undefined, inner) }, pick))));
      } else if (isQuantifiedText(property, rule.operator) || isQuantifiedNumber(property, rule.operator)) {
        const quantifier = headerButton(`database-color-quantifier-${rule.id}`, this.ctx.i18n.t(`tools.database.filterOperator.${part ?? 'any'}`).toLocaleLowerCase(), 'database-filter-quantifier-picker', (pick) => quantifierChoices().map((q) =>
          choice(`database-filter-quantifier-${q.operator}`, this.ctx.i18n.t(q.labelKey), (part ?? 'any') === q.operator, { operator: joinOperator(q.operator, inner) }, pick)));

        // notion-motion.md Round 74 §4: a Number rollup's "any" is 400. A Text rollup's weight is unmeasured.
        lead.append(isQuantifiedNumber(property, rule.operator) ? marked(quantifier, 'data-blok-database-color-rule-quantifier') : quantifier);
      }
      lead.append(headerButton(`database-color-operator-${rule.id}`, (opKey === undefined ? rule.operator : this.ctx.i18n.t(opKey)).toLocaleLowerCase(), 'database-filter-operator-picker', (pick) => colorRuleOperatorChoices(property, rule.operator).map((c) =>
        choice(`database-filter-op-${c.operator}`, this.ctx.i18n.t(c.labelKey), menuOperatorOf(rule.operator) === c.operator, quantified(property, operatorPick(property, c.operator, rule)), pick))));
      if (property.type !== 'date') lead.prepend(name());
    }
    trash.type = 'button';
    trash.disabled = disabled;
    trash.setAttribute('data-blok-database-color-rule-delete', '');
    trash.setAttribute('data-blok-testid', `database-color-delete-${rule.id}`);
    trash.setAttribute('aria-label', this.t('colorDelete'));
    trash.innerHTML = IconTrash16;
    trash.addEventListener('click', remove);
    header.append(lead, trash);

    return header;
  }

  /**
   * The value under a color rule's head when its operator takes one (notion-motion.md Round 20 §4,
   * r20-cc-is.raw): a text field inline, anything else a field that opens the advanced filter's value flyout.
   * A color rule reads no row page, so "This page" is never offered.
   */
  private colorRuleValue(
    panel: DatabasePanel,
    rule: ColorRule,
    property: PropertyDefinition,
    disabled: boolean,
    read: () => ColorRule | undefined,
    update: (change: Partial<ColorRule>) => void
  ): HTMLElement[] {
    const save = (change: Partial<Pick<FilterConfig, 'operator' | 'value'>>): void => update(change.operator === undefined ? change : { ...change, operator: keepLead(read()?.operator ?? rule.operator, change.operator) });
    const controls = this.valueControls(property, rule, save, false);
    const [only] = controls;

    if (controls.length === 0) return [];
    // r21-cc-num-field.raw: Text and Number type into a 232x28 box; Number "=" puts a "=" before the input.
    if (controls.length === 1 && only instanceof HTMLInputElement) {
      const box = marked(marked(document.createElement('label'), 'data-blok-database-color-rule-field'), 'data-blok-database-color-rule-box');

      only.disabled = disabled;
      only.setAttribute('data-blok-testid', `database-color-value-${rule.id}`);
      only.setAttribute('data-blok-database-color-rule-value', '');
      only.setAttribute('data-blok-database-color-rule-input', '');
      const symbol = property.type === 'number' ? COMPARE_SYMBOLS[menuOperatorOf(rule.operator)] : undefined;

      if (symbol !== undefined) {
        const prefix = marked(document.createElement('span'), 'data-blok-database-color-rule-prefix');

        prefix.setAttribute('aria-hidden', 'true');
        prefix.textContent = symbol;
        box.append(prefix);
      }
      box.append(only);

      return [box];
    }
    // r20-cc-is.raw: a 240×34 button holds the 232×30 field. The flyout opens under it, or above when it does not fit (r21-cc-date-val.raw).
    const button = document.createElement('button');
    const field = document.createElement('span');
    const label = marked(document.createElement('span'), 'data-blok-database-color-rule-text');
    const text = filterValueText(rule, property, (key, vars) => this.ctx.i18n.t(key, vars), (person) => this.personName(person), (row) => this.ctx.relatedRows?.(property).find((r) => r.id === row)?.title, editorLocale(this.ctx.i18n));
    const scoped: ViewSettingsContext = { ...this.ctx, thisPageDatabase: () => null };

    button.type = 'button';
    button.disabled = disabled;
    button.setAttribute('data-blok-database-color-rule-value', '');
    button.setAttribute('data-blok-testid', `database-color-value-${rule.id}`);
    button.toggleAttribute('data-empty', text === '');
    field.setAttribute('data-blok-database-color-rule-field', '');
    // r20-cc-is.raw, notion-motion.md Round 21 §1: the measured picker types read "Select..." while empty.
    // Other types are unmeasured and keep "Value".
    label.textContent = text !== '' ? text : this.t(SELECT_PLACEHOLDER_TYPES.includes(property.type) ? 'colorValuePlaceholder' : 'filterValue');
    // r20-cc-red.png, r21-cc-st-picked.png: Select and Status picks show as option tokens.
    if (property.type === 'select' || property.type === 'status') {
      const picked: unknown[] = Array.isArray(rule.value) ? rule.value : [];
      const tokens = (property.config?.options ?? []).filter((option) => picked.includes(option.id)).map((option) => createOptionPill(option));

      if (tokens.length > 0) label.replaceChildren(...tokens);
    }
    field.append(label);
    // r20-cc-is-parts.raw, r104-n-cc-5types-light.raw: the field ends in a 16x16 ⌄. Other types are unread.
    if (CHEVRON_VALUE_TYPES.includes(property.type)) {
      const chevron = marked(document.createElement('span'), 'data-blok-database-color-rule-chevron');

      chevron.setAttribute('aria-hidden', 'true');
      chevron.innerHTML = IconChevronDown16;
      field.append(chevron);
    }
    button.append(field);
    button.addEventListener('click', () => openRuleValueFlyout(button, panel, scoped, read, save, menuWidth('db-filter-value-flyout', this.ctx.i18n.getLocale?.()), COLOR_VALUE_FLYOUT_GAP, true));

    return [button];
  }

  /**
   * notion-motion.md Round 20 §4 (r20-cc-bg.raw, r20-cc-swatches.raw): a 190-wide flyout under the value.
   * A Select rule first gets a focused "Match option" switch and a divider; then 10 swatches with no names,
   * hinted "Blue background". A pick closes it. Blok marks the current swatch with a neutral ring, not
   * Notion's blue one (no-blue law); the switch stays blue (approved).
   */
  private colorPicker(
    anchor: HTMLButtonElement,
    panel: DatabasePanel,
    property: PropertyDefinition | undefined,
    current: () => string | undefined,
    write: (color: string) => void
  ): void {
    const picker = openFlyout(anchor, panel, 'database-color-background-picker', COLOR_PICKER_WIDTH, (pick) => {
      const grid = document.createElement('div');

      grid.setAttribute('data-blok-database-color-swatches', '');
      grid.append(...COLORS.map((color) => {
        const swatch = document.createElement('button');
        const chip = document.createElement('span');
        const hint = this.t('colorBackgroundHint', { color: this.t(`color${capital(color)}`) });

        swatch.type = 'button';
        swatch.setAttribute('data-blok-database-color-swatch', '');
        swatch.setAttribute('data-color', color);
        swatch.setAttribute('data-blok-testid', `database-color-pick-${color}`);
        swatch.setAttribute('aria-label', hint);
        swatch.setAttribute('aria-pressed', String(current() === color));
        chip.setAttribute('data-blok-database-color-chip', '');
        chip.setAttribute('data-color', color);
        swatch.append(chip);
        onHover(swatch, hint);
        swatch.addEventListener('click', () => pick(() => write(color)));

        return swatch;
      }));
      if (property === undefined || !MATCH_OPTION_TYPES.includes(property.type)) return [grid];

      // Turning it off is unmeasured: the rule takes Default, the first swatch.
      return [panelSwitch({
        label: this.t(matchOptionLabelKey(property)),
        testId: 'database-color-match-option',
        checked: current() === MATCH_OPTION_COLOR,
        onToggle: (on) => pick(() => write(on ? MATCH_OPTION_COLOR : 'default')),
      }), panelSeparator(), grid];
    // notion-motion.md Round 22 §6 (r22-flip-cc-bg.raw, r22-flip-cc-bg2.raw): above the value when it does not fit below.
    }, { flip: true });

    picker.root.querySelector<HTMLElement>('[data-blok-testid="database-color-match-option"]')?.focus();
  }


  private colors(): PanelPage {
    const rules = (): ColorRule[] => this.ctx.view().colorRules ?? [];
    const write = (next: ColorRule[]): void => this.ctx.updateView({ colorRules: next });
    const patch = (id: string, change: Partial<ColorRule>): void => write(rules().map((r) => (r.id === id ? { ...r, ...change } : r)));

    return {
      title: this.t('settingsConditionalColor'),
      menu: 'db-settings-color',
      build: (panel) => {
        const view = this.ctx.view();
        const schema = this.ctx.schema();
        const disabled = !this.shared;
        const cards = rules().map((rule) => {
          const property = asColorRuleProperty(schema.find((p) => p.id === rule.propertyId));
          const card = document.createElement('div');

          card.setAttribute('data-blok-database-color-rule', '');
          card.setAttribute('data-blok-testid', `database-color-rule-${rule.id}`);
          card.append(
            this.colorRuleHeader(panel, rule, property, disabled, (change) => patch(rule.id, change), () => {
              write(rules().filter((r) => r.id !== rule.id));
              panel.refresh();
            }),
            ...(property === undefined ? [] : this.colorRuleValue(panel, rule, property, disabled, () => rules().find((r) => r.id === rule.id), (change) => patch(rule.id, change))),
            colorSetting({
              // notion-motion.md Round 21 §2 (r21-board-cc-cc.raw): a board's rule colours the card.
              label: this.t(view.type === 'board' ? 'colorCardBackground' : 'colorPageBackground'),
              testId: `database-color-background-${rule.id}`,
              value: this.t(rule.color === MATCH_OPTION_COLOR ? matchOptionLabelKey(property) : `color${capital(rule.color)}`),
              chip: rule.color === MATCH_OPTION_COLOR ? undefined : rule.color,
              disabled,
              onClick: (button) => this.colorPicker(button, panel, property, () => rules().find((r) => r.id === rule.id)?.color, (color) => patch(rule.id, { color })),
            })
          );
          if (view.type === 'table') {
            card.appendChild(colorSetting({
              label: this.t('colorApplyTo'),
              testId: `database-color-apply-${rule.id}`,
              value: this.t(rule.applyTo === 'property' ? 'colorApplyProperty' : 'colorApplyRow'),
              disabled,
              onClick: (button) => openFlyout(button, panel, 'database-color-apply-picker', APPLY_FLYOUT_WIDTH, (pick) => (['row', 'property'] as const).map((applyTo) => panelRow({
                label: this.t(applyTo === 'property' ? 'colorApplyProperty' : 'colorApplyRow'),
                testId: `database-color-apply-${applyTo}`,
                checked: (rules().find((r) => r.id === rule.id)?.applyTo ?? 'row') === applyTo,
                onClick: () => pick(() => {
                  patch(rule.id, { applyTo });
                  panel.refresh();
                }),
              // notion-motion.md Round 22 §6 (r22-flip-cc-apply.raw): above the value when it does not fit below.
              })), { fit: true, flip: true }),
            }));
          }
          return { id: rule.id, element: card };
        });

        // notion-motion.md Round 20 §4 (r20-cc-new.raw): the property list is a 258-wide flyout, its search focused.
        // Notion keeps it 4px off the button, above it when it does not fit below (Round 21 §1, r21-cc-add3.raw).
        const add: HTMLElement = marked(panelRow({
          label: this.t(cards.length === 0 ? 'colorNew' : 'colorAddAnother'),
          testId: 'database-color-add',
          icon: IconPlus20,
          disabled,
          onClick: () => openFlyout(add, panel, 'database-color-property-picker', COLOR_PROPERTY_FLYOUT_WIDTH, (pick) => this.propertyPicker(queryState(), COLOR_RULE_TYPES, (property) => pick(() => {
            const id = nanoid();

            write([...rules(), { id, propertyId: property.id, ...newColorRule(property, this.ctx.storedType?.(property.id)) }]);
            panel.refresh();

            const stored = this.ctx.storedType?.(property.id) ?? property.type;

            // notion-motion.md Round 77 §5: a checkbox formula has no input and leaves nothing focused.
            if (stored === 'formula' && property.type === 'checkbox') return false;

            // notion-motion.md Round 74 §4, Round 76 §4, Round 77 §5: a new Rollup or Formula rule focuses its value input.
            if (stored === 'rollup' || stored === 'formula') return panel.root.querySelector<HTMLInputElement>(`input[data-blok-testid="${CSS.escape(`database-color-value-${id}`)}"]`);

            // notion-motion.md Round 75 §2, Round 76 §4: these types leave nothing focused. Other types are unmeasured and keep Add another.
            return BLUR_AFTER_NEW_COLOR_RULE.has(stored) ? false : null;
          })), { gap: COLOR_PROPERTY_FLYOUT_GAP, flip: true }),
        }), cards.length === 0 ? 'data-blok-database-color-new' : 'data-blok-database-color-add-another');

        // notion-motion.md Round 20 §4: the intro text shows only while there is no rule.
        return [
          ...(cards.length === 0 ? [marked(panelText(this.t('colorBlurb')), 'data-blok-database-color-blurb')] : []),
          // notion-motion.md Round 20 §4: the list order is each cell's priority; a ⠿ handle reorders it.
          // A locked view cannot reorder: the cards stand in a plain list.
          ...(cards.length > 0 && disabled ? [plainColorRules(cards.map((card) => card.element))] : []),
          ...(cards.length === 0 || disabled ? [] : [marked(panelReorderList({
            testId: 'database-color-rules',
            handleLabel: this.t('settingsDragToReorder'),
            items: cards,
            // Notion (dnd lab, db-conditional-color-rule-reorder): a dropped card eases into its slot over ~158ms.
            settleMs: COLOR_RULE_SETTLE_MS,
            restAfterDrop: true,
            onMove: (id, beforeId) => {
              const all = rules();
              const moving = all.find((r) => r.id === id);
              const rest = all.filter((r) => r.id !== id);
              const at = beforeId === null ? rest.length : rest.findIndex((r) => r.id === beforeId);

              if (moving !== undefined) write([...rest.slice(0, at), moving, ...rest.slice(at)]);
            },
          }), 'data-blok-database-color-rules')]),
          add,
        ];
      },
    };
  }
}

/** notion-motion.md Round 20 §2 (r20-adv-*-parts.raw): what an empty advanced value asks for, per type. */
/** notion-motion.md Round 22 §2 (r22-adv-preset-rows.raw): the advanced "Custom date ⌄" list is 180 wide. */
const DATE_PRESET_FLYOUT_WIDTH = 180;

const VALUE_PLACEHOLDER_KEYS: Partial<Record<PropertyType, string>> = {
  select: 'tools.database.filterSelectOption',
  multiSelect: 'tools.database.filterSelectOption',
  status: 'tools.database.filterSelectOption',
  checkbox: 'tools.database.filterSelectValue',
  person: 'tools.database.filterSelectPeople',
  createdBy: 'tools.database.filterSelectPeople',
  lastEditedBy: 'tools.database.filterSelectPeople',
  relation: 'tools.database.filterSelectPage',
  date: 'tools.database.filterSelectDate',
  createdTime: 'tools.database.filterSelectDate',
  lastEditedTime: 'tools.database.filterSelectDate',
};

/** Types whose rule value button draws its picks as option tokens. */
const OPTION_TYPES: ReadonlySet<PropertyType> = new Set(['select', 'multiSelect', 'status']);

const ISO_DAY_VALUE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/;

const rulesOf = (group: FilterGroup): FilterRule[] =>
  group.filterRules.flatMap((node) => (isFilterGroup(node) ? rulesOf(node) : [node]));

/** The rule cards without handles, for a locked view. */
const plainColorRules = (cards: HTMLElement[]): HTMLElement => {
  const list = marked(document.createElement('div'), 'data-blok-database-color-rules');

  list.append(...cards);

  return list;
};

/** Sets a bare attribute database.css styles the element by. */
const marked = <T extends HTMLElement>(element: T, attribute: string): T => {
  element.setAttribute(attribute, '');

  return element;
};

/**
 * What a new colour rule starts on (notion-motion.md Round 20 §4, Round 21 §1, Round 22 §3): option types on
 * Match option, the types read on Green. The rest keep gray: unread.
 * Checkbox starts on "is" with no value; every type's flyout offers "is not empty" otherwise.
 */
const GREEN_RULE_TYPES: readonly PropertyType[] = [
  'title', 'text', 'number', 'date', 'checkbox', 'person', 'formula', 'relation', 'rollup',
  'createdBy', 'createdTime', 'lastEditedBy', 'lastEditedTime',
];

/**
 * `property` is the shown one: a formula comes as its result type. Round 22 §3: a Number formula starts on "="
 * with its input, and a Number Show original rollup on "any" and "=". A Number rollup (Sum and the like) is
 * unmeasured and keeps "is not empty".
 */
const newColorRule = (property: PropertyDefinition, storedType: PropertyType | undefined): Pick<ColorRule, 'operator' | 'value' | 'color'> => {
  const { type } = property;
  const plain = GREEN_RULE_TYPES.includes(type) || isNumberListRollup(property) ? 'green' : 'gray';
  const numberFormula = type === 'number' && storedType === 'formula';

  if (isNumberListRollup(property)) return { operator: 'any:equals', value: null, color: plain };

  // notion-motion.md Round 77 §5 (r77-n-ccformula-text.raw): a text formula starts on "contains".
  if (type === 'text' && storedType === 'formula') return { operator: 'contains', value: null, color: plain };

  return {
    operator: type === 'checkbox' || numberFormula ? 'equals' : 'is_not_empty',
    value: null,
    color: MATCH_OPTION_TYPES.includes(type) ? MATCH_OPTION_COLOR : plain,
  };
};

/** A Number rollup rule saved before its quantifier (a bare `is_not_empty`) takes "any" with its next operator: the engine reads only the quantified form. */
const quantified = (property: PropertyDefinition, change: Pick<FilterConfig, 'operator' | 'value'>): Pick<FilterConfig, 'operator' | 'value'> =>
  (isNumberListRollup(property) && splitOperator(change.operator).lead === undefined ? { ...change, operator: joinOperator('any', change.operator) } : change);

/** A colour rule reads a Number Show original rollup as a Number: its operators, its "=" box (Round 22 §3, §4). */
const asColorRuleProperty = (property: PropertyDefinition | undefined): PropertyDefinition | undefined =>
  (property !== undefined && isNumberListRollup(property) ? { ...property, type: 'number' } : property);

/** notion-motion.md Round 22 §4 (r22-cc-num-*-cc.raw): a Number value box leads with its operator's symbol. */
const COMPARE_SYMBOLS: Partial<Record<string, string>> = {
  equals: '=',
  does_not_equal: '≠',
  greater_than: '>',
  less_than: '<',
  greater_than_or_equal_to: '≥',
  less_than_or_equal_to: '≤',
};

/** notion-motion.md Round 20 §4, Round 21 §1, Round 22 §3: the colour rule value types measured reading "Select...". */
const SELECT_PLACEHOLDER_TYPES: readonly PropertyType[] = [
  'select', 'status', 'multiSelect', 'date', 'checkbox', 'person',
  'relation', 'createdBy', 'createdTime', 'lastEditedBy', 'lastEditedTime',
];

/** notion-motion.md Round 21 §1, Round 104 §1 #4: the colour rule value types read with a ⌄ at the field's end. */
const CHEVRON_VALUE_TYPES: readonly PropertyType[] = [
  'select', 'status', 'multiSelect', 'date', 'checkbox', 'person',
  'relation', 'createdBy', 'createdTime', 'lastEditedBy', 'lastEditedTime',
];

/** notion-motion.md Round 21 §1 (r21-cc-ms-bg.raw): Multi-select's switch reads "Match first option". */
const matchOptionLabelKey = (property: PropertyDefinition | undefined): string =>
  (property?.type === 'multiSelect' ? 'colorMatchFirstOption' : 'colorMatchOption');

/** notion-motion.md Round 20 §4 (r20-cc-new.raw, r20-cc-srch.raw): the property list is 258 wide, 4px off its button. */
const COLOR_PROPERTY_FLYOUT_WIDTH = 258;
const COLOR_PROPERTY_FLYOUT_GAP = 4;

/** r20-cc-is.raw, r20-cc-selval.raw: the button ends at 493, the flyout starts at 497. */
const COLOR_VALUE_FLYOUT_GAP = 4;

/** notion-motion.md Round 20 §4 (r20-cc-bg.raw): the colour picker is 190 wide. */
const COLOR_PICKER_WIDTH = 190;

/** notion-motion.md Round 20 §4 (r20-cc-apply.raw): 112.6 wide in English; a longer label widens it. */
const APPLY_FLYOUT_WIDTH = 112;

/**
 * A conditional color card's "Page background" / "Apply to" line. Only the
 * value is a button, and its flyout opens under it (notion-motion.md Round 20 §4).
 */
const colorSetting = (options: { label: string; testId: string; value: string; chip?: string; disabled: boolean; onClick: (button: HTMLButtonElement) => void }): HTMLElement => {
  const line = document.createElement('div');
  const label = document.createElement('span');
  const button = document.createElement('button');
  const text = document.createElement('span');
  const chevron = document.createElement('span');

  line.setAttribute('data-blok-database-color-setting', '');
  label.setAttribute('data-blok-database-color-setting-label', '');
  label.textContent = options.label;
  button.type = 'button';
  button.setAttribute('data-blok-database-color-setting-value', '');
  button.setAttribute('data-blok-testid', options.testId);
  button.setAttribute('aria-label', `${options.label}: ${options.value}`);
  button.disabled = options.disabled;
  text.textContent = options.value;
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML = IconChevronRight16;
  if (options.chip !== undefined) {
    const chip = document.createElement('span');

    chip.setAttribute('data-blok-database-color-chip', '');
    chip.setAttribute('data-color', options.chip);
    chip.setAttribute('aria-hidden', 'true');
    button.append(chip);
  }
  button.append(text, chevron);
  button.addEventListener('click', () => options.onClick(button));
  line.append(label, button);

  return line;
};

const findRule = (group: FilterGroup, id: string): FilterRule | undefined => {
  for (const node of group.filterRules) {
    if (!isFilterGroup(node) && node.id === id) return node;
    const found = isFilterGroup(node) ? findRule(node, id) : undefined;

    if (found !== undefined) return found;
  }

  return undefined;
};

/** Notion's group sort menus per type (research/08). Checkbox has none. */
const groupSortChoices = (type: PropertyType): Array<readonly [GroupSort, string]> => {
  switch (type) {
    case 'date':
    case 'createdTime':
    case 'lastEditedTime':
      return [['ascending', 'groupSortOldest'], ['descending', 'groupSortNewest']];
    case 'number': return [['ascending', 'groupSortAscending'], ['descending', 'groupSortDescending']];
    case 'select':
    case 'multiSelect':
    case 'title':
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
      return [['manual', 'groupSortManual'], ['ascending', 'groupSortAlphabetical'], ['descending', 'groupSortReverse']];
    case 'status':
      return [['manual', 'groupSortManual'], ['ascending', 'groupSortAscending'], ['descending', 'groupSortDescending']];
    case 'checkbox':
    case 'person':
    case 'createdBy':
    case 'lastEditedBy':
    case 'relation':
      return [];
    // Not groupable (GROUPABLE_TYPES).
    case 'files':
    case 'uniqueId':
    case 'richText':
    case 'formula':
    case 'rollup':
    case 'button':
    case 'place':
    case 'verification':
      return [];
  }
};

const idList = (value: FilterConfig['value']): string[] => {
  if (Array.isArray(value)) return value.flatMap((entry) => (typeof entry === 'string' ? [entry] : []));

  return typeof value === 'string' && value !== '' ? [value] : [];
};

/** `rename` is the root with the name field focused and selected (findings V08); `edit` is the root with Close focused; `new` names a view just added. */
export type ViewSettingsStart = 'root' | 'rename' | 'edit' | 'filter' | 'sort' | 'group' | 'layout' | 'properties' | 'automations' | 'autofill' | 'source' | 'new';

/** Opens the view settings panel under `anchor`, at `start`. */
export const openViewSettings = (
  anchor: HTMLElement,
  ctx: ViewSettingsContext,
  start: ViewSettingsStart = 'root',
  onClose?: (escape: boolean, away?: boolean) => void,
  follows?: HTMLElement
): DatabasePanel => {
  const pages = new ViewSettingsPages(ctx);
  const root = {
    root: (): PanelPage => pages.root(),
    rename: (): PanelPage => pages.root(),
    edit: (): PanelPage => pages.root(),
    filter: (): PanelPage => pages.filters(),
    sort: (): PanelPage => pages.sorts(),
    group: (): PanelPage => pages.group(false),
    layout: (): PanelPage => pages.layout(),
    properties: (): PanelPage => pages.properties(),
    automations: (): PanelPage => ctx.automations === undefined ? pages.root() : automationListPage(ctx.automations, ctx.i18n),
    autofill: (): PanelPage => ctx.autofill === undefined ? pages.root() : pages.autofillList(ctx.autofill),
    source: (): PanelPage => ctx.dataSources === undefined ? pages.root() : pages.sourcePicker(ctx.dataSources),
    new: (): PanelPage => pages.newView(),
  }[start]();
  const locale = ctx.i18n.getLocale?.() ?? 'en';
  const panel = new DatabasePanel({
    anchor,
    root,
    testId: 'database-view-settings',
    // Pages with no table id of their own keep the card's.
    width: menuWidth('db-view-settings', locale),
    locale,
    backLabel: ctx.i18n.t('tools.database.settingsBack'),
    docked: true,
    // notion-motion.md Round 92 §1 #5: a short page sits 3px under the Settings button; a tall one still clamps to the window.
    dockGap: 3,
    follows,
    closeLabel: ctx.i18n.t('tools.database.close'),
    onClose: (escape, away) => {
      pages.commitNewName();
      onClose?.(escape, away);
    },
  });

  panel.open();
  if (start === 'rename' || start === 'new') {
    const name = panel.root.querySelector<HTMLInputElement>('[data-blok-testid="database-settings-view-name"]');

    name?.focus();
    name?.select();
  }
  // notion-motion.md Round 94 §1 #4, Round 95 §1 #6: tab menu › Edit view and the Settings button land on Close on every layout.
  if (start === 'edit') panel.root.querySelector<HTMLElement>('[data-blok-testid="database-panel-close"]')?.focus();

  return panel;
};

/** Opens one simple filter's popover (research/08: 220 wide). */
/** The Filter page on its own: a button's "Edit pages in" filter reuses it (research/17 §3c). */
export const openFilterList = (anchor: HTMLElement, ctx: ViewSettingsContext, testId: string): DatabasePanel => {
  const panel = new DatabasePanel({
    anchor,
    root: new ViewSettingsPages(ctx).filters(),
    testId,
    width: menuWidth('db-button-filter-list', ctx.i18n.getLocale?.()),
    backLabel: ctx.i18n.t('tools.database.settingsBack'),
    closeLabel: ctx.i18n.t('tools.database.close'),
  });

  panel.open();

  return panel;
};

/** notion-motion.md Round 38 §4 (r38-manage-sources.raw): the data source ⋯ menu. */
const MANAGE_SOURCE_MENU_WIDTH = 200;
/** notion-motion.md Round 87 §2: the Show calendar as menu is 250 wide. */
const LAYOUT_MENU_WIDTH = 250;

/** The checked choice, looking inside groups too (a Card preview property sits under Page properties). */
const activeLayoutChild = (items: LayoutItem[]): LayoutItem | undefined => {
  for (const child of items) {
    const found = child.active ? child : activeLayoutChild(child.children ?? []);

    if (found !== undefined) return found;
  }

  return undefined;
};
/** notion-motion.md Round 19 §1 (r19-adv-rulemore.raw, r19-adv-groupmore.raw): the rule and group ⋯ menus. */
const RULE_MORE_WIDTH = 150.8;
/** notion-motion.md Round 19 §1 (r19-adv-andor.raw). */
const CONJUNCTION_FLYOUT_WIDTH = 190.2;
const GROUP_MORE_WIDTH = 232.4;
/** A group Blok makes (add, turn into, wrap). Round 19 §1 saw "Or" in a new group once (r19-adv-group2.raw). */
const NEW_GROUP_CONJUNCTION = 'or';

/** notion-motion.md Round 18 §2 (r18-adv-addrule.raw): the "+ Add filter rule ⌄" menu. */
const ADD_MENU_WIDTH = 206.9;

/** The advanced filter on its own: "+ Filter"'s "Add advanced filter" footer opens it. */
export const openAdvancedFilter = (anchor: HTMLElement, ctx: ViewSettingsContext, onClose?: (escape: boolean) => void, host?: DatabasePanel, focusHost?: HTMLElement): DatabasePanel => {
  const release = host?.hold();
  const panel = new DatabasePanel({
    anchor,
    root: new ViewSettingsPages(ctx).advanced(false),
    testId: 'database-advanced-filter',
    fullSheet: true,
    ignoresHistoryKeys: true,
    ...(focusHost !== undefined ? { focusHost } : {}),
    // The floor under the rules' width (advanced() fits its content). Blok's old fixed width, unmeasured in Notion.
    width: 290,
    // notion-motion.md Round 18 §2 (r18-adv-open.raw): 4px under the "1 rule" chip.
    gap: 4,
    backLabel: ctx.i18n.t('tools.database.settingsBack'),
    closeLabel: ctx.i18n.t('tools.database.close'),
    onClose: (escape) => {
      release?.();
      onClose?.(escape);
    },
  });

  host?.own(panel);
  panel.open();

  return panel;
};
