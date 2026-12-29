import { menuWidth } from '../../components/utils/popover/menu-width';
import { createCoverControl } from '../../components/modules/pageTitle/cover-control';
import { createIconControl } from '../../components/modules/pageTitle/icon-control';
import { EmojiPicker } from '../callout/emoji-picker';
import { chooseLanding, playLanding } from '../callout/emoji-landing';
import { isPageCover } from '../../shared/page-cover';
import { readIcon } from '../page/page-values';
import { IconChevronUpDown20, IconMenu20, IconPlus20, IconTrash20, IconCalendar16, IconDotsHorizontal16, IconLock16, IconChevronUpDown16 } from '../../components/icons';
import { formatBytes } from '../../components/utils/format-bytes';
import { getUserOS } from '../../components/utils/browser';
import { prefersReducedMotion } from '../../components/utils/reduced-motion';
import { follow, hide as hideTooltip, offHover, onHover } from '../../components/utils/tooltip';
import type { I18n } from '../../../types';
import { safeImageSrc } from '../../components/utils/sanitize-url';
import { DEFAULT_MAX_SIZE } from '../file/constants';
import { openCellEditor, renderCellValue } from './cells';
import { OptionDrag, confirmOptionDelete, newSelectOption, placeDroppedOption } from './cells/option-editing';
import type { CellContext, CellEditorHandle } from './cells';
import { accessLine, openFormShare } from './database-form-share';
import type { FormShareHost } from './database-form-share';
import { DatabaseFormQuestionDrag } from './database-form-question-drag';
import { nameTakenError } from './database-name-taken-error';
import { DatabasePanel, panelInput, panelLabel, panelRow, panelSwitch } from './database-panel';
import { propertyTypeMeta } from './database-property-types';
import { openFlyout } from './database-sort-flyouts';
import type { DatabaseViewRenderer } from './database-view-renderer';
import { isReadOnlyType } from './property-values';
import { restView } from './rest-after-drop';
import { FORM_ASKABLE, formAnswerProblem, formQuestions } from '../../shared/database/form-questions';
import type { DatabasePerson, DatabaseRow, DatabaseSourceRef, DatabaseViewConfig, FormSettings, PropertyDefinition, PropertyType, PropertyValue, SelectOption, ViewPropertySetting } from './types';
import { resolveViewProperties, withPropertySetting } from './view-settings';
import type { ViewPropertyPatch } from './view-settings';

export interface DatabaseFormViewOptions {
  i18n: Pick<I18n, 't'> & Partial<Pick<I18n, 'getLocale'>>;
  /** Uploads a picked cover file and gives its URL. Without it, a cover comes from the gallery or a link. */
  uploadCover?: (file: File) => Promise<string>;
  view: DatabaseViewConfig;
  schema: PropertyDefinition[];
  readOnly: boolean;
  source?: DatabaseSourceRef;
  /** False: the answer was refused (say, the form closed meanwhile), so no thank-you screen. */
  onSubmit: (values: Record<string, PropertyValue>) => boolean | void;
  setQuestionSetting?: (propertyId: string, changes: ViewPropertyPatch) => void;
  /** A new property of this type, asked as the last question. */
  addQuestion?: (type: PropertyType, beforeId?: string) => PropertyDefinition | null;
  /** Makes an existing property the last question. */
  showQuestion?: (propertyId: string) => void;
  renameProperty?: (propertyId: string, name: string) => void;
  /** The property's whole new option list after a builder option edit, as the property menu's options list sends it. */
  changeOptions?: (propertyId: string, options: SelectOption[]) => void;
  /** Another property of this database already has `name`. Such a rename is refused (research/14 §3). */
  isNameTaken?: (propertyId: string, name: string) => boolean;
  changePropertyType?: (propertyId: string, type: PropertyType) => void;
  duplicateProperty?: (propertyId: string) => PropertyDefinition | null;
  deleteProperty?: (propertyId: string) => void;
  /** "View linked property": the property's own menu, at the question's ⋯. */
  openLinkedProperty?: (propertyId: string, anchor: HTMLElement) => void;
  /** Puts the question before `beforeId`; null makes it last. */
  moveQuestion?: (propertyId: string, beforeId: string | null) => void;
  /** The schema now, for a form that stays open across schema changes without redrawing. */
  liveSchema?: () => PropertyDefinition[];
  cellContext?: Partial<CellContext>;
  hasPeople?: boolean;
  onInteractionEnd?: () => void;
  submitted?: boolean;
  onSubmittedChange?: (submitted: boolean) => void;
  /** Who a respondent answers as, read when the form draws. Absent: no "Submitting response as" chip. */
  respondent?: () => DatabasePerson | undefined;
  /** The thank-you screen's "View my response" and "Email me a copy", read when it draws. Absent ones are not offered. */
  responseActions?: () => { view?: () => void; email?: () => void };
  /** The Share panel and the builder's access line. Only for someone who may edit the form. */
  share?: {
    /** Absent without `config.forms`: only closing the form is offered. */
    host?: FormShareHost;
    /** The saved settings, read live: the panel stays open across writes. */
    settings: () => FormSettings;
    update: (patch: Partial<FormSettings>) => void;
    copyLink: (link: string) => void;
  };
}


/** A property "Create N questions" counts and turns into a question. */
export const isAutoQuestion = (property: PropertyDefinition): boolean =>
  property.type !== 'title' && FORM_ASKABLE.includes(property.type) && !isReadOnlyType(property.type);

/** "New question" in Notion's "Select type" and "Question type" (research/19 §3b). Select, status and relation are absent. */
const NEW_QUESTION_TYPES: readonly PropertyType[] = [
  'text', 'multiSelect', 'date', 'person', 'files', 'number', 'checkbox', 'email', 'url', 'phone', 'place',
];

const PICKS_MANY: readonly PropertyType[] = ['multiSelect', 'person', 'relation'];

const INPUT_TYPES: Partial<Record<PropertyType, string>> = {
  url: 'url', email: 'email', phone: 'tel', number: 'number', date: 'date', checkbox: 'checkbox',
};

/** Notion's "Max selection" presets (research/12 §4); any other count goes in the custom field. */
const MAX_SELECTION_PRESETS = [1, 2, 3, 4, 5, 10] as const;

/** notion-motion.md Round 32 §1 (r32-a-movequestion-*): the Move question flyout is 280 wide. */
const MOVE_FLYOUT_WIDTH = 280;
const QUESTION_PANEL_GAP = 24;
/** Notion's option grip hints on its left, 6px off (notion-r6 mid.png), and keeps the hint, shown or pending, through the press. */
const DRAG_HINT = { placement: 'left', keepOnPress: true, keepPendingOnPress: true } as const;

/**
 * Multi-select and select default to a list (measured; select: notion-motion.md Round 32 §4).
 * Status keeps a dropdown: Notion's choice there is unmeasured.
 */
const showOptionsAs = (property: PropertyDefinition, setting: ViewPropertySetting): 'list' | 'dropdown' =>
  setting.showOptionsAs ?? (property.type === 'multiSelect' || property.type === 'select' ? 'list' : 'dropdown');

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLFieldSetElement | HTMLButtonElement;

interface FormDraft {
  viewId: string;
  source?: DatabaseSourceRef;
  answers: Map<string, {
    type: PropertyType;
    value: PropertyValue | undefined;
    targetDatabaseId?: string;
    targetDocumentId?: string;
  }>;
}

export class DatabaseFormView implements DatabaseViewRenderer {
  private readonly fields = new Map<string, { property: PropertyDefinition; field: Field; required: boolean; maxSelections?: number }>();
  private readonly answers = new Map<string, PropertyValue>();
  private submitted: boolean;
  private root: HTMLDivElement | null = null;
  private panel: DatabasePanel | null = null;
  private editor: CellEditorHandle | null = null;
  private building = false;
  /** A press inside the form: a redraw before its click would take the clicked control away. */
  private pressing = false;
  private destroying = false;
  /** The header's icon and cover controls: their pickers live in <body> and close with them. */
  private headerControls: Array<{ destroy(): void }> = [];
  private drag: DatabaseFormQuestionDrag | null = null;
  /** Closes an open Delete option prompt when the view goes away. */
  private confirmAbort: AbortController | null = null;

  constructor(private readonly options: DatabaseFormViewOptions) {
    this.submitted = options.submitted === true;
  }

  private dropHeaderControls(): void {
    this.headerControls.forEach((control) => control.destroy());
    this.headerControls = [];
  }

