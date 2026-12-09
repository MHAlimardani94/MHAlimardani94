// Lightweight collision queries shared by runtime and automated tests.
// A uniform spatial hash avoids testing every tree/building every animation frame.
import { terrainHeightAt } from './terrain-height.mjs';
const DRONE_RADIUS = 3.5;
const DRONE_HEIGHT = 2.2;

export function buildSpatialIndex(items, cellSize = 120) {
  const cells = new Map();
  const list = Array.isArray(items) ? items : [];
  const keyOf = (x, z) => `${x}:${z}`;

  for (const item of list) {
    if (!item || !Number.isFinite(item.x) || !Number.isFinite(item.z)) continue;
    const rx = Number.isFinite(item.hw) ? item.hw : (Number.isFinite(item.r) ? item.r : 0);
    const rz = Number.isFinite(item.hd) ? item.hd : (Number.isFinite(item.r) ? item.r : 0);
    const x0 = Math.floor((item.x - rx - DRONE_RADIUS) / cellSize);
    const x1 = Math.floor((item.x + rx + DRONE_RADIUS) / cellSize);
    const z0 = Math.floor((item.z - rz - DRONE_RADIUS) / cellSize);
    const z1 = Math.floor((item.z + rz + DRONE_RADIUS) / cellSize);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const key = keyOf(ix, iz);
        let bucket = cells.get(key);
        if (!bucket) cells.set(key, bucket = []);
        bucket.push(item);
      }
    }
  }
  return { cellSize, cells, count: list.length };
}

function nearby(items, index, x, z) {
  if (!index || !index.cells) return Array.isArray(items) ? items : [];
  const cx = Math.floor(x / index.cellSize);
  const cz = Math.floor(z / index.cellSize);
  const out = [];
  const seen = new Set();
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const bucket = index.cells.get(`${cx + dx}:${cz + dz}`);
      if (!bucket) continue;
      for (const item of bucket) {
        if (seen.has(item)) continue;
        seen.add(item);
        out.push(item);
      }
    }
  }
  return out;
}

export function mountainHeightAt(mountain, x, z) {
  const dx = x - mountain.x;
  const dz = z - mountain.z;
  const distance = Math.hypot(dx, dz);
  if (distance >= mountain.r) return -1;
  return mountain.h * (1 - distance / mountain.r);
}

export function checkCollision(pos, colliders, overSea = false) {
  if (!pos || !colliders) return { hit: false, type: null };

  const groundY = overSea ? 0.4 : terrainHeightAt(pos.x, pos.z);
  if (pos.y < groundY + DRONE_HEIGHT) {
    return { hit: true, type: overSea ? 'water' : 'ground' };
  }

  for (const m of nearby(colliders.mountains, colliders.indices?.mountains, pos.x, pos.z)) {
    const dx = pos.x - m.x;
    const dz = pos.z - m.z;
    const distance = Math.hypot(dx, dz);
    if (distance > m.r + DRONE_RADIUS) continue;
    const effectiveDistance = Math.max(0, distance - DRONE_RADIUS);
    const baseY = Number.isFinite(m.baseY) ? m.baseY : terrainHeightAt(m.x, m.z);
    const height = baseY + m.h * Math.max(0, 1 - effectiveDistance / m.r);
    if (height > baseY && pos.y < height + DRONE_HEIGHT) return { hit: true, type: 'mountain' };
  }

  for (const b of nearby(colliders.buildings, colliders.indices?.buildings, pos.x, pos.z)) {
    if (Math.abs(pos.x - b.x) < b.hw + DRONE_RADIUS &&
        Math.abs(pos.z - b.z) < b.hd + DRONE_RADIUS && pos.y < b.h + DRONE_HEIGHT) {
      return { hit: true, type: 'building' };
    }
  }

  for (const b of nearby(colliders.structures, colliders.indices?.structures, pos.x, pos.z)) {
    if (Math.abs(pos.x - b.x) < b.hw + DRONE_RADIUS &&
        Math.abs(pos.z - b.z) < b.hd + DRONE_RADIUS && pos.y < b.h + DRONE_HEIGHT) {
      return { hit: true, type: 'structure' };
    }
  }

  for (const p of nearby(colliders.palms, colliders.indices?.palms, pos.x, pos.z)) {
    const dx = pos.x - p.x;
    const dz = pos.z - p.z;
    const radius = p.r + DRONE_RADIUS;
    if (dx * dx + dz * dz < radius * radius && pos.y < p.h + DRONE_HEIGHT) {
      return { hit: true, type: 'palm' };
    }
  }

  const ship = colliders.ship;
  if (ship && Math.abs(pos.x - ship.x) < ship.hw + DRONE_RADIUS &&
      Math.abs(pos.z - ship.z) < ship.hd + DRONE_RADIUS && pos.y < ship.h + DRONE_HEIGHT) {
    return { hit: true, type: 'ship' };
  }

  const radar = colliders.radar;
  if (radar) {
    const dx = pos.x - radar.x;
    const dz = pos.z - radar.z;
    const radius = radar.r + DRONE_RADIUS + 3;
    if (dx * dx + dz * dz < radius * radius && pos.y < radar.top + DRONE_HEIGHT) {
      return { hit: true, type: 'radar' };
    }
  }

  return { hit: false, type: null };
}
