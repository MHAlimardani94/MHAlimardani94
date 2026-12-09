import assert from 'node:assert/strict';
import { terrainHeightAt, terrainRegionAt } from './terrain-height.mjs';
import { checkCollision } from './collision.mjs';

assert.equal(terrainHeightAt(0, -2000), 0, 'city footprint must remain level');
assert.equal(terrainHeightAt(0, 0), 0, 'launch pad must remain level');
assert.equal(terrainRegionAt(0, -3800), 'sea');
assert.equal(terrainRegionAt(0, -3000), 'mountain');
assert.equal(terrainRegionAt(0, -4850), 'coast');
assert(terrainHeightAt(500, -700) > 2, 'desert should contain low-relief dunes');
const leftRidge = terrainHeightAt(-315, -2950);
const rightRidge = terrainHeightAt(325, -2950);
const centralPass = terrainHeightAt(0, -2950);
assert(leftRidge > 100 && leftRidge < 220, 'left mountain ridge should have a continuous 100–220 m relief');
assert(rightRidge > 100 && rightRidge < 220, 'right mountain ridge should have a continuous 100–220 m relief');
assert(centralPass < 35, 'the flight corridor between ridges should remain low and open');
assert(terrainHeightAt(1100, -3000) > 5, 'outer mountain foothills should rise above the pass');
assert(terrainHeightAt(30, -4850) > 1, 'coastal radar plateau should have a positive ground height');
assert(terrainHeightAt(30, -4850) === terrainHeightAt(30, -4850), 'height sampling must be deterministic');

for (let z = -5200; z <= 300; z += 100) {
  for (let x = -2400; x <= 2400; x += 100) {
    const h = terrainHeightAt(x, z);
    assert(Number.isFinite(h), `non-finite terrain at ${x}, ${z}`);
    assert(h > -10 && h < 240, `terrain out of expected mission range at ${x}, ${z}: ${h}`);
  }
}

const elevatedGround = terrainHeightAt(1100, -3000);
const emptyColliders = { mountains: [], buildings: [], structures: [], palms: [] };
assert.equal(
  checkCollision({ x: 1100, y: elevatedGround + 1, z: -3000 }, emptyColliders, false).type,
  'ground',
  'ground collision must follow the procedural height field',
);
assert.equal(
  checkCollision({ x: 1100, y: elevatedGround + 6, z: -3000 }, emptyColliders, false).hit,
  false,
  'flight clearance above the terrain should remain available',
);
assert.equal(
  checkCollision({ x: 0, y: 2, z: -3800 }, emptyColliders, true).type,
  'water',
  'water collision must remain tied to the water surface, not the seabed',
);

assert(Math.abs(terrainHeightAt(-315, -2650) - terrainHeightAt(-315, -2660)) < 22, 'mountain entry must blend into the same ground mesh');
assert(Math.abs(terrainHeightAt(325, -3240) - terrainHeightAt(325, -3250)) < 22, 'mountain exit must blend into the sea transition');

console.log('PC terrain, ridge continuity and collision smoke tests passed.');