  get interacting(): boolean {
    const active = document.activeElement;

    return this.building || this.pressing || this.panel !== null || this.editor?.isOpen === true
      // The icon and cover pickers mark their button while open.
      || this.root?.querySelector('[data-blok-database-form-header] [aria-expanded="true"]') != null
      || (active?.matches('[data-blok-database-form-question-name], [data-blok-database-form-option-name], [data-blok-database-form-checkbox-label], input[data-blok-database-form-header-title], input[data-blok-database-form-header-description]') === true
        && this.root?.contains(active) === true);
  }

  captureDraft(): FormDraft | undefined {
    if (this.destroying) return undefined;
    const answers: FormDraft['answers'] = new Map();

    this.fields.forEach(({ property, field }, id) => {
      const value = { answer: this.answers.get(id) };

      if (field instanceof HTMLFieldSetElement) {
        value.answer = this.answer(property, field) ?? [];
      } else if (field instanceof HTMLInputElement && field.type === 'checkbox') {
        value.answer = field.checked;
      } else if (!(field instanceof HTMLButtonElement)) {
        value.answer = field.value;
      }
      answers.set(id, {
        type: property.type,
        value: structuredClone(value.answer),
        targetDatabaseId: property.relation?.targetDatabaseId,
        targetDocumentId: property.relation?.targetDocumentId,
      });
    });

    return { viewId: this.options.view.id, source: structuredClone(this.options.source), answers };
  }

  restoreDraft(draft: FormDraft): void {
    if (this.destroying || draft.viewId !== this.options.view.id
      || draft.source?.databaseId !== this.options.source?.databaseId
      || draft.source?.documentId !== this.options.source?.documentId) return;
    draft.answers.forEach(({ type, value, targetDatabaseId, targetDocumentId }, id) => {
      const entry = this.fields.get(id);

      if (entry === undefined || entry.property.type !== type) return;
      const { property, field } = entry;

      if (type === 'relation' && (property.relation?.targetDatabaseId !== targetDatabaseId
        || property.relation?.targetDocumentId !== targetDocumentId)) return;
      if (field instanceof HTMLButtonElement) {
        if (value === undefined) this.answers.delete(id);
        else this.answers.set(id, structuredClone(value));
        this.paintProviderField(property, field);
      } else if (field instanceof HTMLFieldSetElement) {
        const chosen = Array.isArray(value) ? value : [value];

        for (const box of field.querySelectorAll<HTMLInputElement>('input:is([type="radio"], [type="checkbox"])')) {
          box.checked = chosen.some((selected) => selected === box.value);
        }
      } else if (field instanceof HTMLInputElement && field.type === 'checkbox') {
        field.checked = value === true;
      } else if (typeof value === 'string') {
        field.value = value;
      }
    });
  }

  destroy(): void {
    this.destroying = true;
    this.dropHeaderControls();
    this.panel?.close();
    this.panel = null;
    this.editor?.cancel();
    this.editor = null;
    this.drag?.cleanup();
    this.confirmAbort?.abort();
  }

  createView(): HTMLDivElement {
    const root = document.createElement('div');

    root.setAttribute('data-blok-database-form', '');
    root.setAttribute('data-blok-keyboard-owner', '');
    root.addEventListener('pointerdown', () => {
      this.pressing = true;
      document.addEventListener('pointerup', () => setTimeout(() => {
        this.pressing = false;
      }), { once: true, capture: true });
    }, true);
    this.root = root;
    this.listenForDrag(root);
    this.fill(root);

    return root;
  }

  /** notion-motion.md Round 52 §3: a builder card drags from its blank area; its controls keep the press. */
  private listenForDrag(root: HTMLElement): void {
    const moveQuestion = this.options.moveQuestion;

    if (this.options.readOnly || this.options.setQuestionSetting === undefined || moveQuestion === undefined) return;
    const drag = new DatabaseFormQuestionDrag(root, (id, beforeId) => {
      // The drop lands in this pointerup: the press is over, so the move may redraw at once.
      this.pressing = false;
      moveQuestion(id, beforeId);
    });

    this.drag = drag;
    root.addEventListener('pointerdown', (event) => {
      const target = event.target;

      if (event.button !== 0 || !(target instanceof Element)) return;
      if (target.closest('input, textarea, select, button, label, a, [data-blok-database-form-gap]') !== null) return;
      const card = target.closest<HTMLElement>('[data-blok-database-form-question]');

      if (card === null || !root.contains(card) || card.querySelector(':scope > [data-blok-database-form-question-header]') === null) return;
      // No text selection while the card drags.
      event.preventDefault();
      drag.begin(card, event);
    });
  }

