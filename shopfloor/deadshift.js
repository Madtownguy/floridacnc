// Dead Shift: Race to Safety. A zombie race mode for Shop Floor.
// Map units follow the Industrial Park 02 layout: X east (0..408), Z north (0..284).
import * as THREE from "./vendor/three.module.min.js";
import { GLTFLoader } from "./vendor/loaders/GLTFLoader.js";
import * as SkeletonUtils from "./vendor/utils/SkeletonUtils.js";
import { mergeGeometries } from "./vendor/utils/BufferGeometryUtils.js";

// ------------------------------------------------------------------ data
const W = 408, H = 284;
const SAVE_KEY = "dead-shift-v1";
let MATCH_SECONDS = 480;
let DOOR_SECONDS = 5;
let PLAYER_SPEED = 3.2;
const BOOST = 1.45, BOOST_SECONDS = 8;
// Survival tuning: zombies are the main threat; many matches end with someone dead.
const TUNE = {
  aggro: 10, giveUp: 18, hitRadius: 0.9, invuln: 1.5,
  biteStun: 0.9, crowdStun: 0.3,          // how long zombies back off after a bite
  guardShare: 0.45, guardRadius: 22,      // share of zombies that spawn around the parts
  startSafe: 48,                          // no zombies spawn this close to the start line
  rivalDodge: 0.5,
  rivalAim: 0.75, rivalReact: 0.45,       // rival hits 75% of shots and needs 0.45 s to react
  rivalPause: 1.4,                        // rival stops to look around after each part
};
const AGGRO = TUNE.aggro, GIVE_UP = TUNE.giveUp, HIT_RADIUS = TUNE.hitRadius, INVULN = TUNE.invuln;
// Everyone starts with a pistol (unlimited ammo); range/rate live in TUNE.
// Gun pickups (cast kit v6). Ammo runs out, then you're back on the pistol.
const WEAPONS = {
  shotgun: { name: "Shotgun", ammo: 10, rate: 0.75, range: 7, pellets: 4, cone: 0.42, dmg: 2, color: 0xffb35c, model: "guns/shotgun" },
  mpx: { name: "MPX", ammo: 40, rate: 0.12, range: 10, pellets: 1, cone: 0.2, dmg: 1, color: 0xffe08a, model: "guns/mpx" },
  minigun: { name: "Minigun", ammo: 120, rate: 0.06, range: 11, pellets: 1, cone: 0.24, dmg: 1, color: 0xfff1b0, model: "guns/minigun" },
};
const GUN_WEIGHTS = [["mpx", 0.4], ["shotgun", 0.4], ["minigun", 0.2]];
const PISTOL = { name: "Pistol", rate: 0.32, range: 8, pellets: 1, cone: 0.2, dmg: 1, color: 0xffd27a };
// Zombie types from cast kit v4. C (almost no clothes) is the fastest; B's hard hat takes two hits.
const ZTYPES = {
  a: { model: "zombie-a", speed: 1.0, hp: 3, share: 0.5 },
  b: { model: "zombie-b", speed: 0.9, hp: 5, share: 0.3 },   // hard hat: tough
  c: { model: "zombie-c", speed: 1.3, hp: 2, share: 0.2 },   // fastest, fragile
};
const ZOMBIE_MAX_SPEED = 4.0; // always a little slower than the player (4.3)
const POOL_PER_TYPE = 20, DRAW_RADIUS = 38;
const HIDE_GEAR = new Set(["Knight_Helmet", "Knight_Cape", "1H_Sword", "1H_Sword_Offhand", "2H_Sword", "Badge_Shield", "Rectangle_Shield", "Round_Shield", "Spike_Shield"]);
const ZOMBIE_RESPAWN = 25;
let PICKUP_COUNT = 32; const PICKUP_RESPAWN = 30;

// Difficulty tiers. Win a tier to unlock the next. Rewards go to Shop Floor.
// Speeds are at the faster pace (player 4.3). The rival is always slower than you.
const TIERS = [
  { name: "Night Shift", sub: "110 zombies", zombies: 110, rival: 3.3, chase: 3.0, cash: 15e3, xp: 400 },
  { name: "Graveyard Shift", sub: "150 zombies", zombies: 150, rival: 3.5, chase: 3.2, cash: 3e4, xp: 700 },
  { name: "Double Shift", sub: "190 zombies", zombies: 190, rival: 3.7, chase: 3.4, cash: 6e4, xp: 1100 },
  { name: "Overtime", sub: "230 zombies", zombies: 230, rival: 3.85, chase: 3.6, cash: 12e4, xp: 1600 },
  { name: "Dead Shift", sub: "280 zombies · relentless", zombies: 280, rival: 4.0, chase: 3.8, cash: 24e4, xp: 2200 },
];
const PACE = 1.35; // everything runs faster than the map file's recommended 3.2
const LOSS_XP = 100, DRAW_XP = 200;

// Geometry comes from deadshift-map.json (the layout source of truth).
// BUILDINGS rows: [name, x0, z0, x1, z1, height, wall colour, type]
let BUILDINGS = [], OBSTACLES = [], ROADS = [], STARTS, SHOPS, RULES;
const TYPE_LOOK = { finish_shop: [15, 0x2f4a66], warehouse: [13, 0x4a4f57], production: [14, 0x3e4650], utility: [11, 0x3d4650] };
const WALL_TINTS = [0x4a4f57, 0x4f4a45, 0x45494f, 0x3e4650, 0x4a4540, 0x37434d, 0x4b433d, 0x3c4651];
function applyMap(m) {
  const rect = (r) => [r[0], r[1], r[0] + r[2], r[1] + r[3]];
  BUILDINGS = m.buildings.map((b, k) => {
    const [h, base] = TYPE_LOOK[b.type] || [12, 0x45494f];
    const col = b.id === "shop_b" ? 0x3b2f5c : b.type === "finish_shop" ? base : WALL_TINTS[k % WALL_TINTS.length];
    const label = b.id === "shop_a" ? "SHOP A" : b.id === "shop_b" ? "SHOP B" : b.label;
    return [label, ...rect(b.rect), h, col, b.type];
  });
  OBSTACLES = m.obstacles.map((o) => ({ type: o.type, ...Object.fromEntries(["x0", "z0", "x1", "z1"].map((k, i) => [k, rect(o.rect)[i]])) }));
  ROADS = m.road_zones.map((r) => rect(r.rect));
  STARTS = { you: { x: m.start_points.player[0], z: m.start_points.player[1] }, rival: { x: m.start_points.rival[0], z: m.start_points.rival[1] } };
  SHOPS = { you: { x: m.goal_points.player.goal_point[0], z: m.goal_points.player.goal_point[1], name: "SHOP A" }, rival: { x: m.goal_points.rival.goal_point[0], z: m.goal_points.rival.goal_point[1], name: "SHOP B" } };
  RULES = m.component_rules;
  MATCH_SECONDS = m.match?.max_duration_seconds || MATCH_SECONDS;
  DOOR_SECONDS = m.match?.door_countdown_seconds || DOOR_SECONDS;
  PLAYER_SPEED = (m.match?.recommended_player_speed_units_per_second || PLAYER_SPEED) * PACE;
  PICKUP_COUNT = Math.max(PICKUP_COUNT, m.pickup_rules?.prototype_count || 0);
  solids.length = 0;
  for (const [, x0, z0, x1, z1] of BUILDINGS) solids.push({ x0, z0, x1, z1 });
  props.length = 0;
  for (const o of OBSTACLES) props.push(o);
}
const COMP = [
  { id: "a", name: "Circuit board", color: 0x36d06a, model: "pickups/circuit-board" },
  { id: "b", name: "Power cell", color: 0xf5c518, model: "pickups/power-cell" },
  { id: "c", name: "Access chip", color: 0x2f8cff, model: "pickups/access-chip" },
];
const RIVAL_TINT = 0xa468ff;

