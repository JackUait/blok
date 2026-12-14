import { useState } from 'react';
import { characterMarkup } from '../brand/logo-geometry';
import { MEASURES, MEASURE_GROUPS, OUTSIDE, entryId, scoreOf, type Entry } from './markdown';

/** The first place's crown: three points, a band, drawn like the toy blocks (ink line, yellow fill). */
export const Crown: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} data-blok-testid="crown" viewBox="0 0 40 30" aria-hidden="true">
    <path d="M4 10l8 8 8-14 8 14 8-8-3 16H7z" fill="var(--toy-yellow)" stroke="var(--toy-ink)" strokeWidth="2.2" strokeLinejoin="round" />
    <circle cx="4" cy="9" r="2.6" fill="var(--toy-pink)" stroke="var(--toy-ink)" strokeWidth="1.8" />
    <circle cx="20" cy="3.6" r="2.6" fill="var(--toy-pink)" stroke="var(--toy-ink)" strokeWidth="1.8" />
    <circle cx="36" cy="9" r="2.6" fill="var(--toy-pink)" stroke="var(--toy-ink)" strokeWidth="1.8" />
  </svg>
);

/** Past this many points, one pip a point no longer fits a card: the measure draws a filled bar. */
const BAR_OVER = 16;

const COVER_TOYS = ['yellow', 'pink', 'blue', 'green', 'orange'] as const;
const BLOK_FACE = { __html: characterMarkup() };
const MAX_SCORE = MEASURES.reduce((sum, m) => sum + m.max, 0);

/** Official logo files, by entry id, each from the project's own repo or site. An editor without one shows its initial. */
const LOGOS: Record<string, string> = {
  blocknote: 'blocknote.svg', tiptap: 'tiptap.svg', yiitap: 'yiitap.svg', univer: 'univer.svg',
  'yoopta-editor': 'yoopta-editor.png', plate: 'plate.svg', 'umo-editor': 'umo-editor.svg', domternal: 'domternal.svg', 'reactjs-tiptap-editor': 'reactjs-tiptap-editor.png',
};

/** An editor's logo file under its article, or undefined when it has none. */
export const logoOf = (entry: Entry, slug: string): string | undefined => {
  const file = LOGOS[entryId(entry)];
  return file ? `/articles/${slug}/logos/${file}` : undefined;
};

/** One editor's points as bricks, bottom up: the project's measures first, then what you get. */
const bricksOf = (parts: number[]): number[] =>
  MEASURE_GROUPS.flatMap((_, g) => MEASURES.flatMap((m, i) => (m.group === g ? Array.from({ length: parts[i] }, () => g) : [])));

/** The card a hovered block shows: what you get on top, then the project, each measure with its pips. */
const ScoreCard: React.FC<{ entry: Entry; parts: number[]; total: number; side: 'left' | 'right' }> = ({ entry, parts, total, side }) => (
  <span className="ar-shelf-card" data-blok-testid="cover-card" data-side={side} aria-hidden="true">
    <span className="ar-shelf-card-head"><b>{entry.name}</b><span>{total} <small>of {MAX_SCORE}</small></span></span>
    {[1, 0].map((g) => {
      const measures = MEASURES.map((m, i) => ({ ...m, points: parts[i] })).filter((m) => m.group === g).reverse();
      const got = measures.reduce((sum, m) => sum + m.points, 0);
      const max = measures.reduce((sum, m) => sum + m.max, 0);
      return (
        <span key={g} className="ar-shelf-card-group" data-group={g}>
          <span className="ar-shelf-card-title"><i />{MEASURE_GROUPS[g]}<span>{got} of {max}</span></span>
          {measures.map((m) => (
            <span key={m.label} className="ar-shelf-card-row" data-blok-testid="cover-card-row" data-zero={m.points === 0 || undefined}>
              <span className="ar-shelf-card-pips">
                {m.max > 4
                  ? <b className="ar-shelf-card-bar" data-blok-testid="cover-card-bar" style={{ '--fill': `${(m.points / m.max) * 100}%` } as React.CSSProperties} />
                  : Array.from({ length: m.max }, (_, k) => <i key={k} data-on={k < m.points} />)}
              </span>
              <span className="ar-shelf-card-name">{m.label}</span>
              <span>{m.points}</span>
            </span>
          ))}
        </span>
      );
    })}
  </span>
);

