// Lantern Skyways — dawn mail over the archipelago.
// Fly the gold ring to deliver a lantern to each island, then land home
// before the daylight runs out. Cargo weight, engine heat, fuel and gusts
// all push against each other; the strip at Home Isle fixes fuel + cargo.

import { ISLANDS, ROUTES, RUNWAY, buildRings, buildScenery, buildIslandMeshes, terrainHeight } from './world.js';
import { buildQuads, drawScene, clamp, lerp } from './render.js';
import { SoundBank } from './audio.js';

const W = 1280, H = 720;
const canvas = document.getElementById('cv');
const ctx = canvas.getContext('2d');

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7) || 7;
const shot = params.get('shot');

const sound = new SoundBank();

const G = {
  screen: 'title', // title | fly | pause | win | lose
  seed, t: 0, routes: ROUTES,
  route: ROUTES[0], routeIdx: 0,
  rings: [], ringIdx: 0,
  plane: { x: 0, z: -900, alt: 240, heading: 0.6, speed: 52, pitch: 0.02, roll: 0.3, throttle: 0.66, vy: 0 },
  fuel: 100, heat: 24, cargo: 5, score: 0,
  timeLeft: 300, elapsed: 0, stops: 0,
  wind: { x: 2, z: 1, speed: 3, gusting: false },
  view: 'chase', stall: false, overheated: false,
  grounded: false, servicing: 0,
  msg: '', msgSub: '', msgT: 0, endReason: '',
  particles: [], uiRects: [], hoverRoute: -1,
  best: 0, scenery: buildScenery(seed), quads: [],
  _warnT: 0, _msgCool: 0, _trailT: 0,
};
G.quads = buildQuads(buildIslandMeshes(seed));
try { G.best = Number(localStorage.getItem('lantern-skyways-best') || 0) || 0; } catch { /* private mode */ }

function ringDirections(rings) {
  let px = RUNWAY.x, pz = RUNWAY.z;
  for (const r of rings) {
    const dx = r.x - px, dz = r.z - pz;
    const len = Math.hypot(dx, dz) || 1;
    r.dirx = dx / len; r.dirz = dz / len;
    px = r.x; pz = r.z;
  }
}

function setRoute(idx) {
  G.routeIdx = idx;
  G.route = ROUTES[idx];
  G.rings = buildRings(G.route);
  ringDirections(G.rings);
  G.ringIdx = 0;
}

function startRoute(idx) {
  setRoute(idx);
  G.screen = 'fly';
  G.plane = { x: RUNWAY.x, z: RUNWAY.z - 205, alt: RUNWAY.alt + 2.2, heading: 0, speed: 0, pitch: 0, roll: 0, throttle: 0, vy: 0 };
  G.fuel = G.route.fuel;
  G.heat = 18;
  G.cargo = G.route.cargo;
  G.score = 0;
  G.timeLeft = G.route.time;
  G.elapsed = 0;
  G.stops = 0;
  G.grounded = true;
  G.servicing = 0;
  G.stall = false;
  G.overheated = false;
  G.view = 'chase';
  G.particles = [];
  showMsg(`${G.route.name} — ${G.rings.length} lanterns aboard`,
    'Hold Shift for throttle, W to lift off at 55 knots');
  sound.ensure();
  sound.click();
}

function toTitle() {
  G.screen = 'title';
  setRoute(0);
  G.cargo = 5; G.fuel = 82; G.heat = 30; G.score = 0;
  G.timeLeft = ROUTES[0].time; G.elapsed = 0;
  G.grounded = false; G.servicing = 0; G.stall = false; G.overheated = false;
  G.view = 'chase';
}

function showMsg(msg, sub = '', dur = 3.2) {
  G.msg = msg; G.msgSub = sub; G.msgT = dur;
}

function burst(x, y, z, n, kind) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, sp = 4 + Math.random() * 17;
    G.particles.push({
      x, y, z, kind, hue: Math.random(),
      vx: Math.cos(a) * sp, vy: (Math.random() - 0.3) * 13, vz: Math.sin(a) * sp,
      life: 0, maxLife: 1.1 + Math.random() * 1.3, size: 1.6 + Math.random() * 2.4,
    });
  }
}

