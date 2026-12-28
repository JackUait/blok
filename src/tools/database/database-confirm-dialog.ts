import { DATA_ATTR, KEYBOARD_OWNER_QUESTION } from '../../components/constants/data-attributes';
import { IconCheck16, IconCross16 } from '../../components/icons';
import { openModalDialog } from '../../components/utils/modal-dialog';
import type { DialogRole } from '../../components/utils/modal-dialog';

export interface DatabaseConfirmOptions {
  title: string;
  /** A line under the title, read as the dialog's description. */
  description?: string;
  /** Text in `description` drawn bold, as the database name in Notion's "Updating layout…" (research/11 §4). */
  emphasis?: string;
  confirmLabel: string;
  /** Without it there is no Cancel button: pass `closeLabel`, so a pointer can still dismiss. */
  cancelLabel?: string;
  /** Paints the confirm button red, as Notion does for Remove, Delete and Move to Trash. */
  destructive?: boolean;
  /** With `destructive`: a red fill, as Notion's Delete view, Discard and Reset (research/26 §5a). */
  filled?: boolean;
  /** An element in the editor whose direction the dialog takes. */
  directionSource?: Element | null;
  /** Defaults to `alertdialog`. */
  role?: DialogRole;
  /** Over another modal: mount inside its surface, or the two focus traps pull focus back and forth forever. */
  container?: HTMLElement;
  /** With `container`: still paint in the top layer, above the container's own top-layer children. */
  topLayer?: boolean;
  /** Aborting closes the dialog as a dismiss: what asked is going away. */
  signal?: AbortSignal;
  /** A blue confirm and a borderless cancel, as Notion's form auto-create prompt (research/19 §3a). */
  primary?: boolean;
  /** With `primary`: keep Cancel's border, as Notion's "Updating layout…" (35-filter-saved.png). */
  borderedCancel?: boolean;
  /** Icon SVG constants drawn in a row above the title. */
  art?: string[];
  /** What Escape, a press outside and an abort resolve to. Defaults to false. */
  dismissAs?: boolean;
  /** A 17px title, as Notion's Reset and "Delete the last view…" (research/10 §5, 26 §5a). */
  largeTitle?: boolean;
  /** A borderless grey Cancel, as Notion's Reset (research/10 §5). */
  quietCancel?: boolean;
  /** Draws a × at the top right with this label. It dismisses, and takes focus on open (research/30 B3). */
  closeLabel?: string;
  /** A 300px box with a 22px × and a 32px icon, as Notion's Reset (research/36 §8.2). */
  small?: boolean;
  /** A 406px box, as Notion's Delete property (notion-motion.md Round 14). */
  roomy?: boolean;
  /** Focuses the confirm button on open, as Notion's "Undo Task Database?" (research/35 §1.7). */
  focusConfirm?: boolean;
  /** A 600 title, as Notion's "Delete this option?" (notion-motion.md Round 78 §2). */
  boldTitle?: boolean;
  /**
   * A part of the title set at 700, as the database name in Notion's Delete property (notion-motion.md Round 101 §1 #7).
   * `at` is where it starts in the title, so a name that also occurs inside another word is not mistaken.
   */
  titleEmphasis?: { text: string; at: number };
  /** A 600 title, a 16px body and a borderless Cancel, as Notion's "Move database to Trash?" (notion-motion.md Round 65 §1). */
  trash?: boolean;
  /** Text at the start edge, as Notion's "Dependencies" (dnd lab r5-notion.md §1). */
  setup?: boolean;
  /** A control between the choices and the buttons. */
  extra?: HTMLElement;
}

export interface DatabaseChoice {
  label: string;
  /** Without one the card is a single line, and the pick is a checkmark. */
  description?: string;
}

const counter = { next: 0 };

/** Writes `text` into `el`, with `emphasis` (at `found`, else its first match) as a `strong`. */
const writeEmphasised = (el: HTMLElement, text: string, emphasis: string | undefined, found?: number): void => {
  const at = emphasis === undefined || emphasis === '' ? -1 : found ?? text.indexOf(emphasis);

  if (at < 0 || emphasis === undefined) {
    el.append(text);

    return;
  }
  const strong = document.createElement('strong');

  strong.textContent = emphasis;
  el.append(text.slice(0, at), strong, text.slice(at + emphasis.length));
};

