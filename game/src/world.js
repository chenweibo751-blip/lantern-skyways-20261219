// Lantern Skyways — the archipelago: islands, terrain height, routes, props.
// World units are metres. x = east, z = north, y = altitude above the sea.
// Everything is deterministic from a seed so screenshots are reproducible.

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// name, x, z, radius, peak height, character
export const ISLANDS = [
  { name: 'Home Isle',    x: 0,     z: 0,     r: 620, h: 46,  kind: 'home' },
  { name: 'Ember Cay',    x: -1150, z: 950,   r: 430, h: 88,  kind: 'volcano' },
  { name: 'Gull Rock',    x: 1050,  z: 1250,  r: 380, h: 120, kind: 'rock' },
  { name: 'Palm Hollow',  x: -1750, z: -350,  r: 520, h: 58,  kind: 'palm' },
  { name: 'Coral Town',   x: 1650,  z: -650,  r: 560, h: 52,  kind: 'town' },
  { name: 'Mistral Peak', x: -650,  z: 2350,  r: 700, h: 265, kind: 'peak' },
  { name: 'Lantern Bay',  x: 1250,  z: 2550,  r: 600, h: 96,  kind: 'bay' },
  { name: 'Sable Shoal',  x: -2250, z: 1450,  r: 460, h: 40,  kind: 'shoal' },
  { name: 'Widow Reef',   x: 2350,  z: 850,   r: 420, h: 74,  kind: 'rock' },
  { name: 'Kite Atoll',   x: 350,   z: -1750, r: 540, h: 44,  kind: 'palm' },
  { name: 'Old Bell Isle',x: -1350, z: -1650, r: 480, h: 132, kind: 'bell' },
  { name: 'Far Lantern',  x: 2050,  z: 2150,  r: 380, h: 150, kind: 'peak' },
];

export const RUNWAY = { x: 0, z: -60, heading: 0, length: 460, width: 34, alt: 30 };
// heading 0 = north (+z). Runway centreline runs z from -290 to +170 at x=0.

export function terrainHeight(x, z) {
  let h = 0;
  for (const isl of ISLANDS) {
    const dx = x - isl.x, dz = z - isl.z;
    const d2 = (dx * dx + dz * dz) / (isl.r * isl.r);
    if (d2 > 4) continue;
    // Flattened gaussian: broad shelf, rounded peak.
    const t = Math.exp(-d2 * 1.55);
    const hh = isl.h * Math.pow(t, 0.82);
    if (hh > h) h = hh;
  }
  // Flatten the home airfield plateau around the runway.
  const dxr = Math.abs(x - RUNWAY.x), dzr = Math.abs(z - RUNWAY.z);
  if (dxr < 190 && dzr < 360) {
    const fx = Math.max(0, 1 - dxr / 190), fz = Math.max(0, 1 - dzr / 360);
    const f = Math.min(1, Math.min(fx, fz) * 2.4);
    h = h * (1 - f) + RUNWAY.alt * f;
  }
  return h;
}

// Ring stops: island index, altitude, offset from island centre, label.
const STOPS = {
  ember:  { isl: 1,  alt: 175, dx: 60,   dz: -40,  label: 'Ember Cay beacon' },
  gull:   { isl: 2,  alt: 215, dx: -50,  dz: 30,   label: 'Gull Rock arch' },
  palm:   { isl: 3,  alt: 140, dx: 40,   dz: 60,   label: 'Palm Hollow jetty' },
  coral:  { isl: 4,  alt: 150, dx: -70,  dz: -20,  label: 'Coral Town clocktower' },
  mistral:{ isl: 5,  alt: 345, dx: 90,   dz: -70,  label: 'Mistral summit shrine' },
  bay:    { isl: 6,  alt: 185, dx: -60,  dz: 50,   label: 'Lantern Bay lighthouse' },
  sable:  { isl: 7,  alt: 120, dx: 0,    dz: 0,    label: 'Sable Shoal buoy' },
  widow:  { isl: 8,  alt: 165, dx: 30,   dz: -60,  label: 'Widow Reef cross' },
  kite:   { isl: 9,  alt: 130, dx: -40,  dz: 40,   label: 'Kite Atoll school' },
  bell:   { isl: 10, alt: 225, dx: 50,   dz: 20,   label: 'Old Bell tower' },
  far:    { isl: 11, alt: 255, dx: -40,  dz: -30,  label: 'Far Lantern station' },
};

export const ROUTES = [
  {
    id: 'dawn', name: 'Dawn Post', blurb: 'Five lanterns, gentle trade wind, coffee still warm.',
    stops: ['palm', 'ember', 'gull', 'coral', 'kite'],
    wind: 3.2, gust: 2.0, fuel: 100, time: 300, cargo: 5, ringR: 30,
  },
  {
    id: 'arch', name: 'Archipelago Run', blurb: 'Eight stops past the peak. Mind the heat on the climb.',
    stops: ['ember', 'mistral', 'bay', 'gull', 'widow', 'coral', 'kite', 'bell'],
    wind: 5.5, gust: 4.2, fuel: 100, time: 420, cargo: 8, ringR: 27,
  },
  {
    id: 'storm', name: 'Storm Lantern', blurb: 'Eleven lanterns in a rising gale. The islands are counting on you.',
    stops: ['sable', 'ember', 'mistral', 'bay', 'far', 'widow', 'coral', 'kite', 'bell', 'palm', 'gull'],
    wind: 8.5, gust: 7.5, fuel: 92, time: 540, cargo: 11, ringR: 24,
  },
];