  private fill(root: HTMLDivElement): void {
    const { view, i18n } = this.options;

    this.editor?.cancel();
    this.editor = null;
    this.dropHeaderControls();
    root.replaceChildren();
    this.fields.clear();
    this.answers.clear();
    const builder = this.options.share !== undefined && !this.options.readOnly;

    const header = this.header(builder);

    if (header !== null) root.appendChild(header);
    if (builder) root.appendChild(this.accessBar());
    if (view.form?.closed === true) {
      // Detached fields keep draft transfer's schema checks while closed.
      this.questions();
      const closed = document.createElement('p');

      closed.setAttribute('data-blok-database-form-closed', '');
      closed.textContent = i18n.t('tools.database.formClosed');
      root.appendChild(closed);

      return;
    }
    if (this.submitted) {
      root.appendChild(this.confirmation());

      return;
    }

    // research/23 §6: above the questions, for the respondent only; the builder does not change.
    if (!builder && view.form?.anonymous === true) root.appendChild(this.anonymousPill());
    // Read-only submits make no row, so no Created by would name this person.
    const respondent = builder || this.options.readOnly || view.form?.anonymous === true ? undefined : this.options.respondent?.();

    // research/36 §13: with anonymous off, the respondent is named before submitting.
    if (respondent !== undefined) root.appendChild(this.respondentChip(respondent));
    const form = document.createElement('form');

    form.noValidate = true;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      // Enter in a lone answer submits a form even with no Submit button.
      if (!builder) this.submit();
    });
    this.questions().forEach((question, index) => {
      if (index > 0 && !this.options.readOnly && this.options.addQuestion !== undefined) question.appendChild(this.gapControl(question));
      form.appendChild(question);
    });
    if (!this.options.readOnly && this.options.addQuestion !== undefined) form.appendChild(this.addButton());

    // notion-motion.md Round 31 §1: only the preview has Submit.
    if (!builder) {
      const submit = document.createElement('button');

      submit.type = 'submit';
      submit.setAttribute('data-blok-database-form-submit', '');
      submit.textContent = view.form?.submitLabel ?? i18n.t('tools.database.formSubmit');
      form.appendChild(submit);
    }
    root.appendChild(form);
  }

  /**
   * A write from a box in the form. Chrome fires "change" after the box lost
   * focus, so the redraw must wait for the next control to settle.
   */
  private write(save: () => void): void {
    this.building = true;
    try {
      save();
    } finally {
      this.building = false;
    }
  }

  /** Ends a header or name edit, unless focus moves on inside the form: a redraw then would drop that control. */
  private endEdit(event: FocusEvent): void {
    if (this.destroying) return;
    if (event.relatedTarget instanceof Node && this.root?.contains(event.relatedTarget) === true) return;
    this.options.onInteractionEnd?.();
  }

  /**
   * The form's icon, cover, title and description (notion-motion.md Round 31 §1), kept in
   * the view's form settings beside its other texts. The builder edits them;
   * a respondent reads them, and sees nothing when all are unset.
   */
  private header(builder: boolean): HTMLElement | null {
    const { i18n } = this.options;
    const form = this.options.view.form;
    const share = this.options.share;
    const header = document.createElement('div');

    header.setAttribute('data-blok-database-form-header', '');
    if (!builder || share === undefined) {
      if (form?.title === undefined && form?.description === undefined && form?.icon === undefined && form?.cover === undefined) return null;
      // The controls load the emoji picker: a respondent gets them only for something saved.
      if (form?.icon !== undefined || form?.cover !== undefined) this.headerArt(header, null);
      if (form?.title !== undefined) {
        const title = document.createElement('h1');

        title.setAttribute('data-blok-database-form-header-title', '');
        title.textContent = form.title;
        header.appendChild(title);
      }
      if (form?.description !== undefined) {
        const description = document.createElement('p');

        description.setAttribute('data-blok-database-form-header-description', '');
        description.textContent = form.description;
        header.appendChild(description);
      }

      return header;
    }
    const box = (part: 'title' | 'description', placeholder: string): HTMLInputElement => {
      const input = document.createElement('input');
      const state = { saved: form?.[part] ?? '' };

      input.type = 'text';
      input.defaultValue = state.saved;
      input.placeholder = placeholder;
      input.setAttribute('aria-label', placeholder);
      input.setAttribute(`data-blok-database-form-header-${part}`, '');
      input.addEventListener('change', () => {
        const value = input.value.trim();

        if (value === state.saved) return;
        state.saved = value;
        this.write(() => share.update({ [part]: value === '' ? undefined : value }));
      });
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.isComposing) return;
        event.preventDefault();
        input.blur();
      });
      input.addEventListener('focusout', (event) => this.endEdit(event));

      return input;
    };

    this.headerArt(header, share);
    header.append(
      box('title', i18n.t('tools.database.formTitlePlaceholder')),
      box('description', i18n.t('tools.database.formDescriptionPlaceholder')),
    );

    return header;
  }

  /**
   * The icon row and the cover, through the page title's own controls. With `share` the
   * row offers "Form icon" and "Form cover" (Round 31 §1); without it, it only shows what is saved.
   */
  private headerArt(header: HTMLElement, share: DatabaseFormViewOptions['share'] | null): void {
    const { i18n } = this.options;
    const saved = (): FormSettings => share?.settings() ?? this.options.view.form ?? {};
    const readOnly = (): boolean => share === null;
    const row = document.createElement('div');
    const t = (key: string): string => i18n.t(key);
    const cover = createCoverControl(header, {
      // Saved data may be malformed: draw only a well-formed cover or icon.
      getCover: () => {
        const cover = saved().cover;

        return isPageCover(cover) ? cover : null;
      },
      setCover: (next) => {
        this.write(() => share?.update({ cover: next ?? undefined }));
        cover.redraw();
      },
      isReadOnly: readOnly,
      upload: () => (share === null ? null : this.options.uploadCover ?? null),
      labels: () => ({
        add: t('tools.database.formCover'),
        change: t('title.changeCover'),
        changeAria: t('title.changeCoverAria'),
        reposition: t('title.repositionCover'),
        repositionAria: t('title.repositionCoverAria'),
        savePosition: t('title.saveCoverPosition'),
        cancel: t('title.cancelCoverPosition'),
        dragHint: t('title.coverDragHint'),
        gallery: t('title.coverGallery'),
        upload: t('title.coverUpload'),
        link: t('title.coverLink'),
        remove: t('title.coverRemove'),
        uploadFile: t('title.coverUploadFile'),
        noUpload: t('title.coverNoUpload'),
        linkPlaceholder: t('title.coverLinkPlaceholder'),
        submit: t('title.coverSubmit'),
        linkNote: t('title.coverLinkNote'),
        invalid: t('title.coverInvalid'),
        uploadFailed: t('title.coverUploadFailed'),
        pickerAria: t('title.coverPickerAria'),
        galleryName: (id) => t(`tools.colorPicker.color.${id}`),
      }),
    });
    const icon = createIconControl(row, {
      getIcon: () => readIcon(saved().icon) ?? null,
      setIcon: (next) => {
        this.write(() => share?.update({ icon: next ?? undefined }));
        icon.redraw();
      },
      isReadOnly: readOnly,
      labels: () => ({ add: t('tools.database.formIcon'), change: t('title.changeIcon') }),
      picker: () => ({ i18n, locale: this.options.i18n.getLocale?.() ?? 'en' }),
      // Static on purpose: the database already ships the picker, and core's lazy loader would leak it into ./tools bundles.
      loadPicker: () => Promise.resolve({ Picker: EmojiPicker, landings: { chooseLanding, playLanding } }),
    }, () => [cover.addButton]);

    row.setAttribute('data-blok-database-form-header-row', '');
    this.headerControls.push(icon, cover);
    // A respondent with no icon gets no empty row.
    if (share !== null || readIcon(saved().icon) !== undefined) header.appendChild(row);
  }

  /** "🔒 Only members at <workspace> can fill out this form." + "Change" (research/19 §3d). */
  private accessBar(): HTMLElement {
    const bar = document.createElement('div');
    const icon = document.createElement('span');
    const text = document.createElement('span');
    const change = document.createElement('button');

    bar.setAttribute('data-blok-database-form-access', '');
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = IconLock16;
    text.textContent = accessLine(this.options.i18n, this.options.view.form, this.options.share?.host?.workspaceName);
    change.type = 'button';
    change.setAttribute('data-blok-database-form-access-change', '');
    change.setAttribute('data-blok-testid', 'database-form-access-change');
    change.textContent = this.options.i18n.t('tools.database.formShareChange');
    change.addEventListener('click', () => this.openShare(change));
    bar.append(icon, text, change);

    return bar;
  }

  private anonymousPill(): HTMLElement {
    const pill = document.createElement('p');

    pill.setAttribute('data-blok-database-form-anonymous', '');
    pill.textContent = this.options.i18n.t('tools.database.formAnonymousPill');

    return pill;
  }

  /** "Submitting response as [avatar] <name>", the avatar where the sentence names the person. */
  private respondentChip(person: DatabasePerson): HTMLElement {
    const chip = document.createElement('p');
    const [before, after = ''] = this.options.i18n.t('tools.database.formRespondentPill', { name: '\u0000' }).split('\u0000');
    const avatarUrl = person.avatarUrl === undefined ? null : safeImageSrc(person.avatarUrl);
    const avatar = document.createElement(avatarUrl === null ? 'span' : 'img');

    chip.setAttribute('data-blok-database-form-respondent', '');
    if (avatar instanceof HTMLImageElement && avatarUrl !== null) {
      avatar.src = avatarUrl;
      avatar.alt = '';
      avatar.setAttribute('data-blok-database-person-avatar', '');
    } else {
      // Drawn by CSS from the attribute, as a person chip's initial.
      avatar.setAttribute('data-blok-database-person-initial', [...person.name][0] ?? '');
      avatar.setAttribute('aria-hidden', 'true');
    }
    // Flex drops the spaces at the avatar's sides; the gap draws them.
    chip.append(before, avatar, `${person.name}${after}`);

    return chip;
  }

  /** Opens the Share panel; the toolbar's "Share form" and the access line's "Change" both land here. */
  openShare(anchor: HTMLElement): void {
    const share = this.options.share;

    if (this.destroying || share === undefined || this.options.readOnly) return;
    this.building = true;
    this.panel?.close();
    const panel = openFormShare({
      anchor,
      i18n: this.options.i18n,
      settings: share.settings,
      ...(share.host === undefined ? {} : { host: share.host }),
      update: share.update,
      copyLink: share.copyLink,
      onClose: () => {
        if (this.panel === panel) this.panel = null;
        if (!this.destroying) this.options.onInteractionEnd?.();
      },
    });

    this.panel = panel;
    panel.open();
    this.building = false;
  }

  private confirmation(): HTMLElement {
    const done = document.createElement('div');
    const text = document.createElement('p');
    const again = document.createElement('button');

    done.setAttribute('data-blok-database-form-done', '');
    text.setAttribute('data-blok-database-form-confirmation', '');
    text.setAttribute('role', 'status');
    text.textContent = this.options.view.form?.confirmation ?? this.options.i18n.t('tools.database.formSubmitted');
    again.type = 'button';
    again.setAttribute('data-blok-database-form-again', '');
    again.textContent = this.options.i18n.t('tools.database.formSubmitAnother');
    again.addEventListener('click', () => this.setSubmitted(false));
    done.append(text);
    const actions = this.options.responseActions?.() ?? {};
    const buttons = [
      actions.view === undefined ? null : this.responseButton('view', 'database-form-view-response', 'tools.database.formViewResponse', actions.view),
      actions.email === undefined ? null : this.responseButton('email', 'database-form-email-copy', 'tools.database.formEmailCopy', actions.email),
    ].filter((button): button is HTMLButtonElement => button !== null);

    if (buttons.length > 0) {
      const row = document.createElement('div');

      row.setAttribute('data-blok-database-form-response-actions', '');
      row.append(...buttons);
      done.append(row);
    }
    done.append(again);

    return done;
  }

  private responseButton(kind: 'view' | 'email', testId: string, key: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button');

    button.type = 'button';
    button.setAttribute('data-blok-database-form-response-action', kind);
    button.setAttribute('data-blok-testid', testId);
    button.textContent = this.options.i18n.t(key);
    button.addEventListener('click', onClick);

    return button;
  }

  private setSubmitted(submitted: boolean): void {
    this.submitted = submitted;
    this.options.onSubmittedChange?.(submitted);
    if (this.root !== null) this.fill(this.root);
  }

  appendRow(_container: HTMLElement, _row: DatabaseRow): void {}

  removeRow(_wrapper: HTMLElement, _rowId: string): void {}

  updateRowTitle(_wrapper: HTMLElement, _rowId: string, _title: string): void {}

  private questions(): HTMLElement[] {
    return formQuestions(this.options.view, this.options.schema).map(({ property, setting }) => this.question(property, setting));
  }

  private question(property: PropertyDefinition, setting: ViewPropertySetting): HTMLElement {
    const { i18n } = this.options;
    const wrapper = document.createElement('div');
    const id = `blok-form-${this.options.view.id}-${property.id}`.replace(/[^A-Za-z0-9_-]/g, '_');
    const label = document.createElement('label');
    const field = this.field(property, id, setting);
    const required = setting.required === true;

    wrapper.setAttribute('data-blok-database-form-question', property.id);
    label.setAttribute('data-blok-database-form-label', '');
    label.htmlFor = id;
    label.textContent = setting.questionName ?? property.name;
    if (required) {
      const mark = document.createElement('span');

      mark.setAttribute('data-blok-database-form-required-mark', '');
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = ' *';
      label.appendChild(mark);
    }
    if (!this.options.readOnly && this.options.setQuestionSetting !== undefined) {
      const header = document.createElement('div');
      const menu = document.createElement('button');
      const name = this.nameField(property, setting);

      // The name is a textbox now: the answer needs its own name.
      field.setAttribute('aria-label', setting.questionName ?? property.name);
      header.setAttribute('data-blok-database-form-question-header', '');
      menu.type = 'button';
      menu.setAttribute('data-blok-database-form-question-menu', '');
      menu.setAttribute('data-blok-testid', 'database-form-question-menu');
      menu.setAttribute('aria-label', i18n.t('tools.database.formEditQuestion'));
      // The CSS keeps the hover-only chip shown while its menu is open.
      menu.setAttribute('aria-expanded', 'false');
      menu.innerHTML = IconDotsHorizontal16;
      menu.addEventListener('click', () => this.openQuestionMenu(property, menu));
      header.append(name.input, menu);
      wrapper.append(header, name.error);
    } else {
      wrapper.appendChild(label);
    }
    const hints: string[] = [];

    if (PICKS_MANY.includes(property.type)) {
      const limit = document.createElement('p');

      limit.id = `${id}-limit`;
      limit.setAttribute('data-blok-database-form-selection-limit', '');
      limit.textContent = setting.maxSelections === undefined
        ? i18n.t('tools.database.formSelectionUnlimited')
        : i18n.t('tools.database.formSelectionLimit', { count: setting.maxSelections });
      hints.push(limit.id);
      wrapper.appendChild(limit);
    }
    if (property.type === 'files' && this.options.cellContext?.uploadFile !== undefined) {
      const limit = document.createElement('p');

      limit.id = `${id}-file-limit`;
      limit.setAttribute('data-blok-database-form-file-limit', '');
      limit.textContent = i18n.t('tools.database.formFileSizeLimit', { size: formatBytes(DEFAULT_MAX_SIZE) });
      hints.push(limit.id);
      wrapper.appendChild(limit);
    }
    if (setting.description !== undefined && setting.description !== '') {
      const help = document.createElement('p');

      help.id = `${id}-help`;
      help.setAttribute('data-blok-database-form-description', '');
      help.textContent = setting.description;
      hints.push(help.id);
      wrapper.appendChild(help);
    }
    if (hints.length > 0) field.setAttribute('aria-describedby', hints.join(' '));
    if (field instanceof HTMLFieldSetElement || field instanceof HTMLButtonElement) {
      if (required) field.setAttribute('aria-required', 'true');
    } else {
      field.required = required;
    }
    wrapper.appendChild(this.answerBox(property, field, setting));

    const maxSelections = PICKS_MANY.includes(property.type) ? setting.maxSelections : undefined;

    this.fields.set(property.id, { property, field, required, maxSelections });

    return wrapper;
  }

  private field(property: PropertyDefinition, id: string, setting: ViewPropertySetting): Field {
    const options = [...(property.config?.options ?? [])].sort((a, b) => (a.position < b.position ? -1 : 1));
    const builder = this.isBuilder();

    // notion-motion.md Round 75 §2: the builder's date answer is a picker field, not a native date box.
    if (property.type === 'person' || property.type === 'files' || property.type === 'relation' || (builder && property.type === 'date')) {
      return this.providerField(property, id, setting);
    }
    if (builder && this.options.changeOptions !== undefined && (property.type === 'select' || property.type === 'multiSelect')
      && showOptionsAs(property, setting) === 'list') {
      return this.optionRows(property, options, id, property.type === 'select' ? 'radio' : 'checkbox');
    }
    // notion-motion.md Round 76 §3, Round 77 §4: a dropdown keeps editable rows, with no mark, under a hint field.
    if (builder && this.options.changeOptions !== undefined && (property.type === 'select' || property.type === 'multiSelect')) {
      return this.optionRows(property, options, id, null);
    }
    if (property.type === 'select' && showOptionsAs(property, setting) === 'list') {
      return this.choiceList(options, id, 'radio');
    }
    if (property.type === 'multiSelect' && showOptionsAs(property, setting) === 'dropdown') {
      return this.providerField(property, id, setting);
    }
    if (property.type === 'select') {
      const select = document.createElement('select');
      const none = document.createElement('option');

      none.value = '';
      select.appendChild(none);
      options.forEach((option) => {
        const el = document.createElement('option');

        el.value = option.id;
        el.textContent = option.label;
        select.appendChild(el);
      });
      select.id = id;

      return select;
    }
    if (property.type === 'multiSelect') {
      return this.choiceList(options, id, 'checkbox', setting.maxSelections);
    }
    const field = (property.type === 'text' || property.type === 'richText') && setting.longAnswer === true
      ? document.createElement('textarea')
      : document.createElement('input');

    if (field instanceof HTMLInputElement) field.type = INPUT_TYPES[property.type] ?? 'text';
    field.id = id;
    // notion-motion.md Round 31 §1: the builder's answer box reads "Respondent's answer".
    if (this.options.share !== undefined && !this.options.readOnly && field.type !== 'checkbox' && field.type !== 'date') {
      field.placeholder = this.options.i18n.t('tools.database.formAnswerPlaceholder');
    }

    return field;
  }

  /** Notion names both select types "Multiple choice" as questions. */
  private typeLabel(type: PropertyType): string {
    return this.options.i18n.t(type === 'select' || type === 'multiSelect'
      ? 'tools.database.formTypeMultipleChoice'
      : propertyTypeMeta(type).labelKey);
  }

  /** The builder: a writable form that edits its questions. A respondent's form, and the Preview, answer them. */
  private isBuilder(): boolean {
    return !this.options.readOnly && this.options.setQuestionSetting !== undefined;
  }

  /**
   * notion-motion.md Round 75 §2: the builder edits a choice question's options in place, one row per
   * option, then "Add option". Each edit sends the property's whole option list.
   */
  private optionRows(property: PropertyDefinition, options: SelectOption[], id: string, kind: 'radio' | 'checkbox' | null): HTMLFieldSetElement {
    const set = document.createElement('fieldset');
    const add = document.createElement('button');
    const label = document.createElement('span');
    // The list as last sent: the host redraws only once the builder is idle, so a second edit builds on the first.
    const state = { options };
    const taken = (name: string, except?: string): boolean =>
      state.options.some((option) => option.id !== except && option.label.toLowerCase() === name.toLowerCase());
    const send = (next: SelectOption[]): void => {
      state.options = next;
      this.write(() => this.options.changeOptions?.(property.id, next));
    };
    const ROW = 'data-blok-database-form-option';
    const rowOf = (optionId: string): HTMLElement | null => set.querySelector<HTMLElement>(`[${ROW}="${CSS.escape(optionId)}"]`);
    const drag = new OptionDrag(set, () => state.options, (dropped, others, index) => {
      const dragged = state.options.find((option) => option.id === dropped);
      const row = rowOf(dropped);

      if (dragged === undefined || row === null) return;
      const placed = placeDroppedOption(property, others, index, dragged);
      const before = others[index];

      restView(set);
      set.insertBefore(row, before === undefined ? add : rowOf(before.id));
      send(state.options.map((option) => (option.id === dropped ? placed : option)).sort((a, b) => (a.position < b.position ? -1 : 1)));
    }, () => undefined, ROW);

    // A row names an option; a new row gets its option on its first name, then renames it like the others.
    const nameRow = (optionId: string | null): HTMLElement => {
      const { row, name, handle, remove } = this.optionRow(kind);
      const dragHint = this.options.i18n.t('blockSettings.dragToMove');
      const owner = { id: optionId };
      const saved = (): string => state.options.find((entry) => entry.id === owner.id)?.label ?? '';

      if (optionId !== null) row.setAttribute(ROW, optionId);
      // A sorted list puts a dropped option straight back, as in the property menu.
      handle.addEventListener('pointerdown', (event) => {
        if (owner.id === null || property.optionSort !== undefined) return;
        // Notion's "Drag to move" stays up through the drag and moves with the row.
        const moved = { any: false };
        const move = (): void => {
          moved.any = true;
          follow(handle, DRAG_HINT);
        };
        const end = (upEvent: PointerEvent): void => {
          document.removeEventListener('pointermove', move);
          document.removeEventListener('pointerup', end);
          document.removeEventListener('pointercancel', end);
          if (moved.any) this.restDragHint(handle, dragHint, upEvent);
        };

        drag.start(event, owner.id);
        // After the reorder's own listener, so the row has moved when the hint is placed.
        document.addEventListener('pointermove', move);
        document.addEventListener('pointerup', end);
        document.addEventListener('pointercancel', end);
      });
      remove.addEventListener('click', () => {
        const doomed = owner.id;

        // An unnamed new row holds no option, so it goes without asking (Notion's case is unmeasured).
        if (doomed === null) {
          row.remove();

          return;
        }
        void this.confirmDeleteOption(set).then((confirmed) => {
          if (!confirmed) return;
          row.remove();
          send(state.options.filter((entry) => entry.id !== doomed));
        });
      });

      name.defaultValue = saved();
      name.setAttribute('aria-label', this.options.i18n.t(optionId === null ? 'tools.database.addOption' : 'tools.database.optionName'));
      name.addEventListener('change', () => {
        const next = name.value.trim();

        if (next === '' || next === saved() || taken(next, owner.id ?? undefined)) {
          name.value = saved();

          return;
        }
        if (owner.id === null) {
          const option = newSelectOption(state.options, next);

          owner.id = option.id;
          row.setAttribute(ROW, option.id);
          send([...state.options, option]);

          return;
        }
        send(state.options.map((entry) => (entry.id === owner.id ? { ...entry, label: next } : entry)));
      });
      // Notion's label for a new option is unmeasured, so an empty new row waits for one and leaves when blurred.
      name.addEventListener('focusout', () => {
        if (owner.id === null && name.value.trim() === '') row.remove();
      });

      return row;
    };

    set.id = id;
    set.setAttribute('data-blok-database-form-options', '');
    if (kind === null) set.appendChild(this.dropdownHint());
    options.forEach((option) => set.appendChild(nameRow(option.id)));
    add.type = 'button';
    add.setAttribute('data-blok-database-form-add-option', '');
    add.setAttribute('data-blok-testid', 'database-form-add-option');
    add.innerHTML = IconPlus20;
    label.textContent = this.options.i18n.t('tools.database.formAddOption');
    add.appendChild(label);
    add.addEventListener('click', () => {
      const row = nameRow(null);

      set.insertBefore(row, add);
      row.querySelector<HTMLInputElement>('[data-blok-database-form-option-name]')?.focus();
    });
    set.appendChild(add);

    return set;
  }

  /** notion-motion.md Round 77 §4 "Delete option": Notion asks first. */
  private confirmDeleteOption(source: Element): Promise<boolean> {
    this.confirmAbort?.abort();
    this.confirmAbort = new AbortController();

    return confirmOptionDelete((key) => this.options.i18n.t(key), { directionSource: source, signal: this.confirmAbort.signal });
  }

  /**
   * One builder option row: a radio or checkbox that only shows the kind (none in a dropdown), then the option's name.
   * notion-motion.md Round 76 §3: hovered, it shows "Drag to move" and "Delete option".
   */
  private optionRow(kind: 'radio' | 'checkbox' | null): { row: HTMLElement; name: HTMLInputElement; handle: HTMLButtonElement; remove: HTMLButtonElement } {
    const row = document.createElement('div');
    const name = document.createElement('input');
    const control = (attr: string, icon: string, label: string): HTMLButtonElement => {
      const button = document.createElement('button');

      button.type = 'button';
      button.setAttribute(attr, '');
      button.setAttribute('aria-label', this.options.i18n.t(label));
      button.innerHTML = icon;

      return button;
    };
    const handle = control('data-blok-database-form-option-handle', IconMenu20, 'blockSettings.dragToMove');

    onHover(handle, this.options.i18n.t('blockSettings.dragToMove'), DRAG_HINT);
    const remove = control('data-blok-database-form-option-delete', IconTrash20, 'tools.database.formDeleteOption');

    row.setAttribute('data-blok-database-form-option', '');
    row.appendChild(handle);
    if (kind !== null) row.appendChild(this.inertBox(kind));
    name.type = 'text';
    name.setAttribute('data-blok-database-form-option-name', '');
    name.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      name.blur();
    });
    name.addEventListener('focusout', (event) => this.endEdit(event));
    row.append(name, remove);

    return { row, name, handle, remove };
  }

  /**
   * Notion shows no hint over a grip just dropped under the pointer: it hides at the drop and comes back
   * only after the pointer leaves the grip and returns.
   * @param handle - the option's grip
   * @param hint - its hint text
   * @param up - the release; off the grip there is no leave to wait for, so the hint stays bound
   */
  private restDragHint(handle: HTMLElement, hint: string, up: PointerEvent): void {
    hideTooltip();
    // Read after the drop: the reorder's own pointerup listener has already moved the row.
    const box = handle.getBoundingClientRect();
    const onGrip = up.clientX >= box.left && up.clientX <= box.right && up.clientY >= box.top && up.clientY <= box.bottom;

    if (!onGrip) return;
    offHover(handle);
    handle.addEventListener('mouseleave', () => onHover(handle, hint, DRAG_HINT), { once: true });
  }

  /** A radio or checkbox that only shows a question's kind in the builder. */
  private inertBox(kind: 'radio' | 'checkbox'): HTMLInputElement {
    const box = document.createElement('input');

    box.type = kind;
    box.tabIndex = -1;
    box.setAttribute('aria-hidden', 'true');
    box.addEventListener('click', (event) => event.preventDefault());

    return box;
  }

  /** notion-motion.md Round 76 §3: a Select dropdown's builder field reads a hint and ends in a chevron. */
  private dropdownHint(): HTMLElement {
    const hint = document.createElement('div');

    hint.setAttribute('data-blok-database-form-dropdown-hint', '');
    hint.append(this.options.i18n.t('tools.database.formDropdownHint'), this.dropdownChevron(true));

    return hint;
  }

  /**
   * notion-motion.md Round 75 §2: the builder's checkbox answer sits in a 36-tall row.
   * Round 76 §3: a label field follows the box; the label is the question's, not the property's.
   */
  private checkboxRow(property: PropertyDefinition, field: Field, setting: ViewPropertySetting): HTMLElement {
    const row = document.createElement('div');
    const label = document.createElement('textarea');

    row.setAttribute('data-blok-database-form-checkbox-row', '');
    // notion-motion.md Round 77 §4 "Builder checkbox": the builder's box is disabled.
    if (field instanceof HTMLInputElement) field.setAttribute('disabled', '');
    label.rows = 1;
    label.value = setting.checkboxLabel ?? '';
    label.placeholder = this.options.i18n.t('tools.database.formCheckboxLabelPlaceholder');
    label.setAttribute('data-blok-database-form-checkbox-label', '');
    label.setAttribute('aria-label', this.options.i18n.t('tools.database.formCheckboxLabelPlaceholder'));
    label.addEventListener('change', () => {
      const next = label.value.trim();

      label.value = next;
      this.write(() => this.options.setQuestionSetting?.(property.id, { checkboxLabel: next === '' ? undefined : next }));
    });
    label.addEventListener('focusout', (event) => this.endEdit(event));
    // notion-motion.md Round 77 §4: Enter in the label does nothing; the label stays one line.
    // Rounds 78–79 §3: Home and End move the caret to the label's ends and the page stays;
    // macOS Home/End in a one-line textarea scroll the page instead. Chords were matched natively, so they stay the browser's.
    label.addEventListener('keydown', (event) => {
      if (event.isComposing) return;
      if (event.key === 'Enter') {
        event.preventDefault();

        return;
      }
      const plain = !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
      const caret = ({ Home: 0, End: label.value.length } as Record<string, number>)[event.key];

      if (caret === undefined || !plain || !getUserOS().mac) return;
      event.preventDefault();
      label.setSelectionRange(caret, caret);
    });
    row.append(field, label);

    return row;
  }

  /** What a question shows under its title: the field, or a checkbox row around it. */
  private answerBox(property: PropertyDefinition, field: Field, setting: ViewPropertySetting): HTMLElement {
    if (property.type !== 'checkbox') return field;
    if (this.isBuilder()) return this.checkboxRow(property, field, setting);

    // notion-motion.md Round 77 §4 "Respondents": the label shows as text 12 after the box.
    // It wraps the box, not `for`: a Preview's ids repeat the builder's behind it.
    // Round 79 §3: with no label the row still holds the box, so it keeps its 18 slot and mark.
    const row = document.createElement('label');

    row.setAttribute('data-blok-database-form-checkbox-answer', '');
    row.append(field);
    if (setting.checkboxLabel !== undefined) {
      const text = document.createElement('span');

      text.setAttribute('data-blok-database-form-checkbox-text', '');
      text.textContent = setting.checkboxLabel;
      row.append(text);
    }

    return row;
  }

  private choiceList(options: SelectOption[], id: string, kind: 'radio' | 'checkbox', maxSelections?: number): HTMLFieldSetElement {
    const set = document.createElement('fieldset');

    set.id = id;
    options.forEach((option) => {
      const choice = document.createElement('label');
      const box = document.createElement('input');

      box.type = kind;
      box.name = id;
      box.value = option.id;
      box.addEventListener('change', () => {
        if (box.checked && maxSelections !== undefined && set.querySelectorAll('input:checked').length > maxSelections) {
          box.checked = false;
        }
      });
      choice.append(box, document.createTextNode(option.label));
      set.appendChild(choice);
    });

    return set;
  }

  private paintProviderField(property: PropertyDefinition, field: HTMLButtonElement): void {
    const value = this.answers.get(property.id);
    // Only a Dropdown multiple choice reaches a provider field as multiSelect.
    const chevron: HTMLSpanElement[] = [];

    if (property.type === 'multiSelect') chevron.push(this.dropdownChevron());
    if (property.type === 'date') chevron.push(this.dateGlyph());

    field.toggleAttribute('data-empty', value === undefined);
    if (value === undefined) {
      // notion-motion.md Round 76 §3: the builder's empty date reads "Respondent's answer". Other provider fields there are unmeasured.
      const empty = property.type === 'date' && this.isBuilder() ? 'tools.database.formAnswerPlaceholder' : 'tools.database.formChooseAnswer';

      field.replaceChildren(this.options.i18n.t(empty), ...chevron);

      return;
    }
    const context = { ...this.options.cellContext, i18n: this.options.i18n, readOnly: false, openRelated: undefined };
    const shown = renderCellValue(property, value, context);

    shown.querySelectorAll('a').forEach((link) => link.replaceWith(link.textContent ?? ''));
    field.replaceChildren(shown, ...chevron);
  }

  /** research/12 §4: Notion's Dropdown question box ends in an up/down chevron. The builder hint's slot is 16px. */
  private dropdownChevron(small = false): HTMLSpanElement {
    const chevron = document.createElement('span');

    chevron.setAttribute('data-blok-database-form-dropdown-chevron', '');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = small ? IconChevronUpDown16 : IconChevronUpDown20;

    return chevron;
  }

  /** notion-motion.md Round 75 §2: Notion's date answer ends in a 16px calendar glyph. */
  private dateGlyph(): HTMLSpanElement {
    const glyph = document.createElement('span');

    glyph.setAttribute('data-blok-database-form-date-glyph', '');
    glyph.setAttribute('aria-hidden', 'true');
    glyph.innerHTML = IconCalendar16;

    return glyph;
  }

  private providerField(property: PropertyDefinition, id: string, setting: ViewPropertySetting): HTMLButtonElement {
    const field = document.createElement('button');
    const context = { ...this.options.cellContext, i18n: this.options.i18n, readOnly: false, openRelated: undefined };
    const paint = (): void => this.paintProviderField(property, field);

    field.type = 'button';
    field.id = id;
    field.setAttribute('data-blok-database-form-provider-answer', '');
    if (property.type === 'multiSelect') field.setAttribute('data-blok-database-form-dropdown', '');
    if (property.type === 'date') field.setAttribute('data-blok-database-form-date', '');
    field.setAttribute('aria-label', setting.questionName ?? property.name);
    field.addEventListener('click', () => {
      if (this.destroying) return;
      this.building = true;
      this.editor?.close();
      this.editor = openCellEditor(property, this.answers.get(property.id), field, {
        ...context,
        ...(property.type === 'files' && context.uploadFile !== undefined ? { uploadFile: this.cappedUpload(field, context.uploadFile) } : {}),
        maxSelections: setting.maxSelections,
        onCommit: (value) => {
          if (this.destroying) return;
          if (value === null || (Array.isArray(value) && value.length === 0)) this.answers.delete(property.id);
          else this.answers.set(property.id, value);
          paint();
        },
        onClose: () => {
          this.editor = null;
          if (!this.destroying) this.options.onInteractionEnd?.();
        },
      });
      this.building = false;
    });
    paint();

    return field;
  }

  /**
   * The database upload path has no size cap of its own, so the form keeps
   * the file tool's default; a larger file shows the file tool's message.
   */
  private cappedUpload(field: HTMLElement, upload: NonNullable<CellContext['uploadFile']>): NonNullable<CellContext['uploadFile']> {
    return (file) => {
      const wrapper = field.closest('[data-blok-database-form-question]');

      wrapper?.querySelector('[data-blok-database-form-file-error]')?.remove();
      if (file.size <= DEFAULT_MAX_SIZE) return upload(file);
      const error = document.createElement('p');

      error.setAttribute('data-blok-database-form-file-error', '');
      error.setAttribute('role', 'alert');
      error.textContent = this.options.i18n.t('tools.file.errorFileTooLarge')
        .replace(/\{size\}/g, formatBytes(file.size))
        .replace(/\{max\}/g, formatBytes(DEFAULT_MAX_SIZE));
      field.after(error);

      return Promise.reject(new Error('FILE_TOO_LARGE'));
    };
  }

  /**
   * The question name, edited in the card (notion-motion.md Round 31 §1). With
   * sync on it renames the property; a taken name is refused (research/14 §3).
   * Writes land on change or Enter, never per key.
   */
  private nameField(initial: PropertyDefinition, setting: ViewPropertySetting): { input: HTMLInputElement; error: HTMLElement } {
    const { i18n } = this.options;
    const input = document.createElement('input');
    const synced = setting.questionName === undefined;
    const state = { property: initial, saved: setting.questionName ?? initial.name };
    const taken = nameTakenError(input, 'data-blok-database-form-question-name-error', i18n);
    const isTaken = (name: string): boolean => synced && name !== state.property.name && this.options.isNameTaken?.(state.property.id, name) === true;
    const commit = (): void => {
      const name = input.value.trim();

      if (name === '') {
        input.value = state.saved;
        taken.show(null);

        return;
      }
      if (name === state.saved || isTaken(name)) return;
      state.saved = name;
      if (!synced) {
        this.write(() => this.options.setQuestionSetting?.(state.property.id, { questionName: name }));

        return;
      }
      this.write(() => this.options.renameProperty?.(state.property.id, name));
      state.property = { ...state.property, name };
    };

    input.type = 'text';
    input.defaultValue = state.saved;
    input.placeholder = i18n.t('tools.database.formQuestionNamePlaceholder');
    input.setAttribute('aria-label', i18n.t('tools.database.formQuestionName'));
    input.setAttribute('data-blok-database-form-question-name', '');
    input.setAttribute('data-blok-testid', 'database-form-question-name');
    input.addEventListener('input', () => {
      const name = input.value.trim();

      taken.show(isTaken(name) ? name : null);
    });
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      if (!taken.element.hidden) return;
      commit();
      input.blur();
    });
    input.addEventListener('focusout', (event) => this.endEdit(event));

    return { input, error: taken.element };
  }

  /**
   * The "+" in the gap above a card (notion-motion.md Round 31 §1). A click
   * opens a slot there and Select type; Escape removes the slot.
   */
  private gapControl(card: HTMLElement): HTMLElement {
    const gap = document.createElement('div');
    const add = document.createElement('button');
    const beforeId = card.getAttribute('data-blok-database-form-question') ?? undefined;

    gap.setAttribute('data-blok-database-form-gap', '');
    add.type = 'button';
    add.setAttribute('data-blok-database-form-insert', '');
    add.setAttribute('data-blok-testid', 'database-form-insert-question');
    add.setAttribute('aria-label', this.options.i18n.t('tools.database.formAddQuestion'));
    const box = document.createElement('span');

    box.setAttribute('data-blok-database-form-insert-box', '');
    box.innerHTML = IconPlus20;
    add.appendChild(box);
    add.addEventListener('click', () => {
      const slot = document.createElement('div');

      slot.setAttribute('data-blok-database-form-slot', '');
      card.before(slot);
      this.openSelectType(slot, card, beforeId);
    });
    gap.appendChild(add);

    return gap;
  }

  /**
   * The round "+" under the cards (notion-motion.md Round 52 §3). Select type opens beside
   * a slot it adds above, which is column wide like the slot above a card.
   */
  private addButton(): HTMLButtonElement {
    const label = this.options.i18n.t('tools.database.formAddQuestion');
    const add = document.createElement('button');

    add.type = 'button';
    add.setAttribute('data-blok-database-form-add', '');
    add.setAttribute('data-blok-testid', 'database-form-add-question');
    add.setAttribute('aria-label', label);
    add.innerHTML = IconPlus20;
    onHover(add, label);
    add.addEventListener('click', () => {
      const slot = document.createElement('div');

      slot.setAttribute('data-blok-database-form-slot', '');
      add.before(slot);
      this.openSelectType(slot, add);
    });

    return add;
  }

  /** Notion's "Select type" (research/19 §3b): existing properties that are not questions yet, then new question types. */
  private openSelectType(anchor: HTMLElement, before: HTMLElement = anchor, beforeId?: string): void {
    if (this.destroying) return;
    this.building = true;
    this.panel?.close();
    const { i18n, view, schema } = this.options;
    const asked = new Set(resolveViewProperties(view, schema).filter((entry) => entry.visible).map((entry) => entry.id));
    // notion-motion.md Round 31 §1 / Round 44 §1: beside the column like Question options.
    const panel = new DatabasePanel({
      anchor,
      beside: QUESTION_PANEL_GAP,
      besideFlip: true,
      testId: 'database-form-select-type',
      width: menuWidth('db-form-select-type', i18n.getLocale?.()),
      surfaceClass: 'blok-database-form-type-menu',
      backLabel: i18n.t('tools.database.peekBack'),
      closeLabel: i18n.t('tools.database.close'),
      onClose: () => {
        if (anchor.hasAttribute('data-blok-database-form-slot')) anchor.remove();
        if (this.panel === panel) this.panel = null;
        if (!this.destroying) this.options.onInteractionEnd?.();
      },
      root: {
        title: i18n.t('tools.database.formSelectType'),
        build: () => {
          const existing = this.options.showQuestion === undefined
            ? []
            : this.options.schema.filter((property) => isAutoQuestion(property) && !asked.has(property.id));
          const rows: HTMLElement[] = existing.length === 0 ? [] : [
            panelLabel(i18n.t('tools.database.formExistingProperties')),
            ...existing.map((property) => {
              const row = panelRow({
                label: property.name,
                description: i18n.t(propertyTypeMeta(property.type).labelKey),
                icon: propertyTypeMeta(property.type).icon,
                testId: `database-form-existing-${property.id}`,
                onClick: () => {
                  panel.close();
                  this.options.showQuestion?.(property.id);
                },
              });

              row.setAttribute('data-blok-database-form-existing-row', '');

              return row;
            }),
          ];

          return [
            ...rows,
            panelLabel(i18n.t('tools.database.formNewQuestion')),
            ...NEW_QUESTION_TYPES.filter((type) => type !== 'person' || this.options.hasPeople === true).map((type) => {
              const row = panelRow({
                label: this.typeLabel(type),
                icon: propertyTypeMeta(type).icon,
                testId: `database-form-new-${type}`,
                onClick: () => {
                  panel.close();
                  this.addQuestion(before, type, beforeId);
                },
              });

              // Round 31 §1: 44 tall, the glyph in a framed 32px box.
              row.setAttribute('data-blok-database-form-type-row', '');

              return row;
            }),
          ];
        },
      },
    });

    this.panel = panel;
    panel.open();
    this.building = false;
  }

  private addQuestion(anchor: HTMLElement, type: PropertyType, beforeId?: string): void {
    if (this.destroying) return;
    this.building = true;
    const property = this.options.addQuestion?.(type, beforeId);

    if (property === undefined || property === null) {
      this.building = false;
      this.options.onInteractionEnd?.();

      return;
    }
    this.options.schema = [...this.options.schema, property];
    const wrapper = this.question(property, { id: property.id, visible: true });

    anchor.before(wrapper);
    const menu = wrapper.querySelector<HTMLButtonElement>('[data-blok-testid="database-form-question-menu"]');

    if (menu !== null) this.openQuestionMenu(property, menu);
    // notion-motion.md Round 52 §3: after the panel's own first focus, so the name keeps it.
    const name = wrapper.querySelector<HTMLInputElement>('[data-blok-database-form-question-name]');

    name?.focus();
    name?.select();
    wrapper.scrollIntoView?.({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    this.building = false;
  }

  private openQuestionMenu(initial: PropertyDefinition, anchor: HTMLElement): void {
    if (this.destroying) return;
    this.building = true;
    this.panel?.close();
    const state: { property: PropertyDefinition; setting: ViewPropertySetting } = {
      property: initial,
      setting: withPropertySetting(this.options.view, this.options.schema, initial.id, {})
        .find((entry) => entry.id === initial.id) ?? { id: initial.id, visible: true },
    };
    const { i18n } = this.options;
    const change = (patch: ViewPropertyPatch): void => {
      state.setting = { ...state.setting, ...patch };
      this.options.setQuestionSetting?.(state.property.id, patch);
    };
    const card = anchor.closest<HTMLElement>('[data-blok-database-form-question]');
    // notion-motion.md Round 31 §1 / Round 33 §1: 24 right of the card, top level with it; 24 left of it when only the left has room.
    // The card is the trigger: focus in its name (a new question's, Round 52 §3) must not dismiss the panel.
    const panel = new DatabasePanel({
      anchor: card ?? anchor,
      ...(card !== null ? { beside: QUESTION_PANEL_GAP, besideOf: card, besideFlip: true } : {}),
      testId: 'database-form-question-settings',
      width: menuWidth('db-form-question-options', i18n.getLocale?.()),
      backLabel: i18n.t('tools.database.peekBack'),
      closeLabel: i18n.t('tools.database.close'),
      onClose: () => {
        this.panel = null;
        anchor.setAttribute('aria-expanded', 'false');
        if (this.destroying) return;
        this.options.onInteractionEnd?.();
      },
      root: {
        title: i18n.t('tools.database.formQuestionOptions'),
        build: () => {
          const description = panelInput({
            value: state.setting.description ?? '',
            placeholder: i18n.t('tools.database.propertyDescriptionPlaceholder'),
            label: i18n.t('tools.database.formQuestionDescription'),
            testId: 'database-form-question-description',
            onInput: (value) => change({ description: value }),
          });
          const required = panelSwitch({
            label: i18n.t('tools.database.formRequiredToggle'),
            testId: 'database-form-question-required',
            checked: state.setting.required === true,
            onToggle: (on) => change({ required: on }),
          });
          const sync = panelSwitch({
            label: i18n.t('tools.database.formSyncPropertyName'),
            testId: 'database-form-question-sync-name',
            checked: state.setting.questionName === undefined,
            onToggle: (checked) => {
              change({ questionName: checked ? undefined : state.property.name });
              panel.refresh();
            },
          });
          const questionType = panelRow({
            label: i18n.t('tools.database.formQuestionType'),
            value: this.typeLabel(state.property.type),
            testId: 'database-form-question-type',
            disabled: state.property.type === 'title',
            opensPage: true,
            onClick: () => {
              panel.push({
                title: i18n.t('tools.database.formQuestionType'),
                build: () => NEW_QUESTION_TYPES
                  .filter((type) => type !== 'person' || this.options.hasPeople === true)
                  .map((type) => panelRow({
                    label: this.typeLabel(type),
                    testId: `database-form-question-type-${type}`,
                    icon: propertyTypeMeta(type).icon,
                    checked: this.typeLabel(type) === this.typeLabel(state.property.type),
                    onClick: () => {
                      // A Select already reads "Multiple choice": the checked row must not convert it.
                      if (this.typeLabel(type) !== this.typeLabel(state.property.type)) {
                        this.options.changePropertyType?.(state.property.id, type);
                        state.property = { ...state.property, type };
                      }
                      panel.back();
                    },
                  })),
              });
            },
          });
          const rows: HTMLElement[] = [required, description];

          if (state.property.type === 'text' || state.property.type === 'richText') {
            rows.push(panelSwitch({
              label: i18n.t('tools.database.formLongAnswer'),
              testId: 'database-form-question-long-answer',
              checked: state.setting.longAnswer === true,
              onToggle: (longAnswer) => change({ longAnswer }),
            }));
          }
          if (state.property.type === 'select' || state.property.type === 'multiSelect') {
            const shown = showOptionsAs(state.property, state.setting);
            const label = (choice: 'list' | 'dropdown'): string =>
              i18n.t(choice === 'list' ? 'tools.database.formShowOptionsList' : 'tools.database.formShowOptionsDropdown');

            rows.push(panelRow({
              label: i18n.t('tools.database.formShowOptionsAs'),
              value: label(shown),
              testId: 'database-form-question-show-options-as',
              opensPage: true,
              onClick: () => panel.push({
                title: i18n.t('tools.database.formShowOptionsAs'),
                build: () => (['list', 'dropdown'] as const).map((choice) => panelRow({
                  label: label(choice),
                  testId: `database-form-question-show-options-as-${choice}`,
                  checked: choice === showOptionsAs(state.property, state.setting),
                  onClick: () => {
                    change({ showOptionsAs: choice });
                    panel.back();
                  },
                })),
              }),
            }));
          }
          if (PICKS_MANY.includes(state.property.type)) {
            const unlimited = i18n.t('tools.database.formSelectionUnlimitedChoice');

            rows.push(panelRow({
              label: i18n.t('tools.database.formMaxSelections'),
              value: state.setting.maxSelections === undefined ? unlimited : String(state.setting.maxSelections),
              testId: 'database-form-question-max-selection',
              opensPage: true,
              onClick: () => panel.push({
                title: i18n.t('tools.database.formMaxSelections'),
                build: () => {
                  const custom = panelInput({
                    value: state.setting.maxSelections === undefined ? '' : String(state.setting.maxSelections),
                    placeholder: i18n.t('tools.database.formSelectionCustom'),
                    label: i18n.t('tools.database.formSelectionCustom'),
                    testId: 'database-form-question-max-selections',
                    onInput: (value) => {
                      const count = Number(value);

                      if (value === '') change({ maxSelections: undefined });
                      else if (Number.isInteger(count) && count > 0) change({ maxSelections: count });
                    },
                  });

                  custom.type = 'number';
                  custom.min = '1';
                  custom.step = '1';

                  return [
                    ...[undefined, ...MAX_SELECTION_PRESETS].map((count) => panelRow({
                      label: count === undefined ? unlimited : String(count),
                      testId: `database-form-question-max-selection-${count ?? 'unlimited'}`,
                      checked: state.setting.maxSelections === count,
                      onClick: () => {
                        change({ maxSelections: count });
                        panel.back();
                      },
                    })),
                    custom,
                  ];
                },
              }),
            }));
          }
          rows.push(questionType);
          if (this.options.openLinkedProperty !== undefined) {
            const openLinked = this.options.openLinkedProperty;

            rows.push(panelRow({
              label: i18n.t('tools.database.formViewLinkedProperty'),
              testId: 'database-form-question-linked-property',
              opensPage: true,
              onClick: () => {
                panel.close();
                openLinked(state.property.id, anchor);
              },
            }));
          }
          rows.push(sync);
          if (this.options.moveQuestion !== undefined) rows.push(this.moveRow(state.property.id, panel));
          // Notion offers no "Duplicate question" on a relation (research/19 §3b).
          if (state.property.type !== 'relation') {
            rows.push(panelRow({
              label: i18n.t('tools.database.formDuplicateQuestion'),
              testId: 'database-form-duplicate-question',
              disabled: state.property.type === 'title',
              onClick: () => {
                const copy = this.options.duplicateProperty?.(state.property.id);

                if (copy !== undefined && copy !== null) {
                  const { id: _id, ...settings } = state.setting;

                  this.options.setQuestionSetting?.(copy.id, settings);
                }
                panel.close();
              },
            }));
          }
          rows.push(
            panelRow({
              label: i18n.t('tools.database.formDeleteQuestion'),
              testId: 'database-form-delete-question',
              danger: true,
              disabled: state.property.type === 'title',
              onClick: () => {
                this.options.deleteProperty?.(state.property.id);
                panel.close();
              },
            }),
          );

          return rows;
        },
      },
    });

    this.panel = panel;
    panel.open();
    anchor.setAttribute('aria-expanded', 'true');
    this.building = false;
  }

  /**
   * "Move question ›": a 280-wide flyout on the panel's left, centred on the row, listing only
   * the moves the question can make (notion-motion.md Round 32 §1). With no room there it opens
   * on the panel's right (Round 33 §1). A form has one group: the whole form.
   */
  private moveRow(propertyId: string, panel: DatabasePanel): HTMLElement {
    const { i18n } = this.options;
    const ids = formQuestions(this.options.view, this.options.schema).map(({ property }) => property.id);
    const index = ids.indexOf(propertyId);
    const moves: Array<{ key: string; testId: string; shown: boolean; beforeId: () => string | null }> = [
      { key: 'tools.database.layoutMoveUp', testId: 'up', shown: index > 0, beforeId: () => ids[index - 1] },
      { key: 'tools.database.layoutMoveDown', testId: 'down', shown: index >= 0 && index < ids.length - 1, beforeId: () => ids[index + 2] ?? null },
      { key: 'tools.database.formMoveToTop', testId: 'top', shown: index > 0, beforeId: () => ids[0] },
      { key: 'tools.database.formMoveToBottom', testId: 'bottom', shown: index >= 0 && index < ids.length - 1, beforeId: () => null },
    ];
    const row: HTMLButtonElement = panelRow({
      label: i18n.t('tools.database.formMoveQuestion'),
      testId: 'database-form-question-move',
      opensPage: true,
      onClick: () => openFlyout(row, panel, 'database-form-question-move-menu', MOVE_FLYOUT_WIDTH, (pick) => moves
        .filter((move) => move.shown)
        .map((move) => panelRow({
          label: i18n.t(move.key),
          testId: `database-form-question-move-${move.testId}`,
          onClick: () => pick(() => {
            panel.close();
            this.options.moveQuestion?.(propertyId, move.beforeId());
          }),
        })), { aside: { side: 'left', gap: 0, flip: true } }),
    });

    return row;
  }

  private answer(property: PropertyDefinition, field: Field): PropertyValue | undefined {
    if (field instanceof HTMLButtonElement) return this.answers.get(property.id);
    if (field instanceof HTMLFieldSetElement) {
      const picked = [...field.querySelectorAll<HTMLInputElement>('input:checked')].map((box) => box.value);

      if (picked.length === 0) return undefined;

      return property.type === 'multiSelect' ? picked : picked[0];
    }
    if (field instanceof HTMLInputElement && field.type === 'checkbox') return field.checked ? true : undefined;
    const text = field.value.trim();

    if (text === '') return undefined;
    if (property.type === 'number') {
      const n = Number(text);

      return Number.isFinite(n) ? n : undefined;
    }

    return property.type === 'place' ? { address: text } : text;
  }

  private submit(): void {
    if (this.destroying || this.options.view.form?.closed === true) return;
    const answers = [...this.fields].map(([propertyId, { property: asked, field, required, maxSelections }]) => {
      // A form that does not redraw (Preview) checks against the schema as it is now.
      const property = this.options.liveSchema?.().find((entry) => entry.id === propertyId) ?? asked;
      const retargeted = property.type === 'relation'
        && (property.relation?.targetDatabaseId !== asked.relation?.targetDatabaseId
          || property.relation?.targetDocumentId !== asked.relation?.targetDocumentId);
      // Pages picked from the old target are not pages of the new one.
      const value = retargeted ? [] : this.answer(asked, field);
      // The same checks an agent's database.submitForm runs, plus the browser's own email check.
      const invalid = formAnswerProblem({ property, setting: { id: propertyId, required, maxSelections } }, value) !== undefined
        || (property.type === 'email' && value !== undefined && field instanceof HTMLInputElement && field.validity.typeMismatch);

      field.closest('[data-blok-database-form-question]')?.toggleAttribute('data-invalid', invalid);
      field.setAttribute('aria-invalid', String(invalid));

      return { propertyId, field, value, invalid };
    });
    const firstInvalid = answers.find((answer) => answer.invalid);

    if (firstInvalid !== undefined) {
      firstInvalid.field.focus();

      return;
    }
    const accepted = this.options.onSubmit(Object.fromEntries(answers.flatMap(({ propertyId, value }) => (value === undefined ? [] : [[propertyId, value]]))));

    if (accepted !== false) this.setSubmitted(true);
  }
}
