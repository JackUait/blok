import type { I18n } from '../../../types';
import { openDatabaseChoice } from './database-confirm-dialog';
import type { DependencySettings } from './types';

/** In the order of the settings panel's Dependencies page. The first is picked on open, as in Notion. */
const SHIFTS = [
  { shift: 'overlap', labelKey: 'tools.database.settingsDependencyShiftOverlap' },
  { shift: 'maintain', labelKey: 'tools.database.settingsDependencyShiftMaintain' },
  { shift: 'none', labelKey: 'tools.database.settingsDependencyShiftNone' },
] as const;

const counter = { next: 0 };

const createWeekendsSwitch = (label: string, description: string, onToggle: (on: boolean) => void): HTMLButtonElement => {
  const button = document.createElement('button');
  const text = document.createElement('span');
  const name = document.createElement('span');
  const hint = document.createElement('span');
  const track = document.createElement('span');

  counter.next += 1;
  name.id = `blok-database-dependencies-weekends-${counter.next}`;
  hint.id = `${name.id}-hint`;
  button.type = 'button';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-checked', 'true');
  button.setAttribute('aria-labelledby', name.id);
  button.setAttribute('aria-describedby', hint.id);
  button.setAttribute('data-blok-database-confirm-switch', '');
  name.setAttribute('data-blok-database-confirm-choice-label', '');
  name.textContent = label;
  hint.setAttribute('data-blok-database-confirm-choice-description', '');
  hint.textContent = description;
  text.append(name, hint);
  track.setAttribute('data-blok-database-switch-track', '');
  track.appendChild(document.createElement('span'));
  button.append(text, track);
  button.addEventListener('click', () => {
    const on = button.getAttribute('aria-checked') !== 'true';

    button.setAttribute('aria-checked', String(on));
    onToggle(on);
  });

  return button;
};

/**
 * Notion's "Dependencies" dialog, shown when a link is drawn while dependencies are off.
 * Resolves the picked settings, or null when it was dismissed.
 */
export const openDependenciesDialog = async (options: {
  i18n: Pick<I18n, 't'>;
  directionSource: Element | null;
  signal: AbortSignal;
}): Promise<DependencySettings | null> => {
  const t = (key: string): string => options.i18n.t(key);
  const weekends = { avoid: true };
  const picked = await openDatabaseChoice({
    title: t('tools.database.settingsDependencies'),
    description: t('tools.database.dependenciesDialogDescription'),
    choicesLabel: t('tools.database.settingsDependencyShift'),
    choices: SHIFTS.map(({ labelKey }) => ({ label: t(labelKey) })),
    extra: createWeekendsSwitch(t('tools.database.settingsDependencyWeekends'), t('tools.database.dependenciesDialogWeekendsDescription'), (on) => {
      weekends.avoid = on;
    }),
    confirmLabel: t('tools.database.settingsDependenciesOn'),
    closeLabel: t('tools.database.close'),
    primary: true,
    setup: true,
    role: 'dialog',
    directionSource: options.directionSource,
    signal: options.signal,
  });

  return picked === null ? null : { shift: SHIFTS[picked].shift, avoidWeekends: weekends.avoid };
};
