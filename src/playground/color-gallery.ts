/**
 * Playground page that lists every color token of scripts/design-tokens.json.
 * Swatches are painted from the manifest values, not read from the stylesheet:
 * theme and contrast switch on the root element, so one page cannot show
 * light, dark and both high-contrast themes at once from live CSS.
 */

export interface DesignToken {
  name: string;
  path: string;
  notion: string;
  group: string;
  class: string;
  tier: string;
  light: string | null;
  dark: string | null;
  hcLight: string | null;
  hcDark: string | null;
  mappedBlok: string[];
  use?: string | null;
}

export interface ColorRamps {
  ramp: Record<string, string[]>;
  /** Notion role -> [light step counts, dark step counts], one count per color. */
  rule: Record<string, Array<Record<string, number | undefined>>>;
}

type ThemeKey = 'light' | 'dark' | 'hcLight' | 'hcDark';

const THEMES: Array<{ key: ThemeKey; label: string }> = [
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
  { key: 'hcLight', label: 'HC light' },
  { key: 'hcDark', label: 'HC dark' },
];

/** Notion's semantic groups first, then the color families, then the rest. */
const GROUP_ORDER = [
  'Text', 'Icons', 'Borders', 'Backgrounds', 'Hover and pressed', 'Shadows',
  'Gray', 'Brown', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink', 'Red',
  'Pills', 'Palette', 'Other', 'High contrast',
];

/** A shadow is a list of offsets and colors; a color is one word. */
/** A shadow has lengths outside any color function; a lone `rgba(a, b, c, d)` has spaces too. */
export const isShadow = (value: string): boolean => value.replace(/\b(?:rgba?|hsla?)\([^)]*\)/g, '').trim().includes(' ') || /\d(?:px|em|rem)\b/.test(value);

export const alphaOf = (value: string): number => {
  const rgba = /^rgba?\(\s*[\d.]+[\s,]+[\d.]+[\s,]+[\d.]+\s*[,/]\s*([\d.]+)(%?)\s*\)$/.exec(value.trim());

  if (rgba) {
    return parseFloat(rgba[1]) / (rgba[2] === '%' ? 100 : 1);
  }

  const hex = value.replace('#', '');

  if (hex.length === 8) {
    return parseInt(hex.slice(6), 16) / 255;
  }

  if (hex.length === 4) {
    return parseInt(hex[3] + hex[3], 16) / 255;
  }

  return 1;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);

  if (className !== undefined) {
    node.className = className;
  }

  if (text !== undefined) {
    node.textContent = text;
  }

  return node;
};

const valueOf = (tokens: DesignToken[], name: string, theme: ThemeKey, fallback: string): string => {
  const token = tokens.find((candidate) => candidate.name === name);

  return token?.[theme] ?? token?.[theme === 'hcLight' ? 'light' : 'dark'] ?? fallback;
};

interface ThemeLook { page: string; raised: string; ink: string }

const swatch = (value: string | null, theme: ThemeKey, look: ThemeLook, sameAsNormal = false): HTMLElement => {
  const cell = el('div', 'cg-swatch');

  cell.setAttribute('data-theme-swatch', theme);
  cell.style.backgroundColor = look.page;
  cell.style.color = look.ink;

  if (value === null) {
    cell.append(el('span', 'cg-swatch__none', 'none'));

    return cell;
  }

  const paint = el('span', 'cg-swatch__paint');

  paint.setAttribute('data-swatch-paint', '');
  if (isShadow(value)) {
    paint.classList.add('cg-swatch__paint--card');
    paint.style.backgroundColor = look.raised;
    paint.style.boxShadow = value;
    cell.title = value;
  } else {
    paint.style.backgroundColor = value;
    if (alphaOf(value) < 1) {
      cell.setAttribute('data-translucent', '');
    }
  }

  cell.append(paint, el('span', 'cg-swatch__value', value));
  if (sameAsNormal) {
    cell.setAttribute('data-same-as-normal', '');
    cell.append(el('span', 'cg-swatch__note', 'same as normal'));
  }

  return cell;
};

