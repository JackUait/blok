import { rect } from './geometry';

/** What stands on a block's face: a line (l), a bead (dot) or a plate (fill). Marks that share an id move as one, about pivot. */
export interface Mark {
  l?: number[];
  dot?: number[];
  fill?: number[][];
  w?: number;
  c?: string;
  d?: number;
  z?: number;
  id?: string;
  pivot?: number[];
  /** Shown only on a face with eyes, or only on one without. */
  only?: 'bare' | 'eyes';
  m?: number;
}

export interface Shape {
  c?: string;
  pts: number[][];
  parts?: [number, number, number, number, number, string?][];
  eye: number[];
  eyez?: number;
  eyec?: string;
  bare?: number[];
  marks?: Mark[];
}

/** How a block handles. grip: how tightly it follows the hand. */
export interface Trait {
  density?: number;
  restitution?: number;
  friction?: number;
  frictionAir?: number;
  grip?: number;
}

/** The blocks of the box, in the lab's order: name, then the width and height of the plain piece used if a name has no shape. */
export const TOY_PIECES: [string, number, number][] = [
  ['Heading', 150, 62], ['Text', 104, 62], ['To-do', 118, 62], ['Table', 112, 84], ['Image', 92, 92], ['Code', 104, 62], ['Callout', 132, 62], ['Quote', 112, 62],
  ['Toggle', 120, 62], ['Columns', 130, 62], ['Database', 150, 84], ['Video', 108, 76], ['Tabs', 96, 62], ['File', 96, 62], ['Audio', 110, 62], ['Page', 100, 62],
];
/** The color of each plain piece, by the same order: a block color, or paper. */
export const TOY_FILLS = ['pink', 'paper', 'green', 'blue', 'orange', 'paper', 'pink', 'blue', 'green', 'paper', 'orange', 'pink', 'blue', 'pink', 'green', 'paper'];

