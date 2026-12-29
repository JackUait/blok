import { AgentAPI } from './api/agent';
import { BlocksAPI } from './api/blocks';
import { CaretAPI } from './api/caret';
import { EventsAPI } from './api/events';
import { HandlersAPI } from './api/handlers';
import { HistoryAPI } from './api/history';
import { I18nAPI } from './api/i18n';
import { API } from './api/index';
import { InlineToolbarAPI } from './api/inlineToolbar';
import { ListenersAPI } from './api/listeners';
import { MarksAPI } from './api/marks';
import { MediaAPI } from './api/media';
import { NotifierAPI } from './api/notifier';
import { ReadOnlyAPI } from './api/readonly';
import { SanitizerAPI } from './api/sanitizer';
import { SaverAPI } from './api/saver';
import { SelectionAPI } from './api/selection';
import { StylesAPI } from './api/styles';
import { ToolbarAPI } from './api/toolbar';
import { ToolsAPI } from './api/tools';
import { UploaderAPI } from './api/uploader';
import { TooltipAPI } from './api/tooltip';
import { UiAPI } from './api/ui';

import { ThemeAPI } from './api/theme';
import { ContrastAPI } from './api/contrast';
import { ViewStateAPI } from './api/viewState';
import { Assistant } from './assistant';
import { BlockEvents } from './blockEvents';
import { BlockManager } from './blockManager';
import { BlockSelection } from './blockSelection';
import { Caret } from './caret';
import { CrossBlockSelection } from './crossBlockSelection';
import { DragController as DragManager } from './drag/DragController';
import { Find } from './find';
import { FrameFocus } from './frameFocus';
import { I18n } from './i18n';
import { ModificationsObserver } from './modificationsObserver';
import { Paste } from './paste';
import { PageReferences } from './pageReferences';
import { DateMentions } from './dateMentions';
import { TodoMeta } from './todoMeta';
import { PersonMentions } from './personMentions';
import { PageTitle } from './pageTitle';
import { ReadOnly } from './readonly';
import { RectangleSelection } from './rectangleSelection';
import { Renderer } from './renderer';
import { MediaFailures } from './mediaFailures';
import { OpenLayers } from './openLayers';
import { Saver } from './saver';
import { BlockSettings } from './toolbar/blockSettings';
import { Toolbar } from './toolbar/index';
import { InlineToolbar } from './toolbar/inline';
import { MobileBar } from './toolbar/mobile-bar';
import { PhoneBlockMenu } from './toolbar/phone-block-menu';
import { Tools } from './tools';
import { UI } from './ui';

import { Collaboration } from './collaboration';
import { TabSync } from './tabSync';
import { ThemeManager } from './themeManager';
import { ContrastManager } from './contrastManager';
import { UserDirectory } from './userDirectory';
import { YjsManager } from './yjs';

/**
 * Default export for backwards compatibility and internal use.
 */
export const Modules = {
  // API Modules
  AgentAPI,
  BlocksAPI,
  CaretAPI,
  EventsAPI,
  HandlersAPI,
  HistoryAPI,
  I18nAPI,
  API,
  InlineToolbarAPI,
  ListenersAPI,
  MarksAPI,
  MediaAPI,
  NotifierAPI,
  ReadOnlyAPI,
  SanitizerAPI,
  SaverAPI,
  SelectionAPI,
  ToolsAPI,
  UploaderAPI,
  StylesAPI,
  ToolbarAPI,
  TooltipAPI,
  UiAPI,
  ThemeAPI,
  ContrastAPI,
  ViewStateAPI,

  // Toolbar Modules
  BlockSettings,
  Toolbar,
  InlineToolbar,
  MobileBar,
  PhoneBlockMenu,
  OpenLayers,

  // Modules
  I18n,
  BlockEvents,
  BlockManager,
  BlockSelection,
  Caret,
  CrossBlockSelection,
  DragManager,
  Find,
  FrameFocus,
  Assistant,
  ModificationsObserver,
  Paste,
  PageReferences,
  DateMentions,
  PersonMentions,
  TodoMeta,
  ReadOnly,
  RectangleSelection,
  Renderer,
  // Before Saver: destroy walks this map in order.
  MediaFailures,
  Saver,
  Tools,
  UI,
  PageTitle,
  ThemeManager,
  ContrastManager,
  UserDirectory,

  // Collaboration and TabSync come BEFORE YjsManager: destroy walks this map in
  // order, and their teardown needs a live document and a live awareness.
  Collaboration,
  TabSync,
  YjsManager,
};
