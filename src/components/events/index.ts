import type { BlockReplayCapture } from '../modules/yjs/types';

import type { BlockChangedPayload } from './BlockChanged';
import { BlockChanged } from './BlockChanged';
import type { ChangeBatchPayload } from './ChangeBatch';
import { ChangeBatch } from './ChangeBatch';
import type { BlockChildrenMountedPayload } from './BlockChildrenMounted';
import { BlockChildrenMounted } from './BlockChildrenMounted';
import type { BlockHovered, BlockHoveredPayload } from './BlockHovered';
import type { BlockRenderedPayload } from './BlockRendered';
import { BlockRendered } from './BlockRendered';
import { BlockReplayed } from './BlockReplayed';
import type { BlocksCutPastedPayload } from './BlocksCutPasted';
import { BlocksCutPasted } from './BlocksCutPasted';
import type { BlocksRenderedPayload } from './BlocksRendered';
import { BlocksRendered } from './BlocksRendered';
import type { BlockSettingsClosedPayload } from './BlockSettingsClosed';
import { BlockSettingsClosed } from './BlockSettingsClosed';
import type { BlockSettingsOpenedPayload } from './BlockSettingsOpened';
import { BlockSettingsOpened } from './BlockSettingsOpened';
import type { CollaborationStatusChangedPayload } from './CollaborationStatusChanged';
import { CollaborationStatusChanged } from './CollaborationStatusChanged';
import type { ContrastChangedPayload } from './ContrastChanged';
import { ContrastChanged } from './ContrastChanged';
import type { BlokMobileLayoutToggledPayload } from './BlokMobileLayoutToggled';
import { BlokMobileLayoutToggled } from './BlokMobileLayoutToggled';
import type { BlocksLeavePayload } from './BlocksLeave';
import { BlocksLeave } from './BlocksLeave';
import type { CellTypingPayload } from './CellTyping';
import { CellTyping } from './CellTyping';
import type { FakeCursorAboutToBeToggledPayload } from './FakeCursorAboutToBeToggled';
import { FakeCursorAboutToBeToggled } from './FakeCursorAboutToBeToggled';
import type { FakeCursorHaveBeenSetPayload } from './FakeCursorHaveBeenSet';
import { FakeCursorHaveBeenSet } from './FakeCursorHaveBeenSet';
import type { HistoryDraftsCommitPayload } from './HistoryDraftsCommit';
import { HistoryDraftsCommit } from './HistoryDraftsCommit';
import type { I18nChangedPayload } from './I18nChanged';
import { I18nChanged } from './I18nChanged';
import type { LayerChangedPayload } from './LayerChanged';
import { LayerChanged } from './LayerChanged';
import { RedactorDomChanged } from './RedactorDomChanged';
import type { RedactorDomChangedPayload } from './RedactorDomChanged';
import { SaveFailed } from './SaveFailed';
import type { SaveFailedPayload } from './SaveFailed';
import { SettingChanged } from './SettingChanged';
import type { SettingChangedPayload } from './SettingChanged';

/**
 * Events fired by Blok Event Dispatcher
 */
export {
  RedactorDomChanged,
  BlockChanged,
  ChangeBatch,
  BlockChildrenMounted,
  BlockRendered,
  BlockReplayed,
  BlocksRendered,
  BlocksCutPasted,
  FakeCursorAboutToBeToggled,
  FakeCursorHaveBeenSet,
  BlokMobileLayoutToggled,
  BlockSettingsOpened,
  BlockSettingsClosed,
  I18nChanged,
  SaveFailed,
  SettingChanged,
  ContrastChanged,
  CollaborationStatusChanged,
  BlocksLeave,
  CellTyping,
  HistoryDraftsCommit,
  LayerChanged,
};

/**
 * Event name -> Event payload
 */
export interface BlokEventMap {
  [BlockHovered]: BlockHoveredPayload;
  [RedactorDomChanged]: RedactorDomChangedPayload;
  [BlockChanged]: BlockChangedPayload;
  [ChangeBatch]: ChangeBatchPayload;
  [BlockChildrenMounted]: BlockChildrenMountedPayload;
  [BlockRendered]: BlockRenderedPayload;
  [BlockReplayed]: BlockReplayCapture;
  [BlocksRendered]: BlocksRenderedPayload;
  [BlocksCutPasted]: BlocksCutPastedPayload;
  [FakeCursorAboutToBeToggled]: FakeCursorAboutToBeToggledPayload;
  [FakeCursorHaveBeenSet]: FakeCursorHaveBeenSetPayload;
  [BlokMobileLayoutToggled]: BlokMobileLayoutToggledPayload;
  [BlockSettingsOpened]: BlockSettingsOpenedPayload;
  [BlockSettingsClosed]: BlockSettingsClosedPayload;
  [I18nChanged]: I18nChangedPayload;
  [SaveFailed]: SaveFailedPayload;
  [SettingChanged]: SettingChangedPayload;
  [ContrastChanged]: ContrastChangedPayload;
  [CollaborationStatusChanged]: CollaborationStatusChangedPayload;
  [BlocksLeave]: BlocksLeavePayload;
  [CellTyping]: CellTypingPayload;
  [HistoryDraftsCommit]: HistoryDraftsCommitPayload;
  [LayerChanged]: LayerChangedPayload;
}