const tokenRow = (token: DesignToken, looks: Record<ThemeKey, ThemeLook>): HTMLElement => {
  const row = el('div', 'cg-row');
  const about = el('div', 'cg-row__about');

  row.setAttribute('data-token', token.name);
  about.append(
    el('code', 'cg-row__name', token.name),
    el('div', 'cg-row__meta', token.notion === '' ? token.path : `${token.path} · ${token.notion}`),
  );
  if (typeof token.use === 'string' && token.use !== '') {
    about.append(el('p', 'cg-row__use', token.use));
  }
  if (token.mappedBlok.length > 0) {
    const used = el('div', 'cg-row__meta cg-row__blok', `Blok (${token.mappedBlok.length}): ${token.mappedBlok.join(', ')}`);

    used.title = token.mappedBlok.join('\n');
    about.append(used);
  }

  const swatches = el('div', 'cg-row__swatches');

  for (const { key } of THEMES) {
    const normal = key === 'hcLight' ? token.light : token.dark;
    const own = token[key];
    const fallsBack = (key === 'hcLight' || key === 'hcDark') && (own === null || own === normal) && normal !== null;

    swatches.append(swatch(fallsBack ? normal : own, key, looks[key], fallsBack));
  }
  row.append(about, swatches);

  return row;
};

/** Most common step per theme for one role, e.g. text.primary -> 13 / 4. */
const topStep = (counts: Record<string, number | undefined> | undefined): string => {
  const entries = Object.entries(counts ?? {}).map(([step, count]): [string, number] => [step, count ?? 0]);

  entries.sort((a, b) => b[1] - a[1]);

  return entries[0]?.[0] ?? '–';
};

const rampSection = (ramps: ColorRamps): HTMLElement => {
  const section = el('section', 'cg-section');
  const grid = el('div', 'cg-ramps');
  const roles = el('table', 'cg-roles');
  const head = el('tr');

  section.append(
    el('h2', 'cg-title', 'How colors are built'),
    el('p', 'cg-text', 'Each color is a ramp of 17 steps, from white to near black. A token takes one step: the same step for every color, one for light and one for dark.'),
    grid,
  );

  for (const [color, steps] of Object.entries(ramps.ramp)) {
    const strip = el('div', 'cg-ramp');

    strip.setAttribute('data-ramp', color);
    strip.append(el('span', 'cg-ramp__name', color));
    steps.forEach((value, index) => {
      const step = el('span', 'cg-ramp__step');

      step.setAttribute('data-ramp-step', String(index + 1));
      step.style.backgroundColor = value;
      step.title = `${color} ${index + 1}: ${value}`;
      strip.append(step);
    });
    grid.append(strip);
  }

  const numbers = el('div', 'cg-ramp cg-ramp--numbers');

  numbers.append(el('span', 'cg-ramp__name'));
  numbers.append(...Array.from({ length: 17 }, (_, index) => el('span', 'cg-ramp__number', String(index + 1))));
  grid.append(numbers);

  head.append(el('th', undefined, 'Role'), el('th', undefined, 'Light step'), el('th', undefined, 'Dark step'));
  roles.append(head);
  for (const [role, [light, dark]] of Object.entries(ramps.rule)) {
    const line = el('tr');

    line.append(el('td', 'cg-row__name', role), el('td', undefined, topStep(light)), el('td', undefined, topStep(dark)));
    roles.append(line);
  }
  section.append(roles);

  return section;
};

/** Skips the write when nothing changes. */
const setHidden = (node: HTMLElement, hidden: boolean): void => {
  if (node.hidden !== hidden) {
    node.toggleAttribute('hidden', hidden);
  }
};

/**
 * @param contrast - Blok's own color tokens with their high-contrast values
 *   (scripts/contrast-palette.json, scripts/contrast-components.json), shown as one group.
 */
