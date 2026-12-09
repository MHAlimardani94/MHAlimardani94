// Mission world: desert + palms -> city -> mountain pass -> sea + warship -> coast radar
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MODEL_URL } from './assets.js';
import { buildSpatialIndex } from './collision.mjs';
import { terrainHeightAt, terrainRegionAt } from './terrain-height.mjs';
export { checkCollision, mountainHeightAt } from './collision.mjs';

export const Z = {
  LAUNCH: 0,
  CITY_START: -1500,
  CITY_END: -2650,
  MTN_START: -2650,
  MTN_END: -3250,
  SEA_START: -3250,
  SEA_END: -4450,
  COAST_END: -4650,
  RADAR: new THREE.Vector3(30, 0, -4850),
  MAP_ZMIN: -5200,
  MAP_ZMAX: 300,
  MAP_XHALF: 2600,
};


function createTerrainTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { alpha: false });
  const image = ctx.createImageData(size, size);
  let seed = 0x51a7ed;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wave = Math.sin(x * 0.083 + Math.sin(y * 0.026) * 2.2)
        * Math.cos(y * 0.071 + Math.sin(x * 0.019) * 1.7);
      const grain = (random() - 0.5) * 28;
      const value = Math.max(0, Math.min(255, 218 + wave * 7 + grain));
      const i = (y * size + x) * 4;
      image.data[i] = value;
      image.data[i + 1] = value;
      image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  // Fine, low-contrast mineral flecks make the surface read as ground rather
  // than a flat colour without requiring a second high-cost material layer.
  for (let i = 0; i < 2600; i++) {
    const x = random() * size, y = random() * size;
    const r = 0.35 + random() * 1.15;
    const shade = random() > 0.5 ? 'rgba(80,65,48,0.12)' : 'rgba(255,244,218,0.16)';
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.8, r, random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(86, 92);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createMissionTerrain() {
  const mobile = matchMedia('(max-width: 700px)').matches;
  const sx = mobile ? 112 : 192;
  const sz = mobile ? 120 : 204;
  const cols = sx + 1;
  const rows = sz + 1;
  const count = cols * rows;
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices = new Uint16Array(sx * sz * 6);
  const vertexHeights = new Float32Array(count);
  let p = 0, uv = 0;

  for (let iz = 0; iz <= sz; iz++) {
    const z = Z.MAP_ZMIN + (iz / sz) * (Z.MAP_ZMAX - Z.MAP_ZMIN);
    for (let ix = 0; ix <= sx; ix++) {
      const x = -Z.MAP_XHALF + (ix / sx) * Z.MAP_XHALF * 2;
      const y = terrainHeightAt(x, z);
      const index = iz * cols + ix;
      positions[p++] = x;
      positions[p++] = y;
      positions[p++] = z;
      vertexHeights[index] = y;
      uvs[uv++] = ix / sx;
      uvs[uv++] = iz / sz;
    }
  }

  let k = 0;
  for (let iz = 0; iz < sz; iz++) {
    for (let ix = 0; ix < sx; ix++) {
      const a = iz * cols + ix;
      const b = a + 1;
      const c = a + cols;
      const d = c + 1;
      // Winding order points the face normals upward.
      indices[k++] = a; indices[k++] = c; indices[k++] = b;
      indices[k++] = b; indices[k++] = c; indices[k++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();

  const colors = new Float32Array(count * 3);
  const sand = new THREE.Color(0xc6a873);
  const gravel = new THREE.Color(0x9b896d);
  const rock = new THREE.Color(0x716b60);
  const rockLight = new THREE.Color(0xa59a83);
  const coast = new THREE.Color(0xdac99f);
  const asphalt = new THREE.Color(0x79786f);
  const waterBed = new THREE.Color(0x4c6972);
  const normal = geometry.attributes.normal;

  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const z = positions[i * 3 + 2];
    const h = vertexHeights[i];
    const region = terrainRegionAt(x, z);
    const variation = 0.94 + 0.055 * (
      0.5 + 0.5 * Math.sin(x * 0.0127 + Math.sin(z * 0.006) * 2.4)
      * Math.cos(z * 0.0113 - x * 0.004)
    );
    const slope = 1 - Math.max(0, Math.min(1, normal.getY(i)));
    let color;
    if (region === 'sea') {
      color = waterBed.clone();
    } else if (region === 'city') {
      color = asphalt.clone();
    } else if (region === 'mountain') {
      color = rock.clone().lerp(rockLight, Math.max(0, Math.min(0.75, slope * 1.45 + h / 180)));
      color.lerp(gravel, 0.08);
    } else if (region === 'coast') {
      color = coast.clone().lerp(rock, Math.min(0.42, slope * 0.8));
    } else {
      const patch = 0.5 + 0.5 * Math.sin(x * 0.0048 + z * 0.0071)
        * Math.cos(z * 0.0039 - x * 0.0021);
      color = sand.clone().lerp(gravel, 0.12 + patch * 0.18);
      color.lerp(rock, Math.min(0.22, slope * 0.7));
    }
    color.multiplyScalar(variation);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  const material = new THREE.MeshLambertMaterial({
    map: createTerrainTexture(),
    vertexColors: true,
  });
  const terrain = new THREE.Mesh(geometry, material);
  terrain.name = 'Procedural Mission Terrain';
  terrain.userData.isMissionTerrain = true;
  terrain.frustumCulled = true;
  return terrain;
}

function addTerrainStones(world) {
  const mobile = matchMedia('(max-width: 700px)').matches;
  const count = mobile ? 170 : 420;
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const stones = new THREE.InstancedMesh(geometry, material, count);
  stones.name = 'Procedural Ground Detail';
  stones.instanceMatrix.setUsage(THREE.StaticDrawUsage);

  let seed = 0x7d31a9;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const helper = new THREE.Object3D();
  const color = new THREE.Color();
  let placed = 0;
  while (placed < count) {
    const coastal = random() < 0.24;
    const x = (random() - 0.5) * (coastal ? 2100 : 2100);
    const z = coastal ? -4470 - random() * 580 : -110 - random() * 1260;
    if (Math.hypot(x, z) < 185) continue;
    const scale = 0.55 + random() * 1.65;
    helper.position.set(x, terrainHeightAt(x, z) + scale * 0.55, z);
    helper.rotation.set(random() * 0.25, random() * Math.PI, random() * 0.22);
    helper.scale.set(scale * (0.8 + random() * 0.7), scale * 0.45, scale * (0.7 + random() * 0.6));
    helper.updateMatrix();
    stones.setMatrixAt(placed, helper.matrix);
    const shade = 0.72 + random() * 0.28;
    color.setRGB(shade, shade * (0.97 + random() * 0.04), shade * (0.9 + random() * 0.08));
    stones.setColorAt(placed, color);
    placed++;
  }
  stones.instanceMatrix.needsUpdate = true;
  if (stones.instanceColor) stones.instanceColor.needsUpdate = true;
  world.add(stones);
}

export function buildWorld(scene) {
  const colliders = { palms: [], buildings: [], structures: [], mountains: [], ship: null, radar: null, indices: null };
  const world = new THREE.Group();
  scene.add(world);

  // ---------------- lights & sky ----------------
  scene.background = new THREE.Color(0x9ec4e8);
  scene.fog = new THREE.Fog(0xa9c6e4, 700, 4200);

  const hemi = new THREE.HemisphereLight(0xbfd8f2, 0x8a7a55, 0.95);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d9, 1.6);
  sun.position.set(-600, 900, -400);
  scene.add(sun);

  // ---------------- continuous procedural mission terrain ----------------
  const ground = createMissionTerrain();
  world.add(ground);
  addTerrainStones(world);

  // city asphalt pad
  const cityPad = new THREE.Mesh(
    new THREE.PlaneGeometry(1100, Math.abs(Z.CITY_END - Z.CITY_START) + 100),
    new THREE.MeshLambertMaterial({ color: 0x6f6f68 })
  );
  cityPad.rotation.x = -Math.PI / 2;
  cityPad.position.set(0, 0.15, (Z.CITY_START + Z.CITY_END) / 2);
  world.add(cityPad);

  // roads
  const roadMat = new THREE.MeshLambertMaterial({ color: 0x4c4c48 });
  for (let z = Z.CITY_START - 100; z > Z.CITY_END; z -= 220) {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(1100, 26), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.3, z);
    world.add(road);
  }
  for (let x = -500; x <= 500; x += 250) {
    const road = new THREE.Mesh(new THREE.PlaneGeometry(22, Math.abs(Z.CITY_END - Z.CITY_START)), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(x, 0.3, (Z.CITY_START + Z.CITY_END) / 2);
    world.add(road);
  }

  // sea
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(Z.MAP_XHALF * 2, Math.abs(Z.SEA_END - Z.SEA_START)),
    new THREE.MeshLambertMaterial({ color: 0x1d5e8f })
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, 0.4, (Z.SEA_START + Z.SEA_END) / 2);
  world.add(sea);

  // The beach is part of the continuous terrain mesh; no flat overlay is used.

  // sea shimmer lines
  const shimmerMat = new THREE.MeshBasicMaterial({ color: 0x74b7dd, transparent: true, opacity: 0.5 });
  for (let i = 0; i < 24; i++) {
    const w = 60 + Math.random() * 160;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(w, 3 + Math.random() * 5), shimmerMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set((Math.random() - 0.5) * 2400, 0.5, Z.SEA_START + Math.random() * (Z.SEA_END - Z.SEA_START));
    world.add(line);
  }

  // ---------------- clouds (soft billboard sprites, no balloon puffs) ----------------
  const cloudTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const c = cv.getContext('2d');
    for (let i = 0; i < 8; i++) {
      const cx = 62 + Math.random() * 132, cy = 96 + Math.random() * 66, r = 30 + Math.random() * 48;
      const gg = c.createRadialGradient(cx, cy, 2, cx, cy, r);
      gg.addColorStop(0, 'rgba(255,255,255,0.85)');
      gg.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = gg;
      c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill();
    }
    // flatten the bottom a little
    const fade = c.createLinearGradient(0, 160, 0, 256);
    fade.addColorStop(0, 'rgba(255,255,255,0)');
    fade.addColorStop(1, 'rgba(255,255,255,0.55)');
    c.globalCompositeOperation = 'destination-out';
    c.fillStyle = fade;
    c.fillRect(0, 160, 256, 96);
    return new THREE.CanvasTexture(cv);
  })();
  for (let i = 0; i < 24; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: cloudTex, transparent: true, opacity: 0.45 + Math.random() * 0.35,
      depthWrite: false, fog: false,
    }));
    const s = 280 + Math.random() * 460;
    sp.scale.set(s, s * (0.32 + Math.random() * 0.2), 1);
    sp.position.set((Math.random() - 0.5) * 5000, 470 + Math.random() * 340, Z.MAP_ZMIN + Math.random() * Math.abs(Z.MAP_ZMIN - Z.MAP_ZMAX));
    world.add(sp);
  }

  // ---------------- launcher truck ----------------
  const launcher = new THREE.Group();
  const truckMat = new THREE.MeshLambertMaterial({ color: 0x4a5a40 });   // military green truck
  const cabMat  = new THREE.MeshLambertMaterial({ color: 0x3c4a34 });
  const darkTrk = new THREE.MeshLambertMaterial({ color: 0x1c221a });
  const railMat = new THREE.MeshLambertMaterial({ color: 0x565f66 });    // metallic rail

  // chassis / flatbed
  const bed = new THREE.Mesh(new THREE.BoxGeometry(6, 0.8, 20), truckMat);
  bed.position.set(0, 2.2, 0); launcher.add(bed);
  // cab at the rear (facing +z), pointing away from launch direction
  const cab = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.6, 4.2), cabMat);
  cab.position.set(0, 3.8, 10.2); launcher.add(cab);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.0, 0.2), new THREE.MeshLambertMaterial({ color: 0x28343c }));
  windshield.position.set(0, 4.4, 8.1); launcher.add(windshield);
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 2.4, 6), darkTrk);
  exhaust.position.set(-2.4, 4.6, 11.6); launcher.add(exhaust);

  // wheels (6)
  const wheelGeo = new THREE.CylinderGeometry(1.1, 1.1, 0.9, 12);
  const wheelMat = new THREE.MeshLambertMaterial({ color: 0x15171a });
  for (const wz of [-7.5, -3, 1.5, 8.5]) {
    for (const sx of [-3.1, 3.1]) {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.rotation.z = Math.PI / 2;
      w.position.set(sx, 1.1, wz); launcher.add(w);
    }
  }

  // launch rail tilted on the flatbed, ramp pointing toward -z
  const rail = new THREE.Mesh(new THREE.BoxGeometry(4, 0.7, 22), railMat);
  rail.position.set(0, 6.4, 1.5); rail.rotation.x = 0.5;
  launcher.add(rail);
  // rail side guides
  for (const sx of [-2.1, 2.1]) {
    const guide = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.0, 22), darkTrk);
    guide.position.set(sx, 6.9, 1.5); guide.rotation.x = 0.5; launcher.add(guide);
  }
  // hydraulic support strut under the rail front
  const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 5.5, 6), darkTrk);
  strut.position.set(0, 4.2, -7.4); strut.rotation.x = 0.35; launcher.add(strut);

  launcher.position.set(0, terrainHeightAt(0, Z.LAUNCH), Z.LAUNCH);
  world.add(launcher);

  // ---------------- palms (desert camouflage) ----------------
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x7a5b33 });
  const frondMat = new THREE.MeshLambertMaterial({ color: 0x3e7a2a });
  const trunkGeo = new THREE.CylinderGeometry(0.5, 0.8, 12, 6);
  const frondGeo = new THREE.ConeGeometry(5.5, 3.4, 7);
  function addPalm(x, z, s = 1) {
    const p = new THREE.Group();
    p.userData.isPalm = true;
    p.userData.palmScale = s;
    const t = new THREE.Mesh(trunkGeo, trunkMat);
    t.position.y = 6; p.add(t);
    const f = new THREE.Mesh(frondGeo, frondMat);
    f.position.y = 13; f.rotation.y = Math.random() * Math.PI; p.add(f);
    const baseY = terrainHeightAt(x, z);
    const actualScale = s * (0.85 + Math.random() * 0.4);
    p.position.set(x, baseY, z);
    p.scale.setScalar(actualScale);
    p.rotation.z = (Math.random() - 0.5) * 0.14;
    world.add(p);
    colliders.palms.push({ x, z, r: 5.5, h: baseY + 15 * actualScale });
  }
  // camouflage clusters around launch site
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2, r = 25 + Math.random() * 130;
    addPalm(Math.cos(a) * r, Z.LAUNCH - 10 + Math.sin(a) * r);
  }
  // scattered along desert route
  for (let i = 0; i < 70; i++) {
    const z = Z.LAUNCH - 200 - Math.random() * 1100;
    addPalm((Math.random() - 0.5) * 900, z);
  }
  // oasis near desert edge
  const oasis = new THREE.Mesh(new THREE.CircleGeometry(90, 20), new THREE.MeshLambertMaterial({ color: 0x2f7a4f }));
  oasis.rotation.x = -Math.PI / 2; oasis.position.set(-320, terrainHeightAt(-320, -1100) + 0.12, -1100); world.add(oasis);
  for (let i = 0; i < 14; i++) addPalm(-320 + (Math.random() - 0.5) * 150, -1100 + (Math.random() - 0.5) * 150);
  // palms on coast
  for (let i = 0; i < 20; i++) addPalm((Math.random() - 0.5) * 1600, Z.SEA_END - 20 - Math.random() * 120);

  // desert rocks
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x9c8250 });
  for (let i = 0; i < 26; i++) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(2 + Math.random() * 5, 0), rockMat);
    const x = (Math.random() - 0.5) * 2000;
    const z = -100 - Math.random() * 1300;
    const scale = 0.8 + Math.random() * 1.8;
    rock.position.set(x, terrainHeightAt(x, z) + scale * 0.72, z);
    rock.scale.setScalar(scale);
    rock.rotation.set(Math.random(), Math.random(), Math.random());
    world.add(rock);
  }

  // ---------------- city buildings (taller skyline) ----------------
  const bColors = [0xb8b2a6, 0xa8a094, 0xc4b8a0, 0x8f9196, 0x9aa3a8, 0xb0a184];
  for (let bx = -450; bx <= 450; bx += 90) {
    for (let bz = Z.CITY_START - 150; bz > Z.CITY_END + 100; bz -= 150) {
      if (Math.abs(bx) < 40) continue; // leave a main avenue
      if (Math.random() < 0.22) continue;
      const w = 24 + Math.random() * 30, d = 24 + Math.random() * 30;
      // skyline: mostly mid-rise, plenty of high-rises, a few towers up to 190m
      const tier = Math.random();
      const h = tier < 0.12 ? 120 + Math.random() * 70
              : tier < 0.38 ? 65 + Math.random() * 55
              : 30 + Math.random() * 35;
      const b = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshLambertMaterial({ color: bColors[Math.floor(Math.random() * bColors.length)] })
      );
      b.position.set(bx + (Math.random() - 0.5) * 30, h / 2, bz + (Math.random() - 0.5) * 40);
      b.userData.isProcBuilding = true;
      world.add(b);
      colliders.buildings.push({ x: b.position.x, z: b.position.z, hw: w / 2 + 2, hd: d / 2 + 2, h: h + 2 });
      // rooftop details: mechanical box + antenna mast on tall buildings
      if (h > 40) {
        const top = new THREE.Mesh(new THREE.BoxGeometry(w * 0.4, 5, d * 0.4), new THREE.MeshLambertMaterial({ color: 0x6a6a62 }));
        top.position.set(b.position.x, h + 2.5, b.position.z); top.userData.isProcBuilding = true; world.add(top);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 12, 5), new THREE.MeshLambertMaterial({ color: 0x8a2a22 }));
        mast.position.set(b.position.x, h + 10, b.position.z); mast.userData.isProcBuilding = true; world.add(mast);
      }
    }
  }
  // landmark tower (much taller)
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(6, 12, 200, 12), new THREE.MeshLambertMaterial({ color: 0xcfc7b0 }));
  tower.position.set(120, 100, Z.CITY_START - 250);
  tower.userData.isProcBuilding = true;
  world.add(tower);
  const towerHead = new THREE.Mesh(new THREE.CylinderGeometry(14, 8, 14, 12), new THREE.MeshLambertMaterial({ color: 0x9a8f76 }));
  towerHead.position.set(120, 202, Z.CITY_START - 250);
  towerHead.userData.isProcBuilding = true;
  world.add(towerHead);
  const towerSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 2, 30, 8), new THREE.MeshLambertMaterial({ color: 0x8a2a22 }));
  towerSpire.position.set(120, 222, Z.CITY_START - 250);
  towerSpire.userData.isProcBuilding = true;
  world.add(towerSpire);
  colliders.buildings.push({ x: 120, z: Z.CITY_START - 250, hw: 14, hd: 14, h: 215 });

  // city street trees (real palm model gets swapped in by enhanceWorld)
  for (let i = 0; i < 46; i++) {
    const sx = (Math.random() < 0.5 ? -1 : 1) * (180 + Math.random() * 330);
    const sz = Z.CITY_START - 80 - Math.random() * (Z.CITY_END - Z.CITY_START - 160);
    addPalm(sx, sz, 0.8);
  }

  // The central flight corridor is intentionally left open here.
  // Natural ridge meshes are streamed in by enhanceWorld from the same
  // mountain asset already used along the left and right map edges.

  // ---------------- warship ----------------
  const ship = new THREE.Group();
  const hullMat = new THREE.MeshLambertMaterial({ color: 0x5f6a72 });
  const deckMat = new THREE.MeshLambertMaterial({ color: 0x4a545c });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 95), hullMat);
  hull.position.y = 4; ship.add(hull);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(8, 22, 4), hullMat);
  bow.rotation.x = -Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.scale.set(1, 1, 0.55);
  bow.position.set(0, 4, -56); ship.add(bow);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(14, 2, 80), deckMat);
  deck.position.y = 9; ship.add(deck);
  const sup = new THREE.Mesh(new THREE.BoxGeometry(12, 12, 26), new THREE.MeshLambertMaterial({ color: 0x77828a }));
  sup.position.set(0, 16, 8); ship.add(sup);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.7, 16, 6), deckMat);
  mast.position.set(0, 30, 8); ship.add(mast);
  const radarBar = new THREE.Mesh(new THREE.BoxGeometry(7, 1.4, 1), new THREE.MeshLambertMaterial({ color: 0x3a444c }));
  radarBar.position.set(0, 37, 8); ship.add(radarBar);
  // VLS cells
  const vls = new THREE.Mesh(new THREE.BoxGeometry(10, 1.6, 14), new THREE.MeshLambertMaterial({ color: 0x333b42 }));
  vls.position.set(0, 10.5, -18); ship.add(vls);
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 8, 6), deckMat);
  gun.rotation.x = Math.PI / 2.6; gun.position.set(0, 13, -36); ship.add(gun);
  ship.position.set(90, 0, -3700);
  ship.rotation.y = 0.5;
  world.add(ship);
  colliders.ship = { x: ship.position.x, z: ship.position.z, hw: 26, hd: 52, h: 30, ref: ship };

  // escort boat
  const boat = ship.clone(); boat.scale.setScalar(0.45);
  boat.position.set(-160, 0, -3550); boat.rotation.y = -0.4;
  boat.userData.isEscortBoat = true;
  world.add(boat);

  // ---------------- coastal radar (target) ----------------
  const radar = new THREE.Group();
  const whiteMat = new THREE.MeshLambertMaterial({ color: 0xf2f2ee });
  const greyMat = new THREE.MeshLambertMaterial({ color: 0x8b9298 });
  const basePed = new THREE.Mesh(new THREE.CylinderGeometry(14, 18, 10, 14), greyMat);
  basePed.position.y = 5; radar.add(basePed);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(6, 8, 18, 12), whiteMat);
  column.position.y = 19; radar.add(column);
  // parabolic dish
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(30, 26, 14, 0, Math.PI * 2, 0, Math.PI / 3.1),
    new THREE.MeshLambertMaterial({ color: 0xf5f5f0, side: THREE.DoubleSide })
  );
  dish.rotation.x = Math.PI / 2.6;
  dish.position.set(0, 42, 0);
  radar.add(dish);
  // feed horn + struts
  for (const a of [0, 2.1, 4.2]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 16, 5), greyMat);
    strut.position.set(Math.sin(a) * 8, 40, -Math.cos(a) * 8 - 8);
    strut.lookAt(0, 55, -18); radar.add(strut);
  }
  const horn = new THREE.Mesh(new THREE.ConeGeometry(3, 6, 8), greyMat);
  horn.position.set(0, 46, -14); horn.rotation.x = Math.PI / 2.2; radar.add(horn);
  // support buildings
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(20, 8, 12), whiteMat);
  b1.position.set(-38, 4, 10); radar.add(b1);
  const b2 = b1.clone(); b2.position.set(36, 4, -6); radar.add(b2);
  const fence = new THREE.Mesh(new THREE.BoxGeometry(120, 3, 2), new THREE.MeshLambertMaterial({ color: 0x777770, transparent: true, opacity: 0.5 }));
  fence.position.set(0, 1.5, 28); radar.add(fence);
  radar.position.copy(Z.RADAR);
  radar.position.y = terrainHeightAt(Z.RADAR.x, Z.RADAR.z);
  world.add(radar);
  colliders.radar = { x: Z.RADAR.x, z: Z.RADAR.z, r: 42, top: radar.position.y + 70, ref: radar };

  // rotating radar beacon on top
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4030 }));
  beacon.position.set(0, 62, 0); radar.add(beacon);
  world.userData.beacon = beacon;

  return { world, colliders, launcher, beacon };
}

