import * as THREE from 'three';
import Matter from 'matter-js';
import { LINE, LOOPS, TANGLE, ZZZ } from '../../../../brand/character/drawing';
import { boxOf, centerOf, clamp, ease, h3, hullOf, outlineOf as roundedOutline, parsePath, rect, sized } from './geometry';
import { PAPER, PHYS, SHAPE, TRAIT } from './shapes';

/* What three.js asks of a canvas. The probe must ask the same, or the renderer gets a second, different context. */
const CONTEXT = { alpha: true, depth: true, stencil: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false };

/**
 * The toy box: Blok's 3D engine from the playground's mascots frame, with a physics pile of blocks on top.
 * Tuned by hand in the Docs Site Lab; the numbers are the lab's.
 * @returns the running scene, or null when the canvas has no WebGL
 */
export function createToyBox(box, canvas, cfg) {
  if (!canvas.getContext('webgl2', CONTEXT) && !canvas.getContext('webgl', CONTEXT)) return null;

  /* World: his body is 2 wide. One drawing unit is S. Body centre is the origin. */
  const S = 2 / 12.8;
  const EX = 2.1 * S, EY = 0.7 * S, RAD = 0.9 * S, HH = 1.7 * S;
  const CORNER = 3.6 * S;
  const DOODLE_BASE = (12.3 - 3.9) * S;
  const wx = (x) => (x - 10) * S;
  const wy = (y) => (12.3 - y) * S;

  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function mergeGeos(list) {
    const pos = [], nor = [], idx = [];
    let off = 0;
    list.forEach((g) => {
      pos.push(...g.attributes.position.array);
      nor.push(...g.attributes.normal.array);
      for (const k of g.index.array) idx.push(k + off);
      off += g.attributes.position.count;
      g.dispose();
    });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    out.setIndex(idx);
    return out;
  }

  const RADIAL = 8;
  /* A pen line as a wire. depth gives loops a front and a back, so the wire passes over itself. */
  function wireGeo(d, radius, depth) {
    const parts = parsePath(d).map((sub) => {
      const n = sub.pts.length;
      const v = sub.pts.map(([x, y], k) => new THREE.Vector3(wx(x), wy(y) - DOODLE_BASE, depth * Math.sin((k / (n - 1)) * Math.PI * 7)));
      let curve;
      if (sub.curved) curve = new THREE.CatmullRomCurve3(v);
      else { curve = new THREE.CurvePath(); for (let k = 0; k < n - 1; k++) curve.add(new THREE.LineCurve3(v[k], v[k + 1])); }
      return new THREE.TubeGeometry(curve, sub.curved ? n * 2 : (n - 1) * 4, radius, RADIAL, false);
    });
    const g = parts.length === 1 ? parts[0] : mergeGeos(parts);
    g.userData.segs = g.index.count / (RADIAL * 6);
    return g;
  }

  /* ---------- bodies ---------- */
  /* A rounded slab: corner r seen from the front, edge e toward the faces. */
  function slabGeo(d, r, e) {
    const seg = 44;
    const g = new THREE.BoxGeometry(2, 2, d, seg, seg, Math.max(8, Math.round(seg * d / 2)));
    const P = g.attributes.position, N = g.attributes.normal;
    const a = 1 - e, rho = Math.max(r - e, 0), hz = d / 2 - e, c = a - rho;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const qz = clamp(z, -hz, hz);
      const cx = clamp(x, -c, c), cy = clamp(y, -c, c);
      const vx = x - cx, vy = y - cy, l = Math.hypot(vx, vy);
      let qx = x, qy = y;
      if (l > rho) { qx = cx + (vx / l) * rho; qy = cy + (vy / l) * rho; }
      const dx = x - qx, dy = y - qy, dz = z - qz, L = Math.hypot(dx, dy, dz);
      P.setXYZ(i, qx + (dx / L) * e, qy + (dy / L) * e, qz + (dz / L) * e);
      N.setXYZ(i, dx / L, dy / L, dz / L);
    }
    return g;
  }
  const PILLOW_N = 4.5, PILLOW_Z = 0.6;
  function jn(x, y, z) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    const m = (a, b, t) => a + (b - a) * t;
    return m(m(m(h3(ix, iy, iz), h3(ix + 1, iy, iz), fx), m(h3(ix, iy + 1, iz), h3(ix + 1, iy + 1, iz), fx), fy),
      m(m(h3(ix, iy, iz + 1), h3(ix + 1, iy, iz + 1), fx), m(h3(ix, iy + 1, iz + 1), h3(ix + 1, iy + 1, iz + 1), fx), fy), fz);
  }
  /* Hand-shaped clay is never even: slow bumps over the whole body. */
  const lump = (x, y, z) => 0.05 * (jn(x * 1.4 + 7.3, y * 1.4 + 1.7, z * 1.4 + 4.1) - 0.5) + 0.02 * (jn(x * 3.6 + 2.2, y * 3.6 + 9.4, z * 3.6 + 5.8) - 0.5);
  function pillowAt(ux, uy, uz, lumps) {
    const n = PILLOW_N;
    const t = Math.pow(Math.pow(Math.abs(ux), n) + Math.pow(Math.abs(uy), n) + Math.pow(Math.abs(uz / PILLOW_Z), n), -1 / n);
    const x = ux * t, y = uy * t, z = uz * t;
    let nx = Math.sign(x) * Math.pow(Math.abs(x), n - 1), ny = Math.sign(y) * Math.pow(Math.abs(y), n - 1);
    let nz = (Math.sign(z) * Math.pow(Math.abs(z / PILLOW_Z), n - 1)) / PILLOW_Z;
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const d = lumps ? lump(x, y, z) : 0;
    return [x + nx * d, y + ny * d, z + nz * d, nx, ny, nz];
  }
  function pillowGeo(lumps, seg = 44) {
    const g = new THREE.BoxGeometry(2, 2, 2, seg, seg, seg);
    const P = g.attributes.position, N = g.attributes.normal, E = 0.012;
    const unit = (x, y, z) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
    for (let i = 0; i < P.count; i++) {
      const u = unit(P.getX(i), P.getY(i), P.getZ(i));
      const s0 = pillowAt(u[0], u[1], u[2], lumps);
      P.setXYZ(i, s0[0], s0[1], s0[2]);
      if (!lumps) { N.setXYZ(i, s0[3], s0[4], s0[5]); continue; }
      /* The bumps tilt the surface. Read the tilt off two near points, so the seams of the box agree. */
      const a = Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const t1 = unit(u[1] * a[2] - u[2] * a[1], u[2] * a[0] - u[0] * a[2], u[0] * a[1] - u[1] * a[0]);
      const t2 = [u[1] * t1[2] - u[2] * t1[1], u[2] * t1[0] - u[0] * t1[2], u[0] * t1[1] - u[1] * t1[0]];
      const s1 = pillowAt(...unit(u[0] + E * t1[0], u[1] + E * t1[1], u[2] + E * t1[2]), true);
      const s2 = pillowAt(...unit(u[0] + E * t2[0], u[1] + E * t2[1], u[2] + E * t2[2]), true);
      const ax = s1[0] - s0[0], ay = s1[1] - s0[1], az = s1[2] - s0[2], bx = s2[0] - s0[0], by = s2[1] - s0[1], bz = s2[2] - s0[2];
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const sgn = nx * s0[3] + ny * s0[4] + nz * s0[5] < 0 ? -1 : 1, l = Math.hypot(nx, ny, nz) * sgn;
      N.setXYZ(i, nx / l, ny / l, nz / l);
    }
    return g;
  }
  const WIRE_R = 0.1;
  function frameGeo() {
    const pts = [], c = 1 - CORNER;
    const corners = [[c, c, 0], [-c, c, 90], [-c, -c, 180], [c, -c, 270]];
    corners.forEach(([cx, cy, a0], k) => {
      for (let j = 0; j <= 10; j++) { const a = ((a0 + j * 9) * Math.PI) / 180; pts.push(new THREE.Vector3(cx + CORNER * Math.cos(a), cy + CORNER * Math.sin(a), 0)); }
      const [nx, ny, na] = corners[(k + 1) % 4];
      const a1 = ((a0 + 90) * Math.PI) / 180, b0 = (na * Math.PI) / 180;
      const from = [cx + CORNER * Math.cos(a1), cy + CORNER * Math.sin(a1)], to = [nx + CORNER * Math.cos(b0), ny + CORNER * Math.sin(b0)];
      for (let j = 1; j < 5; j++) pts.push(new THREE.Vector3(from[0] + ((to[0] - from[0]) * j) / 5, from[1] + ((to[1] - from[1]) * j) / 5, 0));
    });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 240, WIRE_R, 14, true);
  }

  const FORMS = {
    tile: { geo: () => slabGeo(0.8, CORNER, 0.2), front: () => 0.4 },
    cube: { geo: () => slabGeo(2, CORNER, CORNER), front: () => 1 },
    pillow: { geo: pillowGeo, front: (x, y, lumps) => { const z = PILLOW_Z * Math.pow(Math.max(1 - Math.pow(Math.abs(x), PILLOW_N) - Math.pow(Math.abs(y), PILLOW_N), 0), 1 / PILLOW_N); return z + (lumps ? lump(x, y, z) : 0); } },
    chip: { geo: () => slabGeo(0.34, CORNER, 0.11), front: () => 0.17 },
    board: { geo: () => slabGeo(0.24, CORNER, 0.012), front: () => 0.12 },
    wire: { geo: frameGeo, front: () => 0 },
  };

  /* ---------- eyes ---------- */
  function pillPts() {
    const pts = [], c = HH - RAD, n = 18;
    for (let i = 0; i <= n; i++) { const a = (Math.PI * i) / n; pts.push([RAD * Math.cos(a), c + RAD * Math.sin(a)]); }
    for (let i = 0; i <= n; i++) { const a = Math.PI + (Math.PI * i) / n; pts.push([RAD * Math.cos(a), -c + RAD * Math.sin(a)]); }
    return pts;
  }
  function wallGeo(pts, top, bottom) {
    const pos = [], idx = [], n = pts.length;
    pts.forEach(([x, y]) => { pos.push(x, y, top(x, y), x, y, bottom(x, y)); });
    for (let i = 0; i < n; i++) { const a = i * 2, b = ((i + 1) % n) * 2; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /* One hook for every clay part. It cuts his eyes out, and shades the marks hands leave: prints, thumb dents, a poke.
     uEye: look x, look y, eye height, 0 = no cut / 1 = front only / 2 = right through.
     uFx: prints, thumb dents, cheeks, dipped. uFx2: grain, light level of the print. uPoke: where, how deep. */
  const GL = (v) => v.toFixed(5);
  function clayHook(shader) {
    Object.assign(shader.uniforms, this.userData.u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj;\nvarying vec2 vUvC;\nuniform vec4 uPoke;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vObj = position; vUvC = uv;
        { vec3 dp = position - uPoke.xyz; transformed -= normalize(normal) * uPoke.w * exp(-dot(dp, dp) / 0.05); }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj;
        varying vec2 vUvC;
        uniform vec4 uEye, uFx, uFx2, uPoke;
        uniform vec3 uTint, uInkA, uInkB, uBoil, uColB;
        uniform float uMode, uFur, uTwist, uGlow, uDepth;
        uniform sampler2D uDecal;
        float h31(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float vn(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }
        float eyeSd(vec2 p, vec2 look, float k) {
          vec2 e = vec2(abs(p.x - look.x) - ${GL(EX)}, (p.y - ${GL(EY)} - look.y) / k);
          e.y = max(abs(e.y) - ${GL(HH - RAD)}, 0.0);
          return length(e) - ${GL(RAD)};
        }
        float clayH(vec3 p) {
          float fw = length(fwidth(p)), h = 0.0;
          h += uFx.x * 0.005 * (vn(p * 30.0 + uBoil) - 0.5) * clamp(1.0 - fw * 22.0, 0.0, 1.0);
          h += uFx.x * 0.0018 * sin((p.x * 0.7 + p.y) * 80.0 + vn(p * 2.3) * 14.0) * smoothstep(0.48, 0.7, vn(p * 1.9 + 3.1)) * clamp(1.0 - fw * 45.0, 0.0, 1.0);
          if (p.z > 0.0) h -= uFx.y * 0.05 * (1.0 - smoothstep(-0.03, 0.2, eyeSd(p.xy, vec2(0.0), 1.0)));
          if (uMode == 3.0) {
            float ku = (p.x + p.z * p.x * abs(p.x * p.x * p.x)) * 9.0, kv = (p.y + p.z * p.y * abs(p.y * p.y * p.y)) * 11.0;
            float kx = fract(ku) - 0.5;
            h += 0.024 * (1.0 - pow(abs(kx) * 2.0, 4.0)) * (0.5 + 0.5 * sin(6.2832 * (kv - abs(kx) * 1.5)));
          }
          if (uMode == 4.0) h += 0.016 * sin(6.2832 * (vUvC.x * uTwist + vUvC.y * 3.0));
          if (uMode == 7.0) h -= 0.004 * step(0.9, vn(vec3((p.x * 0.8 + p.y * 0.6) * 4.0, (p.y * 0.8 - p.x * 0.6) * 120.0, 2.0)));
          vec3 dp = p - uPoke.xyz;
          h -= uPoke.w * exp(-dot(dp, dp) / 0.05);
          return h;
        }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (uFur > 0.0 && vn(vObj * 80.0) * (0.55 + 0.45 * vn(vObj * 7.0)) < uFur) discard;
        if (uEye.w > 0.5 && uEye.z > 0.06 && (uEye.w > 1.5 || vObj.z > 0.0) && eyeSd(vObj.xy, uEye.xy, uEye.z) < 0.0) discard;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vObj.z > 0.0) {
          float ck = length(vec2(abs(vObj.x) - 0.63, vObj.y + 0.17));
          diffuseColor.rgb = mix(diffuseColor.rgb, uTint, uFx.z * 0.62 * (1.0 - smoothstep(0.05, 0.2, ck)));
        }
        float dipLine = -0.2 + 0.16 * (vn(vec3(vObj.x * 2.4, vObj.z * 2.4, 1.0)) - 0.5);
        float dipM = uFx.w * (1.0 - smoothstep(dipLine - 0.006, dipLine + 0.006, vObj.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, uTint, dipM);
        float visor = 0.0, decalA = 0.0;
        if (uMode == 2.0) diffuseColor.rgb = mix(uColB, diffuseColor.rgb, smoothstep(-0.8, 0.55, vObj.y));
        else if (uMode == 5.0) {
          float sideK = 1.0 - smoothstep(uDepth - 0.006, uDepth - 0.001, abs(vObj.z));
          float flute = abs(sin((vObj.x - vObj.y) * 36.0));
          diffuseColor.rgb = mix(diffuseColor.rgb * (0.93 + 0.12 * vn(vObj * vec3(70.0, 7.0, 1.0))), mix(vec3(0.3, 0.19, 0.1), vec3(0.6, 0.42, 0.25), flute), sideK);
        } else if (uMode == 6.0 && vObj.z > 0.0) {
          vec2 vq = abs(vObj.xy - vec2(0.0, 0.07)) - vec2(0.7, 0.46) + 0.3;
          visor = 1.0 - smoothstep(-0.008, 0.008, length(max(vq, 0.0)) + min(max(vq.x, vq.y), 0.0) - 0.3);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.01, 0.012, 0.018), visor);
        } else if (uMode == 7.0 && vObj.z > 0.0) {
          vec4 dc = texture2D(uDecal, vObj.xy * 0.5 + 0.5);
          decalA = dc.a; diffuseColor.rgb = mix(diffuseColor.rgb, dc.rgb, dc.a);
        }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uMode == 6.0 && vObj.z > 0.0 && uEye.z > 0.03) {
          float es = eyeSd(vObj.xy, uEye.xy, max(uEye.z, 0.03));
          totalEmissiveRadiance += vec3(0.2, 0.72, 1.0) * ((1.0 - smoothstep(-0.012, 0.012, es)) * 2.4 + visor * 0.45 * exp(-max(es, 0.0) * 15.0));
        }
        if (uMode == 8.0) totalEmissiveRadiance += vec3(0.4, 1.0, 0.48) * uGlow;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.1, dipM); roughnessFactor = mix(roughnessFactor, 0.05, visor); roughnessFactor = mix(roughnessFactor, 0.28, decalA);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float ch = clayH(vObj) * (1.0 - dipM * 0.8);
          vec2 dH = vec2(dFdx(ch), dFdy(ch));
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2));
        }`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        if (uFx2.x > 0.5) {
          float lum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
          vec2 cell = floor(gl_FragCoord.xy / 2.0);
          float gn = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
          gl_FragColor.rgb = gn < smoothstep(uFx2.y * 0.66, uFx2.y * 0.98, lum) ? uInkA : uInkB;
        }`);
  }

  const INK = '#1f1f1d';
  const COLORS = { yellow: '#ffcf33', pink: '#ff86b0', blue: '#6db3ff', paper: '#f4f1e9' };
  const MATS = {
    plastic: (c) => ({ color: c, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    clay: (c) => ({ color: c, roughness: 0.95 }),
    ceramic: (c) => ({ color: c, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.03 }),
    metal: (c) => ({ color: c, metalness: 1, roughness: 0.2 }),
    glass: (c) => ({ color: 0xffffff, transmission: 1, roughness: 0.07, thickness: 1.3, ior: 1.45, attenuationColor: c, attenuationDistance: 2.6 }),
  };

  /* ---------- the room ---------- */
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch (err) { renderer = null; }
  if (!renderer) return null;
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;

  function makeRoom(colored) {
    const room = new THREE.Scene();
    const lit = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(r, g, b), side: THREE.DoubleSide });
    const add = (w, h, m, p) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.set(...p); q.lookAt(0, 0, 0); room.add(q); };
    const wall = colored ? [0.42, 0.38, 0.4] : [0.5, 0.5, 0.5];
    room.add(new THREE.Mesh(new THREE.BoxGeometry(30, 30, 30), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...wall), side: THREE.BackSide })));
    if (colored) {
      add(14, 14, lit(2.0, 1.9, 1.8), [0, 12, 2]);
      add(8, 10, lit(4.2, 3.3, 2.3), [-11, 5, 7]);
      add(7, 12, lit(3.6, 1.1, 2.3), [12, 2, -2]);
      add(16, 6, lit(1.1, 0.7, 0.9), [0, -3, 13]);
      add(30, 30, lit(0.7, 0.45, 0.6), [0, -6, 0]);
    } else {
      add(14, 14, lit(2.4, 2.4, 2.4), [0, 12, 2]);
      add(8, 10, lit(3.4, 3.3, 3.2), [-11, 5, 7]);
      add(3, 12, lit(2.6, 2.7, 2.9), [12, 2, -3]);
      add(16, 5, lit(0.9, 0.9, 0.9), [0, -2, 13]);
      add(30, 30, lit(0.55, 0.54, 0.52), [0, -6, 0]);
    }
    const pm = new THREE.PMREMGenerator(renderer);
    const tex = pm.fromScene(room, 0.03).texture;
    pm.dispose();
    return tex;
  }
  const ROOM = { plain: makeRoom(false) };
  const toonSteps = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 196, 196, 196, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
  toonSteps.minFilter = toonSteps.magFilter = THREE.NearestFilter; toonSteps.needsUpdate = true;
  const caster = new THREE.Raycaster();

  /* ---------- state ---------- */
  const LOOKS = {
    hand: { lumps: 1, prints: 1, sockets: 1, coil: 1 },
    motion: { lumps: 1, prints: 1, sockets: 1, coil: 1, twos: 1 },
    dipped: { lumps: 1, sockets: 1, coil: 1, dip: 1 },
    inked: { toon: 1 },
    print: { grain: 1, sockets: 1 },
    smooth: {},
    disco: { facets: 1, tint: 1, bodyHex: '#f4f4fa', matName: 'Mirror tiles', params: { metalness: 1, roughness: 0.03, flatShading: true }, over: { eyes: 'raised' } },
    jelly: { jelly: 1, matName: 'Jelly', params: { color: 0xffffff, transmission: 1, roughness: 0.16, thickness: 1.3, ior: 1.36, attenuationDistance: 1.3 }, over: { eyes: 'raised' } },
    fur: { fur: 1, lumps: 1, matName: 'Fur', over: { eyes: 'raised' } },
    snoo: { bodyHex: '#ffffff', eyeHex: '#ff5a14', bg: '#ffcf33', matName: 'Smooth white', params: { roughness: 0.36, clearcoat: 0.35, clearcoatRoughness: 0.3 }, over: { eyes: 'raised' } },
    grad: { mode: 2, matName: 'Gloss with gradients', params: { roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 }, over: { eyes: 'raised' } },
    pearl: { tint: 1, bodyHex: '#f1ece6', matName: 'Pearl', params: { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.1, iridescence: 1, iridescenceIOR: 2.1, iridescenceThicknessRange: [260, 900] }, over: { eyes: 'raised' } },
    stickers: { mode: 7, matName: 'Scuffed plastic', params: { roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.3 }, over: { eyes: 'raised', color: 'blue' } },
    moods: { mode: 2, moods: 1, matName: 'Soft gloss', params: { roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.3 }, over: { eyes: 'raised' } },
    yarn: { mode: 4, coil: 1, matName: 'Yarn', params: { roughness: 1, sheen: 1, sheenRoughness: 0.5 }, over: { form: 'wire' } },
    knit: { mode: 3, lumps: 1, coil: 1, matName: 'Knitted wool', params: { roughness: 1, sheen: 1, sheenRoughness: 0.5 }, over: { eyes: 'raised' } },
    card: { mode: 5, matName: 'Cardboard', params: { roughness: 1 }, over: { form: 'board', eyes: 'cut' } },
    screen: { mode: 6, bodyHex: '#f4f5f7', matName: 'Gloss white, glass face', params: { roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05 }, over: { eyes: 'screen' } },
    glow: { mode: 8, glow: 1, coil: 1, bodyHex: '#dcebd0', matName: 'Glow vinyl', params: { roughness: 0.7 }, over: { eyes: 'pressed' } },
  };
  const USER = { eyes: 'raised', color: 'yellow' };
  /* Stickers for one look: flat shapes with a white edge, laid over his face by the shader. */
  const decal = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    g.lineJoin = 'round'; g.strokeStyle = '#ffffff'; g.lineWidth = 14;
    const put = (x, y, rot, fill, draw) => { g.save(); g.translate(x, y); g.rotate(rot); g.beginPath(); draw(); g.closePath(); g.stroke(); g.fillStyle = fill; g.fill(); g.restore(); };
    put(128, 118, -0.3, '#ff86b0', () => { for (let i = 0; i < 10; i++) { const r = i % 2 ? 22 : 50, a = (Math.PI * i) / 5 - Math.PI / 2; g.lineTo(r * Math.cos(a), r * Math.sin(a)); } });
    put(392, 120, 0.25, '#6db3ff', () => { g.moveTo(8, -52); g.lineTo(-30, 8); g.lineTo(-4, 8); g.lineTo(-12, 52); g.lineTo(30, -10); g.lineTo(4, -10); });
    put(396, 400, 0.2, '#58d595', () => { g.arc(0, 0, 42, 0, Math.PI * 2); });
    put(122, 404, -0.18, '#ff9447', () => { g.roundRect(-64, -26, 128, 52, 26); });
    g.save(); g.translate(122, 404); g.rotate(-0.18); g.fillStyle = '#ffffff'; for (let i = -2; i <= 2; i++) g.fillRect(i * 22 - 5, -12, 10, 24); g.restore();
    g.save(); g.translate(396, 400); g.rotate(0.2); g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, 16, 0, Math.PI * 2); g.fill(); g.restore();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const MOOD_COLOR = { rest: '#ffcf33', listening: '#6db3ff', thinking: '#ff86b0', writing: '#58d595', done: '#ff9447', asleep: '#9aa3c4' };
  const CFG = { form: 'pillow', mat: 'clay', eyes: 'raised', color: 'yellow', look: 'hand', fx: Object.assign({}, LOOKS.hand) };
  const MOOD = 'rest';
  let theme = { ink: INK, card: '#ffffff', dark: false };
  const mouse = { x: -1e5, y: -1e5 };

  const DOODLES = { loops: LOOPS, line: LINE, tangle: TANGLE, zzz: ZZZ };
  const MOOD_DOODLE = { rest: 'loops', listening: 'line', thinking: 'tangle', writing: 'loops', done: 'loops', asleep: 'zzz' };

  class Spring {
    constructor(v, w) { this.x = v; this.v = 0; this.w = w; }
    /* Critically damped: it arrives once and never passes its target. */
    to(target, dt) {
      if (RM) { this.x = target; return this.x; }
      const a = -2 * this.w * this.v - this.w * this.w * (this.x - target);
      this.v += a * dt; this.x += this.v * dt;
      return this.x;
    }
  }

  class Blok {
    constructor(canvas, opts = {}) {
      this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.opts = opts;
      this.visible = true; this.t = Math.random() * 10; this.nextBlink = 1.5 + Math.random() * 3; this.blink = 0;
      this.drag = { on: false, yaw: 0, pitch: 0, x: 0, y: 0 }; this.pressed = false;
      this.sp = { yaw: new Spring(0, 9), pitch: new Spring(0, 9), roll: new Spring(0, 7), lx: new Spring(0, 16), ly: new Spring(0, 16), open: new Spring(1, 26), tall: new Spring(1, 12), squash: new Spring(1, 22), poke: new Spring(0, 16), dTall: new Spring(1, 9), dLean: new Spring(0, 5) };
      this.pen = { key: 'loops', a: 0, b: 1, phase: 'hold', u: 0, t: 0 };
      this.moodAt = 0; this.acc = 0;
      this.build();
    }
    cfg() { const o = this.opts.over || {}, L = o.look ? LOOKS[o.look] : null, c = L ? Object.assign({}, CFG, { form: 'pillow', mat: 'clay' }, USER, L.over, o) : Object.assign({}, CFG, o); c.fx = Object.assign({}, L || CFG.fx, this.opts.add || {}); return c; }
    dispose() {
      if (!this.root) return;
      this.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      this.root = null;
    }
    build() {
      this.dispose();
      const cfg = this.cfg(), form = FORMS[cfg.form], wire = cfg.form === 'wire', fx = cfg.fx;
      this.fx = fx;
      const lumps = !!fx.lumps && cfg.form === 'pillow';
      const bodyHex = fx.bodyHex || (cfg.color === 'ink' ? theme.ink : COLORS[cfg.color]);
      /* On an ink body his eyes take the color behind him, as in the dark drawing. */
      const eyeHex = fx.eyeHex || (cfg.color === 'ink' && !fx.bodyHex ? theme.card : INK);
      const tintHex = cfg.color === 'pink' ? COLORS.yellow : '#ff7da6';
      const style = wire ? 'raised' : cfg.eyes;
      const srgb = (hex) => { const c = new THREE.Color(hex).convertLinearToSRGB(); return new THREE.Vector3(c.r, c.g, c.b); };
      const shade = new THREE.Color(bodyHex); { const h = {}; shade.getHSL(h); shade.setHSL((h.h + 0.94) % 1, Math.min(1, h.s * 1.1), h.l * 0.6); }
      const lum = (v) => 0.299 * v.x + 0.587 * v.y + 0.114 * v.z;
      this.uEye = { value: new THREE.Vector4(0, 0, 1, style === 'cut' ? 2 : style === 'pressed' ? 1 : 0) };
      this.u = {
        uEye: this.uEye,
        uFx: { value: new THREE.Vector4(fx.prints ? 1 : 0, fx.sockets ? 1 : 0, fx.cheeks ? 1 : 0, fx.dip ? 1 : 0) },
        uFx2: { value: new THREE.Vector4(fx.grain ? 1 : 0, lum(srgb(bodyHex)), 0, 0) },
        uTint: { value: new THREE.Color(tintHex) },
        uInkA: { value: srgb(bodyHex) }, uInkB: { value: srgb('#' + shade.getHexString()) },
        uBoil: { value: new THREE.Vector3() }, uPoke: { value: new THREE.Vector4(0, 0, 9, 0) },
        uMode: { value: fx.mode || 0 }, uColB: { value: shade.clone() }, uFur: { value: 0 }, uTwist: { value: 70 },
        uGlow: { value: fx.glow && theme.dark ? 0.5 : 0 }, uDepth: { value: 0.12 }, uDecal: { value: decal },
      };
      const hooked = (m, u) => { m.userData.u = u; m.onBeforeCompile = clayHook; return m; };
      const mat = (main) => {
        const color = new THREE.Color(bodyHex);
        const m = fx.toon ? new THREE.MeshToonMaterial({ color, gradientMap: toonSteps }) : new THREE.MeshPhysicalMaterial(Object.assign(MATS[cfg.mat](color), fx.params || {}));
        if (fx.jelly) m.attenuationColor = color;
        if (fx.glow && theme.dark) m.color.multiplyScalar(0.35);
        if (!main) return m;
        if (style !== 'raised') m.side = THREE.DoubleSide;
        return hooked(m, this.u);
      };
      const front = (x, y) => form.front(x, y, lumps);
      this.root = new THREE.Group();
      this.squash = new THREE.Group(); this.squash.position.y = -1; this.root.add(this.squash);
      this.rot = new THREE.Group(); this.rot.position.y = 1; this.squash.add(this.rot);

      const body = new THREE.Mesh(fx.facets ? pillowGeo(false, 15) : form.geo(lumps), mat(true));
      body.castShadow = true; this.rot.add(body); this.body = body;
      if (fx.toon) {
        const hull = new THREE.Mesh(form.geo(false), new THREE.MeshBasicMaterial({ color: theme.ink, side: THREE.BackSide }));
        hull.scale.set(1.035, 1.035, 1.06); this.rot.add(hull);
      }

      const eyeMat = new THREE.MeshPhysicalMaterial({ color: eyeHex, roughness: style === 'raised' ? 0.12 : 0.6, clearcoat: style === 'raised' ? 1 : 0, envMapIntensity: style === 'raised' ? 0.4 : 1, side: THREE.DoubleSide });
      if (fx.fur) {
        /* Fur is the body drawn again and again, each layer a little bigger and with more of it cut away. */
        body.material.color.multiplyScalar(0.55);
        for (let i = 1; i <= 16; i++) {
          const k = i / 17, c = new THREE.Color(bodyHex).multiplyScalar(0.6 + 0.5 * k);
          const sh = new THREE.Mesh(body.geometry, hooked(new THREE.MeshPhysicalMaterial({ color: c, roughness: 1 }), Object.assign({}, this.u, { uFur: { value: k }, uEye: { value: new THREE.Vector4(0, 0, 1, 0) } })));
          sh.scale.set(1 + i * 0.006, 1 + i * 0.006, 1 + i * 0.01); sh.position.y = -i * 0.0012; this.rot.add(sh);
        }
      }
      if (fx.jelly) {
        const pool = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20), mat(false));
        pool.scale.set(1.32, 0.07, 0.95); pool.position.y = -1; this.root.add(pool);
      }
      this.eyes = new THREE.Group(); this.rot.add(this.eyes);
      this.lids = []; this.joys = [];
      const pts = pillPts();
      [-1, 1].forEach((s) => {
        const cx = s * EX, z = front(cx, EY);
        const lid = new THREE.Group(); lid.position.set(cx, EY, 0); this.eyes.add(lid); this.lids.push(lid);
        const top = (x, y) => front(cx + x, EY + y);
        if (style === 'screen') { /* his eyes are lit pixels, drawn by the shader */ } else if (style === 'raised') {
          const bead = new THREE.Mesh(new THREE.CapsuleGeometry(RAD, 2 * (HH - RAD), 8, 24), eyeMat);
          bead.scale.z = wire ? 0.7 : 0.5; bead.position.z = z - (fx.sockets ? 0.03 : 0) + (fx.fur ? 0.07 : 0); bead.castShadow = wire; lid.add(bead);
        } else if (style === 'pressed') {
          const deep = 0.085;
          lid.add(new THREE.Mesh(wallGeo(pts, top, (x, y) => top(x, y) - deep), eyeMat));
          const bed = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), 1), eyeMat);
          bed.position.z = z - deep; lid.add(bed);
        } else {
          lid.add(new THREE.Mesh(wallGeo(pts, top, (x, y) => -top(x, y)), mat(false)));
        }
        const arc = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-1.25 * S, -0.55 * S, 0), new THREE.Vector3(0, 1.35 * S, 0), new THREE.Vector3(1.25 * S, -0.55 * S, 0));
        const joy = new THREE.Mesh(new THREE.TubeGeometry(arc, 24, 0.055, 10, false), style === 'screen' ? new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.2, 0.9, 1) }) : eyeMat);
        joy.position.set(cx, EY, z + (wire ? 0 : 0.01) - (fx.sockets ? 0.03 : 0) + (fx.fur ? 0.09 : 0)); joy.visible = false; this.eyes.add(joy); this.joys.push(joy);
      });

      this.doodle = new THREE.Group(); this.doodle.position.y = DOODLE_BASE; this.rot.add(this.doodle);
      /* A clay doodle is a rolled coil in a second color. Otherwise it is his ink line as a wire. */
      const dMat = fx.coil
        ? hooked(new THREE.MeshPhysicalMaterial({ color: fx.glow ? bodyHex : tintHex, roughness: 0.95, side: THREE.DoubleSide }), Object.assign({}, this.u, { uEye: { value: new THREE.Vector4(0, 0, 1, 0) }, uFx: { value: new THREE.Vector4(fx.prints ? 1 : 0, 0, 0, 0) }, uFx2: { value: new THREE.Vector4() }, uPoke: { value: new THREE.Vector4(0, 0, 9, 0) }, uMode: { value: fx.mode === 4 || fx.mode === 8 ? fx.mode : 0 }, uTwist: { value: 26 } }))
        : new THREE.MeshPhysicalMaterial({ color: fx.bg && this.opts.shadow !== false ? INK : theme.ink, roughness: 0.35, clearcoat: 0.4, side: THREE.DoubleSide });
      this.wires = {};
      Object.keys(DOODLES).forEach((k) => {
        const m = new THREE.Mesh(wireGeo(DOODLES[k], k === 'zzz' ? (fx.coil ? 0.032 : 0.026) : fx.coil ? 0.058 : 0.04, k === 'zzz' ? 0 : fx.coil ? 0.085 : 0.06), dMat);
        m.castShadow = true; m.visible = false; this.doodle.add(m); this.wires[k] = m;
      });
      this.glass = cfg.mat === 'glass' || !!fx.jelly;
      this.bg = fx.bg && this.opts.shadow !== false ? fx.bg : null;
      this.moodColor = fx.moods ? new THREE.Color(MOOD_COLOR[this.opts.mood || MOOD]) : null;
      if (this.moodColor) body.material.color.copy(this.moodColor);
    }
    step(dt) {
      const sp = this.sp, cfgMood = this.opts.mood || MOOD;
      if (!RM) this.t += dt;
      const t = this.t, since = t - this.moodAt;
      const r = this.canvas.getBoundingClientRect();
      let px = (mouse.x - (r.left + r.width / 2)) / Math.max(r.width, 260), py = (mouse.y - (r.top + r.height * 0.55)) / Math.max(r.width, 260);
      const pl = Math.hypot(px, py); if (pl > 1) { px /= pl; py /= pl; }
      if (mouse.x < -1e4) { px = 0; py = 0; }
      let lx = px, ly = py, open = 1, tall = 1, roll = 0, happy = false, dTall = 1, breath = 0.012, nod = 0;
      if (cfgMood === 'listening') { lx = px * 0.5 + 0.25; ly = py * 0.5 - 0.1; tall = 1.22; roll = -0.12; }
      else if (cfgMood === 'thinking') { lx = 0.55 * Math.sin(t * 0.9); ly = -0.75; roll = 0.09 * Math.sin(t * 1.3); }
      else if (cfgMood === 'writing') { const p = (t % 2.8) / 2.8, row = p < 0.5 ? 0 : 1, u = row ? (p - 0.5) * 2 : p * 2; lx = -0.8 + 1.6 * ease(u); ly = row ? 0.6 : 0.25; }
      else if (cfgMood === 'done') { lx = 0; ly = 0; happy = true; dTall = since < 0.9 ? 1.45 : 1.15; }
      else if (cfgMood === 'asleep') { lx = 0; ly = 0.3; open = 0.11; breath = 0.028; nod = 0.14; }
      if (RM && (cfgMood === 'thinking' || cfgMood === 'writing')) { lx = 0; }

      if (!RM && cfgMood !== 'asleep' && !happy) {
        this.nextBlink -= dt;
        if (this.nextBlink < 0) { this.blink = 0.11; this.nextBlink = 2.4 + Math.random() * 3.8; }
        if (this.blink > 0) { this.blink -= dt; open = 0.05; }
      }
      if (happy) open = 0;

      const yaw = sp.yaw.to(this.drag.on ? sp.yaw.x : lx * 0.5, dt);
      if (this.drag.on) { sp.yaw.x += this.drag.yaw; sp.yaw.v = 0; this.drag.yaw = 0; }
      const pitch = sp.pitch.to(this.drag.on ? this.drag.pitch : ly * 0.3 + nod, dt);
      const ox = sp.lx.to(this.drag.on ? 0 : lx, dt) * 0.075, oy = -sp.ly.to(this.drag.on ? 0 : ly, dt) * 0.06;
      const k = sp.open.to(open, dt) * sp.tall.to(tall, dt);
      const sq = sp.squash.to(this.pressed ? 0.965 : 1, dt);
      sp.poke.w = this.pressed ? 16 : 2.2; this.u.uPoke.value.w = Math.max(0, sp.poke.to(this.pressed ? 0.12 : 0, dt));
      const br = RM ? 0 : breath * Math.sin(t * (cfgMood === 'asleep' ? 1.1 : 1.7));

      this.rot.rotation.set(pitch, this.drag.on ? sp.yaw.x : yaw, sp.roll.to(roll, dt));
      this.squash.scale.set(1 + (1 - sq) * 0.6 - br * 0.5, sq + br, 1 + (1 - sq) * 0.6 - br * 0.5);
      this.eyes.position.set(ox, oy, 0);
      const shut = happy && k < 0.12;
      this.lids.forEach((l) => { l.scale.y = Math.max(k, 0.02); l.visible = !shut; });
      this.joys.forEach((j) => { j.visible = shut; });
      this.uEye.value.set(ox, oy, shut ? 0 : k, this.uEye.value.w);

      /* His doodle moves from his state: it leans the way he looks and stands tall when he is pleased. */
      if (this.moodColor) {
        this.moodColor.set(MOOD_COLOR[cfgMood]);
        const c = this.body.material.color; c.lerp(this.moodColor, RM || dt === 0 ? 1 : 1 - Math.exp(-dt * 4));
        this.u.uColB.value.copy(c).offsetHSL(-0.07, 0, -0.14);
      }
      this.doodle.scale.y = sp.dTall.to(this.pressed ? 0.5 : dTall, dt);
      this.doodle.rotation.z = sp.dLean.to(-lx * 0.14, dt);
      this.runPen(dt, cfgMood);
    }
    runPen(dt, mood) {
      const pen = this.pen, want = MOOD_DOODLE[mood];
      if (RM) { pen.key = want; pen.a = 0; pen.b = 1; pen.phase = 'hold'; }
      else if (want !== pen.key && pen.phase !== 'out') { pen.phase = 'out'; }
      const loop = mood === 'listening' || mood === 'thinking' || mood === 'writing';
      const writeFor = mood === 'writing' ? 1.05 : mood === 'thinking' ? 1.1 : 0.8;
      if (!RM) {
        if (pen.phase === 'out') {
          pen.a = Math.min(1, pen.a + dt / 0.26);
          if (pen.a >= Math.min(1, pen.b)) { pen.key = want; pen.a = 0; pen.b = 0; pen.u = 0; pen.phase = 'in'; }
        } else if (pen.phase === 'in') {
          pen.u = Math.min(1, pen.u + dt / writeFor); pen.b = ease(pen.u);
          if (pen.u >= 1) { pen.phase = 'hold'; pen.t = 0; }
        } else if (pen.phase === 'hold') {
          pen.t += dt;
          if (loop && pen.t > (mood === 'writing' ? 0.1 : 0.7)) { pen.phase = 'chase'; pen.u = 0; }
        } else if (pen.phase === 'chase') {
          pen.u = Math.min(1, pen.u + dt / (mood === 'writing' ? 0.25 : 0.55)); pen.a = ease(pen.u);
          if (pen.u >= 1) { pen.a = 0; pen.b = 0; pen.u = 0; pen.phase = 'in'; }
        }
      }
      Object.keys(this.wires).forEach((key) => {
        const m = this.wires[key];
        m.visible = key === pen.key && pen.b > pen.a;
        if (!m.visible) return;
        const segs = m.geometry.userData.segs, per = RADIAL * 6, from = Math.floor(pen.a * segs), to = Math.ceil(pen.b * segs);
        m.geometry.setDrawRange(from * per, Math.max(0, to - from) * per);
      });
    }
  }

  /* ---------- the toy box ---------- */
  theme = { ink: '#f1f0ec', card: '#222222', dark: true };
  const { Engine, Bodies, Body, Composite, Constraint, Sleeping, Events } = Matter;
  /* d: how deep a block is. e: how round its edge is. r: its corner. s: its size. taper: how much smaller its face is than its foot. puff: how far a sticker bulges. */
  const TBLOOK = {
    soft: { d: 44, e: 14, round: 1, s: 0.9, pitch: 0.09, taper: 0, dome: 2.6, puff: 3, mat: { roughness: 0.34, clearcoat: 0.5, clearcoatRoughness: 0.3 } },
    now: { d: 58, e: 11, round: 1, s: 1, pitch: 0.17, taper: 0, puff: 4.2, mat: { roughness: 0.36, clearcoat: 0.45, clearcoatRoughness: 0.3 } },
    /* crisp: lines on the face are flat pills with a fine bevel, and shadows are tight. */
    slim: { d: 28, e: 10, round: 1, s: 0.9, pitch: 0.14, taper: 0, dome: 1.8, puff: 3, crisp: true, mat: { roughness: 0.28, clearcoat: 0.75, clearcoatRoughness: 0.16 } },
    tiles: { d: 12, e: 5, round: 0.85, s: 0.9, pitch: 0.12, taper: 0, puff: 2, mat: { roughness: 0.5, clearcoat: 0.2, clearcoatRoughness: 0.4 } },
    pebbles: { d: 34, e: 15, round: 2.6, s: 0.88, pitch: 0.15, taper: 0, puff: 3.4, mat: { roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06 } },
    keys: { d: 36, e: 7, round: 0.85, s: 0.9, pitch: 0.2, taper: 0.16, puff: 2.2, mat: { roughness: 0.62, sheen: 0.4, sheenRoughness: 0.6 } },
  };
  const LK = TBLOOK[cfg.look] || TBLOOK.soft, SC = LK.s;
  const TW = box.clientWidth, TH = box.clientHeight, DEPTH = LK.d, EDGE = LK.e;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(TW, TH, false);
  const cv = canvas, off = new AbortController();
  const on = (target, type, fn, opts) => target.addEventListener(type, fn, Object.assign({ signal: off.signal }, opts));
  const sc = new THREE.Scene(); sc.environment = ROOM.plain;
  const FOV = 20, PITCH = LK.pitch;
  const cam = new THREE.PerspectiveCamera(FOV, TW / TH, 10, 20000);
  const far = TH / 2 / Math.tan((FOV * Math.PI) / 360);
  cam.position.set(0, far * Math.sin(PITCH), far * Math.cos(PITCH)); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const onPlane = (v, z) => { caster.setFromCamera(v, cam); const r = caster.ray; return r.origin.clone().addScaledVector(r.direction, (z - r.origin.z) / r.direction.z); };
  /* The walls stand where the front faces of the blocks meet the edge of the picture. */
  const cBL = onPlane(new THREE.Vector2(-1, -1), DEPTH / 2), cTL = onPlane(new THREE.Vector2(-1, 1), DEPTH / 2);
  const LEFT = Math.max(cBL.x, cTL.x) + 6, RIGHT = -LEFT, FLOOR = cBL.y + 6;

  const tbSun = new THREE.DirectionalLight(0xffffff, 0.9);
  tbSun.position.set(-0.3 * TW, 1.2 * TH, 1.5 * TH);
  tbSun.castShadow = true; tbSun.shadow.mapSize.set(2048, 2048);
  tbSun.shadow.radius = LK.crisp ? 2.5 : 5; tbSun.shadow.blurSamples = 12; tbSun.shadow.bias = -0.0004;
  Object.assign(tbSun.shadow.camera, { left: -TW, right: TW, top: TH, bottom: -TH, near: 10, far: 5 * TH });
  sc.add(tbSun);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(TW * 3, TH * 3), new THREE.ShadowMaterial({ opacity: 0.55 }));
  back.position.z = -DEPTH / 2 - 1; back.receiveShadow = true; sc.add(back);

  const outlineOf = (pts) => roundedOutline(pts, LK.round);
  /* The outline pulled out into a solid. Its edge is a quarter round, moved in along the outline's own normal so it is the same width all the way around. dome lifts the middle of the face, like Blok's. The outline must be seen whole from its middle. */
  function solidGeo(ring, d = DEPTH, e = EDGE, taper = LK.taper, dome = 0) {
    /* Long straight sides get extra points, or the dome would be flat panels with creases between them. */
    if (dome) ring = ring.flatMap((p, j) => { const q = ring[(j + 1) % ring.length], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 7); return Array.from({ length: n }, (_, i) => (i ? [p[0] + ((q[0] - p[0]) * i) / n, p[1] + ((q[1] - p[1]) * i) / n, Infinity] : p)); });
    const M = ring.length, K = 9, pos = [], idx = [];
    const nrm = ring.map((p, j) => { const a = ring[(j + M - 1) % M], b = ring[(j + 1) % M], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; });
    /* An edge rounder than the tightest corner would fold the surface over itself. */
    e = Math.max(0.5, Math.min(e, d / 2, ring.reduce((m, p) => Math.min(m, p[2] === undefined ? Infinity : p[2]), Infinity) * 0.96));
    const row = (inset, z) => { const f = 1 - taper * (z / d + 0.5); return ring.map((p, j) => [(p[0] - nrm[j][0] * inset) * f, (p[1] - nrm[j][1] * inset) * f, z]); };
    const rows = [];
    /* The dome starts level at the rim, or the face reads as a separate plate. */
    /* The dome is one smooth swell over the whole face. A swell that follows the outline leaves creases running in from the corners. */
    const base = row(e, d / 2), xs = base.map((q) => q[0]), ys = base.map((q) => q[1]);
    const x0 = (Math.min(...xs) + Math.max(...xs)) / 2, y0 = (Math.min(...ys) + Math.max(...ys)) / 2, hw = (Math.max(...xs) - Math.min(...xs)) / 2 || 1, hh = (Math.max(...ys) - Math.min(...ys)) / 2 || 1;
    const swell = (x, y) => Math.max(0, 1 - ((x - x0) / hw) ** 2) * Math.max(0, 1 - ((y - y0) / hh) ** 2);
    const lift = (q, u) => { const rim = swell(q[0], q[1]); const t = Math.max(0, (swell(q[0] * u, q[1] * u) - rim) / (1 - rim || 1)); return d / 2 + dome * t * t * (3 - 2 * t); };
    if (dome) [0.2, 0.4, 0.58, 0.74, 0.86, 0.95].forEach((u) => rows.push(base.map((q) => [q[0] * u, q[1] * u, lift(q, u)])));
    for (let k = 0; k <= K; k++) { const a = (k / K) * Math.PI / 2; rows.push(row(e * (1 - Math.sin(a)), d / 2 - e * (1 - Math.cos(a)))); }
    for (let k = K; k >= 0; k--) { const a = (k / K) * Math.PI / 2; rows.push(row(e * (1 - Math.sin(a)), -(d / 2 - e * (1 - Math.cos(a))))); }
    rows.forEach((r) => r.forEach((q) => pos.push(q[0], q[1], q[2])));
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < M; j++) { const a = i * M + j, b = (i + 1) * M + j, c = (i + 1) * M + ((j + 1) % M), q = i * M + ((j + 1) % M); idx.push(a, b, c, a, c, q); }
    const front = pos.length / 3; pos.push(0, 0, dome ? d / 2 + dome * swell(0, 0) : d / 2);
    const rear = front + 1; pos.push(0, 0, -d / 2);
    const last = (rows.length - 1) * M;
    /* A flat face is cut into triangles properly, so its outline may have notches. A domed one fans out from its middle. */
    if (dome) for (let j = 0; j < M; j++) idx.push(front, j, (j + 1) % M);
    else THREE.ShapeUtils.triangulateShape(rows[0].map((q) => new THREE.Vector2(q[0], q[1])), []).forEach(([a, b, c]) => { const turn = (rows[0][b][0] - rows[0][a][0]) * (rows[0][c][1] - rows[0][a][1]) - (rows[0][b][1] - rows[0][a][1]) * (rows[0][c][0] - rows[0][a][0]); if (turn > 0) idx.push(a, b, c); else idx.push(a, c, b); });
    for (let j = 0; j < M; j++) idx.push(rear, last + ((j + 1) % M), last + j);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  const labels = [];
  const markMats = {};
  const markMat = (hex) => markMats[hex] || (markMats[hex] = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.12 }));
  /* What stands on a face. A mark with an id can be moved later: it turns about its pivot. */
  /* bare: the face has no eyes. Marks flagged m move by shift to sit in the middle; a mark can also belong to one case only. */
  function relief(marks, bare, shift) {
    const grp = new THREE.Group(), ids = {};
    (marks || []).forEach((mk) => {
      if (mk.only && (mk.only === 'bare') !== !!bare) return;
      const [sx, sy] = bare && mk.m && shift ? shift : [0, 0];
      /* Marks with the same id move as one. A mark with an id has its own paint, so its color can change. */
      const mat = mk.id ? markMat(mk.c || PAPER).clone() : markMat(mk.c || PAPER), z = mk.z || 0;
      let host = grp; if (mk.id) { host = ids[mk.id]; if (!host) { host = ids[mk.id] = new THREE.Group(); host.userData.at = [(mk.pivot || [0, 0])[0] + sx, (mk.pivot || [0, 0])[1] + sy]; host.position.set(host.userData.at[0], host.userData.at[1], 0); grp.add(host); } }
      const [px, py] = mk.id ? host.userData.at : [0, 0];
      const add = (geo, x, y, flat) => { const m = new THREE.Mesh(geo, mat); m.position.set(x + sx - px, y + sy - py, z); m.scale.z = flat; m.castShadow = true; m.receiveShadow = true; host.add(m); return m; };
      if (mk.l && LK.crisp) { const w = mk.w || 9; for (let j = 0; j + 3 < mk.l.length; j += 2) { const [ax, ay, bx, by] = mk.l.slice(j, j + 4); add(solidGeo(outlineOf(rect(Math.hypot(bx - ax, by - ay) + w, w, w / 2)), w * 0.8, Math.min(1.5, w * 0.2), 0), (ax + bx) / 2, (ay + by) / 2, 1).rotation.z = Math.atan2(by - ay, bx - ax); } }
      else if (mk.l) { const r = (mk.w || 9) / 2; for (let j = 0; j + 3 < mk.l.length; j += 2) { const [ax, ay, bx, by] = mk.l.slice(j, j + 4); add(new THREE.CapsuleGeometry(r, Math.hypot(bx - ax, by - ay), 5, 12), (ax + bx) / 2, (ay + by) / 2, 0.75).rotation.z = Math.atan2(by - ay, bx - ax) - Math.PI / 2; } }
      if (mk.dot) add(new THREE.SphereGeometry(mk.dot[2], 24, 16), mk.dot[0], mk.dot[1], 0.6);
      if (mk.fill) { const ring = outlineOf(mk.fill), mid = centerOf(ring), d = mk.d || 9; add(solidGeo(sized(ring, 1, mid[0], mid[1]), d, Math.min(3.5, d * 0.45), 0), mid[0], mid[1], 1); }
    });
    grp.userData.ids = ids;
    return grp;
  }
  /* A piece with no shape of its own keeps its words: the eyes on the left, the words beside them. */
  function labelMesh(text, w, h) {
    const k = 3, c = document.createElement('canvas'); c.width = w * k; c.height = h * k;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const draw = () => {
      const g = c.getContext('2d'); g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
      g.fillStyle = '#1f1f1d'; g.textAlign = 'center'; g.textBaseline = 'middle';
      if ('letterSpacing' in g) g.letterSpacing = '-0.3px';
      const room = w - 66; g.font = `500 15px ${cfg.font}`; const wide = g.measureText(text).width; if (wide > room) g.font = `500 ${Math.max(10, 15 * room / wide)}px ${cfg.font}`;
      g.fillText(text, 56 + room / 2, h / 2 + 1); tex.needsUpdate = true;
    };
    draw(); labels.push(draw);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.42 }));
    m.receiveShadow = true;
    return m;
  }
  /* ---------- characters ---------- */
  /* s: eye size. gap: how far apart. round: 1 is Blok's tall eye, 0.5 a round bead. lid: how open at rest. tilt: brows in (+) or out (-). blink: seconds between blinks. follow: how much the eyes chase the pointer. bias: where they rest. */
  const CHAR0 = { s: 1, gap: 1, round: 1, lid: 1, tilt: 0, blink: 3.6, follow: 1, bias: [0, 0], kind: '' };
  const CHAR = {
    Heading: { s: 1.1, gap: 1, blink: 4.5, grab: 1.05, gtilt: 0.3 },
    Text: { s: 0.85, gap: 0.8, kind: 'read' },
    'To-do': { s: 1, round: 1.15, blink: 1.9, follow: 1.3 },
    Table: { s: 0.95, gap: 1.5, tilt: 0.22, lid: 0.8, blink: 5.5, grab: 0.7, gtilt: 0.25 },
    Image: { s: 1.05, round: 0.7, bias: [0, 0.5], follow: 0.35, blink: 5 },
    Code: { s: 0.9, gap: 0.85, lid: 0.5, tilt: 0.12, follow: 0.6 },
    Callout: { s: 1.2, round: 0.55, gap: 1.15, blink: 7, follow: 1.2, grab: 1.5, fly: 1.4 },
    Quote: { s: 0.95, kind: 'glance', blink: 2.8, shy: 1 },
    Toggle: { s: 0.95, lid: 0.42, tilt: -0.2, kind: 'doze', follow: 0.5, blink: 5 },
    Columns: { s: 0.95, gap: 2.45 },
    Database: { s: 1, gap: 1.2, lid: 0.6, blink: 6.5, follow: 0.5, grab: 0.6, fly: 0.5 },
    Video: { s: 1.15, round: 0.85, gap: 1.1, follow: 1.5, blink: 3 },
    Tabs: { s: 0.9, gap: 0.9, tilt: -0.14, bias: [0.5, 0.2], blink: 3.2 },
    File: { s: 0.95, blink: 4.2 },
    Audio: { s: 1, round: 0.8, blink: 2.4, follow: 1.25 },
    Page: { s: 0.9, gap: 0.9, blink: 3.8 },
  };
  const beadMat = new THREE.MeshPhysicalMaterial({ color: INK, roughness: 0.12, clearcoat: 1, envMapIntensity: 0.4 });
  const beadMats = {};
  function eyesFor(ch, hex) {
    const mat = hex ? beadMats[hex] || (beadMats[hex] = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.2, clearcoat: 1 })) : beadMat;
    const grp = new THREE.Group(), lids = [], r = 6.75 * 0.78 * ch.s, hh = Math.max(r, 12.75 * 0.78 * ch.s * ch.round);
    [-1, 1].forEach((side) => {
      const lid = new THREE.Group(); lid.position.x = side * 11 * ch.gap; lid.rotation.z = -side * ch.tilt;
      const bead = new THREE.Mesh(new THREE.CapsuleGeometry(r, 2 * (hh - r), 6, 16), mat); bead.scale.z = 0.5; lid.add(bead);
      grp.add(lid); lids.push(lid);
    });
    return { grp, lids };
  }
  document.fonts.ready.then(() => labels.forEach((d) => d()));

  const engine = Engine.create({ enableSleeping: true });
  engine.gravity.y = -1;
  /* More passes than the default, so a tall pile sits firm and does not sink into itself. */
  engine.positionIterations = 10; engine.velocityIterations = 8;
  const wall = (x, y, w, h) => Bodies.rectangle(x, y, w, h, { isStatic: true });
  /* The side walls hold the pile but let a thrown block through. There is no ceiling: a block thrown up falls back. The floor runs far past the picture, so a block that leaves comes to rest out of sight. */
  const SIDE = 2, TOP = cTL.y, FAST = 9;
  const side = (x) => Bodies.rectangle(x, 1200, 200, TH + 3200, { isStatic: true, collisionFilter: { category: SIDE } });
  Composite.add(engine.world, [wall(0, FLOOR - 100, TW + 6000, 200), side(LEFT - 100), side(RIGHT + 100)]);
  const meshes = [], pieces = [];
  const tilt = (i, n) => (h3(i + 1.3, n, 2.7) - 0.5) * 0.14;
  /* The models are larger than plain blocks were, so they are scaled down to keep the pile under the caption. */
  const PS = SC * 0.82;
  /* The blocks drop in a new order every time. */
  const turnOf = cfg.pieces.map((_, i) => i);
  for (let i = turnOf.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [turnOf[i], turnOf[j]] = [turnOf[j], turnOf[i]]; }
  cfg.pieces.forEach(([label, w0, h0, fill0], i) => {
    const known = SHAPE[label], spec = known || { pts: rect(w0, h0, 20), eye: [30 - w0 / 2, 0] };
    /* A block is soft. Where it is hit, its surface caves in around that point and eases back. hit: the point, in the solid's own space. push: the way in. amt: how deep, in px. */
    const paint = (hex) => {
      const m = new THREE.MeshPhysicalMaterial(Object.assign({ color: hex }, LK.mat)), u = { uHit: { value: new THREE.Vector2() }, uPush: { value: new THREE.Vector2(0, 1) }, uAmt: { value: 0 } };
      m.userData.dent = u;
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, u);
        sh.vertexShader = 'uniform vec2 uHit; uniform vec2 uPush; uniform float uAmt;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec2 away = transformed.xy - uHit; transformed.xy += uPush * uAmt * exp(-dot(away, away) / 1100.0); }');
      };
      return m;
    };
    const solid = (ring, hex) => { const m = new THREE.Mesh(solidGeo(ring, DEPTH, EDGE, LK.taper, LK.dome || 0), paint(hex)); m.castShadow = true; m.receiveShadow = true; return m; };
    /* Upright blocks cannot roll into gaps, so they are dropped in four lanes to keep the pile low. */
    const slot = turnOf[i], x0 = cfg.upright ? LEFT + (RIGHT - LEFT) * [0.14, 0.62, 0.38, 0.86][slot % 4] + ((slot * 37) % 9 - 4) : LEFT + 80 + ((slot * 97) % (RIGHT - LEFT - 160)), y0 = TH / 2 + 90 + slot * 130, turn = 0;
    const trait = TRAIT[label] || {}, phys = Object.assign({}, PHYS, trait); delete phys.grip; delete phys.density;
    let mesh, body, mid = [0, 0], hit = [];
    if (spec.parts) {
      body = Body.create(Object.assign({ parts: spec.parts.map(([cx, cy, w, h]) => Bodies.rectangle(x0 + cx * PS, y0 + cy * PS, w * PS, h * PS)) }, phys));
      /* A body made of boxes turns about its center of mass, so the boxes are placed about that point. */
      mid = [body.position.x - x0, body.position.y - y0]; mesh = new THREE.Group();
      hit = spec.parts.map(([cx, cy, w, h, r, hex]) => { const m = solid(sized(outlineOf(rect(w, h, r)), PS), hex || spec.c); m.position.set(cx * PS - mid[0], cy * PS - mid[1], 0); m.userData.y0 = m.position.y; mesh.add(m); return m; });
      Body.setAngle(body, turn);
    } else {
      const raw = sized(outlineOf(spec.pts), PS), hull = hullOf(raw);
      /* The physics turns a body about the middle of its hull, so the solid is built about the same point. */
      mid = centerOf(hull); mesh = solid(sized(raw, 1, mid[0], mid[1]), spec.c || fill0); hit = [mesh];
      body = Bodies.fromVertices(x0, y0, [hull.map(([x, y]) => ({ x: x - mid[0], y: y - mid[1] }))], Object.assign({ angle: turn }, phys));
    }
    if (trait.density) Body.setDensity(body, trait.density);
    mesh.rotation.order = 'ZXY';
    const fs = PS * (1 - LK.taper), face = known ? relief(spec.marks, !cfg.eyes, spec.bare) : labelMesh(label, w0, h0);
    face.scale.set(fs, fs, 1); face.position.set(-mid[0] * (1 - LK.taper), -mid[1] * (1 - LK.taper), DEPTH / 2 + 0.5 + (LK.dome || 0) * 0.6); mesh.add(face);
    sc.add(mesh); meshes.push(...hit);
    const ch = Object.assign({}, CHAR0, CHAR[label]), ey = eyesFor(ch, spec.eyec); ey.grp.visible = !!cfg.eyes; face.add(ey.grp);
    /* A floaty block falls at the plain speed on its way in, or the wait for it would be long. */
    if (trait.frictionAir) body.frictionAir = PHYS.frictionAir;
    body.plugin.p = null;
    /* On the way in every block stays upright: it cannot turn until the pile has been built. */
    const inertia0 = body.inertia; Body.setInertia(body, Infinity);
    const p = { inertia0, locked: true, dent: 0, sqn: Math.PI / 2, cool: 0, right: !!cfg.upright, squash: 0, air: trait.frictionAir, label, hit, grip: trait.grip || 0.18, grabs: 0, wob: 0, ps: 0, mesh, body, rx: tilt(i, 1), ry: tilt(i, 2), sx: new Spring(0, 9), sy: new Spring(0, 9), i, eye: { ch, grp: ey.grp, lids: ey.lids, at: spec.eye, z: spec.eyez || 0, ids: face.userData.ids || {}, turn: 0, open: new Spring(ch.lid, 26), lx: new Spring(0, 14), ly: new Spring(0, 14), next: 1 + Math.random() * 3, blink: 0, rest: 0, g: [0, 0], gT: 1 + Math.random() * 3 } };
    hit.forEach((m) => { m.userData.p = p; }); body.plugin.p = p; pieces.push(p);
  });
  /* Blok: he never turns over. His doodle is solid too, so thrown blocks bounce off it, not through it. */
  const meRect = { left: 0, top: 0, width: 96, height: 96 };
  const me = new Blok({ getContext: () => null, getBoundingClientRect: () => meRect }, { drag: false, shadow: false, over: { look: 'stickers', color: 'blue', eyes: 'raised' } });
  me.root.scale.setScalar(48 * SC); sc.add(me.root);
  /* One drawing unit is S in the world and the world is scaled by 48 * SC. The box is the resting loops; pad covers the pen's width. */
  const meCore = Bodies.rectangle(0, 0, 96 * SC, 96 * SC, { chamfer: { radius: 30 * SC } });
  const dd = boxOf(LOOPS, 0.4), DU = S * 48 * SC;
  const meDoodle = Bodies.rectangle((dd.cx - 10) * DU, (12.3 - dd.cy) * DU, dd.w * DU, dd.h * DU);
  const meBody = Body.create(Object.assign({ parts: [meCore, meDoodle] }, PHYS));
  Body.setInertia(meBody, Infinity);
  /* Blok waits until every block has landed, so he always ends up on top. He waits above all of them, or they would land on him. */
  Body.setPosition(meBody, { x: 0, y: TH / 2 + 400 + cfg.pieces.length * 130 }); Body.setStatic(meBody, true);
  let meIn = false;
  const meP = { mesh: me.body, body: meBody, me: true };
  me.body.userData.p = meP; meshes.push(me.body);
  Composite.add(engine.world, pieces.map((p) => p.body).concat(meBody));

  const ndc = (e) => { const r = cv.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); };
  const pick = (e) => { caster.setFromCamera(ndc(e), cam); return caster.intersectObjects(meshes, false)[0] || null; };
  let hold = null, held = null, planeZ = 0;
  on(cv, 'pointerdown', (e) => {
    const hit = pick(e); if (!hit) return;
    held = hit.object.userData.p; planeZ = hit.point.z; held.grabs = (held.grabs || 0) + 1;
    cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing';
    Sleeping.set(held.body, false);
    hold = Constraint.create({ pointA: { x: hit.point.x, y: hit.point.y }, bodyB: held.body, pointB: { x: hit.point.x - held.body.position.x, y: hit.point.y - held.body.position.y }, stiffness: held.grip || 0.18, damping: 0.12, length: 0 });
    Composite.add(engine.world, hold);
    if (held.me) { const q = me.body.worldToLocal(hit.point.clone()); me.u.uPoke.value.set(q.x, q.y, q.z, 0); me.sp.poke.x = 0; me.sp.poke.v = 0; me.pressed = true; }
    e.preventDefault();
  });
  on(cv, 'pointermove', (e) => {
    if (hold) { const pt = onPlane(ndc(e), planeZ); hold.pointA = { x: pt.x, y: pt.y }; Sleeping.set(held.body, false); }
    else cv.style.cursor = pick(e) ? 'grab' : '';
  });
  const drop = () => { if (hold) { Composite.remove(engine.world, hold); hold = null; held = null; me.pressed = false; cv.style.cursor = ''; } };
  on(cv, 'pointerup', drop); on(cv, 'pointercancel', drop);
  on(window, 'pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });

  let seen = true, dead = false, frame = 0, last = performance.now();
  /* The opening waits for a run of frames that came in on time: started during a freeze, it looks broken. It does not wait for the page to finish loading, or one slow file keeps the tile empty for seconds. */
  let go = false, steady = 0;
  const born = performance.now();
  renderer.compile(sc, cam);
  /* Several notices can arrive in one call; only the last one is the current state. Reading the first left the scene paused for good after a reload that restores the scroll. */
  const watch = new IntersectionObserver((es) => { seen = es[es.length - 1].isIntersecting; wake(); });
  watch.observe(box);
  const destroy = () => {
    if (dead) return; dead = true;
    cancelAnimationFrame(frame); off.abort(); watch.disconnect();
    sc.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    ROOM.plain.dispose(); decal.dispose(); toonSteps.dispose();
    /* The canvas belongs to the page and is not reused: a lost context cannot be taken again. */
    renderer.dispose(); renderer.forceContextLoss();
  };
  const v3 = new THREE.Vector3(), ptr = new THREE.Vector2();
  const movers = pieces.concat(meP);
  /* A knock dents each block at the very spot where it was struck, and presses it a little flatter along the line of the hit. The harder the knock, the deeper. */
  Events.on(engine, 'collisionStart', (ev) => ev.pairs.forEach((pair) => {
    const a = pair.bodyA.parent, b = pair.bodyB.parent, hard = Math.hypot(a.velocity.x - b.velocity.x, a.velocity.y - b.velocity.y);
    if (hard < 3.5) return;
    const c = pair.collision, at = (c.supports && c.supports[0]) || a.position, n = c.normal;
    [a, b].forEach((q) => {
      const o = q.plugin && q.plugin.p; if (!o || o.me || o.cool > 0) return;
      o.cool = 0.1;
      /* The way in: along the line of the hit, toward the block's own middle. */
      const side = n.x * (q.position.x - at.x) + n.y * (q.position.y - at.y) < 0 ? -1 : 1, wx = n.x * side, wy = n.y * side;
      const cs = Math.cos(-q.angle), sn = Math.sin(-q.angle), lx = (at.x - q.position.x) * cs - (at.y - q.position.y) * sn, ly = (at.x - q.position.x) * sn + (at.y - q.position.y) * cs;
      o.dent = Math.max(o.dent, clamp((hard - 2) * 0.42, 1.5, 9)); o.sqn = Math.atan2(n.y, n.x);
      if (held !== o) o.squash = Math.max(o.squash, clamp(hard / 160, 0.015, 0.09));
      o.hit.forEach((m) => { const u = m.material.userData.dent; u.uHit.value.set(lx - (o.hit.length > 1 ? m.position.x : 0), ly - (o.hit.length > 1 ? m.position.y : 0)); u.uPush.value.set(wx * cs - wy * sn, wx * sn + wy * cs); });
    });
  }));
  /* Scrolling the page jolts the box: scroll up and the blocks hop, as loose things do when their box drops. */
  let lastScroll = window.scrollY, jolt = 0;
  const onScroll = () => { const y = window.scrollY; jolt += lastScroll - y; lastScroll = y; };
  on(window, 'scroll', onScroll, { passive: true });
  /* An upright block can be knocked over and swung about, but it is weighted like a tumbler toy: it rocks and stands back up. */
  function rightUp(p) {
    const b = p.body; if (!p.right || p.locked || b.isSleeping) return;
    let a = b.angle % (2 * Math.PI); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI;
    /* Held, it hangs from the hand and swings, so the pull is weak. */
    const pull = held === p ? 0.2 : 1;
    b.torque -= b.inertia * (a * 5.8e-5 * pull + b.angularVelocity * 4.5e-4);
  }
  movers.forEach((p) => { p.drop = true; });
  const pass = (p, on) => { p.free = on; [p.body].concat(p.body.parts).forEach((b) => { b.collisionFilter.mask = on ? ~SIDE : -1; }); };
  /* A block thrown hard goes through the side walls. Once it has been out of the picture for 5 seconds it drops back in from above. */
  function roam(p, dt) {
    const b = p.body, bb = b.bounds, inside = bb.min.x >= LEFT && bb.max.x <= RIGHT;
    const gone = bb.max.x < LEFT - 6 || bb.min.x > RIGHT + 6 || bb.min.y > TOP;
    /* A held block is never stopped by a wall, so it can be carried or flung out. */
    if (!p.free && (held === p || Math.abs(b.velocity.x) > FAST)) pass(p, true);
    else if (p.free && held !== p && inside && Math.abs(b.velocity.x) < FAST) pass(p, false);
    /* A block that stops halfway through a wall counts as gone too, or it would stay cut in half. */
    /* A block dropping in from above is on its way, not missing. */
    if (p.drop && bb.min.y < TOP) { p.drop = false; if (p.air) b.frictionAir = p.air; }
    const out = !p.drop && held !== p && (gone || (p.free && !inside));
    p.out = out; p.away = out ? (p.away || 0) + dt : 0;
    if (p.away < 5) return;
    Body.setPosition(b, { x: LEFT + 70 + Math.random() * (RIGHT - LEFT - 140), y: TOP + 140 });
    Body.setVelocity(b, { x: 0, y: 0 }); Body.setAngularVelocity(b, 0);
    if (!p.me) Body.setAngle(b, (Math.random() - 0.5) * (cfg.upright ? 0.14 : 0.9));
    Sleeping.set(b, false); pass(p, false); p.away = 0; p.out = false; p.drop = true;
  }
  let clock = 0;
  /* Each block looks, blinks and reacts in its own way. */
  const tint = new THREE.Color();
  /* What each block does with its own parts. h runs from 0 (left alone) to 1 (held); it eases there and never swings past. */
  const ACT = {
    Text(e, h, p) { p.wob = RM ? 0 : Math.sin(clock * 8) * 0.22 * clamp(p.body.speed / 8, 0, 1) * (1 - h); const fast = h > 0.5; e.ids.caret.visible = RM || clock % (fast ? 0.3 : 1.06) < (fast ? 0.16 : 0.56); },
    'To-do'(e, h) { const k = 1 - h; e.ids.check.visible = k > 0.02; e.ids.check.scale.setScalar(Math.max(k, 0.02)); },
  /* Held, a blue selection frame grows in and glides from cell to cell along the bottom row. A frame that jumps reads as blinking. */
    Table(e, h, p, dt) { const s = e.ids.sel, to = -28 + 28 * (RM ? 0 : [0, 1, 2, 1][Math.floor(clock / 1.1) % 4]); s.visible = h > 0.02; s.scale.setScalar(Math.max(h, 0.02)); s.position.x = h < 0.05 ? -28 : s.position.x + (to - s.position.x) * Math.min(1, dt * 7); },
    Image(e, h) { e.ids.sun.position.y = e.ids.sun.userData.at[1] + 16 * h; },
    Code(e, h) { e.ids.lt.position.x = -41 - 7 * h; e.ids.gt.position.x = 41 + 7 * h; },
    /* Held, the bulb switches on: it grows a little and glows with a slow pulse. */
    Callout(e, h) { const m = e.ids.bang.children[0].material; e.ids.bang.scale.setScalar(1 + 0.08 * h); m.emissive.set('#ffb300'); m.emissiveIntensity = h * (RM ? 0.6 : 0.6 + 0.25 * Math.sin(clock * 4.5)); },
    Quote(e, h) { e.ids.q1.rotation.z = e.ids.q2.rotation.z = -0.4 * h; },
    Toggle(e, h) { e.ids.arrow.rotation.z = (-h * Math.PI) / 2; e.ids.more.visible = h > 0.02; e.ids.more.scale.x = Math.max(h, 0.02); },
    Columns(e, h) { e.ids.a.position.y = 6 * h; e.ids.b.position.y = -6 * h; e.lids[0].position.y = 6 * h; e.lids[1].position.y = -6 * h; },
    /* Held, its rows keep changing places, as if being sorted. */
    Database(e, h, p, dt) { const rows = ['r0', 'r1', 'r2'].map((k) => e.ids[k]).filter(Boolean), turn = h > 0.5 && !RM ? Math.floor(clock / 0.7) % rows.length : 0; rows.forEach((r, k) => { r.position.y += (rows[(k + turn) % rows.length].userData.at[1] - r.position.y) * Math.min(1, dt * 10); }); },
    Video(e, h) { const c = e.ids.screen.children[0].material.color; c.set('#cfe4f2'); if (!RM) c.lerp(tint.setHSL((clock * 0.2) % 1, 0.65, 0.78), h); },
    /* Held, the heading's H swells: it is the loudest thing on the page. */
    Heading(e, h) { e.ids.h.scale.setScalar(1 + 0.14 * h); },
    /* Held: the file lifts its document, the player's bars dance, the page's icon swells. */
    File(e, h) { e.ids.doc.position.y = 5 * h; },
    Audio(e, h) { for (let k = 0; k < 5; k++) e.ids['b' + k].scale.y = 1 + (RM ? 0 : 0.45 * Math.sin(clock * 9 + k * 1.9) * h); },
    Page(e, h) { e.ids.icon.scale.setScalar(1 + 0.25 * h); },
    /* Each grab opens the next tab: the white tab moves along the strip and the others close up. */
    Tabs(e, h, p) { const open = p.grabs % 3; for (let k = 0; k < 3; k++) { e.ids['p' + k].visible = k === open; e.ids['c' + k].visible = k !== open; } },
  };
  function live(p, dt, aim) {
    const e = p.eye, ch = e.ch, b = p.body;
    let tx = ch.bias[0], ty = ch.bias[1], open = ch.lid;
    if (aim) {
      const dx = aim.x - b.position.x, dy = aim.y - b.position.y, l = Math.max(Math.hypot(dx, dy), 140), cs = Math.cos(b.angle), sn = Math.sin(b.angle);
      tx += ((dx * cs + dy * sn) / l) * ch.follow; ty += ((-dx * sn + dy * cs) / l) * ch.follow;
    }
    e.rest = b.isSleeping ? e.rest + dt : 0;
    if (ch.kind === 'read' && held !== p && !RM) { const u = (clock % 2.8) / 2.8, row = u < 0.5 ? 0 : 1, v = row ? (u - 0.5) * 2 : u * 2; tx = -0.9 + 1.8 * ease(v); ty = row ? -0.75 : -0.35; }
    if (ch.kind === 'glance' && !RM) { e.gT -= dt; if (e.gT < 0) { const on = e.g[0] === 0 && e.g[1] === 0; e.g = on ? [Math.random() < 0.5 ? -1 : 1, (Math.random() - 0.5) * 0.8] : [0, 0]; e.gT = on ? 1.1 : 2 + Math.random() * 3; } if (e.g[0]) { tx = e.g[0]; ty = e.g[1]; } }
    if (ch.kind === 'doze' && e.rest > 2.5) open = 0.08;
    if (!RM) { e.next -= dt; if (e.next < 0) { e.blink = 0.11; e.next = ch.blink * (0.6 + Math.random() * 0.9); } if (e.blink > 0) { e.blink -= dt; open = 0.05; } }
    /* Held, a block opens its eyes wide. Thrown, it shuts them tight until it slows down. */
    /* Landing hard makes a block wince. */
    if (p.ps > 7 && b.speed < p.ps * 0.45 && held !== p) e.blink = 0.16;
    p.ps = b.speed;
    if (e.blink > 0) open = 0.05;
    if (held === p) { open = ch.grab || Math.max(1.25, ch.lid * 1.6); if (ch.shy) { tx = -tx; ty = -ty; } }
    else if (b.speed > 11) open = ch.fly || 0.1;
    e.turn += ((held === p ? 1 : 0) - e.turn) * Math.min(1, dt * 10);
    const brow = ch.tilt + (ch.gtilt || 0) * e.turn; e.lids[0].rotation.z = brow; e.lids[1].rotation.z = -brow;
    if (ACT[p.label]) ACT[p.label](e, e.turn, p, dt);
    const k = e.open.to(open, dt), m = Math.hypot(tx, ty), n = m > 1 ? 1 / m : 1;
    e.grp.position.set(e.at[0] + e.lx.to(tx * n, dt) * 2.6 * ch.s, e.at[1] + e.ly.to(ty * n, dt) * 2.2 * ch.s, e.z);
    e.lids.forEach((lid) => { lid.scale.y = Math.max(k, 0.06); });
  }
  const tick = (now) => {
    frame = 0;
    if (dead || !seen || document.hidden) return;
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.033, (now - last) / 1000); last = now;
    if (!go) {
      steady = dt < 0.03 ? steady + 1 : 0;
      if (steady >= 12 || now - born > 2500) go = true;
      /* While it waits, each mesh sits on its body above the tile. Left at the middle, they all show there in one heap. */
      pieces.forEach((p) => p.mesh.position.set(p.body.position.x, p.body.position.y, 0));
      me.root.position.set(meCore.position.x, meCore.position.y, 0);
      renderer.render(sc, cam); return;
    }
    Engine.update(engine, 1000 / 60);
    if (!meIn && (clock > 12 || pieces.every((p) => !p.drop && p.body.speed < 1.2))) { meIn = true; pieces.forEach((p) => { p.locked = false; Body.setInertia(p.body, p.inertia0); }); Body.setPosition(meBody, { x: 0, y: TOP + 140 }); Body.setStatic(meBody, false); Body.setInertia(meBody, Infinity); Sleeping.set(meBody, false); }
    pieces.forEach(rightUp);
    if (jolt && !RM) { const kick = clamp(jolt * 0.035, 0, 4.5); if (kick > 0.4) movers.forEach((p, k) => { if (p === held || p.drop) return; Sleeping.set(p.body, false); Body.setVelocity(p.body, { x: p.body.velocity.x + (h3(k, clock, 3.1) - 0.5) * kick * 0.5, y: p.body.velocity.y + kick * (0.6 + h3(k, 7.7, clock) * 0.6) }); }); }
    jolt = 0;
    movers.forEach((p) => roam(p, dt));
    clock += dt;
    const cr = cv.getBoundingClientRect();
    const aim = mouse.x < -1e4 ? null : onPlane(ptr.set(((mouse.x - cr.left) / cr.width) * 2 - 1, -((mouse.y - cr.top) / cr.height) * 2 + 1), DEPTH / 2);
    pieces.forEach((p) => {
      const b = p.body;
      live(p, dt, aim);
      /* A moving block leans into its flight and settles flat again. */
      const ax = p.sx.to(clamp(b.velocity.y * 0.016, -0.4, 0.4), dt), ay = p.sy.to(clamp(b.velocity.x * 0.016, -0.4, 0.4), dt);
      p.mesh.position.set(b.position.x, b.position.y, 0);
      p.mesh.rotation.set(p.rx + ax + p.wob, p.ry + ay, b.angle);
      /* The squash eases out and never springs past its own shape. */
      p.squash *= Math.exp(-dt * 9); p.cool -= dt;
      { const along = p.sqn - b.angle, cx = Math.abs(Math.cos(along)), sy = Math.abs(Math.sin(along)); p.mesh.scale.set(1 - p.squash * cx + p.squash * 0.55 * sy, 1 - p.squash * sy + p.squash * 0.55 * cx, 1); }
      p.dent *= Math.exp(-dt * 7.5); p.hit.forEach((m) => { m.material.userData.dent.uAmt.value = RM ? 0 : p.dent; });
    });
    me.root.position.set(meCore.position.x, meCore.position.y, 0);
    v3.copy(me.root.position).project(cam);
    const r = cv.getBoundingClientRect(), z = r.width / TW;
    meRect.width = meRect.height = 96 * SC * z; meRect.left = r.left + ((v3.x + 1) / 2) * r.width - 48 * SC * z; meRect.top = r.top + ((1 - v3.y) / 2) * r.height - 48 * SC * z;
    me.step(dt);
    renderer.render(sc, cam);
  };
  /* The loop stops while the tile is off screen or the tab is hidden, and picks up where it left. */
  function wake() { if (!dead && !frame && seen && !document.hidden) frame = requestAnimationFrame(tick); }
  on(document, 'visibilitychange', wake);
  wake();
  return { destroy };
}
