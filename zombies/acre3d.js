// Dead Acre 3D renderer. The game rules stay in index.html; this draws the
// board, props, towers and zombies in Three.js from the same game state.
// Stand-in models are built here until the real tower and prop GLBs arrive:
// drop a file in models/ named like MODEL_FILES below and it replaces the stand-in.
import * as THREE from "./vendor/three.module.min.js";
import { GLTFLoader } from "./vendor/loaders/GLTFLoader.js";
import * as SkeletonUtils from "./vendor/utils/SkeletonUtils.js";

const CS = 2; // world metres per board cell
const PITCH = 1.08; // camera tilt down from horizontal (radians)
const FOV = 32;
const ZH = 2.0; // zombie height in metres (a cell is 2 m), big enough to read on a phone
const DEG = Math.PI / 180;

// Enemy type -> look. model: a/b/c zombie kit, s: size, w: extra width, run: use run cycle.
const ZLOOK = {
  bonehead: { m: "a", s: 1.0 },
  cracked: { m: "a", s: 1.02, tint: 0x9a8a66 },
  helmet: { m: "a", s: 1.04, gear: ["Knight_Helmet"] },
  armored: { m: "a", s: 1.08, gear: ["Knight_Helmet", "Rectangle_Shield"], tint: 0x8a96a6 },
  spiked: { m: "a", s: 1.06, gear: ["Spike_Shield"], run: true },
  shielded: { m: "a", s: 1.08, gear: ["Round_Shield", "Knight_Helmet"] },
  warrior: { m: "a", s: 1.12, gear: ["1H_Sword", "Badge_Shield", "Knight_Helmet"], tint: 0xc4503a, run: true },
  king: { m: "a", s: 1.35, gear: ["Knight_Helmet", "Knight_Cape", "2H_Sword"], tint: 0xe0b15a, run: true, boss: true },
  gunner: { m: "a", s: 1.05, gear: ["1H_Sword"] },
  crawler: { m: "c", s: 0.78 },
  leaper: { m: "c", s: 0.95, run: true },
  spitter: { m: "b", s: 1.0, tint: 0xb6d36a },
  bloater: { m: "b", s: 1.2, w: 1.35, tint: 0x8aa850 },
  butcher: { m: "b", s: 1.6, w: 1.2, tint: 0xa05a44, gear: ["2H_Sword"], boss: true },
  belcher: { m: "b", s: 1.5, w: 1.35, tint: 0x9ab04a, boss: true },
  abomination: { m: "b", s: 1.8, w: 1.3, tint: 0x6a7a5a, gear: ["Spike_Shield"], boss: true },
};
const ALL_GEAR = ["HardHat", "Knight_Helmet", "Knight_Cape", "1H_Sword", "1H_Sword_Offhand", "2H_Sword", "Badge_Shield", "Rectangle_Shield", "Round_Shield", "Spike_Shield"];

// Optional real models. Missing files fall back to the stand-ins built below.
// Towers: game levels 0/1/2 use the L1/L2/L3 models; level 3 reuses L3 with a gold ring.
const MODEL_FILES = {
  tower_gunner: "towers/gunner.glb", tower_gunner_2: "towers/gunner-l2.glb", tower_gunner_3: "towers/gunner-l3.glb",
  tower_cannon: "towers/cannon.glb", tower_cannon_2: "towers/cannon-l2.glb", tower_cannon_3: "towers/cannon-l3.glb",
  tower_inferno: "towers/flamer.glb", tower_inferno_2: "towers/flamer-l2.glb", tower_inferno_3: "towers/flamer-l3.glb",
  tower_sniper: "towers/tesla.glb", tower_sniper_2: "towers/tesla-l2.glb", tower_sniper_3: "towers/tesla-l3.glb",
  grave: "props/tombstone-cross.glb", grave2: "props/tombstone-rounded.glb", grave3: "props/tombstone-broken.glb", grave4: "props/tombstone-obelisk.glb",
  building: "props/crypt.glb", deadtree: "props/dead-tree.glb", fence: "props/fence-section.glb", fencePost: "props/fence-corner-post.glb",
  gate: "props/cemetery-gate.glb", lantern: "props/lantern.glb",
  bones: "props/bone-pile.glb", openGrave: "props/open-grave.glb", crow: "props/crow.glb", dirtPath: "props/dirt-path.glb",
};
// Every map uses the graveyard set: other maps' scenery kinds map onto graveyard pieces.
const GRAVEYARD = { crate: "grave", hay: "grave", barrel: "bones", tent: "openGrave", car: "building", pump: "building", silo: "building", tree: "deadtree" };

const hash = (n) => {
  let t = Math.imul(n | 0, 2246822507);
  t ^= t >>> 13; t = Math.imul(t, 3266489909); t ^= t >>> 16;
  return (t >>> 0) / 4294967296;
};
const col = (c) => new THREE.Color(c);

// ------------------------------------------------------------ textures
function noiseTexture(base, spots, size = 256, rep = 1, seed = 1) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (const [color, count, rmin, rmax, alpha] of spots) {
    g.fillStyle = color;
    for (let i = 0; i < count; i++) {
      g.globalAlpha = alpha * (0.4 + rnd() * 0.6);
      const r = rmin + rnd() * (rmax - rmin), x = rnd() * size, y = rnd() * size;
      for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) {
        if (x + dx < -r || x + dx > size + r || y + dy < -r || y + dy > size + r) continue;
        g.beginPath(); g.ellipse(x + dx, y + dy, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, Math.PI * 2); g.fill();
      }
    }
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep, rep);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function glowTexture(inner = "rgba(255,255,255,1)") {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(0.35, "rgba(255,255,255,0.45)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function padTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  const gr = g.createRadialGradient(64, 64, 10, 64, 64, 70);
  gr.addColorStop(0, "rgba(255,255,255,0.10)"); gr.addColorStop(1, "rgba(255,255,255,0.32)");
  g.fillStyle = gr; rr(8, 8, 112, 112, 18); g.fill();
  g.lineWidth = 7; g.strokeStyle = "rgba(255,255,255,0.95)"; rr(10, 10, 108, 108, 16); g.stroke();
  // corner ticks
  g.lineWidth = 5; g.strokeStyle = "rgba(255,255,255,1)";
  g.beginPath(); g.moveTo(64, 46); g.lineTo(64, 82); g.moveTo(46, 64); g.lineTo(82, 64); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function dashTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.setLineDash([16, 11]); g.lineWidth = 6; g.strokeStyle = "rgba(255,255,255,1)";
  g.beginPath(); g.roundRect(12, 12, 104, 104, 14); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ------------------------------------------------------------ materials
const M = {};
function mat(key, opts) {
  if (!M[key]) M[key] = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...opts });
  return M[key];
}
function mesh(geo, material, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  parent?.add(m);
  return m;
}