// glTF loader (shared)
const gltfLoader = new GLTFLoader();

// ---------------- jagged vertex-coloured rock (shared by mountains & mesas) ----------------
const mtnMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const cLow = new THREE.Color(0x77603f), cMid = new THREE.Color(0x9c8258), cHigh = new THREE.Color(0xd9cfa8);
function paintRock(geo, h) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const py = pos.getY(i);
    const t = Math.max(0, Math.min(1, (py + h / 2) / h));
    const c = t < 0.55 ? cLow.clone().lerp(cMid, t / 0.55) : cMid.clone().lerp(cHigh, (t - 0.55) / 0.45);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
}

function fitToBox(obj, targetSize) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const s = targetSize / Math.max(size.x, size.z, 0.001);
  obj.scale.setScalar(s);
  return s;
}

// ---------------- async model upgrades (GLB assets) ----------------
// Swaps procedural visuals for the uploaded GLB models and regenerates
// colliders from the real geometry.
export async function enhanceWorld(world, colliders, launcher) {
  const jobs = [];

  // ---- skybox dome (basic sky) ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.sky).then(gltf => {
    const sky = gltf.scene;
    sky.scale.setScalar(8000);
    sky.traverse(o => {
      if (o.isMesh) {
        o.material.side = THREE.BackSide;
        o.material.fog = false;
        o.material.depthWrite = false;
        o.renderOrder = -10;
      }
    });
    world.add(sky);
    window.__skyLoaded = true;
  }).catch(e => console.warn('sky model failed:', e)));

  // The old single desert tile is superseded by the continuous procedural terrain.
  window.__desertLoaded = true;

  // ---- real palm model replaces procedural palms (shared geometry) ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.palm).then(gltf => {
    const tpl = gltf.scene;
    const box = new THREE.Box3().setFromObject(tpl);
    const size = box.getSize(new THREE.Vector3());
    const s = 13 / Math.max(size.y, 0.001);
    tpl.updateMatrixWorld(true);
    let n = 0;
    for (const p of world.children.filter(o => o.userData.isPalm)) {
      const inst = tpl.clone(true);
      inst.scale.setScalar(s * p.userData.palmScale * (0.85 + Math.random() * 0.4));
      inst.rotation.y = Math.random() * Math.PI * 2;
      inst.position.y = 0;
      p.clear();
      p.add(inst);
      n++;
    }
    window.__palmLoaded = true;
  }).catch(e => console.warn('palm model failed:', e)));

  // ---- truck launcher model replaces the procedural truck ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.truck).then(gltf => {
    const truck = gltf.scene;
    const box = new THREE.Box3().setFromObject(truck);
    const size = box.getSize(new THREE.Vector3());
    // procedural flatbed is ~6 x 20 units; match that footprint
    truck.scale.set(6.5 / Math.max(size.x, 1), 1, 20 / Math.max(size.z, 1));
    const b2 = new THREE.Box3().setFromObject(truck);
    truck.position.set(-b2.getCenter(new THREE.Vector3()).x, -b2.min.y, -b2.getCenter(new THREE.Vector3()).z);
    launcher.clear();
    launcher.add(truck);
    window.__truckLoaded = true;
  }).catch(e => console.warn('truck model failed:', e)));

  // ---- Ericsson military control terminal at the radar compound ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.terminal).then(gltf => {
    const term = gltf.scene;
    const box = new THREE.Box3().setFromObject(term);
    const size = box.getSize(new THREE.Vector3());
    const s = 9 / Math.max(size.x, size.y, size.z, 0.001);
    term.scale.setScalar(s);
    const b2 = new THREE.Box3().setFromObject(term);
    term.position.set(Z.RADAR.x - 70, terrainHeightAt(Z.RADAR.x - 70, Z.RADAR.z + 40) - b2.min.y, Z.RADAR.z + 40);
    term.rotation.y = 0.7;
    world.add(term);
    window.__terminalLoaded = true;
  }).catch(e => console.warn('terminal model failed:', e)));

  // ---- model placement helper: fit to real-world size, sit on ground, add a solid collider ----
  function placeModel(url, targetSize, x, z, ry, colliderR, yBase = 0) {
    return gltfLoader.loadAsync(url).then(gltf => {
      const m = gltf.scene;
      fitToBox(m, targetSize);
      m.rotation.y = ry;
      m.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(m);
      const c = b2.getCenter(new THREE.Vector3());
      const baseY = terrainHeightAt(x, z) + yBase;
      m.position.set(x - c.x, baseY - b2.min.y, z - c.z);
      world.add(m);
      if (colliderR) {
        const hw = Math.max((b2.max.x - b2.min.x) / 2, colliderR);
        const hd = Math.max((b2.max.z - b2.min.z) / 2, colliderR);
        colliders.structures.push({ x, z, hw, hd, h: baseY + b2.max.y - b2.min.y + 1 });
      }
      return m;
    }).catch(e => console.warn(url + ' failed:', e));
  }

  // ---- flat-topped hill (mesa) for the hilltop radar post ----
  function addMesa(x, z, rBot, h) {
    const geo = new THREE.CylinderGeometry(85, rBot, h, 14, 3);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), pz = pos.getZ(i);
      const n = Math.sin(px * 12.9898 + pz * 78.233) * 43758.5453;
      const noise = (n - Math.floor(n)) - 0.5;
      if (pos.getY(i) < h / 2 - 0.1) {
        pos.setX(i, px * (1 + noise * 0.12)); pos.setZ(i, pz * (1 + noise * 0.12));
      }
    }
    paintRock(geo, h);
    const m = new THREE.Mesh(geo, mtnMat);
    const baseY = terrainHeightAt(x, z);
    m.position.set(x, baseY + h / 2, z);
    world.add(m);
    colliders.mountains.push({ x, z, r: rBot, h, baseY });
  }

  // ---- enemy air-defence layout around the target compound ----
  const CR = Z.RADAR;
  jobs.push(placeModel(MODEL_URL.patriot, 12, CR.x - 210, CR.z + 70, 2.4, 7));
  jobs.push(placeModel(MODEL_URL.patriot, 12, CR.x + 185, CR.z - 55, -0.6, 7));
  jobs.push(placeModel(MODEL_URL.thaad, 14, CR.x + 230, CR.z + 30, 1.8, 8));
  jobs.push(placeModel(MODEL_URL.radartruck, 11, CR.x + 145, CR.z + 92, -2.2, 6));
  jobs.push(placeModel(MODEL_URL.radartruck, 11, CR.x - 100, CR.z - 75, 2.9, 6));
  jobs.push(placeModel(MODEL_URL.milradar, 18, CR.x - 275, CR.z - 25, 0.8, 9));
  // C-RAM close-in guns — these shoot at low-flying drones (game.js)
  const cramSites = [];
  jobs.push(placeModel(MODEL_URL.cram, 12, CR.x + 85, CR.z + 55, -2.2, 6).then(m => { if (m) cramSites.push({ x: CR.x + 85, z: CR.z + 55 }); }));
  jobs.push(placeModel(MODEL_URL.cram, 12, CR.x - 130, CR.z - 18, 1.4, 6).then(m => { if (m) cramSites.push({ x: CR.x - 130, z: CR.z - 18 }); }));
  // two HIMARS launchers on the enemy beach
  jobs.push(placeModel(MODEL_URL.himars, 10, 300, Z.SEA_END + 110, 2.8, 6));
  jobs.push(placeModel(MODEL_URL.himars, 10, -320, Z.SEA_END + 40, 3.4, 6));
  // hilltop radar posts on flat-topped hills east / west of the compound
  jobs.push(placeModel(MODEL_URL.hilltop, 120, -1750, -4780, 0.7, 0).then(m => { if (m) { addMesa(-1750, -4780, 340, 115); m.position.y += 115; } }));
  jobs.push(placeModel(MODEL_URL.hilltopRuin, 100, 2100, -5050, -1.2, 0).then(m => { if (m) { addMesa(2100, -5050, 300, 90); m.position.y += 90; } }));

  // ---- natural mountain ridges on the map edges and around the central pass ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.mtnRidge).then(gltf => {
    const ridge = gltf.scene;
    const box = new THREE.Box3().setFromObject(ridge);
    const size = box.getSize(new THREE.Vector3());
    const baseScale = 1200 / Math.max(size.x, size.z, 0.001);

    function placeRidge(x, z, ry, scaleFactor, addCollider = false) {
      const r = ridge.clone(true);
      r.scale.setScalar(baseScale * scaleFactor);
      r.rotation.y = ry;
      r.updateMatrixWorld(true);

      const localBounds = new THREE.Box3().setFromObject(r);
      const localCenter = localBounds.getCenter(new THREE.Vector3());
      const baseY = terrainHeightAt(x, z);
      r.position.set(
        x - localCenter.x,
        baseY - localBounds.min.y,
        z - localCenter.z
      );
      r.updateMatrixWorld(true);
      world.add(r);

      if (addCollider) {
        const bounds = new THREE.Box3().setFromObject(r);
        const center = bounds.getCenter(new THREE.Vector3());
        const extent = bounds.getSize(new THREE.Vector3());
        colliders.structures.push({
          x: center.x,
          z: center.z,
          hw: extent.x * 0.46,
          hd: extent.z * 0.46,
          h: bounds.max.y + 2,
        });
      }
      return r;
    }

    // Existing natural ridges at the far left/right edges are preserved.
    for (const [x, z, ry] of [
      [-2400, -900, 0.4], [2500, -1600, -2.2],
      [-2300, -2400, 1.3], [2400, -4200, 0.9],
      [-2500, -3800, 2.6], [2200, -5000, 1.8],
      [-2200, -5100, 0.2],
    ]) {
      placeRidge(x, z, ry, 1.0, false);
    }

    // Replace the artificial pointed cones in the mission corridor with
    // overlapping natural ridges, leaving a broad clear valley down the middle.
    const centralRidges = [
      [-390, -2725, 0.25, 0.34], [390, -2725, Math.PI - 0.25, 0.34],
      [-410, -2945, -0.18, 0.36], [410, -2945, Math.PI + 0.18, 0.36],
      [-390, -3165, 0.32, 0.34], [390, -3165, Math.PI - 0.32, 0.34],
    ];
    for (const [x, z, ry, scaleFactor] of centralRidges) {
      placeRidge(x, z, ry, scaleFactor, true);
    }

    window.__ridgeLoaded = true;
    window.__centralRidgeCount = centralRidges.length;
  }).catch(e => console.warn('ridge model failed:', e)));

  // ---- low-poly city replaces procedural buildings ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.city).then(gltf => {
    const city = gltf.scene;
    const box = new THREE.Box3().setFromObject(city);
    const size = box.getSize(new THREE.Vector3());
    city.scale.set(1100 / Math.max(size.x, 1), 150 / Math.max(size.y, 1), 1250 / Math.max(size.z, 1));
    const box2 = new THREE.Box3().setFromObject(city);
    const center = box2.getCenter(new THREE.Vector3());
    city.position.set(-center.x, -box2.min.y, (Z.CITY_START + Z.CITY_END) / 2 - center.z);
    world.add(city);
    // remove procedural buildings + tower
    for (const o of world.children.filter(o => o.userData.isProcBuilding)) world.remove(o);
    // rebuild building colliders from the city voxel grid —
    // bounds taken from the REAL placed model so every visible building is solid
    city.updateMatrixWorld(true);
    const boxW = new THREE.Box3().setFromObject(city);
    const CELL = 40;
    const x0 = boxW.min.x, zTop = boxW.max.z;
    const nx = Math.ceil((boxW.max.x - boxW.min.x) / CELL), nz = Math.ceil((boxW.max.z - boxW.min.z) / CELL);
    const heights = new Float32Array(nx * nz);
    const tri = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    city.traverse(o => {
      if (!o.isMesh || !o.geometry.attributes.position) return;
      const pos = o.geometry.attributes.position;
      const idx = o.geometry.index;
      const n = idx ? idx.count : pos.count;
      for (let i = 0; i < n; i += 3) {
        const a = idx ? idx.getX(i) : i, b = idx ? idx.getX(i + 1) : i + 1, c = idx ? idx.getX(i + 2) : i + 2;
        tri[0].fromBufferAttribute(pos, a).applyMatrix4(o.matrixWorld);
        tri[1].fromBufferAttribute(pos, b).applyMatrix4(o.matrixWorld);
        tri[2].fromBufferAttribute(pos, c).applyMatrix4(o.matrixWorld);
        let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, maxy = -1e9;
        for (const t of tri) {
          minx = Math.min(minx, t.x); maxx = Math.max(maxx, t.x);
          minz = Math.min(minz, t.z); maxz = Math.max(maxz, t.z);
          maxy = Math.max(maxy, t.y);
        }
        const ix0 = Math.max(0, Math.floor((minx - x0) / CELL)), ix1 = Math.min(nx - 1, Math.floor((maxx - x0) / CELL));
        const iz0 = Math.max(0, Math.floor((zTop - maxz) / CELL)), iz1 = Math.min(nz - 1, Math.floor((zTop - minz) / CELL));
        for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
          const k = iz * nx + ix;
          if (maxy > heights[k]) heights[k] = maxy;
        }
      }
    });
    const collidersOut = [];
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const h = heights[iz * nx + ix];
      if (h < 8) continue;
      const cx = x0 + ix * CELL + CELL / 2;
      const cz = zTop - iz * CELL - CELL / 2;
      collidersOut.push({ x: cx, z: cz, hw: CELL / 2, hd: CELL / 2, h: h + 2 });
    }
    window.__cityColliderCount = collidersOut.length;
    colliders.buildings = collidersOut;
    window.__cityLoaded = true;
  }).catch(e => console.warn('city model failed:', e)));

  // ---- destroyer replaces procedural warship ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.destroyer).then(gltf => {
    const ship = colliders.ship.ref;
    fitToBox(gltf.scene, 105);
    ship.clear();
    ship.add(gltf.scene);
    const boat = world.children.find(o => o.userData.isEscortBoat);
    if (boat) {
      const m = gltf.scene.clone(true);
      fitToBox(m, 48);
      boat.clear(); boat.add(m);
    }
    window.__shipLoaded = true;
  }).catch(e => console.warn('destroyer model failed:', e)));

  // ---- coastal radar (target) ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.radar).then(gltf => {
    const radar = colliders.radar.ref;
    const beacon = world.userData.beacon;
    fitToBox(gltf.scene, 90);
    radar.clear();
    radar.add(gltf.scene);
    const box = new THREE.Box3().setFromObject(radar);
    if (beacon) { beacon.position.set(0, box.max.y + 2, 0); radar.add(beacon); }
    colliders.radar.top = box.max.y;
    window.__radarLoaded = true;
  }).catch(e => console.warn('radar model failed:', e)));

  await Promise.all(jobs);
  // Build once after asynchronous model placement is complete. Runtime collision
  // checks then inspect only nearby cells instead of scanning the full world.
  colliders.indices = {
    buildings: buildSpatialIndex(colliders.buildings),
    structures: buildSpatialIndex(colliders.structures),
    palms: buildSpatialIndex(colliders.palms),
    mountains: buildSpatialIndex(colliders.mountains),
  };
  return { cramSites };
}
