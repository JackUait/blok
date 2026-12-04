import type { I18n } from '../../../types';
import type { PopoverItemParams } from '@/types/utils/popover/popover-item';
import { PopoverItemType } from '../../components/utils/popover/components/popover-item';
import { IconEyeSlash20, IconGroup20, IconPreview20, IconTrash20, IconCheck16 } from '../../components/icons';
import { OPTION_COLORS, optionColorLabelKey, optionSwatch, type OptionColor } from './cells/option-colors';
import { DATA_ATTR } from '../../components/constants/data-attributes';

/**
 * PopoverDesktop `class` for the database's menus. database.css keys their
 * 200ms open and close motion off it; cell editors leave it off, as Notion's do.
 */
export const DATABASE_MENU_CLASS = 'blok-database-menu';

/**
 * How long a database menu waits on a hovered row before it opens the row's
 * submenu. Notion waits about 130ms (notion-spec-2 §17); Blok spends about 6ms
 * between the hover and the timer. Editor menus keep their own 100ms.
 */
export const DATABASE_SUBMENU_OPEN_DELAY_MS = 125;

/**
 * How long a database menu keeps a hovered submenu after the pointer moves to
 * another row. Notion starts the fade 110–120ms after (notion-motion.md R11
 * "Edit property flyout close timing"). Editor menus keep their own 300ms.
 */
export const DATABASE_SUBMENU_CLOSE_DELAY_MS = 115;

/** The board column's group menu: the header menu's 28px rows plus its own icon and text offsets (database.css). */
export const DATABASE_GROUP_MENU_CLASS = `${DATABASE_MENU_CLASS} blok-database-header-menu blok-database-group-menu`;

export interface GroupMenuParams {
  i18n: I18n;
  /** The no-value group has no option, so it has no color. */
  isNoValue: boolean;
  color: OptionColor | undefined;
  aggregationHidden?: boolean;
  /** A status option's group: Notion lists no colours for it (findings-board B13). */
  isStatus: boolean;
  /** Opens the view settings Group page (findings-board B14). */
  onEditGroups: () => void;
  /** Without it there is no aggregation row. */
  onToggleAggregation?: () => void;
  onHide: () => void;
  onTrash: () => void;
  onRecolor: (color: OptionColor) => void;
}

/**
 * The board column and table group "More group options" menu (research/08): Edit groups,
 * Hide aggregation, Hide group, Move to Trash, then "Colors" and the ten colors. The current
 * color carries a check mark, never a blue fill.
 */
export const groupMenuItems = (params: GroupMenuParams): PopoverItemParams[] => {
  const t = (key: string): string => params.i18n.t(key);
  const items: PopoverItemParams[] = [
    {
      name: 'edit-groups',
      title: t('tools.database.groupEditGroups'),
      icon: IconGroup20,
      closeOnActivate: true,
      onActivate: params.onEditGroups,
    },
    ...(params.onToggleAggregation === undefined ? [] : [{
      name: 'toggle-aggregation',
      title: t(params.aggregationHidden === true ? 'tools.database.groupShowAggregation' : 'tools.database.groupHideAggregation'),
      icon: params.aggregationHidden === true ? IconPreview20 : IconEyeSlash20,
      closeOnActivate: true,
      onActivate: params.onToggleAggregation,
    }]),
    {
      name: 'hide-group',
      title: t('tools.database.groupHide'),
      icon: IconEyeSlash20,
      closeOnActivate: true,
      onActivate: params.onHide,
    },
    {
      name: 'move-to-trash',
      title: t('tools.database.groupMoveToTrash'),
      icon: IconTrash20,
      isDestructive: true,
      closeOnActivate: true,
      onActivate: params.onTrash,
    },
  ];

  if (params.isNoValue || params.isStatus) {
    return items;
  }

  const heading = document.createElement('div');

  heading.setAttribute('data-blok-database-group-menu-heading', '');
  heading.setAttribute(DATA_ATTR.menuGroupStart, '');
  heading.textContent = t('tools.database.optionColors');

  return [
    ...items,
    { type: PopoverItemType.Separator },
    { type: PopoverItemType.Html, element: heading, name: 'colors-heading' },
    ...OPTION_COLORS.map((color): PopoverItemParams => ({
      name: `color-${color}`,
      title: t(optionColorLabelKey(color)),
      icon: optionSwatch(color),
      trailingIcon: color === params.color ? IconCheck16 : undefined,
      closeOnActivate: true,
      onActivate: () => params.onRecolor(color),
    })),
  ];
};
