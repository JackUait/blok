import { createPreview } from '../../components/utils/block-preview';
import { buildCrumbRow } from '../../components/breadcrumbs/crumb-row';

/** Notion's own preview: a page with an icon, then the page it holds. Drawn by the block's real row. */
export const renderBreadcrumbPreview = (): HTMLElement => createPreview(
  'breadcrumb',
  buildCrumbRow([{ pageId: 'tasks', title: 'Tasks', icon: { type: 'emoji', value: '🎒' } }, { pageId: 'design', title: 'Design' }], {
    look: 'block',
    untitled: '',
    moreLabel: '',
    onMore: () => undefined,
  })
);
