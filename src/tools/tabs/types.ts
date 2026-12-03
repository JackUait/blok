import type { BlockToolData } from '../../../types';

import type { LayoutDraft } from './draft';

/** Where the tabs stand. Tabs on top is the default and is never saved. */
export type TabsLayout = 'top' | 'side';

/** The tabs are child blocks. Saved here: a side view, and a database's draft mark on an unapplied layout block. */
export type TabsData = { layout?: 'side'; draft?: LayoutDraft };

export interface TabData extends BlockToolData {
  /** Plain text label shown in the tab strip. */
  title: string;
  /** Optional emoji shown before the title. */
  icon?: string;
  /** A database's layout tab not applied yet. */
  draft?: LayoutDraft;
}
