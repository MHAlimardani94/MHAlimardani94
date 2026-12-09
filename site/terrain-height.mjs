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

  // Continuous mountain chain with two irregular ridgelines and a broad
  // central flight corridor. This is part of the terrain field itself: no
  // separate square-edged ridge meshes touch the ground.
  const entryBlend = smoothstep(-2650, -2800, z);
  const exitBlend = 1 - smoothstep(-3070, -3250, z);
  const mountainBlend = entryBlend * exitBlend;

  const leftWarp = fbm(z * 0.0042 + 11, z * 0.0017 - 7, 3) * 92
    + Math.sin(z * 0.014 + 0.8) * 24;
  const rightWarp = fbm(z * 0.0046 - 19, z * 0.0019 + 4, 3) * 88
    + Math.sin(z * 0.012 - 1.1) * 28;
  const leftCrest = -315 + leftWarp;
  const rightCrest = 325 + rightWarp;

  const ridgeLeft = Math.exp(-Math.pow(Math.abs((x - leftCrest) / 154), 2.15));
  const ridgeRight = Math.exp(-Math.pow(Math.abs((x - rightCrest) / 166), 2.1));
  const shoulderLeft = Math.exp(-Math.pow(Math.abs((x - (leftCrest - 220)) / 135), 2.0));
  const shoulderRight = Math.exp(-Math.pow(Math.abs((x - (rightCrest + 235)) / 145), 2.0));
  const outerSpurLeft = Math.exp(-Math.pow(Math.abs((x - (leftCrest - 465)) / 185), 2.0));
  const outerSpurRight = Math.exp(-Math.pow(Math.abs((x - (rightCrest + 470)) / 195), 2.0));

  const mountainMacro = fbm(x * 0.0031 + 36, z * 0.0046 - 17, 5);
  const mountainDetail = fbm(x * 0.012 + 5, z * 0.014 - 8, 4);
  const mountainRidgeNoise = 1 - Math.abs(fbm(x * 0.0075 - 4, z * 0.009 + 13, 4));
  const serration = Math.pow(Math.max(0, mountainRidgeNoise), 1.45);

  const mainMassifs = 164 * ridgeLeft + 158 * ridgeRight;
  const secondaryMassifs = 62 * shoulderLeft + 58 * shoulderRight
    + 30 * outerSpurLeft + 28 * outerSpurRight;
  const mountainRelief = (mainMassifs + secondaryMassifs)
    * (0.84 + 0.20 * serration + 0.08 * mountainMacro)
    + mountainDetail * (4 + 8 * Math.max(ridgeLeft, ridgeRight));

  // Keep the passage lower than the shoulders but not unnaturally planar.
  const passTexture = fbm(x * 0.008 + 2, z * 0.012 - 5, 3) * 4.5;
  const mountainHeight = mountainBlend * Math.max(0, 7 + passTexture + mountainRelief);
  // Low sandy coastal terraces, with a flatter equipment plateau around the
  // mission target so the radar compound remains grounded.
  const coastBlend = smoothstep(-4450, -4780, z);
  const coastNoise = fbm(x * 0.0038 + 81, z * 0.0042 - 33, 4);
  const coastDetail = fbm(x * 0.014, z * 0.016, 2);
  const coastRaw = 2.2 + coastNoise * 2.1 + coastDetail * 0.55;
  const targetPlateau = 1 - smoothstep(185, 360, Math.hypot(x - 30, z + 4850));
  const coastBase = lerp(Math.max(0.7, coastRaw), 1.6, targetPlateau);

  // The two distant radar outposts sit on broad natural coastal hills, not
  // separate cylinder meshes. Their slopes therefore blend into the same
  // terrain grid and use the exact same height for collision.
  const westOutpostHill = 58 * Math.exp(
    -Math.pow(Math.abs((x + 1750) / 205), 2.15)
    -Math.pow(Math.abs((z + 4780) / 250), 2.0)
  );
  const eastOutpostHill = 48 * Math.exp(
    -Math.pow(Math.abs((x - 2100) / 185), 2.1)
    -Math.pow(Math.abs((z + 5050) / 225), 2.0)
  );
  const coastHeight = coastBlend * (coastBase + westOutpostHill + eastOutpostHill);

  return Math.max(0, desertHeight + mountainHeight + coastHeight);
}
