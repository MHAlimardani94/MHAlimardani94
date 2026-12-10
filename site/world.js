// Mission world: desert + palms -> city -> mountain pass -> sea + warship -> coast radar
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MODEL_URL } from './assets.js';
import { buildSpatialIndex } from './collision.mjs';
import { terrainHeightAt, terrainRegionAt, shoreLineZ, southShoreZ, cityNorthZ, citySouthZ } from './terrain-height.mjs';
import { Sky } from './vendor/Sky.js';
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
  const size = 1024;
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
  texture.repeat.set(220, 228);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}


function createPalmTreeTemplate() {
  const tree = new THREE.Group();

  const barkCanvas = document.createElement('canvas');
  barkCanvas.width = 128;
  barkCanvas.height = 256;
  const barkCtx = barkCanvas.getContext('2d');
  const barkGrad = barkCtx.createLinearGradient(0, 0, 128, 0);
  barkGrad.addColorStop(0, '#4b3525');
  barkGrad.addColorStop(0.28, '#806044');
  barkGrad.addColorStop(0.54, '#674a31');
  barkGrad.addColorStop(0.78, '#92704d');
  barkGrad.addColorStop(1, '#4c3627');
  barkCtx.fillStyle = barkGrad;
  barkCtx.fillRect(0, 0, 128, 256);
  for (let y = 8; y < 256; y += 14) {
    barkCtx.strokeStyle = y % 28 === 8 ? 'rgba(40,25,15,.55)' : 'rgba(218,184,128,.25)';
    barkCtx.lineWidth = y % 28 === 8 ? 2 : 1;
    barkCtx.beginPath();
    barkCtx.moveTo(0, y);
    barkCtx.lineTo(128, y + Math.sin(y * 0.1) * 2);
    barkCtx.stroke();
  }
  for (let i = 0; i < 80; i++) {
    const x = (i * 37) % 128;
    const y = (i * 71) % 256;
    barkCtx.fillStyle = i % 3 ? 'rgba(25,18,12,.18)' : 'rgba(230,194,135,.18)';
    barkCtx.fillRect(x, y, 1 + (i % 3), 5 + (i % 7));
  }
  const barkTexture = new THREE.CanvasTexture(barkCanvas);
  barkTexture.wrapS = THREE.RepeatWrapping;
  barkTexture.wrapT = THREE.RepeatWrapping;
  barkTexture.repeat.set(1, 2.4);
  barkTexture.colorSpace = THREE.SRGBColorSpace;

  const trunkGeometry = new THREE.CylinderGeometry(0.15, 0.38, 9.4, 12, 18);
  const trunkPositions = trunkGeometry.attributes.position;
  for (let i = 0; i < trunkPositions.count; i++) {
    const y = trunkPositions.getY(i);
    const t = (y + 4.7) / 9.4;
    trunkPositions.setX(i, trunkPositions.getX(i) + Math.sin(t * 2.1) * 0.17);
    trunkPositions.setZ(i, trunkPositions.getZ(i) + Math.sin(t * 2.8) * 0.08);
    trunkPositions.setY(i, y + 4.7);
  }
  trunkGeometry.computeVertexNormals();
  const trunk = new THREE.Mesh(trunkGeometry, new THREE.MeshStandardMaterial({
    map: barkTexture, color: 0xffffff, roughness: 0.96, metalness: 0,
  }));
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  tree.add(trunk);

  // A single feathered canopy geometry: many long, narrow leaf blades radiate
  // from the crown instead of a solid cone that reads like a mushroom cap.
  const positions = [];
  const indices = [];
  const rows = 18;
  const columns = 3;
  const frondCount = 13;
  for (let f = 0; f < frondCount; f++) {
    const angle = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.08;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    const sideX = -dirZ;
    const sideZ = dirX;
    const shortFrond = f % 4 === 0;
    const length = shortFrond ? 3.7 : 5.7 + (f % 3) * 0.22;
    const drop = shortFrond ? 0.45 : 1.9;
    const baseY = 9.15 + (shortFrond ? 0.08 : 0);
    const baseIndex = positions.length / 3;

    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const widthWave = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.72);
      const serration = 0.86 + 0.14 * Math.sin(t * Math.PI * 34 + f * 0.7);
      const width = (shortFrond ? 0.34 : 0.52) * widthWave * serration;
      const centerX = dirX * (t * length);
      const centerZ = dirZ * (t * length);
      const centerY = baseY - drop * t * t + (shortFrond ? 0.22 * Math.sin(t * Math.PI) : 0);
      for (let c = 0; c < columns; c++) {
        const across = c - 1;
        const lift = c === 1 ? 0.07 : -0.025;
        positions.push(
          centerX + sideX * width * across,
          centerY + lift,
          centerZ + sideZ * width * across
        );
      }
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns - 1; c++) {
        const a = baseIndex + r * columns + c;
        const b = a + columns;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }

  const leafGeometry = new THREE.BufferGeometry();
  leafGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  leafGeometry.setIndex(indices);
  leafGeometry.computeVertexNormals();
  const leaves = new THREE.Mesh(leafGeometry, new THREE.MeshStandardMaterial({
    color: 0x66833c, roughness: 0.91, metalness: 0,
    side: THREE.DoubleSide,
  }));
  leaves.castShadow = true;
  leaves.receiveShadow = true;
  tree.add(leaves);
  tree.userData.height = 11.1;
  return tree;
}

const palmTreeTemplate = createPalmTreeTemplate();