function endRun(won, reason) {
  G.screen = won ? 'win' : 'lose';
  G.endReason = reason;
  if (won) {
    G.score += Math.round(G.timeLeft) * 6 + Math.round(G.fuel) * 4;
    sound.fanfare();
    burst(G.plane.x, G.plane.alt + 14, G.plane.z, 42, 'spark');
  } else {
    sound.sadTrombone();
  }
  if (G.score > G.best) {
    G.best = G.score;
    try { localStorage.setItem('lantern-skyways-best', String(Math.round(G.best))); } catch { /* ignore */ }
  }
}

// --------------------------------------------------------------------- input

const keys = new Set();
let mouseX = W / 2, mouseY = H / 2, mouseMovedAt = -99;

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  if (e.repeat) return;
  keys.add(k);
  sound.ensure();
  if (G.screen === 'title') {
    if (k === '1' || k === '2' || k === '3') startRoute(Number(k) - 1);
    else if (k === 'enter' || k === ' ') startRoute(0);
  } else if (G.screen === 'fly') {
    if (k === 'p' || k === 'escape') { G.screen = 'pause'; sound.click(); }
    else if (k === 'c') { G.view = G.view === 'chase' ? 'cockpit' : 'chase'; sound.click(); }
    else if (k === '0') sound.setMuted(!sound.muted);
    else if (k === 'r') startRoute(G.routeIdx);
  } else if (G.screen === 'pause') {
    if (k === 'p' || k === 'escape' || k === 'enter') G.screen = 'fly';
    else if (k === 'r') startRoute(G.routeIdx);
    else if (k === 't') toTitle();
  } else if (G.screen === 'win' || G.screen === 'lose') {
    if (k === 'r' || k === 'enter') startRoute(G.routeIdx);
    else if (k === 't' || k === 'escape') toTitle();
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
}
canvas.addEventListener('mousemove', (e) => {
  const p = canvasPos(e);
  mouseX = p.x; mouseY = p.y; mouseMovedAt = G.t;
  G.hoverRoute = -1;
  for (const r of G.uiRects) {
    if (r.action === 'route' && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) {
      G.hoverRoute = r.index;
    }
  }
});
canvas.addEventListener('mousedown', (e) => {
  sound.ensure();
  const p = canvasPos(e);
  for (const r of G.uiRects) {
    if (p.x < r.x || p.x > r.x + r.w || p.y < r.y || p.y > r.y + r.h) continue;
    if (r.action === 'route') startRoute(r.index);
    else if (r.action === 'restart') startRoute(G.routeIdx);
    else if (r.action === 'title') toTitle();
    return;
  }
});
canvas.addEventListener('wheel', (e) => {
  if (G.screen !== 'fly') return;
  e.preventDefault();
  G.plane.throttle = clamp(G.plane.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: false });

function fitCanvas() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
}
addEventListener('resize', fitCanvas);
fitCanvas();

// ------------------------------------------------------------------- physics

function updateWind(dt) {
  const r = G.route;
  const baseDir = 2.25 + Math.sin(G.t * 0.011 + seed) * 0.55;
  const gustWave = Math.sin(G.t * 0.53) * 0.55 + Math.sin(G.t * 1.37 + 1.7) * 0.3 + Math.sin(G.t * 3.1) * 0.15;
  const gust = Math.max(0, gustWave) * r.gust;
  const speed = r.wind + gust;
  const dir = baseDir + Math.sin(G.t * 0.23) * 0.35;
  G.wind.x = Math.sin(dir) * speed;
  G.wind.z = Math.cos(dir) * speed;
  G.wind.speed = speed;
  G.wind.gusting = gust > r.gust * 0.55;
}

