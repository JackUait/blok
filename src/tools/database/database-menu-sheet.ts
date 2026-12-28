import type { I18n } from '../../../types/api';
import { popoverOrSheet } from '../../components/utils/popover';
import type { PopoverDesktop } from '../../components/utils/popover';

type MenuParams = Parameters<typeof popoverOrSheet>[0];

/** A menu of the database: a card, or on a phone a sheet named after the control that opens it. */
export const databaseMenu = (params: MenuParams, i18n: Pick<I18n, 't'> | undefined, head: { title?: string; full?: boolean } = {}): PopoverDesktop => popoverOrSheet(params, {
  ...head,
  close: i18n?.t('tools.database.close') ?? 'Close',
  back: i18n?.t('tools.database.peekBack') ?? 'Back',
});