/**
 * The ranking as toy blocks standing on a shelf, each as tall as its score, with a guide every 10 points.
 * Each block wears its editor's logo; Blok wears his own face and the crown.
 */
export const ArticleCover: React.FC<{ entries: Entry[]; slug?: string }> = ({ entries, slug = '' }) => (
  <figure className="tile ar-cover ar-wide" aria-label="Every ranked editor as a block as tall as its score">
    <div className="ar-shelf" style={{ '--max': MAX_SCORE } as React.CSSProperties}>
      <div className="ar-shelf-guides" aria-hidden="true">
        {Array.from({ length: Math.floor(Math.max(...entries.map((e) => scoreOf(e)?.total ?? 0)) / 10) }, (_, i) => (i + 1) * 10).reverse().map((at) => (
          <span key={at} className="ar-shelf-guide" data-blok-testid="cover-guide" data-at={at} style={{ '--at': at } as React.CSSProperties}>
            <b>{at}</b>
          </span>
        ))}
      </div>
      {entries.map((entry, i) => {
        const score = scoreOf(entry);
        const total = score?.total ?? 0;
        const face = entry.name === 'Blok';
        const logo = logoOf(entry, slug);
        return (
          <a
            key={entry.name}
            href={`#${entryId(entry)}`}
            aria-label={`${entry.rank}. ${entry.name}`}
            data-name={entry.name}
            data-face={face || undefined}
            className="ar-cover-block"
            data-blok-testid="cover-block"
            data-score={total}
            style={{ gridColumn: i + 2, '--score': total } as React.CSSProperties}
          >
            <span className="ar-shelf-block" data-toy={COVER_TOYS[(entry.rank - 1) % COVER_TOYS.length]}>
              {entry.rank === 1 && <Crown className="ar-cover-crown" />}
              {face
                ? <span className="ar-cover-face" aria-hidden="true" dangerouslySetInnerHTML={BLOK_FACE} />
                : (
                  <span className="ar-shelf-logo" data-blok-testid="cover-logo" aria-hidden="true">
                    {logo ? <img src={logo} alt="" loading="lazy" decoding="async" /> : entry.name.charAt(0)}
                  </span>
                )}
              <span className="ar-shelf-score">{total}</span>
              {score && bricksOf(score.parts).map((group, n) => (
                <span
                  key={n}
                  className="ar-shelf-brick"
                  data-blok-testid="cover-brick"
                  data-group={group}
                  data-top={n === total - 1 || undefined}
                  style={{ '--n': n } as React.CSSProperties}
                />
              ))}
              {/* The first seven open to the right, the last three to the left, so the card stays on the shelf. */}
              {score && <ScoreCard entry={entry} parts={score.parts} total={total} side={i < 7 ? 'right' : 'left'} />}
            </span>
            <span className="ar-shelf-rank">{entry.rank}</span>
            <span className="ar-shelf-name">{entry.name}</span>
          </a>
        );
      })}
      <span className="ar-shelf-board" data-blok-testid="cover-shelf" aria-hidden="true" />
    </div>
  </figure>
);

interface Tip { text: string; x: number; y: number }

/** A hover note that follows the pointer inside its chart. */
const useTip = () => {
  const [tip, setTip] = useState<Tip | null>(null);
  const show = (text: string) => (e: React.MouseEvent<HTMLElement>) => {
    const box = e.currentTarget.closest('.ar-chart')?.getBoundingClientRect();
    const own = e.currentTarget.getBoundingClientRect();
    setTip({ text, x: own.left + own.width / 2 - (box?.left ?? 0), y: own.top - (box?.top ?? 0) });
  };
  const node = tip && (
    <span role="tooltip" className="ar-tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</span>
  );
  return { show, hide: () => setTip(null), node };
};

