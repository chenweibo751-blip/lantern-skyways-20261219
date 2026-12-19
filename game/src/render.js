// Lantern Skyways — all drawing: dawn sky, projected archipelago, the plane,
// cockpit instruments, HUD, title and end screens. Hand-rolled canvas, no libs.

import { ISLANDS, RUNWAY, terrainHeight, compassOf } from './world.js';

export const SUN_AZ = 1.25; // radians, east-north-east: dawn over Lantern Bay

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function mix(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}
function css(c, a = 1) { return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`; }

// Terrain colour ramp by height + island character, shaded toward the sun.
function terrainColor(isl, y, shade) {
  let c;
  if (y < 2.5) c = [232, 201, 143];                    // wet sand
  else if (y < 9) c = mix([232, 201, 143], [126, 178, 96], (y - 2.5) / 6.5);
  else if (y < 60) c = mix([126, 178, 96], [62, 128, 74], (y - 9) / 51);
  else if (y < 130) c = mix([62, 128, 74], [96, 110, 84], (y - 60) / 70);
  else if (y < 200) c = mix([96, 110, 84], [138, 122, 114], (y - 130) / 70);
  else c = mix([138, 122, 114], [246, 238, 226], clamp((y - 200) / 60, 0, 1));
  if (isl.kind === 'volcano' && y > 46) c = mix(c, [74, 58, 62], clamp((y - 46) / 42, 0, 0.85));
  if (isl.kind === 'shoal') c = mix(c, [240, 214, 160], 0.45);
  // Dawn warmth: sun-facing slopes go amber, shaded slopes go blue-violet.
  const warm = shade;
  c = [c[0] * (0.78 + 0.34 * warm), c[1] * (0.8 + 0.26 * warm), c[2] * (0.92 + 0.1 * warm)];
  return c;
}

// Pre-build every island quad with its baked colour; per frame we only project.
export function buildQuads(meshes) {
  const quads = [];
  for (const m of meshes) {
    const { isl, verts, centre, SEG, RINGS } = m;
    const push = (pts) => {
      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const cz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
      const ang = Math.atan2(cx - isl.x, cz - isl.z);
      const shade = 0.5 + 0.5 * Math.cos(ang - SUN_AZ);
      const jitter = 0.9 + 0.2 * Math.abs(Math.sin(cx * 0.021 + cz * 0.017));
      const base = terrainColor(isl, cy, shade);
      quads.push({ pts, cx, cz, col: [base[0] * jitter, base[1] * (2 - jitter) * 0.96, base[2] * jitter] });
    };
    for (let s = 0; s < SEG; s++) {
      const s2 = (s + 1) % SEG;
      push([centre, verts[0][s], verts[0][s2]]);
      for (let r = 0; r < RINGS; r++) {
        push([verts[r][s], verts[r + 1][s], verts[r + 1][s2], verts[r][s2]]);
      }
    }
  }
  return quads;
}

// Camera: sits at the plane, looks along heading with a little pitch follow.
export class Cam {
  constructor(G, W, H) {
    const p = G.plane;
    this.W = W; this.H = H;
    this.focal = H * 1.08;
    this.cx = W / 2; this.cy = H * 0.47;
    this.x = p.x; this.z = p.z;
    this.y = p.alt + (G.view === 'cockpit' ? 2.5 : 7);
    this.heading = p.heading;
    this.pitch = p.pitch * 0.5;
    this.fx = Math.sin(p.heading); this.fz = Math.cos(p.heading);
    this.rx = Math.cos(p.heading); this.rz = -Math.sin(p.heading);
  }
  // Returns {x, y, depth, s} screen point + px-per-metre scale, or null behind.
  project(x, y, z) {
    const dx = x - this.x, dz = z - this.z;
    const cz = dx * this.fx + dz * this.fz;
    if (cz < 6) return null;
    const cxr = dx * this.rx + dz * this.rz;
    const cy = y - this.y;
    const ang = Math.atan2(cy, cz) - this.pitch;
    return {
      x: this.cx + (cxr / cz) * this.focal,
      y: this.cy - Math.tan(ang) * this.focal,
      depth: cz, s: this.focal / cz,
    };
  }
  bearingTo(x, z) { // signed angle from nose, radians
    const dx = x - this.x, dz = z - this.z;
    let a = Math.atan2(dx, dz) - this.heading;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
export { roundRect, clamp, lerp, css, mix };

const FONT = "'Segoe UI', system-ui, -apple-system, sans-serif";

// Pre-rendered glow + cloud sprites: radial gradients every frame are the
// one thing that can sink canvas frame rates, so bake them once.
const _glowCache = new Map();
function glowSprite(rgb) {
  if (_glowCache.has(rgb)) return _glowCache.get(rgb);
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.35, `rgba(${rgb},0.45)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 96, 96);
  _glowCache.set(rgb, c);
  return c;
}
function drawGlow(ctx, x, y, r, rgb, alpha) {
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.drawImage(glowSprite(rgb), x - r, y - r, r * 2, r * 2);
  ctx.restore();
}
let _cloudSprite = null;
function cloudSprite() {
  if (_cloudSprite) return _cloudSprite;
  const c = document.createElement('canvas');
  c.width = 384; c.height = 176;
  const g = c.getContext('2d');
  const puffs = [[0.2,0.62,0.3],[0.38,0.48,0.4],[0.56,0.42,0.44],[0.74,0.52,0.36],[0.88,0.66,0.26],[0.5,0.66,0.42]];
  for (const [px, py, pr] of puffs) {
    const x = px * 384, y = py * 176, rad = pr * 176;
    const grad = g.createRadialGradient(x, y - rad * 0.35, rad * 0.1, x, y, rad);
    grad.addColorStop(0, 'rgba(255,242,226,0.95)');
    grad.addColorStop(0.62, 'rgba(246,198,178,0.66)');
    grad.addColorStop(1, 'rgba(230,170,170,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, rad, 0, 6.29); g.fill();
  }
  _cloudSprite = c;
  return c;
}
const SERIF = "Georgia, 'Times New Roman', serif";

// ---------------------------------------------------------------- sky & sea

function drawSky(ctx, G, W, H, cam) {
  const storm = G.route && G.route.id === 'storm';
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.72);
  if (storm) {
    g.addColorStop(0, '#232c4e'); g.addColorStop(0.45, '#4a4470');
    g.addColorStop(0.78, '#a05a68'); g.addColorStop(1, '#e8906a');
  } else {
    g.addColorStop(0, '#2c3d75'); g.addColorStop(0.38, '#6d5a96');
    g.addColorStop(0.68, '#d97a63'); g.addColorStop(0.9, '#ffb877'); g.addColorStop(1, '#ffdca6');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // Stars fading near the zenith.
  ctx.save();
  for (let i = 0; i < 90; i++) {
    const sx = ((i * 137.5 + G.seed * 31) % W);
    const sy = ((i * 89.3) % (H * 0.34));
    const tw = 0.25 + 0.55 * Math.abs(Math.sin(G.t * 0.7 + i * 1.7));
    ctx.fillStyle = `rgba(255,244,220,${(tw * (1 - sy / (H * 0.4))).toFixed(3)})`;
    ctx.fillRect(sx, sy, 1.6, 1.6);
  }
  ctx.restore();

  // Sun: position from relative bearing, glow + disc + horizontal flare.
  const rel = cam.bearingTo(cam.x + Math.sin(SUN_AZ) * 4000, cam.z + Math.cos(SUN_AZ) * 4000);
  if (Math.abs(rel) < 1.25) {
    const sx = W / 2 + Math.tan(rel) * cam.focal;
    const sy = H * 0.47 - Math.tan(0.055 - cam.pitch) * cam.focal;
    const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, H * 0.62);
    glow.addColorStop(0, 'rgba(255,214,150,0.85)');
    glow.addColorStop(0.18, 'rgba(255,170,105,0.42)');
    glow.addColorStop(0.55, 'rgba(240,120,90,0.13)');
    glow.addColorStop(1, 'rgba(240,120,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.beginPath(); ctx.arc(sx, sy, 30, 0, 6.29);
    ctx.fillStyle = '#fff3d4'; ctx.fill();
    ctx.beginPath(); ctx.arc(sx, sy, 38, 0, 6.29);
    ctx.fillStyle = 'rgba(255,226,170,0.35)'; ctx.fill();
    G._sunX = sx; G._sunY = sy;
  } else { G._sunX = -999; }

  // Distant mountain silhouettes, two parallax layers keyed to heading.
  for (const [par, base, amp, col] of [
    [0.55, H * 0.475, 46, 'rgba(84,70,118,0.55)'],
    [0.8, H * 0.495, 64, 'rgba(64,56,102,0.7)'],
  ]) {
    ctx.beginPath();
    ctx.moveTo(-40, H * 0.56);
    for (let x = -40; x <= W + 40; x += 26) {
      const a = G.plane.heading * par + x / W * 2.4;
      const hgt = amp * (0.35 + 0.65 * Math.abs(Math.sin(a * 2.1 + par * 9)) * Math.abs(Math.sin(a * 0.7 + 2)));
      ctx.lineTo(x, base - hgt + cam.pitch * 300 * par);
    }
    ctx.lineTo(W + 40, H * 0.56);
    ctx.closePath();
    ctx.fillStyle = col; ctx.fill();
  }
}

function drawSea(ctx, G, W, H, cam) {
  const horizon = H * 0.47 + Math.tan(cam.pitch) * cam.focal;
  const g = ctx.createLinearGradient(0, horizon - 30, 0, H);
  g.addColorStop(0, '#e99a6d');
  g.addColorStop(0.12, '#7d6a94');
  g.addColorStop(0.4, '#33507e');
  g.addColorStop(1, '#1b335c');
  ctx.fillStyle = g;
  // Oversized rect: the world layer is rotated by bank, corners must stay wet.
  ctx.fillRect(-W * 0.6, horizon - 2, W * 2.2, H * 1.6);

  // Sun glitter path.
  if (G._sunX > -100) {
    const gg = ctx.createLinearGradient(0, horizon, 0, H);
    gg.addColorStop(0, 'rgba(255,196,120,0.5)');
    gg.addColorStop(1, 'rgba(255,160,90,0.02)');
    ctx.fillStyle = gg;
    ctx.beginPath();
    ctx.moveTo(G._sunX - 26, horizon);
    ctx.lineTo(G._sunX + 26, horizon);
    ctx.lineTo(G._sunX + W * 0.16, H);
    ctx.lineTo(G._sunX - W * 0.16, H);
    ctx.closePath(); ctx.fill();
  }

  // Moving wave sparkle: world-anchored points on a grid around the plane.
  const p = G.plane, STEP = 185, R = 2200;
  const gx0 = Math.floor((p.x - R) / STEP), gx1 = Math.ceil((p.x + R) / STEP);
  const gz0 = Math.floor((p.z - R) / STEP), gz1 = Math.ceil((p.z + R) / STEP);
  ctx.lineWidth = 1.4;
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gz = gz0; gz <= gz1; gz++) {
      const jx = Math.sin(gx * 12.9898 + gz * 78.233) * 46;
      const jz = Math.cos(gx * 26.651 + gz * 11.135) * 46;
      const wx = gx * STEP + jx, wz = gz * STEP + jz;
      const pr = cam.project(wx, 0, wz);
      if (!pr || pr.depth > 2400 || pr.x < -60 || pr.x > W + 60 || pr.y > H + 30) continue;
      const tw = 0.5 + 0.5 * Math.sin(G.t * 2.2 + gx * 1.3 + gz * 2.1);
      const a = clamp(1.2 - pr.depth / 2100, 0, 1) * (0.3 + 0.62 * tw);
      const len = clamp(pr.s * 13, 3, 54);
      ctx.strokeStyle = `rgba(255,214,170,${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(pr.x - len / 2, pr.y);
      ctx.lineTo(pr.x + len / 2, pr.y);
      ctx.stroke();
    }
  }
}

// ------------------------------------------------------------- terrain etc.

function poly(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function drawTerrain(ctx, G, W, H, cam) {
  const vis = [];
  for (const q of G.quads) {
    const dx = q.cx - cam.x, dz = q.cz - cam.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > 4900 * 4900) continue;
    const pts = [];
    let ok = true, depth = 0;
    for (const v of q.pts) {
      const pr = cam.project(v.x, v.y, v.z);
      if (!pr) { ok = false; break; }
      pts.push(pr); depth += pr.depth;
    }
    if (!ok) continue;
    // Cheap frustum cull.
    if (pts.every(p => p.x < -W * 0.4) || pts.every(p => p.x > W * 1.4) ||
        pts.every(p => p.y < -H * 0.5) || pts.every(p => p.y > H * 1.5)) continue;
    vis.push({ pts, depth: depth / pts.length, col: q.col });
  }
  vis.sort((a, b) => b.depth - a.depth);
  for (const q of vis) {
    // Aerial perspective: far terrain melts into the dawn haze.
    const fog = clamp((q.depth - 1400) / 3800, 0, 0.72);
    const c = mix(q.col, [226, 158, 138], fog);
    poly(ctx, q.pts);
    ctx.fillStyle = css(c);
    ctx.fill();
    if (q.depth < 2800) {
      ctx.strokeStyle = css(c, 0.6);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}

function drawRunway(ctx, G, W, H, cam) {
  const { x, z, length, width, alt } = RUNWAY;
  const hl = length / 2, hw = width / 2;
  const corners = [
    cam.project(x - hw, alt + 0.4, z - hl), cam.project(x + hw, alt + 0.4, z - hl),
    cam.project(x + hw, alt + 0.4, z + hl), cam.project(x - hw, alt + 0.4, z + hl),
  ];
  if (corners.some(c => !c)) return;
  poly(ctx, corners);
  ctx.fillStyle = '#3d4149'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,240,210,0.85)'; ctx.lineWidth = 2; ctx.stroke();

  // Centreline dashes + threshold piano keys, projected segment by segment.
  ctx.fillStyle = 'rgba(250,246,230,0.92)';
  for (let d = -hl + 26; d < hl - 20; d += 44) {
    const a = cam.project(x - 1.1, alt + 0.6, z + d), b = cam.project(x + 1.1, alt + 0.6, z + d);
    const c = cam.project(x + 1.1, alt + 0.6, z + d + 22), e = cam.project(x - 1.1, alt + 0.6, z + d + 22);
    if (a && b && c && e) { poly(ctx, [a, b, c, e]); ctx.fill(); }
  }
  for (const end of [-hl + 4, hl - 22]) {
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const a = cam.project(x + i * 4.4 - 1.4, alt + 0.6, z + end);
      const b = cam.project(x + i * 4.4 + 1.4, alt + 0.6, z + end);
      const c = cam.project(x + i * 4.4 + 1.4, alt + 0.6, z + end + 18);
      const e = cam.project(x + i * 4.4 - 1.4, alt + 0.6, z + end + 18);
      if (a && b && c && e) { poly(ctx, [a, b, c, e]); ctx.fill(); }
    }
  }
  // Edge lights, lit amber.
  for (let d = -hl; d <= hl; d += 46) {
    for (const side of [-hw - 3, hw + 3]) {
      const pr = cam.project(x + side, alt + 1.2, z + d);
      if (!pr || pr.depth > 2600) continue;
      const r = clamp(pr.s * 1.6, 1.2, 5);
      drawGlow(ctx, pr.x, pr.y, r * 3.4, '255,205,110', 0.95);
    }
  }
  // PAPI-style glide lights beside the south threshold.
  for (let i = 0; i < 4; i++) {
    const pr = cam.project(x - hw - 12 - i * 5, alt + 1.5, z - hl + 60);
    if (!pr) continue;
    ctx.fillStyle = i < 2 ? '#ff5a4a' : '#ffffff';
    ctx.beginPath(); ctx.arc(pr.x, pr.y, clamp(pr.s * 1.8, 1.4, 5), 0, 6.29); ctx.fill();
  }
  drawWindsock(ctx, G, cam);
  drawAirfieldBuildings(ctx, G, cam);
}

function drawWindsock(ctx, G, cam) {
  const bx = RUNWAY.x + 42, bz = RUNWAY.z - 120, by = RUNWAY.alt;
  const base = cam.project(bx, by, bz), top = cam.project(bx, by + 13, bz);
  if (!base || !top || base.depth > 2400) return;
  ctx.strokeStyle = '#e8e2d4'; ctx.lineWidth = clamp(base.s * 0.5, 1, 3);
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
  // Sock streams downwind, droop shrinks as the wind picks up.
  const w = G.wind;
  const len = 11, droop = clamp(7 - w.speed * 0.55, 0.6, 7);
  const tip = cam.project(bx + (w.x / Math.max(1, w.speed)) * len, by + 13 - droop,
                          bz + (w.z / Math.max(1, w.speed)) * len);
  if (!tip) return;
  const flap = Math.sin(G.t * 6) * clamp(base.s, 0, 3);
  ctx.beginPath();
  ctx.moveTo(top.x, top.y - clamp(base.s * 1.1, 1, 4));
  ctx.lineTo(tip.x, tip.y + flap);
  ctx.lineTo(top.x, top.y + clamp(base.s * 1.1, 1, 4));
  ctx.closePath();
  ctx.fillStyle = '#ff7a3c'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1; ctx.stroke();
}

function box(ctx, cam, x, y, z, w, d, hgt, rot, wall, roof) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const corner = (lx, lz, ly) => cam.project(x + lx * c - lz * s, y + ly, z + lx * s + lz * c);
  const b = [corner(-w / 2, -d / 2, 0), corner(w / 2, -d / 2, 0), corner(w / 2, d / 2, 0), corner(-w / 2, d / 2, 0)];
  const t = [corner(-w / 2, -d / 2, hgt), corner(w / 2, -d / 2, hgt), corner(w / 2, d / 2, hgt), corner(-w / 2, d / 2, hgt)];
  if ([...b, ...t].some(p => !p)) return null;
  const faces = [
    { pts: [b[0], b[1], t[1], t[0]], shade: 0.82 },
    { pts: [b[1], b[2], t[2], t[1]], shade: 1.0 },
    { pts: [b[2], b[3], t[3], t[2]], shade: 0.66 },
    { pts: [b[3], b[0], t[0], t[3]], shade: 0.9 },
  ];
  for (const f of faces) {
    poly(ctx, f.pts);
    ctx.fillStyle = css([wall[0] * f.shade, wall[1] * f.shade, wall[2] * f.shade]);
    ctx.fill();
  }
  // Pitched roof: ridge along local x.
  const r1 = corner(-w / 2 - 1, 0, hgt + hgt * 0.42), r2 = corner(w / 2 + 1, 0, hgt + hgt * 0.42);
  if (r1 && r2) {
    poly(ctx, [t[0], t[1], r2, r1]); ctx.fillStyle = css(roof); ctx.fill();
    poly(ctx, [t[3], t[2], r2, r1]);
    ctx.fillStyle = css([roof[0] * 0.72, roof[1] * 0.72, roof[2] * 0.72]); ctx.fill();
  }
  return { b, t };
}

const WALLS = [[246, 232, 208], [240, 205, 180], [214, 226, 232], [248, 220, 196], [232, 200, 214]];
const ROOFS = [[176, 84, 62], [140, 70, 66], [96, 110, 128], [186, 110, 70]];

function drawAirfieldBuildings(ctx, G, cam) {
  // Hangar with arched roof + control hut + fuel drums, east of the strip.
  const hx = RUNWAY.x + 96, hz = RUNWAY.z + 40;
  const hb = box(ctx, cam, hx, RUNWAY.alt, hz, 54, 40, 15, 0, [150, 160, 168], [110, 118, 128]);
  if (hb && hb.b[0].depth < 2000) {
    const door = cam.project(hx - 27.5, RUNWAY.alt + 6, hz);
    if (door) {
      ctx.fillStyle = 'rgba(30,34,44,0.9)';
      const wpx = clamp(door.s * 26, 2, 90), hpx = clamp(door.s * 12, 2, 44);
      ctx.fillRect(door.x - wpx / 2, door.y - hpx / 2, wpx, hpx);
    }
  }
  box(ctx, cam, RUNWAY.x - 74, RUNWAY.alt, RUNWAY.z - 150, 20, 16, 22, 0.2, [246, 238, 222], [176, 84, 62]);
  for (let i = 0; i < 5; i++) {
    const pr = cam.project(RUNWAY.x + 58 + i * 4, RUNWAY.alt + 2, RUNWAY.z - 96);
    if (pr && pr.depth < 1500) {
      ctx.fillStyle = i % 2 ? '#c8543c' : '#3c6e8c';
      const r = clamp(pr.s * 1.7, 1, 6);
      ctx.fillRect(pr.x - r, pr.y - r * 1.5, r * 2, r * 3);
    }
  }
}

function drawLighthouse(ctx, G, cam, x, z, baseY) {
  const base = cam.project(x, baseY, z), top = cam.project(x, baseY + 42, z);
  if (!base || !top || base.depth > 4200) return;
  const wBot = clamp(base.s * 7, 2, 60), wTop = clamp(top.s * 4.6, 1.4, 40);
  for (let i = 0; i < 5; i++) {
    const t0 = i / 5, t1 = (i + 1) / 5;
    const y0 = lerp(base.y, top.y, t0), y1 = lerp(base.y, top.y, t1);
    const w0 = lerp(wBot, wTop, t0), w1 = lerp(wBot, wTop, t1);
    const cx0 = lerp(base.x, top.x, t0), cx1 = lerp(base.x, top.x, t1);
    ctx.beginPath();
    ctx.moveTo(cx0 - w0, y0); ctx.lineTo(cx0 + w0, y0);
    ctx.lineTo(cx1 + w1, y1); ctx.lineTo(cx1 - w1, y1);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? '#c8402f' : '#f6efe2';
    ctx.fill();
  }
  // Lamp room + rotating beam.
  const lampY = top.y - clamp(top.s * 3, 2, 16);
  ctx.fillStyle = '#2c3040';
  ctx.fillRect(top.x - wTop * 0.8, lampY - clamp(top.s * 4, 3, 20), wTop * 1.6, clamp(top.s * 4, 3, 20));
  const glow = ctx.createRadialGradient(top.x, lampY, 0, top.x, lampY, clamp(top.s * 26, 8, 130));
  glow.addColorStop(0, 'rgba(255,230,160,0.95)');
  glow.addColorStop(1, 'rgba(255,210,120,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(top.x, lampY, clamp(top.s * 26, 8, 130), 0, 6.29); ctx.fill();
  const beamA = G.t * 0.45 + x * 0.001;
  ctx.save();
  ctx.translate(top.x, lampY);
  ctx.rotate(Math.sin(beamA) * 0.9);
  const bl = clamp(top.s * 260, 40, 620);
  const bg = ctx.createLinearGradient(0, 0, bl, 0);
  bg.addColorStop(0, 'rgba(255,236,180,0.34)');
  bg.addColorStop(1, 'rgba(255,236,180,0)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(bl, -bl * 0.055); ctx.lineTo(bl, bl * 0.055);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}

function drawProps(ctx, G, W, H, cam) {
  const sc = G.scenery;
  const items = [];
  const add = (x, y, z, kind, ref) => {
    const pr = cam.project(x, y, z);
    if (!pr || pr.depth > 3400 || pr.x < -160 || pr.x > W + 160 || pr.y < -200 || pr.y > H + 160) return;
    items.push({ pr, kind, ref });
  };
  for (const t of sc.trees) add(t.x, t.y, t.z, 'tree', t);
  for (const h of sc.houses) add(h.x, h.y, h.z, 'house', h);
  for (const r of sc.rocks) add(r.x, 0, r.z, 'rock', r);
  for (const b of sc.boats) add(b.x, 0, b.z, 'boat', b);
  items.sort((a, b) => b.pr.depth - a.pr.depth);

  for (const it of items) {
    const { pr, ref } = it;
    if (it.kind === 'tree') {
      const hpx = clamp(pr.s * ref.s, 2, 90);
      if (ref.palm) {
        ctx.strokeStyle = '#7a5c40'; ctx.lineWidth = clamp(pr.s * 0.8, 1, 4);
        ctx.beginPath();
        ctx.moveTo(pr.x, pr.y);
        ctx.quadraticCurveTo(pr.x + hpx * 0.14, pr.y - hpx * 0.6, pr.x + hpx * 0.3, pr.y - hpx);
        ctx.stroke();
        ctx.strokeStyle = ref.hue > 0.5 ? '#3f8f52' : '#357a48';
        ctx.lineWidth = clamp(pr.s * 0.55, 1, 3.4);
        for (let i = 0; i < 6; i++) {
          const a = -0.4 - i * 0.52 + Math.sin(G.t * 1.4 + ref.x) * 0.05;
          ctx.beginPath();
          ctx.moveTo(pr.x + hpx * 0.3, pr.y - hpx);
          ctx.quadraticCurveTo(
            pr.x + hpx * 0.3 + Math.cos(a) * hpx * 0.42, pr.y - hpx + Math.sin(a) * hpx * 0.42 - hpx * 0.12,
            pr.x + hpx * 0.3 + Math.cos(a) * hpx * 0.62, pr.y - hpx + Math.sin(a) * hpx * 0.62 + hpx * 0.1);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#6b4c34';
        ctx.fillRect(pr.x - clamp(pr.s * 0.5, 0.6, 3), pr.y - hpx * 0.22, clamp(pr.s, 1.2, 6), hpx * 0.22);
        for (let tier = 0; tier < 3; tier++) {
          const ty = pr.y - hpx * (0.18 + tier * 0.27);
          const tw = hpx * (0.52 - tier * 0.13);
          ctx.beginPath();
          ctx.moveTo(pr.x - tw / 2, ty);
          ctx.lineTo(pr.x + tw / 2, ty);
          ctx.lineTo(pr.x, ty - hpx * 0.42);
          ctx.closePath();
          ctx.fillStyle = tier % 2 ? '#2f7046' : '#3a8452';
          ctx.fill();
        }
      }
    } else if (it.kind === 'house') {
      const wall = WALLS[(ref.hue * WALLS.length) | 0];
      const roof = ROOFS[(ref.hue * 7 % 1 * ROOFS.length) | 0];
      const drawn = box(ctx, cam, ref.x, ref.y, ref.z, ref.w, ref.d, ref.hgt, ref.rot, wall, roof);
      if (drawn && pr.depth < 1500) {
        // Lit windows: the town is waking up.
        ctx.fillStyle = 'rgba(255,206,120,0.95)';
        const ws = clamp(pr.s * 1.7, 1, 5);
        for (let i = 0; i < 3; i++) {
          const wx = pr.x + (Math.sin(ref.x * 3 + i * 7) * ref.w * 0.3) * pr.s;
          const wy = pr.y - ref.hgt * pr.s * (0.35 + 0.22 * i);
          ctx.fillRect(wx - ws / 2, wy - ws / 2, ws, ws * 1.25);
        }
      }
    } else if (it.kind === 'rock') {
      const wpx = clamp(pr.s * ref.s, 2, 120), hpx = wpx * 0.55;
      ctx.beginPath();
      ctx.moveTo(pr.x - wpx / 2, pr.y + 2);
      ctx.lineTo(pr.x - wpx * 0.22, pr.y - hpx);
      ctx.lineTo(pr.x + wpx * 0.18, pr.y - hpx * 0.8);
      ctx.lineTo(pr.x + wpx / 2, pr.y + 2);
      ctx.closePath();
      ctx.fillStyle = '#6e625f'; ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,220,0.55)'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pr.x - wpx * 0.62, pr.y + 3);
      ctx.quadraticCurveTo(pr.x, pr.y + 3 + Math.sin(G.t * 2 + ref.x) * 2, pr.x + wpx * 0.62, pr.y + 3);
      ctx.stroke();
    } else if (it.kind === 'boat') {
      const wpx = clamp(pr.s * 17, 3, 110);
      const bob = Math.sin(G.t * 1.6 + ref.x * 0.05) * clamp(pr.s, 0, 3);
      ctx.beginPath();
      ctx.moveTo(pr.x - wpx / 2, pr.y + bob);
      ctx.lineTo(pr.x + wpx / 2, pr.y + bob);
      ctx.lineTo(pr.x + wpx * 0.34, pr.y + wpx * 0.16 + bob);
      ctx.lineTo(pr.x - wpx * 0.34, pr.y + wpx * 0.16 + bob);
      ctx.closePath();
      ctx.fillStyle = ref.hue > 0.5 ? '#a84a38' : '#38607c'; ctx.fill();
      ctx.strokeStyle = '#e8e0cc'; ctx.lineWidth = clamp(pr.s * 0.4, 0.8, 2.6);
      ctx.beginPath(); ctx.moveTo(pr.x, pr.y + bob); ctx.lineTo(pr.x, pr.y - wpx * 0.85 + bob); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pr.x, pr.y - wpx * 0.85 + bob);
      ctx.lineTo(pr.x + wpx * 0.44, pr.y - wpx * 0.06 + bob);
      ctx.lineTo(pr.x, pr.y - wpx * 0.06 + bob);
      ctx.closePath();
      ctx.fillStyle = 'rgba(250,244,226,0.94)'; ctx.fill();
    }
  }
  drawLighthouse(ctx, G, cam, RUNWAY.x - 300, RUNWAY.z + 330, terrainHeight(RUNWAY.x - 300, RUNWAY.z + 330));
  const bay = ISLANDS[6];
  drawLighthouse(ctx, G, cam, bay.x - 260, bay.z + 300, terrainHeight(bay.x - 260, bay.z + 300));
}

function drawClouds(ctx, G, W, H, cam) {
  const sorted = [];
  for (const c of G.scenery.clouds) {
    // Clouds drift with the wind and wrap around the archipelago.
    const wx = ((c.x + G.t * G.wind.x * 2.2 + 3400) % 6800) - 3400;
    const wz = ((c.z + G.t * G.wind.z * 2.2 + 3400) % 6800) - 3400;
    const pr = cam.project(wx, c.y, wz);
    if (!pr || pr.depth > 4600 || pr.x < -420 || pr.x > W + 420) continue;
    sorted.push({ c, pr, wx, wz });
  }
  sorted.sort((a, b) => b.pr.depth - a.pr.depth);
  for (const { c, pr, wx, wz } of sorted) {
    // Shadow on the sea first.
    const sh = cam.project(wx + 60, 0, wz - 40);
    if (sh && pr.depth < 3000) {
      ctx.beginPath();
      ctx.ellipse(sh.x, sh.y, clamp(sh.s * c.s * 0.8, 4, 260), clamp(sh.s * c.s * 0.2, 2, 60), 0, 0, 6.29);
      ctx.fillStyle = 'rgba(16,30,58,0.20)'; ctx.fill();
    }
    const wpx = clamp(pr.s * c.s, 8, 680);
    const fog = clamp(pr.depth / 4600, 0, 0.55);
    ctx.save();
    ctx.globalAlpha = 0.92 - fog;
    const flip = Math.sin(c.seed * 7) > 0 ? 1 : -1;
    ctx.translate(pr.x, pr.y);
    ctx.scale(flip, 1);
    ctx.drawImage(cloudSprite(), -wpx / 2, -wpx * 0.23, wpx, wpx * 0.46);
    ctx.restore();
  }
}

function drawRings(ctx, G, W, H, cam) {
  // Far rings first so the active ring draws on top.
  const order = G.rings.map((r, i) => i).sort((a, b) => {
    const da = (G.rings[a].x - cam.x) ** 2 + (G.rings[a].z - cam.z) ** 2;
    const db = (G.rings[b].x - cam.x) ** 2 + (G.rings[b].z - cam.z) ** 2;
    return db - da;
  });
  for (const idx of order) {
    const ring = G.rings[idx];
    const active = idx === G.ringIdx && !ring.done;
    const centre = cam.project(ring.x, ring.alt, ring.z);
    if (!centre || centre.depth > 5200) continue;
    // Beacon pillar so the next stop reads from across the map.
    if (active) {
      const foot = cam.project(ring.x, Math.max(0, terrainHeight(ring.x, ring.z)), ring.z);
      if (foot) {
        const bw = clamp(centre.s * 7, 2, 46);
        const bg = ctx.createLinearGradient(0, centre.y, 0, foot.y);
        bg.addColorStop(0, 'rgba(255,196,90,0.30)');
        bg.addColorStop(1, 'rgba(255,196,90,0)');
        ctx.fillStyle = bg;
        ctx.fillRect(centre.x - bw / 2, centre.y, bw, foot.y - centre.y);
      }
    }
    // Circle points in the plane facing the approach direction.
    const rx = ring.dirz, rz = -ring.dirx; // right vector of approach
    const pts = [];
    let ok = true;
    for (let i = 0; i <= 44; i++) {
      const a = (i / 44) * Math.PI * 2;
      const pr = cam.project(
        ring.x + rx * Math.cos(a) * ring.r,
        ring.alt + Math.sin(a) * ring.r,
        ring.z + rz * Math.cos(a) * ring.r);
      if (!pr) { ok = false; break; }
      pts.push(pr);
    }
    if (!ok) continue;
    const pulse = active ? 0.75 + 0.25 * Math.sin(G.t * 4.2) : 1;
    const col = ring.done ? '110,230,160' : active ? '255,196,84' : '94,210,220';
    const alpha = ring.done ? 0.4 : active ? 0.98 : 0.5;
    for (const [lw, a] of [[clamp(centre.s * 3.4, 2, 26) * pulse, 0.16 * alpha],
                           [clamp(centre.s * 1.5, 1.2, 11), 0.55 * alpha],
                           [clamp(centre.s * 0.55, 0.8, 4.5), alpha]]) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.strokeStyle = `rgba(${col},${a})`;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    // Lanterns strung around the rim.
    const nL = 12;
    for (let i = 0; i < nL; i++) {
      const p = pts[Math.floor(i / nL * 44)];
      const r = clamp(centre.s * (active ? 2.6 : 1.9), 1.2, 11) * (0.85 + 0.3 * Math.sin(G.t * 3 + i * 1.3));
      drawGlow(ctx, p.x, p.y, r * 2.6, col, 0.85 * alpha);
      ctx.fillStyle = `rgba(255,246,220,${alpha})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.42, 0, 6.29); ctx.fill();
    }
    // Label flag above the ring.
    if (centre.depth < 2600) {
      const topY = Math.min(...pts.map(p => p.y));
      const label = ring.done ? `✓ ${ring.island}` : `${idx + 1} · ${ring.island}`;
      ctx.font = `700 ${clamp(centre.s * 7, 11, 21)}px ${FONT}`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = active ? 'rgba(66,42,10,0.82)' : 'rgba(14,26,44,0.72)';
      roundRect(ctx, centre.x - tw / 2 - 9, topY - 34, tw + 18, 24, 12);
      ctx.fill();
      ctx.strokeStyle = `rgba(${col},0.9)`; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = ring.done ? '#a9ecc4' : active ? '#ffd98a' : '#bfe8ee';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, centre.x, topY - 21);
    }
  }
}

