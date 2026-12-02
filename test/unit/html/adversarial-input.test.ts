/**
 * Inputs built to make the parser slow or to overflow the call stack. The Go,
 * C# and Rust servers parse stored documents with this parser, so one crafted
 * document must not hang or crash them. parse5 8.1.1 is the oracle for the
 * output and the bar for the time.
 */
import * as parse5 from 'parse5';
import { describe, expect, it } from 'vitest';
import { NS, createElement, parse, parseFragment, serialize, type Element } from '../../../src/html';
import { fuzzHtml, treeConstructionInputs } from './corpus';

const SLOW = { timeout: 300_000 };

const attrs = (n: number, prefix = 'a'): string => Array.from({ length: n }, (_, i) => ` ${prefix}${i}=${i}`).join('');

const each = (n: number, build: (i: number) => string): string => Array.from({ length: n }, (_, i) => build(i)).join('');

interface Case {
  name: string;
  fragment?: boolean;
  build: (n: number) => string;
}

// The stack-of-open-elements searches, after parse5's stack-complexity test.
const deep = (tagName: string, n: number): string => `<${tagName}>`.repeat(4 * n);

const CASES: Case[] = [
  { name: 'nested div', build: (n) => '<div>'.repeat(n) },
  { name: 'nested template', build: (n) => '<template>'.repeat(n) },
  { name: 'nested template in a fragment', fragment: true, build: (n) => '<template>'.repeat(n) },
  { name: 'html tags with new attributes', build: (n) => each(n, (i) => `<html a${i}=${i}>`) },
  { name: 'body tags with new attributes', build: (n) => `<body>${each(n, (i) => `<body a${i}=${i}>`)}` },
  { name: 'html tags without attributes over many', build: (n) => `<html${attrs(n)}>${'<html>'.repeat(n)}` },
  { name: 'one tag with many attributes', build: (n) => `<p${attrs(n)}>` },
  { name: 'paragraph', build: (n) => deep('span', n) + '<div>'.repeat(n) },
  { name: 'paragraph behind a button', build: (n) => `<p><button>${deep('span', n)}${'<div>'.repeat(n)}` },
  { name: 'list item', build: (n) => deep('span', n) + '<li></li>'.repeat(n) },
  { name: 'list item behind a table cell', build: (n) => `<li><table><tr><td>${deep('div', n)}${'<li></li>'.repeat(n)}` },
  { name: 'description item', build: (n) => deep('span', n) + '<dd></dd>'.repeat(n) },
  { name: 'unknown end tag', build: (n) => deep('span', n) + '</foo>'.repeat(n) },
  { name: 'unknown end tag among unknown elements', build: (n) => deep('x-a', n) + '</x-b>'.repeat(n) },
  { name: 'end tag behind a table cell', build: (n) => `<x-a><table><tr><td>${deep('x-b', n)}${'</x-a>'.repeat(n)}` },
  { name: 'foreign end tag', build: (n) => `<svg>${deep('g', n)}${'</foo>'.repeat(n)}` },
  {
    name: 'foreign end tag behind an HTML element',
    build: (n) => `<svg><foo><foreignObject><div><svg>${deep('g', n)}${'</foo>'.repeat(n)}`,
  },
  { name: 'end tag behind an integration point', build: (n) => `<svg><foreignObject>${deep('span', n)}${'</foo>'.repeat(n)}` },
  {
    name: 'select reset behind an integration point',
    build: (n) => `<svg><foreignObject>${deep('span', n)}${'<select></select>'.repeat(n)}`,
  },
  { name: 'select reset', build: (n) => deep('span', n) + '<select></select>'.repeat(n) },
  { name: 'select template reset', build: (n) => `${deep('span', n)}<select>${'<template></template>'.repeat(n)}` },
  { name: 'table reset', build: (n) => deep('span', n) + '<table></table>'.repeat(n) },
  { name: 'tables, rows and cells', build: (n) => deep('span', n) + '<table><tr><td></table>'.repeat(n) },
  {
    name: 'table end tag in a select',
    build: (n) => `<table><caption><table><tr><td>${deep('div', n)}<select>${'</caption>'.repeat(n)}`,
  },
  { name: 'body end tag', build: (n) => deep('div', n) + '</body>x'.repeat(n) },
  { name: 'adoption agency', build: (n) => `<b>${'<span><div>'.repeat(2 * n)}${'</b>'.repeat(2 * n)}` },
  {
    name: 'adoption agency on alternating formatting elements',
    build: (n) => `<b>${'<span><div>'.repeat(n)}<i>${'<span><div>'.repeat(n)}${'</b></i>'.repeat(n)}`,
  },
  { name: 'a start tags over a deep a', build: (n) => `<a>${deep('div', n)}${'<a>'.repeat(n)}` },
  { name: 'reconstruction of closed elements', build: (n) => '<i a=1>'.repeat(4 * n) + '<p><i a=1>x</p>'.repeat(n) },
  // The list of active formatting elements.
  { name: 'formatting tags with distinct attributes', build: (n) => each(n, (i) => `<b a=${i}>`) },
  {
    name: 'formatting end tags behind a long list',
    build: (n) => each(n, (i) => `<i a=${i}>`) + each(n, (i) => `<b a=${i}>`) + '</i>'.repeat(n),
  },
  { name: 'evictions of buried duplicates', build: (n) => '<b>'.repeat(3) + each(n, (i) => `<i a=${i}>`) + '<b>'.repeat(n) },
  // Tree edits.
  { name: 'adoption agency moving many children', build: (n) => `<b><div>${'<i></i>'.repeat(n)}</b>` },
  { name: 'fragment with many top-level nodes', fragment: true, build: (n) => '<i></i>'.repeat(n) },
  { name: 'text fostered before a table', build: (n) => `${'<p></p>'.repeat(n)}<table>${'x<!---->'.repeat(n)}` },
  {
    name: 'annotation-xml with many attributes and children',
    build: (n) => `<math><annotation-xml${attrs(n)}>${'<mi></mi>'.repeat(n)}`,
  },
];