/** Each editor's score, split into the five measures. */
export const ScoresChart: React.FC<{ entries: Entry[] }> = ({ entries }) => {
  const tip = useTip();
  return (
    <figure className="ar-chart" onMouseLeave={tip.hide}>
      <ul className="ar-legend">
        {MEASURE_GROUPS.map((group, g) => (
          <li key={group}><i data-group={g} aria-hidden="true" />{group}</li>
        ))}
      </ul>
      <div className="ar-bars">
        {entries.map((entry) => {
          const score = scoreOf(entry);
          if (!score) return null;
          return (
            <div key={entry.name} className="ar-bar-row" data-blok-testid="scores-row">
              <a className="ar-bar-name" href={`#${entryId(entry)}`}>{entry.rank}. {entry.name}</a>
              <span className="ar-bar-track">
                {MEASURE_GROUPS.map((group, g) => {
                  const members = MEASURES.map((m, i) => ({ ...m, points: score.parts[i] })).filter((m) => m.group === g);
                  const points = members.reduce((sum, m) => sum + m.points, 0);
                  const max = members.reduce((sum, m) => sum + m.max, 0);
                  const detail = members.map((m) => `${m.label} ${m.points}`).join(', ');
                  return points > 0 && (
                    <span
                      key={group}
                      className="ar-bar-part"
                      data-blok-testid="scores-part"
                      data-group={g}
                      data-points={points}
                      style={{ width: `${(points / MAX_SCORE) * 100}%` }}
                      onMouseEnter={tip.show(`${entry.name} · ${group}: ${points} of ${max} (${detail})`)}
                    />
                  );
                })}
              </span>
              <span className="ar-bar-value">{score.total}</span>
            </div>
          );
        })}
      </div>
      {tip.node}
    </figure>
  );
};


interface SourceCard { key: string; kind: 'repo' | 'npm' | 'docs'; links: { label: string; url: string }[]; missing: boolean }