/**
 * Asks a yes/no question in a centred modal (research/08 "Modal dialog").
 * Resolves true on confirm; false on cancel, Escape or a press outside.
 */
export const openDatabaseConfirm = (options: DatabaseConfirmOptions): Promise<boolean> => buildConfirm(options, []);

/**
 * The confirm dialog with radio cards above its buttons, the first picked
 * (research/26 §5a). Resolves the picked card's index, or null when not confirmed.
 */
export const openDatabaseChoice = async (options: DatabaseConfirmOptions & { choices: DatabaseChoice[]; choicesLabel?: string }): Promise<number | null> => {
  const answer = { index: 0 };
  const confirmed = await buildConfirm(options, options.choices, (index) => {
    answer.index = index;
  });

  return confirmed ? answer.index : null;
};

const buildConfirm = (options: DatabaseConfirmOptions & { choicesLabel?: string }, choices: DatabaseChoice[], onPick?: (index: number) => void): Promise<boolean> => new Promise((resolve) => {
  if (options.signal?.aborted === true) {
    resolve(options.dismissAs ?? false);

    return;
  }
  const backdrop = document.createElement('div');
  const panel = document.createElement('div');
  const title = document.createElement('div');

  backdrop.setAttribute('data-blok-database-confirm', '');
  // Mounted on body: the popover scope brings the editor font and preflight.
  backdrop.setAttribute('data-blok-popover', '');
  // Else the editor behind takes Tab and moves its current block. Undo still reaches it, unless a dialog that covers it asks.
  const covered = options.container?.closest(`[${DATA_ATTR.keyboardOwner}]`) != null;

  backdrop.setAttribute(DATA_ATTR.keyboardOwner, covered ? '' : KEYBOARD_OWNER_QUESTION);
  panel.setAttribute('data-blok-database-confirm-dialog', '');
  if (options.largeTitle === true) {
    panel.setAttribute('data-large-title', '');
  }
  if (options.small === true) {
    panel.setAttribute('data-small', '');
  }
  if (options.roomy === true) {
    panel.setAttribute('data-roomy', '');
  }
  if (options.boldTitle === true) {
    panel.setAttribute('data-bold-title', '');
  }
  if (options.trash === true) {
    panel.setAttribute('data-trash', '');
  }
  if (options.setup === true) {
    panel.setAttribute('data-setup', '');
  }
  const close = options.closeLabel === undefined ? null : document.createElement('button');

  if (close !== null) {
    close.type = 'button';
    close.setAttribute('data-blok-database-confirm-close', '');
    close.setAttribute('aria-label', options.closeLabel ?? '');
    close.innerHTML = IconCross16;
    panel.appendChild(close);
  }
  if (options.art !== undefined) {
    const art = document.createElement('div');

    art.setAttribute('data-blok-database-confirm-art', '');
    art.setAttribute('aria-hidden', 'true');
    art.innerHTML = options.art.join('');
    panel.appendChild(art);
  }
  title.setAttribute('data-blok-database-confirm-title', '');
  counter.next += 1;
  title.id = `blok-database-confirm-title-${counter.next}`;
  writeEmphasised(title, options.title, options.titleEmphasis?.text, options.titleEmphasis?.at);
  panel.appendChild(title);
  const description = options.description === undefined ? null : document.createElement('div');

  if (description !== null) {
    description.setAttribute('data-blok-database-confirm-description', '');
    description.id = `blok-database-confirm-description-${counter.next}`;
    writeEmphasised(description, options.description ?? '', options.emphasis);
    panel.appendChild(description);
  }

  if (choices.length > 0) {
    const picked = { index: 0 };
    const group = document.createElement('div');
    const cards = choices.map((choice, index) => {
      const card = document.createElement('button');
      const text = document.createElement('span');
      const label = document.createElement('span');
      const dot = document.createElement('span');

      card.type = 'button';
      card.setAttribute('role', 'radio');
      card.setAttribute('data-blok-database-confirm-choice', '');
      label.setAttribute('data-blok-database-confirm-choice-label', '');
      label.textContent = choice.label;
      text.append(label);
      if (choice.description === undefined) {
        card.setAttribute('data-plain', '');
        dot.setAttribute('data-blok-database-confirm-choice-check', '');
        dot.innerHTML = IconCheck16;
      } else {
        const hint = document.createElement('span');

        hint.setAttribute('data-blok-database-confirm-choice-description', '');
        hint.textContent = choice.description;
        text.append(hint);
        dot.setAttribute('data-blok-database-confirm-choice-dot', '');
      }
      dot.setAttribute('aria-hidden', 'true');
      card.append(text, dot);
      card.addEventListener('click', () => pick(index));
      card.addEventListener('keydown', (event) => {
        const step = ({ ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 } as Record<string, number | undefined>)[event.key];

        if (step === undefined) return;
        event.preventDefault();
        const next = (index + step + choices.length) % choices.length;

        pick(next);
        cards[next]?.focus();
      });

      return card;
    });
    const pick = (index: number): void => {
      picked.index = index;
      onPick?.(index);
      paint();
    };
    const paint = (): void => cards.forEach((card, index) => card.setAttribute('aria-checked', String(index === picked.index)));

    if (options.setup !== true) panel.setAttribute('data-wide', '');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-labelledby', title.id);
    if (options.choicesLabel !== undefined) {
      const label = document.createElement('div');

      label.id = `blok-database-confirm-choices-${counter.next}`;
      label.setAttribute('data-blok-database-confirm-choices-label', '');
      label.textContent = options.choicesLabel;
      group.setAttribute('aria-labelledby', label.id);
      panel.appendChild(label);
    }
    group.setAttribute('data-blok-database-confirm-choices', '');
    group.append(...cards);
    paint();
    panel.appendChild(group);
  }

  if (options.extra !== undefined) panel.appendChild(options.extra);

  const button = (name: 'confirm' | 'cancel', label: string): HTMLButtonElement => {
    const el = document.createElement('button');

    el.type = 'button';
    el.setAttribute('data-blok-database-confirm-action', name);
    el.textContent = label;
    panel.appendChild(el);

    return el;
  };

  const confirmButton = button('confirm', options.confirmLabel);
  const cancelButton = options.cancelLabel === undefined ? null : button('cancel', options.cancelLabel);

  if (options.destructive === true) {
    confirmButton.setAttribute('data-destructive', '');
  }
  if (options.filled === true) {
    confirmButton.setAttribute('data-filled', '');
  }
  if (options.primary === true) {
    confirmButton.setAttribute('data-primary', '');
  }
  if ((options.primary === true && options.borderedCancel !== true) || options.quietCancel === true) {
    cancelButton?.setAttribute('data-quiet', '');
  }
  backdrop.appendChild(panel);

  const handle = openModalDialog({
    content: backdrop,
    surface: panel,
    role: options.role ?? 'alertdialog',
    labelledBy: title.id,
    ...(description === null ? {} : { describedBy: description.id }),
    initialFocus: () => close ?? (options.primary === true || options.focusConfirm === true ? confirmButton : cancelButton ?? confirmButton),
    directionSource: options.directionSource ?? null,
    ...(options.container === undefined ? {} : { container: options.container, topLayer: options.topLayer ?? false }),
    onDismiss: () => finish(options.dismissAs ?? false),
  });

  const settled = { done: false };

  function finish(answer: boolean): void {
    if (settled.done) {
      return;
    }
    settled.done = true;
    // The close gives focus back as it starts, so what the caller focuses next keeps it.
    handle.closeAnimated();
    resolve(answer);
  }

  options.signal?.addEventListener('abort', () => finish(options.dismissAs ?? false), { once: true });
  confirmButton.addEventListener('click', () => finish(true));
  cancelButton?.addEventListener('click', () => finish(false));
  close?.addEventListener('click', () => finish(options.dismissAs ?? false));
});