function addMountainOutcrops(world) {
  const count = 280;
  const geometry = new THREE.DodecahedronGeometry(1, 1);
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98, metalness: 0 });
  const rocks = new THREE.InstancedMesh(geometry, material, count);
  rocks.name = 'Mountain rock outcrops';
  rocks.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  let seed = 0x39a71d;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const helper = new THREE.Object3D();
  const color = new THREE.Color();
  let placed = 0;
  while (placed < count) {
    const side = random() < 0.5 ? -1 : 1;
    const x = side * (190 + random() * 830);
    const z = -2670 - random() * 560;
    const h = terrainHeightAt(x, z);
    if (h < 12 || Math.abs(x) < 185) continue;
    const scale = 1.2 + random() * 5.2;
    helper.position.set(x, h + scale * 0.28, z);
    helper.rotation.set(random() * 0.5, random() * Math.PI * 2, random() * 0.4);
    helper.scale.set(scale * (0.9 + random() * 0.55), scale * (0.45 + random() * 0.45), scale * (0.75 + random() * 0.55));
    helper.updateMatrix();
    rocks.setMatrixAt(placed, helper.matrix);
    const shade = 0.62 + random() * 0.32;
    color.setRGB(shade, shade * (0.98 + random() * 0.05), shade * (0.91 + random() * 0.08));
    rocks.setColorAt(placed, color);
    placed++;
  }
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  world.add(rocks);
}

// One shared facade texture: a 7.2 m x 6.8 m tile (two floors, two window
// columns) that every building geometry repeats over its UVs. Close-ups show
// real windows and the far skyline is the exact same mesh — no GLB swap that
// changes the city between distance bands.
function createBuildingFacadeTexture() {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 256;
  const c = cv.getContext('2d');
  // neutral plaster base (per-building vertex colours tint it)
  c.fillStyle = '#c6c1b4'; c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 256, y = Math.random() * 256;
    c.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,250,0.05)' : 'rgba(70,62,52,0.06)';
    c.fillRect(x, y, 2 + Math.random() * 10, 1 + Math.random() * 3);
  }
  // two floors x two window columns per tile
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 2; col++) {
      const x0 = 20 + col * 118, y0 = 26 + row * 122;
      c.fillStyle = 'rgba(58,52,44,0.35)';
      c.fillRect(x0 - 7, y0 - 7, 92, 84);
      const glass = c.createLinearGradient(x0, y0, x0 + 78, y0 + 70);
      glass.addColorStop(0, '#6d8896');
      glass.addColorStop(0.5, '#46606e');
      glass.addColorStop(1, '#31434e');
      c.fillStyle = glass;
      c.fillRect(x0, y0, 78, 70);
      c.strokeStyle = 'rgba(226,220,208,0.9)';
      c.lineWidth = 5;
      c.strokeRect(x0 + 2.5, y0 + 2.5, 73, 65);
      c.beginPath(); c.moveTo(x0 + 39, y0); c.lineTo(x0 + 39, y0 + 70);
      c.moveTo(x0, y0 + 35); c.lineTo(x0 + 78, y0 + 35); c.stroke();
      c.fillStyle = 'rgba(240,236,226,0.85)';
      c.fillRect(x0 - 9, y0 + 72, 96, 7);
      c.fillStyle = 'rgba(40,36,30,0.28)';
      c.fillRect(x0 - 9, y0 + 79, 96, 6);
    }
  }
  // floor separation bands + grime streaks
  c.fillStyle = 'rgba(120,112,98,0.30)';
  c.fillRect(0, 112, 256, 7);
  c.fillRect(0, 236, 256, 7);
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * 256, w = 3 + Math.random() * 9, h = 30 + Math.random() * 90;
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(60,54,44,0.16)');
    g.addColorStop(1, 'rgba(60,54,44,0)');
    c.fillStyle = g;
    c.save(); c.translate(x, Math.random() * 40); c.fillRect(0, 0, w, h); c.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function addCityRoadMarkings(world) {
  const dashMatrices = [];
  const helper = new THREE.Object3D();
  const horizontalZ = [];
  for (let z = Z.CITY_START - 100; z > Z.CITY_END; z -= 220) horizontalZ.push(z);
  for (const z of horizontalZ) {
    for (let x = -520; x <= 520; x += 24) {
      helper.position.set(x, 0.37, z);
      helper.rotation.set(0, 0, 0);
      helper.scale.set(1, 1, 1);
      helper.updateMatrix();
      dashMatrices.push(helper.matrix.clone());
    }
  }
  for (let x = -500; x <= 500; x += 250) {
    for (let z = Z.CITY_START - 20; z > Z.CITY_END + 20; z -= 24) {
      helper.position.set(x, 0.37, z);
      helper.rotation.set(0, Math.PI / 2, 0);
      helper.scale.set(1, 1, 1);
      helper.updateMatrix();
      dashMatrices.push(helper.matrix.clone());
    }
  }
  const geometry = new THREE.BoxGeometry(5.2, 0.035, 0.18);
  const material = new THREE.MeshStandardMaterial({ color: 0xc6c0a9, roughness: 0.8 });
  const markings = new THREE.InstancedMesh(geometry, material, dashMatrices.length);
  markings.name = 'City road lane markings';
  dashMatrices.forEach((matrix, index) => markings.setMatrixAt(index, matrix));
  markings.instanceMatrix.needsUpdate = true;
  markings.receiveShadow = true;
  world.add(markings);
}