const at = (x: number, y: number, w: number, h: number, r: number): number[][] => rect(w, h, r).map(([px, py, pr]) => [px + x, py + y, pr]);
const disc = (x: number, y: number, r: number, n = 28): number[][] => Array.from({ length: n }, (_, i) => [x + r * Math.cos((2 * Math.PI * i) / n), y + r * Math.sin((2 * Math.PI * i) / n), 0]);
export const PAPER = '#fbfaf6';
/* The tabs' panel and its open tab as one piece, so the tab runs into the panel with no seam. k: which of the three tabs is open. */
const tabSheet = (k: number): number[][] => { const x = [-29, 0, 29][k], l = x - 14, r = x + 14, o = [[-43, -26, 7], [43, -26, 7]]; if (k === 2) o.push([43, 25, 7]); else o.push([43, 9, 7], [r, 9, 5], [r, 25, 7]); if (k === 0) o.push([-43, 25, 7]); else o.push([l, 25, 7], [l, 9, 5], [-43, 9, 7]); return o; };
/* An opening quote mark as type draws it: a round drop with a tail that rises and leans right. */
const quoteMark = (x: number, y: number, k: number): number[][] => [[-8.5, 0], [-7.4, -4.2], [-4.2, -7.4], [0, -8.5], [4.2, -7.4], [7.4, -4.2], [8.5, 0], [7.4, 4.2], [4.4, 7.3], [1, 8.6], [-0.5, 11.5], [1.8, 15.5], [6, 19.5], [-1, 18.5], [-6, 14], [-8.3, 7]].map(([px, py]) => [x + px * k, y + py * k, 2.5]);
const oval = (x: number, y: number, rx: number, ry: number, n = 32): number[][] => Array.from({ length: n }, (_, i) => [x + rx * Math.cos((2 * Math.PI * i) / n), y + ry * Math.sin((2 * Math.PI * i) / n), 0]);
/* Each block carries one large sign that reads at a glance. c: its color. pts: the outline, counter-clockwise, each corner with its radius. parts: boxes that make the body when one outline cannot (x, y, w, h, corner, color). eye: where its eyes sit, eyez: how high. marks: what stands on its face, each with a color c and a height z: l is a line, dot a bead, fill a plate d thick. No line sits under the eyes, so nothing reads as a mouth. */
export const SHAPE: Record<string, Shape> = {
  /* A heading as it sits on a page: the bold H that marks it, and one heavy line of title, far thicker than any line of text. */
  Heading: { c: '#ffcc33', pts: rect(126, 80, 20), eye: [22, -17], marks: [
    { fill: at(-45, 0, 11, 42, 3), c: '#1f1f1d', d: 9, id: 'h', pivot: [-34, 0] }, { fill: at(-23, 0, 11, 42, 3), c: '#1f1f1d', d: 9, id: 'h' }, { fill: at(-34, 0, 14, 11, 2), c: '#1f1f1d', d: 9, id: 'h' },
    { l: [0, 9, 42, 9], w: 15, c: '#1f1f1d' },
    { l: [-2, -14, 30, -14], w: 7, c: '#b98a06', only: 'bare' }] },
  Text: { c: '#f6f4ee', pts: rect(118, 84, 19), eye: [26, -17], marks: [
    { l: [-42, 24, 42, 24], w: 10, c: '#8f8b80' }, { l: [-42, 4, 42, 4], w: 10, c: '#8f8b80' }, { l: [-42, -17, -16, -17], w: 10, c: '#8f8b80', only: 'eyes' }, { l: [-42, -17, 14, -17], w: 10, c: '#8f8b80', only: 'bare' },
    { l: [-3, -28, -3, -6], w: 6, c: '#2f7df6', id: 'caret', pivot: [-3, -17], only: 'eyes' }, { l: [27, -28, 27, -6], w: 6, c: '#2f7df6', id: 'caret', pivot: [27, -17], only: 'bare' }] },
  'To-do': { c: '#3ecf8e', pts: rect(88, 88, 20), eye: [0, -14], eyez: 3, marks: [
    { fill: at(0, 0, 64, 64, 13), c: PAPER, d: 6 },
    { l: [-16, 18, -4, 7, 24, 38], w: 13, c: '#0f8f56', z: 3, id: 'check', pivot: [-4, 7] }] },
  /* Everything stays on the flat of the face: a part that runs onto the rounded edge bends with it and looks loose. */
  /* A table: a header strip and a sheet of cells, ruled with thin lines. */
  Table: { c: '#22b8a7', pts: rect(120, 90, 18), eye: [0, -0.5], eyez: 3, marks: [
    { fill: at(0, 19, 84, 13, 5), c: '#0c6f66', d: 6 },
    { fill: at(0, -9, 84, 34, 7), c: PAPER, d: 6 },
    { l: [-14, 23, -14, 15], w: 2.6, c: '#22b8a7', z: 3 }, { l: [14, 23, 14, 15], w: 2.6, c: '#22b8a7', z: 3 },
    { l: [-39, -9, 39, -9], w: 2.6, c: '#22b8a7', z: 3 },
    { l: [-14, -11, -14, -23], w: 2.6, c: '#22b8a7', z: 3 }, { l: [14, -11, 14, -23], w: 2.6, c: '#22b8a7', z: 3 },
    { l: [-14, 5, -14, -7], w: 2.6, c: '#22b8a7', z: 3, only: 'bare' }, { l: [14, 5, 14, -7], w: 2.6, c: '#22b8a7', z: 3, only: 'bare' },
    { l: [-40.5, -24.5, -15.5, -24.5, -15.5, -10.5, -40.5, -10.5, -40.5, -24.5], w: 3.2, c: '#2f7df6', z: 3.2, id: 'sel', pivot: [-28, -17.5] }] },
  Image: { c: '#ff9d6c', pts: rect(108, 90, 19), eye: [-18, 22], marks: [
    { dot: [26, 14, 17], c: '#fff0a6', id: 'sun', pivot: [26, 14] },
    { fill: [[-48, -38, 4], [18, -38, 4], [-18, 6, 6]], c: '#7a4ddb', d: 10 },
    { fill: [[-8, -38, 4], [48, -38, 4], [22, -8, 6]], c: '#4b2fa8', d: 13 }] },
  Code: { c: '#34376e', pts: rect(126, 78, 19), eye: [0, 0], eyec: PAPER, marks: [
    { l: [7, 21, -7, -21], w: 11, c: '#e8e9f7', only: 'bare' },
    { l: [-32, 18, -50, 0, -32, -18], w: 12, c: '#7ee0b8', id: 'lt', pivot: [-41, 0] }, { l: [32, 18, 50, 0, 32, -18], w: 12, c: '#7ee0b8', id: 'gt', pivot: [41, 0] }] },
  /* A tinted box with an icon and words beside it. */
  Callout: { c: '#ffb55e', pts: rect(122, 78, 22), eye: [20, -14], marks: [
    { fill: [[-42, -8, 2], [-30, -8, 2], [-21, 5, 9], [-21, 23, 15], [-51, 23, 15], [-51, 5, 9]], c: '#ffe98a', d: 11, id: 'bang', pivot: [-36, 0] },
    { fill: oval(-42.5, 14, 2.6, 4.4), c: '#fffdf0', d: 3, z: 4.6, id: 'bang' },
    { fill: at(-36, -13.5, 14, 9, 3), c: '#8a5a12', d: 9, id: 'bang' }, { l: [-38, -21.5, -34, -21.5], w: 4.5, c: '#8a5a12', id: 'bang' },
    { l: [-8, 14, 42, 14], w: 9, c: '#c2610c' },
    { l: [-8, -6, 26, -6], w: 9, c: '#c2610c', only: 'bare' }] },
  /* The quote marks and the quoted words. */
  Quote: { c: '#cdbcff', pts: rect(120, 84, 20), eye: [20, -15], marks: [
    { fill: quoteMark(-25.5, 4, 1), c: '#5b3fd6', d: 10, id: 'q1', pivot: [-25.5, 4] },
    { fill: quoteMark(-4.5, 4, 1), c: '#5b3fd6', d: 10, id: 'q2', pivot: [-4.5, 4] },
    { l: [-30, -12, 30, -12], w: 8, c: '#7b62e0', only: 'bare' }, { l: [-30, -24, 6, -24], w: 8, c: '#7b62e0', only: 'bare' },
    { l: [-30, -12, -10, -12], w: 8, c: '#7b62e0', only: 'eyes' }, { l: [-30, -24, -14, -24], w: 8, c: '#7b62e0', only: 'eyes' }] },
  Toggle: { c: '#ff8fb8', pts: rect(126, 70, 18), eye: [22, -18], marks: [
    { fill: [[-49, -11, 3], [-21, 6, 3], [-49, 23, 3]], c: '#b5235f', d: 12, id: 'arrow', pivot: [-39.7, 6] },
    { l: [-9, 6, 43, 6], w: 10, c: '#d9588b' },
    { l: [-9, -13, 30, -13], w: 8, c: '#d9588b', id: 'more', pivot: [-13, -13], only: 'bare' }, { l: [-9, -13, 2, -13], w: 8, c: '#d9588b', id: 'more', pivot: [-13, -13], only: 'eyes' }] },
  Columns: { c: '#8d93b8', pts: rect(116, 88, 19), eye: [0, -10], eyez: 4, marks: [
    { fill: at(-27, 0, 44, 68, 10), c: '#ff7a59', d: 8, id: 'a', pivot: [0, 0] }, { fill: at(27, 0, 44, 68, 10), c: '#62b6ff', d: 8, id: 'b', pivot: [0, 0] },
    { l: [-38, 20, -16, 20], w: 8, c: PAPER, z: 4, id: 'a' }, { l: [16, 20, 38, 20], w: 8, c: PAPER, z: 4, id: 'b' }] },
  /* A list of records: a header, then rows, each with a colored tag and a name. */
  Database: { c: '#7c5cff', pts: rect(118, 94, 20), eye: [0, -27], eyez: 2.5, marks: [
    { fill: at(0, 0, 98, 76, 10), c: PAPER, d: 5 },
    { fill: at(0, 26, 84, 12, 5), c: '#7c5cff', d: 4, z: 2.5 },
    { l: [-36, 8, -24, 8], w: 10, c: '#ff7eb0', z: 2.5, id: 'r0', pivot: [0, 8] }, { l: [-10, 8, 36, 8], w: 7, c: '#b4b0a5', z: 2.5, id: 'r0' },
    { l: [-36, -9, -24, -9], w: 10, c: '#ffc83d', z: 2.5, id: 'r1', pivot: [0, -9] }, { l: [-10, -9, 24, -9], w: 7, c: '#b4b0a5', z: 2.5, id: 'r1' },
    { l: [-36, -26, -24, -26], w: 10, c: '#3ecf8e', z: 2.5, id: 'r2', pivot: [0, -26], only: 'bare' }, { l: [-10, -26, 30, -26], w: 7, c: '#b4b0a5', z: 2.5, id: 'r2', only: 'bare' }] },
  Video: { c: '#2b2d3a', pts: rect(130, 86, 18), eye: [-32, 0], eyez: 2, bare: [-24, 0], marks: [
    { fill: at(0, 0, 122, 50, 3), c: '#cfe4f2', d: 4, id: 'screen' },
    { fill: disc(24, 0, 20), c: PAPER, d: 8, z: 2, m: 1 },
    { fill: [[17, -11, 2], [36, 0, 2], [17, 11, 2]], c: '#1f1f1d', d: 4, z: 6, m: 1 },
    ...[-50, -30, -10, 10, 30, 50].flatMap((x): Mark[] => [{ fill: at(x, 34, 10, 8, 2), c: '#9a9db3', d: 4 }, { fill: at(x, -34, 10, 8, 2), c: '#9a9db3', d: 4 }])] },
  /* A file card: the document on the left, its name and size beside it. */
  File: { c: '#e9544f', pts: rect(124, 80, 20), eye: [22, -16], marks: [
    { fill: [[-48, -25, 5], [-16, -25, 5], [-16, 11, 3], [-29, 25, 3], [-48, 25, 5]], c: PAPER, d: 8, id: 'doc', pivot: [0, 0] },
    { fill: [[-29, 11, 2], [-16, 11, 2], [-29, 25, 2]], c: '#ffb3ad', d: 5, z: 3, id: 'doc' },
    { l: [-2, 12, 42, 12], w: 10, c: PAPER },
    { l: [-2, -7, 22, -7], w: 8, c: '#ffb3ad', only: 'bare' }] },
  /* A player: the round play button and the sound as bars. */
  Audio: { c: '#b6e34a', pts: rect(128, 80, 20), eye: [24, -20], marks: [
    { fill: disc(-36, 0, 18), c: '#1f1f1d', d: 9 },
    { fill: [[-42, -9, 2], [-26, 0, 2], [-42, 9, 2]], c: '#b6e34a', d: 4, z: 4.5 },
    ...[[-4, 12], [9, 28], [22, 18], [35, 36], [48, 14]].map(([x, h], k): Mark => ({ l: [x, -h / 2, x, h / 2], w: 8, c: '#1f1f1d', id: 'b' + k, pivot: [x, 0], only: 'bare' })),
    ...[[-4, 8], [9, 18], [22, 12], [35, 22], [48, 10]].map(([x, h], k): Mark => ({ l: [x, 16 - h / 2, x, 16 + h / 2], w: 8, c: '#1f1f1d', id: 'b' + k, pivot: [x, 16], only: 'eyes' }))] },
  /* A page: a sheet with a turned corner, its icon, its title and a few lines. */
  Page: { c: '#dfe7f5', pts: [[-43, -52, 17], [43, -52, 17], [43, 24, 14], [15, 52, 14], [-43, 52, 17]], eye: [0, -31], marks: [
    { fill: [[17, 22, 3], [39, 22, 3], [17, 46, 3]], c: '#9db8e8', d: 6 },
    { dot: [-17, 24, 12], c: '#ff7a59', id: 'icon', pivot: [-17, 24] },
    { l: [-27, -1, 24, -1], w: 11, c: '#3b4a6b' },
    { l: [-27, -18, 27, -18], w: 7, c: '#9aa9c7', only: 'bare' }, { l: [-27, -32, 8, -32], w: 7, c: '#9aa9c7', only: 'bare' }] },
  /* Tabs: a strip of three, the open one white and joined to the white panel under it. */
  Tabs: { c: '#d6409f', pts: rect(124, 90, 20), eye: [0, -9], eyez: 3.5, marks: [...[0, 1, 2].flatMap((k): Mark[] => [
    { fill: tabSheet(k), c: PAPER, d: 7, id: 'p' + k, pivot: [0, 0] }, { l: [[-29, 0, 29][k] - 6, 17, [-29, 0, 29][k] + 6, 17], w: 4.5, c: '#d6409f', z: 3.5, id: 'p' + k },
    { fill: at([-29, 0, 29][k], 18.5, 25, 13, 6), c: '#f4a6d6', d: 5, id: 'c' + k, pivot: [0, 0] }]),
    { l: [-32, -4, 26, -4], w: 7, c: '#cfcabd', z: 3.5, only: 'bare' }, { l: [-32, -17, 6, -17], w: 7, c: '#cfcabd', z: 3.5, only: 'bare' }] },
};
export const PHYS = { restitution: 0.12, friction: 0.55, frictionAir: 0.012 };
/* How each block handles. density: its weight. grip: how tightly it follows the hand (0.18 is plain). */
/* Weights stay within about 3 to 1. A far heavier block resting on a light one makes the column under it rock for many seconds. */
export const TRAIT: Record<string, Trait> = {
  Heading: { density: 0.0022, restitution: 0.02, grip: 0.07 },
  Text: { density: 0.0008, frictionAir: 0.05, grip: 0.3 },
  'To-do': { restitution: 0.4, grip: 0.26 },
  Table: { friction: 0.9, restitution: 0 },
  Image: { density: 0.0008, frictionAir: 0.025 },
  Code: { friction: 1, restitution: 0 },
  Callout: { restitution: 0.72 },
  Quote: { density: 0.0008, frictionAir: 0.04, grip: 0.12 },
  Toggle: { density: 0.002, frictionAir: 0.02, grip: 0.09 },
  Database: { density: 0.0022, restitution: 0, grip: 0.06 },
  Video: { friction: 0.12 },
  File: { density: 0.0015 },
  Audio: { restitution: 0.5, grip: 0.24 },
  Page: { density: 0.0008, frictionAir: 0.04, grip: 0.28 },
};
