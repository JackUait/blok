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
  });
});