const run = (testCase: Case, html: string): string =>
  serialize(testCase.fragment === true ? parseFragment(html) : parse(html));

const oracle = (testCase: Case, html: string): string =>
  parse5.serialize(testCase.fragment === true ? parse5.parseFragment(html) : parse5.parse(html));

/** Best of five: the time of `times` runs over `html`. */
const best = (testCase: Case, html: string, times: number): number =>
  Math.min(
    ...Array.from({ length: 5 }, () => {
      const begin = performance.now();

      Array.from({ length: times }).forEach(() => run(testCase, html));

      return performance.now() - begin;
    })
  );

/** The smallest n (from 250, doubling) whose input takes at least 0.5 ms, so timer noise stays small next to it. */
const calibrate = (testCase: Case): number =>
  [250, 500, 1000, 2000, 4000].find((n) => best(testCase, testCase.build(n), 1) >= 0.5) ?? 8000;

describe('HTML parser on adversarial input', SLOW, () => {
  it.each(CASES)('matches parse5 on $name', (testCase) => {
    const html = testCase.build(2000);

    expect(run(testCase, html)).toBe(oracle(testCase, html));
  });

  // One run over 8n must cost about eight runs over n; a quadratic path costs
  // 8x more. Eight small runs against one large keeps the work, and the GC, alike.
  it.each(CASES)('stays linear on $name', (testCase) => {
    const n = calibrate(testCase);
    const small = testCase.build(n);
    const large = testCase.build(8 * n);
    const ratios = Array.from({ length: 3 }).reduce<number[]>((seen) => {
      if (seen.length > 0 && seen[seen.length - 1] < 24) {
        return seen;
      }

      return [...seen, (8 * best(testCase, large, 1)) / best(testCase, small, 8)];
    }, []);

    expect(ratios[ratios.length - 1], `n ${n}, ratios ${ratios.map((r) => r.toFixed(1)).join(', ')}`).toBeLessThan(24);
  });

  // The sizes the servers were measured hanging or crashing on.
  it.each([
    { name: '5,000 nested templates', html: '<template>'.repeat(5_000) },
    { name: '100,000 nested templates', html: '<template>'.repeat(100_000) },
    { name: '400 KB of nested divs', html: '<div>'.repeat(80_000) },
    { name: '8,000 html tags with new attributes', html: each(8_000, (i) => `<html a${i}=${i}>`) },
  ])('parses and serializes $name in well under a second', ({ html }) => {
    const begin = performance.now();
    const out = serialize(parse(html));

    expect(performance.now() - begin).toBeLessThan(1_000);
    expect(out).toBe(parse5.serialize(parse5.parse(html)));
  });
});