function drawParticles(ctx, G, cam) {
  for (const p of G.particles) {
    const pr = cam.project(p.x, p.y, p.z);
    if (!pr || pr.depth > 2600) continue;
    const a = clamp(p.life / p.maxLife, 0, 1);
    const r = clamp(pr.s * p.size, 0.7, 16);
    if (p.kind === 'spark') {
      ctx.fillStyle = `rgba(255,${190 + (p.hue * 50) | 0},110,${(a * 0.95).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, r, 0, 6.29); ctx.fill();
    } else if (p.kind === 'smoke') {
      ctx.fillStyle = `rgba(70,66,74,${(a * 0.4).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, r * (1.6 - a), 0, 6.29); ctx.fill();
    } else if (p.kind === 'spray') {
      ctx.fillStyle = `rgba(235,246,255,${(a * 0.8).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(pr.x, pr.y, r, 0, 6.29); ctx.fill();
    } else if (p.kind === 'lantern') {
      drawGlow(ctx, pr.x, pr.y, r * 3.2, '255,214,130', a);
      ctx.fillStyle = `rgba(255,244,214,${a})`;
      ctx.beginPath(); ctx.ellipse(pr.x, pr.y, r * 0.62, r * 0.8, 0, 0, 6.29); ctx.fill();
    }
  }
  // Wind streaks rushing past the camera.
  if (G.screen === 'fly' && G.plane.speed > 30) {
    ctx.strokeStyle = 'rgba(255,244,226,0.28)';
    ctx.lineWidth = 1.3;
    const n = Math.floor(G.wind.speed * 2.2);
    for (let i = 0; i < n; i++) {
      const seed = i * 37.7 + Math.floor(G.t * 2.4) * 91.3;
      const sx = ((seed * 53) % 1280), sy = ((seed * 97) % 720);
      const drift = (G.t * 2.4) % 1;
      const x = sx + G.wind.x * drift * 14, y = sy + drift * 26;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - G.wind.x * 3.2, y - 7);
      ctx.stroke();
    }
  }
}

function drawIslandLabels(ctx, G, W, H, cam) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const isl of ISLANDS) {
    const dx = isl.x - cam.x, dz = isl.z - cam.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 700 || dist > 4300) continue;
    const pr = cam.project(isl.x, isl.h + 46, isl.z);
    if (!pr || pr.x < 40 || pr.x > W - 40 || pr.y < 60 || pr.y > H * 0.72) continue;
    const a = clamp(1.25 - dist / 3800, 0.18, 0.8);
    ctx.font = `600 13px ${SERIF}`;
    ctx.fillStyle = `rgba(20,26,48,${a * 0.55})`;
    const tw = ctx.measureText(isl.name.toUpperCase()).width;
    roundRect(ctx, pr.x - tw / 2 - 8, pr.y - 11, tw + 16, 22, 11);
    ctx.fill();
    ctx.fillStyle = `rgba(255,240,216,${a})`;
    ctx.fillText(isl.name.toUpperCase(), pr.x, pr.y + 0.5);
  }
}

// ------------------------------------------------------------------ the plane

function drawPlaneShadow(ctx, G, cam) {
  const p = G.plane;
  const gy = Math.max(0, terrainHeight(p.x, p.z));
  const pr = cam.project(p.x + 14, gy + 0.5, p.z - 10);
  if (!pr) return;
  const hgt = p.alt - gy;
  const a = clamp(0.42 - hgt / 900, 0, 0.42);
  if (a <= 0.01) return;
  const wpx = clamp(pr.s * 15, 6, 240);
  ctx.save();
  ctx.translate(pr.x, pr.y);
  ctx.rotate(-p.roll * 0.4);
  ctx.beginPath();
  ctx.ellipse(0, 0, wpx, wpx * 0.2, 0, 0, 6.29);
  ctx.fillStyle = `rgba(10,22,44,${a})`;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 0, wpx * 0.24, wpx * 0.42, 0, 0, 6.29);
  ctx.fill();
  ctx.restore();
}

// Rear three-quarter view of the mail plane "LS-7": cream fuselage, teal
// wings, glowing lantern pods under each wing, spinning prop blur.
function drawPlaneChase(ctx, G, W, H) {
  const p = G.plane;
  const buffet = G.stall ? Math.sin(G.t * 34) * 3.2 : 0;
  const cx = W / 2 - p.roll * 46 + buffet;
  const cy = H * 0.635 + p.pitch * 90 + Math.sin(G.t * 2.1) * 2.4;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(p.roll * 0.82);
  ctx.scale(1, 1 - Math.abs(p.pitch) * 0.16);
  const S = 1.06;

  // Tailplane + fin (behind, drawn first).
  ctx.fillStyle = '#1d6f74';
  ctx.beginPath();
  ctx.moveTo(-58 * S, 34 * S); ctx.lineTo(58 * S, 34 * S);
  ctx.lineTo(44 * S, 48 * S); ctx.lineTo(-44 * S, 48 * S);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8b64c';
  ctx.fillRect(-58 * S, 34 * S, 12 * S, 13 * S);
  ctx.fillRect(46 * S, 34 * S, 12 * S, 13 * S);
  ctx.beginPath(); // vertical fin
  ctx.moveTo(-4 * S, 40 * S); ctx.quadraticCurveTo(-3 * S, -6 * S, 7 * S, -22 * S);
  ctx.quadraticCurveTo(16 * S, -4 * S, 13 * S, 40 * S);
  ctx.closePath();
  ctx.fillStyle = '#1d6f74'; ctx.fill();
  ctx.fillStyle = '#f3e5c3';
  ctx.font = `700 ${13 * S}px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('7', 5 * S, 6 * S);

  // Main wing with dihedral, teal top, cream underside edge, amber tips.
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 16 * S, -6 * S);
    ctx.lineTo(side * 196 * S, -34 * S);
    ctx.quadraticCurveTo(side * 208 * S, -32 * S, side * 206 * S, -22 * S);
    ctx.lineTo(side * 188 * S, -8 * S);
    ctx.lineTo(side * 20 * S, 14 * S);
    ctx.closePath();
    const wg = ctx.createLinearGradient(0, -36 * S, 0, 16 * S);
    wg.addColorStop(0, '#2a8a8c'); wg.addColorStop(0.7, '#1d6f74'); wg.addColorStop(1, '#17565e');
    ctx.fillStyle = wg; ctx.fill();
    ctx.strokeStyle = 'rgba(10,40,46,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
    // Amber tip + navigation light.
    ctx.beginPath();
    ctx.moveTo(side * 182 * S, -31 * S); ctx.lineTo(side * 196 * S, -34 * S);
    ctx.quadraticCurveTo(side * 208 * S, -32 * S, side * 206 * S, -22 * S);
    ctx.lineTo(side * 188 * S, -8 * S); ctx.lineTo(side * 176 * S, -10 * S);
    ctx.closePath();
    ctx.fillStyle = '#e8b64c'; ctx.fill();
    const navCol = side < 0 ? '255,80,70' : '90,255,150';
    const blink = 0.55 + 0.45 * Math.sin(G.t * 5 + (side < 0 ? 0 : 2.2));
    drawGlow(ctx, side * 200 * S, -24 * S, 17 * S, navCol, 0.9 * blink);
    // Aileron hinge line + rib shading.
    ctx.strokeStyle = 'rgba(8,44,50,0.4)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(side * 60 * S, -2 * S); ctx.lineTo(side * 186 * S, -18 * S);
    ctx.stroke();
    for (let i = 1; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(side * (30 + i * 38) * S, (-10 - i * 4.6) * S);
      ctx.lineTo(side * (30 + i * 38) * S, (10 - i * 3.4) * S);
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.stroke();
    }
  }

  // Lantern cargo pods slung under the wings: one lit lantern per parcel.
  const perSide = Math.ceil(G.cargo / 2);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const lx = side * (62 + i * 21) * S, ly = (2 - i * 2.6) * S;
      const carried = (side < 0 ? i : i + 6) < G.cargo || (side > 0 && i < G.cargo - perSide);
      ctx.strokeStyle = 'rgba(30,30,36,0.8)'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(lx, ly - 8 * S); ctx.lineTo(lx, ly); ctx.stroke();
      if (carried) {
        const flick = 0.82 + 0.18 * Math.sin(G.t * 7 + i * 2.1 + side);
        drawGlow(ctx, lx, ly + 8 * S, 21 * S, '255,205,120', 0.85 * flick);
        ctx.beginPath();
        ctx.ellipse(lx, ly + 8 * S, 6.4 * S, 8.2 * S, 0, 0, 6.29);
        ctx.fillStyle = '#ffd98a'; ctx.fill();
        ctx.strokeStyle = '#b97e2e'; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(lx, ly + 8 * S, 3.4 * S, 8.2 * S, 0, 0, 6.29);
        ctx.strokeStyle = 'rgba(185,126,46,0.65)'; ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.ellipse(lx, ly + 8 * S, 5.4 * S, 7 * S, 0, 0, 6.29);
        ctx.fillStyle = 'rgba(120,116,110,0.55)'; ctx.fill();
      }
    }
  }

  // Fuselage: tapered body from tail (near) to engine cowl (far).
  const fg = ctx.createLinearGradient(-34 * S, 0, 34 * S, 0);
  fg.addColorStop(0, '#c9b48e');
  fg.addColorStop(0.32, '#f3e5c3');
  fg.addColorStop(0.62, '#fbf2da');
  fg.addColorStop(1, '#b7a37e');
  ctx.beginPath();
  ctx.moveTo(-13 * S, 52 * S);
  ctx.quadraticCurveTo(-30 * S, 18 * S, -27 * S, -18 * S);
  ctx.quadraticCurveTo(-24 * S, -52 * S, -13 * S, -72 * S);
  ctx.lineTo(13 * S, -72 * S);
  ctx.quadraticCurveTo(24 * S, -52 * S, 27 * S, -18 * S);
  ctx.quadraticCurveTo(30 * S, 18 * S, 13 * S, 52 * S);
  ctx.quadraticCurveTo(0, 60 * S, -13 * S, 52 * S);
  ctx.closePath();
  ctx.fillStyle = fg; ctx.fill();
  ctx.strokeStyle = 'rgba(90,70,40,0.5)'; ctx.lineWidth = 1.6; ctx.stroke();
  // Teal cheatline + registration.
  ctx.beginPath();
  ctx.moveTo(-27 * S, -2 * S); ctx.quadraticCurveTo(0, 8 * S, 27 * S, -2 * S);
  ctx.lineTo(26 * S, 8 * S); ctx.quadraticCurveTo(0, 18 * S, -26 * S, 8 * S);
  ctx.closePath();
  ctx.fillStyle = '#1d6f74'; ctx.fill();
  ctx.fillStyle = '#7a5c2e';
  ctx.font = `700 ${12 * S}px ${FONT}`;
  ctx.fillText('LS-7', 0, 34 * S);

  // Canopy glass with dawn reflection + pilot silhouette.
  ctx.beginPath();
  ctx.ellipse(0, -34 * S, 15 * S, 21 * S, 0, 0, 6.29);
  const cg = ctx.createLinearGradient(-14 * S, -54 * S, 14 * S, -14 * S);
  cg.addColorStop(0, '#ffd9a0'); cg.addColorStop(0.45, '#7fa8c8'); cg.addColorStop(1, '#33506e');
  ctx.fillStyle = cg; ctx.fill();
  ctx.strokeStyle = '#8a6f42'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -30 * S, 6.4 * S, 0, 6.29);
  ctx.fillStyle = 'rgba(38,34,44,0.85)'; ctx.fill(); // pilot head + cap
  ctx.fillRect(-7 * S, -37 * S, 14 * S, 3.4 * S);
  ctx.beginPath();
  ctx.ellipse(-5 * S, -44 * S, 5 * S, 9 * S, -0.5, 0, 6.29);
  ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fill();

  // Engine cowl + prop blur disc + spinner.
  ctx.beginPath();
  ctx.ellipse(0, -74 * S, 17 * S, 11 * S, 0, 0, 6.29);
  ctx.fillStyle = '#17565e'; ctx.fill();
  const propR = 56 * S;
  ctx.save();
  ctx.translate(0, -80 * S);
  ctx.scale(1, 0.34);
  const pg = ctx.createRadialGradient(0, 0, propR * 0.12, 0, 0, propR);
  pg.addColorStop(0, 'rgba(40,36,40,0.05)');
  pg.addColorStop(0.78, `rgba(52,46,48,${0.1 + p.throttle * 0.16})`);
  pg.addColorStop(0.96, `rgba(30,28,32,${0.28 + p.throttle * 0.3})`);
  pg.addColorStop(1, 'rgba(30,28,32,0)');
  ctx.fillStyle = pg;
  ctx.beginPath(); ctx.arc(0, 0, propR, 0, 6.29); ctx.fill();
  // Two blade ghosts sweeping.
  for (let i = 0; i < 2; i++) {
    const a = G.t * (14 + p.throttle * 46) + i * Math.PI;
    ctx.save(); ctx.rotate(a);
    ctx.fillStyle = `rgba(36,32,36,${0.34 - p.throttle * 0.14})`;
    ctx.beginPath();
    ctx.ellipse(0, -propR * 0.55, 4.6 * S, propR * 0.46, 0, 0, 6.29);
    ctx.fill();
    ctx.fillStyle = '#e8b64c';
    ctx.fillRect(-4.6 * S, -propR * 0.98, 9.2 * S, propR * 0.09);
    ctx.restore();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(0, -80 * S, 6 * S, 0, 6.29);
  ctx.fillStyle = '#e8b64c'; ctx.fill();
  ctx.strokeStyle = '#a87c28'; ctx.lineWidth = 1.4; ctx.stroke();

  // Fixed gear + wheel spats.
  for (const side of [-1, 1]) {
    ctx.strokeStyle = '#4a4238'; ctx.lineWidth = 3.4 * S;
    ctx.beginPath();
    ctx.moveTo(side * 18 * S, 12 * S); ctx.lineTo(side * 34 * S, 44 * S);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(side * 36 * S, 50 * S, 8 * S, 13 * S, side * 0.12, 0, 6.29);
    ctx.fillStyle = '#1d6f74'; ctx.fill();
    ctx.strokeStyle = 'rgba(10,40,46,0.6)'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------- cockpit

function gauge(ctx, x, y, r, label, value01, text, redFrom = null) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29);
  ctx.fillStyle = '#141a26'; ctx.fill();
  ctx.strokeStyle = '#8a7a58'; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, r - 4, 0, 6.29);
  ctx.strokeStyle = 'rgba(255,196,110,0.25)'; ctx.lineWidth = 1; ctx.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (a1 - a0) * (i / 10);
    const inner = i % 5 === 0 ? r - 13 : r - 9;
    ctx.strokeStyle = redFrom !== null && i / 10 >= redFrom ? '#ff6a55' : '#e8dcc0';
    ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
    ctx.lineTo(x + Math.cos(a) * (r - 5), y + Math.sin(a) * (r - 5));
    ctx.stroke();
  }
  const na = a0 + (a1 - a0) * clamp(value01, 0, 1);
  ctx.strokeStyle = '#ffb84d'; ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - Math.cos(na) * 6, y - Math.sin(na) * 6);
  ctx.lineTo(x + Math.cos(na) * (r - 11), y + Math.sin(na) * (r - 11));
  ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 4.4, 0, 6.29);
  ctx.fillStyle = '#e8b64c'; ctx.fill();
  ctx.fillStyle = '#cdbd97';
  ctx.font = `700 10px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + r * 0.52);
  ctx.fillStyle = '#ffe9bd';
  ctx.font = `700 15px ${FONT}`;
  ctx.fillText(text, x, y - r * 0.42);
}

function drawCockpit(ctx, G, W, H) {
  const p = G.plane;
  // Nose cowl + prop blur ahead.
  ctx.save();
  ctx.translate(W / 2, H * 0.66 + p.pitch * 60);
  ctx.beginPath();
  ctx.moveTo(-150, 190); ctx.quadraticCurveTo(-96, -6, -34, -34);
  ctx.lineTo(34, -34); ctx.quadraticCurveTo(96, -6, 150, 190);
  ctx.closePath();
  const ng = ctx.createLinearGradient(-150, 0, 150, 0);
  ng.addColorStop(0, '#14474e'); ng.addColorStop(0.5, '#22727a'); ng.addColorStop(1, '#123f45');
  ctx.fillStyle = ng; ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,170,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(0, 190); ctx.stroke();
  ctx.save();
  ctx.translate(0, -44); ctx.scale(1, 0.9);
  const pg = ctx.createRadialGradient(0, 0, 16, 0, 0, 158);
  pg.addColorStop(0.8, `rgba(40,36,40,${0.02 + p.throttle * 0.04})`);
  pg.addColorStop(0.97, `rgba(28,26,30,${0.2 + p.throttle * 0.18})`);
  pg.addColorStop(1, 'rgba(28,26,30,0)');
  ctx.fillStyle = pg;
  ctx.beginPath(); ctx.arc(0, 0, 158, 0, 6.29); ctx.fill();
  ctx.restore();
  ctx.restore();

  // Windshield pillars + top frame.
  ctx.fillStyle = '#1a2233';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(120, 0); ctx.lineTo(215, H * 0.72); ctx.lineTo(0, H * 0.78);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W, 0); ctx.lineTo(W - 120, 0); ctx.lineTo(W - 215, H * 0.72); ctx.lineTo(W, H * 0.78);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, W, 34);
  ctx.fillStyle = 'rgba(255,196,110,0.16)';
  ctx.fillRect(0, 34, W, 3);
  // Rivets.
  ctx.fillStyle = '#5a6a84';
  for (let i = 0; i < 9; i++) {
    ctx.beginPath(); ctx.arc(26 + i * 12, 52 + i * 56, 2.6, 0, 6.29); ctx.fill();
    ctx.beginPath(); ctx.arc(W - 26 - i * 12, 52 + i * 56, 2.6, 0, 6.29); ctx.fill();
  }

  // Instrument panel: dark leather, amber backlight.
  const panelY = H * 0.695;
  const pg2 = ctx.createLinearGradient(0, panelY, 0, H);
  pg2.addColorStop(0, '#2b3040'); pg2.addColorStop(0.14, '#1d2331'); pg2.addColorStop(1, '#121722');
  ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, panelY + 44);
  ctx.quadraticCurveTo(W * 0.5, panelY - 52, W, panelY + 44);
  ctx.lineTo(W, H); ctx.closePath();
  ctx.fillStyle = pg2; ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.4)'; ctx.lineWidth = 2; ctx.stroke();
  const glow = ctx.createRadialGradient(W / 2, H * 0.86, 40, W / 2, H * 0.86, W * 0.42);
  glow.addColorStop(0, 'rgba(255,180,90,0.14)');
  glow.addColorStop(1, 'rgba(255,180,90,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, panelY - 60, W, H - panelY + 60);

  const gy = H * 0.845, R = 57;
  const hdg = ((p.heading * 180 / Math.PI) % 360 + 360) % 360;
  gauge(ctx, W / 2 - 330, gy, R, 'AIRSPEED KT', p.speed * 1.94 / 180, String(Math.round(p.speed * 1.94)), 0.86);
  gauge(ctx, W / 2 - 198, gy, R, 'ALTITUDE FT', p.alt * 3.281 / 1600, String(Math.round(p.alt * 3.281)));
  // Artificial horizon.
  ctx.save();
  ctx.beginPath(); ctx.arc(W / 2 - 66, gy, R, 0, 6.29); ctx.clip();
  ctx.translate(W / 2 - 66, gy);
  ctx.rotate(-p.roll);
  ctx.fillStyle = '#4a7fb8'; ctx.fillRect(-R, -R + p.pitch * 90, R * 2, R * 2);
  ctx.fillStyle = '#8a613c'; ctx.fillRect(-R, p.pitch * 90, R * 2, R * 2);
  ctx.strokeStyle = '#fff2d8'; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(-R, p.pitch * 90); ctx.lineTo(R, p.pitch * 90); ctx.stroke();
  ctx.restore();
  ctx.beginPath(); ctx.arc(W / 2 - 66, gy, R, 0, 6.29);
  ctx.strokeStyle = '#8a7a58'; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.strokeStyle = '#ffb84d'; ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 96, gy); ctx.lineTo(W / 2 - 76, gy);
  ctx.lineTo(W / 2 - 66, gy + 7); ctx.lineTo(W / 2 - 56, gy); ctx.lineTo(W / 2 - 36, gy);
  ctx.stroke();
  ctx.fillStyle = '#cdbd97'; ctx.font = `700 10px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('ATTITUDE', W / 2 - 66, gy + R * 0.52);

  gauge(ctx, W / 2 + 66, gy, R, 'HEADING', hdg / 360, `${String(Math.round(hdg)).padStart(3, '0')}° ${compassOf(hdg)}`);
  gauge(ctx, W / 2 + 198, gy, R, 'FUEL', G.fuel / 100, `${Math.round(G.fuel)}%`, null);
  gauge(ctx, W / 2 + 330, gy, R, 'ENGINE HEAT', G.heat / 100, `${Math.round(G.heat)}%`, 0.78);

  // Warning lamps, lit.
  const lamps = [
    ['STALL', G.stall, '#ff5040'],
    ['OVERHEAT', G.overheated || G.heat > 82, '#ff8a3c'],
    ['LOW FUEL', G.fuel < 22, '#ffc44d'],
    ['CARGO', G.cargo > 0, '#7fe0a8'],
  ];
  lamps.forEach(([label, on, col], i) => {
    const lx = W / 2 - 168 + i * 112, ly = panelY + 26;
    roundRect(ctx, lx - 48, ly - 13, 96, 26, 6);
    ctx.fillStyle = on ? col : '#232a3a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,170,0.35)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = on ? '#241408' : '#66738c';
    ctx.font = `800 12px ${FONT}`;
    ctx.fillText(label, lx, ly + 0.5);
  });

  // Yoke that moves with your inputs.
  ctx.save();
  ctx.translate(W / 2, H * 0.985);
  ctx.rotate(p.roll * 0.9);
  ctx.translate(0, -p.pitch * 34);
  ctx.strokeStyle = '#0e1119'; ctx.lineWidth = 15; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-118, 6); ctx.quadraticCurveTo(-70, -34, 0, -30);
  ctx.quadraticCurveTo(70, -34, 118, 6);
  ctx.stroke();
  ctx.strokeStyle = '#3a4358'; ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-118, 2); ctx.quadraticCurveTo(-70, -38, 0, -34);
  ctx.quadraticCurveTo(70, -38, 118, 2);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -28, 17, 0, 6.29);
  ctx.fillStyle = '#232a3a'; ctx.fill();
  ctx.strokeStyle = '#e8b64c'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#ffd98a'; ctx.font = `800 13px ${FONT}`;
  ctx.fillText('7', 0, -27);
  ctx.restore();

  // Throttle quadrant on the right.
  const tx = W - 118, ty0 = H * 0.72, ty1 = H * 0.94;
  roundRect(ctx, tx - 30, ty0 - 16, 60, ty1 - ty0 + 44, 10);
  ctx.fillStyle = 'rgba(18,23,34,0.92)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,196,110,0.4)'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.strokeStyle = '#4a5670'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(tx, ty0 + 8); ctx.lineTo(tx, ty1); ctx.stroke();
  const leverY = lerp(ty1, ty0 + 8, p.throttle);
  ctx.strokeStyle = '#c8cfdc'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(tx, ty1 + 12); ctx.lineTo(tx, leverY); ctx.stroke();
  ctx.beginPath(); ctx.arc(tx, leverY, 13, 0, 6.29);
  ctx.fillStyle = '#c8402f'; ctx.fill();
  ctx.strokeStyle = '#7e2418'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#cdbd97'; ctx.font = `700 10px ${FONT}`;
  ctx.fillText('THROTTLE', tx, ty1 + 24);
  ctx.fillStyle = '#ffe9bd'; ctx.font = `800 15px ${FONT}`;
  ctx.fillText(`${Math.round(p.throttle * 100)}%`, tx, ty0 - 26);
}

