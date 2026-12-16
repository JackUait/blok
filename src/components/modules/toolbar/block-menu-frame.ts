import type { SanitizerConfig, ToolboxConfigEntry } from '../../../../types';
import type { MenuConfigItem } from '../../../../types/tools';
import { PopoverItemType } from '../../utils/popover';

/** Notion's fold: past this many primary rows, the rest go under "More options ›" (RULES M8). */
export const MAX_PRIMARY_ROWS = 5;

export interface FirstGroupsInput {
  /** Core's "Turn into ›" row, or null when the block cannot turn. */
  turnInto: MenuConfigItem | null;
  /** Core's "Color ›" row for a selection of several blocks; one block's Color is its tool's own row. */
  color?: MenuConfigItem | null;
  /** The tool's renderSettings rows. A separator splits off a group that keeps its place (open in…). */
  toolTunes: MenuConfigItem[];
  /** The tool's `blockMenu.rows`: its first-group rows, in order. The rest of that group folds. */
  rows?: string[];
  /** The tool's `blockMenu.lead`: rows that come before Turn into. */
  lead?: string[];
  /** Builds the "More options ›" row around the folded rows. */
  moreOptions: (items: MenuConfigItem[]) => MenuConfigItem;
}

const nameOf = (item: MenuConfigItem): string | undefined => ('name' in item && typeof item.name === 'string' ? item.name : undefined);

const isSeparator = (item: MenuConfigItem): boolean => 'type' in item && item.type === PopoverItemType.Separator;

/** The tool's rows cut at each separator. */
const splitGroups = (tunes: MenuConfigItem[]): MenuConfigItem[][] => tunes.reduce<MenuConfigItem[][]>((groups, tune) => {
  if (isSeparator(tune)) {
    groups.push([]);
  } else {
    groups[groups.length - 1].push(tune);
  }

  return groups;
}, [ [] ]);

/**
 * The block menu above the manage rows (RULES M4–M8): lead rows, Turn into,
 * Color, then the tool's rows, folded past five, then any later group the
 * tool split off. Groups are joined by separators; nothing trails.
 * @param input - core's rows and the tool's rows with its declaration
 */
export const layoutFirstGroups = (input: FirstGroupsInput): MenuConfigItem[] => {
  const [ first, ...later ] = splitGroups(input.toolTunes);
  const lead = input.lead ?? [];
  const leadRows = first.filter((tune) => lead.includes(nameOf(tune) ?? ''));
  const own = first.filter((tune) => !leadRows.includes(tune));
  const declared = input.rows;
  const primaryOwn = declared === undefined
    ? own
    : declared.map((name) => own.find((tune) => nameOf(tune) === name)).filter((tune): tune is MenuConfigItem => tune !== undefined);
  const undeclared = own.filter((tune) => !primaryOwn.includes(tune));
  const core = [ input.turnInto, input.color ?? null ].filter((item): item is MenuConfigItem => item !== null);
  const primary = [ ...leadRows, ...core, ...primaryOwn ];
  const shown = primary.length > MAX_PRIMARY_ROWS ? primary.slice(0, MAX_PRIMARY_ROWS) : primary;
  const folded = [ ...primary.slice(shown.length), ...undeclared ];
  const firstGroup = folded.length === 0 ? shown : [ ...shown, input.moreOptions(folded) ];

  return [ firstGroup, ...later ]
    .filter((group) => group.length > 0)
    .flatMap((group, index) => (index === 0 ? group : [ { type: PopoverItemType.Separator }, ...group ]));
};

/**
 * The toolbox entry that names a block in its menu title (RULES M3): the one
 * whose data the block matches with the fewest keys, so a toggle heading
 * reads as its plain heading. Falls back to the first entry.
 * @param toolbox - the tool's toolbox entries
 * @param data - the block's saved data
 */
export const titleEntryFor = (toolbox: ToolboxConfigEntry[] | undefined, data: Record<string, unknown>): ToolboxConfigEntry | undefined => {
  const keysOf = (entry: ToolboxConfigEntry): string[] => Object.keys(entry.data ?? {});
  const matching = (toolbox ?? [])
    .filter((entry) => keysOf(entry).every((key) => data[key] === (entry.data as Record<string, unknown>)[key]))
    .sort((left, right) => keysOf(left).length - keysOf(right).length);

  return matching[0] ?? toolbox?.[0];
};

/**
 * The block keeps a block colour: its tool's sanitizer lets the colour keys
 * through. The same test as Cmd+Shift+H on a selection (RULES M11, M14).
 * @param block - a block with its tool
 * @param block.tool - the block's tool
 * @param block.tool.sanitizeConfig - the tool's sanitizer config
 */
export const takesBlockColor = (block: { tool: { sanitizeConfig?: SanitizerConfig | null } }): boolean => {
  const sanitize = block.tool.sanitizeConfig;

  return sanitize !== undefined && sanitize !== null && ('textColor' in sanitize || 'backgroundColor' in sanitize);
};