const TERRAIN_TEXTURES = {
  sand: {
    color: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/park_sand/park_sand_diff_1k.jpg',
    normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/park_sand/park_sand_nor_gl_1k.jpg',
    roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/park_sand/park_sand_rough_1k.jpg',
  },
  rock: {
    color: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rocky_trail/rocky_trail_diff_1k.jpg',
    normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rocky_trail/rocky_trail_nor_gl_1k.jpg',
    roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rocky_trail/rocky_trail_rough_1k.jpg',
  },
};
function createTerrainMaterials() {
  const loader = new THREE.TextureLoader().setCrossOrigin('anonymous');
  const load = (url, srgb = false) => {
    const texture = loader.load(url, undefined, undefined, error => {
      console.warn('Terrain texture failed; procedural vertex-colour fallback remains active:', url, error);
    });
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  };
  const ground = set => new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: load(set.color, true),
    normalMap: load(set.normal),
    roughnessMap: load(set.roughness),
    normalScale: new THREE.Vector2(0.72, 0.72),
    vertexColors: true, roughness: 0.98, metalness: 0,
  });
  return [
    ground(TERRAIN_TEXTURES.sand),
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.96, metalness: 0.02 }),
    ground(TERRAIN_TEXTURES.rock),
    new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.8, metalness: 0.04 }),
    ground(TERRAIN_TEXTURES.sand),
  ];
}
const terrainMaterials = createTerrainMaterials();
function terrainMaterialIndex(region) {
  if (region === 'city') return 1;
  if (region === 'mountain') return 2;
  if (region === 'sea') return 3;
  if (region === 'coast') return 4;
  return 0;
}
function createTerrainTile(centerX, centerZ, width, depth, sx, sz) {
  const cols = sx + 1, count = cols * (sz + 1);
  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const indices = new Uint32Array(sx * sz * 6);
  const heights = new Float32Array(count);
  let p = 0, uv = 0;
  for (let iz = 0; iz <= sz; iz++) {
    const localZ = -depth / 2 + (iz / sz) * depth, worldZ = centerZ + localZ;
    for (let ix = 0; ix <= sx; ix++) {
      const localX = -width / 2 + (ix / sx) * width, worldX = centerX + localX;
      const i = iz * cols + ix, y = terrainHeightAt(worldX, worldZ);
      positions[p++] = localX; positions[p++] = y; positions[p++] = localZ;
      heights[i] = y; uvs[uv++] = worldX / 38; uvs[uv++] = worldZ / 38;
    }
  }
  let k = 0;
  for (let iz = 0; iz < sz; iz++) for (let ix = 0; ix < sx; ix++) {
    const a = iz * cols + ix, b = a + 1, c = a + cols, d = c + 1;
    indices[k++] = a; indices[k++] = c; indices[k++] = b;
    indices[k++] = b; indices[k++] = c; indices[k++] = d;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  const colors = new Float32Array(count * 3);
  const sand = new THREE.Color(0xd4bc8f), gravel = new THREE.Color(0xa8987a);
  const rock = new THREE.Color(0x716b60), rockLight = new THREE.Color(0xa59a83);
  const coast = new THREE.Color(0xdac99f), asphalt = new THREE.Color(0x79786f);
  const waterBed = new THREE.Color(0x4c6972), deepSea = new THREE.Color(0x2b4a5c);
  const deepRock = new THREE.Color(0x5c554b);
  const sunRock = new THREE.Color(0xa89b83), normal = geometry.attributes.normal;
  const smooth01 = value => { const t = THREE.MathUtils.clamp(value,0,1); return t*t*(3-2*t); };
  const wetSand = coast.clone().lerp(sand, 0.45);
  for (let i = 0; i < count; i++) {
    const x = centerX + positions[i*3], z = centerZ + positions[i*3+2], h = heights[i];
    const region = terrainRegionAt(x,z);
    const variation = 0.94 + 0.055*(0.5+0.5*Math.sin(x*0.0127+Math.sin(z*0.006)*2.4)*Math.cos(z*0.0113-x*0.004));
    const slope = 1-Math.max(0,Math.min(1,normal.getY(i)));
    let color;
    if (region === 'sea') {
      // depth-graded seabed: lighter shallows near the beach, darker open water
      color = waterBed.clone().lerp(deepSea, smooth01((-h - 0.4) / 6.5));
    } else if (region === 'city') color = asphalt.clone();
    else if (region === 'mountain') {
      const strata = 0.5+0.5*Math.sin(h*0.095+x*0.003+z*0.004);
      color = deepRock.clone().lerp(rock,0.28+strata*0.22);
      color.lerp(rockLight,Math.max(0,Math.min(0.68,slope*1.18+h/240)));
      color.lerp(sunRock,Math.min(0.28,Math.max(0,h-110)/280));
    } else if (region === 'coast') color = coast.clone().lerp(rock,Math.min(0.42,slope*0.8));
    else {
      const patch = 0.5+0.5*Math.sin(x*0.0048+z*0.0071)*Math.cos(z*0.0039-x*0.0021);
      color = sand.clone().lerp(gravel,0.12+patch*0.18);
      color.lerp(rock,Math.min(0.22,slope*0.7));
    }
    // city fringe: asphalt blends out over ~140 m along the same wavy boundary
    if (region !== 'city' && region !== 'sea') {
      const cN = cityNorthZ(x), cS = citySouthZ(x);
      const cityT = (1 - smooth01((z - (cN - 140)) / 155)) * smooth01((z - (cS - 140)) / 155);
      color.lerp(asphalt, cityT * 0.85);
    }
    // wet-sand band hugging every wavy waterline (both shores), easing out
    // over ~3 m of height so the beach fades into the terrain without a line
    if (region !== 'city' && region !== 'sea' && h < 3.4 && h > 0.3) {
      color.lerp(wetSand, (1 - smooth01((h - 0.5) / 2.9)) * 0.9);
    }
    color.multiplyScalar(variation);
    colors[i*3]=color.r; colors[i*3+1]=color.g; colors[i*3+2]=color.b;
  }
  geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
  geometry.computeBoundingSphere();
  let active=-1, groupStart=0;
  for (let iz=0;iz<sz;iz++) {
    const rowZ=centerZ-depth/2+((iz+0.5)/sz)*depth;
    const rowRegion=terrainRegionAt(centerX,rowZ);
    const rowHeight=terrainHeightAt(centerX,rowZ);
    // beach strips at the wavy waterline read as sand even in mountain rows
    const material=(rowRegion==='mountain'&&rowHeight<2.6)?4:terrainMaterialIndex(rowRegion);
    if (material!==active) {
      if (active>=0) geometry.addGroup(groupStart,iz*sx*6-groupStart,active);
      active=material; groupStart=iz*sx*6;
    }
  }
  if (active>=0) geometry.addGroup(groupStart,indices.length-groupStart,active);
  return geometry;
}
function createMissionTerrain() {
  const terrain = new THREE.Group();
  terrain.name = 'Mission Terrain — distance-based LOD';
  const tileWidth=(Z.MAP_XHALF*2)/2, tileDepth=(Z.MAP_ZMAX-Z.MAP_ZMIN)/4;
  const levels=[{segments:72,distance:0},{segments:36,distance:1700},{segments:16,distance:3400}];
  for (let tz=0;tz<4;tz++) for (let tx=0;tx<2;tx++) {
    const centerX=-Z.MAP_XHALF+(tx+0.5)*tileWidth, centerZ=Z.MAP_ZMIN+(tz+0.5)*tileDepth;
    const lod=new THREE.LOD();
    lod.name=`Terrain LOD tile ${tx}-${tz}`;
    lod.position.set(centerX,0,centerZ); lod.userData.isMissionTerrain=true;
    levels.forEach((level, levelIndex) => {
      const geometry=createTerrainTile(centerX,centerZ,tileWidth,tileDepth,level.segments,level.segments);
      const mesh=new THREE.Mesh(geometry,terrainMaterials);
      mesh.name=`Terrain tile ${tx}-${tz} LOD${levelIndex} (${level.segments}x${level.segments})`;
      mesh.userData={tileX:tx,tileZ:tz,lodLevel:levelIndex,segments:level.segments};
      mesh.receiveShadow=true; mesh.frustumCulled=true;
      lod.addLevel(mesh,level.distance);
    });
    terrain.add(lod);
  }
  return terrain;
}
function createAtmosphericEnvironment(scene) {
  const sky=new Sky();
  sky.name='Atmospheric sky — Rayleigh and Mie scattering';
  // Must stay inside the camera far plane (9000) or the sky box is clipped
  // away entirely and only the flat background colour remains.
  sky.scale.setScalar(8200);
  const uniforms=sky.material.uniforms;
  // The Sky shader runs through ACES via <tonemapping_fragment>, which pushes
  // its bright HDR blue to a washed pastel white. Opt the sky out of tone
  // mapping so the raw Rayleigh blue survives (everything else keeps ACES).
  sky.material.toneMapped=false;
  // The raw Rayleigh radiance near the horizon exceeds 1.0 by far and clips
  // to white on screen. Scale the sky output down so the band the flight
  // camera actually sees (0-25° elevation) lands in display range as blue.
  sky.material.fragmentShader = 'uniform float skyGain;\n' +
    sky.material.fragmentShader.replace(
      'gl_FragColor = vec4( retColor, 1.0 );',
      // gain + blue grade: deepen saturation so the low-elevation band the
      // flight camera actually sees reads as sky blue, not slate gray
      'retColor = pow(retColor * skyGain, vec3(1.25, 1.08, 0.92)) * vec3(0.85, 0.95, 1.25);' +
      'gl_FragColor = vec4( retColor, 1.0 );'
    );
  sky.material.uniforms.skyGain = { value: 0.42 };
  sky.material.needsUpdate = true;
  uniforms.turbidity.value=1.2; uniforms.rayleigh.value=6.0;
  uniforms.mieCoefficient.value=0.003; uniforms.mieDirectionalG.value=0.8;
  // lowish sun (~28°) behind the launch site: the anti-solar sky the player
  // flies into stays rich blue instead of a washed white haze band
  uniforms.sunPosition.value.copy(new THREE.Vector3(0.45,0.35,0.5).normalize());
  scene.add(sky);
  // GLSL1 shader (varying/gl_FragColor) — proven to compile on every driver
  // this game ships to; three.js still accepts it on its WebGL2 context.
  const cloudMaterial=new THREE.ShaderMaterial({
    uniforms:{cloudBase:{value:520.0},cloudThickness:{value:420.0},cloudDensity:{value:0.58}},
    vertexShader:`
      varying vec3 vWorldPosition;
      void main(){ vec4 wp=modelMatrix*vec4(position,1.0); vWorldPosition=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }
    `,
    fragmentShader:`
      varying vec3 vWorldPosition;
      uniform float cloudBase; uniform float cloudThickness; uniform float cloudDensity;
      float hash31(vec3 p){p=fract(p*0.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
      float noise3(vec3 p){
        vec3 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(
          mix(mix(hash31(i),hash31(i+vec3(1.,0.,0.)),f.x),mix(hash31(i+vec3(0.,1.,0.)),hash31(i+vec3(1.,1.,0.)),f.x),f.y),
          mix(mix(hash31(i+vec3(0.,0.,1.)),hash31(i+vec3(1.,0.,1.)),f.x),mix(hash31(i+vec3(0.,1.,1.)),hash31(i+vec3(1.,1.,1.)),f.x),f.y),f.z);
      }
      float fbm(vec3 p){float v=0.,a=0.5;for(int i=0;i<3;i++){v+=noise3(p)*a;p*=2.03;a*=0.5;}return v;}
      void main(){
        vec3 ray=normalize(vWorldPosition-cameraPosition);
        float rayLength=length(vWorldPosition-cameraPosition),stepLength=rayLength/18.0;
        float transmittance=1.0;vec3 accumulated=vec3(0.0);
        for(int i=0;i<18;i++){
          vec3 point=cameraPosition+ray*((float(i)+0.5)*stepLength);
          float h=(point.y-cloudBase)/cloudThickness;
          if(h>0.0&&h<1.0){
            vec3 q=point*0.0021;
            float broad=fbm(q),detail=fbm(q*2.7+vec3(13.,4.,7.));
            float vertical=smoothstep(0.,0.18,h)*(1.-smoothstep(0.68,1.,h));
            float density=smoothstep(0.55,0.78,broad+detail*0.18)*vertical*cloudDensity;
            float sampleAlpha=density*0.105;
            vec3 lit=mix(vec3(0.62,0.68,0.73),vec3(0.97,0.985,1.0),clamp(h+0.25,0.,1.));
            accumulated+=lit*sampleAlpha*transmittance;
            transmittance*=1.-sampleAlpha;
          }
        }
        float alpha=1.-transmittance;if(alpha<0.012)discard;
        gl_FragColor=vec4(accumulated/max(alpha,0.001),alpha*0.5);
      }
    `,
    side:THREE.BackSide,transparent:true,depthWrite:false,depthTest:true,
  });
  const volume=new THREE.Mesh(new THREE.SphereGeometry(4400,40,28),cloudMaterial);
  volume.name='Volumetric cloud layer — ray marching';
  volume.position.set(0,0,(Z.MAP_ZMIN+Z.MAP_ZMAX)/2);
  volume.renderOrder=8;volume.frustumCulled=false;scene.add(volume);
  window.__skyLoaded=true;window.__volumetricCloudsReady=true;
}
function addTerrainStones(world) {
  const count = 1250;
  const geometry = new THREE.IcosahedronGeometry(1, 1);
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
    // warm sand-rock tone instead of chalky white specks
    color.setRGB(shade * 0.88, shade * 0.76, shade * 0.56);
    stones.setColorAt(placed, color);
    placed++;
  }
  stones.instanceMatrix.needsUpdate = true;
  if (stones.instanceColor) stones.instanceColor.needsUpdate = true;
  stones.castShadow = true;
  stones.receiveShadow = true;
  world.add(stones);
}

