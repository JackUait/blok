// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mediaOriginsPort } from '../../../src/view/media-port';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const portFor = (origins: readonly unknown[]): NonNullable<ReturnType<typeof mediaOriginsPort>> => {
  const port = mediaOriginsPort(origins);

  if (port === undefined) {
    throw new Error('Expected a media port');
  }

  return port;
};

describe('mediaOriginsPort', () => {
  it('builds no port for no list or an empty one, so nothing is checked', () => {
    expect(mediaOriginsPort(undefined)).toBeUndefined();
    expect(mediaOriginsPort([])).toBeUndefined();
  });

  it.each([
    ['a bare string', 'https://cdn.example.com'],
    ['a number', 5],
    ['null', null],
    ['an object', { origin: 'https://cdn.example.com' }],
    ['a list with a non-string entry', ['https://cdn.example.com', 5]],
  ])('refuses every server URL when the option is %s, which it cannot read', (_label, origins) => {
    const port = mediaOriginsPort(origins);

    expect(port?.allows('https://cdn.example.com/a.png')).toBe(false);
    expect(port?.allows('/files/a.png')).toBe(true);
  });

  describe('allows', () => {
    const port = portFor(['https://cdn.example.com', 'http://img.example:8080']);

    it.each([
      ['https://cdn.example.com/a.png'],
      ['HTTPS://CDN.EXAMPLE.COM:443/a.png'],
      ['https://cdn.example.com:0443/a.png'],
      ['https://evil.example@cdn.example.com/a.png'],
      ['https://cdn.example.com\\@evil.example/a.png'],
      ['https://cdn.example.com?x=//evil.example'],
      [' https://cdn.example.com/a.png\n'],
      ['https://cdn.exa\tmple.com/a.png'],
      ['http://img.example:8080/b.png'],
      ['//cdn.example.com/a.png'],
    ])('lets %s load from a listed origin', (url) => {
      expect(port.allows(url)).toBe(true);
    });

    it.each([
      ['https://evil.example/x.png'],
      ['http://cdn.example.com/a.png'],
      ['https://cdn.example.com:8443/a.png'],
      ['http://img.example/b.png'],
      ['https://cdn.example.com.evil.example/a.png'],
      ['//evil.example/x.png'],
      ['\\\\evil.example\\x.png'],
      ['/\\evil.example/x.png'],
      [' \t//evil.example/x.png'],
      ['https:\\\\evil.example/x.png'],
      ['https:evil.example/x.png'],
      ['https://cdn.example.com@evil.example/x.png'],
      ['https://cdn.example.com:1@evil.example/x.png'],
      ['https://cdn%2Eexample.com/a.png'],
      ['https://cdn.exämple.com/a.png'],
      ['https://cdn.example.com./a.png'],
    ])('refuses %s', (url) => {
      expect(port.allows(url)).toBe(false);
    });

    it.each([
      [''],
      ['data:image/png;base64,AAAA'],
      ['blob:https://evil.example/1234'],
      ['/files/a.png'],
      ['a.png'],
      ['../a.png'],
    ])('does not ask about %j, which reaches no other server', (url) => {
      expect(port.allows(url)).toBe(true);
    });

    it('refuses a URL it cannot parse', () => {
      expect(port.allows('https://exa mple.com/x.png')).toBe(false);
      expect(port.allows('http://[/x.png')).toBe(false);
    });

    it('lets a scheme entry allow any host on that scheme only', () => {
      const https = portFor(['https:']);

      expect(https.allows('https://anything.example/x.png')).toBe(true);
      expect(https.allows('http://anything.example/x.png')).toBe(false);
    });

    it('refuses every server URL when no entry is valid', () => {
      const broken = portFor(['nope', 5]);

      expect(broken.allows('https://cdn.example.com/a.png')).toBe(false);
      expect(broken.allows('data:image/png;base64,AAAA')).toBe(true);
    });
  });

  it('needs no URL global, which goja, Jint and QuickJS lack', () => {
    vi.stubGlobal('URL', undefined);
    const port = portFor(['https://cdn.example.com']);

    expect(port.allows('https://cdn.example.com/a.png')).toBe(true);
    expect(port.allows('https://evil.example/x.png')).toBe(false);
  });

  describe('urlsInHtml', () => {
    const { urlsInHtml } = portFor(['https:']);

    it('lists what an HTML string would load, and not plain links', () => {
      const html = [
        '<img src="https://a.example/1.png" srcset="https://a.example/2.png 2x, https://a.example/3.png 600w">',
        '<video poster="https://a.example/p.jpg"><source src="https://a.example/v.mp4"></video>',
        '<span style="background: url(\'https://a.example/bg.png\')">x</span>',
        '<a href="https://link.example/page">link</a>',
        '<link rel="stylesheet" href="https://a.example/s.css">',
        '<object data="https://a.example/o.swf"></object>',
        '<table background="https://a.example/t.png"><tr><td>x</td></tr></table>',
        '<style>p { background: url(https://a.example/style.png) }</style>',
        '<picture><source srcset="https://a.example/pic.webp"></picture>',
      ].join('');

      expect(urlsInHtml(html).sort()).toEqual([
        'https://a.example/1.png',
        'https://a.example/2.png',
        'https://a.example/3.png',
        'https://a.example/bg.png',
        'https://a.example/o.swf',
        'https://a.example/p.jpg',
        'https://a.example/pic.webp',
        'https://a.example/s.css',
        'https://a.example/style.png',
        'https://a.example/t.png',
        'https://a.example/v.mp4',
      ]);
    });

    it('reads SVG image hrefs, with or without the xlink prefix', () => {
      const html = '<svg><image href="https://a.example/i.svg"></image><feImage xlink:href="https://a.example/f.svg"></feImage>'
        + '<a href="https://link.example/"></a></svg>';

      expect(urlsInHtml(html).sort()).toEqual(['https://a.example/f.svg', 'https://a.example/i.svg']);
    });

    it('reads inside template content too', () => {
      expect(urlsInHtml('<template><img src="https://a.example/t.png"></template>')).toEqual(['https://a.example/t.png']);
    });

    it('lists nothing for plain text', () => {
      expect(urlsInHtml('a < b and c > d')).toEqual([]);
    });

    describe('refuses HTML it cannot fully read', () => {
      const port = portFor(['https:']);
      const refused = (html: string): boolean => port.urlsInHtml(html).some(url => !port.allows(url));

      it.each([
        ['a CSS escape in a style attribute', '<span style="background: u\\72 l(https://evil.example/x.png)">x</span>'],
        ['an entity-encoded CSS escape', '<span style="background: u&#92;72 l(https://evil.example/x.png)">x</span>'],
        ['@import in a style element', '<style>@import "https://evil.example/s.css";</style>'],
        ['@IMPORT in upper case', '<style>@IMPORT "https://evil.example/s.css";</style>'],
        ['image-set in a style attribute', '<span style="background: image-set(\'https://evil.example/x.png\' 1x)">x</span>'],
        ['-webkit-image-set', '<span style="background: -webkit-image-set(\'https://evil.example/x.png\' 1x)">x</span>'],
        ['a url( the regex cannot read', '<span style="background: url(\'https://evil.example/a)b.png\')">x</span>'],
        ['URL( in upper case it cannot read', '<style>p { background: URL("x\'y") }</style>'],
        ['markup inside noscript', '<noscript><img src="https://evil.example/x.png"></noscript>'],
        ['markup inside noembed', '<noembed><img src="https://evil.example/x.png"></noembed>'],
        ['markup inside noframes', '<noframes><img src="https://evil.example/x.png"></noframes>'],
        ['markup inside xmp', '<xmp><img src="https://evil.example/x.png"></xmp>'],
        ['text inside iframe', '<iframe><img src="https://evil.example/x.png"></iframe>'],
        ['a srcset URL with a comma inside', '<img srcset="https://cdn.example.com,x@evil.example/p.png 1x">'],
        ['a srcset descriptor with an open bracket', '<img srcset="a.png (1x, https://evil.example/b.png 2x">'],
        ['a base href', '<base href="https://evil.example/"><img src="x.png">'],
        ['set animating href', '<svg><image><set attributeName="href" to="https://evil.example/x.png"></set></image></svg>'],
        ['animate animating xlink:href', '<svg><image><animate attributeName="xlink:href" values="a.png"></animate></image></svg>'],
        ['set animating src', '<svg><set attributeName=" SRC " to="x"></set></svg>'],
      ])('refuses %s', (_label, html) => {
        expect(refused(html)).toBe(true);
      });

      it.each([
        ['an iframe srcdoc', '<iframe srcdoc="<p>hi</p>"></iframe>'],
        ['a url( in an attribute it cannot read', '<svg><rect mask="url(https://cdn.example.com/a b"></rect></svg>'],
      ])('refuses %s', (_label, html) => {
        expect(refused(html)).toBe(true);
      });

      it.each([
        ['fill', '<svg><rect fill="url(https://evil.example/p.svg#g)"></rect></svg>'],
        ['filter in upper case', '<svg><path filter="URL(\'https://evil.example/f.svg#f\')"></path></svg>'],
        ['an entity-encoded url(', '<svg><rect clip-path="&#x75;rl(https://evil.example/c.svg#c)"></rect></svg>'],
        ['marker-start', '<svg><path marker-start="url(https://evil.example/m.svg#m)"></path></svg>'],
        ['cursor on any element', '<div cursor="url(https://evil.example/c.cur)">x</div>'],
      ])('checks the url( in %s', (_label, html) => {
        const strict = portFor(['https://cdn.example.com']);

        expect(strict.urlsInHtml(html).some(url => !strict.allows(url))).toBe(true);
      });

      it('lets a url( in an attribute point inside the page', () => {
        const strict = portFor(['https://cdn.example.com']);

        expect(strict.urlsInHtml('<svg><rect fill="url(#g)"></rect></svg>')).toEqual(['#g']);
        expect(strict.allows('#g')).toBe(true);
      });

      it.each([
        ['a url( in an animation value', '<svg><animate attributeName="fill" to="url(https://cdn.example.com/x.svg#a)"></animate></svg>'],
        ['a url( in animation values', '<svg><animate attributeName="fill" values="red;URL(#a)"></animate></svg>'],
        ['an animated filter', '<svg><animate attributeName="filter" to="none"></animate></svg>'],
        ['an animateColor on mask', '<svg><animateColor attributeName="mask" to="red"></animateColor></svg>'],
        ['a set with no attributeName', '<svg><set to="x"></set></svg>'],
      ])('refuses %s', (_label, html) => {
        expect(refused(html)).toBe(true);
      });

      it.each([
        ['a CSS escape in fill', '<svg><rect fill="u\\72l(https://evil.example/x.svg#a)"></rect></svg>'],
        ['an entity-encoded CSS escape in mask', '<svg><rect mask="&#92;75rl(https://evil.example/m.svg#m)"></rect></svg>'],
        ['a backslash in an img src', '<img src="https:\\\\evil.example/x.png">'],
        ['a backslash in an SVG image href', '<svg><image href="https://cdn.example.com\\@evil.example/x.png"></image></svg>'],
        ['a backslash in a poster', '<video poster="https:\\\\evil.example/p.jpg"></video>'],
        ['a CSS escape in an animation value', '<svg><animate attributeName="fill" to="\\75rl(https://evil.example/x)"></animate></svg>'],
        ['a fill animation to a function that is not a colour', '<svg><animate attributeName="fill" to="var(--x)"></animate></svg>'],
        ['a stroke animation to something that is not a colour', '<svg><animate attributeName="stroke" values="red;paint(x)"></animate></svg>'],
        ['a stop-color animation with a quote', '<svg><set attributeName="stop-color" to="\'red\'"></set></svg>'],
      ])('refuses %s', (_label, html) => {
        expect(refused(html)).toBe(true);
      });

      it.each([
        ['fill', 'stroke', 'filter', 'mask', 'clip-path', 'marker', 'marker-start', 'marker-mid', 'marker-end', 'cursor'],
      ].flat())('checks the url( in the %s attribute', (name) => {
        const strict = portFor(['https://cdn.example.com']);

        expect(strict.urlsInHtml(`<svg><rect ${name}="url(https://evil.example/x.svg#a)"></rect></svg>`)).toEqual(['https://evil.example/x.svg#a']);
      });

      it.each([
        ['a backslash in a link href', '<a href="https://x.example/a\\b">x</a>'],
        ['a url( in a link href', '<a href="https://x.example/?q=url(">x</a>'],
        ['a backslash in a title', '<span title="C:\\dir">x</span>'],
        ['a url( in a title', '<span title="see url(x)">x</span>'],
      ])('lets %s through: it loads nothing', (_label, html) => {
        const strict = portFor(['https://cdn.example.com']);

        expect(strict.urlsInHtml(html)).toEqual([]);
      });

      it('gets no NUL: the parser turns it into U+FFFD, as a browser does, so it hides no url(', () => {
        expect(urlsInHtml('<svg><rect filter="u\u0000rl(https://evil.example/f.svg#f)"></rect></svg>')).toEqual([]);
      });

      it('lets colour animations to plain colours through', () => {
        const html = [
          '<svg><animate attributeName="fill" values="#fff;red;currentColor;none;inherit;transparent"></animate>',
          '<animate attributeName="stroke" from="rgb(1, 2, 3)" to="rgba(1,2,3,0.5)"></animate>',
          '<animate attributeName="color" to="hsl(120deg 50% 50% / 0.5)"></animate>',
          '<set attributeName="flood-color" to="HSLA(10, 20%, 30%, .5)"></set>',
          '<set attributeName="lighting-color" to="#a0b1c2d3"></set></svg>',
        ].join('');

        expect(refused(html)).toBe(false);
      });

      it('lets safe animations through', () => {
        const html = [
          '<svg><animate attributeName="opacity" from="0" to="1"></animate>',
          '<animateTransform attributeName="transform" type="rotate" values="0;360"></animateTransform>',
          '<animate attributeName="fill" values="red;blue"></animate>',
          '<animateMotion path="M0,0 L10,10"></animateMotion></svg>',
        ].join('');

        expect(refused(html)).toBe(false);
      });

      it('reads the URLs an animation would set', () => {
        const strict = portFor(['https://cdn.example.com']);

        expect(strict.urlsInHtml('<svg><animate attributeName="x" from="https://evil.example/a" to="1" values="2;https://evil.example/b"></animate></svg>'))
          .toEqual(expect.arrayContaining(['https://evil.example/a', 'https://evil.example/b']));
      });

      it('reads a srcset the way a browser splits it', () => {
        expect(urlsInHtml('<img srcset="https://a.example/1.png 1x,https://a.example/2.png 2x, https://a.example/3.png,">').sort())
          .toEqual(['https://a.example/1.png', 'https://a.example/2.png', 'https://a.example/3.png']);
      });

      it('refuses a srcset with very many candidates, quickly and without running out of stack', () => {
        const started = Date.now();

        expect(refused(`<img srcset="${'a, '.repeat(100_000)}">`)).toBe(true);
        expect(Date.now() - started).toBeLessThan(1000);
      });

      it('reads a srcset of 64 candidates', () => {
        expect(urlsInHtml(`<img srcset="${'a.png 1x, '.repeat(64)}">`)).toHaveLength(64);
      });

      it('walks deeply nested HTML without running out of stack', () => {
        const deep = `${'<span>'.repeat(50_000)}<img src="https://evil.example/x.png">`;

        expect(port.urlsInHtml(deep)).toEqual(['https://evil.example/x.png']);
      });

      it('walks an element with very many children without running out of stack', () => {
        expect(port.urlsInHtml(`<div>${'<b></b>'.repeat(200_000)}<img src="https://a.example/x.png"></div>`)).toEqual(['https://a.example/x.png']);
      });

      it('reads CSS in linear time, so an agent cannot stall the check', () => {
        const started = Date.now();

        expect(refused(`<span style="background: url(${' '.repeat(4000)}">x</span>`)).toBe(true);
        expect(refused(`<style>${'url('.repeat(50_000)}</style>`)).toBe(true);
        expect(port.urlsInHtml(`<style>${'p { background: url( "a.png" ) } '.repeat(10_000)}</style>`)).toHaveLength(10_000);
        expect(Date.now() - started).toBeLessThan(1000);
      });

      it('refuses an SVG style with markup inside, quickly', () => {
        const started = Date.now();

        expect(refused(`<svg>${'<style>'.repeat(30_000)}x</svg>`)).toBe(true);
        expect(refused('<svg><style><a>p { color: red }</a></style></svg>')).toBe(true);
        expect(Date.now() - started).toBeLessThan(1000);
      });

      it('keeps base without href and empty raw-text elements', () => {
        expect(refused('<base target="_blank"><noscript> </noscript><iframe></iframe><span style="color: red">x</span>')).toBe(false);
      });
    });
  });
});
