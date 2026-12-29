/**
 * @module API
 * @copyright <CodeX> 2018
 *
 * Each block has a Blok API instance to use provided public methods
 * if you cant to read more about how API works, please see docs
 */
import type { API as APIInterfaces } from '../../../../types';
import type { BlockToolData } from '../../../../types/tools';
import type { BlockToolAdapter } from '../../tools/block';
import type { Block } from '../../block';
import { Module } from '../../__module';
import { richTextInputToHtml } from '../../utils/rich-text-input';

/**
 * @class API
 */
export class API extends Module {
  /**
   * Block data the way hosts receive it. BlockAPI reaches core through this
   * module only, so its save() converts here.
   * @param tool - the block's tool
   * @param data - block data as the tool saved it
   */
  public blockDataForHost(tool: BlockToolAdapter, data: BlockToolData): BlockToolData {
    return this.Blok.Saver.blockDataForHost(tool, data);
  }

  /**
   * A block's creation stamp from the document. BlockAPI reads it here.
   * @param id - the block id
   */
  public blockCreation(id: string): { createdAt?: number; createdBy?: string; createdWith?: string } {
    return this.Blok.YjsManager.getBlockCreation(id);
  }

  /**
   * Whether a block is an anonymous form answer or sits under one.
   * @param id - the block id
   */
  public isInAnonymousAnswer(id: string): boolean {
    return this.Blok.YjsManager.isInAnonymousAnswer(id);
  }

  /**
   * A block reports a change of its own. Outside a gesture (a timer, a
   * framework commit) it starts a step like any API call.
   */
  public beginBlockChange(): void {
    this.Blok.YjsManager.beginApiCall();
  }

  /**
   * Like {@link beginBlockChange}, but a key typed within Notion's typing
   * window of the last one joins its undo step, as in a text input.
   * @param block - the block being typed into
   */
  public beginBlockTyping(block: Block): void {
    this.Blok.YjsManager.beginApiTyping(`block:${block.id}`);
  }

  /**
   * Make a block the only selected one.
   * @param block - the block to select
   */
  public selectBlock(block: Block): void {
    this.Blok.BlockSelection.selectInNavigationMode(block);
  }

  /**
   * Host block data the way the tool reads it: segment fields become HTML.
   * @param tool - the block's tool
   * @param data - block data as a host passes it
   */
  public blockDataForTool(tool: BlockToolAdapter, data: BlockToolData): BlockToolData {
    return richTextInputToHtml(tool, data, name => this.Blok.Tools.blockTools.get(name));
  }

  /**
   * Blok Core API modules
   */
  public get methods(): APIInterfaces {
    const apiConfig = this.config;

    return {
      blocks: this.Blok.BlocksAPI.methods,
      caret: this.Blok.CaretAPI.methods,
      tools: this.Blok.ToolsAPI.methods,
      handlers: this.Blok.HandlersAPI.methods,
      uploader: this.Blok.UploaderAPI.methods,
      events: this.Blok.EventsAPI.methods,
      history: this.Blok.HistoryAPI.methods,
      listeners: this.Blok.ListenersAPI.methods,
      notifier: this.Blok.NotifierAPI.methods,
      media: this.Blok.MediaAPI.methods,
      sanitizer: this.Blok.SanitizerAPI.methods,
      saver: this.Blok.SaverAPI.methods,
      selection: this.Blok.SelectionAPI.methods,
      marks: this.Blok.MarksAPI.methods,
      styles: this.Blok.StylesAPI.classes,
      toolbar: this.Blok.ToolbarAPI.methods,
      inlineToolbar: this.Blok.InlineToolbarAPI.methods,
      tooltip: this.Blok.TooltipAPI.methods,
      i18n: this.Blok.I18nAPI.methods,
      readOnly: this.Blok.ReadOnlyAPI.methods,
      ui: this.Blok.UiAPI.methods,
      theme: this.Blok.ThemeAPI.methods,
      contrast: this.Blok.ContrastAPI.methods,
      viewState: this.Blok.ViewStateAPI.methods,
      agent: this.Blok.AgentAPI.methods,
      collaboration: {
        connect: () => this.Blok.Collaboration.connectNow(),
      },
      config: {
        get linkPaste() {
          return apiConfig.linkPaste;
        },
        get link() {
          return apiConfig.link;
        },
        get media() {
          return apiConfig.media;
        },
        get collaboration() {
          return apiConfig.collaboration;
        },
        get user() {
          return apiConfig.user;
        },
        get agent() {
          return apiConfig.agent;
        },
      },
      /**
       * Curated facade exposing exactly the publicly-typed RectangleSelection
       * methods. Assigning the whole module would leak untyped internals
       * (prepare(), isMouseDownWithinBounds, the Module base) that third
       * parties could come to rely on.
       */
      rectangleSelection: {
        cancelActiveSelection: (): void => this.Blok.RectangleSelection.cancelActiveSelection(),
        isRectActivated: (): boolean => this.Blok.RectangleSelection.isRectActivated(),
        clearSelection: (): void => this.Blok.RectangleSelection.clearSelection(),
        startSelection: (pageX: number, pageY: number, shiftKey?: boolean): void =>
          this.Blok.RectangleSelection.startSelection(pageX, pageY, shiftKey),
        endSelection: (): void => this.Blok.RectangleSelection.endSelection(),
      },
    };
  }
}