// ----------------------------------------------------------------------- HUD

function panel(ctx, x, y, w, h, alpha = 0.62) {
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = `rgba(13,20,38,${alpha})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.38)';
  ctx.lineWidth = 1.3;
  ctx.stroke();
}

function bar(ctx, x, y, w, h, frac, col, warnFrac = null) {
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  const f = clamp(frac, 0, 1);
  if (f > 0.01) {
    roundRect(ctx, x, y, Math.max(h, w * f), h, h / 2);
    ctx.fillStyle = warnFrac !== null && frac >= warnFrac ? '#ff6a4a' : col;
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,230,190,0.35)';
  ctx.lineWidth = 1;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.stroke();
}

function fmtTime(s) {
  s = Math.max(0, Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function drawCompassTape(ctx, G, W) {
  const hdg = ((G.plane.heading * 180 / Math.PI) % 360 + 360) % 360;
  const tw = 430, tx = W / 2 - tw / 2, ty = 14;
  panel(ctx, tx, ty, tw, 46, 0.55);
  ctx.save();
  roundRect(ctx, tx + 3, ty + 3, tw - 6, 40, 9);
  ctx.clip();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let d = -70; d <= 70; d += 5) {
    const deg = Math.round((hdg + d) / 5) * 5;
    const off = ((deg - hdg + 540) % 360) - 180;
    const x = W / 2 + off * 3.1;
    const norm = ((deg % 360) + 360) % 360;
    if (norm % 45 === 0) {
      ctx.fillStyle = norm === 0 ? '#ffb84d' : '#ffe9bd';
      ctx.font = `800 17px ${FONT}`;
      ctx.fillText(compassOf(norm), x, ty + 17);
      ctx.fillRect(x - 1, ty + 30, 2, 9);
    } else if (norm % 15 === 0) {
      ctx.fillStyle = 'rgba(255,233,189,0.75)';
      ctx.font = `600 11px ${FONT}`;
      ctx.fillText(String(Math.round(norm / 10) % 36).padStart(2, '0'), x, ty + 17);
      ctx.fillRect(x - 0.75, ty + 31, 1.5, 7);
    } else {
      ctx.fillStyle = 'rgba(255,233,189,0.4)';
      ctx.fillRect(x - 0.75, ty + 33, 1.5, 5);
    }
  }
  // Next-ring bug on the tape.
  const target = G.ringIdx < G.rings.length ? G.rings[G.ringIdx] : RUNWAY;
  const tBearing = ((Math.atan2(target.x - G.plane.x, target.z - G.plane.z) * 180 / Math.PI) % 360 + 360) % 360;
  const tOff = ((tBearing - hdg + 540) % 360) - 180;
  if (Math.abs(tOff) < 66) {
    const x = W / 2 + tOff * 3.1;
    ctx.beginPath();
    ctx.moveTo(x, ty + 40); ctx.lineTo(x - 7, ty + 30); ctx.lineTo(x + 7, ty + 30);
    ctx.closePath();
    ctx.fillStyle = '#ffc44d'; ctx.fill();
  }
  ctx.restore();
  // Centre readout.
  ctx.beginPath();
  ctx.moveTo(W / 2, ty + 46); ctx.lineTo(W / 2 - 8, ty + 58); ctx.lineTo(W / 2 + 8, ty + 58);
  ctx.closePath();
  ctx.fillStyle = '#ffc44d'; ctx.fill();
  panel(ctx, W / 2 - 44, ty + 58, 88, 26, 0.62);
  ctx.fillStyle = '#ffe9bd';
  ctx.font = `800 16px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(`${String(Math.round(hdg)).padStart(3, '0')}° ${compassOf(hdg)}`, W / 2, ty + 71.5);
}

