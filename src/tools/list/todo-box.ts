import { DATA_ATTR } from '../../components/constants';
import { IconCalendar16, IconUserCircle16 } from '../../components/icons';
import { onHover } from '../../components/utils/tooltip';
import { parseDateValue } from '../../shared/database/date-value';
import { formatShortDatePart } from '../database/cells/date-format';
import { TODO_KEYS } from './constants';
import type { ListItemData } from './types';

/** What the box needs besides the item's data. */
export interface TodoBoxContext {
  t: (key: string, vars?: Record<string, string | number>) => string;
  locale: string;
  readOnly: boolean;
  /** The editor has `people`: only then can a to-do be assigned. */
  people: boolean;
  /** The host did not turn `dates` off. A due date that is set shows either way. */
  dates: boolean;
}

// The box's size, the hover-only show and its fade live in src/styles/todo-box.css.
const BOX_CLASSES = 'float-end flex items-center justify-end gap-1.5 min-w-[62px] min-h-[1.5em] -ms-0.5 pe-1.5 select-none';
const CONTROL_CLASSES = 'h-6 items-center justify-center rounded-(--blok-radius-control) cursor-pointer enabled:can-hover:hover:bg-fill-row-hover-overlay disabled:cursor-default';
const ADD_CLASSES = `${CONTROL_CLASSES} w-6 text-(--blok-icon-soft)`;

/**
 * The due date as Notion's to-do shows it: "Dec 24", with the year when it is
 * not this one. A range shows its start.
 */
export const dueLabel = (due: string, locale: string, now: Date = new Date()): string => {
  const start = parseDateValue(due)?.start ?? due;

  return formatShortDatePart(start, locale, undefined, !start.startsWith(String(now.getFullYear())));
};

const addButton = (kind: 'assignee' | 'due', label: string, icon: string): HTMLButtonElement => {
  const button = document.createElement('button');

  button.type = 'button';
  button.className = ADD_CLASSES;
  button.setAttribute('data-blok-todo-add', kind);
  button.setAttribute('aria-label', label);
  button.innerHTML = icon;
  onHover(button, label);

  return button;
};

const valueButton = (readOnly: boolean): HTMLButtonElement => {
  const button = document.createElement('button');

  button.type = 'button';
  button.disabled = readOnly;

  return button;
};

/**
 * Fills a to-do's box: the Add buttons (editable only), then the assignees and
 * the due date once set. Core paints the assignees' avatars and names
 * (TodoMeta) and opens the pickers on a click.
 */
export const paintTodoBox = (box: HTMLElement, data: ListItemData, ctx: TodoBoxContext): void => {
  const parts: HTMLElement[] = [];
  const assignees = data.assignees ?? [];

  if (!ctx.readOnly && ctx.people && assignees.length === 0) {
    parts.push(addButton('assignee', ctx.t(TODO_KEYS.addAssignee), IconUserCircle16));
  }
  if (!ctx.readOnly && ctx.dates && data.due === undefined) {
    parts.push(addButton('due', ctx.t(TODO_KEYS.addDueDate), IconCalendar16));
  }
  if (assignees.length > 0) {
    const button = valueButton(ctx.readOnly);

    button.className = `${CONTROL_CLASSES} flex px-1.5`;
    button.setAttribute('data-blok-todo-assignee', assignees.map((person) => person.id).join(' '));
    parts.push(button);
  }
  if (data.due !== undefined) {
    const button = valueButton(ctx.readOnly);
    const label = dueLabel(data.due, ctx.locale);

    button.className = `${CONTROL_CLASSES} flex px-1.5 text-xs whitespace-nowrap text-(--blok-text-secondary)`;
    button.setAttribute('data-blok-todo-due', data.due);
    button.setAttribute('aria-label', ctx.t(TODO_KEYS.dueLabel, { date: label }));
    button.textContent = label;
    parts.push(button);
  }

  box.replaceChildren(...parts);
};

/** The empty box a to-do reserves at the end of its first line. */
export const createTodoBox = (): HTMLElement => {
  const box = document.createElement('div');

  box.className = BOX_CLASSES;
  box.setAttribute('data-blok-todo-box', '');
  box.setAttribute(DATA_ATTR.mutationFree, 'true');
  box.setAttribute(DATA_ATTR.chrome, '');

  return box;
};