function updateParticles(dt) {
  for (const p of G.particles) {
    p.life += dt;
    if (p.kind === 'lantern') {
      p.vy = lerp(p.vy, -5.5, dt * 1.6);
      p.x += (p.vx + Math.sin(G.t * 2.2 + p.hue * 9) * 2.4) * dt;
      p.z += p.vz * dt;
      p.y += p.vy * dt;
    } else {
      p.vy -= (p.kind === 'spray' ? 16 : 4.5) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
  }
  G.particles = G.particles.filter(p => p.life < p.maxLife && p.y > -4);
}

function deliverRing(ring, precision) {
  ring.done = true;
  ring.precision = precision;
  G.ringIdx++;
  G.cargo = Math.max(0, G.cargo - 1);
  const gained = Math.round(400 + 600 * precision);
  G.score += gained;
  sound.chime(precision);
  burst(ring.x, ring.alt, ring.z, 34, 'spark');
  G.particles.push({
    x: ring.x, y: ring.alt - 4, z: ring.z, kind: 'lantern', hue: Math.random(),
    vx: G.wind.x * 0.4, vy: -2, vz: G.wind.z * 0.4, life: 0, maxLife: 7, size: 3.4,
  });
  const left = G.rings.length - G.ringIdx;
  if (left > 0) {
    showMsg(`Lantern delivered — ${ring.island}  +${gained}`,
      precision > 0.8 ? `Dead centre! Next: ${G.rings[G.ringIdx].label}`
        : precision > 0.45 ? `Clean pass. Next: ${G.rings[G.ringIdx].label}`
        : `Scraped through. Next: ${G.rings[G.ringIdx].label}`);
  } else {
    showMsg(`Last lantern delivered — ${ring.island}  +${gained}`,
      'Now bring her home: land slow on the Home Isle strip');
  }
}

function updateFlight(dt) {
  const p = G.plane;
  G.elapsed += dt;
  G.timeLeft -= dt;
  if (G.timeLeft <= 0) { endRun(false, 'The last light faded with lanterns still aboard.'); return; }
  if (G.msgT > 0) G.msgT -= dt;
  if (G._msgCool > 0) G._msgCool -= dt;

  // --- controls
  const keyBank = (keys.has('a') || keys.has('arrowleft') ? -1 : 0) + (keys.has('d') || keys.has('arrowright') ? 1 : 0);
  const keyPitch = (keys.has('w') || keys.has('arrowup') ? 1 : 0) + (keys.has('s') || keys.has('arrowdown') ? -1 : 0);
  const mouseFresh = G.t - mouseMovedAt < 4 && G.screen === 'fly';
  let bankTarget = keyBank * 0.82;
  let pitchTarget = keyPitch > 0 ? 0.34 : keyPitch < 0 ? -0.4 : 0.015;
  if (keyBank === 0 && mouseFresh) {
    const off = (mouseX / W - 0.5) * 2;
    if (Math.abs(off) > 0.1) bankTarget = clamp(off * 1.05, -0.88, 0.88);
  }
  if (keyPitch === 0 && mouseFresh) {
    const off = (0.47 - mouseY / H) * 2;
    if (Math.abs(off) > 0.12) pitchTarget = clamp(off * 0.42, -0.42, 0.36);
  }
  if (keys.has('shift')) p.throttle = clamp(p.throttle + dt * 0.85, 0, 1);
  if (keys.has('control')) p.throttle = clamp(p.throttle - dt * 0.7, 0, 1);
  if (G.fuel <= 0) p.throttle = Math.max(0, p.throttle - dt * 0.8);

  const prev = { x: p.x, z: p.z, alt: p.alt };

  if (G.grounded) {
    // Ground roll: steer with rudder, rotate when she is light on her wheels.
    const power = G.fuel > 0 ? p.throttle * 22 : 0;
    p.speed += (power - p.speed * 0.045 - (p.speed > 0.4 ? 0.5 : 0)) * dt;
    p.speed = clamp(p.speed, 0, 62);
    p.heading += keyBank * dt * clamp(p.speed / 26, 0, 1) * 0.5;
    p.roll = lerp(p.roll, keyBank * 0.05, dt * 4);
    p.pitch = lerp(p.pitch, 0, dt * 4);
    p.x += Math.sin(p.heading) * p.speed * dt;
    p.z += Math.cos(p.heading) * p.speed * dt;
    p.alt = Math.max(RUNWAY.alt + 2.2, terrainHeight(p.x, p.z) + 2.2);
    p.vy = 0;
    G.heat = clamp(G.heat + dt * (p.throttle > 0.8 ? 3.2 : -5), 8, 100);
    G.fuel = Math.max(0, G.fuel - dt * (0.05 + p.throttle * 0.3));

    if (G.servicing > 0) {
      G.servicing -= dt;
      if (G.servicing <= 0) {
        G.fuel = 100;
        G.cargo = Math.max(G.cargo, G.rings.length - G.ringIdx);
        G.heat = Math.min(G.heat, 30);
        sound.service();
        showMsg('Fuelled and reloaded', `${G.cargo} lantern${G.cargo === 1 ? '' : 's'} aboard — throttle up when ready`);
      }
    }
    const onStrip = Math.abs(p.x - RUNWAY.x) < 30 && Math.abs(p.z - RUNWAY.z) < RUNWAY.length / 2 + 26;
    if (p.speed > 25 && (keyPitch > 0 || p.speed > 33)) {
      G.grounded = false;
      p.pitch = 0.16;
      p.vy = 3.2;
      showMsg('Airborne', G.ringIdx < G.rings.length ? `First stop: ${G.rings[G.ringIdx].label}` : 'Bring her home');
    } else if (!onStrip && p.speed > 9 && terrainHeight(p.x, p.z) < RUNWAY.alt - 12) {
      if (p.speed > 25) { G.grounded = false; p.vy = 0.5; }
      else { endRun(false, 'She rolled off the end of the strip into the shallows.'); return; }
    }
    sound.updateFlight(p.throttle, p.speed, true);
    return;
  }

  // --- airborne
  const turbulence = G.wind.gusting ? Math.sin(G.t * 9.3) * 0.045 : 0;
  p.roll = lerp(p.roll, bankTarget + turbulence, dt * 2.6);
  const stallSpeed = 26 + G.cargo * 0.55;
  G.stall = p.speed < stallSpeed && p.pitch > -0.08;
  if (G.stall) pitchTarget = Math.min(pitchTarget, -0.16);
  p.pitch = lerp(p.pitch, pitchTarget, dt * (G.stall ? 1.7 : 2.3));

  const turnRate = clamp(9.8 * Math.tan(p.roll) / Math.max(p.speed, 20), -0.62, 0.62);
  p.heading += turnRate * dt;

  const weight = 1 + G.cargo * 0.045;
  const power = (G.overheated ? 0.32 : 1) * (G.fuel > 0 ? 1 : 0);
  const accel = p.throttle * 25 * power / weight
    - 0.0036 * p.speed * p.speed
    - Math.sin(p.pitch) * 12.5
    - Math.abs(p.roll) * 2.2;
  p.speed = clamp(p.speed + accel * dt, 9, 96);

  const lift = clamp(p.speed / (stallSpeed + 9), 0.25, 1.12);
  let vy = Math.sin(p.pitch) * p.speed * 0.86 * lift;
  if (vy > 0) vy /= weight;                    // heavy cargo climbs poorly
  vy -= (1 - lift) * 13;                        // mushy sink when slow
  if (G.stall) vy -= (stallSpeed - p.speed) * 0.75;
  p.vy = lerp(p.vy, vy, dt * 2.6);
  p.alt += p.vy * dt;
  if (p.alt > 640) { p.alt = 640; p.vy = Math.min(p.vy, 0); }

  p.x += (Math.sin(p.heading) * p.speed + G.wind.x) * dt;
  p.z += (Math.cos(p.heading) * p.speed + G.wind.z) * dt;
  if (Math.abs(p.x) > 3700 || Math.abs(p.z) > 3700) {
    showMsg('Open ocean — turn back to the archipelago', 'The manifest is waiting', 2.4);
    p.x = clamp(p.x, -3850, 3850);
    p.z = clamp(p.z, -3850, 3850);
  }

  // --- engine heat: hard climb cooks it, a dive + airflow cools it
  let heatRate = -4.5;
  if (p.throttle > 0.7) heatRate += (p.throttle - 0.7) * 34;
  if (p.pitch > 0.12) heatRate += p.pitch * 16;
  if (p.pitch < -0.12) heatRate -= 15;
  if (p.speed > 62) heatRate -= (p.speed - 62) * 0.28;
  G.heat = clamp(G.heat + heatRate * dt, 6, 100);
  if (G.heat >= 100 && !G.overheated) {
    G.overheated = true;
    showMsg('Engine overheated!', 'Throttle back and dive to cool her down');
  }
  if (G.overheated && G.heat < 55) {
    G.overheated = false;
    showMsg('Engine cooled', 'Full power is back — mind the climb');
  }
  G.fuel = Math.max(0, G.fuel - dt * (0.11 + p.throttle * 0.6));

  // --- exhaust smoke + wingtip vapour + sea spray
  G._trailT -= dt;
  if (G._trailT <= 0) {
    G._trailT = 0.05;
    if (G.heat > 74 || G.overheated) {
      G.particles.push({
        x: p.x - Math.sin(p.heading) * 7, y: p.alt - 1, z: p.z - Math.cos(p.heading) * 7,
        kind: 'smoke', hue: 0, vx: -Math.sin(p.heading) * 6, vy: 1.6, vz: -Math.cos(p.heading) * 6,
        life: 0, maxLife: 1.5, size: 2.6,
      });
    }
    if (Math.abs(p.roll) > 0.55 && p.speed > 44) {
      for (const side of [-1, 1]) {
        G.particles.push({
          x: p.x + Math.cos(p.heading) * side * 13, y: p.alt + 1, z: p.z - Math.sin(p.heading) * side * 13,
          kind: 'spray', hue: 0, vx: 0, vy: -0.6, vz: 0, life: 0, maxLife: 0.8, size: 1.7,
        });
      }
    }
    if (p.alt < 30 && p.speed > 42 && terrainHeight(p.x, p.z) < 3) {
      burst(p.x, 2, p.z, 2, 'spray');
    }
  }

  // --- ring delivery: segment crossing the ring plane
  const ring = G.rings[G.ringIdx];
  if (ring) {
    const dPrev = (prev.x - ring.x) * ring.dirx + (prev.z - ring.z) * ring.dirz;
    const dNow = (p.x - ring.x) * ring.dirx + (p.z - ring.z) * ring.dirz;
    if (dPrev < 0 && dNow >= 0) {
      const f = dPrev / (dPrev - dNow);
      const cxp = lerp(prev.x, p.x, f), czp = lerp(prev.z, p.z, f), cap = lerp(prev.alt, p.alt, f);
      const off = Math.hypot(cxp - ring.x, cap - ring.alt, czp - ring.z);
      if (off <= ring.r) {
        if (G.cargo > 0) deliverRing(ring, clamp(1 - off / ring.r, 0, 1));
        else if (G._msgCool <= 0) {
          showMsg('No lanterns aboard!', 'Land at Home Isle to reload, then come back');
          G._msgCool = 6;
        }
      } else if (off <= ring.r * 1.7 && G._msgCool <= 0) {
        showMsg('Missed the ring — circle back', `Aim for the gold centre over ${ring.island}`);
        G._msgCool = 5;
      }
    }
  }

  // --- ground contact (only when actually descending onto it)
  const ground = terrainHeight(p.x, p.z);
  if (p.alt <= ground + 2.4 && p.vy < 0.6) {
    const onStrip = Math.abs(p.x - RUNWAY.x) < 27 && Math.abs(p.z - RUNWAY.z) < RUNWAY.length / 2;
    const gentle = p.vy > -7.5 && Math.abs(p.roll) < 0.34;
    if (onStrip && gentle && p.speed < 55) {
      p.alt = RUNWAY.alt + 2.2;
      p.vy = 0; p.pitch = 0; p.roll = 0;
      G.grounded = true;
      sound.thud();
      burst(p.x, p.alt - 1, p.z, 12, 'spray');
      if (G.ringIdx >= G.rings.length) {
        endRun(true, 'Every island lit, and home before dark. Fine flying, keeper.');
        return;
      }
      G.stops++;
      const needsService = G.fuel < 96 || G.cargo < G.rings.length - G.ringIdx;
      if (needsService) {
        G.servicing = 2.6;
        showMsg('Touchdown at Home Isle', 'Ground crew running out with fuel and lanterns…');
      } else {
        showMsg('Touchdown at Home Isle', 'Tanks full, cargo aboard — throttle up to depart');
      }
    } else if (ground < 2.5) {
      sound.splash();
      burst(p.x, 3, p.z, 40, 'spray');
      endRun(false, p.speed > 50 ? 'She hit the sea too fast and broke up.' : 'A ditching in the dawn swell. The lanterns went out.');
      return;
    } else {
      sound.thud();
      burst(p.x, ground + 3, p.z, 34, 'spark');
      endRun(false, onStrip ? 'Too fast and heavy onto the strip — the gear folded.' : `She came down hard on ${nearestIsland(p.x, p.z)}.`);
      return;
    }
  }

  // Warning beeps.
  G._warnT -= dt;
  if ((G.stall || G.overheated) && G._warnT <= 0) {
    sound.warn();
    G._warnT = 0.55;
  }
  sound.updateFlight(p.throttle, p.speed, true);
}

function nearestIsland(x, z) {
  let best = ISLANDS[0], bd = Infinity;
  for (const isl of ISLANDS) {
    const d = (x - isl.x) ** 2 + (z - isl.z) ** 2;
    if (d < bd) { bd = d; best = isl; }
  }
  return best.name;
}

function updateDemo(dt) {
  // Title backdrop: a lazy circuit of Home Isle at dawn.
  const p = G.plane;
  const a = G.t * 0.055 + 2.1;
  p.x = Math.sin(a) * 980;
  p.z = Math.cos(a) * 980 + 260;
  p.alt = 238 + Math.sin(G.t * 0.3) * 16;
  p.heading = a + Math.PI / 2 + 0.12;
  p.roll = 0.34 + Math.sin(G.t * 0.5) * 0.05;
  p.pitch = 0.02;
  p.speed = 54;
  p.throttle = 0.68;
  p.vy = Math.cos(G.t * 0.3) * 4.8;
}

// --------------------------------------------------------------- shot scenes
// Deterministic seeded scenes for the entry screenshots (?shot=cover etc).

function setupShot(name) {
  G.t = 12.4;
  if (name === 'cover') {
    setRoute(0);
    [0.87, 0.74].forEach((pr, i) => { G.rings[i].done = true; G.rings[i].precision = pr; });
    G.ringIdx = 2;
    Object.assign(G.plane, { x: 440, z: 1065, alt: 232, heading: 1.31, speed: 58, pitch: 0.04, roll: -0.14, throttle: 0.72, vy: 2.8 });
    G.cargo = 3; G.fuel = 74; G.heat = 36; G.score = 2190; G.elapsed = 88; G.timeLeft = 212;
    G.screen = 'fly';
    showMsg('Lantern delivered — Ember Cay  +840', 'Clean pass. Next: Gull Rock arch', 9);
  } else if (name === 'cockpit') {
    setRoute(0);
    [0.87, 0.74, 0.91].forEach((pr, i) => { G.rings[i].done = true; G.rings[i].precision = pr; });
    G.ringIdx = 3;
    const ring = G.rings[3];
    Object.assign(G.plane, {
      x: ring.x - ring.dirx * 540, z: ring.z - ring.dirz * 540, alt: ring.alt + 20,
      heading: Math.atan2(ring.dirx, ring.dirz) + 0.05, speed: 55, pitch: -0.03, roll: 0.1, throttle: 0.64, vy: -1.8,
    });
    G.cargo = 2; G.fuel = 57; G.heat = 44; G.score = 3640; G.elapsed = 151; G.timeLeft = 149;
    G.view = 'cockpit';
    G.screen = 'fly';
  } else if (name === 'ring') {
    setRoute(1);
    [0.82, 0.63].forEach((pr, i) => { G.rings[i].done = true; G.rings[i].precision = pr; });
    G.ringIdx = 2;
    const ring = G.rings[2];
    Object.assign(G.plane, {
      x: ring.x - ring.dirx * 310, z: ring.z - ring.dirz * 310, alt: ring.alt + 9,
      heading: Math.atan2(ring.dirx, ring.dirz), speed: 57, pitch: 0.01, roll: 0.21, throttle: 0.7, vy: 0.6,
    });
    G.cargo = 6; G.fuel = 66; G.heat = 52; G.score = 2480; G.elapsed = 118; G.timeLeft = 302;
    G.screen = 'fly';
  } else if (name === 'win') {
    setRoute(0);
    [0.87, 0.74, 0.91, 0.68, 0.83].forEach((pr, i) => { G.rings[i].done = true; G.rings[i].precision = pr; });
    G.ringIdx = G.rings.length;
    Object.assign(G.plane, { x: 420, z: -640, alt: 215, heading: 2.65, speed: 52, pitch: 0.02, roll: 0.28, throttle: 0.6, vy: 1.2 });
    G.cargo = 0; G.fuel = 46; G.heat = 38; G.score = 5910; G.elapsed = 226; G.timeLeft = 74; G.stops = 1;
    G.screen = 'win';
    G.endReason = 'Every island lit, and home before dark. Fine flying, keeper.';
    burst(G.plane.x, G.plane.alt + 20, G.plane.z, 26, 'spark');
    for (const p of G.particles) p.life = p.maxLife * 0.35;
  } else {
    toTitle();
    updateDemo(0);
    return;
  }
  updateWind(0);
}

// ---------------------------------------------------------------------- loop

toTitle();
if (shot) setupShot(shot);
window.__lantern = G;

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (shot) {
    drawScene(ctx, G, W, H);
    return;
  }
  G.t += dt;
  updateWind(dt);
  updateParticles(dt);
  if (G.screen === 'title' || G.screen === 'win' || G.screen === 'lose') {
    if (G.screen === 'title') updateDemo(dt);
    sound.updateFlight(0, 0, false);
  } else if (G.screen === 'fly') {
    // Sub-step so slow machines still fly in real time.
    const steps = Math.max(1, Math.ceil(dt / (1 / 30)));
    for (let i = 0; i < steps && G.screen === 'fly'; i++) updateFlight(dt / steps);
  }
  drawScene(ctx, G, W, H);
}
requestAnimationFrame(frame);
