import { menuWidthPx } from '../../../components/utils/popover/menu-width';
import { nanoid } from 'nanoid';
import { IconMenu20, IconPlus20, IconCross16, IconDotsHorizontal16, IconDownload20 } from '../../../components/icons';
import { safeHref, safeImageSrc } from '../../../components/utils/sanitize-url';
import { promoteToTopLayer, removeFromTopLayer } from '../../../components/utils/top-layer';
import { startReorderDrag } from '../database-panel';
import { fileChipIcon } from '../page-icon';
import type { FileValue, PropertyDefinition, PropertyValue } from '../types';
import { filesOf, isImageFile } from '../property-values';
import { downloadImage } from '../../image/download';
import { CellPopover, coverMinWidth } from './cell-popover';
import type { CellEditorContext, CellEditorHandle } from './types';

/** A file's name from its URL: the last path segment, decoded. */
export const fileNameFromUrl = (url: string): string => {
  const path = url.split(/[?#]/)[0].split('/').filter((part) => part !== '');
  const last = path.at(-1) ?? url;

  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

/** notion-spec-2 §18.3: the Upload / Link panel is 300 wide. */
const PANEL_WIDTH = 300;
/** The panel slides to stay this far inside the window, like the box over the cell. */
const PANEL_VIEWPORT_MARGIN = 12;
/** notion-spec-2 §19.22: the panel fades out over 0.2s (database.css). */
const PANEL_FADE_MS = 200;

type PanelTab = 'upload' | 'link';

const tabIds = { next: 0 };

/** On the table cell while the files box covers it; its ring hides (database.css). */
const COVERED_ATTR = 'data-blok-database-cell-covered';

/**
 * The files panel: the current files with a remove button each, then
 * Notion's "Add a file or image" tabs, Upload (only with a host uploader)
 * and Link. Every change commits the whole list.
 */
class FilesEditor implements CellEditorHandle {
  private readonly root = document.createElement('div');
  private readonly list = document.createElement('div');
  /** "Add a file or image", or "Replace a file or image" under Limit 1 file with a file present. */
  private readonly addLabel = document.createElement('div');
  /** The table box's "Download all" row, there while the cell has files. */
  private readonly downloadRow = document.createElement('div');
  private readonly popover: CellPopover;
  private files: FileValue[];
  private open = true;
  /** The table's Upload / Link panel under the box; null when closed. */
  private panel: HTMLElement | null = null;
  /** The table's per-file "⋯" menu, or its Rename field; null when closed. */
  private fileMenu: HTMLElement | null = null;
  /** notion-spec-2 §24.2: the table cell and the side peek value share one box. */
  private readonly boxed: boolean;

  constructor(
    private readonly property: PropertyDefinition,
    value: PropertyValue | undefined,
    private readonly anchor: HTMLElement,
    private readonly ctx: CellEditorContext
  ) {
    this.files = filesOf(value);
    this.boxed = ctx.coverCell === true || ctx.coverCell === 'value';
    this.root.setAttribute('data-blok-database-files-editor', '');
    this.list.setAttribute('data-blok-database-files-list', '');
    if (this.boxed) {
      // The box's rounded corner would leave the cell's ring showing at its corner.
      anchor.setAttribute(COVERED_ATTR, '');
      this.popover = this.buildTable(anchor);
      this.renderList();
      this.popover.show();
      if (this.files.length === 0) this.openPanel();

      return;
    }

    this.addLabel.setAttribute('data-blok-database-select-hint', '');
    this.root.append(this.list, this.addLabel);
    if (ctx.uploadFile !== undefined) {
      this.root.appendChild(this.buildUpload(ctx.uploadFile));
    }
    this.root.appendChild(this.buildLink());

    this.popover = new CellPopover({
      anchor,
      cover: ctx.coverCell,
      content: this.root,
      minWidth: coverMinWidth(anchor, ctx.coverCell, 280),
      onEscape: () => this.finish(true),
      onDismiss: () => this.finish(false),
    });
    this.renderList();
    this.popover.show();
  }

  get isOpen(): boolean {
    return this.open;
  }

  close(): void {
    this.finish(true);
  }

  cancel(): void {
    this.finish(true);
  }

  private t(key: string): string {
    return this.ctx.i18n.t(key);
  }

  private finish(closePopover: boolean): void {
    if (!this.open) return;
    this.open = false;
    this.anchor.removeAttribute(COVERED_ATTR);
    this.dropPanel();
    this.closeFileMenu();
    if (closePopover) this.popover.close();
    this.ctx.onClose?.();
  }

  private setFiles(files: FileValue[]): void {
    const added = files.length > this.files.length;

    this.files = files;
    this.ctx.onCommit(files.map((file) => ({ ...file })));
    this.renderList();
    // notion-spec-2 §19.17: the panel closes once a file is added.
    if (added) this.dropPanel();
  }

  /** notion-spec-2 §20.7: under Limit 1 file, adding replaces the file. */
  private addFile(file: FileValue): void {
    this.setFiles(this.property.files?.limit === 1 ? [file] : [...this.files, file]);
  }

  private buildUpload(upload: NonNullable<CellEditorContext['uploadFile']>): HTMLElement {
    const label = document.createElement('label');
    const input = document.createElement('input');

    label.setAttribute('data-blok-database-files-upload', '');
    label.append(this.t('tools.database.filesUpload'));
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('data-blok-database-files-input', '');
    input.addEventListener('change', () => {
      const picked = [...(input.files ?? [])];

      input.value = '';
      for (const file of picked) {
        void upload(file).then((stored) => {
          const url = safeHref(stored.url);

          if (url !== null && this.open) {
            this.addFile({ id: nanoid(), name: stored.name ?? file.name, url });
          }
        }).catch(() => undefined);
      }
    });
    label.appendChild(input);

    return label;
  }

  private buildLink(): HTMLElement {
    const form = document.createElement('div');
    const input = document.createElement('input');
    const submit = document.createElement('button');

    form.setAttribute('data-blok-database-files-link', '');
    input.type = 'url';
    input.inputMode = 'url';
    input.setAttribute('data-blok-database-files-link-input', '');
    input.setAttribute('aria-label', this.t('tools.database.filesLinkLabel'));
    input.placeholder = this.t('tools.database.filesLinkPlaceholder');
    if (this.boxed) input.setAttribute('data-blok-field', 'text');
    submit.type = 'button';
    submit.setAttribute('data-blok-database-files-link-submit', '');
    // notion-spec-2 §18.3: the table panel's button reads "Link".
    submit.textContent = this.t(this.boxed ? 'tools.database.filesTabLink' : 'tools.database.filesEmbed');

    const add = (): void => {
      const raw = input.value.trim();
      const url = /^https?:\/\//i.test(raw) ? safeHref(raw) : null;

      if (url === null) {
        input.setAttribute('aria-invalid', 'true');

        return;
      }
      input.value = '';
      input.removeAttribute('aria-invalid');
      this.addFile({ id: nanoid(), name: fileNameFromUrl(raw), url });
    };

    input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        add();
      }
    });
    submit.addEventListener('click', add);
    form.append(input, submit);

    return form;
  }

  /**
   * notion-spec-2 §18.3, §19.17: a box over the cell holds the files and an
   * "Add a file or image" row; the Upload / Link panel opens under it, at once
   * on an empty cell.
   */
  private buildTable(anchor: HTMLElement): CellPopover {
    const add = document.createElement('div');
    const icon = document.createElement('span');
    const label = document.createElement('span');

    this.root.setAttribute('data-layout', 'table');
    add.setAttribute('data-blok-database-files-add', '');
    add.setAttribute('role', 'button');
    add.tabIndex = -1;
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = IconPlus20;
    label.textContent = this.t('tools.database.filesAdd');
    add.append(icon, label);
    add.addEventListener('click', () => {
      if (this.panel === null) this.openPanel();
    });
    this.buildDownloadRow();
    this.root.append(this.list, add);

    return new CellPopover({
      anchor,
      cover: this.ctx.coverCell,
      content: this.root,
      // notion-spec-2 §18.3: 240 wide over a 200 cell; it grows to fit a name (database.css).
      minWidth: coverMinWidth(anchor, this.ctx.coverCell, 240),
      onEscape: () => {
        if (this.fileMenu !== null) this.closeFileMenu();
        else if (this.panel !== null) this.fadePanel();
        else this.finish(true);
      },
      onDismiss: () => this.finish(false),
    });
  }

  /** Notion's "Download all", between the files and the add row. */
  private buildDownloadRow(): void {
    const icon = document.createElement('span');
    const label = document.createElement('span');

    this.downloadRow.setAttribute('data-blok-database-files-download', '');
    this.downloadRow.setAttribute('role', 'button');
    this.downloadRow.tabIndex = -1;
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = IconDownload20;
    label.textContent = this.t('tools.database.filesDownloadAll');
    this.downloadRow.append(icon, label);
    this.downloadRow.addEventListener('click', () => {
      for (const file of this.files) void downloadImage(file.url, file.name, { fallback: 'new-tab' });
    });
  }

  private openPanel(): void {
    const panel = document.createElement('div');
    const tabs = document.createElement('div');
    const body = document.createElement('div');
    const upload = this.ctx.uploadFile;
    const names: PanelTab[] = upload === undefined ? ['link'] : ['upload', 'link'];
    const id = `blok-database-files-tab-${++tabIds.next}`;
    const buttons = new Map<PanelTab, HTMLElement>();

    const select = (name: PanelTab): void => {
      buttons.forEach((button, key) => {
        button.setAttribute('aria-selected', String(key === name));
        button.setAttribute('tabindex', key === name ? '0' : '-1');
      });
      body.setAttribute('aria-labelledby', `${id}-${name}`);
      body.replaceChildren(name === 'upload' && upload !== undefined ? this.buildUpload(upload) : this.buildLink());
    };

    panel.setAttribute('data-blok-database-files-panel', '');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', this.t('tools.database.filesAdd'));
    tabs.setAttribute('data-blok-database-files-tabs', '');
    tabs.setAttribute('role', 'tablist');
    body.setAttribute('data-blok-database-files-tabpanel', '');
    body.setAttribute('role', 'tabpanel');
    names.forEach((name) => {
      const button = document.createElement('button');

      button.type = 'button';
      button.id = `${id}-${name}`;
      button.setAttribute('role', 'tab');
      button.setAttribute('data-blok-database-files-tab', name);
      button.textContent = this.t(name === 'upload' ? 'tools.database.filesTabUpload' : 'tools.database.filesTabLink');
      button.addEventListener('click', () => {
        select(name);
        body.querySelector<HTMLInputElement>('[data-blok-database-files-link-input]')?.focus();
      });
      buttons.set(name, button);
      tabs.appendChild(button);
    });
    panel.append(tabs, body);
    select(names[0]);
    this.root.appendChild(panel);
    this.panel = panel;
    promoteToTopLayer(panel);
    this.placePanel(panel);
    buttons.get(names[0])?.focus();
  }

  /** notion-spec-2 §18.3: centred under the box, its top on the box's bottom. */
  private placePanel(panel: HTMLElement): void {
    const box = this.root.getBoundingClientRect();
    const centred = box.left + box.width / 2 - PANEL_WIDTH / 2;
    const left = Math.max(PANEL_VIEWPORT_MARGIN, Math.min(centred, window.innerWidth - PANEL_VIEWPORT_MARGIN - PANEL_WIDTH));

    Object.assign(panel.style, { position: 'fixed', left: `${left}px`, top: `${box.bottom}px` });
  }

  /** notion-spec-2 §19.22: the first Escape fades the panel out; the box stays. */
  private fadePanel(): void {
    const panel = this.panel;

    if (panel === null) return;
    this.panel = null;
    panel.setAttribute('data-closing', '');
    this.focusAddRow(panel);
    setTimeout(() => this.removePanel(panel), PANEL_FADE_MS);
  }

  private dropPanel(): void {
    const panel = this.panel;

    this.panel = null;
    if (panel === null) return;
    if (this.open) this.focusAddRow(panel);
    this.removePanel(panel);
  }

  /** Keys stay in the editor once the panel that held focus goes. */
  private focusAddRow(panel: HTMLElement): void {
    if (panel.contains(document.activeElement)) {
      this.root.querySelector<HTMLElement>('[data-blok-database-files-add]')?.focus();
    }
  }

  private removePanel(panel: HTMLElement): void {
    removeFromTopLayer(panel);
    panel.remove();
  }

  /** notion-spec-2 §21.3 (E7-file-menu.png): View original, Rename, Delete, under the "⋯". */
  private openFileMenu(file: FileValue, trigger: HTMLElement): void {
    this.closeFileMenu();
    const menu = document.createElement('div');
    const items: Array<[string, string, () => void]> = [
      ['view', 'tools.database.filesViewOriginal', () => {
        const href = safeHref(file.url);

        this.closeFileMenu();
        if (href !== null) window.open(href, '_blank', 'noopener');
      }],
      ['rename', 'tools.database.filesRename', () => this.openRename(file, trigger)],
      ['delete', 'tools.database.filesDelete', () => {
        this.closeFileMenu();
        this.setFiles(this.files.filter((f) => f.id !== file.id));
      }],
    ];
    const buttons = items.map(([action, key, run]) => {
      const item = document.createElement('button');

      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.setAttribute('data-action', action);
      item.tabIndex = -1;
      const label = document.createElement('span');

      label.setAttribute('data-blok-database-file-action-label', '');
      label.textContent = this.t(key);
      item.append(label);
      item.addEventListener('click', run);

      return item;
    });

    menu.setAttribute('data-blok-database-file-actions', '');
    menu.style.width = menuWidthPx('db-file-actions', this.ctx.i18n.getLocale?.());
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', file.name);
    menu.append(...buttons);
    menu.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      const index = buttons.findIndex((button) => button === document.activeElement);
      const step = event.key === 'ArrowDown' ? 1 : -1;

      buttons[(index + step + buttons.length) % buttons.length].focus();
    });
    this.showFloating(menu, trigger.getBoundingClientRect());
    buttons[0].focus();
  }

  /**
   * notion-spec-2 §21.3 (E7-rename.png): a field under the row, the whole name
   * selected. "Report" over "a.pdf" saved "Report.pdf", so the old extension
   * comes back when the new name lacks it.
   */
  private openRename(file: FileValue, trigger: HTMLElement): void {
    const row = trigger.closest<HTMLElement>('[data-blok-database-file-row]') ?? trigger;
    const input = document.createElement('input');
    const extension = /[^.]\.([^./\s]+)$/.exec(file.name)?.[1];

    this.closeFileMenu();
    input.type = 'text';
    input.value = file.name;
    input.setAttribute('data-blok-database-file-rename', '');
    input.setAttribute('data-blok-field', 'text');
    input.setAttribute('aria-label', this.t('tools.database.filesRename'));
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      const typed = input.value.trim();
      const name = extension === undefined || typed === '' || typed.toLowerCase().endsWith(`.${extension.toLowerCase()}`) ? typed : `${typed}.${extension}`;

      this.closeFileMenu();
      if (name !== '' && name !== file.name) {
        this.setFiles(this.files.map((f) => (f.id === file.id ? { ...f, name } : f)));
      }
    });
    const rect = row.getBoundingClientRect();
    const box = document.createElement('div');

    box.setAttribute('data-blok-database-file-rename-box', '');
    box.appendChild(input);
    this.showFloating(box, new DOMRect(rect.left, rect.top, 0, rect.height));
    input.focus();
    input.select();
  }

  /** Inside the root, so a press on it is not an outside press; in the top layer, over the popover. */
  private showFloating(element: HTMLElement, below: DOMRect): void {
    this.root.appendChild(element);
    this.fileMenu = element;
    promoteToTopLayer(element);
    Object.assign(element.style, { position: 'fixed', left: `${below.left}px`, top: `${below.bottom}px` });
  }

  private closeFileMenu(): void {
    const menu = this.fileMenu;

    this.fileMenu = null;
    if (menu === null) return;
    const focused = menu.contains(document.activeElement);

    removeFromTopLayer(menu);
    menu.remove();
    if (focused && this.open) this.root.querySelector<HTMLElement>('[data-blok-database-files-add]')?.focus();
  }

  /** notion-spec-2 §19.17, §22.3: drags the file to a new place, or Alt+Arrow moves it one place. */
  private buildGrip(id: string): HTMLButtonElement {
    const grip = document.createElement('button');
    const moveTo = (beforeId: string | null): void => {
      const moved = this.files.find((file) => file.id === id);
      const rest = this.files.filter((file) => file.id !== id);
      const at = beforeId === null ? rest.length : rest.findIndex((file) => file.id === beforeId);

      if (moved === undefined) return;
      this.setFiles([...rest.slice(0, at), moved, ...rest.slice(at)]);
    };

    grip.type = 'button';
    grip.tabIndex = -1;
    grip.setAttribute('data-blok-database-file-grip', '');
    grip.setAttribute('aria-label', this.t('tools.database.dragOption'));
    grip.innerHTML = IconMenu20;
    grip.addEventListener('pointerdown', (event) => {
      startReorderDrag(event, this.list, id, (_, beforeId) => moveTo(beforeId), '[data-blok-database-file-row]');
    });
    grip.addEventListener('keydown', (event) => {
      if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
      event.preventDefault();
      event.stopPropagation();
      const ids = this.files.map((file) => file.id).filter((other) => other !== id);
      const to = this.files.findIndex((file) => file.id === id) + (event.key === 'ArrowUp' ? -1 : 1);

      if (to < 0 || to > ids.length) return;
      moveTo(ids[to] ?? null);
    });

    return grip;
  }

  private renderList(): void {
    this.addLabel.textContent = this.t(this.property.files?.limit === 1 && this.files.length > 0 ? 'tools.database.filesReplace' : 'tools.database.filesAdd');
    this.list.replaceChildren(...this.files.map((file) => {
      const row = document.createElement('div');
      const name = document.createElement('span');
      const remove = document.createElement('button');

      row.setAttribute('data-blok-database-file-row', file.id);
      name.textContent = file.name;

      remove.type = 'button';
      if (this.boxed) {
        remove.setAttribute('data-blok-database-file-menu', '');
        remove.setAttribute('aria-label', this.t('tools.database.fileMoreActions'));
        remove.setAttribute('aria-haspopup', 'menu');
        remove.innerHTML = IconDotsHorizontal16;
        remove.addEventListener('click', () => this.openFileMenu(file, remove));
        row.setAttribute('data-item-id', file.id);
        // notion-spec-2 §19.17: the ⋮⋮ grip and the page glyph lead each file row in the table box.
        const thumb = this.buildThumb(file, row, name);

        row.append(this.buildGrip(file.id), ...(thumb === null ? [fileChipIcon(), name] : [thumb]), remove);

        return row;
      }
      remove.setAttribute('data-blok-database-file-remove', '');
      remove.setAttribute('aria-label', this.t('tools.database.removeOption').replace('{option}', file.name));
      remove.innerHTML = IconCross16;
      remove.addEventListener('click', () => this.setFiles(this.files.filter((f) => f.id !== file.id)));
      row.append(name, remove);

      return row;
    }));
    if (!this.boxed) return;
    if (this.files.length > 0) this.list.after(this.downloadRow);
    else this.downloadRow.remove();
  }

  /** Notion shows an image file as its picture alone; one that will not load falls back to the named row. */
  private buildThumb(file: FileValue, row: HTMLElement, name: HTMLElement): HTMLImageElement | null {
    const src = isImageFile(file) ? safeImageSrc(file.url) : null;

    if (src === null) return null;
    const img = document.createElement('img');

    img.setAttribute('data-blok-database-file-thumb', '');
    img.alt = file.name;
    img.draggable = false;
    img.addEventListener('error', () => {
      row.removeAttribute('data-thumb');
      img.replaceWith(fileChipIcon(), name);
    }, { once: true });
    img.src = src;
    row.setAttribute('data-thumb', '');

    return img;
  }
}

export const openFilesEditor = (
  property: PropertyDefinition,
  value: PropertyValue | undefined,
  anchor: HTMLElement,
  ctx: CellEditorContext
): CellEditorHandle => new FilesEditor(property, value, anchor, ctx);
