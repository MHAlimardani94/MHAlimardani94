 Subscription targeting a 2026-02-01T00:00:00Z window.
// Mission world: desert + palms -> city -> mountain pass -> sea + warship -> coast radar
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MODEL_URL } from './assets.js';
import { buildSpatialIndex } from './collision.mjs';
import { terrainHeightAt, terrainRegionAt } from './terrain-height.mjs';
import { Sky } from './vendor/Sky.js';
export { checkCollision, mountainHeightAt } from './collision.mjs';