// Deep stacks take other code paths than shallow ones, so the oracle checks
// every corpus input again behind many open elements of several kinds.
const DEEP_PREFIXES = [
  '<span>'.repeat(70),
  '<div>'.repeat(70),
  `<table><tr><td>${'<span>'.repeat(70)}`,
  `<svg>${'<g>'.repeat(70)}`,
  `<b>${'<i a=1>'.repeat(70)}`,
];

const outcome = (render: () => string): string => {
  try {
    return render();
  } catch (error) {
    return `threw ${String(error)}`;
  }
};

// The context the sanitizer and the view readers parse in.
const ourDiv = parseFragment('<div></div>').childNodes[0] as Element;
const theirDiv = parse5.parseFragment('<div></div>').childNodes[0] as parse5.DefaultTreeAdapterTypes.Element;

describe('HTML parser behind a deep stack', SLOW, () => {
  const inputs = [...treeConstructionInputs(), ...Array.from({ length: 3_000 }, (_, seed) => fuzzHtml(seed))];

  it.each(DEEP_PREFIXES)('matches parse5 behind %s', (prefix) => {
    const mismatches = inputs
      .map((input) => prefix + input)
      .filter(
        (html) =>
          outcome(() => serialize(parse(html))) !== outcome(() => parse5.serialize(parse5.parse(html)))
          || outcome(() => serialize(parseFragment(html))) !== outcome(() => parse5.serialize(parse5.parseFragment(html)))
          || outcome(() => serialize(parseFragment(ourDiv, html)))
            !== outcome(() => parse5.serialize(parse5.parseFragment(theirDiv, html, {})))
      );

    expect(mismatches.slice(0, 5)).toEqual([]);
  });

  // parse5's own cases for the indexed stack.
  const deepOpen = '<x-p>'.repeat(64);
  const deepClose = '</x-p>'.repeat(64);

  it.each([
    '<a><b><big><em><strong><div>X</a>Y</div>Z',
    '<b><em><foo><foo><foo><aside></b></em>Y</aside>Z',
    '<u><i><bar><b><center></i></u>x</b>y',
    '<cite><b><cite><i><cite><i><cite><i><div>X</b>TEST',
    '<a href=a>aa<marquee>aa<a href=b>bb</marquee>aa',
    '<a><p><a>x',
    '<li><div><li>x',
    '<dd><div><dt>x',
    '<ul><li><ol></li>x',
    '<p><button></p>x',
    '<h1><div><h2>x</h1>y',
    '<x-a><span></x-a>x',
    '<table><b><tr><td>aaa</td></tr>bbb</table>ccc',
    '<table><tr><td><select><td>x',
    '<svg><g><foo></g>x',
    '<x-a><form><span></form></x-a>x',
  ])('parses %s behind a deep stack as behind a shallow one', (input) => {
    expect(serialize(parseFragment(deepOpen + input))).toBe(deepOpen + serialize(parseFragment(input)) + deepClose);
  });

  it.each([0, 64])('closes elements in a fragment context outside HTML, SVG and MathML behind %i elements', (depth) => {
    const context = createElement('c', NS.XML, []);
    const open = '<y>'.repeat(depth);

    expect(serialize(parseFragment(context, `${open}<x></x>after`))).toBe(`${open}<x></x>after${'</y>'.repeat(depth)}`);
  });
});
