// Local skinned-mesh clone + animation helpers for shopfloor.
// Uses the inlined Three.js objects already constructed by the page.

export const LoopRepeat = 2201;
export const LoopOnce = 2200;
export const WORKER_HEAD_SCALE = 0.65;

export function applyWorkerHeadScale(root, scale = WORKER_HEAD_SCALE) {
  if (!root) return;
  root.traverse((node) => {
    if (node.name === "head" || (node.name === "Knight_Head" && !node.isSkinnedMesh)) {
      node.scale.set(scale, scale, scale);
    }
  });
}

const KNIGHT_GEAR = [
  "Knight_Helmet",
  "Knight_Cape",
  "1H_Sword",
  "1H_Sword_Offhand",
  "2H_Sword",
  "Badge_Shield",
  "Rectangle_Shield",
  "Round_Shield",
  "Spike_Shield",
];

export function hideNamed(root, names = KNIGHT_GEAR) {
  const hide = new Set(names);
  root.traverse((node) => {
    if (hide.has(node.name)) node.visible = false;
  });
}

export async function loadGltf(loader, url) {
  const response = await fetch(url);
  if (!response.ok) return null;
  const buffer = await response.arrayBuffer();
  return await new Promise((resolve, reject) => {
    loader.parse(buffer, "", resolve, reject);
  });
}

export function cloneSkinned(source) {
  const sourceLookup = new Map();
  const cloneLookup = new Map();
  const cloned = source.clone();

  (function parallelTraverse(a, b) {
    sourceLookup.set(b, a);
    cloneLookup.set(a, b);
    for (let i = 0; i < a.children.length; i += 1) {
      parallelTraverse(a.children[i], b.children[i]);
    }
  })(source, cloned);

  cloned.traverse((node) => {
    if (!node.isSkinnedMesh) return;
    const sourceMesh = sourceLookup.get(node);
    const sourceBones = sourceMesh.skeleton.bones;
    node.skeleton = sourceMesh.skeleton.clone();
    node.bindMatrix.copy(sourceMesh.bindMatrix);
    node.skeleton.bones = sourceBones.map((bone) => cloneLookup.get(bone));
    node.bind(node.skeleton, node.bindMatrix);
  });

  return cloned;
}

function measure(root) {
  root.updateMatrixWorld(true);
  const box = {
    minX: Infinity,
    minY: Infinity,
    minZ: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
    maxZ: -Infinity,
  };
  root.traverse((node) => {
    if (!node.isMesh || !node.geometry) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    const bb = node.geometry.boundingBox;
    if (!bb) return;
    const corners = [
      [bb.min.x, bb.min.y, bb.min.z],
      [bb.min.x, bb.min.y, bb.max.z],
      [bb.min.x, bb.max.y, bb.min.z],
      [bb.min.x, bb.max.y, bb.max.z],
      [bb.max.x, bb.min.y, bb.min.z],
      [bb.max.x, bb.min.y, bb.max.z],
      [bb.max.x, bb.max.y, bb.min.z],
      [bb.max.x, bb.max.y, bb.max.z],
    ];
    for (const corner of corners) {
      const v = bb.min.clone().set(corner[0], corner[1], corner[2]).applyMatrix4(node.matrixWorld);
      box.minX = Math.min(box.minX, v.x);
      box.minY = Math.min(box.minY, v.y);
      box.minZ = Math.min(box.minZ, v.z);
      box.maxX = Math.max(box.maxX, v.x);
      box.maxY = Math.max(box.maxY, v.y);
      box.maxZ = Math.max(box.maxZ, v.z);
    }
  });
  return box;
}