export function buildRings(route) {
  return route.stops.map((key, i) => {
    const s = STOPS[key];
    const isl = ISLANDS[s.isl];
    return {
      i, key, label: s.label, island: isl.name,
      x: isl.x + s.dx, z: isl.z + s.dz, alt: s.alt,
      r: route.ringR, done: false, precision: 0,
    };
  });
}

// ---- deterministic scenery props -------------------------------------------

export function buildScenery(seed) {
  const rng = makeRng(seed * 7919 + 13);
  const trees = [], houses = [], clouds = [], boats = [], rocks = [];

  for (const isl of ISLANDS) {
    const nTrees = isl.kind === 'town' ? 26 : isl.kind === 'rock' ? 14 : 64;
    for (let i = 0; i < nTrees; i++) {
      const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * isl.r * 0.78;
      const x = isl.x + Math.cos(a) * d, z = isl.z + Math.sin(a) * d;
      const h = terrainHeight(x, z);
      if (h < 6 || h > isl.h * 0.82) continue;
      if (isl.kind === 'home' && Math.abs(x) < 120 && Math.abs(z + 60) < 330) continue;
      trees.push({ x, z, y: h, s: 7 + rng() * 9, palm: isl.kind === 'palm' || isl.kind === 'home' && rng() < 0.4, hue: rng() });
    }
    if (isl.kind === 'town' || isl.kind === 'home' || isl.kind === 'bay') {
      const n = isl.kind === 'town' ? 46 : 16;
      for (let i = 0; i < n; i++) {
        const a = rng() * Math.PI * 2, d = (0.25 + rng() * 0.5) * isl.r;
        const x = isl.x + Math.cos(a) * d, z = isl.z + Math.sin(a) * d;
        const h = terrainHeight(x, z);
        if (h < 8) continue;
        if (isl.kind === 'home' && Math.abs(x) < 130 && Math.abs(z + 60) < 340) continue;
        houses.push({ x, z, y: h, w: 14 + rng() * 16, d: 12 + rng() * 14, hgt: 9 + rng() * 13, rot: rng() * Math.PI, hue: rng() });
      }
    }
    for (let i = 0; i < 10; i++) {
      const a = rng() * Math.PI * 2, d = isl.r * (0.95 + rng() * 0.35);
      rocks.push({ x: isl.x + Math.cos(a) * d, z: isl.z + Math.sin(a) * d, s: 8 + rng() * 22, rot: rng() * 6.28 });
    }
  }

  for (let i = 0; i < 46; i++) {
    clouds.push({
      x: (rng() - 0.5) * 6400, z: (rng() - 0.5) * 6400,
      y: 330 + rng() * 260, s: 90 + rng() * 190, puffs: 4 + (rng() * 4 | 0), seed: rng() * 100,
    });
  }
  for (let i = 0; i < 9; i++) {
    const isl = ISLANDS[1 + (rng() * (ISLANDS.length - 1) | 0)];
    const a = rng() * Math.PI * 2;
    boats.push({ x: isl.x + Math.cos(a) * isl.r * 1.25, z: isl.z + Math.sin(a) * isl.r * 1.25, rot: rng() * 6.28, hue: rng() });
  }
  return { trees, houses, clouds, boats, rocks };
}

// Island surface mesh: concentric rings of vertices, heights from terrainHeight
// plus a little seeded relief so slopes catch the dawn light unevenly.
export function buildIslandMeshes(seed) {
  const rng = makeRng(seed * 104729 + 7);
  return ISLANDS.map((isl) => {
    const SEG = 30, RINGS = 7;
    const verts = [];
    const relief = [];
    for (let r = 0; r <= RINGS; r++) {
      const row = [];
      for (let s = 0; s < SEG; s++) {
        const a = (s / SEG) * Math.PI * 2;
        const wobble = 1 + 0.16 * Math.sin(a * 3 + isl.x * 0.01) + 0.1 * Math.sin(a * 5 + isl.z * 0.013);
        const rad = (r / RINGS) * isl.r * 1.28 * wobble;
        const x = isl.x + Math.cos(a) * rad, z = isl.z + Math.sin(a) * rad;
        let y = terrainHeight(x, z);
        if (r > 0 && r < RINGS) y += (rng() - 0.5) * Math.min(9, isl.h * 0.09) * Math.sin((r / RINGS) * Math.PI);
        if (y < -3) y = -3;
        row.push({ x, z, y });
      }
      verts.push(row);
    }
    // centre vertex
    const centre = { x: isl.x, z: isl.z, y: terrainHeight(isl.x, isl.z) };
    return { isl, verts, centre, SEG, RINGS };
  });
}

export const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export function compassOf(deg) {
  return COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}
