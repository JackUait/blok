import { Directive, Input } from '@angular/core';

import type { BlokAngularConfig } from './types';

/** The config keys that are an input of their own on `<blok-editor>` and nothing more. */
export const CONFIG_INPUT_KEYS = [
  'defaultBlock',
  'dataModel',
  'sanitizer',
  'maxHistoryLength',
  'historyDebounceTime',
  'newGroupDelay',
  'globalUndoRedo',
  'minHeight',
  'loader',
  'logLevel',
  'link',
  'linkPaste',
  'onEnter',
  'onSubmit',
  'inlineEmoji',
  'find',
  'recentBlocks',
  'tunes',
  'scrollToBlock',
  'user',
  'resolveUser',
  'people',
  'dates',
  'notifierPosition',
  'notifier',
  'uploader',
  'media',
  'server',
  'ticket',
  'persistence',
  'collaboration',
  'documentId',
  'tabSync',
  'captureClicksBelowEditor',
  'pageTitle',
  'agent',
] as const satisfies readonly (keyof BlokAngularConfig)[];

/**
 * Inputs of `<blok-editor>` that take the config key of the same name. An input
 * wins over `[config]`. They are read when the editor is built, except the
 * callbacks: the editor always calls the latest one.
 */
@Directive()
export abstract class BlokConfigInputs {
  /** The tool a new block is made of. The default is the paragraph. */
  @Input() defaultBlock?: BlokAngularConfig['defaultBlock'];
  /** How nested items are read and saved: `legacy`, `hierarchical` or `auto`. */
  @Input() dataModel?: BlokAngularConfig['dataModel'];
  /** HTML the editor keeps in text, on top of what the tools allow. */
  @Input() sanitizer?: BlokAngularConfig['sanitizer'];
  /** How many steps undo keeps. */
  @Input() maxHistoryLength?: BlokAngularConfig['maxHistoryLength'];
  /** Quick changes within this many ms are one undo step. */
  @Input() historyDebounceTime?: BlokAngularConfig['historyDebounceTime'];
  /** A pause in typing longer than this many ms starts a new undo step. */
  @Input() newGroupDelay?: BlokAngularConfig['newGroupDelay'];
  /** Undo and redo keys also work while the editor has no focus. */
  @Input() globalUndoRedo?: BlokAngularConfig['globalUndoRedo'];
  /** Height in px of the clickable area under the last block. */
  @Input() minHeight?: BlokAngularConfig['minHeight'];
  /** The skeleton shown while the document loads. `false` turns it off. */
  @Input() loader?: BlokAngularConfig['loader'];
  /** How much the editor writes to the console. */
  @Input() logLevel?: BlokAngularConfig['logLevel'];
  /** How links in text are made, for example `target` and `rel`. */
  @Input() link?: BlokAngularConfig['link'];
  /** The menu shown after a URL is pasted. */
  @Input() linkPaste?: BlokAngularConfig['linkPaste'];
  /** Called on Enter, before the block is split. Return true when you handled it. */
  @Input() onEnter?: BlokAngularConfig['onEnter'];
  /** Makes Enter send: called with the whole document. */
  @Input() onSubmit?: BlokAngularConfig['onSubmit'];
  /** The emoji menu after `:`. */
  @Input() inlineEmoji?: BlokAngularConfig['inlineEmoji'];
  /** The find bar on Cmd/Ctrl+F. */
  @Input() find?: BlokAngularConfig['find'];
  /** The blocks used last, first in the insert menu. `false` turns them off. */
  @Input() recentBlocks?: BlokAngularConfig['recentBlocks'];
  /** Tunes for every block whose tool does not list its own. */
  @Input() tunes?: BlokAngularConfig['tunes'];
  /** How the editor scrolls to the block in the URL hash. */
  @Input() scrollToBlock?: BlokAngularConfig['scrollToBlock'];
  /** The person who edits. The id is stored on the blocks they change. */
  @Input() user?: BlokAngularConfig['user'];
  /** Returns the name and picture for a user id. */
  @Input() resolveUser?: BlokAngularConfig['resolveUser'];
  /** The people `@` can mention. */
  @Input() people?: BlokAngularConfig['people'];
  /** `false` when your app has its own dates: `@` and to-dos then offer none. */
  @Input() dates?: BlokAngularConfig['dates'];
  /** Where notifications appear. */
  @Input() notifierPosition?: BlokAngularConfig['notifierPosition'];
  /** Shows notifications your own way. */
  @Input() notifier?: BlokAngularConfig['notifier'];
  /** Uploads the files of every media tool. */
  @Input() uploader?: BlokAngularConfig['uploader'];
  /** Formats that photos and videos are converted to before upload. */
  @Input() media?: BlokAngularConfig['media'];
  /** Base URL of a Blok server, for uploads, link previews and collaboration. */
  @Input() server?: BlokAngularConfig['server'];
  /** Endpoint in your app that gives an access pass for `server`. */
  @Input() ticket?: BlokAngularConfig['ticket'];
  /** Loads and saves the document through your own two functions. */
  @Input() persistence?: BlokAngularConfig['persistence'];
  /** Real-time editing with other people. */
  @Input() collaboration?: BlokAngularConfig['collaboration'];
  /** Your id of this document. Tabs that show the same id stay in sync. */
  @Input() documentId?: BlokAngularConfig['documentId'];
  /** Sync between tabs of this browser. */
  @Input() tabSync?: BlokAngularConfig['tabSync'];
  /** A click on the page below the editor adds a block. */
  @Input() captureClicksBelowEditor?: BlokAngularConfig['captureClicksBelowEditor'];
  /** The page title, icon and cover. */
  @Input() pageTitle?: BlokAngularConfig['pageTitle'];
  /** Settings of `editor.agent`. */
  @Input() agent?: BlokAngularConfig['agent'];

  /** The inputs that are set. */
  protected configInputs(): Partial<BlokAngularConfig> {
    return Object.fromEntries(
      CONFIG_INPUT_KEYS.map((key) => [key, this[key]] as const).filter(([, value]) => value !== undefined)
    );
  }
}