export const renderColorGallery = ({ container, tokens: notion, ramps, contrast = [] }: { container: HTMLElement; tokens: DesignToken[]; ramps: ColorRamps; contrast?: DesignToken[] }): void => {
  const tokens = [...notion, ...contrast.map((token) => ({ ...token, group: 'High contrast' }))];
  const root = el('div', 'cg');
  const looks = Object.fromEntries(THEMES.map(({ key }) => [key, {
    page: valueOf(tokens, '--blok-fill-page', key, '#ffffff'),
    raised: valueOf(tokens, '--blok-fill-raised', key, '#ffffff'),
    ink: valueOf(tokens, '--blok-text-soft', key, '#787774'),
  }])) as Record<ThemeKey, ThemeLook>;

  const known = new Set(GROUP_ORDER);
  const groups = [...GROUP_ORDER.filter((group) => tokens.some((token) => token.group === group)),
    ...new Set(tokens.map((token) => token.group).filter((group) => !known.has(group)))];

  const search = el('input', 'cg-field');
  const groupPick = el('select', 'cg-field');
  const usePick = el('select', 'cg-field');
  const count = el('span', 'cg-count');

  search.type = 'search';
  search.placeholder = 'Find a token';
  search.setAttribute('aria-label', 'Find a token');
  groupPick.setAttribute('aria-label', 'Group');
  groupPick.append(new Option('All groups', ''), ...groups.map((group) => new Option(group, group)));
  usePick.setAttribute('aria-label', 'Use');
  usePick.append(new Option('Any use', ''), new Option('Used in Blok', 'used'), new Option('No use yet', 'unused'));

  const controls = el('div', 'cg-controls');
  const head = el('div', 'cg-columns');

  controls.setAttribute('data-color-controls', '');
  head.setAttribute('data-color-columns', '');
  head.append(el('span', undefined, 'Token'), ...THEMES.map(({ label }) => el('span', 'cg-columns__theme', label)));
  // The theme names ride in the pinned bar so they stay over the columns while scrolling.
  controls.append(search, groupPick, usePick, count, head);
  root.append(
    el('h1', 'cg-heading', 'Colors'),
    el('p', 'cg-text', 'Every color token, in light, dark and both high-contrast themes. Swatches come from scripts/design-tokens.json, each drawn on its theme\'s page color. A checkered swatch is see-through.'),
    rampSection(ramps),
    controls,
  );


  const entries: Array<{ token: DesignToken; row: HTMLElement; text: string }> = [];
  const sections: Array<{ group: string; node: HTMLElement; rows: HTMLElement[] }> = [];

  for (const group of groups) {
    const node = el('section', 'cg-group');
    const members = tokens.filter((token) => token.group === group);

    node.setAttribute('data-group', group);
    node.append(el('h2', 'cg-title', `${group} · ${members.length}`));
    const groupRows = members.map((token) => {
      const row = tokenRow(token, looks);

      entries.push({ token, row, text: `${token.name} ${token.path} ${token.notion} ${token.mappedBlok.join(' ')}`.toLowerCase() });

      return row;
    });

    node.append(...groupRows);
    sections.push({ group, node, rows: groupRows });
    root.append(node);
  }

  const apply = (): void => {
    const query = search.value.trim().toLowerCase();
    const group = groupPick.value;
    const use = usePick.value;
    const matches = (token: DesignToken, text: string): boolean => (query === '' || text.includes(query))
      && (group === '' || token.group === group)
      && (use === '' || (use === 'used') === (token.mappedBlok.length > 0));
    const shown = entries.filter(({ token, row, text }) => {
      const match = matches(token, text);

      setHidden(row, !match);

      return match;
    }).length;

    for (const { node, rows } of sections) {
      setHidden(node, rows.every((row) => row.hidden));
    }
    count.textContent = `${shown} of ${entries.length}`;
  };

  search.addEventListener('input', apply);
  groupPick.addEventListener('change', apply);
  usePick.addEventListener('change', apply);
  apply();
  container.append(root);
};
