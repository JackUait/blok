import { Module } from '../__module';
import { DATA_ATTR } from '../constants/data-attributes';
import type { PropertyDefinition } from '../../shared/database/types';
import type { CellEditorHandle } from '../../tools/database/cells/types';
import { TODO_KEYS } from '../../tools/list/constants';
import { loadSheet } from '../utils/lazy-styles';
import { isElementReadOnly } from '../utils/read-only-text';
import { personAvatar } from '../ui/person-avatar';
import type { Block } from '../block';

/** The parts of a to-do's box (src/tools/list/todo-box.ts) that open a picker. */
const PICKER_SELECTOR = '[data-blok-todo-add], [data-blok-todo-assignee], [data-blok-todo-due]';
export const TODO_ASSIGNEE_SELECTOR = 'button[data-blok-todo-assignee]';
const ASSIGNEE_ATTR = 'data-blok-todo-assignee';
const PAINTED_ATTR = 'data-blok-todo-painted';

// Avatars after the first overlap the one before (unverified against Notion).
const STACKED_CLASSES = '-ms-1';
// A 1px ring in the page color, so overlapping avatars stay apart.
const RING_CLASSES = 'shadow-[0_0_0_1px_var(--blok-fill-page)]';

/**
 * A to-do's assignees and due date: paints the assignees' avatars in the box
 * the list tool draws, and opens the database person and date pickers from it.
 * Every pick goes to the tool through `setTodoMeta` as one undo step.
 */
export class TodoMeta extends Module {
  private picker: CellEditorHandle | null = null;

  public prepare(): void {
    this.listeners.on(this.Blok.UI.nodes.wrapper, 'click', (event: Event) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(PICKER_SELECTOR) : null;

      if (target === null || target.closest(`[${DATA_ATTR.editor}]`) !== this.Blok.UI.nodes.wrapper || isElementReadOnly(this.Blok, target)) {
        return;
      }
      event.preventDefault();
      const block = this.Blok.BlockManager.getBlockByChildNode(target);

      if (block === undefined) {
        return;
      }
      const due = target.getAttribute('data-blok-todo-add') === 'due' || target.hasAttribute('data-blok-todo-due');

      void (due ? this.openDue(block, target) : this.openAssignees(block, target));
    });
  }

  public destroy(): void {
    this.picker?.cancel();
    this.picker = null;
  }

  /** Paints the assignee buttons this editor owns, from DateMentions' scan. */
  public paint(buttons: readonly HTMLElement[]): void {
    const people = this.Blok.PersonMentions;

    if (buttons.length > 0 && people.enabled && people.known === null) {
      void people.load().then(() => this.paint(buttons.filter((button) => button.isConnected)), () => undefined);
    }
    buttons.forEach((button) => this.paintAssignees(button));
  }

  private paintAssignees(button: HTMLElement): void {
    const people = this.Blok.PersonMentions;
    const ids = (button.getAttribute(ASSIGNEE_ATTR) ?? '').split(' ').filter((id) => id !== '');
    const names = ids.map((id) => people.find(id)?.name ?? '');
    const signature = `${ids.join(' ')}|${names.join('\n')}`;

    // Skipped when already right, or the observer would loop.
    if (button.getAttribute(PAINTED_ATTR) === signature) {
      return;
    }
    button.setAttribute(PAINTED_ATTR, signature);
    button.setAttribute('aria-label', this.Blok.I18n.t(TODO_KEYS.assigneeLabel, { names: names.filter((name) => name !== '').join(', ') }));
    button.replaceChildren(...ids.map((id, index) => {
      const person = people.find(id);
      const avatar = personAvatar({ name: person?.name ?? '', ...(person?.avatarUrl === undefined ? {} : { avatarUrl: person.avatarUrl }) }, 18);

      avatar.classList.add(RING_CLASSES, ...(index === 0 ? [] : [STACKED_CLASSES]));

      return avatar;
    }));
  }

  /** Runs one write to the to-do as one undo step. */
  private change(block: Block, params: Record<string, unknown>): void {
    this.Blok.YjsManager.startSubStep();
    block.call('setTodoMeta', params);
    block.dispatchChange();
    this.Blok.YjsManager.stopCapturing();
  }

  private savedMeta(block: Block): { assignees: Array<{ id: string }>; due?: string } {
    const box = block.holder.querySelector('[data-blok-todo-box]');
    const ids = box?.querySelector(`[${ASSIGNEE_ATTR}]`)?.getAttribute(ASSIGNEE_ATTR) ?? '';
    const due = box?.querySelector('[data-blok-todo-due]')?.getAttribute('data-blok-todo-due') ?? undefined;

    return { assignees: ids.split(' ').filter((id) => id !== '').map((id) => ({ id })), ...(due === undefined ? {} : { due }) };
  }

  private async openDue(block: Block, anchor: HTMLElement): Promise<void> {
    this.picker?.close();
    // Loaded on the first click: the picker and its styles live with the database.
    const [{ openDateEditor }] = await Promise.all([import('../../tools/database/cells/date-editor'), loadSheet('database')]);

    if (!anchor.isConnected || this.isDestroyed) {
      return;
    }
    const property: PropertyDefinition = {
      id: 'todo-due',
      name: this.Blok.I18n.t(TODO_KEYS.addDueDate),
      type: 'date',
      position: 'a0',
    };

    this.picker = openDateEditor(property, this.savedMeta(block).due, anchor, {
      i18n: this.Blok.I18n,
      readOnly: false,
      locale: this.Blok.I18n.getLocale(),
      onCommit: (value) => this.change(block, { due: typeof value === 'string' && value !== '' ? value : null }),
      onClose: () => {
        this.picker = null;
      },
    });
  }

  private async openAssignees(block: Block, anchor: HTMLElement): Promise<void> {
    const mentions = this.Blok.PersonMentions;

    if (!mentions.enabled) {
      return;
    }
    this.picker?.close();
    const [{ openPersonEditor }, people] = await Promise.all([
      import('../../tools/database/cells/person-editor'),
      mentions.load(),
      loadSheet('database'),
    ]);

    if (!anchor.isConnected || this.isDestroyed) {
      return;
    }
    const property: PropertyDefinition = {
      id: 'todo-assignees',
      name: this.Blok.I18n.t(TODO_KEYS.addAssignee),
      type: 'person',
      position: 'a0',
    };
    const me = mentions.me();

    this.picker = openPersonEditor(property, this.savedMeta(block).assignees, anchor, {
      i18n: this.Blok.I18n,
      readOnly: false,
      locale: this.Blok.I18n.getLocale(),
      people: people.map((person) => ({ id: person.id, name: person.name, ...(person.avatarUrl === undefined ? {} : { avatarUrl: person.avatarUrl }) })),
      ...(me === undefined ? {} : { me }),
      onCommit: (value) => this.change(block, { assignees: Array.isArray(value) ? value : [] }),
      onClose: () => {
        this.picker = null;
      },
    });
  }
}