// ------------------------------------------------------------------ helpers
const toWorld = (x, z) => [x - W / 2, H / 2 - z];
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function loadSave() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || "{}");
    return { unlocked: Math.max(1, Math.min(TIERS.length, s.unlocked | 0 || 1)), wins: s.wins | 0, losses: s.losses | 0, pending: { cash: +s.pending?.cash || 0, xp: +s.pending?.xp || 0 } };
  } catch {
    return { unlocked: 1, wins: 0, losses: 0, pending: { cash: 0, xp: 0 } };
  }
}
function writeSave(s) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch {}
}
const money = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, "")}M` : "$" + Math.round(n).toLocaleString("en-US"));

// ------------------------------------------------------------------ collision world
const solids = []; // buildings
const props = []; // obstacles from the map JSON (also solid)
function inRect(x, z, r, pad) {
  return x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
}
function blocked(x, z, pad = 0) {
  if (x < 1 + pad || z < 1 + pad || x > W - 1 - pad || z > H - 1 - pad) return true;
  for (const r of solids) if (inRect(x, z, r, pad)) return true;
  for (const r of props) if (inRect(x, z, r, pad)) return true;
  return false;
}
// Push a circle out of every box; this gives smooth sliding along walls.
function resolve(e, rad) {
  e.x = Math.min(W - 1 - rad, Math.max(1 + rad, e.x));
  e.z = Math.min(H - 1 - rad, Math.max(1 + rad, e.z));
  const boxes = solids.length + props.length;
  for (let k = 0; k < boxes; k++) {
    const r = k < solids.length ? solids[k] : props[k - solids.length];
    if (e.x < r.x0 - rad || e.x > r.x1 + rad || e.z < r.z0 - rad || e.z > r.z1 + rad) continue;
    const cx = Math.max(r.x0, Math.min(e.x, r.x1)), cz = Math.max(r.z0, Math.min(e.z, r.z1));
    let dx = e.x - cx, dz = e.z - cz, d = Math.hypot(dx, dz);
    if (d > 1e-6) {
      if (d < rad) { e.x = cx + (dx / d) * rad; e.z = cz + (dz / d) * rad; }
    } else {
      const l = e.x - r.x0, rr = r.x1 - e.x, b = e.z - r.z0, t = r.z1 - e.z, m = Math.min(l, rr, b, t);
      if (m === l) e.x = r.x0 - rad; else if (m === rr) e.x = r.x1 + rad; else if (m === b) e.z = r.z0 - rad; else e.z = r.z1 + rad;
    }
  }
}

// Navigation grid (2 units) for the rival's pathfinding and spawn points.
const CELL = 2, GW = Math.ceil(W / CELL), GH = Math.ceil(H / CELL);
let walk = new Uint8Array(GW * GH);
function buildGrid() {
  walk = new Uint8Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) walk[j * GW + i] = blocked(i * CELL + 1, j * CELL + 1, 0.9) ? 0 : 1;
}
const cellOf = (x, z) => [Math.max(0, Math.min(GW - 1, Math.floor(x / CELL))), Math.max(0, Math.min(GH - 1, Math.floor(z / CELL)))];
function lineClear(a, b) {
  const n = Math.ceil(dist(a, b) / 1);
  for (let k = 1; k < n; k++) {
    const t = k / n, [i, j] = cellOf(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
    if (!walk[j * GW + i]) return false;
  }
  return true;
}
function findPath(from, to, danger) {
  const [si, sj] = cellOf(from.x, from.z), [ti, tj] = cellOf(to.x, to.z);
  const start = sj * GW + si, goal = tj * GW + ti, N = GW * GH;
  const g = new Float32Array(N).fill(1e9), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const heap = []; // [f, idx]
  const push = (f, i) => { heap.push([f, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = c * 2 + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  const h = (i) => Math.hypot((i % GW) - ti, Math.floor(i / GW) - tj);
  g[start] = 0; push(h(start), start);
  let guard = 0;
  while (heap.length && guard++ < 60000) {
    const [, cur] = pop();
    if (cur === goal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const ci = cur % GW, cj = (cur / GW) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
      const nx = nj * GW + ni;
      if (!walk[nx] && nx !== goal) continue;
      if (di && dj && (!walk[cj * GW + ni] || !walk[nj * GW + ci])) continue;
      const ng = g[cur] + (di && dj ? 1.414 : 1) + (danger ? danger[nx] : 0);
      if (ng < g[nx]) { g[nx] = ng; came[nx] = cur; push(ng + h(nx), nx); }
    }
  }
  if (came[goal] < 0 && goal !== start) return [to];
  const pts = [];
  for (let c = goal; c >= 0 && c !== start; c = came[c]) pts.push({ x: (c % GW) * CELL + 1, z: ((c / GW) | 0) * CELL + 1 });
  pts.reverse();
  pts.push({ x: to.x, z: to.z });
  // String-pull: keep only the waypoints we can't see past.
  const out = [];
  let anchor = from;
  for (let k = 0; k < pts.length; k++) {
    const next = pts[k + 1];
    if (!next || !lineClear(anchor, next)) { out.push(pts[k]); anchor = pts[k]; }
  }
  return out;
}
function randomWalkable(r, avoid = [], minGap = 0, pad = 1.5) {
  for (let tries = 0; tries < 400; tries++) {
    const p = { x: 4 + r() * (W - 8), z: 4 + r() * (H - 8) };
    if (blocked(p.x, p.z, pad)) continue;
    if (avoid.some((a) => dist(a, p) < minGap)) continue;
    return p;
  }
  return { x: W / 2, z: 30 };
}

// ------------------------------------------------------------------ textures
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = 4;
  return t;
}
const asphaltTex = () => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = "#6c707a"; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 2600; k++) { const v = 70 + Math.random() * 60; g.fillStyle = `rgba(${v},${v + 2},${v + 6},0.5)`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
  g.strokeStyle = "rgba(30,32,38,0.75)"; g.lineWidth = 1.2;
  for (let k = 0; k < 7; k++) { g.beginPath(); let x = Math.random() * w, y = Math.random() * h; g.moveTo(x, y); for (let s = 0; s < 6; s++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
  for (let k = 0; k < 5; k++) { g.fillStyle = "rgba(30,34,44,0.35)"; g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 22, 6 + Math.random() * 12, Math.random() * 3, 0, 7); g.fill(); }
}, [40, 28]);
const wallTex = () => canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 8) { g.fillStyle = "rgba(0,0,0,0.16)"; g.fillRect(x, 0, 3, h); g.fillStyle = "rgba(255,255,255,0.08)"; g.fillRect(x + 4, 0, 1, h); }
  for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${90 + Math.random() * 60},${50 + Math.random() * 30},20,${0.08 + Math.random() * 0.14})`; g.fillRect(Math.random() * w, Math.random() * h * 0.4 + h * 0.6, 2 + Math.random() * 4, 6 + Math.random() * 30); }
  g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(0, h - 10, w, 10);
}, null);
function labelTex(text, bg, fg, w = 512, h = 128) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.beginPath(); g.roundRect(6, 6, w - 12, h - 12, 18); g.fill();
    g.strokeStyle = "rgba(240,192,20,0.9)"; g.lineWidth = 6; g.stroke();
    g.fillStyle = fg; g.font = `900 ${Math.floor(h * 0.42)}px Avenir Next, Segoe UI, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, w / 2, h / 2 + 2);
  });
}
const HAZE_RADIUS = 24; // about the size of a building
const hazeTex = (rgb) => canvasTex(256, 256, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, `rgba(${rgb},0.38)`); gr.addColorStop(0.55, `rgba(${rgb},0.22)`); gr.addColorStop(0.85, `rgba(${rgb},0.08)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${rgb},${0.03 + Math.random() * 0.05})`; g.beginPath(); g.arc(w / 2 + (Math.random() - 0.5) * w * 0.7, h / 2 + (Math.random() - 0.5) * h * 0.7, 10 + Math.random() * 30, 0, 7); g.fill(); }
});
const glowTex = (rgb) => canvasTex(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, `rgba(${rgb},0.9)`); gr.addColorStop(0.35, `rgba(${rgb},0.35)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});