function drawMinimap(ctx, G, W, H) {
  const cx = W - 104, cy = H - 122, R = 86;
  ctx.beginPath(); ctx.arc(cx, cy, R + 7, 0, 6.29);
  ctx.fillStyle = 'rgba(13,20,38,0.68)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.5)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.29); ctx.clip();
  const sea = ctx.createRadialGradient(cx, cy, 6, cx, cy, R);
  sea.addColorStop(0, '#274a74'); sea.addColorStop(1, '#16294a');
  ctx.fillStyle = sea;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  const SCALE = R / 2900;
  const mx = (x) => cx + (x - G.plane.x) * SCALE;
  const mz = (z) => cy - (z - G.plane.z) * SCALE;
  for (const isl of ISLANDS) {
    ctx.beginPath();
    ctx.ellipse(mx(isl.x), mz(isl.z), isl.r * SCALE, isl.r * SCALE * 0.86, 0, 0, 6.29);
    ctx.fillStyle = isl.kind === 'peak' ? '#7d8a72' : '#4d8a58';
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,201,143,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
  }
  // Route line through remaining rings.
  ctx.strokeStyle = 'rgba(255,196,84,0.75)';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  for (let i = G.ringIdx; i < G.rings.length; i++) ctx.lineTo(mx(G.rings[i].x), mz(G.rings[i].z));
  if (G.ringIdx >= G.rings.length) ctx.lineTo(mx(RUNWAY.x), mz(RUNWAY.z));
  ctx.stroke();
  ctx.setLineDash([]);
  G.rings.forEach((r, i) => {
    ctx.beginPath(); ctx.arc(mx(r.x), mz(r.z), i === G.ringIdx ? 6 : 4.4, 0, 6.29);
    ctx.fillStyle = r.done ? '#6fe39a' : i === G.ringIdx ? '#ffc44d' : '#5ed2dc';
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,18,34,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = '#12203a';
    ctx.font = `800 8px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), mx(r.x), mz(r.z) + 0.5);
  });
  // Runway tick.
  ctx.save();
  ctx.translate(mx(RUNWAY.x), mz(RUNWAY.z));
  ctx.fillStyle = '#f2e8ce';
  ctx.fillRect(-2, -9, 4, 18);
  ctx.restore();
  // Plane arrow.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(G.plane.heading);
  ctx.beginPath();
  ctx.moveTo(0, -11); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8);
  ctx.closePath();
  ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.strokeStyle = '#b97e2e'; ctx.lineWidth = 1.4; ctx.stroke();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = '#ffe9bd';
  ctx.font = `800 13px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('N', cx, cy - R - 1);
  // Wind readout under the map.
  const w = G.wind;
  const wDeg = ((Math.atan2(w.x, w.z) * 180 / Math.PI) % 360 + 360) % 360;
  ctx.font = `700 12.5px ${FONT}`;
  ctx.fillStyle = w.speed > 9 ? '#ffb09a' : '#cfe4f2';
  ctx.fillText(`WIND ${compassOf(wDeg)} ${w.speed.toFixed(0)} m/s${w.gusting ? ' GUSTING' : ''}`, cx, cy + R + 22);
}

function drawHUD(ctx, G, W, H, cam) {
  const p = G.plane;
  drawCompassTape(ctx, G, W);

  // Top-left: route, score, clock.
  panel(ctx, 16, 14, 252, 96);
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffd98a';
  ctx.font = `800 17px ${SERIF}`;
  ctx.fillText(G.route.name.toUpperCase(), 32, 36);
  ctx.fillStyle = '#e8f0fa';
  ctx.font = `700 14px ${FONT}`;
  const delivered = G.rings.filter(r => r.done).length;
  ctx.fillText(`Lanterns  ${delivered} / ${G.rings.length}`, 32, 60);
  ctx.fillText(`Score  ${Math.round(G.score).toLocaleString('en-US')}`, 32, 82);
  ctx.textAlign = 'right';
  ctx.fillStyle = G.timeLeft < 45 ? '#ff9a7a' : '#ffe9bd';
  ctx.font = `800 21px ${FONT}`;
  ctx.fillText(fmtTime(G.timeLeft), 252, 38);
  ctx.fillStyle = 'rgba(232,240,250,0.75)';
  ctx.font = `600 11px ${FONT}`;
  ctx.fillText('DAYLIGHT LEFT', 252, 58);
  ctx.fillText(G.view === 'cockpit' ? 'COCKPIT · C' : 'CHASE · C', 252, 82);

  // Left flight tapes: speed + altitude, big and readable.
  const tape = (x, label, value, unit, frac, col) => {
    panel(ctx, x, H * 0.34, 104, 128, 0.55);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,233,189,0.8)';
    ctx.font = `700 11px ${FONT}`;
    ctx.fillText(label, x + 52, H * 0.34 + 18);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 30px ${FONT}`;
    ctx.fillText(value, x + 52, H * 0.34 + 48);
    ctx.fillStyle = 'rgba(232,240,250,0.8)';
    ctx.font = `600 11.5px ${FONT}`;
    ctx.fillText(unit, x + 52, H * 0.34 + 72);
    bar(ctx, x + 14, H * 0.34 + 92, 76, 9, frac, col);
  };
  tape(16, 'SPEED', String(Math.round(p.speed * 1.94)), 'knots', p.speed / 92, p.speed < 30 ? '#ff8a5a' : '#7fd4e8');
  tape(132, 'ALTITUDE', String(Math.round(p.alt * 3.281)), 'feet', p.alt / 520, '#a8e6a1');
  // Vertical speed needle under the tapes.
  panel(ctx, 16, H * 0.34 + 138, 220, 34, 0.5);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,233,189,0.85)';
  ctx.font = `700 11.5px ${FONT}`;
  ctx.fillText('VERTICAL', 30, H * 0.34 + 155);
  ctx.textAlign = 'right';
  ctx.fillStyle = p.vy < -7 ? '#ff9a7a' : '#e8f0fa';
  ctx.font = `800 15px ${FONT}`;
  ctx.fillText(`${p.vy >= 0 ? '+' : ''}${Math.round(p.vy * 196.85)} ft/min`, 222, H * 0.34 + 155);

  // Right: route manifest.
  const rw = 248, rx = W - rw - 16, ry = 14;
  const rh = 44 + G.rings.length * 25 + 34;
  panel(ctx, rx, ry, rw, rh, 0.58);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd98a';
  ctx.font = `800 14px ${SERIF}`;
  ctx.fillText('MANIFEST', rx + 16, ry + 22);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(232,240,250,0.75)';
  ctx.font = `600 11px ${FONT}`;
  ctx.fillText(`${G.cargo} lantern${G.cargo === 1 ? '' : 's'} aboard`, rx + rw - 14, ry + 22);
  G.rings.forEach((r, i) => {
    const y = ry + 48 + i * 25;
    const active = i === G.ringIdx;
    if (active) {
      roundRect(ctx, rx + 8, y - 11, rw - 16, 22, 7);
      ctx.fillStyle = 'rgba(255,196,84,0.22)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,196,84,0.65)'; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(rx + 24, y, 8.5, 0, 6.29);
    ctx.fillStyle = r.done ? '#3f9e63' : active ? '#ffc44d' : 'rgba(94,210,220,0.35)';
    ctx.fill();
    ctx.fillStyle = r.done || active ? '#16233c' : '#bfe8ee';
    ctx.font = `800 10.5px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(r.done ? '✓' : String(i + 1), rx + 24, y + 0.5);
    ctx.textAlign = 'left';
    ctx.fillStyle = r.done ? 'rgba(200,230,210,0.65)' : active ? '#ffe9bd' : 'rgba(232,240,250,0.85)';
    ctx.font = `${active ? '700' : '600'} 13px ${FONT}`;
    ctx.fillText(r.label, rx + 42, y + 0.5);
    if (r.done) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#a9ecc4';
      ctx.font = `700 11.5px ${FONT}`;
      ctx.fillText(`${Math.round(r.precision * 100)}%`, rx + rw - 14, y + 0.5);
    }
  });
  const homeY = ry + 48 + G.rings.length * 25 + 4;
  ctx.textAlign = 'left';
  ctx.fillStyle = G.ringIdx >= G.rings.length ? '#ffe9bd' : 'rgba(232,240,250,0.6)';
  ctx.font = `700 13px ${FONT}`;
  ctx.fillText('⌂  Land at Home Isle strip', rx + 16, homeY);

  // Bottom-left: engine + cargo state (cockpit gauges cover this).
  if (G.view !== 'cockpit') {
  const bx = 16, by = H - 148;
  panel(ctx, bx, by, 300, 132, 0.6);
  const row = (y, label, frac, col, text, warnFrom) => {
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,233,189,0.88)';
    ctx.font = `700 11.5px ${FONT}`;
    ctx.fillText(label, bx + 16, y);
    bar(ctx, bx + 96, y - 6, 128, 11, frac, col, warnFrom);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e8f0fa';
    ctx.font = `800 13px ${FONT}`;
    ctx.fillText(text, bx + 284, y);
  };
  row(by + 24, 'THROTTLE', p.throttle, '#ffc44d', `${Math.round(p.throttle * 100)}%`);
  row(by + 50, 'FUEL', G.fuel / 100, G.fuel < 22 ? '#ff8a5a' : '#7fd4e8', `${Math.round(G.fuel)}%`);
  row(by + 76, 'HEAT', G.heat / 100, '#ff9a5a', `${Math.round(G.heat)}%`, 0.82);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,233,189,0.88)';
  ctx.font = `700 11.5px ${FONT}`;
  ctx.fillText('CARGO', bx + 16, by + 104);
  for (let i = 0; i < G.route.cargo; i++) {
    const lx = bx + 104 + i * Math.min(17, 148 / G.route.cargo), ly = by + 104;
    if (i < G.cargo) {
      drawGlow(ctx, lx, ly, 11, '255,205,120', 0.9);
      ctx.beginPath(); ctx.ellipse(lx, ly, 4.6, 6, 0, 0, 6.29);
      ctx.fillStyle = '#ffd98a'; ctx.fill();
      ctx.strokeStyle = '#b97e2e'; ctx.lineWidth = 1; ctx.stroke();
    } else {
      ctx.beginPath(); ctx.ellipse(lx, ly, 4.2, 5.6, 0, 0, 6.29);
      ctx.strokeStyle = 'rgba(200,210,225,0.4)'; ctx.lineWidth = 1.2; ctx.stroke();
    }
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#e8f0fa';
  ctx.font = `800 13px ${FONT}`;
  ctx.fillText(`${G.cargo} aboard`, bx + 284, by + 104);

  drawMinimap(ctx, G, W, H);
  }

  // Centre reticle + guidance arrow to the next stop.
  const cx = W / 2, cy = H * 0.47;
  ctx.strokeStyle = 'rgba(255,240,214,0.75)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - 9, cy);
  ctx.moveTo(cx + 9, cy); ctx.lineTo(cx + 26, cy);
  ctx.moveTo(cx, cy - 26); ctx.lineTo(cx, cy - 9);
  ctx.moveTo(cx, cy + 9); ctx.lineTo(cx, cy + 26);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 3, 0, 6.29);
  ctx.fillStyle = 'rgba(255,240,214,0.9)'; ctx.fill();

  const target = G.ringIdx < G.rings.length ? G.rings[G.ringIdx] : { x: RUNWAY.x, z: RUNWAY.z, alt: RUNWAY.alt, label: 'Home Isle strip' };
  const dist = Math.hypot(target.x - p.x, target.z - p.z);
  const rel = cam.bearingTo(target.x, target.z);
  const altDiff = target.alt - p.alt;
  // Arrow on a ring around the reticle points where to turn/climb.
  const ax = cx + Math.sin(rel) * 74, ay = cy - clamp(altDiff / 130, -1, 1) * 54 - Math.cos(rel) * 6;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(rel);
  ctx.beginPath();
  ctx.moveTo(0, -13); ctx.lineTo(8, 8); ctx.lineTo(0, 3); ctx.lineTo(-8, 8);
  ctx.closePath();
  ctx.fillStyle = '#ffc44d'; ctx.fill();
  ctx.strokeStyle = 'rgba(90,55,5,0.8)'; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.restore();
  panel(ctx, cx - 118, cy + 92, 236, 30, 0.55);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9bd';
  ctx.font = `700 13.5px ${FONT}`;
  ctx.fillText(`${target.label} · ${dist >= 1000 ? (dist / 1000).toFixed(1) + ' km' : Math.round(dist) + ' m'}${Math.abs(altDiff) > 18 ? (altDiff > 0 ? ' · climb' : ' · descend') : ''}`, cx, cy + 107.5);

  // Warnings + transient message.
  const warn = G.stall ? 'STALL — nose down, add power'
    : G.overheated ? 'ENGINE OVERHEATED — throttle back, dive to cool'
    : G.heat > 84 ? 'ENGINE HOT'
    : G.fuel <= 0 ? 'FUEL EMPTY — glide for the strip'
    : G.fuel < 16 ? 'LOW FUEL — land at Home Isle to refuel'
    : null;
  if (warn && Math.sin(G.t * 7) > -0.35) {
    ctx.font = `800 19px ${FONT}`;
    const tw = ctx.measureText(warn).width;
    roundRect(ctx, cx - tw / 2 - 18, H * 0.2, tw + 36, 38, 10);
    ctx.fillStyle = 'rgba(120,26,16,0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,150,110,0.9)'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#ffe2d2';
    ctx.textAlign = 'center';
    ctx.fillText(warn, cx, H * 0.2 + 20);
  }
  if (G.msg && G.msgT > 0) {
    const a = clamp(G.msgT, 0, 1);
    ctx.font = `800 25px ${SERIF}`;
    const tw = ctx.measureText(G.msg).width;
    roundRect(ctx, cx - tw / 2 - 24, H * 0.285, tw + 48, 48, 14);
    ctx.fillStyle = `rgba(20,34,24,${0.78 * a})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(150,240,180,${0.8 * a})`; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = `rgba(226,255,232,${a})`;
    ctx.textAlign = 'center';
    ctx.fillText(G.msg, cx, H * 0.285 + 25);
    if (G.msgSub) {
      ctx.font = `600 14.5px ${FONT}`;
      ctx.fillStyle = `rgba(255,240,214,${a})`;
      ctx.fillText(G.msgSub, cx, H * 0.285 + 66);
    }
  }
  if (G.servicing > 0) {
    panel(ctx, cx - 170, H * 0.66, 340, 52, 0.72);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe9bd';
    ctx.font = `800 17px ${FONT}`;
    ctx.fillText('Ground crew: fuel + lanterns…', cx, H * 0.66 + 20);
    bar(ctx, cx - 140, H * 0.66 + 34, 280, 9, 1 - G.servicing / 2.6, '#ffc44d');
  }
  // Controls hint, fades once you're properly airborne.
  if (G.elapsed < 26 && G.screen === 'fly') {
    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(240,246,255,${clamp(1 - G.elapsed / 26, 0, 0.92)})`;
    ctx.font = `600 14px ${FONT}`;
    ctx.fillText('A/D or ←/→ bank · W/S climb & dive · Shift/Ctrl throttle · mouse steers · C cockpit · P pause', cx, H - 18);
  }
}

// ------------------------------------------------------------------- screens

function vignette(ctx, W, H) {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.98);
  g.addColorStop(0, 'rgba(8,10,24,0)');
  g.addColorStop(1, 'rgba(8,10,24,0.42)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

function drawTitle(ctx, G, W, H) {
  const shade = ctx.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, 'rgba(10,16,34,0.66)');
  shade.addColorStop(0.55, 'rgba(10,16,34,0.28)');
  shade.addColorStop(1, 'rgba(10,16,34,0.05)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  // Lantern mark.
  const lx = 84, ly = 96;
  const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, 58);
  glow.addColorStop(0, 'rgba(255,220,140,0.95)');
  glow.addColorStop(1, 'rgba(255,170,70,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(lx, ly, 58, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.ellipse(lx, ly, 21, 27, 0, 0, 6.29);
  ctx.fillStyle = '#ffd98a'; ctx.fill();
  ctx.strokeStyle = '#b97e2e'; ctx.lineWidth = 2; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(lx, ly, 11, 27, 0, 0, 6.29);
  ctx.strokeStyle = 'rgba(185,126,46,0.7)'; ctx.stroke();
  ctx.fillStyle = '#7a4c1e';
  ctx.fillRect(lx - 9, ly - 33, 18, 6);
  ctx.fillRect(lx - 9, ly + 27, 18, 6);

  ctx.fillStyle = '#ffe9bd';
  ctx.font = `800 64px ${SERIF}`;
  ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 3;
  ctx.fillText('LANTERN', 128, 78);
  ctx.fillText('SKYWAYS', 128, 142);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.fillStyle = '#ffc44d';
  ctx.fillRect(132, 178, 300, 3);
  ctx.fillStyle = 'rgba(240,246,255,0.94)';
  ctx.font = `italic 600 19px ${SERIF}`;
  ctx.fillText('Dawn mail over the archipelago — one lantern for every island.', 132, 206);
  ctx.font = `500 15.5px ${FONT}`;
  ctx.fillStyle = 'rgba(226,236,250,0.88)';
  const lines = [
    'Fly each glowing ring in order to deliver its lantern, then land',
    'back at the Home Isle strip before the daylight runs out.',
    'Cargo makes you heavy. Climbing hard cooks the engine; diving',
    'cools it but builds speed. Gusts shove you sideways — watch',
    'the windsock, and land to refuel and reload.',
  ];
  lines.forEach((l, i) => ctx.fillText(l, 132, 242 + i * 24));

  // Route cards (clickable; rects registered for the input handler).
  G.uiRects = [];
  const routes = G.routes;
  routes.forEach((r, i) => {
    const x = 84 + i * 372, y = H - 196, w = 348, h = 138;
    const hover = G.hoverRoute === i;
    roundRect(ctx, x, y, w, h, 16);
    ctx.fillStyle = hover ? 'rgba(66,48,16,0.88)' : 'rgba(13,20,38,0.78)';
    ctx.fill();
    ctx.strokeStyle = hover ? '#ffc44d' : 'rgba(255,205,130,0.45)';
    ctx.lineWidth = hover ? 2.6 : 1.4;
    ctx.stroke();
    ctx.fillStyle = '#ffc44d';
    ctx.font = `800 13px ${FONT}`;
    ctx.fillText(`ROUTE ${i + 1} · PRESS ${i + 1}`, x + 22, y + 28);
    ctx.fillStyle = '#ffe9bd';
    ctx.font = `800 27px ${SERIF}`;
    ctx.fillText(r.name, x + 22, y + 60);
    ctx.fillStyle = 'rgba(232,240,250,0.9)';
    ctx.font = `500 13.5px ${FONT}`;
    // Wrap blurb to two lines.
    const words = r.blurb.split(' ');
    let line = '', ly2 = y + 88;
    for (const word of words) {
      if (ctx.measureText(line + word).width > w - 44) { ctx.fillText(line.trim(), x + 22, ly2); ly2 += 19; line = ''; }
      line += word + ' ';
    }
    ctx.fillText(line.trim(), x + 22, ly2);
    ctx.fillStyle = 'rgba(255,217,138,0.92)';
    ctx.font = `700 12.5px ${FONT}`;
    ctx.fillText(`${r.stops.length} lanterns · wind ${r.wind.toFixed(0)} m/s · ${fmtTime(r.time)} daylight`, x + 22, y + h - 16);
    G.uiRects.push({ x, y, w, h, action: 'route', index: i });
  });

  // Controls strip.
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(240,246,255,0.85)';
  ctx.font = `600 14px ${FONT}`;
  ctx.fillText('A/D bank · W/S climb & dive · Shift/Ctrl throttle · mouse steers · C cockpit view · P pause · 0 mute', W / 2, H - 26);
  if (G.best > 0) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffd98a';
    ctx.font = `700 15px ${FONT}`;
    ctx.fillText(`Best score ${Math.round(G.best).toLocaleString('en-US')}`, W - 36, 44);
  }
}

function drawEnd(ctx, G, W, H) {
  ctx.fillStyle = 'rgba(8,12,26,0.38)';
  ctx.fillRect(0, 0, W, H);
  const won = G.screen === 'win';
  const pw = 620, ph = 512, px = W / 2 - pw / 2, py = H / 2 - ph / 2;
  roundRect(ctx, px, py, pw, ph, 20);
  const g = ctx.createLinearGradient(0, py, 0, py + ph);
  g.addColorStop(0, 'rgba(24,32,54,0.96)');
  g.addColorStop(1, 'rgba(14,20,38,0.96)');
  ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = won ? '#ffc44d' : 'rgba(255,150,120,0.7)';
  ctx.lineWidth = 2.4; ctx.stroke();

  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = won ? '#ffd98a' : '#ffb09a';
  ctx.font = `800 42px ${SERIF}`;
  ctx.fillText(won ? 'ALL LANTERNS LIT' : 'THE ROUTE GOES DARK', W / 2, py + 58);
  ctx.fillStyle = 'rgba(232,240,250,0.92)';
  ctx.font = `italic 600 17px ${SERIF}`;
  ctx.fillText(G.endReason || '', W / 2, py + 98);

  const delivered = G.rings.filter(r => r.done).length;
  const avgPrec = delivered ? G.rings.filter(r => r.done).reduce((s, r) => s + r.precision, 0) / delivered : 0;
  const rows = [
    ['Lanterns delivered', `${delivered} / ${G.rings.length}`],
    ['Average ring precision', delivered ? `${Math.round(avgPrec * 100)}%` : '—'],
    ['Flight time', fmtTime(G.elapsed)],
    ['Daylight to spare', fmtTime(Math.max(0, G.timeLeft))],
    ['Fuel remaining', `${Math.max(0, Math.round(G.fuel))}%`],
    ['Ground stops', String(G.stops)],
  ];
  rows.forEach(([k, v], i) => {
    const y = py + 148 + i * 36;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(226,236,250,0.85)';
    ctx.font = `600 16px ${FONT}`;
    ctx.fillText(k, px + 72, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffe9bd';
    ctx.font = `800 17px ${FONT}`;
    ctx.fillText(v, px + pw - 72, y);
    ctx.strokeStyle = 'rgba(255,205,130,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(px + 72, y + 17); ctx.lineTo(px + pw - 72, y + 17); ctx.stroke();
  });

  const grade = !won ? '—' : avgPrec > 0.82 && G.timeLeft > 60 ? 'S' : avgPrec > 0.62 ? 'A' : avgPrec > 0.4 ? 'B' : 'C';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(232,240,250,0.8)';
  ctx.font = `700 13px ${FONT}`;
  ctx.fillText('FINAL SCORE', W / 2 - 110, py + ph - 122);
  ctx.fillText('GRADE', W / 2 + 130, py + ph - 122);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 40px ${FONT}`;
  ctx.fillText(Math.round(G.score).toLocaleString('en-US'), W / 2 - 110, py + ph - 88);
  ctx.fillStyle = '#ffc44d';
  ctx.font = `800 46px ${SERIF}`;
  ctx.fillText(grade, W / 2 + 130, py + ph - 88);

  G.uiRects = [];
  const buttons = [['FLY AGAIN · R', 'restart'], ['ROUTES · T', 'title']];
  buttons.forEach(([label, action], i) => {
    const bw = 208, bh = 46;
    const bx = W / 2 - bw - 14 + i * (bw + 28), by = py + ph - 36;
    roundRect(ctx, bx, by - bh / 2, bw, bh, 12);
    ctx.fillStyle = i === 0 ? '#b97e2e' : 'rgba(30,40,64,0.95)';
    ctx.fill();
    ctx.strokeStyle = '#ffc44d'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = i === 0 ? '#fff6e0' : '#ffe9bd';
    ctx.font = `800 15px ${FONT}`;
    ctx.fillText(label, bx + bw / 2, by + 0.5);
    G.uiRects.push({ x: bx, y: by - bh / 2, w: bw, h: bh, action });
  });
}

