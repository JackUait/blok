import { AREAS, COMING } from '../../roadmap/roadmap-data';

/** One block of saved Blok data. */
export interface DemoBlock {
  id: string;
  type: string;
  data: Record<string, unknown>;
  parent?: string;
  content?: string[];
}

// An archived version is served from /v/…/ and keeps its own copy of the files.
const BASE = import.meta.env.BASE_URL;
export const DEMO_BASE = `${BASE}film/`;

export const PEOPLE = [
  { id: 'u-ada', name: 'Ada Lovelace' },
  { id: 'u-alan', name: 'Alan Turing' },
  { id: 'u-grace', name: 'Grace Hopper' },
];

export const VIEWS = ['table', 'board', 'timeline', 'calendar', 'gallery', 'list', 'chart', 'dashboard', 'map', 'feed', 'form'] as const;
export type ViewName = (typeof VIEWS)[number];

const p = (id: string, text: string, parent?: string): DemoBlock => ({ id, type: 'paragraph', data: { text }, ...(parent === undefined ? {} : { parent }) });
const li = (id: string, text: string, style = 'unordered', more: Record<string, unknown> = {}): DemoBlock => ({ id, type: 'list', data: { style, text, ...more } });
const codeData = (language: string, text: string): Record<string, unknown> => ({ language, code: text });
const code = (language: string, text: string): DemoBlock[] => [{ id: 'x', type: 'code', data: codeData(language, text) }];
const nest = (id: string, type: string, data: Record<string, unknown>, kids: DemoBlock[]): DemoBlock[] => [
  { id, type, data, content: kids.map((kid) => kid.id) },
  ...kids.map((kid) => ({ ...kid, parent: id })),
];
const fill = (color: string | undefined): Record<string, unknown> => (color === undefined ? {} : { color: `var(--blok-color-${color}-bg)` });

/** A cell is its text, or its text and a color. */
type Cell = string | [string, string];

const grid = (rows: Cell[][]): DemoBlock[] => {
  const kids: DemoBlock[] = [];
  const content = rows.map((row) => row.map((cell) => {
    const [text, color] = typeof cell === 'string' ? [cell, undefined] : cell;
    const id = `g${kids.length}`;

    kids.push(p(id, text, 'g'));

    return { blocks: [id], ...fill(color) };
  }));

  return [{ id: 'g', type: 'table', data: { withHeadings: true, content }, content: kids.map((kid) => kid.id) }, ...kids];
};