// ------------------------------------------------------------------ game
class DeadShift {
  constructor() {
    this.canvas = document.getElementById("view");
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.3;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1c1828);
    this.scene.fog = new THREE.FogExp2(0x1e1a2b, 0.0115);
    this.camera = new THREE.PerspectiveCamera(48, 1, 2, 700);
    this.clock = new THREE.Clock();
    this.save = loadSave();
    this.tier = Math.min(this.save.unlocked, TIERS.length) - 1;
    this.state = "menu";
    this.input = { x: 0, y: 0, keys: new Set(), pointer: null, ox: 0, oy: 0 };
    this.tmpM = new THREE.Matrix4(); this.tmpQ = new THREE.Quaternion(); this.tmpV = new THREE.Vector3(); this.tmpS = new THREE.Vector3(1, 1, 1);
    this.buildWorld();
    this.buildZombieMeshes();
    this.bindInput();
    this.bindUi();
    this.resize();
    window.addEventListener("resize", () => this.resize());
    this.loadCharacters();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------------------------------------------------------------- world
  buildWorld() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0x9a96c8, 0x2a2018, 1.6));
    const moon = new THREE.DirectionalLight(0xa9bbef, 1.1);
    moon.position.set(-30, 60, 20);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    Object.assign(moon.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 160 });
    moon.shadow.bias = -0.0012; moon.shadow.normalBias = 0.09;
    s.add(moon, moon.target);
    this.moon = moon;

    // Dusk sky dome (unfogged) with an orange band low on the horizon.
    const skyGeo = new THREE.SphereGeometry(600, 32, 16);
    const cols = [], pos = skyGeo.attributes.position, c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const y = pos.getY(k) / 600;
      if (y < 0.02) c.setHex(0x2a1d2e); else if (y < 0.12) c.setHex(0x8a4a3c).lerp(new THREE.Color(0x4a2e52), (y - 0.02) / 0.1); else c.setHex(0x3a2a55).lerp(new THREE.Color(0x0f1020), Math.min(1, (y - 0.12) / 0.6));
      cols.push(c.r, c.g, c.b);
    }
    skyGeo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    s.add(new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));

    // Ground: asphalt everywhere, lighter concrete pads under buildings.
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W + 160, H + 160), new THREE.MeshLambertMaterial({ map: asphaltTex(), color: 0x9a9fab }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; s.add(ground);
    const padTex = asphaltTex();
    for (const [, x0, z0, x1, z1] of BUILDINGS) {
      const tex = padTex.clone(); tex.needsUpdate = true; tex.repeat.set((x1 - x0 + 8) / 18, (z1 - z0 + 8) / 18);
      const padMat = new THREE.MeshLambertMaterial({ map: tex, color: 0x8b8378, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 + 8, z1 - z0 + 8), padMat);
      m.rotation.x = -Math.PI / 2; const [wx, wz] = toWorld((x0 + x1) / 2, (z0 + z1) / 2); m.position.set(wx, 0.08, wz); m.receiveShadow = true; s.add(m);
    }
    const roadTex = asphaltTex();
    for (const [x0, z0, x1, z1] of ROADS) {
      const tex = roadTex.clone(); tex.needsUpdate = true; tex.repeat.set((x1 - x0) / 14, (z1 - z0) / 14);
      const roadMat = new THREE.MeshLambertMaterial({ map: tex, color: 0x767a85, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), roadMat);
      m.rotation.x = -Math.PI / 2; const [wx, wz] = toWorld((x0 + x1) / 2, (z0 + z1) / 2); m.position.set(wx, 0.04, wz); m.receiveShadow = true; s.add(m);
    }
    // Road markings: dashed centre lines on the main roads.
    const dashMat = new THREE.MeshBasicMaterial({ color: 0xd9c27a, transparent: true, opacity: 0.55, depthWrite: false });
    const dash = new THREE.PlaneGeometry(3, 0.35);
    Object.assign(dashMat, { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const lanes = ROADS.map(([x0, z0, x1, z1]) => (x1 - x0 > z1 - z0 ? ["h", (z0 + z1) / 2, x0, x1] : ["v", (x0 + x1) / 2, z0, z1]));
    for (const [dir, at, from, to] of lanes) {
      for (let t = from + 4; t < to - 4; t += 7) {
        const x = dir === "h" ? t : at, z = dir === "h" ? at : t;
        if (blocked(x, z, 0)) continue;
        const m = new THREE.Mesh(dash, dashMat); m.rotation.x = -Math.PI / 2; if (dir === "v") m.rotation.z = Math.PI / 2;
        const [wx, wz] = toWorld(x, z); m.position.set(wx, 0.12, wz); s.add(m);
      }
    }

    // Buildings.
    const wt = wallTex();
    const winGeo = new THREE.PlaneGeometry(2.2, 1.4);
    const winLit = new THREE.MeshBasicMaterial({ color: 0xffc46b });
    const winCool = new THREE.MeshBasicMaterial({ color: 0x8fb8ff });
    const winDark = new THREE.MeshLambertMaterial({ color: 0x15181e });
    const r = rng(4242);
    this.lampSpots = [];
    for (const [name, x0, z0, x1, z1, hgt, col] of BUILDINGS) {
      const w = x1 - x0, d = z1 - z0, [wx, wz] = toWorld((x0 + x1) / 2, (z0 + z1) / 2);
      const isShop = name.startsWith("SHOP");
      const mat = new THREE.MeshLambertMaterial({ map: wt, color: col, transparent: true });
      const roofMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(col).multiplyScalar(0.55), transparent: true });
      const bld = { x0, z0, x1, z1, h: hgt, mats: [mat, roofMat], extras: [], fade: 1 };
      (this.buildingsFx ||= []).push(bld);
      const track = (m) => { bld.extras.push(m); return m; };
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), [mat, mat, roofMat, roofMat, mat, mat]);
      box.position.set(wx, hgt / 2, wz); box.castShadow = true; box.receiveShadow = true; s.add(box);
      // Roof clutter: AC units and vents.
      for (let k = 0; k < 3; k++) {
        const u = new THREE.Mesh(new THREE.BoxGeometry(3 + r() * 3, 1.4, 2.4), new THREE.MeshLambertMaterial({ color: 0x5b6069 }));
        u.position.set(wx + (r() - 0.5) * (w - 8), hgt + 0.7, wz + (r() - 0.5) * (d - 6)); u.castShadow = true; s.add(track(u));
      }
      // Windows on the long faces (south = +z world, north = -z world).
      for (const face of [1, -1]) {
        for (let x = x0 + 4; x < x1 - 3; x += 5.5) {
          const roll = r();
          const m = new THREE.Mesh(winGeo, roll < 0.42 ? winLit : roll < 0.55 ? winCool : winDark);
          const [px] = toWorld(x, 0);
          m.position.set(px, hgt * 0.62, wz + face * (d / 2 + 0.05));
          if (face < 0) m.rotation.y = Math.PI;
          s.add(track(m));
        }
      }
      // Sign on the south face.
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(16, w * 0.4), Math.min(16, w * 0.4) / 4), new THREE.MeshBasicMaterial({ map: labelTex(name, isShop ? "#18324a" : "#1c222c", "#f4f1ea"), fog: true }));
      sign.position.set(wx, hgt * 0.84, wz + d / 2 + 0.08); s.add(track(sign));
      // Roll-up door + wall lamp at the south face.
      const door = new THREE.Mesh(new THREE.PlaneGeometry(7, 5.5), new THREE.MeshLambertMaterial({ color: isShop ? 0x2a2f38 : 0x50565f }));
      const doorX = isShop ? toWorld(name === "SHOP A" ? SHOPS.you.x : SHOPS.rival.x, 0)[0] : wx + (r() - 0.5) * (w - 14);
      door.position.set(doorX, 2.75, wz + d / 2 + 0.07); s.add(door);
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.35, 0.6), new THREE.MeshBasicMaterial({ color: 0xffd38a }));
      bulb.position.set(doorX, 6.3, wz + d / 2 + 0.4); s.add(bulb);
      this.lampSpots.push({ x: doorX, y: 5.8, z: wz + d / 2 + 2.2 });
      if (isShop) this.buildShopDoor(name === "SHOP A" ? "you" : "rival", doorX, wz + d / 2);
    }

    // Street lamps along the roads, with ground glow pools.
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x23262c });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xffcf7a });
    const pool = new THREE.MeshBasicMaterial({ map: glowTex("255,190,110"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const poolGeo = new THREE.PlaneGeometry(14, 14);
    const lampAt = [];
    for (let x = 14; x < W; x += 34) lampAt.push([x, 220], [x, 146], [x, 76], [x, 8]);
    for (let z = 30; z < H; z += 40) lampAt.push([92, z], [318, z]);
    for (const [x, z] of lampAt) {
      if (blocked(x, z, 1.2)) continue;
      const [wx, wz] = toWorld(x, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 7, 6), poleMat); pole.position.set(wx, 3.5, wz); pole.castShadow = true; s.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.3, 0.6), headMat); head.position.set(wx + 0.6, 7, wz); s.add(head);
      const g = new THREE.Mesh(poolGeo, pool); g.rotation.x = -Math.PI / 2; g.position.set(wx + 0.6, 0.24, wz); g.renderOrder = 2; s.add(g);
      this.lampSpots.push({ x: wx + 0.6, y: 6.6, z: wz });
    }
    // A few real lights that hop to the lamps nearest the player.
    this.lights = [];
    for (let k = 0; k < 5; k++) { const L = new THREE.PointLight(0xffb36b, 30, 26, 1.6); s.add(L); this.lights.push(L); }

    // Player light: keeps the area around you clearly lit at night.
    this.playerLight = new THREE.PointLight(0xfff0d6, 55, 18, 1.5);
    this.playerLight.position.set(0, 5, 0);
    s.add(this.playerLight);
    this.playerGlow = new THREE.Mesh(new THREE.PlaneGeometry(13, 13), new THREE.MeshBasicMaterial({ map: glowTex("255,236,200"), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 }));
    this.playerGlow.rotation.x = -Math.PI / 2; this.playerGlow.visible = false; this.playerGlow.renderOrder = 2;
    Object.assign(this.playerGlow.material, { polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    s.add(this.playerGlow);

    this.buildProps();
    buildGrid();
    this.buildSkyline();
    this.buildMinimapBase();
  }

  buildShopDoor(who, wx, faceZ) {
    const col = who === "you" ? 0x3ddc84 : RIVAL_TINT;
    const frameMat = new THREE.MeshBasicMaterial({ color: col });
    const g = new THREE.Group();
    const bars = [[0, 5.9, 8.2, 0.35], [-4, 2.9, 0.35, 6], [4, 2.9, 0.35, 6]];
    for (const [x, y, w, h] of bars) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.3), frameMat); m.position.set(x, y, 0); g.add(m); }
    const stripes = canvasTex(256, 32, (c, w, h) => { for (let x = -h; x < w; x += 32) { c.fillStyle = "#f0c014"; c.beginPath(); c.moveTo(x, h); c.lineTo(x + 16, 0); c.lineTo(x + 32, 0); c.lineTo(x + 16, h); c.fill(); c.fillStyle = "#111"; } });
    const hz = new THREE.Mesh(new THREE.PlaneGeometry(7, 0.7), new THREE.MeshBasicMaterial({ map: stripes })); hz.position.set(0, 5.3, 0.17); g.add(hz);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, 0.4), new THREE.MeshLambertMaterial({ color: 0x2b3038 })); panel.position.set(5.4, 1.7, 0.25); g.add(panel);
    const lightPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.8), new THREE.MeshBasicMaterial({ color: col })); lightPanel.position.set(5.4, 1.9, 0.46); g.add(lightPanel);
    g.position.set(wx, 0, faceZ + 0.1);
    this.scene.add(g);
    // Goal ring on the ground.
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 3.2, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.5, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; const [rx, rz] = toWorld(SHOPS[who].x, SHOPS[who].z); ring.position.set(rx, 0.18, rz); this.scene.add(ring);
    (this.goalRings ||= {})[who] = ring;
  }

  buildProps() {
    const r = rng(777);
    const containerCols = [0x8a3b2c, 0x2f5a7a, 0x3f6b3a, 0x7a6a2c];
    const crateMat = new THREE.MeshLambertMaterial({ color: 0xa57a44 });
    const palletMat = new THREE.MeshLambertMaterial({ color: 0x6b5233 });
    const ct = wallTex();
    for (const o of OBSTACLES) {
      const w = o.x1 - o.x0, d = o.z1 - o.z0, [wx, wz] = toWorld((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2);
      if (o.type === "container") {
        const tex = ct.clone(); tex.needsUpdate = true; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(Math.max(w, d) / 4, 1);
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 2.6, d), new THREE.MeshLambertMaterial({ map: tex, color: containerCols[Math.floor(r() * containerCols.length)] }));
        m.position.set(wx, 1.3, wz); m.castShadow = m.receiveShadow = true; this.scene.add(m);
      } else {
        const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.25, d), palletMat); base.position.set(wx, 0.125, wz); base.receiveShadow = true; this.scene.add(base);
        for (let x = o.x0 + 1; x < o.x1 - 0.6; x += 2) for (let z = o.z0 + 1; z < o.z1 - 0.6; z += 2) {
          const hgt = 0.8 + Math.floor(r() * 3) * 0.55;
          const c = new THREE.Mesh(new THREE.BoxGeometry(1.7, hgt, 1.7), crateMat); const [cx, cz] = toWorld(x, z);
          c.position.set(cx, 0.25 + hgt / 2, cz); c.castShadow = c.receiveShadow = true; this.scene.add(c);
        }
      }
    }
    // Perimeter fence.
    const fenceMat = new THREE.MeshLambertMaterial({ color: 0x3a3f47 });
    for (const [x, z, w, d] of [[W / 2, -0.5, W + 2, 0.3], [W / 2, H + 0.5, W + 2, 0.3], [-0.5, H / 2, 0.3, H + 2], [W + 0.5, H / 2, 0.3, H + 2]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, d), fenceMat); const [wx, wz] = toWorld(x, z); m.position.set(wx, 1.2, wz); this.scene.add(m);
    }
  }

  buildSkyline() {
    const r = rng(99);
    const mat = new THREE.MeshLambertMaterial({ color: 0x15141d });
    const winMat = new THREE.MeshBasicMaterial({ color: 0xc98a4a, fog: false });
    this.blinkers = [];
    for (let k = 0; k < 70; k++) {
      const a = r() * Math.PI * 2, rad = 330 + r() * 90, w = 12 + r() * 30, h = 14 + r() * 50;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * (0.6 + r())), mat);
      m.position.set(Math.cos(a) * rad, h / 2, Math.sin(a) * rad); m.lookAt(0, h / 2, 0); this.scene.add(m);
      for (let j = 0; j < 4; j++) if (r() < 0.5) { const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.4), winMat); q.position.set(m.position.x * 0.985, 4 + r() * (h - 6), m.position.z * 0.985); q.lookAt(0, q.position.y, 0); this.scene.add(q); }
      if (r() < 0.25) {
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(2, 3, h + 30, 10), mat); stack.position.set(m.position.x, (h + 30) / 2, m.position.z); this.scene.add(stack);
        const tip = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a, fog: false })); tip.position.set(m.position.x, h + 31, m.position.z); this.scene.add(tip); this.blinkers.push(tip);
      }
    }
  }

  // ---------------------------------------------------------------- zombies (instanced stand-ins)
  buildZombieMeshes() {
    const part = (w, h, d, x, y, z, hex) => {
      const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z);
      const c = new THREE.Color(hex), arr = [];
      for (let k = 0; k < g.attributes.position.count; k++) arr.push(c.r, c.g, c.b);
      g.setAttribute("color", new THREE.Float32BufferAttribute(arr, 3));
      return g;
    };
    const skin = 0x7fbf5a, shirt = 0x6b4a8c, rag = 0x8f8a7a;
    const body = mergeGeometries([
      part(0.62, 0.72, 0.38, 0, 1.08, 0, shirt),
      part(0.66, 0.14, 0.4, 0, 0.76, 0, rag),
      part(0.56, 0.54, 0.52, 0, 1.72, 0.04, skin),
      part(0.18, 0.08, 0.06, -0.12, 1.78, 0.31, 0xffffff),
      part(0.18, 0.08, 0.06, 0.12, 1.78, 0.31, 0xffffff),
      part(0.16, 0.16, 0.66, -0.4, 1.32, 0.32, skin),
      part(0.16, 0.16, 0.66, 0.4, 1.32, 0.32, skin),
    ]);
    const leg = part(0.22, 0.66, 0.24, 0, -0.33, 0, 0x3b3550);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.zMax = 180;
    this.zBody = new THREE.InstancedMesh(body, mat, this.zMax);
    this.zLegL = new THREE.InstancedMesh(leg, mat, this.zMax);
    this.zLegR = new THREE.InstancedMesh(leg, mat, this.zMax);
    for (const m of [this.zBody, this.zLegL, this.zLegR]) { m.castShadow = true; m.frustumCulled = false; m.count = 0; this.scene.add(m); }
    const tint = new THREE.Color();
    for (let k = 0; k < this.zMax; k++) { tint.setHSL(0.25 + Math.random() * 0.1, 0.25, 0.75 + Math.random() * 0.25); this.zBody.setColorAt(k, tint); this.zLegL.setColorAt(k, tint); this.zLegR.setColorAt(k, tint); }
  }

  // ---------------------------------------------------------------- characters
  async loadCharacters() {
    const loader = new GLTFLoader();
    const load = (url) => new Promise((res) => loader.load(url, res, undefined, () => res(null)));
    const names = ["prepper", "worker", "boss", "zombie-a", "zombie-b", "zombie-c"];
    const got = await Promise.all(names.map((n) => load(`./models/${n}.glb`)));
    const G = Object.fromEntries(names.map((n, k) => [n, got[k]]));
    // One shared scale so every character keeps the kit's proportions (zombies have bigger heads).
    const ref = G.worker || G.prepper || G.boss;
    if (ref) { const box = new THREE.Box3().setFromObject(ref.scene); this.charScale = 1.75 / Math.max(0.01, box.max.y - box.min.y); }
    this.models = { you: G.prepper || G.worker || G.boss, rival: G.worker || G.boss || G.prepper };
    for (const who of ["you", "rival"]) if (this.racers?.[who] && !this.racers[who].fig) this.attachFigure(this.racers[who]);
    // Zombie figure pool: only the zombies near the camera get a figure.
    this.zPool = {};
    for (const [t, def] of Object.entries(ZTYPES)) {
      const gl = G[def.model];
      if (!gl) continue;
      this.zPool[t] = [];
      for (let k = 0; k < POOL_PER_TYPE; k++) { const f = this.makeFigure(gl); f.group.visible = false; f.owner = null; this.scene.add(f.group); this.zPool[t].push(f); }
    }
    this.useZombieModels = Object.keys(this.zPool).length === 3;
    // Pickup and gun props.
    const propNames = ["pickups/circuit-board", "pickups/power-cell", "pickups/access-chip", "pickups/health", "pickups/speed", "pickups/access-module", "guns/shotgun", "guns/mpx", "guns/minigun"];
    const props = await Promise.all(propNames.map((n) => load(`./models/${n}.glb`)));
    this.props = {};
    propNames.forEach((n, k) => { if (props[k]) this.props[n] = props[k].scene; });
    this.ready = true;
    const go = document.getElementById("go"); go.disabled = false; go.textContent = "Start shift";
  }
  // Clone a prop at a given world size (longest side), optionally tinted toward a colour.
  prop(name, size, tint, tilt = 0) {
    const src = this.props?.[name];
    if (!src) return null;
    const m = src.clone(true);
    m.traverse((n) => {
      if (!n.isMesh) return;
      n.castShadow = true;
      if (tint) { n.material = n.material.clone(); n.material.color?.lerp(new THREE.Color(tint), 0.6); if (n.material.emissive) n.material.emissive.lerp(new THREE.Color(tint), 0.6); }
    });
    const box = new THREE.Box3().setFromObject(m), v = box.getSize(new THREE.Vector3());
    m.scale.setScalar(size / Math.max(v.x, v.y, v.z, 0.001));
    const g = new THREE.Group();
    if (tilt) { const t = new THREE.Group(); t.rotation.x = -tilt; t.add(m); g.add(t); } else g.add(m);
    return g;
  }
  makeFigure(gltf, tint) {
    const g = new THREE.Group();
    if (!gltf) {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.9, 4, 8), new THREE.MeshLambertMaterial({ color: tint || 0xff8a2a }));
      m.position.y = 0.8; m.castShadow = true; g.add(m);
      return { group: g };
    }
    const root = SkeletonUtils.clone(gltf.scene);
    root.traverse((n) => {
      if (HIDE_GEAR.has(n.name)) { n.visible = false; return; }
      if (n.name === "Backpack") n.rotation.y += Math.PI; // kit has it on the front
      if (!n.isMesh) return;
      n.castShadow = true; n.frustumCulled = false;
      const src = Array.isArray(n.material) ? n.material : [n.material];
      const next = src.map((m) => { const mm = new THREE.MeshLambertMaterial({ color: m.color ? m.color.clone() : 0xffffff, map: m.map || null }); if (tint) mm.color.lerp(new THREE.Color(tint), 0.25); return mm; });
      n.material = Array.isArray(n.material) ? next : next[0];
    });
    const box = new THREE.Box3().setFromObject(root);
    const sc = this.charScale || 1.75 / Math.max(0.01, box.max.y - box.min.y);
    root.scale.setScalar(sc);
    root.position.y = -box.min.y * sc;
    g.add(root);
    const mixer = new THREE.AnimationMixer(root), clips = {};
    for (const c of gltf.animations) clips[c.name] = c;
    const fig = { group: g, root, mixer, clips, cur: null, hand: root.getObjectByName("handslotr") || root.getObjectByName("handr") };
    this.play(fig, "Idle");
    return fig;
  }
  play(fig, name, once = false) {
    if (!fig.mixer || (fig.cur === name && !once) || !fig.clips[name]) return;
    if (!once && fig.oneshot > 0) return;
    const next = fig.mixer.clipAction(fig.clips[name]);
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); next.clampWhenFinished = once;
    if (once) fig.oneshot = Math.min(0.9, fig.clips[name].duration);
    next.reset().play();
    if (fig.action) fig.action.crossFadeTo(next, 0.15, false);
    fig.action = next; fig.cur = name;
  }
  attachFigure(r) {
    if (!this.models) return;
    r.fig = this.makeFigure(this.models[r.who], r.who === "rival" ? RIVAL_TINT : null);
    this.scene.add(r.fig.group);
    // Colour marker under each racer.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 28), new THREE.MeshBasicMaterial({ color: r.who === "you" ? 0x3ddc84 : RIVAL_TINT, transparent: true, opacity: 0.8, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.2; r.fig.group.add(ring);
    if (r.fig.hand) {
      const gun = new THREE.Group(), dark = new THREE.MeshLambertMaterial({ color: 0x23262c }), trim = new THREE.MeshLambertMaterial({ color: r.who === "you" ? 0x3ddc84 : RIVAL_TINT });
      const slide = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.34), dark); slide.position.set(0, 0.05, 0.1);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.17, 0.09), dark); grip.position.set(0, -0.05, 0); grip.rotation.x = 0.25;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.03, 0.2), trim); stripe.position.set(0, 0.1, 0.12);
      gun.add(slide, grip, stripe);
      const inv = 1 / (this.charScale || 1); gun.scale.setScalar(inv * 1.5);
      r.fig.hand.add(gun); r.fig.gun = gun; r.fig.pistol = gun;
    }
    this.holdGun(r);
  }
  // Show the picked-up gun in the hand (pistol when there's none).
  holdGun(r) {
    const f = r.fig; if (!f?.hand) return;
    if (f.held) { f.hand.remove(f.held); f.held = null; }
    const wpn = r.weapon && r.ammo > 0 ? WEAPONS[r.weapon] : null;
    if (f.pistol) f.pistol.visible = !wpn;
    if (!wpn) return;
    const g = this.prop(wpn.model, r.weapon === "minigun" ? 1.2 : 1.0);
    if (!g) { if (f.pistol) f.pistol.visible = true; return; }
    g.rotation.y = -Math.PI / 2; // model barrel +X -> forward
    g.scale.multiplyScalar(1 / (this.charScale || 1));
    f.hand.add(g); f.held = g;
  }

  // ---------------------------------------------------------------- items
  makeComponentMesh(comp, mine) {
    const col = mine ? comp.color : RIVAL_TINT;
    const g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.55 });
    let core = this.prop(comp.model, 1.8, mine ? null : RIVAL_TINT, 0.9);
    if (core) {}
    else if (comp.id === "a") { core = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.2, 0.9), mat); const chip = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.4), new THREE.MeshLambertMaterial({ color: 0xd8dde4 })); chip.position.y = 0.15; core.add(chip); }
    else if (comp.id === "b") { core = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.1, 12), mat); core.rotation.z = Math.PI / 2; }
    else { core = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.9), mat); const lock = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.12), new THREE.MeshLambertMaterial({ color: 0x1f2a22 })); lock.position.y = 0.2; core.add(lock); }
    core.position.y = 1.2; g.add(core);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.1, 6), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, depthWrite: false , polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.3; ring.renderOrder = 3; g.add(ring);

    g.userData.core = core;
    return g;
  }
  makePickupMesh(kind) {
    const isGun = !!WEAPONS[kind];
    const col = isGun ? 0xff9a3c : kind === "health" ? 0x36d06a : 0xf5c518;
    const g = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.6 });
    let core = isGun ? this.prop(WEAPONS[kind].model, kind === "minigun" ? 2.0 : 1.85, null, 0.6) : this.prop(`pickups/${kind}`, 1.45, null, 0.9);
    if (core) {}
    else if ((core = new THREE.Group()) && kind === "health") { core.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.26, 0.26), mat), new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.8, 0.26), mat)); }
    else if (kind === "speed") { const s = new THREE.Shape([new THREE.Vector2(0.1, 0.5), new THREE.Vector2(-0.3, -0.05), new THREE.Vector2(0, -0.05), new THREE.Vector2(-0.1, -0.5), new THREE.Vector2(0.3, 0.08), new THREE.Vector2(0, 0.08)]); core.add(new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: false }), mat)); }
    else { const b = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.3, 0.26), mat); const grip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.4, 0.22), mat); grip.position.set(-0.22, -0.28, 0); const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.2, 10), new THREE.MeshLambertMaterial({ color: 0x5fe0ff, emissive: 0x5fe0ff })); muzzle.rotation.z = Math.PI / 2; muzzle.position.x = 0.48; core.add(b, grip, muzzle); }
    core.position.y = 1.1; g.add(core);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 6), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75, depthWrite: false , polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.3; ring.renderOrder = 3; g.add(ring);
    g.userData.core = core;
    return g;
  }

  // ---------------------------------------------------------------- match
  newMatch() {
    this.clearMatch();
    const t = TIERS[this.tier];
    const r = rng((Date.now() ^ (Math.random() * 1e9)) >>> 0);
    this.rand = r;
    this.time = MATCH_SECONDS;
    this.state = "play";
    this.result = null;
    this.racers = {};
    for (const who of ["you", "rival"]) {
      this.racers[who] = { who, x: STARTS[who].x, z: STARTS[who].z, hp: 3, inv: 0, boost: 0, ammo: 0, fireT: 0, pistol: true, door: 0, have: new Set(), fig: null, facing: Math.PI, path: [], pathT: 0, goal: null, stuck: 0, lastX: 0, lastZ: 0 };
      this.attachFigure(this.racers[who]);
    }
    // Components: sample the 4-unit grid of clear outdoor points (rules from the map JSON),
    // then mirror each across x = W/2 for the rival so both routes are equally long.
    this.comps = [];
    const gap = RULES?.minimum_pairwise_distance_units ?? 75, clear = RULES?.clearance_units ?? 5, edge = RULES?.minimum_start_or_goal_distance_units ?? 22, step = RULES?.grid_spacing_units ?? 4;
    if (!this.eligible) {
      this.eligible = [];
      for (let x = step; x < W; x += step) for (let z = step; z < H; z += step) if (!blocked(x, z, clear) && !blocked(W - x, z, clear)) this.eligible.push({ x, z });
    }
    const keep = [STARTS.you, STARTS.rival, SHOPS.you, SHOPS.rival];
    let picks = null;
    for (let attempt = 0; attempt < (RULES?.max_resample_attempts ?? 2000) && !picks; attempt++) {
      const got = [];
      for (let k = 0; k < 3; k++) {
        const p = this.eligible[Math.floor(r() * this.eligible.length)];
        if (keep.some((q) => dist(p, q) < edge) || got.some((q) => dist(p, q) < gap)) break;
        got.push(p);
      }
      if (got.length === 3) picks = got;
    }
    if (!picks) picks = [{ x: 160, z: 224 }, { x: 368, z: 12 }, { x: 92, z: 144 }]; // example seed from the map file
    COMP.forEach((c, k) => {
      const p = picks[k];
      for (const who of ["you", "rival"]) {
        const pos = who === "you" ? p : { x: W - p.x, z: p.z };
        const mesh = this.makeComponentMesh(c, who === "you");
        const [wx, wz] = toWorld(pos.x, pos.z); mesh.position.set(wx, 0, wz); this.scene.add(mesh);
        const comp = { ...c, owner: who, x: pos.x, z: pos.z, taken: false, mesh };
        if (who === "you") {
          // Haze centre is offset from the part so the circle shows the area, not the spot.
          let hx = pos.x, hz = pos.z;
          for (let tries = 0; tries < 20; tries++) {
            const a = r() * Math.PI * 2, d = HAZE_RADIUS * (0.2 + r() * 0.5);
            hx = Math.min(W - 8, Math.max(8, pos.x + Math.cos(a) * d)); hz = Math.min(H - 8, Math.max(8, pos.z + Math.sin(a) * d));
            if (dist({ x: hx, z: hz }, pos) < HAZE_RADIUS * 0.75) break;
          }
          const rgb = [(c.color >> 16) & 255, (c.color >> 8) & 255, c.color & 255].join(",");
          const haze = new THREE.Mesh(new THREE.PlaneGeometry(HAZE_RADIUS * 2, HAZE_RADIUS * 2), new THREE.MeshBasicMaterial({ map: hazeTex(rgb), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
          haze.rotation.x = -Math.PI / 2; haze.renderOrder = 2;
          const [hwx, hwz] = toWorld(hx, hz); haze.position.set(hwx, 0.22, hwz); this.scene.add(haze);
          Object.assign(comp, { haze, hx, hz });
        }
        this.comps.push(comp);
      }
    });
    // Random pickups anywhere walkable.
    this.pickups = [];
    const gunKind = () => { let x = r(); for (const [k, w] of GUN_WEIGHTS) { if ((x -= w) <= 0) return k; } return "mpx"; };
    // Per 4 drops: 1 gun, 1 health, 2 speed (speed drops doubled).
    for (let k = 0; k < PICKUP_COUNT; k++) this.spawnPickup(k % 4 === 0 ? gunKind() : k % 4 === 1 ? "health" : "speed");
    // Zombies.
    this.zombies = [];
    for (let k = 0; k < t.zombies; k++) {
      let p = randomWalkable(r, [STARTS.you, STARTS.rival], TUNE.startSafe, 1);
      if (r() < TUNE.guardShare && this.comps.length) {
        const c = this.comps[Math.floor(r() * this.comps.length)];
        for (let tries = 0; tries < 30; tries++) {
          const a = r() * Math.PI * 2, d = 5 + r() * TUNE.guardRadius, q = { x: c.x + Math.cos(a) * d, z: c.z + Math.sin(a) * d };
          if (!blocked(q.x, q.z, 1) && dist(q, STARTS.you) > TUNE.startSafe && dist(q, STARTS.rival) > TUNE.startSafe) { p = q; break; }
        }
      }
      const roll = r(), type = roll < ZTYPES.a.share ? "a" : roll < ZTYPES.a.share + ZTYPES.b.share ? "b" : "c";
      const zt = ZTYPES[type];
      this.zombies.push({ type, hp: zt.hp, x: p.x, z: p.z, hx: p.x, hz: p.z, dir: r() * Math.PI * 2, wanderT: r() * 3, target: null, stun: 0, dead: 0, fall: 0, phase: r() * 6, speed: Math.min(ZOMBIE_MAX_SPEED, t.chase * zt.speed * (0.92 + r() * 0.16)) });
    }
    this.shots = [];
    this.hudShow(true);
    this.toast("GO! Find your three parts.", 2.2);
  }
  clearMatch() {
    for (const c of this.comps || []) { this.scene.remove(c.mesh); c.haze && this.scene.remove(c.haze); }
    for (const p of this.pickups || []) this.scene.remove(p.mesh);
    for (const s of this.shots || []) this.scene.remove(s.line);
    for (const r of Object.values(this.racers || {})) { r.fig && this.scene.remove(r.fig.group); r.module && this.scene.remove(r.module); }
    this.comps = []; this.pickups = []; this.shots = []; this.zombies = []; this.racers = {};
    this.zBody.count = this.zLegL.count = this.zLegR.count = 0;
    for (const list of Object.values(this.zPool || {})) for (const f of list) { f.owner = null; f.group.visible = false; }
  }
  spawnPickup(kind) {
    const avoid = [...(this.pickups || []).filter((p) => p.active), ...Object.values(this.racers || {}), ...(this.comps || []), STARTS.you, STARTS.rival, SHOPS.you, SHOPS.rival];
    const p = randomWalkable(this.rand, avoid, 12, 1.5);
    const mesh = this.makePickupMesh(kind);
    const [wx, wz] = toWorld(p.x, p.z); mesh.position.set(wx, 0, wz); this.scene.add(mesh);
    this.pickups.push({ kind, x: p.x, z: p.z, mesh, active: true, respawn: 0 });
  }

  // ---------------------------------------------------------------- update
  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const now = this.clock.elapsedTime;
    if (this.state === "play") this.step(dt);
    this.animate(dt, now);
    this.renderer.render(this.scene, this.camera);
  }

  step(dt) {
    this.time -= dt;
    const you = this.racers.you, rival = this.racers.rival;
    // Player movement (camera looks north, so screen up = +Z).
    let ix = this.input.x, iy = this.input.y;
    const k = this.input.keys;
    if (k.has("arrowleft") || k.has("a")) ix -= 1;
    if (k.has("arrowright") || k.has("d")) ix += 1;
    if (k.has("arrowup") || k.has("w")) iy -= 1;
    if (k.has("arrowdown") || k.has("s")) iy += 1;
    const mag = Math.hypot(ix, iy);
    if (mag > 1) { ix /= mag; iy /= mag; }
    this.moveRacer(you, ix, -iy, dt);
    you.aiming = false;
    const aim = this.input.aim;
    if (aim && aim.id != null && this.viewW) {
      const ndc = new THREE.Vector2((aim.x / this.viewW) * 2 - 1, -(aim.y / this.viewH) * 2 + 1);
      this.raycaster ||= new THREE.Raycaster();
      this.raycaster.setFromCamera(ndc, this.camera);
      const hit = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.aimPlane ||= new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.1), hit)) {
        const mx = hit.x + W / 2, mz = H / 2 - hit.z, dx = mx - you.x, dz = mz - you.z;
        if (Math.hypot(dx, dz) > 0.3) { you.aimDir = Math.atan2(dx, -dz); you.aiming = true; you.aimPoint = { x: mx, z: mz }; }
      }
    }
    this.rivalBrain(rival, dt);
    for (const r of [you, rival]) this.racerTick(r, dt);
    this.zombieTick(dt);
    this.itemTick(dt);
    for (let k2 = this.shots.length - 1; k2 >= 0; k2--) { const s = this.shots[k2]; s.t -= dt; s.line.material.opacity = Math.max(0, s.t / 0.15); if (s.t <= 0) { this.scene.remove(s.line); this.shots.splice(k2, 1); } }
    if (this.time <= 0) {
      const a = you.have.size, b = rival.have.size;
      this.finish(a > b ? "win" : a < b ? "lose" : "draw", a === b ? "Time's up. Dead even." : `Time's up. ${a > b ? "You" : "The rival"} had more parts.`);
    }
    this.hudTick();
  }

  moveRacer(r, mx, mz, dt) {
    const spd = (r.who === "you" ? PLAYER_SPEED : TIERS[this.tier].rival) * (r.boost > 0 ? BOOST : 1);
    r.moving = Math.hypot(mx, mz) > 0.05;
    if (r.moving) {
      r.x += mx * spd * dt; r.z += mz * spd * dt;
      r.facing = Math.atan2(mx, -mz);
    }
    resolve(r, 0.45);
    r.speedNow = r.moving ? spd * Math.min(1, Math.hypot(mx, mz)) : 0;
  }

  racerTick(r, dt) {
    r.inv = Math.max(0, r.inv - dt);
    r.boost = Math.max(0, r.boost - dt);
    // Components.
    for (const c of this.comps) if (!c.taken && c.owner === r.who && dist(c, r) < 2.2) {
      c.taken = true; c.mesh.visible = false; if (c.haze) c.haze.visible = false; r.have.add(c.id);
      if (r.who === "you") this.toast(`${c.name} ${r.have.size}/3${r.have.size === 3 ? " · Get to Shop A!" : ""}`, 1.8);
      else r.pause = TUNE.rivalPause * (0.6 + Math.random() * 0.8);
      r.path = []; r.goal = null;
    }
    // Pickups.
    for (const p of this.pickups) if (p.active && dist(p, r) < 1.8) {
      if (p.kind === "health" && r.hp >= 3) continue;
      p.active = false; p.mesh.visible = false; p.respawn = PICKUP_RESPAWN;
      const wpn = WEAPONS[p.kind];
      if (wpn) { r.weapon = p.kind; r.ammo = wpn.ammo; this.holdGun(r); }
      else if (p.kind === "health") r.hp = Math.min(3, r.hp + 1); else r.boost = BOOST_SECONDS;
      if (r.who === "you") this.toast(wpn ? `${wpn.name} · ${wpn.ammo} rounds` : p.kind === "health" ? "+1 heart" : "Speed boost!", 1.3);
      r.path = []; r.goal = null;
    }
    // Shooting. You fire with the fire button / space toward where you face (small aim assist).
    // The rival fires on its own, but reacts slowly and misses some shots.
    r.fireT = Math.max(0, r.fireT - dt);
    const wpn = r.ammo > 0 && WEAPONS[r.weapon] ? WEAPONS[r.weapon] : PISTOL;
    const wantFire = r.who === "you" ? r.aiming || this.input.fire || this.input.keys.has(" ") : true;
    if (wantFire && r.fireT <= 0) {
      const dirA = r.who === "you" && r.aiming ? r.aimDir : r.facing;
      const fx = Math.sin(dirA), fz = -Math.cos(dirA); // direction -> map vector
      let targets = [];
      if (r.who === "you") {
        const cosCone = Math.cos(wpn.cone);
        targets = this.zombies.filter((z) => { if (z.dead) return false; const dx = z.x - r.x, dz = z.z - r.z, d = Math.hypot(dx, dz); return d < wpn.range && d > 0.01 && (dx * fx + dz * fz) / d > cosCone; })
          .sort((a, b) => dist(a, r) - dist(b, r)).slice(0, wpn.pellets);
      } else {
        const near = this.zombies.filter((z) => !z.dead && dist(z, r) < wpn.range * 0.85).sort((a, b) => dist(a, r) - dist(b, r));
        if (near.length) { r.react = (r.react || 0) + dt; if (r.react > TUNE.rivalReact) targets = near.slice(0, wpn.pellets); } else r.react = 0;
      }
      if (r.who === "you" || targets.length) {
        r.fireT = wpn.rate;
        let hits = 0;
        for (const z of targets) if (r.who === "you" || Math.random() < TUNE.rivalAim) { this.shoot(z, r, wpn.color, wpn.dmg); hits++; }
        if (!hits) this.tracer(r, targets[0] ? { x: targets[0].x + (Math.random() - 0.5) * 3, z: targets[0].z + (Math.random() - 0.5) * 3 } : { x: r.x + fx * wpn.range, z: r.z + fz * wpn.range }, wpn.color);
        if (wpn !== PISTOL) { r.ammo -= 1; if (r.ammo <= 0) { r.weapon = null; this.holdGun(r); if (r.who === "you") this.toast("Out of ammo · pistol", 1.2); } }
        if (targets[0] && r.who !== "you") { r.aimAt = targets[0]; r.aimT = 0.4; }
      }
    }
    r.aimT = Math.max(0, (r.aimT || 0) - dt);
    // Door panel.
    const shop = SHOPS[r.who];
    if (r.have.size === 3 && dist(r, shop) < 3.2) {
      r.door += dt;
      if (r.door >= DOOR_SECONDS) this.finish(r.who === "you" ? "win" : "lose", r.who === "you" ? "You made it inside Shop A." : "The rival got into Shop B first.");
    } else r.door = Math.max(0, r.door - dt * 2);
  }

  hurt(r, z) {
    if (r.inv > 0 || this.state !== "play") return;
    r.hp -= 1; r.inv = TUNE.invuln; r.door = 0;
    const d = Math.max(0.01, dist(z, r));
    r.x += ((r.x - z.x) / d) * 1.6; r.z += ((r.z - z.z) / d) * 1.6; resolve(r, 0.45);
    z.attackT = 0.6; z.stun = TUNE.biteStun; z.target = null; z.x -= ((r.x - z.x) / d) * 1.5; z.z -= ((r.z - z.z) / d) * 1.5;
    for (const o of this.zombies) if (o !== z && !o.dead && dist(o, r) < 2.5) o.stun = Math.max(o.stun, TUNE.crowdStun);
    if (r.who === "you") { this.toast(r.hp > 0 ? `Bitten! ${"♥".repeat(r.hp)}` : "", 1); this.shake = 0.35; }
    if (r.hp <= 0) this.finish(r.who === "you" ? "lose" : "win", r.who === "you" ? "The zombies got you." : "The zombies got the rival.");
  }

  tracer(from, to, color) {
    const [ax, az] = toWorld(from.x, from.z), [bx, bz] = toWorld(to.x, to.z);
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(ax, 1.15, az), new THREE.Vector3(bx, 1.1, bz)]);
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1 }));
    this.scene.add(line); this.shots.push({ line, t: 0.12 });
  }
  shoot(z, by, color, dmg = 1) {
    z.hp -= dmg; z.flash = 0.12;
    this.tracer(by, z, color);
    if (z.hp <= 0) { z.dead = ZOMBIE_RESPAWN; z.fall = 0; z.target = null; }
    else { z.stun = 0.5; const d = Math.max(0.01, dist(z, by)); z.x += ((z.x - by.x) / d) * 0.8; z.z += ((z.z - by.z) / d) * 0.8; }
  }

  zombieTick(dt) {
    const racers = [this.racers.you, this.racers.rival];
    const r = this.rand;
    // Simple spatial hash for separation.
    const bucket = new Map(), key = (x, z) => ((x / 3) | 0) * 1000 + ((z / 3) | 0);
    for (const z of this.zombies) if (!z.dead) { const k = key(z.x, z.z); (bucket.get(k) || bucket.set(k, []).get(k)).push(z); }
    for (const z of this.zombies) {
      if (z.dead) {
        z.fall = Math.min(1, z.fall + dt * 3);
        z.dead -= dt;
        if (z.dead <= 0) { const p = randomWalkable(r, racers, 30, 1); Object.assign(z, { x: p.x, z: p.z, hx: p.x, hz: p.z, dead: 0, fall: 0, target: null, hp: ZTYPES[z.type].hp }); }
        continue;
      }
      if (z.stun > 0) { z.stun -= dt; continue; }
      // Pick up / drop a target.
      if (z.target && (dist(z, z.target) > TUNE.giveUp || z.target.hp <= 0)) z.target = null;
      if (!z.target) { for (const t of racers) if (dist(z, t) < TUNE.aggro) { z.target = t; break; } }
      let mx = 0, mz = 0, spd;
      if (z.target) {
        const d = Math.max(0.01, dist(z, z.target));
        mx = (z.target.x - z.x) / d; mz = (z.target.z - z.z) / d; spd = z.speed;
        if (d < TUNE.hitRadius) this.hurt(z.target, z);
      } else {
        z.wanderT -= dt;
        if (z.wanderT <= 0) { z.wanderT = 2 + r() * 4; z.dir = dist(z, { x: z.hx, z: z.hz }) > 10 ? Math.atan2(z.hz - z.z, z.hx - z.x) : r() * Math.PI * 2; z.idle = r() < 0.35; }
        if (!z.idle) { mx = Math.cos(z.dir); mz = Math.sin(z.dir); }
        spd = 0.85;
      }
      // Separation.
      const k = key(z.x, z.z);
      for (const off of [0, 1, -1, 1000, -1000]) {
        const list = bucket.get(k + off); if (!list) continue;
        for (const o of list) { if (o === z) continue; const dx = z.x - o.x, dz = z.z - o.z, d = Math.hypot(dx, dz); if (d > 0 && d < 0.9) { mx += (dx / d) * 0.6; mz += (dz / d) * 0.6; } }
      }
      const m = Math.hypot(mx, mz);
      if (m > 0.01) { z.x += (mx / m) * spd * dt; z.z += (mz / m) * spd * dt; z.face = Math.atan2(mx, -mz); }
      z.moving = m > 0.01;
      resolve(z, 0.4);
    }
  }

  itemTick(dt) {
    for (const p of this.pickups) if (!p.active) {
      p.respawn -= dt;
      if (p.respawn <= 0) {
        const q = randomWalkable(this.rand, Object.values(this.racers), 20, 1.5);
        Object.assign(p, { x: q.x, z: q.z, active: true });
        const [wx, wz] = toWorld(q.x, q.z); p.mesh.position.set(wx, 0, wz); p.mesh.visible = true;
      }
    }
  }

  // Rival AI: nearest missing part, then the shop. Grabs health when hurt, dodges zombies.
  rivalBrain(r, dt) {
    if (r.pause > 0) { r.pause -= dt; this.moveRacer(r, 0, 0, dt); return; }
    let goal;
    const mine = this.comps.filter((c) => c.owner === "rival" && !c.taken);
    if (r.hp <= 1) { const h = this.pickups.filter((p) => p.active && p.kind === "health").sort((a, b) => dist(a, r) - dist(b, r))[0]; if (h && dist(h, r) < 45) goal = h; }
    if (!goal && r.ammo === 0) { const g = this.pickups.filter((p) => p.active && p.kind !== "health").sort((a, b) => dist(a, r) - dist(b, r))[0]; if (g && dist(g, r) < (this.ai?.gunR ?? 22)) goal = g; }
    if (!goal) goal = mine.length ? mine.sort((a, b) => dist(a, r) - dist(b, r))[0] : SHOPS.rival;
    r.pathT -= dt;
    if (goal !== r.goal || r.pathT <= 0 || !r.path.length) { r.goal = goal; r.path = findPath(r, goal, this.dangerGrid(r)); r.pathT = 1.6; }
    let wp = r.path[0];
    while (wp && dist(wp, r) < 1.2 && r.path.length > 1) { r.path.shift(); wp = r.path[0]; }
    let mx = 0, mz = 0;
    if (wp) { const d = Math.max(0.01, dist(wp, r)); mx = (wp.x - r.x) / d; mz = (wp.z - r.z) / d; }
    // Dodge chasing zombies.
    const DR = this.ai?.dodgeR ?? 6, DW = this.ai?.dodgeW ?? 1.6 * TUNE.rivalDodge;
    const fx = mx, fz = mz; // path direction
    let sx = 0, sz = 0;
    for (const z of this.zombies) {
      if (z.dead) continue;
      const d = dist(z, r);
      if (d >= DR || d < 0.01) continue;
      const tx = (z.x - r.x) / d, tz = (z.z - r.z) / d; // toward zombie
      const ahead = tx * fx + tz * fz;
      if (ahead < -0.2) continue; // behind us: just keep running, we're faster
      // Sidestep around zombies in front, push away from ones right beside us.
      const side = fx * tz - fz * tx >= 0 ? -1 : 1;
      const w = ((DR - d) / DR) ** 1.3 * DW * (ahead > 0.4 ? 1 : 0.6);
      sx += (-tz * side) * w - tx * w * 0.35; sz += (tx * side) * w - tz * w * 0.35;
    }
    // Never let dodging cancel forward progress along the path.
    mx = fx + sx; mz = fz + sz;
    if (mx * fx + mz * fz < 0.25 && (fx || fz)) { const k = Math.hypot(sx, sz) || 1; mx = fx * 0.6 + (sx / k) * 0.8; mz = fz * 0.6 + (sz / k) * 0.8; }
    const m = Math.hypot(mx, mz);
    if (m > 0) { mx /= m; mz /= m; }
    // At the shop with all parts: stand still on the panel.
    if (r.have.size === 3 && dist(r, SHOPS.rival) < 2.2) { mx = 0; mz = 0; }
    this.moveRacer(r, mx, mz, dt);
    r.stuck = Math.hypot(r.x - r.lastX, r.z - r.lastZ) < 0.02 && (mx || mz) ? r.stuck + dt : 0;
    r.lastX = r.x; r.lastZ = r.z;
    if (r.stuck > 0.6) { r.path = []; r.stuck = 0; r.x += (Math.random() - 0.5); r.z += (Math.random() - 0.5); resolve(r, 0.45); }
  }

  // Cost map that steers the rival's path around groups of zombies.
  dangerGrid(r) {
    const d = (this._danger ||= new Float32Array(GW * GH)); d.fill(0);
    const R = 3; // cells (6 units)
    for (const z of this.zombies) {
      if (z.dead || dist(z, r) > 90) continue;
      const [ci, cj] = cellOf(z.x, z.z);
      for (let j = Math.max(0, cj - R); j <= Math.min(GH - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(GW - 1, ci + R); i++) {
        const q = Math.hypot(i - ci, j - cj); if (q <= R) d[j * GW + i] += (this.ai?.dangerW ?? 4) * (1 - q / (R + 1));
      }
    }
    return d;
  }
  finish(result, why) {
    if (this.state !== "play") return;
    this.state = "over";
    this.result = result;
    const t = TIERS[this.tier];
    const s = this.save;
    let reward = "", unlock = "";
    if (result === "win") {
      s.wins += 1; s.pending.cash += t.cash; s.pending.xp += t.xp;
      reward = `+${money(t.cash)} · +${t.xp.toLocaleString("en-US")} XP`;
      if (this.tier + 1 === s.unlocked && s.unlocked < TIERS.length) { s.unlocked += 1; unlock = `Unlocked: ${TIERS[s.unlocked - 1].name}`; }
    } else if (result === "lose") { s.losses += 1; s.pending.xp += LOSS_XP; reward = `+${LOSS_XP} XP`; }
    else { s.pending.xp += DRAW_XP; reward = `+${DRAW_XP} XP`; }
    writeSave(s);
    setTimeout(() => {
      document.getElementById("end-title").textContent = result === "win" ? "YOU WIN" : result === "lose" ? "YOU LOSE" : "DRAW";
      document.getElementById("end-title").style.color = result === "win" ? "#3ddc84" : result === "lose" ? "#ff4d5e" : "#f0c014";
      document.getElementById("end-sub").textContent = why;
      document.getElementById("end-reward").textContent = reward + " · paid out in the shop";
      document.getElementById("end-unlock").textContent = unlock;
      document.getElementById("end").hidden = false;
      this.hudShow(false);
    }, 900);
  }

  // ---------------------------------------------------------------- visuals
  animate(dt, now) {
    const you = this.racers?.you;
    // Racers.
    for (const r of Object.values(this.racers || {})) {
      if (!r.fig) { this.attachFigure(r); if (!r.fig) continue; }
      const [wx, wz] = toWorld(r.x, r.z);
      r.fig.group.position.set(wx, 0, wz);
      const cur = r.fig.group.rotation.y, want = r.aiming ? r.aimDir : r.aimT > 0 && r.aimAt ? Math.atan2(r.aimAt.x - r.x, -(r.aimAt.z - r.z)) : r.facing;
      r.fig.group.rotation.y = cur + Math.atan2(Math.sin(want - cur), Math.cos(want - cur)) * Math.min(1, dt * 12);
      r.fig.group.visible = !(r.inv > 0 && Math.floor(now * 14) % 2 === 0);
      if (r.fig.mixer) { if (r.fig.oneshot > 0) r.fig.oneshot -= dt; if (r.fig.action) r.fig.action.timeScale = r.speedNow > 0.2 ? Math.max(0.9, r.speedNow / 3.6) : 1; this.play(r.fig, this.state !== "play" ? "Idle" : r.speedNow > 5.4 ? "Running_A" : r.speedNow > 0.2 ? "Running_A" : "Idle"); r.fig.mixer.update(dt); }
    }
    // Zombies: kit models from a pool for the ones near the camera; low-poly stand-ins if models are missing.
    if (this.useZombieModels) {
      this.zBody.count = this.zLegL.count = this.zLegR.count = 0;
      const [cfx, cfz] = you ? [you.x, you.z] : [W / 2, H / 2];
      for (const z of this.zombies || []) {
        const near = Math.abs(z.x - cfx) < DRAW_RADIUS && Math.abs(z.z - cfz) < DRAW_RADIUS && !(z.dead && z.fall >= 1 && z.dead < ZOMBIE_RESPAWN - 2.2);
        if (!near) { if (z.fig) { z.fig.group.visible = false; z.fig.owner = null; z.fig = null; } continue; }
        if (!z.fig) { const f = this.zPool[z.type].find((q) => !q.owner); if (!f) continue; f.owner = z; z.fig = f; f.group.visible = true; f.root.rotation.set(0, 0, 0); f.root.position.y = f.root.userData.y0 ??= f.root.position.y; }
        const f = z.fig, [wx, wz] = toWorld(z.x, z.z);
        f.group.position.set(wx, 0, wz);
        const want = z.face || 0, cur = f.group.rotation.y;
        f.group.rotation.y = cur + Math.atan2(Math.sin(want - cur), Math.cos(want - cur)) * Math.min(1, dt * 8);
        if (z.dead) {
          f.root.rotation.x = -z.fall * Math.PI / 2; f.root.position.y = f.root.userData.y0 + z.fall * 0.25;
          this.play(f, "Idle");
        } else {
          f.root.rotation.x = 0; f.root.position.y = f.root.userData.y0;
          if (z.attackT > 0) { z.attackT = 0; this.play(f, "Interact", true); }
          else this.play(f, z.target && !z.stun ? "Running_A" : z.moving ? "Walking_A" : "Idle");
          const act = f.action; if (act) act.timeScale = f.cur === "Running_A" ? 0.75 + z.speed * 0.15 : f.cur === "Walking_A" ? 0.55 : 1;
        }
        if (f.oneshot > 0) f.oneshot -= dt;
        f.mixer.update(dt);
        const fl = z.flash > 0; if (fl) z.flash -= dt;
        if (fl !== !!f.flashing) { f.flashing = fl; f.root.traverse((n) => { if (n.isMesh) for (const m of [].concat(n.material)) m.emissive?.setHex(fl ? 0x7a1010 : 0x000000); }); }
      }
      for (const list of Object.values(this.zPool)) for (const f of list) if (f.owner && !this.zombies.includes(f.owner)) { f.owner = null; f.group.visible = false; }
    } else {
    let n = 0;
    for (const z of this.zombies || []) {
      if (n >= this.zMax) break;
      const [wx, wz] = toWorld(z.x, z.z);
      z.phase += dt * (z.target ? 9 : z.moving ? 4 : 1.2);
      const bob = z.moving ? Math.abs(Math.sin(z.phase)) * 0.08 : 0;
      const lean = z.dead ? -z.fall * Math.PI / 2 : Math.sin(z.phase * 0.5) * 0.08 + (z.target ? 0.18 : 0.05);
      this.tmpQ.setFromEuler(new THREE.Euler(lean, z.face || 0, Math.sin(z.phase * 0.5) * 0.06, "YXZ"));
      this.tmpV.set(wx, 0.66 + bob - (z.dead ? z.fall * 0.5 : 0), wz);
      const base = new THREE.Matrix4().compose(this.tmpV, this.tmpQ, this.tmpS);
      this.zBody.setMatrixAt(n, new THREE.Matrix4().multiplyMatrices(base, new THREE.Matrix4().makeTranslation(0, -0.66, 0)));
      const swing = z.moving && !z.dead ? Math.sin(z.phase) * 0.6 : 0;
      this.zLegL.setMatrixAt(n, new THREE.Matrix4().multiplyMatrices(base, new THREE.Matrix4().makeTranslation(-0.15, 0, 0).multiply(new THREE.Matrix4().makeRotationX(swing))));
      this.zLegR.setMatrixAt(n, new THREE.Matrix4().multiplyMatrices(base, new THREE.Matrix4().makeTranslation(0.15, 0, 0).multiply(new THREE.Matrix4().makeRotationX(-swing))));
      if (z.dead && z.fall >= 1 && z.dead < ZOMBIE_RESPAWN - 2) continue; // gone after a couple of seconds
      n++;
    }
    this.zBody.count = this.zLegL.count = this.zLegR.count = n;
    for (const m of [this.zBody, this.zLegL, this.zLegR]) m.instanceMatrix.needsUpdate = true;
    }
    // Items spin and bob.
    for (const c of this.comps || []) if (c.mesh.visible) { c.mesh.userData.core.rotation.y += dt * 1.6; c.mesh.userData.core.position.y = 1.2 + Math.sin(now * 2 + c.x) * 0.15; }
    for (const p of this.pickups || []) if (p.mesh.visible) { p.mesh.userData.core.rotation.y += dt * 2; p.mesh.userData.core.position.y = 1.1 + Math.sin(now * 2.4 + p.z) * 0.12; }
    // Assembled access module hovers over anyone carrying all three parts.
    for (const r of Object.values(this.racers || {})) {
      if (!r.fig) continue;
      if (r.have.size === 3 && !r.module) { r.module = this.prop("pickups/access-module", 1.05, r.who === "rival" ? RIVAL_TINT : null, 0.9); if (r.module) this.scene.add(r.module); }
      if (r.module) { const [mx, mz] = toWorld(r.x, r.z); r.module.position.set(mx, 2.55 + Math.sin(now * 3) * 0.1, mz); r.module.rotation.y += dt * 2; }
    }
    for (const [who, ring] of Object.entries(this.goalRings || {})) { const r = this.racers?.[who]; ring.material.opacity = r && r.have.size === 3 ? 0.55 + Math.sin(now * 6) * 0.35 : 0.3; }
    for (const b of this.blinkers || []) b.visible = Math.floor(now * 1.2 + b.position.x) % 2 === 0;

    // Camera follows the player (or orbits the park on the menu).
    let fx, fz;
    if (you) [fx, fz] = toWorld(you.x, you.z); else { fx = Math.sin(now * 0.05) * 60; fz = Math.cos(now * 0.05) * 40; }
    const portrait = this.camera.aspect < 1;
    const off = this.state === "menu" ? [0, 60, 75] : portrait ? [0, 13, 15] : [0, 12.5, 7.5];
    const target = new THREE.Vector3(fx + off[0], off[1], fz + off[2]);
    if (!this.camReady) { this.camera.position.copy(target); this.camReady = true; }
    this.camera.position.lerp(target, Math.min(1, dt * (this.state === "menu" ? 0.6 : 5)));
    if (this.shake > 0) { this.shake -= dt; this.camera.position.x += (Math.random() - 0.5) * this.shake; this.camera.position.y += (Math.random() - 0.5) * this.shake; }
    this.camera.lookAt(fx, 0.8, fz - (this.state === "menu" ? 0 : portrait ? 3 : 0.5));
    if (you) {
      const [px, pz] = toWorld(you.x, you.z);
      this.playerLight.position.set(px, 5, pz + 1.5);
      this.playerGlow.position.set(px, 0.27, pz); this.playerGlow.visible = true;
    } else { this.playerLight.position.set(fx, 5, fz); this.playerGlow.visible = false; }
    if (!this.aimRing) {
      this.aimRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.7, 24), new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
      this.aimRing.rotation.x = -Math.PI / 2; this.aimRing.renderOrder = 4; this.scene.add(this.aimRing);
    }
    this.aimRing.visible = !!(you && you.aiming && this.state === "play");
    if (this.aimRing.visible) { const [ax, az] = toWorld(you.aimPoint.x, you.aimPoint.z); this.aimRing.position.set(ax, 0.3, az); }
    // Fade buildings that sit between the camera and the player.
    if (you && this.buildingsFx) {
      const cam = this.camera.position, [hx, hz] = toWorld(you.x, you.z);
      const head = this.tmpV.set(hx, 1.4, hz), dir = new THREE.Vector3().subVectors(head, cam), len = dir.length();
      const ray = new THREE.Ray(cam.clone(), dir.normalize()), hit = new THREE.Vector3(), box = new THREE.Box3();
      for (const b of this.buildingsFx) {
        const [ax, az] = toWorld(b.x0, b.z1), [bx, bz] = toWorld(b.x1, b.z0);
        box.min.set(ax - 0.5, 0, az - 0.5); box.max.set(bx + 0.5, b.h + 1.5, bz + 0.5);
        const blocking = box.containsPoint(cam) || (ray.intersectBox(box, hit) && hit.distanceTo(cam) < len - 0.5);
        const want = blocking ? 0.22 : 1;
        if (Math.abs(b.fade - want) > 0.01) {
          b.fade += (want - b.fade) * Math.min(1, dt * 8);
          for (const m of b.mats) { m.opacity = b.fade; m.depthWrite = b.fade > 0.95; }
          for (const e of b.extras) e.visible = b.fade > 0.6;
        }
      }
    }
    // Shadow camera + lamp lights track the focus point.
    this.moon.position.set(fx - 30, 60, fz + 20); this.moon.target.position.set(fx, 0, fz);
    if (!this.lampT || now - this.lampT > 0.5) {
      this.lampT = now;
      const near = this.lampSpots.map((l) => [l, (l.x - fx) ** 2 + (l.z - fz) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, this.lights.length);
      near.forEach(([l], k) => this.lights[k].position.set(l.x, l.y, l.z));
    }
  }

  // ---------------------------------------------------------------- HUD
  hudShow(on) {
    for (const id of ["bar", "mini"]) document.getElementById(id).hidden = !on;
    document.getElementById("fire").hidden = true;
    if (!on) { this.input.fire = false; if (this.input.aim) this.input.aim.id = null; }
    if (!on) { document.getElementById("banner").hidden = true; document.getElementById("ammo").hidden = true; }
  }
  hudTick() {
    const you = this.racers.you, rival = this.racers.rival;
    const dots = (el, r, mine) => {
      const key = [...r.have].sort().join("");
      if (el.dataset.k === key) return;
      el.dataset.k = key; el.replaceChildren();
      for (const c of COMP) { const d = document.createElement("i"); d.className = "dot" + (r.have.has(c.id) ? " " + c.id : ""); if (!mine && r.have.has(c.id)) d.style.background = "#b07cff"; el.append(d); }
    };
    dots(document.getElementById("you-dots"), you, true);
    dots(document.getElementById("rival-dots"), rival, false);
    const hearts = "♥".repeat(Math.max(0, you.hp)) + "♡".repeat(3 - Math.max(0, you.hp));
    const he = document.getElementById("hearts"); he.textContent !== hearts && (he.textContent = hearts);
    const t = Math.max(0, Math.ceil(this.time)), ts = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
    const te = document.getElementById("timer"); te.textContent !== ts && (te.textContent = ts); te.style.color = t <= 30 ? "#ff4d5e" : "";
    const banner = document.getElementById("banner"), door = Math.max(you.door, rival.door);
    if (door > 0.05) {
      const mine = you.door >= rival.door;
      banner.hidden = false; banner.style.borderColor = mine ? "#3ddc84" : "#b07cff";
      document.getElementById("banner-text").textContent = `${mine ? "OPENING" : "RIVAL OPENING"} ${Math.ceil(DOOR_SECONDS - door)}s`;
      const f = document.getElementById("banner-fill"); f.style.width = `${(door / DOOR_SECONDS) * 100}%`; f.style.background = mine ? "#3ddc84" : "#b07cff";
    } else banner.hidden = true;
    const ammo = document.getElementById("ammo");
    ammo.hidden = false;
    ammo.textContent = [you.ammo > 0 && WEAPONS[you.weapon] ? `${WEAPONS[you.weapon].name} ${you.ammo}` : "Pistol", you.boost > 0 ? `Speed ${Math.ceil(you.boost)}s` : ""].filter(Boolean).join(" · ");
    this.drawMinimap();
  }
  buildMinimapBase() {
    const c = document.createElement("canvas"); c.width = 224; c.height = 156;
    const g = c.getContext("2d"), sx = 224 / W, sz = 156 / H;
    g.fillStyle = "#1a1d24"; g.fillRect(0, 0, 224, 156);
    for (const [name, x0, z0, x1, z1] of BUILDINGS) { g.fillStyle = name === "SHOP A" ? "#2e6b4a" : name === "SHOP B" ? "#4b3576" : "#4a505b"; g.fillRect(x0 * sx, (H - z1) * sz, (x1 - x0) * sx, (z1 - z0) * sz); }
    this.miniBase = c;
  }
  drawMinimap() {
    const c = document.getElementById("mini"), g = c.getContext("2d"), sx = 224 / W, sz = 156 / H;
    g.drawImage(this.miniBase, 0, 0);
    const dot = (x, z, col, r) => { g.fillStyle = col; g.beginPath(); g.arc(x * sx, (H - z) * sz, r, 0, 7); g.fill(); };
    for (const comp of this.comps) if (!comp.taken && comp.owner === "you" && comp.haze) {
      const cx = comp.hx * sx, cz = (H - comp.hz) * sz, rr = HAZE_RADIUS * sx;
      const col = "#" + comp.color.toString(16).padStart(6, "0");
      const gr = g.createRadialGradient(cx, cz, 0, cx, cz, rr); gr.addColorStop(0, col + "aa"); gr.addColorStop(1, col + "00");
      g.fillStyle = gr; g.beginPath(); g.arc(cx, cz, rr, 0, 7); g.fill();
    }
    const you = this.racers.you;
    if (you.have.size === 3) dot(SHOPS.you.x, SHOPS.you.z, Math.floor(this.clock.elapsedTime * 4) % 2 ? "#3ddc84" : "#ffffff", 5);
    dot(this.racers.rival.x, this.racers.rival.z, "#b07cff", 4);
    dot(you.x, you.z, "#ffffff", 4.5);
  }
  toast(text, secs) {
    const el = document.getElementById("toast");
    if (!text) return;
    el.textContent = text; el.hidden = false; el.style.opacity = 1;
    clearTimeout(this.toastT); this.toastT = setTimeout(() => { el.style.opacity = 0; setTimeout(() => (el.hidden = true), 400); }, secs * 1000);
  }

  // ---------------------------------------------------------------- input + ui
  bindInput() {
    const joy = document.getElementById("joy"), knob = document.getElementById("knob"), R = 52;
    const down = (x, y, id) => { if (this.state !== "play") return; this.input.pointer = id; this.input.ox = x; this.input.oy = y; joy.hidden = false; joy.style.left = x + "px"; joy.style.top = y + "px"; knob.style.transform = ""; };
    const move = (x, y, id) => {
      if (this.input.pointer !== id) return;
      let dx = x - this.input.ox, dy = y - this.input.oy; const d = Math.hypot(dx, dy);
      if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
      this.input.x = dx / R; this.input.y = dy / R; knob.style.transform = `translate(${dx}px,${dy}px)`;
    };
    const up = (id) => { if (this.input.pointer !== id) return; this.input.pointer = null; this.input.x = this.input.y = 0; joy.hidden = true; };
    // Twin-stick: a touch on the left half moves, a touch on the right half aims and fires at that spot.
    // With a mouse, the mouse always aims (WASD moves).
    const aim = this.input.aim = { id: null, x: 0, y: 0 };
    this.canvas.addEventListener("pointerdown", (e) => {
      if (this.state !== "play") return;
      try { this.canvas.setPointerCapture?.(e.pointerId); } catch {}
      const [x, y] = this.toApp(e.clientX, e.clientY);
      // Aim if: a mouse, a second finger while already moving, or a touch on the right side.
      if (e.pointerType === "mouse" || this.input.pointer != null || x > this.viewW * 0.45) { aim.id = e.pointerId; aim.x = x; aim.y = y; }
      else down(x, y, e.pointerId);
    });
    this.canvas.addEventListener("pointermove", (e) => {
      const [x, y] = this.toApp(e.clientX, e.clientY);
      if (aim.id === e.pointerId) { aim.x = x; aim.y = y; } else move(x, y, e.pointerId);
    });
    for (const ev of ["pointerup", "pointercancel"]) this.canvas.addEventListener(ev, (e) => { if (aim.id === e.pointerId) aim.id = null; else up(e.pointerId); });
    const fire = document.getElementById("fire");
    const fireOn = (e) => { e.preventDefault(); e.stopPropagation(); this.input.fire = true; fire.dataset.on = "1"; };
    const fireOff = (e) => { e?.preventDefault?.(); this.input.fire = false; fire.dataset.on = "0"; };
    fire.addEventListener("pointerdown", (e) => { fire.setPointerCapture?.(e.pointerId); fireOn(e); });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) fire.addEventListener(ev, fireOff);
    window.addEventListener("keydown", (e) => { if (e.key === " ") e.preventDefault(); this.input.keys.add(e.key.toLowerCase()); });
    window.addEventListener("keyup", (e) => this.input.keys.delete(e.key.toLowerCase()));
    window.addEventListener("blur", () => this.input.keys.clear());
  }
  bindUi() {
    const paintTiers = () => {
      const box = document.getElementById("tiers"); box.replaceChildren();
      TIERS.forEach((t, k) => {
        const b = document.createElement("button"); b.type = "button"; b.className = "tier"; b.dataset.on = k === this.tier ? "1" : "0";
        const locked = k + 1 > this.save.unlocked; b.disabled = locked;
        b.innerHTML = `<div><strong>${k + 1}. ${t.name}</strong><span>${locked ? "Win the shift before this one" : t.sub}</span></div><em>${money(t.cash)}<br>${t.xp} XP</em>`;
        b.addEventListener("click", () => { this.tier = k; paintTiers(); });
        box.append(b);
      });
    };
    this.paintTiers = paintTiers;
    paintTiers();
    const back = () => { location.href = "./index.html"; };
    const go = document.getElementById("go");
    if (!this.ready) { go.disabled = true; go.textContent = "Loading…"; }
    go.addEventListener("click", () => { if (!this.ready) return; document.getElementById("start").hidden = true; this.newMatch(); });
    document.getElementById("back").addEventListener("click", back);
    document.getElementById("flip").addEventListener("click", () => {
      try { localStorage.setItem("dead-shift-flip", localStorage.getItem("dead-shift-flip") === "1" ? "0" : "1"); } catch {}
      this.resize();
    });
    document.getElementById("end-back").addEventListener("click", back);
    document.getElementById("again").addEventListener("click", () => { document.getElementById("end").hidden = true; document.getElementById("start").hidden = false; this.clearMatch(); this.state = "menu"; this.save = loadSave(); paintTiers(); });
  }
  // Dead Shift plays in landscape. When the screen is portrait (the iPhone app is locked to
  // portrait), the whole game is drawn turned 90° so you hold the phone sideways.
  layout() {
    const app = document.getElementById("app"), sw = window.innerWidth || 1, sh = window.innerHeight || 1;
    let flip = false; try { flip = localStorage.getItem("dead-shift-flip") === "1"; } catch {}
    this.rot = sh > sw ? (flip ? -90 : 90) : 0;
    document.body.classList.toggle("rot", !!this.rot);
    if (this.rot) {
      Object.assign(app.style, { width: sh + "px", height: sw + "px", transformOrigin: "top left", transform: this.rot === 90 ? "rotate(90deg) translateY(-100%)" : "rotate(-90deg) translateX(-100%)" });
    } else Object.assign(app.style, { width: "", height: "", transform: "", transformOrigin: "" });
  }
  // Screen point -> game (layout) point.
  toApp(x, y) {
    const sw = window.innerWidth, sh = window.innerHeight;
    return this.rot === 90 ? [y, sw - x] : this.rot === -90 ? [sh - y, x] : [x, y];
  }
  resize() {
    this.layout();
    const app = document.getElementById("app");
    const w = (this.rot ? parseFloat(app.style.width) : window.innerWidth) || 1, h = (this.rot ? parseFloat(app.style.height) : window.innerHeight) || 1;
    this.renderer.setSize(w, h, false);
    this.viewW = w; this.viewH = h;
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 1 ? 58 : 54;
    this.camera.updateProjectionMatrix();
  }
}

try {
  const map = await (await fetch("./deadshift-map.json")).json();
  applyMap(map);
  window.__deadShift = new DeadShift();
  window.__deadShiftTune = TUNE;
} catch (err) {
  console.error(err);
  document.body.insertAdjacentHTML("beforeend", '<p style="position:fixed;top:40%;left:0;right:0;text-align:center;font-weight:800">This device could not start Dead Shift.</p>');
}