// ------------------------------------------------------------ stand-in props
function standInProp(kind, seed) {
  const g = new THREE.Group();
  const r = (k) => hash(seed * 31 + k);
  const stone = mat("stone", { color: 0x8d8f86 }), stoneDark = mat("stoneDark", { color: 0x5e615a });
  const moss = mat("moss", { color: 0x3f5a2e }), wood = mat("wood", { color: 0x5a3f28 }), woodDark = mat("woodDark", { color: 0x3a2a1c });
  const dirt = mat("dirtMound", { color: 0x3b2e22 }), iron = mat("iron", { color: 0x26282a, metalness: 0.6, roughness: 0.5 });
  switch (kind) {
    case "grave": {
      const n = 1 + Math.floor(r(1) * 2);
      for (let i = 0; i < n; i++) {
        const ox = n > 1 ? (i - 0.5) * 0.9 : (r(2) - 0.5) * 0.4, oz = (r(3 + i) - 0.5) * 0.5;
        const v = Math.floor(r(5 + i) * 3), h = 0.7 + r(7 + i) * 0.45;
        const s = new THREE.Group(); s.position.set(ox, 0, oz); s.rotation.y = (r(9 + i) - 0.5) * 0.5; s.rotation.z = (r(11 + i) - 0.5) * 0.18;
        if (v === 0) { mesh(new THREE.BoxGeometry(0.62, h, 0.16), stone, 0, h / 2, 0, s); mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.16, 16, 1, false, 0, Math.PI), stone, 0, h, 0, s).rotation.set(Math.PI / 2, 0, Math.PI / 2); }
        else if (v === 1) { mesh(new THREE.BoxGeometry(0.16, h + 0.25, 0.16), stoneDark, 0, (h + 0.25) / 2, 0, s); mesh(new THREE.BoxGeometry(0.6, 0.16, 0.16), stoneDark, 0, h * 0.8, 0, s); }
        else { mesh(new THREE.BoxGeometry(0.7, h * 0.7, 0.2), stone, 0, h * 0.35, 0, s); mesh(new THREE.BoxGeometry(0.4, 0.12, 0.22), moss, -0.1, h * 0.7, 0, s); }
        mesh(new THREE.BoxGeometry(0.75, 0.1, 1.1), dirt, 0, 0.05, 0.6, s).scale.set(1, 1, 1);
        g.add(s);
      }
      break;
    }
    case "deadtree": case "tree": {
      const dead = kind === "deadtree", bark = dead ? mat("bark", { color: 0x3b3128 }) : wood;
      const h = 2.6 + r(1) * 1.4;
      mesh(new THREE.CylinderGeometry(0.12, 0.26, h, 7), bark, 0, h / 2, 0, g);
      if (dead) {
        for (let i = 0; i < 5; i++) {
          const len = 0.8 + r(i + 2) * 0.9, b = mesh(new THREE.CylinderGeometry(0.03, 0.08, len, 5), bark, 0, 0, 0, g);
          const a = r(i + 9) * Math.PI * 2, y = h * (0.45 + r(i + 4) * 0.5);
          b.position.set(Math.cos(a) * len * 0.35, y + len * 0.3, Math.sin(a) * len * 0.35);
          b.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
        }
      } else {
        const leaf = mat("leaf", { color: 0x2c4a26 });
        mesh(new THREE.ConeGeometry(1.0, 1.8, 8), leaf, 0, h * 0.75, 0, g); mesh(new THREE.ConeGeometry(0.8, 1.4, 8), leaf, 0, h * 0.75 + 0.9, 0, g);
      }
      break;
    }
    case "bush": {
      const leaf = mat("bushLeaf", { color: 0x2e3a22 }), berry = mat("berry", { color: 0x5a1a1c, roughness: 1 });
      for (let i = 0; i < 5; i++) {
        const s = 0.3 + r(i) * 0.25, b = mesh(new THREE.IcosahedronGeometry(s, 1), i % 3 === 2 ? berry : leaf, (r(i + 4) - 0.5) * 0.8, s * 0.8, (r(i + 8) - 0.5) * 0.8, g);
        b.rotation.set(r(i + 12) * 3, r(i + 13) * 3, 0);
      }
      break;
    }
    case "rock": {
      for (let i = 0; i < 2; i++) {
        const s = 0.35 + r(i) * 0.35, b = mesh(new THREE.DodecahedronGeometry(s, 0), i ? stoneDark : stone, (r(i + 3) - 0.5) * 0.7, s * 0.55, (r(i + 5) - 0.5) * 0.7, g);
        b.scale.y = 0.65; b.rotation.set(r(i + 7) * 3, r(i + 8) * 3, 0);
      }
      mesh(new THREE.SphereGeometry(0.22, 6, 4), moss, 0.1, 0.35, 0.05, g).scale.y = 0.4;
      break;
    }
    case "fence": {
      for (let i = -1; i <= 1; i++) mesh(new THREE.BoxGeometry(0.12, 1.0, 0.12), woodDark, i * 0.75, 0.5, 0, g).rotation.z = (r(i + 3) - 0.5) * 0.2;
      for (const y of [0.35, 0.75]) mesh(new THREE.BoxGeometry(1.7, 0.1, 0.06), wood, 0, y, 0.05, g).rotation.z = (r(y * 10) - 0.5) * 0.15;
      break;
    }
    case "building": {
      g.scale.setScalar(0.85);
      mesh(new THREE.BoxGeometry(1.5, 0.2, 1.5), stoneDark, 0, 0.1, 0, g);
      mesh(new THREE.BoxGeometry(1.25, 1.3, 1.25), mat("cryptStone", { color: 0x6e7068 }), 0, 0.85, 0, g);
      const roof = mesh(new THREE.ConeGeometry(1.05, 0.8, 4), stoneDark, 0, 1.9, 0, g); roof.rotation.y = Math.PI / 4;
      mesh(new THREE.BoxGeometry(0.5, 0.8, 0.05), woodDark, 0, 0.6, 0.64, g);
      mesh(new THREE.BoxGeometry(0.08, 0.4, 0.08), stone, 0, 2.45, 0, g); mesh(new THREE.BoxGeometry(0.28, 0.08, 0.08), stone, 0, 2.5, 0, g);
      break;
    }
    case "house": {
      const wall = mat("houseWall" + (seed % 3), { color: [0x7a6a58, 0x5e6a70, 0x6e5a4e][seed % 3] }), roof = mat("houseRoof", { color: 0x3a3632 });
      mesh(new THREE.BoxGeometry(1.6, 1.3, 1.4), wall, 0, 0.65, 0, g);
      mesh(new THREE.BoxGeometry(1.75, 0.14, 1.55), roof, 0, 1.37, 0, g);
      mesh(new THREE.BoxGeometry(0.4, 0.7, 0.05), woodDark, -0.3, 0.35, 0.71, g);
      const win = new THREE.MeshStandardMaterial({ color: 0x2a2418, emissive: 0xffb050, emissiveIntensity: hash(seed) > 0.5 ? 0.8 : 0 });
      mesh(new THREE.BoxGeometry(0.4, 0.32, 0.05), win, 0.35, 0.8, 0.71, g).castShadow = false;
      break;
    }
    case "crate": {
      const s = 0.8 + r(1) * 0.3;
      mesh(new THREE.BoxGeometry(s, s, s), wood, 0, s / 2, 0, g).rotation.y = r(2);
      if (r(3) > 0.5) mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), woodDark, 0.15, s + 0.3, 0, g).rotation.y = r(4) * 2;
      break;
    }
    case "barrel": {
      const rust = mat("rust", { color: 0x7a3a20, metalness: 0.3 });
      for (let i = 0; i < 2; i++) { const b = mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.9, 12), rust, (i - 0.5) * 0.7, 0.45, (r(i) - 0.5) * 0.4, g); b.rotation.y = r(i + 2); }
      break;
    }
    case "car": {
      const paint = mat("carPaint" + (seed % 3), { color: [0x4a5560, 0x5a3a30, 0x3e4a3a][seed % 3], metalness: 0.4, roughness: 0.6 });
      const body = new THREE.Group(); body.rotation.y = (r(1) - 0.5) * 0.6 + (r(2) > 0.5 ? Math.PI / 2 : 0); g.add(body);
      mesh(new THREE.BoxGeometry(1.6, 0.55, 0.85), paint, 0, 0.5, 0, body); mesh(new THREE.BoxGeometry(0.9, 0.45, 0.8), paint, -0.1, 0.98, 0, body);
      for (const [x, z] of [[-0.5, 0.42], [0.5, 0.42], [-0.5, -0.42], [0.5, -0.42]]) mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.15, 10), iron, x, 0.22, z, body).rotation.x = Math.PI / 2;
      break;
    }
    case "tent": {
      const canvas = mat("tent", { color: 0x4e5a3a });
      const t = mesh(new THREE.ConeGeometry(0.95, 1.2, 4), canvas, 0, 0.6, 0, g); t.rotation.y = Math.PI / 4; t.scale.set(1, 1, 1.4);
      break;
    }
    case "hay": {
      const hay = mat("hay", { color: 0xb59a4a });
      mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.9, 14), hay, 0, 0.45, 0, g).rotation.z = Math.PI / 2;
      break;
    }
    case "pump": case "silo": {
      const tall = kind === "silo" ? 2.8 : 1.1;
      mesh(new THREE.CylinderGeometry(0.5, 0.55, tall, 14), mat("metal", { color: 0x7a7e80, metalness: 0.5, roughness: 0.5 }), 0, tall / 2, 0, g);
      mesh(new THREE.SphereGeometry(0.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat("metal"), 0, tall, 0, g);
      break;
    }
    default:
      mesh(new THREE.DodecahedronGeometry(0.4, 0), stone, 0, 0.3, 0, g);
  }
  return g;
}

function standInLantern() {
  const g = new THREE.Group(), iron = mat("iron");
  mesh(new THREE.CylinderGeometry(0.05, 0.07, 2.1, 6), iron, 0, 1.05, 0, g);
  mesh(new THREE.BoxGeometry(0.4, 0.05, 0.05), iron, 0.15, 2.05, 0, g);
  const glass = new THREE.MeshStandardMaterial({ color: 0xffc070, emissive: 0xffa040, emissiveIntensity: 2.2 });
  mesh(new THREE.BoxGeometry(0.2, 0.26, 0.2), glass, 0.3, 1.86, 0, g).castShadow = false;
  mesh(new THREE.ConeGeometry(0.17, 0.12, 4), iron, 0.3, 2.04, 0, g).rotation.y = Math.PI / 4;
  return g;
}
function standInGate() {
  const g = new THREE.Group(), stone = mat("stone"), iron = mat("iron");
  for (const x of [-1.15, 1.15]) { mesh(new THREE.BoxGeometry(0.45, 2.4, 0.45), stone, x, 1.2, 0, g); mesh(new THREE.BoxGeometry(0.55, 0.2, 0.55), stone, x, 2.5, 0, g); mesh(new THREE.SphereGeometry(0.16, 8, 6), stone, x, 2.72, 0, g); }
  const bars = new THREE.Group(); g.add(bars);
  for (let i = -4; i <= 4; i++) mesh(new THREE.BoxGeometry(0.05, 1.9, 0.05), iron, i * 0.22, 0.95, 0, bars);
  mesh(new THREE.BoxGeometry(1.9, 0.06, 0.06), iron, 0, 1.6, 0, bars); mesh(new THREE.BoxGeometry(1.9, 0.06, 0.06), iron, 0, 0.3, 0, bars);
  const arch = mesh(new THREE.TorusGeometry(0.95, 0.05, 6, 16, Math.PI), iron, 0, 1.9, 0, g);
  bars.position.x = -0.9; bars.rotation.y = -1.25; bars.position.z = 0.4; // swung open
  return { g, arch };
}
function standInBarricade() {
  const g = new THREE.Group(), wood = mat("wood"), woodDark = mat("woodDark");
  for (let i = -2; i <= 2; i++) { const p = mesh(new THREE.BoxGeometry(0.16, 1.4, 0.16), woodDark, i * 0.42, 0.7, 0, g); p.rotation.z = (i % 2) * 0.12; }
  for (const [y, a] of [[0.45, 0.35], [0.95, -0.3]]) mesh(new THREE.BoxGeometry(2.0, 0.14, 0.08), wood, 0, y, 0.1, g).rotation.z = a;
  mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mat("crateB", { color: 0x6a4a2a }), 0.9, 0.25, -0.5, g);
  return g;
}

// ------------------------------------------------------------ stand-in towers
function standInTower(type) {
  const g = new THREE.Group(), turret = new THREE.Group(), muzzle = new THREE.Object3D();
  const steel = mat("steel", { color: 0x3a3f44, metalness: 0.6, roughness: 0.45 }), steelLight = mat("steelLight", { color: 0x5c646b, metalness: 0.6, roughness: 0.4 });
  const concrete = mat("concrete", { color: 0x6c6a62 }), sand = mat("sandbag", { color: 0x9a8a62, roughness: 1 });
  const trim = { gunner: 0xffe08a, cannon: 0xff7a3c, inferno: 0xffb020, sniper: 0x9fe8ff }[type] ?? 0xffffff;
  const trimMat = new THREE.MeshStandardMaterial({ color: trim, emissive: trim, emissiveIntensity: 0.35, roughness: 0.5 });
  mesh(new THREE.CylinderGeometry(0.82, 0.9, 0.22, 8), concrete, 0, 0.11, 0, g);
  const ring = mesh(new THREE.TorusGeometry(0.82, 0.04, 6, 24), trimMat, 0, 0.23, 0, g); ring.rotation.x = Math.PI / 2;
  g.add(turret);
  if (type === "gunner") {
    // Two staggered rows of sandbags laid end to end around the nest.
    for (let row = 0; row < 2; row++) for (let i = 0; i < 11; i++) {
      const a = ((i + row * 0.5) / 11) * Math.PI * 2;
      const b = mesh(new THREE.CapsuleGeometry(0.13, 0.24, 3, 8), sand, Math.cos(a) * 0.64, 0.33 + row * 0.2, Math.sin(a) * 0.64, g);
      b.rotation.set(0, -a + Math.PI / 2, Math.PI / 2); b.scale.set(1, 1, 0.7);
    }
    turret.position.y = 0.62;
    mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.35, 6), steel, 0, -0.1, 0, turret);
    mesh(new THREE.BoxGeometry(0.34, 0.26, 0.6), steel, 0, 0.12, 0, turret);
    for (const x of [-0.08, 0.08]) mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.75, 6), steelLight, x, 0.15, 0.62, turret).rotation.x = Math.PI / 2;
    mesh(new THREE.BoxGeometry(0.18, 0.16, 0.2), mat("ammo", { color: 0x4a5a32 }), 0.26, 0.05, -0.05, turret);
    mesh(new THREE.BoxGeometry(0.42, 0.34, 0.04), steelLight, 0, 0.2, 0.22, turret);
    muzzle.position.set(0, 0.15, 1.0);
  } else if (type === "cannon") {
    mesh(new THREE.CylinderGeometry(0.7, 0.78, 0.3, 10), steel, 0, 0.37, 0, g);
    turret.position.y = 0.55;
    mesh(new THREE.CylinderGeometry(0.48, 0.55, 0.42, 12), steelLight, 0, 0.2, 0, turret);
    const barrel = new THREE.Group(); barrel.position.set(0, 0.38, 0.05); barrel.rotation.x = -0.28; turret.add(barrel);
    mesh(new THREE.CylinderGeometry(0.16, 0.22, 1.2, 12), steel, 0, 0, 0.55, barrel).rotation.x = Math.PI / 2;
    mesh(new THREE.TorusGeometry(0.18, 0.05, 6, 12), steelLight, 0, 0, 1.12, barrel);
    for (const x of [-0.34, 0.34]) mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.12, 8), trimMat, x, 0.3, 0, turret).rotation.z = Math.PI / 2;
    muzzle.position.set(0, 0.7, 1.25);
  } else if (type === "inferno") {
    turret.position.y = 0.28;
    const red = mat("fuel", { color: 0x9a2a1e, metalness: 0.3, roughness: 0.5 });
    for (const x of [-0.22, 0.22]) { mesh(new THREE.CapsuleGeometry(0.17, 0.5, 4, 10), red, x, 0.55, -0.28, turret); }
    mesh(new THREE.BoxGeometry(0.62, 0.12, 0.5), steel, 0, 0.2, -0.28, turret);
    mesh(new THREE.BoxGeometry(0.3, 0.3, 0.4), steelLight, 0, 0.45, 0.12, turret);
    mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.7, 8), steel, 0, 0.48, 0.55, turret).rotation.x = Math.PI / 2;
    const pilot = mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0x66c8ff }), 0, 0.48, 0.92, turret); pilot.castShadow = false;
    muzzle.position.set(0, 0.48, 0.95);
  } else {
    // Tesla coil: does not turn.
    const copper = mat("copper", { color: 0xb8733a, metalness: 0.8, roughness: 0.35 });
    mesh(new THREE.CylinderGeometry(0.38, 0.5, 0.5, 8), steel, 0, 0.47, 0, g);
    mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.5, 8), steelLight, 0, 1.4, 0, g);
    for (let i = 0; i < 6; i++) { const t = mesh(new THREE.TorusGeometry(0.3 - i * 0.025, 0.05, 6, 16), copper, 0, 0.85 + i * 0.2, 0, g); t.rotation.x = Math.PI / 2; }
    const orbMat = new THREE.MeshStandardMaterial({ color: 0xe7fbff, emissive: 0x7fd8ff, emissiveIntensity: 2.4, roughness: 0.2 });
    const orb = mesh(new THREE.SphereGeometry(0.3, 16, 12), orbMat, 0, 2.35, 0, g); orb.castShadow = false;
    const torus = mesh(new THREE.TorusGeometry(0.45, 0.07, 8, 20), steelLight, 0, 2.35, 0, g); torus.rotation.x = Math.PI / 2;
    muzzle.position.set(0, 2.35, 0);
    g.userData.orb = orb;
  }
  turret.add(muzzle);
  g.userData.turret = turret; g.userData.muzzle = muzzle; g.userData.trim = trimMat;
  return g;
}

