// Deterministic lightweight terrain field shared by rendering and collision.
// Coordinates use the mission's world-space X/Z map. City streets stay level,
// the sea bed stays below the water plane, and land regions blend smoothly.
const clamp01 = value => Math.max(0, Math.min(1, value));
const lerp = (a, b, t) => a + (b - a) * t;

function smoothstep(a, b, value) {
  const t = clamp01((value - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function hash2(x, z) {
  const n = Math.sin(x * 127.1 + z * 311.7 + 19.19) * 43758.5453123;
  return (n - Math.floor(n)) * 2 - 1;
}

function valueNoise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = lerp(hash2(ix, iz), hash2(ix + 1, iz), u);
  const b = lerp(hash2(ix, iz + 1), hash2(ix + 1, iz + 1), u);
  return lerp(a, b, v);
}

function fbm(x, z, octaves = 4) {
  let total = 0, amplitude = 0.5, norm = 0, frequency = 1;
  for (let i = 0; i < octaves; i++) {
    total += valueNoise(x * frequency, z * frequency) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return total / norm;
}

export function terrainRegionAt(x, z) {
  if (z < -3250 && z > -4450) return 'sea';
  if (z <= -1500 && z >= -2650) return 'city';
  if (z < -2650 && z >= -3250) return 'mountain';
  if (z <= -4450) return 'coast';
  return 'desert';
}

export function terrainHeightAt(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;

  // The city footprint is intentionally level so streets, buildings and pads
  // retain their authored alignment.
  if (z <= -1500 && z >= -2650) return 0;

  // A submerged seabed prevents z-fighting with the water surface at y=0.4.
  if (z < -3250 && z > -4450) {
    return -8 + valueNoise(x * 0.018, z * 0.018) * 0.45;
  }

  // Wind-shaped dunes and shallow gravel swales on the approach.
  const desertFade = 1 - smoothstep(-1250, -1500, z);
  const broad = fbm(x * 0.0019 + 12, z * 0.0025 - 8, 4);
  const fine = fbm(x * 0.0105 - 4, z * 0.012, 3);
  const dunePhase = x * 0.0064 + fbm(x * 0.0025, z * 0.0032, 2) * 1.8;
  const duneRidge = Math.sin(dunePhase * Math.PI) * 1.35
    + Math.sin(z * 0.013 + x * 0.003) * 0.85;
  const desertRaw = 5.2 + broad * 3.6 + fine * 1.7 + duneRidge;
  const launchPad = 1 - smoothstep(48, 155, Math.hypot(x, z));
  const desertHeight = Math.max(0, desertRaw * desertFade * (1 - launchPad));

  // Broken foothills around a low, flyable central mountain pass. Existing
  // authored rock peaks are placed on top of this continuous relief.
  const mountainBlend = smoothstep(-2650, -3250, z);
  const sideRise = smoothstep(105, 520, Math.abs(x));
  const mountainNoise = fbm(x * 0.0032 + 35, z * 0.0045, 5);
  const ridgeNoise = Math.abs(fbm(x * 0.0058 - 7, z * 0.0062 + 21, 4));
  const mountainHeight = mountainBlend * (
    1.2 + sideRise * (11 + 13 * (ridgeNoise + 0.35) + 8 * Math.max(0, mountainNoise))
  );

  // Low sandy coastal terraces, with a flatter equipment plateau around the
  // mission target so the radar compound remains grounded.
  const coastBlend = smoothstep(-4450, -4780, z);
  const coastNoise = fbm(x * 0.0038 + 81, z * 0.0042 - 33, 4);
  const coastDetail = fbm(x * 0.014, z * 0.016, 2);
  const coastRaw = 2.2 + coastNoise * 2.1 + coastDetail * 0.55;
  const targetPlateau = 1 - smoothstep(185, 360, Math.hypot(x - 30, z + 4850));
  const coastHeight = coastBlend * lerp(Math.max(0.7, coastRaw), 1.6, targetPlateau);

  const landFade = 1 - smoothstep(-4370, -4490, z);
  return Math.max(0, desertHeight + mountainHeight * landFade + coastHeight);
}
