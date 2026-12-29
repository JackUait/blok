/**
 * Brand marks for the providers in Blok's embed registry, shown wherever Blok
 * names an embed provider (the media Link field, the link paste menu, the
 * playground gallery). The drawings are data, in brand-marks-data.json. Path
 * data and colours come from Simple Icons 16.33.0
 * (https://simpleicons.org, CC0-1.0 data); the sources of the marks it lacks
 * are listed below. The marks are trademarks of their owners and appear only to
 * identify the service. Icons that carry their own licence
 * (PeerTube, CC-BY-SA-4.0) are left out; those providers, and any no source
 * covers, fall back to a letter tile or a link-type icon.
 *
 * Not Blok Line icons (brand geometry, brand colours), so they live here and
 * are exempt from no-inline-svg.test.ts. Loaded lazily (its own chunk); which
 * services have a mark is in brand-mark-services.ts, loaded eagerly.
 */
import marks from './brand-marks-data.json';

// `ink: true` marks are near-black and nearly grey: they are drawn in the
// current text colour so they stay visible on dark surfaces. Deep brand
// colours (Mixcloud or Kahoot purple) keep their colour.
// `evenodd: true` marks cut their holes by the even-odd rule.
//
// One-colour marks Simple Icons does not carry, taken from the icon each owner
// serves on its own site. datawrapper is its favicon.svg, scaled to 24. The
// rest are traced from the owner's raster icon, so they are close, not exact:
//   streamable      https://streamable.com (logo in the web app)
//   whimsical       https://whimsical.com (mark in the share card), tile in the favicon's purple
//   flourish        https://flourish.studio/favicon.ico
//   wakelet         https://wakelet.com/pwa/icon/manifest-icon-512.png
//   polleverywhere  https://www.polleverywhere.com/favicon.ico
//   infogram        https://infogram.com (app icon)
//   datawrapper     https://www.datawrapper.de/img/favicon.svg
//
// More one-colour marks Simple Icons does not carry, scaled to 24:
//   coub       https://coub.com/icon.svg
//   felt       https://felt.com/favicon.svg
//   vidio      Wikimedia Commons, File:Vidio logo.svg (the V)
//   kakaotv    Wikimedia Commons, File:KakaoTV logo.svg (the bubble)
//   smotrim    Wikimedia Commons, File:Смотрим логотип.svg
//   acast      traced from the icon on https://www.acast.com, close but not exact
//   bitchute   traced from https://www.bitchute.com/favicon.ico, close but not exact
//   kinescope  drawn after the icon on https://kinescope.io, close but not exact
const PATHS: Record<string, { d: string; hex: string; ink?: boolean; evenodd?: boolean }> = marks.paths;

// Full-colour marks Simple Icons does not carry, copied verbatim from their
// source. Shapes without a fill draw in the current text colour. Ids must
// start with `blok-brand-<slug>-` so two marks on a page never collide.
// Sources: gilbarbara/logos (https://github.com/gilbarbara/logos, CC0-1.0)
// for codepen, linkedin, tunein. The rest are the owners' own logo files,
// cleaned with svgo (no shape changes); pure black is drawn in currentColor,
// and genially's viewBox is trimmed to its circle:
//   rutube      https://rutube.ru/brand/
//   soop        https://corp.sooplive.co.kr/company.php?page=ci
//   buzzsprout  https://www.buzzsprout.com/press_kit
//   transistor  https://transistor.fm/brand/
//   tally       https://tally.so/help/press-kit
//   jotform     https://www.jotform.com/resources/
//   genially    https://view.genially.com/61024b383e8b170de8c97e06 (press kit)
//   desmos      https://www.desmos.com/apple-touch-icon.png (traced, close but not exact)
//   vidyard       https://www.vidyard.com (favicon.svg), its dark grey drawn in currentColor
//   yandexmusic   https://music.yandex.ru/favicon.svg
//   mentimeter    https://www.mentimeter.com (mark in the page header, colours from its stylesheet)
//   anghami       Wikimedia Commons, File:Anghami Icon.svg
//   boomplay      Wikimedia Commons, File:Boomplay Logo.svg, on a disc of its app icon's cyan
//   tencentvideo  Wikimedia Commons, File:WeTV logo.svg (the play mark)
//   youku, podbean, plunker  drawn after each owner's app icon, close but not exact
const ARTWORK: Record<string, { viewBox: string; body: string }> = marks.artwork;

/** The brand mark for a slug as an SVG string, or null when none is bundled. */
export function brandMarkSvg(slug: string): string | null {
  const art = ARTWORK[slug];
  if (art) {
    return `<svg viewBox="${art.viewBox}" width="14" height="14" fill="currentColor" focusable="false" data-brand="${slug}">${art.body}</svg>`;
  }
  const mark = PATHS[slug];
  if (!mark) return null;
  const fill = mark.ink ? 'currentColor' : `#${mark.hex}`;
  const rule = mark.evenodd ? ' fill-rule="evenodd"' : '';
  return `<svg viewBox="0 0 24 24" width="14" height="14" focusable="false" data-brand="${slug}"><path fill="${fill}"${rule} d="${mark.d}"/></svg>`;
}

export type BrandMarkTile = { tone: 'dark' | 'light'; color: string } | { tone: 'ink' };

// WCAG relative luminance of an RRGGBB colour.
const luminance = (hex: string): number => {
  const [r, g, b] = [0, 2, 4].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;

    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// Above this a white mark is lost on the brand colour (Snapchat yellow, Kick
// green). Spotify green (0.5) sits just under it and keeps its white mark.
const LIGHT_TILE_LUMINANCE = 0.55;

/**
 * How a one-colour mark shows as an app icon: a tile in the brand colour with
 * a white mark (`dark`) or a dark mark (`light`), or an ink tile for
 * near-black brands. Null for full-colour artwork and unknown slugs.
 */
export function brandMarkTile(slug: string): BrandMarkTile | null {
  const mark = Object.hasOwn(PATHS, slug) ? PATHS[slug] : undefined;

  if (!mark) return null;
  if (mark.ink) return { tone: 'ink' };

  return { tone: luminance(mark.hex) > LIGHT_TILE_LUMINANCE ? 'light' : 'dark', color: `#${mark.hex}` };
}

/** Every bundled slug, for the playground gallery. */
export const BRAND_MARK_SLUGS: readonly string[] = [...Object.keys(PATHS), ...Object.keys(ARTWORK)];