function drawPause(ctx, G, W, H) {
  ctx.fillStyle = 'rgba(8,12,26,0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffe9bd';
  ctx.font = `800 46px ${SERIF}`;
  ctx.fillText('PAUSED', W / 2, H * 0.36);
  ctx.fillStyle = 'rgba(232,240,250,0.92)';
  ctx.font = `600 17px ${FONT}`;
  const lines = [
    'P or Esc — resume      R — restart route      T — back to routes',
    '',
    'A/D or ←/→ bank · W/S or ↑/↓ climb & dive · Shift/Ctrl throttle',
    'Mouse steers when moved · C cockpit/chase · 0 mute',
    '',
    'Fly the gold ring to deliver. Land slow on the Home Isle strip',
    'to refuel and reload. Heavy cargo climbs poorly; a hot engine',
    'needs less throttle and a cooling dive.',
  ];
  lines.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.36 + 56 + i * 28));
}

// -------------------------------------------------------------------- master

export function drawScene(ctx, G, W, H) {
  const cam = new Cam(G, W, H);
  G._cam = cam;
  drawSky(ctx, G, W, H, cam);

  // World layer banks with the plane.
  ctx.save();
  ctx.translate(W / 2, H * 0.47);
  ctx.rotate(-G.plane.roll * 0.55);
  ctx.translate(-W / 2, -H * 0.47);
  drawSea(ctx, G, W, H, cam);
  drawTerrain(ctx, G, W, H, cam);
  drawRunway(ctx, G, W, H, cam);
  drawProps(ctx, G, W, H, cam);
  drawPlaneShadow(ctx, G, cam);
  drawRings(ctx, G, W, H, cam);
  drawClouds(ctx, G, W, H, cam);
  drawParticles(ctx, G, cam);
  drawIslandLabels(ctx, G, W, H, cam);
  ctx.restore();

  if (G.view === 'cockpit' && G.screen !== 'title') drawCockpit(ctx, G, W, H);
  else drawPlaneChase(ctx, G, W, H);

  vignette(ctx, W, H);

  if (G.screen === 'title') drawTitle(ctx, G, W, H);
  else {
    drawHUD(ctx, G, W, H, cam);
    if (G.screen === 'pause') drawPause(ctx, G, W, H);
    if (G.screen === 'win' || G.screen === 'lose') drawEnd(ctx, G, W, H);
  }
}
