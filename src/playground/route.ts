/**
 * Playground routes. The gallery pages live under one Design System page:
 * /design-system/<section>/<subpath>. The old /<section> URLs still open them.
 */
export const DESIGN_SECTIONS = ['icons', 'colors', 'rounding', 'spacing', 'highlights', 'selection', 'mobile', 'previews', 'menus', 'mascots', 'hints'] as const;

export type DesignSection = typeof DESIGN_SECTIONS[number];

export type PlaygroundPage = 'editor' | 'block-states' | 'design-system';

export interface PlaygroundRoute {
  page: PlaygroundPage;
  section: DesignSection | null;
  subpath: string;
  /** The address to swap in with replaceState, or null when the URL is already right. */
  canonical: string | null;
}

const isSection = (value: string | undefined): value is DesignSection =>
  DESIGN_SECTIONS.some((section) => section === value);

export const sectionPath = (section: DesignSection, subpath: string): string =>
  `/design-system/${section}${subpath ? `/${subpath}` : ''}`;

export const parseRoute = (pathname: string): PlaygroundRoute => {
  const segments = pathname.split('/').filter(Boolean);
  const [head, ...rest] = segments;

  if (head === 'design-system') {
    const [name, ...tail] = rest;

    if (isSection(name)) {
      return { page: 'design-system', section: name, subpath: tail.join('/'), canonical: null };
    }

    return { page: 'design-system', section: DESIGN_SECTIONS[0], subpath: '', canonical: sectionPath(DESIGN_SECTIONS[0], '') };
  }

  if (isSection(head)) {
    const subpath = rest.join('/');

    return { page: 'design-system', section: head, subpath, canonical: sectionPath(head, subpath) };
  }

  if (head === 'block-states') {
    return { page: 'block-states', section: null, subpath: rest.join('/'), canonical: null };
  }

  return { page: 'editor', section: null, subpath: '', canonical: null };
};