export function buildWorld(scene) {
  const colliders = { palms: [], buildings: [], structures: [], mountains: [], ship: null, radar: null, indices: null };
  const world = new THREE.Group();
  scene.add(world);

  // ---------------- lights & sky ----------------
  scene.background = new THREE.Color(0x9ec4e8);
  scene.fog = new THREE.Fog(0xa9c6e4, 700, 4200);
  createAtmosphericEnvironment(scene);

  const hemi = new THREE.HemisphereLight(0xbfd8f2, 0x8a7a55, 1.12);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d9, 2.6);
  sun.position.set(560, 460, 620); // low sun behind-right: long shadows, blue
  // sky ahead, and the city faces we fly towards stay softly lit
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 5600;
  sun.shadow.camera.left = -2700;
  sun.shadow.camera.right = 2700;
  sun.shadow.camera.top = 2800;
  sun.shadow.camera.bottom = -2800;
  sun.shadow.bias = -0.00012;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 3;
  scene.add(sun);

  // ---------------- continuous procedural mission terrain ----------------
  const ground = createMissionTerrain();
  world.add(ground);
  ground.receiveShadow = true;
  addTerrainStones(world);
  addMountainOutcrops(world);

  // The city ground is painted into the terrain itself (asphalt vertex colours
  // with wavy blended edges), so there is no hard pad seam at the city/desert
  // boundary. Roads and lane markings stay as thin overlays.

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
  addCityRoadMarkings(world);

  // sea — extended well past both wavy shorelines so the plane edges always
  // hide under the terrain shelf; the visible waterline is the intersection
  // of the water plane with the terrain height field.
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(Z.MAP_XHALF * 2, 1660),
    new THREE.MeshStandardMaterial({ color: 0x1d5e8f, roughness: 0.24, metalness: 0.16 })
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.set(0, 0.4, -3900);
  world.add(sea);

  // Foam strips that follow the wavy shorelines: thin white bands built by
  // sampling where the terrain crosses the water plane, so they hug the beach
  // instead of a straight line.
  const foamMat = new THREE.MeshBasicMaterial({ color: 0xeef6f7, transparent: true, opacity: 0.36, depthWrite: false, side: THREE.DoubleSide });
  function buildFoamStrip(findWaterline) {
    const verts = [];
    const idx = [];
    let row = 0;
    for (let fx = -Z.MAP_XHALF; fx <= Z.MAP_XHALF; fx += 36) {
      const wl = findWaterline(fx);
      verts.push(fx, 0.45, wl[0], fx, 0.45, wl[1]);
      if (row > 0) {
        const a = (row - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      row++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setIndex(idx);
    return g;
  }
  const waterlineNorth = fx => {
    // terrain rises northward: land side is z > waterline
    let lo = shoreLineZ(fx) - 420, hi = shoreLineZ(fx) + 80;
    for (let it = 0; it < 14; it++) {
      const mid = (lo + hi) / 2;
      if (terrainHeightAt(fx, mid) > 0.42) hi = mid; else lo = mid;
    }
    const wl = (lo + hi) / 2;
    return [wl - 30, wl + 2];
  };
  const waterlineSouth = fx => {
    // terrain rises southward: land side is z < waterline
    let lo = southShoreZ(fx) - 80, hi = southShoreZ(fx) + 420;
    for (let it = 0; it < 14; it++) {
      const mid = (lo + hi) / 2;
      if (terrainHeightAt(fx, mid) > 0.42) lo = mid; else hi = mid;
    }
    const wl = (lo + hi) / 2;
    return [wl - 2, wl + 30];
  };
  const foamN = new THREE.Mesh(buildFoamStrip(waterlineNorth), foamMat);
  foamN.name = 'Shoreline foam strip north'; foamN.renderOrder = 2; world.add(foamN);
  const foamS = new THREE.Mesh(buildFoamStrip(waterlineSouth), foamMat);
  foamS.name = 'Shoreline foam strip south'; foamS.renderOrder = 2; world.add(foamS);

  // The beach is part of the continuous terrain mesh; no flat overlay is used.

  // sea shimmer lines
  const shimmerMat = new THREE.MeshBasicMaterial({ color: 0x74b7dd, transparent: true, opacity: 0.5 });
  for (let i = 0; i < 24; i++) {
    const w = 60 + Math.random() * 160;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(w, 3 + Math.random() * 5), shimmerMat);
    line.rotation.x = -Math.PI / 2;
    line.position.set((Math.random() - 0.5) * 2400, 0.5, -4540 + Math.random() * 1400);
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
  // cumulus clusters placed OFF the flight corridor, so the sky straight
  // ahead stays blue while soft puffs fill the flanks. Puffs stay small
  // (200-360 m) so a cluster reads as one distinct cloud, never a white sheet.
  const cloudClusters = [
    [-1800, -700], [2150, -2100], [-2500, -3350], [1750, -4100],
  ];
  for (const [ccx, ccz] of cloudClusters) {
    for (let p = 0; p < 3; p++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: cloudTex, transparent: true, opacity: 0.3 + Math.random() * 0.25,
        depthWrite: false, fog: false,
      }));
      const s = 200 + Math.random() * 160;
      sp.scale.set(s, s * (0.42 + Math.random() * 0.16), 1);
      sp.position.set(
        ccx + (Math.random() - 0.5) * 900,
        800 + Math.random() * 380,
        ccz + (Math.random() - 0.5) * 900
      );
      world.add(sp);
    }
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
  launcher.scale.setScalar(0.65); // real TEL truck: ~13 m long, not 20 m
  world.add(launcher);

  // ---------------- palms (desert camouflage) ----------------
  function addPalm(x, z, s = 1) {
    const p = new THREE.Group();
    p.userData.isPalm = true;
    p.userData.palmScale = s;
    const tree = palmTreeTemplate.clone(true);
    p.add(tree);
    const baseY = terrainHeightAt(x, z);
    const actualScale = s * (0.88 + Math.random() * 0.26);
    p.position.set(x, baseY, z);
    p.scale.setScalar(actualScale);
    p.rotation.y = Math.random() * Math.PI * 2;
    p.rotation.z = (Math.random() - 0.5) * 0.045;
    world.add(p);
    colliders.palms.push({ x, z, r: 4.8 * actualScale, h: baseY + 11.1 * actualScale });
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
  // oasis near desert edge — soft radial edge instead of a hard green disc
  const oasisTex = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const c = cv.getContext('2d');
    const g = c.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, 'rgba(47,122,79,0.95)');
    g.addColorStop(0.62, 'rgba(58,118,74,0.75)');
    g.addColorStop(1, 'rgba(94,120,64,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(cv);
  })();
  oasisTex.colorSpace = THREE.SRGBColorSpace;
  const oasis = new THREE.Mesh(new THREE.CircleGeometry(110, 24), new THREE.MeshLambertMaterial({ map: oasisTex, transparent: true, depthWrite: false }));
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

  // ---------------- city buildings (shared facade texture) ----------------
  // The procedural city below is the single source of truth: the same
  // textured buildings show far (skyline) and near (windows), so there is no
  // GLB swap that changes the city between distance bands.
  const bColors = [0xb8b2a6, 0xa8a094, 0xc4b8a0, 0x8f9196, 0x9aa3a8, 0xb0a184];
  const facadeTexture = createBuildingFacadeTexture();
  const facadeMaterial = new THREE.MeshLambertMaterial({ map: facadeTexture, vertexColors: true });
  const roofMaterial = new THREE.MeshLambertMaterial({ color: 0x9a938a, vertexColors: true });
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
      const geo = new THREE.BoxGeometry(w, h, d);
      // repeat the 7.2 m x 6.8 m facade tile across each side; roofs stay plain
      const uv = geo.attributes.uv;
      const faceRepeat = [
        [d / 7.2, h / 6.8], [d / 7.2, h / 6.8],
        [0.25, 0.25], [0.25, 0.25],
        [w / 7.2, h / 6.8], [w / 7.2, h / 6.8],
      ];
      for (let f = 0; f < 6; f++) {
        for (let v = 0; v < 4; v++) {
          const i = f * 4 + v;
          uv.setXY(i, uv.getX(i) * faceRepeat[f][0], uv.getY(i) * faceRepeat[f][1]);
        }
      }
      // per-building tint via a shared vertex-colour attribute
      const tint = new THREE.Color(bColors[Math.floor(Math.random() * bColors.length)]);
      tint.multiplyScalar(0.9 + Math.random() * 0.18);
      const tintArray = new Float32Array(24 * 3);
      for (let v = 0; v < 24; v++) { tintArray[v * 3] = tint.r; tintArray[v * 3 + 1] = tint.g; tintArray[v * 3 + 2] = tint.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(tintArray, 3));
      const b = new THREE.Mesh(geo, [facadeMaterial, facadeMaterial, roofMaterial, roofMaterial, facadeMaterial, facadeMaterial]);
      b.position.set(bx + (Math.random() - 0.5) * 30, h / 2, bz + (Math.random() - 0.5) * 40);
      b.userData.isProcBuilding = true;
      b.castShadow = true; b.receiveShadow = true;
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
    const sz = Z.CITY_START - 80 - Math.random() * (Z.CITY_START - Z.CITY_END - 160);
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
  const basePed = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.8, 2.8, 18), greyMat);
  basePed.position.y = 1.4; radar.add(basePed);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.9, 4.8, 16), whiteMat);
  column.position.y = 5.2; radar.add(column);
  // Parabolic dish sized as a compact coastal tracking antenna.
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(6.2, 28, 18, 0, Math.PI * 2, 0, Math.PI / 3.1),
    new THREE.MeshLambertMaterial({ color: 0xf5f5f0, side: THREE.DoubleSide })
  );
  dish.rotation.x = Math.PI / 2.6;
  dish.position.set(0, 10.4, 0);
  radar.add(dish);
  // Feed support and small receiver horn.
  for (const a of [0, 2.1, 4.2]) {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 3.8, 8), greyMat);
    strut.position.set(Math.sin(a) * 2.0, 10.3, -Math.cos(a) * 2.0 - 1.2);
    strut.lookAt(0, 13.2, -4.5); radar.add(strut);
  }
  const horn = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.4, 10), greyMat);
  horn.position.set(0, 11.2, -4.1); horn.rotation.x = Math.PI / 2.2; radar.add(horn);
  // Compact equipment shelters and perimeter fence.
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 4), whiteMat);
  b1.position.set(-8, 1.5, 6); radar.add(b1);
  const b2 = b1.clone(); b2.position.set(8, 1.5, -5); radar.add(b2);
  const fence = new THREE.Mesh(new THREE.BoxGeometry(25, 1.6, 0.28), new THREE.MeshLambertMaterial({ color: 0x777770, transparent: true, opacity: 0.5 }));
  fence.position.set(0, 0.8, 9.5); radar.add(fence);
  radar.position.copy(Z.RADAR);
  radar.position.y = terrainHeightAt(Z.RADAR.x, Z.RADAR.z);
  world.add(radar);
  colliders.radar = { x: Z.RADAR.x, z: Z.RADAR.z, r: 8.5, top: radar.position.y + 15, ref: radar };

  // rotating radar beacon on top
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4030 }));
  beacon.position.set(0, 16, 0); radar.add(beacon);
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
export async function enhanceWorld(world, colliders, launcher, zone = 'initial') {
  const jobs = [];
  const cramSites = [];
  if (zone === 'initial') {
    // Ground, palms, sky and launch truck are already procedural and ready.
    window.__desertLoaded=true; window.__palmLoaded=true;
    window.__truckLoaded=true; window.__skyLoaded=true;
  }

  // Sky, terrain, palms and launcher are generated procedurally in buildWorld().
  window.__desertLoaded=true; window.__palmLoaded=true;


  if (zone === 'coast') {
  // ---- Ericsson military control terminal at the radar compound ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.terminal).then(gltf => {
    const term = gltf.scene;
    const box = new THREE.Box3().setFromObject(term);
    const size = box.getSize(new THREE.Vector3());
    const s = 2.2 / Math.max(size.x, size.z, 0.001);
    term.scale.setScalar(s);
    const b2 = new THREE.Box3().setFromObject(term);
    term.position.set(Z.RADAR.x - 70, terrainHeightAt(Z.RADAR.x - 70, Z.RADAR.z + 40) - b2.min.y, Z.RADAR.z + 40);
    term.rotation.y = 0.7;
    world.add(term);
    window.__terminalLoaded = true;
  }).catch(e => console.warn('terminal model failed:', e)));


  }

  // ---- model placement helper: fit to real-world size, sit on ground, add a solid collider ----
  function placeModel(url, targetSize, x, z, ry, colliderR, yBase = 0, targetDims = null) {
    return gltfLoader.loadAsync(url).then(gltf => {
      const m = gltf.scene;
      if (targetDims) {
        const original = new THREE.Box3().setFromObject(m);
        const dimensions = original.getSize(new THREE.Vector3());
        m.scale.set(
          targetDims.x / Math.max(dimensions.x, 0.001),
          targetDims.y / Math.max(dimensions.y, 0.001),
          targetDims.z / Math.max(dimensions.z, 0.001)
        );
      } else {
        fitToBox(m, targetSize);
      }
      m.rotation.y = ry;
      m.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(m);
      const c = b2.getCenter(new THREE.Vector3());
      const baseY = terrainHeightAt(x, z) + yBase;
      m.position.set(x - c.x, baseY - b2.min.y, z - c.z);
      m.traverse(object => {
        if (object.isMesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      world.add(m);
      if (colliderR) {
        const hw = Math.max((b2.max.x - b2.min.x) / 2, colliderR);
        const hd = Math.max((b2.max.z - b2.min.z) / 2, colliderR);
        colliders.structures.push({ x, z, hw, hd, h: baseY + b2.max.y - b2.min.y + 1 });
      }
      return m;
    }).catch(e => console.warn(url + ' failed:', e));
  }

  // Radar outpost hills are part of terrainHeightAt(), not separate meshes.

  if (zone === 'coast') {
  // ---- enemy air-defence layout around the target compound ----
  const CR = Z.RADAR;
  // Equipment is placed using metric-sized envelopes rather than one arbitrary
  // scale value for every asset. The destroyer is ~155 m long; the radar site
  // and its vehicles are deliberately much smaller than the ship.
  jobs.push(placeModel(MODEL_URL.patriot, 13.5, CR.x - 210, CR.z + 70, 2.4, 7));
  jobs.push(placeModel(MODEL_URL.patriot, 13.5, CR.x + 185, CR.z - 55, -0.6, 7));
  jobs.push(placeModel(MODEL_URL.thaad, 11.5, CR.x + 230, CR.z + 30, 1.8, 6, 0, { x: 3.6, y: 4.8, z: 11.5 }));
  jobs.push(placeModel(MODEL_URL.radartruck, 11.5, CR.x + 145, CR.z + 92, -2.2, 6, 0, { x: 4.2, y: 4.8, z: 14 }));
  jobs.push(placeModel(MODEL_URL.radartruck, 11.5, CR.x - 100, CR.z - 75, 2.9, 6, 0, { x: 4.2, y: 4.8, z: 14 }));
  jobs.push(placeModel(MODEL_URL.milradar, 5.0, CR.x - 275, CR.z - 25, 0.8, 3.0));
  jobs.push(placeModel(MODEL_URL.cram, 7.5, CR.x + 85, CR.z + 55, -2.2, 4.5, 0, { x: 7.5, y: 8.5, z: 7.5 }).then(m => { if (m) cramSites.push({ x: CR.x + 85, z: CR.z + 55 }); }));
  jobs.push(placeModel(MODEL_URL.cram, 7.5, CR.x - 130, CR.z - 18, 1.4, 4.5, 0, { x: 7.5, y: 8.5, z: 7.5 }).then(m => { if (m) cramSites.push({ x: CR.x - 130, z: CR.z - 18 }); }));
  jobs.push(placeModel(MODEL_URL.himars, 10.5, 300, Z.SEA_END + 110, 2.8, 5));
  jobs.push(placeModel(MODEL_URL.himars, 10.5, -320, Z.SEA_END + 40, 3.4, 5));
  jobs.push(placeModel(MODEL_URL.hilltop, 42, -1750, -4780, 0.7, 0));
  jobs.push(placeModel(MODEL_URL.hilltopRuin, 36, 2100, -5050, -1.2, 0));


  }

  // Central mountains are generated by the continuous terrain height field.
  // No separate GLB terrain slabs are placed here, so no hard texture seam remains.

  if (zone === 'city') {
  // The procedural facade city built in buildWorld() is the only city: the
  // same buildings show far and near. The old low-poly city GLB — which used
  // to swap in a different, shorter town when the player approached — is gone
  // for good. Building colliders were generated from those same meshes.
  window.__cityLoaded = true;
  window.__cityColliderCount = colliders.buildings.length;
  }

  if (zone === 'sea') {
  // ---- destroyer replaces procedural warship ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.destroyer).then(gltf => {
    const ship = colliders.ship.ref;
    const model = gltf.scene;
    fitToBox(model, 155);
    let bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.set(-center.x, -bounds.min.y, -center.z);
    ship.clear();
    ship.add(model);
    model.traverse(object => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    ship.position.y = 0.4;
    ship.updateMatrixWorld(true);
    bounds = new THREE.Box3().setFromObject(ship);
    const dimensions = bounds.getSize(new THREE.Vector3());
    colliders.ship = {
      x: ship.position.x,
      z: ship.position.z,
      hw: dimensions.x * 0.48,
      hd: dimensions.z * 0.48,
      h: bounds.max.y + 2,
      ref: ship,
    };

    const boat = world.children.find(o => o.userData.isEscortBoat);
    if (boat) {
      const escort = model.clone(true);
      fitToBox(escort, 48);
      const escortBounds = new THREE.Box3().setFromObject(escort);
      const escortCenter = escortBounds.getCenter(new THREE.Vector3());
      escort.position.set(-escortCenter.x, -escortBounds.min.y, -escortCenter.z);
      boat.clear();
      boat.add(escort);
      escort.traverse(object => {
        if (object.isMesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      boat.position.y = 0.4;
    }
    window.__shipLoaded = true;
    window.__shipDimensions = [dimensions.x, dimensions.y, dimensions.z];
  }).catch(e => console.warn('destroyer model failed:', e)));


  }

  if (zone === 'coast') {
  // ---- coastal radar (target) ----
  jobs.push(gltfLoader.loadAsync(MODEL_URL.radar).then(gltf => {
    const radar = colliders.radar.ref;
    const beacon = world.userData.beacon;
    const model = gltf.scene;
    const sourceBounds = new THREE.Box3().setFromObject(model);
    const sourceSize = sourceBounds.getSize(new THREE.Vector3());
    model.scale.setScalar(13.5 / Math.max(sourceSize.x, sourceSize.y, sourceSize.z, 0.001));
    const localBounds = new THREE.Box3().setFromObject(model);
    const center = localBounds.getCenter(new THREE.Vector3());
    model.position.set(-center.x, -localBounds.min.y, -center.z);
    radar.clear();
    radar.add(model);
    model.traverse(object => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    radar.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(radar);
    const dimensions = bounds.getSize(new THREE.Vector3());
    if (beacon) {
      beacon.position.set(0, dimensions.y + 1.8, 0);
      radar.add(beacon);
    }
    colliders.radar.r = Math.max(dimensions.x, dimensions.z) * 0.58 + 2;
    colliders.radar.top = bounds.max.y + 1.8;
    window.__radarLoaded = true;
    window.__radarDimensions = [dimensions.x, dimensions.y, dimensions.z];
  }).catch(e => console.warn('radar model failed:', e)));


  }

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


// Request a mission zone only when the aircraft is approaching it.
export async function loadMissionZone(world, colliders, launcher, zone) {
  if (!['city','sea','coast'].includes(zone)) throw new Error('Unknown mission zone: '+zone);
  return enhanceWorld(world,colliders,launcher,zone);
}