const GITHUB_LINK: [RegExp, string][] = [
  [/^https:\/\/api\.github\.com\/repos\//, 'API'],
  [/#readme$/, 'README'],
  [/\/blob\/[^/]+\/.*license[^/]*$/i, 'License'],
  [/\/blob\//, 'File'],
];

/** A source line, "<url> (note)", as the card it belongs to and the link it adds. */
const classify = (item: string): { key: string; kind: SourceCard['kind']; label: string; url: string; missing: boolean } | null => {
  const found = /^<(https?:\/\/[^>]+)>\s*(.*)$/.exec(item);
  if (!found) return null;
  const [, url, note] = found;
  const missing = /\b404\b/.test(note);
  const repo = /^https:\/\/(?:api\.github\.com\/repos|github\.com)\/([^/#]+\/[^/#]+)/.exec(url);
  if (repo) {
    const fixed = GITHUB_LINK.find(([pattern]) => pattern.test(url))?.[1] ?? 'Repo';
    // Several files from one repo must tell apart: a file or folder link is named by its file or folder.
    const named = fixed === 'File' || (fixed === 'Repo' && /\/tree\//.test(url));
    const file = named ? decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '') : '';
    const label = file || fixed;
    return { key: repo[1], kind: 'repo', label, url, missing };
  }
  const npm = /^https:\/\/registry\.npmjs\.org\/(.+)$/.exec(url);
  if (npm) return { key: decodeURIComponent(npm[1]), kind: 'npm', label: 'Registry', url, missing };
  const { host, pathname } = new URL(url);
  return { key: `${host}${pathname}`.replace(/\/$/, ''), kind: 'docs', label: 'Open', url, missing };
};

/** ".../concepts/02-nodes" → "Nodes"; ".../module_core_editor-Editor.html" → "Module core editor". */
const pageTitle = (url: string): string => {
  const last = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
  const words = last.replace(/\.html?$/, '').split(/[-_.]+/).filter((w) => w && !/^\d+$/.test(w));
  const kept = words.filter((w, i) => i === 0 || w.toLowerCase() !== words[i - 1].toLowerCase());
  const title = kept.join(' ').toLowerCase();
  return title.charAt(0).toUpperCase() + title.slice(1);
};

const KIND_TITLE: Record<SourceCard['kind'], string> = { repo: 'GitHub repos', npm: 'npm packages', docs: 'Docs pages' };

/** The sources, one card per repo, package or docs page, grouped by kind. */
export const SourceList: React.FC<{ items: string[] }> = ({ items }) => {
  const cards = new Map<string, SourceCard>();
  for (const item of items) {
    const source = classify(item);
    if (!source) continue;
    const id = `${source.kind}:${source.key.toLowerCase()}`;
    const card = cards.get(id) ?? { key: source.key, kind: source.kind, links: [], missing: false };
    // One link once, however its URL is spelled ("%2F" or "/").
    if (!card.links.some((link) => decodeURIComponent(link.url) === decodeURIComponent(source.url))) {
      card.links.push({ label: source.label, url: source.url });
    }
    card.missing ||= source.missing;
    cards.set(id, card);
  }
  // Two files with one name in a card: each shows its folder too.
  for (const card of cards.values()) {
    const shared = card.links.filter((link) => card.links.filter((other) => other.label === link.label).length > 1);
    for (const link of shared) {
      const parts = new URL(link.url).pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && parts[parts.length - 1] === link.label) link.label = `${parts[parts.length - 2]}/${link.label}`;
    }
  }
  const groups = (['repo', 'npm', 'docs'] as const)
    .map((kind) => ({ kind, cards: [...cards.values()].filter((card) => card.kind === kind) }))
    .filter((group) => group.cards.length > 0);

  return (
    <div className="ar-sources">
      {groups.map((group) => (
        <section key={group.kind} aria-label={KIND_TITLE[group.kind]}>
          <h3>{KIND_TITLE[group.kind]} <span>{group.cards.length}</span></h3>
          <div className="ar-source-grid">
            {group.cards.map((card) => card.kind === 'docs' ? (
              <a
                key={card.key}
                href={card.links[0].url}
                {...OUTSIDE}
                className="ar-source ar-source-page"
                data-blok-testid="source-card"
                data-key={card.key}
                data-kind={card.kind}
              >
                <span className="ar-source-title">{pageTitle(card.links[0].url)}</span>
                <span className="ar-source-host">{new URL(card.links[0].url).host.replace(/^www\./, '')}</span>
                <span className="ar-source-arrow" aria-hidden="true">↗</span>
              </a>
            ) : (
              <div key={card.key} className="ar-source" data-blok-testid="source-card" data-key={card.key} data-kind={card.kind}>
                <span className="ar-source-key">{card.key}</span>
                <span className="ar-source-links">
                  {card.missing && <em>Not on npm</em>}
                  {card.links.map((link) => (
                    <a key={link.url} href={link.url} {...OUTSIDE}>{link.label}</a>
                  ))}
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};

const STEP_TOYS = ['yellow', 'pink', 'blue'] as const;

/** "**25** editors checked: …" lines as a row of number blocks, each as tall as its count. */
export const NumberSteps: React.FC<{ items: string[] }> = ({ items }) => {
  const steps = items.map((item) => {
    const [, value = '0', rest = ''] = /^\*\*(\d+)\*\*\s*(.*)$/.exec(item) ?? [];
    const [title, ...note] = rest.split(': ');
    return { value: Number(value), title, note: note.join(': ') };
  });
  const max = Math.max(...steps.map((s) => s.value), 1);
  return (
    <ol className="ar-steps">
      {steps.map((step, i) => (
        <li key={step.title} data-blok-testid="method-step" data-value={step.value}>
          <span className="ar-step-stage">
            <span className="ar-step-block" data-toy={STEP_TOYS[i % STEP_TOYS.length]} style={{ height: `${40 + (step.value / max) * 60}%` }}>
              <b>{step.value}</b>
            </span>
          </span>
          <span className="ar-step-title">{step.title.charAt(0).toUpperCase() + step.title.slice(1)}</span>
          {step.note && <span className="ar-step-note">{step.note}</span>}
        </li>
      ))}
    </ol>
  );
};

/** "4: typed blocks. 3: …" → the lead before the first level, and each level, highest first. */
const levelsOf = (text: string): { lead: string; levels: { points: number; text: string }[] } => {
  const first = text.search(/\b\d: /);
  const lead = first > 0 ? text.slice(0, first).trim().replace(/\.$/, '') : '';
  const levels = [...text.slice(Math.max(first, 0)).matchAll(/(\d): (.*?)(?=\s\d: |$)/g)].map((m) => {
    const body = m[2].trim().replace(/\.$/, '');
    // "npm" is a name and keeps its lower case.
    const text = body.startsWith('npm') ? body : body.charAt(0).toUpperCase() + body.slice(1);
    return { points: Number(m[1]), text };
  });
  return { lead, levels };
};

/** Each measure's short name, as the score lines in the article spell it. */

/** The 20 points in one strip, cut into the ten measures and tinted by group. */
/**
 * The scoring table as cards in its two groups. Each level of a measure lists the ranked
 * editors that scored it, so every rule shows on real editors.
 */
export const MeasureCards: React.FC<{ rows: string[][]; entries?: Entry[] }> = ({ rows, entries = [] }) => {
  const scores = entries.map((entry) => ({ entry, parts: scoreOf(entry)?.parts }));
  const cards = rows.map(([name, , how], i) => {
    const { lead, levels } = levelsOf(how ?? '');
    // A weighted measure has no levels to read its top from: it takes its own maximum.
    const max = levels.length > 0 ? Math.max(...levels.map((l) => l.points)) : MEASURES[i]?.max ?? 0;
    return { name, lead, levels, max, index: i, group: MEASURES[i]?.group ?? 0 };
  });
  return (
    <div className="ar-mx">
      {MEASURE_GROUPS.map((group, g) => {
        const inGroup = cards.filter((c) => c.group === g);
        const points = inGroup.reduce((sum, c) => sum + c.max, 0);
        return (
          <section key={group} className="ar-mgroup" data-group={g} data-blok-testid="measure-group" data-points={points}>
            <header className="ar-mgroup-head">
              <h3>{group}</h3>
              <span><b>{points}</b> points</span>
            </header>
            <div className="ar-measures">
              {inGroup.map((card, n) => (
                <section key={card.name} className="ar-measure" data-group={g} data-wide={(inGroup.length % 3 === 2 && n < 2) || undefined} data-many={card.max > 6 || undefined} data-blok-testid="measure-card" data-max={card.max}>
                  <header>
                    <h4>{card.name}</h4>
                    <span className="ar-measure-max" aria-label={`up to ${card.max} points`}>
                      {card.max > BAR_OVER ? <span className="ar-measure-bar" style={{ '--fill': '100%' } as React.CSSProperties} /> : Array.from({ length: card.max }, (_, k) => <i key={k} />)}
                    </span>
                  </header>
                  {card.lead && <p className="ar-measure-lead">{card.lead}</p>}
                  {card.levels.length === 0 && (
                    // A weighted measure has no fixed levels: each ranked editor with its points, most first.
                    <ol className="ar-measure-points">
                      {scores
                        .map((s) => ({ entry: s.entry, points: s.parts?.[card.index] ?? 0 }))
                        .sort((a, b) => b.points - a.points)
                        .map(({ entry, points }) => (
                          <li key={entry.name} data-blok-testid="measure-points" data-points={points}>
                            <a href={`#${entryId(entry)}`}>{entry.name}</a>
                            {card.max > BAR_OVER ? (
                              <span className="ar-measure-bar" data-blok-testid="measure-bar" aria-label={`${points} of ${card.max}`}
                                style={{ '--fill': `${(points / card.max) * 100}%` } as React.CSSProperties} />
                            ) : (
                              <span className="ar-pips" aria-label={`${points} of ${card.max}`}>
                                {Array.from({ length: card.max }, (_, k) => <i key={k} data-on={k < points} />)}
                              </span>
                            )}
                            <b>{points}</b>
                          </li>
                        ))}
                    </ol>
                  )}
                  <ul>
                    {card.levels.map((level) => {
                      const who = scores.filter((s) => s.parts?.[card.index] === level.points).map((s) => s.entry);
                      return (
                        <li key={level.points} data-blok-testid="measure-level" data-empty={who.length === 0 || undefined}>
                          <span className="ar-pips" aria-label={`${level.points} of ${card.max}`}>
                            {Array.from({ length: card.max }, (_, k) => <i key={k} data-on={k < level.points} />)}
                          </span>
                          <span className="ar-level-text">{level.text}</span>
                          {who.length > 0 && (
                            <span className="ar-level-who">
                              {who.map((entry) => <a key={entry.name} href={`#${entryId(entry)}`}>{entry.name}</a>)}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
};
