/**
 * Every menu Blok ships, with how to open it and where its parts are. One file per area in `menu-geometry/`.
 * `test/playwright/tests/ui/menu-geometry-law.spec.ts` checks each one against the menu geometry mantra.
 * `test/unit/architecture/menu-geometry-coverage-law.test.ts` reads every `source`: a file that builds a menu must be listed.
 */
import { CORE } from './menu-geometry/core';
import { CORE_REST } from './menu-geometry/core-rest';
import { BREADCRUMB } from './menu-geometry/breadcrumb';
import { DATABASE_EDITORS } from './menu-geometry/database-editors';
import { DATABASE_MENUS } from './menu-geometry/database-menus';
import type { MenuSurface } from './menu-geometry/helpers';

export type { MenuSurface } from './menu-geometry/helpers';

export const MENU_SURFACES: MenuSurface[] = [...CORE, ...CORE_REST, ...BREADCRUMB, ...DATABASE_MENUS, ...DATABASE_EDITORS];