// ------------------------------------------------------------ particles
class Particles {
  constructor(max, additive) {
    this.max = max;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.colA = new Float32Array(max * 4); this.size = new Float32Array(max);
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(this.colA, 4));
    geo.setAttribute("size", new THREE.BufferAttribute(this.size, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vC; uniform float uScale;
        void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec4 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard; float a = smoothstep(0.5, 0.1, r); gl_FragColor = vec4(vC.rgb, vC.a * a); }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.n = 0;
  }
  begin() { this.n = 0; }
  add(x, y, z, c, a, s) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.colA[i * 4] = c.r; this.colA[i * 4 + 1] = c.g; this.colA[i * 4 + 2] = c.b; this.colA[i * 4 + 3] = a;
    this.size[i] = s;
  }
  end() {
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    for (const k of ["position", "color", "size"]) g.attributes[k].needsUpdate = true;
  }
}

// A pool of meshes that are shown or hidden each frame.
class Pool {
  constructor(parent, make) { this.parent = parent; this.make = make; this.items = []; this.n = 0; }
  begin() { this.n = 0; }
  next() {
    let m = this.items[this.n];
    if (!m) { m = this.make(); this.parent.add(m); this.items.push(m); }
    this.n++; m.visible = true; return m;
  }
  end() { for (let i = this.n; i < this.items.length; i++) this.items[i].visible = false; }
}


// ------------------------------------------------------------ sound
// The game's own sound engine (synth tones) is kept; this makes it louder and
// punchier, adds zombie groans, and asks iOS to play game audio even when the
// ring/silent switch is on silent.
function upgradeAudio(a) {
  if (a.__acre) return;
  a.__acre = true;
  const ensure = a.ensure.bind(a);
  a.ensure = function () {
    const fresh = !this.ctx, ctx = ensure();
    if (ctx && fresh && this.master) {
      try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
      this.master.disconnect();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
      const boost = ctx.createGain(); boost.gain.value = 2.6;
      this.master.connect(comp); comp.connect(boost); boost.connect(ctx.destination);
    }
    return ctx;
  };
  const env = (ctx, t, peak, attack, decay) => { const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay); return g; };
  const noiseHit = (self, { dur, peak, type = "lowpass", f0, f1 = f0, q = 0.8, pan = 0, at = 0 }) => {
    const ctx = self.ctx; if (!ctx || !self.master || self.muted) return;
    const t = ctx.currentTime + at, src = ctx.createBufferSource(); src.buffer = self.noise; src.loop = true;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = env(ctx, t, peak, 0.004, dur), p = ctx.createStereoPanner(); p.pan.value = pan;
    src.connect(f); f.connect(g); g.connect(p); p.connect(self.master); src.start(t); src.stop(t + dur + 0.05);
  };
  const osc = (self, { type, f0, f1, dur, peak, pan = 0, at = 0, attack = 0.005 }) => {
    const ctx = self.ctx; if (!ctx || !self.master || self.muted) return null;
    const t = ctx.currentTime + at, o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = env(ctx, t, peak, attack, dur), p = ctx.createStereoPanner(); p.pan.value = pan;
    o.connect(g); g.connect(p); p.connect(self.master); o.start(t); o.stop(t + attack + dur + 0.05);
    return o;
  };
  a.pan = 0;
  a.shoot = function () {
    const n = this.now();
    if (n - this.shotWindow > 0.07) { this.shotWindow = n; this.shots = 0; }
    if (++this.shots > 3) return;
    noiseHit(this, { dur: 0.05, peak: 0.5, type: "highpass", f0: 2400, q: 0.5, pan: this.pan });
    noiseHit(this, { dur: 0.12, peak: 0.45, f0: 1400, f1: 300, pan: this.pan });
    osc(this, { type: "sine", f0: 160, f1: 60, dur: 0.08, peak: 0.35, pan: this.pan });
  };
  a.cannon = function () {
    noiseHit(this, { dur: 0.55, peak: 0.8, f0: 900, f1: 80, pan: this.pan });
    osc(this, { type: "sine", f0: 120, f1: 32, dur: 0.5, peak: 0.7, pan: this.pan });
    noiseHit(this, { dur: 0.3, peak: 0.25, type: "bandpass", f0: 400, f1: 150, q: 1.5, pan: -this.pan, at: 0.12 });
  };
  a.sniper = function () {
    // Tesla zap: buzzy saw with a wobbling pitch plus a crackle.
    const o = osc(this, { type: "sawtooth", f0: 1600, f1: 220, dur: 0.22, peak: 0.22, pan: this.pan });
    if (o) { const ctx = this.ctx, l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 55; lg.gain.value = 600; l.connect(lg); lg.connect(o.frequency); l.start(); l.stop(ctx.currentTime + 0.3); }
    noiseHit(this, { dur: 0.16, peak: 0.35, type: "highpass", f0: 3500, q: 0.7, pan: this.pan });
  };
  a.flame = function () {
    const n = this.now(); if (n - this.lastFlame < 0.22) return; this.lastFlame = n;
    noiseHit(this, { dur: 0.32, peak: 0.32, type: "bandpass", f0: 700, f1: 1500, q: 0.7, pan: this.pan });
    noiseHit(this, { dur: 0.3, peak: 0.18, f0: 300, pan: this.pan });
  };
  a.death = function (big = false) {
    const n = this.now(); if (!big && n - this.lastDeath < 0.07) return; this.lastDeath = n;
    // wet splat and a short dying moan
    noiseHit(this, { dur: big ? 0.35 : 0.16, peak: big ? 0.6 : 0.4, f0: big ? 700 : 1300, f1: 120, pan: this.pan });
    osc(this, { type: "sawtooth", f0: big ? 120 : 190, f1: big ? 45 : 80, dur: big ? 0.6 : 0.3, peak: big ? 0.18 : 0.1, pan: this.pan, attack: 0.03 });
  };
  a.groan = function (size = 1, pan = 0) {
    // Low throat groan: a detuned saw pushed through a vowel-like band filter.
    const ctx = this.ctx; if (!ctx || !this.master || this.muted) return;
    const t = ctx.currentTime, dur = 0.7 + Math.random() * 0.7, base = (95 + Math.random() * 40) / Math.sqrt(size);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * Math.min(1.6, size), t + 0.18); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 3; f.frequency.setValueAtTime(500, t); f.frequency.linearRampToValueAtTime(320 + Math.random() * 300, t + dur);
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    for (const d of [0, 7]) {
      const o = ctx.createOscillator(); o.type = "sawtooth"; o.detune.value = d;
      o.frequency.setValueAtTime(base * 1.15, t); o.frequency.exponentialRampToValueAtTime(base * 0.8, t + dur);
      const v = ctx.createOscillator(), vg = ctx.createGain(); v.frequency.value = 5 + Math.random() * 3; vg.gain.value = base * 0.06; v.connect(vg); vg.connect(o.frequency);
      o.connect(f); v.start(t); o.start(t); o.stop(t + dur + 0.05); v.stop(t + dur + 0.05);
    }
    f.connect(g); g.connect(p); p.connect(this.master);
  };
}

// ------------------------------------------------------------ renderer
class Acre3D {
  constructor() {
    this.ready = false;
    this.models = {};
    this.zModels = {};
    this.figs = new Map();
    this.zFree = { a: [], b: [], c: [] };
    this.towerObjs = new Map();
    this.colorCache = new Map();
    this.fit = null;
    this.lastTime = 0;
    this.v = new THREE.Vector3();
    this.init();
  }
  c(s) { let v = this.colorCache.get(s); if (!v) { v = new THREE.Color(); try { v.setStyle(s); } catch { v.set(0xffffff); } this.colorCache.set(s, v); } return v; }