/** The plan is written around March 2027 and shown around today, so the calendar and the timeline open on it. */
const day = (iso: string): string => {
  const now = new Date();
  const [, month, date] = iso.split('-').map(Number);
  const moved = new Date(now.getFullYear(), now.getMonth() + month - 3, date);

  return [moved.getFullYear(), moved.getMonth() + 1, moved.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
const monthName = (): string => new Date().toLocaleString('en-US', { month: 'long' });

const PLACES = [
  { name: 'Berlin', lat: 52.52, lon: 13.405 },
  { name: 'Paris', lat: 48.8566, lon: 2.3522 },
  { name: 'London', lat: 51.5072, lon: -0.1276 },
  { name: 'Madrid', lat: 40.4168, lon: -3.7038 },
  { name: 'Rome', lat: 41.9028, lon: 12.4964 },
  { name: 'Warsaw', lat: 52.2297, lon: 21.0122 },
  { name: 'Amsterdam', lat: 52.3676, lon: 4.9041 },
  { name: 'Stockholm', lat: 59.3293, lon: 18.0686 },
];

const BODY = [
  'Three short screens instead of seven. People reach their first page in under a minute.',
  'Edits are kept on the device and sent when the connection is back.',
  'Two plans side by side, with a yearly switch.',
  'Six pictures, light and dark.',
  'One idea, one picture, one button.',
  'Twelve calls done. The search box was the top request.',
  'Shadows are softer and the borders are one shade lighter.',
  'Logos, screenshots and a one-page story.',
];

const row = (n: number, title: string, stage: string, status: string, owner: string, tags: string[], due: string, points: number): DemoBlock => ({ id: 'row-' + n, type: 'database-row', parent: 'db', data: { properties: { title, stage, status, owner: [{ id: owner }], tags, due, points, where: PLACES[n - 1] }, position: `a${n}`, cover: `${DEMO_BASE}cover-${n}.jpg`, bodyBlocks: true }, content: ['body-' + n] });

/** The launch plan: a page with a database in it. */
const launchPlan = (): DemoBlock[] => {
  const month = monthName();
  const rows = [
    row(1, 'New onboarding flow', 'st-ip', 'build', 'u-ada', ['t-design', 't-mobile'], day('2027-03-02') + '/' + day('2027-03-13'), 8),
    row(2, 'Offline mode', 'st-ip', 'build', 'u-alan', ['t-api', 't-mobile'], day('2027-03-09') + '/' + day('2027-03-20'), 13),
    row(3, 'Pricing page', 'st-dn', 'shipped', 'u-grace', ['t-web'], day('2027-02-22') + '/' + day('2027-02-26'), 5),
    row(4, 'App Store screenshots', 'st-ns', 'next', 'u-ada', ['t-design'], day('2027-03-16') + '/' + day('2027-03-18'), 3),
    row(5, 'Launch email', 'st-rv', 'review', 'u-grace', ['t-marketing'], day('2027-03-22') + '/' + day('2027-03-23'), 2),
    row(6, 'Beta feedback round', 'st-dn', 'shipped', 'u-alan', ['t-research'], day('2027-02-15') + '/' + day('2027-02-19'), 5),
    row(7, 'Dark theme polish', 'st-rv', 'review', 'u-ada', ['t-design', 't-web'], day('2027-03-10') + '/' + day('2027-03-12'), 3),
    row(8, 'Press kit', 'st-ns', 'next', 'u-grace', ['t-marketing'], day('2027-03-24') + '/' + day('2027-03-26'), 2),
  ];
  const bodies = BODY.map((text, i) => p(`body-${i + 1}`, text, `row-${i + 1}`));

  return [
    { id: 'h', type: 'header', data: { text: 'Spring launch', level: 1 } },
    { id: 'p', type: 'paragraph', data: { text: 'The plan for <b>Atlas 2.0</b>. We ship the <mark style="background-color: var(--blok-color-blue-bg)">new onboarding</mark> first, then <mark style="color: var(--blok-color-red-text); background-color: transparent">offline mode</mark>. Every task lives in the tracker below, and <code>/</code> adds anything else.' } },
    { id: 'c', type: 'callout', data: { emoji: '🚀', textColor: null, backgroundColor: 'green' }, content: ['c1'] },
    { id: 'c1', type: 'paragraph', parent: 'c', data: { text: `<b>Launch day is ${month} 28.</b> Freeze the build on the 26th.` } },
    { id: 'l1', type: 'list', data: { style: 'checklist', text: 'Book the launch call', checked: true } },
    { id: 'l2', type: 'list', data: { style: 'checklist', text: 'Send the beta thank-you notes', checked: true } },
    { id: 'l3', type: 'list', data: { style: 'checklist', text: 'Record the demo video', checked: false } },
    { id: 'db', type: 'database', data: {
      title: 'Launch tracker',
      schema: [
        { id: 'title', name: 'Task', type: 'title', position: 'a0' },
        { id: 'stage', name: 'Stage', type: 'status', position: 'a1', status: { groups: [{ id: 'todo', kind: 'todo', name: 'To-do', color: 'gray', position: 'a0' }, { id: 'inProgress', kind: 'inProgress', name: 'In progress', color: 'blue', position: 'a1' }, { id: 'complete', kind: 'complete', name: 'Complete', color: 'green', position: 'a2' }] }, config: { options: [{ id: 'st-ns', label: 'Not started', position: 'a0', groupId: 'todo' }, { id: 'st-ip', label: 'In progress', color: 'blue', position: 'a0', groupId: 'inProgress' }, { id: 'st-rv', label: 'In review', color: 'purple', position: 'a1', groupId: 'inProgress' }, { id: 'st-dn', label: 'Shipped', color: 'green', position: 'a0', groupId: 'complete' }] } },
        { id: 'owner', name: 'Owner', type: 'person', position: 'a2' },
        { id: 'tags', name: 'Area', type: 'multiSelect', position: 'a3', config: { options: [{ id: 't-design', label: 'Design', color: 'pink', position: 'a0' }, { id: 't-mobile', label: 'Mobile', color: 'orange', position: 'a1' }, { id: 't-api', label: 'API', color: 'blue', position: 'a2' }, { id: 't-web', label: 'Web', color: 'purple', position: 'a3' }, { id: 't-marketing', label: 'Marketing', color: 'yellow', position: 'a4' }, { id: 't-research', label: 'Research', color: 'green', position: 'a5' }] } },
        { id: 'due', name: 'Dates', type: 'date', position: 'a4' },
        { id: 'points', name: 'Points', type: 'number', position: 'a5' },
        { id: 'where', name: 'City', type: 'place', position: 'a55' },
        { id: 'status', name: 'Column', type: 'select', position: 'a6', config: { options: [{ id: 'next', label: 'Up next', color: 'gray', position: 'a0' }, { id: 'build', label: 'Building', color: 'blue', position: 'a1' }, { id: 'review', label: 'In review', color: 'purple', position: 'a2' }, { id: 'shipped', label: 'Shipped', color: 'green', position: 'a3' }] } },
      ],
      views: [
        { id: 'v-table', type: 'table', name: 'Table', position: 'a0', sorts: [], filters: [], visibleProperties: ['stage', 'owner', 'tags', 'points'] },
        { id: 'v-board', type: 'board', name: 'Board', position: 'a1', groupBy: 'status', sorts: [], filters: [], visibleProperties: ['owner', 'tags'] },
        { id: 'v-timeline', type: 'timeline', name: 'Timeline', position: 'a2', sorts: [], filters: [], visibleProperties: [], timelineBy: 'due', timelineZoom: 'month', timelineCenter: day('2027-03-10') },
        { id: 'v-calendar', type: 'calendar', name: 'Calendar', position: 'a3', sorts: [], filters: [], visibleProperties: [], calendarBy: 'due' },
        { id: 'v-gallery', type: 'gallery', name: 'Gallery', position: 'a4', sorts: [], filters: [], visibleProperties: ['stage'], cardPreview: 'cover', cardSize: 'medium' },
        { id: 'v-list', type: 'list', name: 'List', position: 'a5', sorts: [], filters: [], visibleProperties: ['stage', 'owner', 'tags'] },
        { id: 'v-chart', type: 'chart', name: 'Chart', position: 'a6', sorts: [], filters: [], visibleProperties: [], groupBy: 'tags', chartType: 'column' },
        { id: 'v-dashboard', type: 'dashboard', name: 'Dashboard', position: 'a7', sorts: [], filters: [], visibleProperties: [], dashboard: { rows: [{ id: 'dr1', height: 420, widgets: [{ id: 'w1', viewId: 'w-chart', width: 7 }, { id: 'w2', viewId: 'w-list', width: 5 }] }] } },
        { id: 'v-map', type: 'map', name: 'Map', position: 'a8', sorts: [], filters: [], visibleProperties: [], mapBy: 'where', mapHeight: 'medium' },
        { id: 'v-feed', type: 'feed', name: 'Feed', position: 'a9', sorts: [], filters: [], visibleProperties: ['stage', 'tags'] },
        { id: 'v-form', type: 'form', name: 'Form', position: 'aA', sorts: [], filters: [], visibleProperties: ['stage', 'tags', 'points'], form: { title: 'Suggest a launch task', description: 'It lands in the tracker, ready to plan.', submitLabel: 'Send' } },
        { id: 'w-chart', type: 'chart', name: 'Tasks by area', position: 'aB', sorts: [], filters: [], visibleProperties: [], groupBy: 'tags', chartType: 'column', dashboardViewId: 'v-dashboard' },
        { id: 'w-list', type: 'list', name: 'All tasks', position: 'aC', sorts: [], filters: [], visibleProperties: ['stage'], dashboardViewId: 'v-dashboard' },
      ],
      activeViewId: 'v-table',
    }, content: rows.map((r) => r.id) },
    ...rows, ...bodies,
  ];
};

const isPlanRow = (block: DemoBlock): boolean => /^(row|body)-/.test(block.id);

/** The plan's database alone, open on one view. */
const database = (view: ViewName): DemoBlock[] =>
  launchPlan().filter((block) => block.id === 'db' || isPlanRow(block)).map((block) => {
    if (block.id !== 'db') return block;

    const open = `v-${view}`;
    const views = (block.data.views as { id: string; dashboardViewId?: string }[]).filter((item) => item.id === open || item.dashboardViewId === open);

    return { ...block, data: { ...block.data, views, activeViewId: open } };
  });

const page = (): DemoBlock[] => {
  const plan = launchPlan();

  return [...plan.slice(0, plan.findIndex((block) => block.id === 'db')), ...database('board')];
};

/** A table whose cells hold blocks of their own. */
const rich = (): DemoBlock[] => {
  type Part = [type: string, data: Record<string, unknown>];
  const kids: DemoBlock[] = [];
  const rc = (parts: Part[], color?: string): Record<string, unknown> => {
    const blocks = parts.map(([type, data]) => {
      const id = `rc-${kids.length + 1}`;

      kids.push({ id, type, parent: 'rt', data });

      return id;
    });

    return { blocks, ...fill(color) };
  };
  const P = (text: string): Part => ['paragraph', { text }];
  const T = (text: string, checked = false): Part => ['list', { style: 'checklist', text, checked }];
  const U = (text: string): Part => ['list', { style: 'unordered', text }];
  const content = [
    [rc([P('<b>Team</b>')]), rc([P('<b>This week</b>')]), rc([P('<b>Notes</b>')])],
    [rc([P('Design')]), rc([T('Final icons', true), T('Store screenshots', true), T('Launch film')], 'pink'), rc([P('Dark theme is in review. <mark style="color: var(--blok-color-red-text); background-color: transparent">Two shots left.</mark>')])],
    [rc([P('Mobile')]), rc([T('Offline mode', true), T('Beta build')], 'blue'), rc([U('Works on a plane'), U('Syncs on landing')])],
    [rc([P('Web')]), rc([T('Pricing page', true), T('Landing page')], 'green'), rc([['code', codeData('javascript', 'await editor.save();')]])],
  ];

  return [{ id: 'rt', type: 'table', data: { withHeadings: true, content, colWidths: [160, 330, 370] }, content: kids.map((kid) => kid.id) }, ...kids];
};

/** The roadmap itself, as a Blok board. */
const road = (): DemoBlock[] => {
  const items = [
    ...COMING.map((f): string[] => [f.title, f.status, 'Coming']),
    ...AREAS.flatMap((a) => a.features.map((f): string[] => [f.title, f.status, a.title])),
  ];
  const areas = ['Coming', ...AREAS.map((a) => a.title)], hue = ['yellow', 'blue', 'purple', 'green', 'pink', 'orange', 'gray', 'red', 'brown', 'blue', 'purple', 'green'];
  const key = (n: number): string => String(n).padStart(3, '0');
  const list: DemoBlock[] = items.map(([title, status, area], i) => ({ id: 'r' + i, type: 'database-row', parent: 'road', data: { properties: { title, status, area: 'a' + areas.indexOf(area) }, position: 'a' + key(i) + '1' } }));
  return [{ id: 'road', type: 'database', data: { title: 'Blok roadmap', activeViewId: 'b', schema: [
    { id: 'title', name: 'Feature', type: 'title', position: 'a0' },
    { id: 'status', name: 'Status', type: 'select', position: 'a1', config: { options: [['planned', 'Planned', 'purple'], ['building', 'In progress', 'yellow'], ['new', 'New', 'blue'], ['ready', 'Ready', 'green']].map(([id, label, color], i) => ({ id, label, color, position: 'a' + i })) } },
    { id: 'area', name: 'Area', type: 'select', position: 'a2', config: { options: areas.map((label, i) => ({ id: 'a' + i, label, color: hue[i], position: 'a' + key(i) + '1' })) } },
  ], views: [{ id: 'b', type: 'board', name: 'Board', position: 'a0', groupBy: 'status', sorts: [], filters: [], visibleProperties: ['area'] }] }, content: list.map((r) => r.id) }, ...list];
};

const PARTS = {  rtl: () => grid([['<b>المهمة</b>', '<b>الموعد</b>'], ['تصميم الصفحة', 'الأحد'], ['إطلاق التطبيق', 'الخميس'], ['Press kit', 'Friday']]),
  callout: () => nest('c', 'callout', { emoji: '🚀', textColor: null, backgroundColor: 'green' }, [p('c1', `<b>Launch day is ${monthName()} 28.</b> Freeze the build on the 26th.`)]),
  todo: () => [li('l1', 'Book the launch call', 'checklist', { checked: true }), li('l2', 'Send the thank-you notes', 'checklist', { checked: true }), li('l3', 'Record the demo video', 'checklist', { checked: false })],
  try: () => [{ id: 'h', type: 'header', data: { text: 'Go on, type here', level: 2 } }, p('x', 'That code gives you <b>this editor</b>. It is live, so click in and change anything.'), li('l1', 'Press / to add a block', 'checklist', { checked: true }), li('l2', 'Select a word to style it', 'checklist'), li('l3', 'Drag a line by its handle', 'checklist'), ...nest('c', 'callout', { emoji: '💡', textColor: null, backgroundColor: 'yellow' }, [p('c1', 'Same editor in every framework.')]), p('e', '')],
  toggle: () => [...nest('t1', 'toggle', { text: 'What ships first?', isOpen: true }, [p('t1a', 'The new onboarding. Offline mode follows a week later.')]), ...nest('t2', 'toggle', { text: 'Who can join the beta?', isOpen: false }, [p('t2a', 'Anyone on the Team plan.')])],
  heads: () => nest('h', 'header', { text: 'Week one', level: 2, isToggleable: true, isOpen: true }, [li('h1', 'Press day on Tuesday'), li('h2', 'Live demo on Thursday')]),
  lists: () => [li('n1', 'Pick a date', 'ordered'), li('n2', 'Tell the team', 'ordered'), li('n3', 'Write the post', 'ordered'), li('n4', 'Ship it', 'ordered')],
  audio: () => [{ id: 'x', type: 'audio', data: { url: `${DEMO_BASE}launch-tune.mp3`, fileName: 'launch-tune.mp3', mimeType: 'audio/mpeg', title: 'Launch tune', artist: 'Blok', coverUrl: `${DEMO_BASE}cover-2.jpg`, duration: 24, peaks: [0.46, 0.36, 0.57, 0.36, 0.56, 0.38, 0.58, 0.35, 0.53, 0.53, 0.68, 0.45, 0.76, 0.54, 0.73, 0.51, 0.69, 0.53, 0.68, 0.45, 0.76, 0.54, 1, 0.07] } }],
  video: () => [{ id: 'x', type: 'video', data: { url: `${DEMO_BASE}sintel.mp4`, fileName: 'sintel.mp4', mimeType: 'video/mp4', caption: 'Sintel, Blender Foundation', captionVisible: true } }],
  image: () => [{ id: 'x', type: 'image', data: { url: `${DEMO_BASE}bunny.jpg`, alt: 'A frame from Big Buck Bunny', caption: 'Big Buck Bunny, Blender Foundation', captionVisible: true, width: 100, alignment: 'center' } }],
  code: () => code('javascript', "const editor = new Blok({\n  holder: 'editor',\n  tools: allTools,\n});\n\nconst data = await editor.save();"),
  latex: () => code('latex', "\\begin{aligned}\n  \\nabla \\cdot \\mathbf{E} &= \\frac{\\rho}{\\varepsilon_0} \\\\\n  \\nabla \\cdot \\mathbf{B} &= 0 \\\\\n  \\nabla \\times \\mathbf{E} &= -\\frac{\\partial \\mathbf{B}}{\\partial t}\n\\end{aligned}"),
  mermaid: () => code('mermaid', 'graph LR\n  A[Draft] --> B{Review}\n  B -->|Changes| A\n  B -->|Approved| C[Ship]\n  C --> D[Announce]'),
  tabs: () => [{ id: 'tb', type: 'tabs', data: {}, content: ['tb1', 'tb2', 'tb3'] }, ...[['tb1', 'Overview', `Atlas 2.0 ships on ${monthName()} 28 with offline mode.`], ['tb2', 'Setup', 'Install the beta build, then sign in.'], ['tb3', 'FAQ', 'Yes, your old notes come with you.']].flatMap(([id, title, text]) => [{ id, type: 'tab', data: { title }, parent: 'tb', content: [id + 'b'] }, p(id + 'b', text, id)])],
  table: () => grid([['<b>Team</b>', '<b>Week 1</b>', '<b>Week 2</b>', '<b>Week 3</b>'], ['Design', ['Flows', 'pink'], ['Shots', 'pink'], ['Polish', 'yellow']], ['Mobile', ['Offline', 'blue'], ['Sync', 'blue'], ['Beta', 'green']], ['Web', ['Pricing', 'purple'], ['Landing', 'orange'], ['Live', 'green']]]),
  columns: () => [{ id: 'cl', type: 'column_list', data: {}, content: ['ca', 'cb'] }, { id: 'ca', type: 'column', data: {}, parent: 'cl', content: ['ca1', 'ca2', 'ca3'] }, { id: 'ca1', type: 'header', data: { text: 'In', level: 3 }, parent: 'ca' }, { ...li('ca2', 'Offline mode'), parent: 'ca' }, { ...li('ca3', 'Dark theme'), parent: 'ca' }, { id: 'cb', type: 'column', data: {}, parent: 'cl', content: ['cb1', 'cb2', 'cb3'] }, { id: 'cb1', type: 'header', data: { text: 'Out', level: 3 }, parent: 'cb' }, { ...li('cb2', 'Watch app'), parent: 'cb' }, { ...li('cb3', 'Themes'), parent: 'cb' }],
  quote: () => [{ id: 'x', type: 'quote', data: { text: 'Programs must be written for people to read.', size: 'large' } }],
  toc: () => [{ id: 'x', type: 'table_of_contents', data: {} }, { id: 'x1', type: 'header', data: { text: 'Goals', level: 2 } }, { id: 'x2', type: 'header', data: { text: 'Dates', level: 3 } }, { id: 'x3', type: 'header', data: { text: 'Risks', level: 2 } }],
  marks: () => [p('x', 'The plan for <b>Atlas 2.0</b>: <mark style="background-color: var(--blok-color-blue-bg)">new onboarding</mark> first, then <mark style="color: var(--blok-color-red-text); background-color: transparent">offline mode</mark>. <i>Dates may move</i>, the <code>beta</code> stays.')],
  bookmark: () => [{ id: 'x', type: 'bookmark', data: { url: 'https://github.com/JackUait/blok', title: 'Blok on GitHub', description: 'The editor, the servers and the docs, all in one place.', image: `${BASE}brand/og.png`, favicon: `${BASE}brand/favicon.svg`, domain: 'github.com' } }],
  file: () => [{ id: 'x', type: 'file', data: { url: `${DEMO_BASE}release-notes.txt`, fileName: 'release-notes.txt', size: 1583, mimeType: 'text/plain', caption: '', captionVisible: false } }],
} satisfies Record<string, () => DemoBlock[]>;

const DEMOS = { page, rich, road, ...PARTS };

export type DemoName = keyof typeof DEMOS | `db-${ViewName}`;

const isView = (name: DemoName): name is `db-${ViewName}` => name.startsWith('db-');

export const DEMO_NAMES: DemoName[] = [...(Object.keys(DEMOS) as (keyof typeof DEMOS)[]), ...VIEWS.map((view) => `db-${view}` as const)];

export const demoBlocks = (name: DemoName): DemoBlock[] => (isView(name) ? database(name.slice(3) as ViewName) : DEMOS[name]());