export function sitOnFloor(root, targetHeight = 0) {
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  let box = measure(root);
  if (targetHeight > 0) {
    const height = Math.max(0.001, box.maxY - box.minY);
    root.scale.multiplyScalar(targetHeight / height);
    root.updateMatrixWorld(true);
    box = measure(root);
  }
  const cx = (box.minX + box.maxX) / 2;
  const cz = (box.minZ + box.maxZ) / 2;
  root.position.x -= cx;
  root.position.z -= cz;
  root.position.y -= box.minY;
  root.updateMatrixWorld(true);
  return measure(root);
}

function findNode(root, name) {
  let found = null;
  root.traverse((node) => {
    if (!found && node.name === name) found = node;
  });
  return found;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sampleTrack(track, time, out) {
  const times = track.times;
  const values = track.values;
  const stride = track.getValueSize();
  if (times.length === 0) return out;
  if (time <= times[0]) {
    for (let i = 0; i < stride; i += 1) out[i] = values[i];
    return out;
  }
  const last = times.length - 1;
  if (time >= times[last]) {
    const offset = last * stride;
    for (let i = 0; i < stride; i += 1) out[i] = values[offset + i];
    return out;
  }
  let i = 1;
  while (i < times.length && times[i] < time) i += 1;
  const t0 = times[i - 1];
  const t1 = times[i];
  const alpha = t1 === t0 ? 0 : (time - t0) / (t1 - t0);
  const o0 = (i - 1) * stride;
  const o1 = i * stride;
  if (stride === 4 && track.ValueTypeName === "quaternion") {
    // nlerp is stable for dense walk cycles
    let ax = values[o0];
    let ay = values[o0 + 1];
    let az = values[o0 + 2];
    let aw = values[o0 + 3];
    let bx = values[o1];
    let by = values[o1 + 1];
    let bz = values[o1 + 2];
    let bw = values[o1 + 3];
    if (ax * bx + ay * by + az * bz + aw * bw < 0) {
      bx = -bx;
      by = -by;
      bz = -bz;
      bw = -bw;
    }
    let x = lerp(ax, bx, alpha);
    let y = lerp(ay, by, alpha);
    let z = lerp(az, bz, alpha);
    let w = lerp(aw, bw, alpha);
    const len = Math.hypot(x, y, z, w) || 1;
    out[0] = x / len;
    out[1] = y / len;
    out[2] = z / len;
    out[3] = w / len;
    return out;
  }
  for (let k = 0; k < stride; k += 1) out[k] = lerp(values[o0 + k], values[o1 + k], alpha);
  return out;
}

class AnimationAction {
  constructor(mixer, clip) {
    this.mixer = mixer;
    this.clip = clip;
    this.time = 0;
    this.weight = 1;
    this.enabled = false;
    this.loop = LoopRepeat;
    this.clampWhenFinished = false;
    this._fade = null;
  }

  reset() {
    this.time = 0;
    this.enabled = true;
    this.weight = 1;
    this._fade = null;
    return this;
  }

  play() {
    this.enabled = true;
    if (this.weight <= 0) this.weight = 1;
    return this;
  }

  stop() {
    this.enabled = false;
    this.weight = 0;
    this._fade = null;
    return this;
  }

  setLoop(mode) {
    this.loop = mode;
    return this;
  }

  fadeIn(duration) {
    this.enabled = true;
    this._fade = { from: 0, to: 1, t: 0, d: Math.max(0.0001, duration) };
    this.weight = 0;
    return this;
  }

  fadeOut(duration) {
    this._fade = { from: this.weight, to: 0, t: 0, d: Math.max(0.0001, duration) };
    return this;
  }

  _advance(dt) {
    if (!this.enabled) return;
    if (this._fade) {
      this._fade.t += dt;
      const a = Math.min(1, this._fade.t / this._fade.d);
      this.weight = lerp(this._fade.from, this._fade.to, a);
      if (a >= 1) {
        this._fade = null;
        if (this.weight <= 0) this.enabled = false;
      }
    }
    this.time += dt;
    const duration = this.clip.duration || 0;
    if (duration <= 0) return;
    if (this.loop === LoopOnce) {
      if (this.time >= duration) {
        this.time = duration;
        if (this.clampWhenFinished) this.enabled = true;
        else this.stop();
      }
    } else {
      this.time = this.time % duration;
    }
  }
}

export class AnimationMixer {
  constructor(root) {
    this.root = root;
    this.actions = new Map();
    this._bindings = new Map();
    this._sample = [0, 0, 0, 0];
    this.headScale = WORKER_HEAD_SCALE;
  }

  clipAction(clip) {
    let action = this.actions.get(clip.name);
    if (action) return action;
    action = new AnimationAction(this, clip);
    this.actions.set(clip.name, action);
    const bindings = [];
    for (const track of clip.tracks) {
      const dot = track.name.lastIndexOf(".");
      if (dot < 0) continue;
      const nodeName = track.name.slice(0, dot);
      const prop = track.name.slice(dot + 1);
      const node = findNode(this.root, nodeName);
      if (!node) continue;
      bindings.push({ track, node, prop });
    }
    this._bindings.set(clip.name, bindings);
    return action;
  }

  stopAllAction() {
    for (const action of this.actions.values()) action.stop();
  }

  update(dt) {
    const pose = new Map();
    let total = 0;
    for (const action of this.actions.values()) {
      action._advance(dt);
      if (!action.enabled || action.weight <= 0) continue;
      total += action.weight;
      const bindings = this._bindings.get(action.clip.name) || [];
      for (const binding of bindings) {
        sampleTrack(binding.track, action.time, this._sample);
        const key = `${binding.node.uuid}:${binding.prop}`;
        let slot = pose.get(key);
        if (!slot) {
          slot = { node: binding.node, prop: binding.prop, w: 0, v: [0, 0, 0, 0] };
          pose.set(key, slot);
        }
        const w = action.weight;
        if (binding.prop === "quaternion") {
          if (slot.w === 0) {
            slot.v[0] = this._sample[0];
            slot.v[1] = this._sample[1];
            slot.v[2] = this._sample[2];
            slot.v[3] = this._sample[3];
          } else {
            let bx = this._sample[0];
            let by = this._sample[1];
            let bz = this._sample[2];
            let bw = this._sample[3];
            if (slot.v[0] * bx + slot.v[1] * by + slot.v[2] * bz + slot.v[3] * bw < 0) {
              bx = -bx;
              by = -by;
              bz = -bz;
              bw = -bw;
            }
            const a = slot.w / (slot.w + w);
            slot.v[0] = lerp(bx, slot.v[0], a);
            slot.v[1] = lerp(by, slot.v[1], a);
            slot.v[2] = lerp(bz, slot.v[2], a);
            slot.v[3] = lerp(bw, slot.v[3], a);
          }
        } else {
          const count = binding.prop === "position" || binding.prop === "scale" ? 3 : 1;
          for (let i = 0; i < count; i += 1) slot.v[i] += this._sample[i] * w;
        }
        slot.w += w;
      }
    }
    if (total <= 0) {
      applyWorkerHeadScale(this.root, this.headScale);
      return;
    }
    for (const slot of pose.values()) {
      if (slot.prop === "quaternion") {
        const len = Math.hypot(slot.v[0], slot.v[1], slot.v[2], slot.v[3]) || 1;
        slot.node.quaternion.set(slot.v[0] / len, slot.v[1] / len, slot.v[2] / len, slot.v[3] / len);
      } else if (slot.prop === "position") {
        slot.node.position.set(slot.v[0] / slot.w, slot.v[1] / slot.w, slot.v[2] / slot.w);
      } else if (slot.prop === "scale") {
        slot.node.scale.set(slot.v[0] / slot.w, slot.v[1] / slot.w, slot.v[2] / slot.w);
      }
    }
    // KayKit clips keyframe head.scale, so re-apply the shrink after posing.
    applyWorkerHeadScale(this.root, this.headScale);
  }
}