  init() {
    const view = document.getElementById("view");
    const canvas = document.createElement("canvas");
    canvas.id = "view3d";
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none";
    view.parentNode.insertBefore(canvas, view);
    this.canvas = canvas;
    const ui = document.createElement("canvas");
    ui.id = "view3d-ui";
    ui.style.cssText = canvas.style.cssText;
    view.parentNode.insertBefore(ui, view);
    this.ui = ui; this.uiCtx = ui.getContext("2d");
    this.view2d = view;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: /[?&]shot=1/.test(location.search) });
    } catch (err) {
      console.warn("Dead Acre 3D off:", err); canvas.remove(); return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.45;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Only the board, props and towers cast shadows, so the shadow map is redrawn just when they change.
    renderer.shadowMap.autoUpdate = false;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    this.scene = scene;
    this.fogColor = col(0x0d1513);
    scene.background = this.fogColor.clone();
    scene.fog = new THREE.Fog(this.fogColor, 40, 90);
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 220);

    this.hemi = new THREE.HemisphereLight(0x8aa0c8, 0x2a2a1c, 1.7);
    scene.add(this.hemi);
    const moon = new THREE.DirectionalLight(0xc4d2ff, 2.6);
    moon.position.set(-14, 26, 10);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1536, 1536);
    moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.03;
    const sc = moon.shadow.camera; sc.left = -20; sc.right = 20; sc.top = 20; sc.bottom = -20; sc.near = 1; sc.far = 80;
    scene.add(moon, moon.target);
    this.moon = moon;

    this.world = new THREE.Group(); scene.add(this.world); // rebuilt per map
    this.dyn = new THREE.Group(); scene.add(this.dyn);

    // Shared textures and dynamic pools.
    this.tex = { glow: glowTexture(), pad: padTexture(), dash: dashTexture() };
    const padGeo = new THREE.PlaneGeometry(CS * 0.92, CS * 0.92); padGeo.rotateX(-Math.PI / 2);
    this.pads = new Pool(this.dyn, () => { const m = new THREE.Mesh(padGeo, new THREE.MeshBasicMaterial({ map: this.tex.pad, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); m.renderOrder = 2; return m; });
    this.dashes = new Pool(this.dyn, () => { const m = new THREE.Mesh(padGeo, new THREE.MeshBasicMaterial({ map: this.tex.dash, transparent: true, depthWrite: false })); m.renderOrder = 2; return m; });
    const ringGeo = new THREE.RingGeometry(0.97, 1, 72); ringGeo.rotateX(-Math.PI / 2);
    const discGeo = new THREE.CircleGeometry(1, 64); discGeo.rotateX(-Math.PI / 2);
    this.ranges = new Pool(this.dyn, () => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.1 })));
      g.add(new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.8 })));
      g.children.forEach((m) => (m.renderOrder = 3));
      return g;
    });
    const spriteMat = (color, add = true) => new THREE.SpriteMaterial({ map: this.tex.glow, color, transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.flashes = new Pool(this.dyn, () => new THREE.Sprite(spriteMat(0xffe7a0)));
    const shotGeo = new THREE.SphereGeometry(0.09, 8, 6);
    this.shots = new Pool(this.dyn, () => { const g = new THREE.Group(); g.add(new THREE.Mesh(shotGeo, new THREE.MeshBasicMaterial({ color: 0xfff6d2 }))); const s = new THREE.Sprite(spriteMat(0xffd070)); s.scale.setScalar(0.7); g.add(s); return g; });
    const shellGeo = new THREE.SphereGeometry(0.17, 10, 8);
    this.shells = new Pool(this.dyn, () => { const g = new THREE.Group(); const m = new THREE.Mesh(shellGeo, new THREE.MeshStandardMaterial({ color: 0x2c241c, roughness: 0.6 })); g.add(m); const s = new THREE.Sprite(spriteMat(0xff8a40)); s.scale.setScalar(0.8); g.add(s); return g; });
    const beamGeo = new THREE.BoxGeometry(1, 1, 1); beamGeo.translate(0, 0, 0.5);
    this.beams = new Pool(this.dyn, () => new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    const splatGeo = new THREE.CircleGeometry(1, 12); splatGeo.rotateX(-Math.PI / 2);
    this.decals = new Pool(this.dyn, () => { const m = new THREE.Mesh(splatGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); m.renderOrder = 1; return m; });
    this.fires = new Pool(this.dyn, () => { const m = new THREE.Mesh(splatGeo, new THREE.MeshBasicMaterial({ color: 0xff6a18, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); m.renderOrder = 1; return m; });
    this.rings = new Pool(this.dyn, () => { const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); return m; });
    this.pAdd = new Particles(500, true); this.pNorm = new Particles(500, false);
    this.dyn.add(this.pAdd.points, this.pNorm.points);
    this.ghost = null; this.ghostType = null;

    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.loadModels();
  }

  async loadModels() {
    const loader = new GLTFLoader();
    const load = (url) => new Promise((res) => loader.load(url, res, undefined, () => res(null)));
    const zn = { a: "zombie-a", b: "zombie-b", c: "zombie-c" };
    const zs = await Promise.all(Object.values(zn).map((n) => load(`./models/${n}.glb`)));
    Object.keys(zn).forEach((k, i) => { if (zs[i]) this.zModels[k] = zs[i]; });
    const ref = zs.find(Boolean);
    if (ref) { const box = new THREE.Box3().setFromObject(ref.scene); this.charScale = ZH / Math.max(0.01, box.max.y - box.min.y); }
    // Real tower and prop models, when present, replace the stand-ins.
    let listed = [];
    try { listed = await (await fetch("./models/available.json", { cache: "no-store" })).json(); } catch {}
    const keys = Object.keys(MODEL_FILES).filter((k) => listed.includes(MODEL_FILES[k]));
    const got = await Promise.all(keys.map((k) => load(`./models/${MODEL_FILES[k]}`)));
    keys.forEach((k, i) => { if (got[i]) this.models[k] = got[i].scene; });
    this.ready = true;
  }

  // ------------------------------------------------ coordinates
  toWorld(x, y, out = this.v) { return out.set((x - this.mapW / 2) * this.k, 0, (y - this.mapH / 2) * this.k); }

  // ------------------------------------------------ static board
  buildMap(t) {
    const map = t.map;
    this.world.clear();
    this.mapId = map.def.id; this.mapRef = map;
    this.k = CS / map.cell; this.mapW = map.width; this.mapH = map.height;
    const W = map.cols * CS, H = map.rows * CS;
    this.boardW = W; this.boardH = H;
    const th = map.def.theme || {};
    const grass = th.grass?.[1] || "#1a2820", grassLine = th.grassLine || "#2f4a38";
    const asphalt = th.road && th.road !== "dirt";

    // Ground: board and the land around it.
    const gTex = noiseTexture(grass, [[grassLine, 260, 2, 9, 0.35], ["#060a08", 120, 6, 20, 0.35], ["#3a4a2a", 90, 1, 3, 0.6]], 256, 1, 7);
    gTex.repeat.set(60, 60);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ map: gTex, roughness: 1, color: 0xe0ecd8 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; this.world.add(ground);

    // Road: the dirt-path model on straight stretches (it runs along Z with stone edges),
    // flat dirt tiles with stone curbs on corners and joins. Instanced, so it's cheap.
    const piece = this.models.dirtPath;
    const pieceMats = {};
    piece?.traverse((n) => { if (n.isMesh) pieceMats[n.material.name] = n.material; });
    const hex = (m, d) => (m ? "#" + m.color.getHexString() : d);
    const dirtC = piece ? hex(pieceMats.dirt_light, "#7a5e40") : th.path || "#6a5438";
    const pTex = noiseTexture(dirtC, [[hex(pieceMats.dirt, th.pathInner || "#8a7050"), 220, 3, 14, 0.5], [hex(pieceMats.dirt_dark, th.pathEdge || "#2a2118"), 90, 1, 5, 0.35]], 256, 1, 3);
    const pathMat = new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.95, color: piece ? 0xffffff : asphalt ? 0x6a6660 : 0xffffff });
    const curbMat = piece ? (pieceMats.stone_dark || mat("curbD", { color: 0x4a4a46 })) : mat("curb" + (asphalt ? "A" : "D"), { color: asphalt ? 0x3e403e : 0x4a3424 });
    const tileGeo = new THREE.BoxGeometry(CS, 0.1, CS);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0);
    // Where each route leaves the board, the road carries on outward.
    const exits = new Map();
    for (const route of map.routes) for (const [a, b] of [[route.cells[0], route.cells[1]], [route.cells[route.cells.length - 1], route.cells[route.cells.length - 2]]]) if (a && b) exits.set(`${a.c},${a.r}`, [a.c - b.c, a.r - b.r]);
    const isPath = (c, r, fc, fr) => map.pathCells.has(`${c},${r}`) || (exits.get(`${fc},${fr}`)?.join() === `${c - fc},${r - fr}`);
    const straights = [], flats = [], curbs = [];
    for (const key of map.pathCells) {
      const [c, r] = key.split(",").map(Number);
      const x = (c + 0.5) * CS - W / 2, z = (r + 0.5) * CS - H / 2;
      const L = isPath(c - 1, r, c, r), R = isPath(c + 1, r, c, r), U = isPath(c, r - 1, c, r), D = isPath(c, r + 1, c, r);
      if (piece && U && D && !L && !R) straights.push([x, z, 0]);
      else if (piece && L && R && !U && !D) straights.push([x, z, Math.PI / 2]);
      else {
        flats.push([x, z]);
        for (const [dc, dr, ok] of [[1, 0, R], [-1, 0, L], [0, 1, D], [0, -1, U]]) if (!ok) curbs.push([x + dc * CS * 0.46, z + dr * CS * 0.46, dc !== 0]);
      }
    }
    for (const [key, [dc, dr]] of exits) {
      const [c, r] = key.split(",").map(Number);
      for (let k = 1; k <= 6; k++) {
        const x = (c + dc * k + 0.5) * CS - W / 2, z = (r + dr * k + 0.5) * CS - H / 2;
        if (piece) straights.push([x, z, dc ? Math.PI / 2 : 0]); else flats.push([x, z]);
      }
    }
    if (flats.length) {
      const tiles = new THREE.InstancedMesh(tileGeo, pathMat, flats.length);
      flats.forEach(([x, z], i) => { m4.compose(new THREE.Vector3(x, 0, z), q.identity(), sc.set(1, 1, 1)); tiles.setMatrixAt(i, m4); });
      tiles.receiveShadow = true; this.world.add(tiles);
    }
    if (piece && straights.length) {
      piece.updateMatrixWorld(true);
      piece.traverse((n) => {
        if (!n.isMesh || n.name === "dark_patches") return; // the big dark blobs read as spots when tiled
        const inst = new THREE.InstancedMesh(n.geometry, n.material, straights.length);
        straights.forEach(([x, z, rot], i) => {
          // 1.6 m wide piece stretched to the 2 m cell, slightly overlapping end to end
          m4.compose(new THREE.Vector3(x, 0.0, z), q.setFromAxisAngle(Y, rot + (hash(i * 17 + x) > 0.5 ? Math.PI : 0)), sc.set(CS / 1.6, 1, CS / 1.96)).multiply(n.matrixWorld);
          inst.setMatrixAt(i, m4);
        });
        inst.receiveShadow = true; inst.castShadow = /edge_stones|pebbles/.test(n.name);
        this.world.add(inst);
      });
    }
    if (curbs.length && piece) {
      // Corner edges: a row of small stones like the path model's own edging.
      const stoneMat = pieceMats.stone || pieceMats.stone_dark || curbMat, per = 7;
      const stones = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.11, 0), stoneMat, curbs.length * per);
      let k = 0;
      for (const [x, z, vert] of curbs) for (let i = 0; i < per; i++) {
        const o = (i / (per - 1) - 0.5) * CS * 0.92, h = hash(k * 13 + 5);
        m4.compose(new THREE.Vector3(vert ? x : x + o, 0.06, vert ? z + o : z), q.setFromEuler(new THREE.Euler(h * 3, h * 7, 0)), sc.set(0.8 + h * 0.6, 0.6 + h * 0.3, 0.8 + h * 0.5));
        stones.setMatrixAt(k++, m4);
      }
      stones.castShadow = true; stones.receiveShadow = true; this.world.add(stones);
    } else if (curbs.length) {
      const curbGeo = new THREE.BoxGeometry(0.2, piece ? 0.14 : 0.22, CS * 1.02);
      const curbMesh = new THREE.InstancedMesh(curbGeo, curbMat, curbs.length);
      curbs.forEach(([x, z, vert], i) => { q.setFromAxisAngle(Y, vert ? 0 : Math.PI / 2); m4.compose(new THREE.Vector3(x, 0.07, z), q, sc.set(1, 1, 1)); curbMesh.setMatrixAt(i, m4); });
      curbMesh.castShadow = true; curbMesh.receiveShadow = true;
      this.world.add(curbMesh);
    }

    // Board props: one per scenery cell; cleared cells hide theirs.
    this.props = new Map();
    for (const [key, kind] of map.scenery) {
      const [c, r] = key.split(",").map(Number);
      const seed = c * 131 + r * 17 + 5;
      const obj = this.propFor(kind, seed);
      obj.position.set((c + 0.5) * CS - W / 2, 0, (r + 0.5) * CS - H / 2);
      obj.rotation.y += (hash(seed) - 0.5) * 0.6;
      this.world.add(obj); this.props.set(key, obj);
    }
    this.clearedSize = -1;

    // Outer fence around the board, gaps where the path leaves it.
    const fenceMat = mat("iron"), postMat = mat("stoneDark");
    const edge = (x0, z0, x1, z1, skip) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / CS);
      for (let i = 0; i < n; i++) {
        if (skip(i)) continue;
        const cx = x0 + ((x1 - x0) * (i + 0.5)) / n, cz = z0 + ((z1 - z0) * (i + 0.5)) / n;
        const seg = new THREE.Group(); seg.position.set(cx, 0, cz); seg.rotation.y = Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2;
        if (this.models.fence) { seg.add(this.nativeModel(this.models.fence, 2.05)); this.world.add(seg); continue; }
        mesh(new THREE.BoxGeometry(CS, 0.05, 0.05), fenceMat, 0, 1.0, 0, seg); mesh(new THREE.BoxGeometry(CS, 0.05, 0.05), fenceMat, 0, 0.25, 0, seg);
        for (let b = 0; b < 6; b++) mesh(new THREE.BoxGeometry(0.035, 1.15, 0.035), fenceMat, -CS / 2 + (b + 0.5) * (CS / 6), 0.6, 0, seg);
        mesh(new THREE.BoxGeometry(0.22, 1.35, 0.22), postMat, -CS / 2, 0.67, 0, seg);
        this.world.add(seg);
      }
    };
    const pc = (c, r) => map.pathCells.has(`${c},${r}`);
    const m = 0.15;
    edge(-W / 2 - m, -H / 2 - m, W / 2 + m, -H / 2 - m, (i) => pc(i, 0));
    edge(-W / 2 - m, H / 2 + m, W / 2 + m, H / 2 + m, (i) => pc(i, map.rows - 1));
    edge(-W / 2 - m, -H / 2 - m, -W / 2 - m, H / 2 + m, (i) => pc(0, i));
    edge(W / 2 + m, -H / 2 - m, W / 2 + m, H / 2 + m, (i) => pc(map.cols - 1, i));

    // Land outside the fence: scattered props from this map's own set, fading into fog.
    const kinds = [...new Set(map.scenery.values())].filter((k) => k !== "building");
    if (this.models.bones) kinds.push("bones", "openGrave", "grave", "grave");
    const outside = new THREE.Group(); this.world.add(outside);
    for (let i = 0; i < 70; i++) {
      const a = hash(i * 7 + 1) * Math.PI * 2, rad = 2 + hash(i * 7 + 2) * 18;
      let x = Math.cos(a) * (W / 2 + rad), z = Math.sin(a) * (H / 2 + rad);
      if (Math.abs(x) < W / 2 + 1.2 && Math.abs(z) < H / 2 + 1.2) continue;
      // keep the entry and exit roads clear
      let onRoad = false;
      for (const route of map.routes) for (const cell of [route.cells[0], route.cells[route.cells.length - 1]]) {
        if (!cell) continue;
        const rx = (cell.c + 0.5) * CS - W / 2, rz = (cell.r + 0.5) * CS - H / 2;
        if (Math.abs(x - rx) < 2.2 && Math.abs(z - rz) < 14 && (cell.r === 0 || cell.r === map.rows - 1)) onRoad = true;
        if (Math.abs(z - rz) < 2.2 && Math.abs(x - rx) < 14 && (cell.c === 0 || cell.c === map.cols - 1)) onRoad = true;
      }
      if (onRoad) continue;
      const kind = i % 4 === 0 ? (this.models.deadtree ? "deadtree" : "tree") : kinds[i % kinds.length] || "rock";
      const p = this.propFor(kind, 900 + i); p.position.set(x, 0, z); p.rotation.y = hash(i) * 6; outside.add(p);
    }

    // Lanterns.
    this.lights = [];
    const lampSpots = [[1, 0], [map.cols - 2, 2], [3, map.rows - 2]].filter(([c, r]) => !map.pathCells.has(`${c},${r}`));
    for (const [c, r] of lampSpots) {
      const lamp = this.models.lantern ? this.nativeModel(this.models.lantern, 1.2) : standInLantern();
      const x = (c + 0.78) * CS - W / 2, z = (r + 0.2) * CS - H / 2;
      lamp.position.set(x, 0, z); this.world.add(lamp);
      const light = new THREE.PointLight(0xffa850, 9, 9, 1.6); light.position.set(x + 0.3, 1.9, z); this.world.add(light);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color: 0xffb050, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
      glow.scale.setScalar(1.6); glow.position.set(x + 0.3, 1.86, z); this.world.add(glow);
      this.lights.push({ light, glow, seed: c * 3 + r });
    }

    // Spawn gate and the base at the end of each route.
    this.spawnGlows = [];
    for (const route of map.routes) {
      const s0 = route.segs[0], sN = route.segs[route.segs.length - 1];
      if (s0) {
        const p = this.toWorld(s0.x0 - Math.cos(s0.angle) * map.cell * 0.55, s0.y0 - Math.sin(s0.angle) * map.cell * 0.55, new THREE.Vector3());
        const gate = this.models.gate ? this.openGate(this.nativeModel(this.models.gate, 3.2)) : standInGate().g;
        gate.position.copy(p); gate.rotation.y = -s0.angle + Math.PI / 2; this.world.add(gate);
        const light = new THREE.PointLight(0x8fd65a, 6, 8, 1.6); light.position.set(p.x, 1.2, p.z); this.world.add(light);
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color: 0x9dcc6a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }));
        glow.scale.set(4, 3, 1); glow.position.set(p.x, 1.2, p.z); this.world.add(glow);
        this.spawnGlows.push({ light, glow });
      }
      if (sN) {
        const p = this.toWorld(sN.x1 + Math.cos(sN.angle) * map.cell * 0.45, sN.y1 + Math.sin(sN.angle) * map.cell * 0.45, new THREE.Vector3());
        const bar = standInBarricade(); bar.position.copy(p); bar.rotation.y = -sN.angle + Math.PI / 2; this.world.add(bar);
      }
    }

    // Drifting ground mist.
    this.mist = [];
    const mistTex = glowTexture("rgba(255,255,255,0.8)");
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), new THREE.MeshBasicMaterial({ map: mistTex, color: 0xa8c0b8, transparent: true, opacity: 0.07, depthWrite: false }));
      s.rotation.x = -Math.PI / 2; s.position.set((hash(i * 5) - 0.5) * W * 1.4, 0.6 + hash(i * 3) * 0.6, (hash(i * 9) - 0.5) * H * 1.2);
      s.renderOrder = 4; this.world.add(s); this.mist.push(s);
    }
    this.fit = null; this.rectKey = null; // new board: frame it again even if the screen didn't change
    this.renderer.shadowMap.needsUpdate = true;
  }

  propFor(kind, seed) {
    const M2 = this.models, r = (k) => hash(seed * 7 + k);
    if (M2.grave && GRAVEYARD[kind]) kind = GRAVEYARD[kind];
    if (kind === "grave" && M2.grave) {
      // One to three stones per plot, sometimes an open grave, now and then a crow on top.
      const g = new THREE.Group(), stones = ["grave", "grave2", "grave3", "grave4"].filter((k) => M2[k]);
      if (r(1) < 0.18 && M2.openGrave) { const o = this.nativeModel(M2.openGrave, 1.9); g.add(o); return g; }
      const n = 1 + Math.floor(r(2) * 2.4);
      for (let i = 0; i < n; i++) {
        const st = this.nativeModel(M2[stones[Math.floor(r(3 + i) * stones.length)]], 1.0, 1.35);
        st.position.set(n === 1 ? (r(9) - 0.5) * 0.4 : (i - (n - 1) / 2) * 0.7, 0, (r(11 + i) - 0.5) * 0.5);
        st.rotation.y = (r(13 + i) - 0.5) * 0.5; st.rotation.z = (r(15 + i) - 0.5) * 0.12;
        g.add(st);
      }
      if (r(20) < 0.15 && M2.crow) { const c = this.nativeModel(M2.crow, 0.6, 1.3); c.position.set(g.children[0].position.x, 1.35, g.children[0].position.z); c.rotation.y = r(21) * 6; g.add(c); }
      return g;
    }
    const real = { building: M2.building, deadtree: M2.deadtree, fence: M2.fence, bones: M2.bones, openGrave: M2.openGrave }[kind];
    if (real) return kind === "building" ? this.nativeModel(real, 1.55, 0.72) : kind === "deadtree" ? this.nativeModel(real, 2.4, 0.72) : this.nativeModel(real, kind === "fence" ? 2.0 : 1.9, 1.2);
    return standInProp(kind, seed);
  }
  // The pack is true metre scale: keep it, only shrink anything wider than a plot.
  nativeModel(src, maxFoot = 1.95, k = 1) {
    const m = src.clone(true);
    m.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
    const box = new THREE.Box3().setFromObject(m), v = box.getSize(new THREE.Vector3());
    const s = Math.min(k, maxFoot / Math.max(0.001, v.x, v.z));
    m.scale.setScalar(s);
    m.position.y = -box.min.y * s;
    const g = new THREE.Group(); g.add(m); return g;
  }
  // The gate model is closed; cut its iron leaves away below the arch so the dead can walk through.
  openGate(g) {
    this.renderer.localClippingEnabled = true;
    const keep = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.78);
    g.traverse((n) => {
      if (!n.isMesh || !/gate_ironwork|gate_spear_tips|rust_patches/.test(n.name)) return;
      n.material = n.material.clone(); n.material.clippingPlanes = [keep]; n.material.side = THREE.DoubleSide;
    });
    return g;
  }
  fitModel(src, size, axis = "y") {
    const m = src.clone(true);
    m.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
    const box = new THREE.Box3().setFromObject(m), v = box.getSize(new THREE.Vector3());
    const s = size / Math.max(0.001, axis === "x" ? Math.max(v.x, v.z) : v.y);
    m.scale.setScalar(s);
    m.position.y = -box.min.y * s;
    const g = new THREE.Group(); g.add(m); return g;
  }

  // ------------------------------------------------ camera fit
  layoutRect(t, W, H) {
    if (t.phase === "menu") return { l: 0, t: 0, r: W, b: H };
    const top = document.getElementById("topbar")?.getBoundingClientRect();
    const dock = document.getElementById("dock")?.getBoundingClientRect();
    // Measure from the tower cards, not the dock top, so the board holds still while
    // the Send wave button or the build panel come and go above them.
    const cards = ["cards", "inspect", "clear"].map((id) => document.getElementById(id)).find((el) => el && el.offsetParent)?.getBoundingClientRect();
    const y0 = (top?.bottom ?? 0) + 4;
    const side = dock && dock.left > 80 && window.matchMedia("(max-height: 560px) and (min-width: 680px)").matches;
    return { l: 4, t: y0, r: side ? dock.left - 4 : W - 4, b: side ? H - 4 : cards ? cards.top - 78 : (dock?.top ?? H) - 2 };
  }
  fitCamera(W, H, rect, phase) {
    const cam = this.camera;
    cam.aspect = W / H; cam.fov = FOV;
    cam.clearViewOffset();
    const bw = this.boardW + 0.6, bh = this.boardH + 0.6;
    const corners = [[-bw / 2, 0, -bh / 2], [bw / 2, 0, -bh / 2], [-bw / 2, 0, bh / 2], [bw / 2, 0, bh / 2], [-bw / 2, 0.8, -bh / 2], [bw / 2, 0.8, -bh / 2]].map((p) => new THREE.Vector3(...p));
    const dir = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
    let d = 40;
    const box = () => {
      cam.position.copy(dir).multiplyScalar(d); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of corners) { const v = p.clone().project(cam); const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
      return { x0, y0, x1, y1 };
    };
    const rw = rect.r - rect.l, rh = rect.b - rect.t;
    for (let i = 0; i < 6; i++) { const b = box(); const s = Math.min(rw / (b.x1 - b.x0), rh / (b.y1 - b.y0)); d /= s; }
    const b = box();
    // Sit the board just above the controls; any spare height goes above it, where the gate is.
    const mx = (rect.l + rect.r) / 2 - (b.x0 + b.x1) / 2, my = phase === "menu" ? (rect.t + rect.b) / 2 - (b.y0 + b.y1) / 2 : rect.b - 6 - b.y1;
    return { d, mx, my, dir };
  }

  // ------------------------------------------------ picking
  pick(t, x, y) {
    if (!this.mapRef || !this.W) return null;
    const ndc = new THREE.Vector2((x / this.W) * 2 - 1, -(y / this.H) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) return null;
    const map = t.map;
    const c = Math.floor((hit.x + this.boardW / 2) / CS), r = Math.floor((hit.z + this.boardH / 2) / CS);
    return c < 0 || r < 0 || c >= map.cols || r >= map.rows ? null : { c, r };
  }

  // ------------------------------------------------ zombies
  figFor(z) {
    let f = this.figs.get(z);
    if (f) return f;
    const look = ZLOOK[z.type] || ZLOOK.bonehead;
    const key = this.zModels[look.m] ? look.m : Object.keys(this.zModels)[0];
    const gl = this.zModels[key];
    if (!gl) return null;
    f = this.zFree[key].pop() || this.makeFig(gl, key);
    f.key = key;
    this.dressFig(f, z.type, look);
    f.group.visible = true;
    this.figs.set(z, f);
    return f;
  }
  makeFig(gltf, key) {
    const root = SkeletonUtils.clone(gltf.scene);
    const mats = [], gear = {};
    root.traverse((n) => {
      if (ALL_GEAR.includes(n.name)) gear[n.name] = n;
      if (!n.isMesh) return;
      n.castShadow = false; n.frustumCulled = false; // zombies use the blob shadow under their feet
      const src = Array.isArray(n.material) ? n.material : [n.material];
      const next = src.map((m) => { const mm = new THREE.MeshStandardMaterial({ color: m.color ? m.color.clone() : 0xffffff, map: m.map || null, roughness: 0.85 }); mm.userData.base = mm.color.clone(); mats.push(mm); return mm; });
      n.material = Array.isArray(n.material) ? next : next[0];
    });
    const box = new THREE.Box3().setFromObject(root);
    const inner = new THREE.Group(); inner.add(root);
    root.position.y = -box.min.y;
    const group = new THREE.Group(); group.add(inner);
    const mixer = new THREE.AnimationMixer(root), clips = {};
    for (const c of gltf.animations) clips[c.name] = c;
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    shadow.position.y = 0.06; shadow.renderOrder = 1; group.add(shadow);
    this.dyn.add(group);
    return { group, inner, root, mixer, clips, mats, gear, cur: null };
  }
  dressFig(f, type, look) {
    for (const [name, node] of Object.entries(f.gear)) node.visible = !!look.gear?.includes(name);
    const tint = look.tint != null ? col(look.tint) : null;
    for (const m of f.mats) { m.color.copy(m.userData.base); if (tint) m.color.lerp(tint, type === "king" ? 0.45 : 0.3); m.emissive.set(0); m.transparent = false; m.opacity = 1; }
    const s = (this.charScale || 1) * look.s;
    f.inner.scale.set(s * (look.w || 1), s, s * (look.w || 1));
    f.inner.rotation.set(0, 0, 0); f.inner.position.set(0, 0, 0);
    f.group.children[1].scale.setScalar(look.s * (look.w || 1));
    f.type = type; f.run = !!look.run; f.cur = null; f.dying = false;
    f.mixer.stopAllAction();
    this.play(f, f.run ? "Running_A" : "Walking_A");
    f.mixer.update(Math.random() * 1.2);
  }
  play(f, name) {
    if (f.cur === name || !f.clips[name]) return;
    const a = f.mixer.clipAction(f.clips[name]);
    a.reset().play();
    if (f.action && f.action !== a) f.action.crossFadeTo(a, 0.2, false);
    f.action = a; f.cur = name;
  }
  releaseFig(z) {
    const f = this.figs.get(z);
    if (!f) return;
    f.group.visible = false;
    this.figs.delete(z);
    this.zFree[f.key].push(f);
  }

  // ------------------------------------------------ towers
  towerObj(tw) {
    let o = this.towerObjs.get(tw.id);
    if (o && o.level === tw.level) return o;
    if (o) this.dyn.remove(o.g);
    const g = this.makeTower(tw.type, tw.level);
    this.dyn.add(g);
    o = { g, level: tw.level };
    this.renderer.shadowMap.needsUpdate = true;
    this.towerObjs.set(tw.id, o);
    return o;
  }
  makeTower(type, level = 0) {
    const M2 = this.models, lv = Math.min(level, 2);
    const real = M2[`tower_${type}${lv ? "_" + (lv + 1) : ""}`] || M2["tower_" + type];
    let g;
    if (real) {
      g = this.nativeModel(real, 1.95, type === "sniper" ? 1.0 : 1.25);
      g.updateMatrixWorld(true);
      const tur = g.getObjectByName("turret");
      g.userData.real = true;
      if (tur) {
        g.userData.turret = tur; tur.userData.home = tur.position.clone();
        // Muzzle: front centre of the turret's own bounds, in turret space.
        const box = new THREE.Box3().setFromObject(tur), inv = tur.matrixWorld.clone().invert();
        const front = new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.max.z).applyMatrix4(inv);
        const muzzle = new THREE.Object3D(); muzzle.position.copy(front); tur.add(muzzle); g.userData.muzzle = muzzle;
      } else {
        const box = new THREE.Box3().setFromObject(g), muzzle = new THREE.Object3D();
        muzzle.position.set(0, box.max.y - 0.35, 0); g.add(muzzle); g.userData.muzzle = muzzle;
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color: 0x6cc8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.8 }));
        glow.scale.setScalar(1.4); glow.position.copy(muzzle.position); g.add(glow); g.userData.glow = glow;
      }
    } else { g = standInTower(type); g.userData.base = 1.12; }
    // Stand-in upgrades: taller plinth tiers and brighter trim. Real models have their own levels.
    if (level > 0 && !g.userData.real) {
      const tierMat = mat("tier", { color: 0x8a8678 });
      for (let i = 0; i < level; i++) { const t = mesh(new THREE.CylinderGeometry(0.9 + i * 0.05, 0.95 + i * 0.05, 0.08, 8), tierMat, 0, -0.04 - i * 0.08, 0, g); t.receiveShadow = true; }
      g.children.forEach((c) => { if (c.position) c.position.y += level * 0.08; });
      if (g.userData.trim) g.userData.trim.emissiveIntensity = 0.35 + level * 0.45;
      const s = 1 + level * 0.06; g.scale.setScalar(s);
    }
    if (g.userData.base) g.scale.multiplyScalar(g.userData.base);
    {
    }
    if (level >= 3) {
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.12, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd65a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
      halo.position.y = 0.05; g.add(halo); g.userData.halo = halo;
    }
    return g;
  }

  // ------------------------------------------------ frame
  frame(t, ut, W, H) {
    if (!this.ready || !t.map) return false;
    this.game = t;
    const au = window.__acreAudio;
    if (au) upgradeAudio(au);
    const r = this.renderer;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (this.W !== W || this.H !== H || this.dpr !== dpr) { r.setPixelRatio(dpr); r.setSize(W, H, false); this.W = W; this.H = H; this.dpr = dpr; this.fit = null; }
    if (t.phase === "menu" && window.__acreThumbs?.length) this.drawThumbs(t, W, H);
    if (t.map !== this.mapRef) this.buildMap(t);

    // Camera framing (eased so panels opening below don't snap the board).
    const rect = this.layoutRect(t, W, H);

    const rk = `${W}|${H}|${Math.round(rect.t)}|${Math.round(rect.b)}|${Math.round(rect.l)}|${Math.round(rect.r)}`;
    if (rk !== this.rectKey) { this.target = this.fitCamera(W, H, rect, t.phase); if (!this.fit) this.fit = { ...this.target }; this.rectKey = rk; }
    const f = this.fit, tg = this.target, e = 0.18;
    f.d += (tg.d - f.d) * e; f.mx += (tg.mx - f.mx) * e; f.my += (tg.my - f.my) * e;
    const cam = this.camera;
    const shake = t.shake ? t.shake * 0.25 : 0;
    cam.aspect = W / H; cam.position.copy(tg.dir).multiplyScalar(f.d);
    cam.lookAt(0, 0, 0);
    cam.position.x += Math.sin(t.realTime * 47) * shake; cam.position.y += Math.cos(t.realTime * 31) * shake;
    cam.setViewOffset(W, H, -f.mx, -f.my, W, H);
    this.scene.fog.near = f.d - 4; this.scene.fog.far = f.d + 34; cam.far = f.d + 60;
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const scaleUniform = (H * dpr) / (2 * Math.tan((FOV * DEG) / 2));
    this.pAdd.material.uniforms.uScale.value = scaleUniform; this.pNorm.material.uniforms.uScale.value = scaleUniform;

    const now = t.realTime, gt = t.time;
    const dt = Math.max(0, Math.min(0.1, gt - (this.lastTime || gt))); this.lastTime = gt;

    // Props removed by clearing.
    if (t.cleared && t.cleared.size !== this.clearedSize) { for (const [k, o] of this.props) o.visible = !t.cleared.has(k); this.clearedSize = t.cleared.size; r.shadowMap.needsUpdate = true; }
    for (const l of this.lights) { const fl = 0.85 + Math.sin(now * 9 + l.seed) * 0.08 + Math.sin(now * 23 + l.seed * 2) * 0.05; l.light.intensity = 9 * fl; l.glow.material.opacity = 0.7 * fl; }
    for (const s of this.spawnGlows) { const p = 0.75 + Math.sin(now * 2.2) * 0.25; s.light.intensity = 6 * p; s.glow.material.opacity = 0.45 * p; }
    this.mist.forEach((m, i) => { m.position.x += Math.sin(now * 0.1 + i) * 0.004; m.material.opacity = 0.06 + Math.sin(now * 0.3 + i) * 0.02; });

    // Build pads.
    this.pads.begin(); this.dashes.begin();
    const map = t.map, W2 = this.boardW / 2, H2 = this.boardH / 2;
    const cellPos = (c, r2, y = 0.08) => this.v.set((c + 0.5) * CS - W2, y, (r2 + 0.5) * CS - H2);
    if (t.placement && t.phase === "live") {
      for (let r2 = 0; r2 < map.rows; r2++) for (let c = 0; c < map.cols; c++) {
        if (t.towerAt(c, r2)) continue;
        const st = t.placeStatus(c, r2), pend = t.pending?.c === c && t.pending?.r === r2, hov = t.hover?.c === c && t.hover?.r === r2;
        if (st === "blocked") {
          if (!t.obstacleAt(c, r2)) continue;
          const m = this.dashes.next(); m.position.copy(cellPos(c, r2, 0.1));
          m.material.color.set(0xf0b429); m.material.opacity = pend ? 0.95 : 0.22;
          continue;
        }
        if (st === "off") continue;
        const m = this.pads.next(); m.position.copy(cellPos(c, r2));
        const pulse = 0.75 + Math.sin(now * 3 + c + r2) * 0.25;
        m.material.color.set(st === "broke" ? 0xff5d4a : pend || hov ? 0x9be37a : 0xf0b429);
        m.material.opacity = (pend || hov ? 1 : 0.75) * pulse;
      }
    }
    if (t.selectedClear) { const m = this.dashes.next(); m.position.copy(cellPos(t.selectedClear.c, t.selectedClear.r, 0.1)); m.material.color.set(0xffe08a); m.material.opacity = 1; }
    this.pads.end(); this.dashes.end();

    // Range rings.
    this.ranges.begin();
    const cfg = window.__acreConfig;
    const ring = (x, y, rad, color, a) => {
      const g = this.ranges.next(); this.toWorld(x, y, g.position); g.position.y = 0.12;
      g.scale.setScalar(rad * this.k);
      g.children[0].material.color.set(color); g.children[0].material.opacity = 0.1 * a;
      g.children[1].material.color.set(color); g.children[1].material.opacity = 0.85 * a;
    };
    const sel = t.selectedTower?.();
    if (sel && !t.placement && cfg) ring(sel.x, sel.y, cfg.towers[sel.type].levels[sel.level]?.range ?? 0, cfg.towers[sel.type].glow, 1);
    if (!t.placement && t.hover && t.phase === "live" && cfg) { const ht = t.towerAt(t.hover.c, t.hover.r); if (ht && ht.id !== sel?.id) ring(ht.x, ht.y, cfg.towers[ht.type].levels[ht.level]?.range ?? 0, "#ffffff", 0.4); }
    const prev = t.pending ?? (t.placement ? t.hover : null);
    let ghostAt = null;
    if (t.placement && prev && t.phase === "live") {
      const qt = t.quotePlace(prev.c, prev.r);
      if (qt) { const x = (prev.c + 0.5) * map.cell, y = (prev.r + 0.5) * map.cell; ring(x, y, qt.range, qt.total <= t.cash ? "#9be37a" : "#ff5d4a", 1); ghostAt = { x, y, ok: qt.total <= t.cash }; }
    }
    this.ranges.end();
    if (ghostAt) {
      if (this.ghostType !== t.placement) {
        if (this.ghost) this.dyn.remove(this.ghost);
        this.ghost = this.makeTower(t.placement, 0);
        this.ghost.traverse((n) => { if (n.isMesh) { n.material = n.material.clone(); n.material.transparent = true; n.material.opacity = 0.55; n.castShadow = false; } });
        this.dyn.add(this.ghost); this.ghostType = t.placement;
      }
      this.ghost.visible = true; this.toWorld(ghostAt.x, ghostAt.y, this.ghost.position);
      this.ghost.rotation.y = Math.sin(now * 1.5) * 0.4;
    } else if (this.ghost) this.ghost.visible = false;

    // Towers.
    const live = new Set();
    this.flashes.begin();
    for (const tw of t.towers) {
      live.add(tw.id);
      const o = this.towerObj(tw), g = o.g;
      this.toWorld(tw.x, tw.y, g.position);
      const tur = g.userData.turret;
      const yaw = Math.atan2(Math.cos(tw.angle), Math.sin(tw.angle));
      if (tur) {
        tur.rotation.y = yaw;
        const back = (tw.recoil || 0) * 0.12, home = tur.userData.home;
        tur.position.set((home?.x || 0) - Math.sin(yaw) * back, home?.y ?? tur.position.y, (home?.z || 0) - Math.cos(yaw) * back);
      }
      if (g.userData.glow) g.userData.glow.material.opacity = 0.55 + Math.sin(now * 8 + tw.id) * 0.2 + (tw.recoil || 0) * 0.4;
      if (g.userData.orb) { const p = 1.6 + Math.sin(now * 8 + tw.id) * 0.6 + (tw.recoil || 0) * 3; g.userData.orb.material.emissiveIntensity = p; }
      if (g.userData.halo) g.userData.halo.material.opacity = 0.4 + Math.sin(now * 4 + tw.id) * 0.15;
      const stunned = tw.stunUntil > gt, weak = tw.weakUntil > gt;
      if (g.userData.trim) g.userData.trim.color.set(stunned ? 0x666666 : weak ? 0x8aff6a : { gunner: 0xffe08a, cannon: 0xff7a3c, inferno: 0xffb020, sniper: 0x9fe8ff }[tw.type] ?? 0xffffff);
      if ((tw.recoil || 0) > 0.45 && g.userData.muzzle && tw.type !== "inferno") {
        const fl = this.flashes.next(); g.userData.muzzle.getWorldPosition(fl.position);
        fl.material.color.set(tw.type === "sniper" ? 0x9fd4ff : 0xffd080);
        fl.scale.setScalar((tw.type === "cannon" ? 1.8 : 1.1) * tw.recoil); fl.material.opacity = tw.recoil;
      }
    }
    for (const [id, o] of this.towerObjs) if (!live.has(id)) { this.dyn.remove(o.g); this.towerObjs.delete(id); r.shadowMap.needsUpdate = true; }
    // Turrets turn, so refresh tower shadows now and then.
    if (t.towers.length && (this.shadowTick = (this.shadowTick || 0) + 1) % 20 === 0) r.shadowMap.needsUpdate = true;

    // Zombies.
    const seen = new Set();
    const corpseSec = cfg?.combat?.corpseSeconds ?? 0.9;
    for (const z of t.zombies) {
      seen.add(z);
      const fg = this.figFor(z);
      if (!fg) continue;
      this.toWorld(z.x, z.y, fg.group.position);
      const leap = z.leap > 0 ? Math.sin((1 - z.leap) * Math.PI) * 1.6 : 0;
      fg.group.position.y = leap;
      if (z.alive) {
        const yaw = Math.atan2(Math.cos(z.angle), Math.sin(z.angle));
        let dy = yaw - fg.group.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        fg.group.rotation.y += dy * Math.min(1, dt * 10);
        const frozen = z.freezeUntil > gt;
        const pace = (z.speed || 50) / (fg.run ? 90 : 46);
        fg.mixer.update(frozen ? 0 : dt * Math.max(0.5, Math.min(2.2, pace)) * (z.slowUntil > gt ? 0.55 : 1));
        const flash = z.flash > 0 ? Math.min(1, z.flash * 9) : 0;
        const burn = z.burnUntil > gt, shock = z.shockUntil > gt;
        let er = 0, eg = 0, eb = 0;
        if (flash) { er = eg = eb = flash * 0.9; }
        else if (burn) { const b = 0.35 + Math.sin(now * 25 + z.id) * 0.15; er = b; eg = b * 0.35; }
        else if (shock) { er = 0.2; eg = 0.45; eb = 0.8; }
        else if (frozen) { er = 0.15; eg = 0.35; eb = 0.6; }
        for (const m of fg.mats) m.emissive.setRGB(er, eg, eb);
      } else {
        const p = 1 - Math.max(0, z.corpse / corpseSec);
        if (!fg.dying) { fg.dying = true; for (const m of fg.mats) { m.transparent = true; m.emissive.set(0); } }
        fg.inner.rotation.x = -Math.min(1, p * 2.2) * Math.PI / 2 * 0.95;
        fg.inner.position.y = -p * 0.4;
        for (const m of fg.mats) m.opacity = Math.max(0, 1 - Math.max(0, p - 0.35) / 0.65);
      }
    }
    for (const z of [...this.figs.keys()]) if (!seen.has(z)) this.releaseFig(z);

    // Zombie groans now and then, panned to where the zombie is.
    if (au?.ctx && t.phase === "live" && !t.paused && gt > (this.nextGroan || 0)) {
      const alive = t.zombies.filter((z) => z.alive);
      this.nextGroan = gt + (alive.length ? Math.max(0.6, 3.2 - alive.length * 0.12) * (0.6 + Math.random() * 0.8) : 1);
      if (alive.length) { const z = alive[Math.floor(Math.random() * alive.length)], look = ZLOOK[z.type] || ZLOOK.bonehead; au.groan(look.s * (look.w || 1), Math.max(-0.8, Math.min(0.8, (z.x / this.mapW) * 2 - 1))); }
    }
    // Tower sounds pan toward the last tower that fired.
    if (au) for (const tw of t.towers) if ((tw.recoil || 0) > 0.9) au.pan = Math.max(-0.7, Math.min(0.7, (tw.x / this.mapW) * 2 - 1));

    // Projectiles.
    this.shots.begin(); this.shells.begin();
    for (const p of t.projectiles) {
      if (p.kind === "shell") {
        const g = this.shells.next();
        if (!p.__sx) { p.__sx = p.x; p.__sy = p.y; }
        const tot = Math.hypot((p.tx ?? p.x) - p.__sx, (p.ty ?? p.y) - p.__sy) || 1, done = Math.min(1, Math.hypot(p.x - p.__sx, p.y - p.__sy) / tot);
        this.toWorld(p.x, p.y, g.position); g.position.y = 1.1 + Math.sin(done * Math.PI) * Math.min(4, tot * this.k * 0.35);
      } else {
        const g = this.shots.next(); this.toWorld(p.x, p.y, g.position); g.position.y = 0.95;
        g.children[1].material.color.copy(this.c(p.color || "#ffd070"));
      }
    }
    this.shots.end(); this.shells.end();

    // Tracers and tesla bolts as thin glowing beams.
    this.beams.begin();
    const A = new THREE.Vector3(), B = new THREE.Vector3();
    const beam = (ax, ay, az, bx, by, bz, color, width, alpha) => {
      const m = this.beams.next();
      A.set(ax, ay, az); B.set(bx, by, bz);
      m.position.copy(A); m.lookAt(B);
      m.scale.set(width, width, Math.max(0.01, A.distanceTo(B)));
      m.material.color.copy(color); m.material.opacity = alpha;
    };
    for (const n of t.tracers) {
      const a = Math.max(0, n.life / n.max);
      const p0 = this.toWorld(n.x0, n.y0, new THREE.Vector3()), p1 = this.toWorld(n.x1, n.y1, new THREE.Vector3());
      if (n.bolt) {
        let y0 = 2.35;
        for (const tw of t.towers) if (tw.type === "sniper" && Math.hypot(tw.x - n.x0, tw.y - n.y0) < map.cell * 0.6) { const mz = this.towerObjs.get(tw.id)?.g.userData.muzzle; if (mz) { mz.getWorldPosition(A); y0 = A.y; } }
        const y1 = 0.9, seg = 7, jit = Math.floor(now * 28 + n.x0);
        let px = p0.x, py = y0, pz = p0.z;
        for (let i = 1; i <= seg; i++) {
          const f2 = i / seg, j = i < seg ? 0.35 : 0;
          const nx = p0.x + (p1.x - p0.x) * f2 + (hash(jit * 13 + i) - 0.5) * j * 2, ny = y0 + (y1 - y0) * f2 + (hash(jit * 7 + i) - 0.5) * j, nz = p0.z + (p1.z - p0.z) * f2 + (hash(jit * 3 + i) - 0.5) * j * 2;
          beam(px, py, pz, nx, ny, nz, this.c("#9fd4ff"), 0.14, a); beam(px, py, pz, nx, ny, nz, this.c("#ffffff"), 0.05, a);
          px = nx; py = ny; pz = nz;
        }
        const fl = this.flashes.next(); fl.position.set(p1.x, 0.9, p1.z); fl.material.color.set(0x9fd4ff); fl.scale.setScalar(1.4); fl.material.opacity = a;
      } else beam(p0.x, 0.95, p0.z, p1.x, 0.95, p1.z, this.c(n.color || "#ffe7a0"), Math.max(0.03, (n.width || 2) * this.k * 0.5), a);
    }
    this.beams.end(); this.flashes.end();

    // Particles, decals, fire pools, shock rings.
    this.pAdd.begin(); this.pNorm.begin();
    for (const p of t.particles) {
      const a = Math.max(0, Math.min(1, p.life / p.max)), w = this.toWorld(p.x, p.y);
      const c = this.c(p.color || "#ffffff");
      if (p.kind === "ring") continue;
      if (p.kind === "flame") this.pAdd.add(w.x, 0.6 + (1 - a) * 0.9, w.z, c, a, p.size * this.k * 2.4 * (0.55 + a));
      else if (p.kind === "smoke") this.pNorm.add(w.x, 0.8 + (1 - a) * 1.2, w.z, c, a * 0.45, p.size * this.k * 2.4);
      else this.pNorm.add(w.x, 0.5 + a * 0.5, w.z, c, a, Math.max(0.12, p.size * this.k * 2.2));
    }
    for (const m of t.motes || []) { const w = this.toWorld(m.x, m.y); this.pAdd.add(w.x, 1.2, w.z, this.c(m.color || "#ffe08a"), Math.max(0, Math.min(1, m.life / 2)), 0.18); }
    // fireflies
    for (let i = 0; i < 18; i++) {
      const x = ((hash(i * 3) * 1.3 - 0.65) * this.boardW) + Math.sin(now * 0.5 + i) * 1.5, z = ((hash(i * 5) * 1.2 - 0.6) * this.boardH) + Math.cos(now * 0.4 + i * 2) * 1.5;
      const a = 0.4 + Math.sin(now * 3 + i * 1.7) * 0.4;
      this.pAdd.add(x, 0.8 + Math.sin(now + i) * 0.4, z, this.c(i % 3 ? "#c6f08a" : "#ffe08a"), Math.max(0, a), 0.16);
    }
    this.pAdd.end(); this.pNorm.end();
    this.decals.begin();
    for (const d of t.decals) {
      const m = this.decals.next(); this.toWorld(d.x, d.y, m.position); m.position.y = 0.07;
      m.rotation.y = d.rot || 0; m.scale.set(d.size * this.k, 1, d.size * this.k * 0.6);
      m.material.color.copy(this.c(d.color || "#3a1010")); m.material.opacity = Math.max(0, Math.min(0.6, d.life / 1.5));
    }
    this.decals.end();
    this.fires.begin(); this.rings.begin();
    for (const g2 of t.ground || []) { const m = this.fires.next(); this.toWorld(g2.x, g2.y, m.position); m.position.y = 0.09; m.scale.set(g2.r * this.k, 1, g2.r * this.k); m.material.opacity = 0.35 + Math.sin(now * 14 + g2.x) * 0.1; }
    for (const g2 of t.rings || []) { const p = 1 - g2.life / g2.max, m = this.rings.next(); this.toWorld(g2.x, g2.y, m.position); m.position.y = 0.15; const rr = Math.max(0.1, (g2.r ?? 60) * p * this.k); m.scale.setScalar(rr); m.material.color.copy(this.c(g2.color || "#ffffff")); m.material.opacity = Math.max(0, 1 - p); }
    for (const p of t.particles) if (p.kind === "ring") { const a = Math.max(0, Math.min(1, p.life / p.max)), m = this.rings.next(); this.toWorld(p.x, p.y, m.position); m.position.y = 0.4; m.scale.setScalar(Math.max(0.1, p.size * (1 - a) * this.k)); m.material.color.copy(this.c(p.color || "#ffffff")); m.material.opacity = a; }
    this.fires.end(); this.rings.end();

    r.render(this.scene, cam);
    this.drawOverlay(t, ut, W, H, cfg);
    return true;
  }

  // Map card pictures: a 3D shot of each board from the side, drawn from the main
  // canvas straight after rendering it into a corner. Cached per map.
  drawThumbs(t, W, H) {
    this.thumbCache ||= new Map();
    const q = window.__acreThumbs;
    for (let i = q.length - 1; i >= 0; i--) {
      const [map, canvas] = q[i], img = this.thumbCache.get(map.def.id);
      if (img) { canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height); q.splice(i, 1); }
    }
    if (!q.length) return;
    const [map, canvas] = q.pop();
    const keep = this.mapRef;
    this.buildMap({ map });
    this.dyn.visible = false;
    const tw = 330, th = 180, r = this.renderer, dpr = this.dpr || 1;
    const cam = new THREE.PerspectiveCamera(30, tw / th, 1, 300);
    const dir = new THREE.Vector3(Math.cos(0.95), Math.sin(0.95), 0.18).normalize();
    const bw = this.boardW / 2 + 0.4, bh = this.boardH / 2 + 0.4;
    const corners = [[-bw, 0, -bh], [bw, 0, -bh], [-bw, 0, bh], [bw, 0, bh], [-bw, 1, -bh], [bw, 1, bh]].map((c) => new THREE.Vector3(...c));
    let d = 50;
    for (let k = 0; k < 6; k++) {
      cam.position.copy(dir).multiplyScalar(d); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
      let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
      for (const c of corners) { const v = c.clone().project(cam); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
      d *= Math.max((x1 - x0) / 1.9, (y1 - y0) / 1.9);
    }
    cam.position.copy(dir).multiplyScalar(d); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const fog = this.scene.fog, fn = fog.near, ff = fog.far; fog.near = d - 2; fog.far = d + 30;
    r.shadowMap.needsUpdate = true;
    const vw = tw, vh = th;
    r.setViewport(0, 0, vw, vh); r.setScissor(0, 0, vw, vh); r.setScissorTest(true);
    const ex = r.toneMappingExposure; r.toneMappingExposure = ex * 1.35; // small pictures read better a little brighter
    r.render(this.scene, cam);
    r.toneMappingExposure = ex;
    const img = document.createElement("canvas"); img.width = Math.round(vw * dpr); img.height = Math.round(vh * dpr);
    img.getContext("2d").drawImage(r.domElement, 0, r.domElement.height - img.height, img.width, img.height, 0, 0, img.width, img.height);
    r.setScissorTest(false); r.setViewport(0, 0, W, H);
    fog.near = fn; fog.far = ff;
    this.thumbCache.set(map.def.id, img);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    this.dyn.visible = true;
    this.mapRef = null; // rebuild the real board on the next step
    if (keep && keep !== map) this.buildMap({ map: keep });
  }

  project(x, y, h) {
    this.toWorld(x, y); this.v.y = h; this.v.project(this.camera);
    return { x: (this.v.x + 1) / 2 * this.W, y: (1 - this.v.y) / 2 * this.H, ok: this.v.z < 1 };
  }

  drawOverlay(t, ut, W, H, cfg) {
    const dpr = this.dpr || 1, ui = this.ui;
    if (ui.width !== Math.round(W * dpr) || ui.height !== Math.round(H * dpr)) { ui.width = Math.round(W * dpr); ui.height = Math.round(H * dpr); }
    if (this.view2d.style.opacity !== "0") this.view2d.style.opacity = "0";
    const ctx = this.uiCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // Health bars.
    for (const z of t.zombies) {
      if (!z.alive) continue;
      const look = ZLOOK[z.type] || ZLOOK.bonehead, boss = !!look.boss;
      if (!boss && z.hp >= z.maxHp) continue;
      const head = ZH * look.s + 0.3 + (z.leap > 0 ? Math.sin((1 - z.leap) * Math.PI) * 1.6 : 0);
      const p = this.project(z.x, z.y, head);
      if (!p.ok) continue;
      const w = boss ? 60 : 30, h = boss ? 6 : 4, a = Math.max(0, Math.min(1, z.hp / z.maxHp));
      if (boss && cfg) { ctx.font = "700 11px 'Russo One', sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "rgba(0,0,0,0.6)"; ctx.fillText(cfg.zombies[z.type]?.name || "", p.x + 1, p.y - 5); ctx.fillStyle = "#f4e6c4"; ctx.fillText(cfg.zombies[z.type]?.name || "", p.x, p.y - 6); }
      ctx.fillStyle = "rgba(10,8,6,0.85)"; ctx.fillRect(p.x - w / 2 - 1, p.y - 1, w + 2, h + 2);
      ctx.fillStyle = boss ? "#e23b2f" : `hsl(${a * 114} 75% 48%)`; ctx.fillRect(p.x - w / 2, p.y, w * a, h);
    }
    // Floating numbers.
    ctx.textAlign = "center"; ctx.font = "700 15px Outfit, sans-serif";
    for (const n of t.floaters) {
      const p = this.project(n.x, n.y, 1.8);
      if (!p.ok) continue;
      ctx.globalAlpha = Math.max(0, n.life / n.max);
      ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillText(n.text, p.x + 1, p.y + 1);
      ctx.fillStyle = n.color; ctx.fillText(n.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
    ut.drawVignette(ctx, { viewW: W, viewH: H }, t);
    if (t.nukeFlash > 0) { ctx.fillStyle = `rgba(255,244,220,${t.nukeFlash})`; ctx.fillRect(0, 0, W, H); }
  }
}

window.Acre3D = new Acre3D();
