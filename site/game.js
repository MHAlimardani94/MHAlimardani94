// ===================== OPERATION SHAHED — MISSION 1 =====================
// Three.js single-mission drone strike game
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { AudioSystem } from './audio.js';
import { buildWorld, checkCollision, enhanceWorld, Z } from './world.js';
import { MODEL_URL } from './assets.js';
import { resolveFlightInput } from './flight-input.mjs';

// ---------- renderer / scene ----------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const renderPixelRatio = () => Math.min(window.devicePixelRatio || 1, matchMedia('(max-width: 700px)').matches ? 1.2 : 1.5);
renderer.setPixelRatio(renderPixelRatio());
renderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
const { world, colliders, launcher, beacon: worldBeacon } = buildWorld(scene);

// ---------- GLB model upgrades (user-provided free assets) ----------
const gltfLoader = new GLTFLoader();
function normalizeModel(obj, targetMaxDim) {
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const s = targetMaxDim / Math.max(size.x, size.y, size.z, 0.001);
  obj.scale.setScalar(s);
  obj.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(obj);
  const c = b2.getCenter(new THREE.Vector3());
  obj.position.sub(c);
  return { scale: s, box: b2, center: c };
}

// ---------- loading progress system ----------
const loadBarEl = document.getElementById('loadBar');
const loadLabelEl = document.getElementById('loadLabel');
const launchBtn = document.getElementById('launchBtn');
let loadTotal = 0, loadDone = 0, assetsReady = false, coreAssetsReady = false, terminalSettled = false;
function maybeEnableLaunch() {
  if (!coreAssetsReady || !terminalSettled || assetsReady) return;
  assetsReady = true;
  updateLoadUI('');
  launchBtn.disabled = false;
  launchBtn.classList.remove('loading');
  try {
    renderer.compile(scene, camChase);
    renderer.compile(scene, noseCam);
    renderer.compile(opScene, opScene.userData.cam);
  } catch (e) { console.warn('precompile:', e); }
}
function trackLoad(label, p) {
  loadTotal++;
  const wrapped = p.then(r => { loadDone++; updateLoadUI(label + ' ✓'); return r; })
    .catch(e => { loadDone++; updateLoadUI(label + ' ✗'); console.warn(label + ' failed:', e); return null; });
  updateLoadUI('');
  return wrapped;
}
function updateLoadUI(lastLabel) {
  const pct = loadTotal ? Math.round(loadDone / loadTotal * 100) : 0;
  if (loadBarEl) loadBarEl.style.width = pct + '%';
  if (loadLabelEl) loadLabelEl.textContent = assetsReady
    ? 'همه مدل‌ها آماده — آماده پرتاب'
    : `در حال بارگذاری گرافیک... ${pct}٪ ${lastLabel || ''}`;
}
const allLoads = Promise.all([
  trackLoad('پهپاد شاهد', gltfLoader.loadAsync(MODEL_URL.shahed).then(gltf => {
    const model = gltf.scene;
    normalizeModel(model, 6.0);
    disposeTree(drone);
    drone.clear();
    drone.add(model);
    shahedLoaded = true;
    window.__droneLoaded = true;
  })),
  trackLoad('جهان', enhanceWorld(world, colliders, launcher).then(r => {
    if (r && r.cramSites) cramSites = r.cramSites;
    window.__cityLoaded = true;
  })),
]);
allLoads.then(() => {
  coreAssetsReady = true;
  maybeEnableLaunch();
});
let shahedLoaded = false;
// world model swaps (city / destroyer / radar / palms / truck / sky / mountains)
let missileBodyTpl = null;
let explosionTpl = null;
let f18Tpl = null;
let optionalMissilePromise = null;
let optionalF18Promise = null;
let optionalExplosionPromise = null;
let cramSites = [];

// Keep the initial load lighter. These optional effects/models are fetched after
// launch or only when the target is hit; procedural fallbacks remain available.
function warmOptionalFlightModels() {
  if (!optionalMissilePromise && !missileBodyTpl) {
    optionalMissilePromise = gltfLoader.loadAsync(MODEL_URL.missile).then(gltf => {
      missileBodyTpl = gltf.scene; normalizeModel(missileBodyTpl, 4.4);
      window.__missileLoaded = true;
    }).catch(error => console.warn('missile model failed; using fallback:', error));
  }
  if (!optionalF18Promise && !f18Tpl) {
    optionalF18Promise = gltfLoader.loadAsync(MODEL_URL.f18).then(gltf => {
      f18Tpl = gltf.scene; normalizeModel(f18Tpl, 16);
      window.__f18Loaded = true;
    }).catch(error => console.warn('F-18 model failed; using fallback:', error));
  }
}

// ---------- audio ----------
const audio = new AudioSystem();

// ---------- drone model (delta-wing, Shahed style) ----------
function buildDrone() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0xb4bbc1 });   // light grey
  const darkMat = new THREE.MeshLambertMaterial({ color: 0x82898f });

  // fuselage
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 5.2, 10), bodyMat);
  fus.rotation.x = Math.PI / 2;
  g.add(fus);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.6, 10), bodyMat);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -3.35;
  g.add(nose);

  // delta wing (shape pointing -Z)
  const shape = new THREE.Shape();
  shape.moveTo(0, -2.6);       // nose tip (local -z drawn as -y, rotated later)
  shape.lineTo(4.6, 2.2);      // right tip
  shape.lineTo(4.0, 2.7);
  shape.lineTo(-4.0, 2.7);
  shape.lineTo(-4.6, 2.2);
  shape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false });
  const wing = new THREE.Mesh(wingGeo, bodyMat);
  wing.rotation.x = Math.PI / 2;
  wing.position.z = 1.2;
  g.add(wing);

  // wingtip vertical stabilizers
  for (const s of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.3, 1.5), darkMat);
    fin.position.set(s * 4.3, 0.65, 3.0);
    fin.rotation.x = -0.15;
    g.add(fin);
  }
  // pusher prop
  const prop = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.1, 12), darkMat);
  prop.rotation.z = Math.PI / 2;
  prop.position.z = 2.9;
  g.add(prop);

  // under-drone nose camera pod
  const pod = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), darkMat);
  pod.position.set(0, -0.45, -2.2);
  g.add(pod);

  return g;
}
const drone = buildDrone();
drone.rotation.order = 'YXZ';
scene.add(drone);

// ---------- fighter jet (flavor for high-altitude threat) ----------
function buildFighter() {
  const g = new THREE.Group();
  const m = new THREE.MeshLambertMaterial({ color: 0x9aa4ad });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, 12, 8), m);
  body.rotation.x = Math.PI / 2; g.add(body);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(14, 0.25, 3.4), m);
  wing.position.z = 1; g.add(wing);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(5, 0.2, 2), m);
  tail.position.z = 5; g.add(tail);
  for (const s of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.2, 2.4), m);
    fin.position.set(s * 1.8, 1.1, 4.6); g.add(fin);
  }
  return g;
}

// ---------- flight state ----------
const S = { phase: 'briefing' }; // briefing | launch | fly | over | done
const flight = {
  pos: new THREE.Vector3(0, 11.5, -0.5),
  yaw: 0, pitch: 0.5, roll: 0,
  speed: 0, fuel: 100, engineOn: true,
  turnIn: 0, pitchIn: 0,
};
const fwd = new THREE.Vector3();
const BASE_SPEED = 50;      // m/s
const FUEL_BASE = 0.5;      // %/s
const ALARM_ALT = 250;

function updateFwd() {
  fwd.set(0, 0, -1).applyEuler(new THREE.Euler(flight.pitch, flight.yaw, 0, 'YXZ'));
}

// ---------- cameras ----------
const camChase = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 9000);
const noseCam = new THREE.PerspectiveCamera(74, innerWidth / innerHeight, 0.3, 9000);
let camMode = 0; // 0 chase, 1 nose, 2 operator
const CAM_NAMES = ['تعقیبی', 'دماغه / HUD', 'اپراتور زمینی'];

// ---------- operator station scene (Ericsson GCS terminal) ----------
const opScene = new THREE.Scene();
const rt = new THREE.WebGLRenderTarget(640, 360);
{
  opScene.background = new THREE.Color(0x04070a);
  const opHemi = new THREE.HemisphereLight(0x9fb4cc, 0x0a0d08, 0.8);
  opScene.add(opHemi);
  const lamp = new THREE.PointLight(0xffd9a0, 1.5, 8);
  lamp.position.set(0, 2.6, 0.6); opScene.add(lamp);
  const screenGlow = new THREE.PointLight(0x7ab8ff, 1.6, 9);
  screenGlow.position.set(0, 2.4, -2.8); opScene.add(screenGlow);

  // dark GCS shelter interior
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(10, 4, 9),
    new THREE.MeshLambertMaterial({ color: 0x1c231b, side: THREE.BackSide })
  );
  room.position.y = 2; opScene.add(room);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 9), new THREE.MeshLambertMaterial({ color: 0x141a13 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = 0.01; opScene.add(floor);

  // desk under the Ericsson terminal
  const deskMat = new THREE.MeshLambertMaterial({ color: 0x2b342a });
  const desk = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.12, 1.5), deskMat);
  desk.position.set(0, 1.02, -1.7); opScene.add(desk);
  for (const dx of [-2.1, 2.1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.0, 1.4), deskMat);
    leg.position.set(dx, 0.5, -1.7); opScene.add(leg);
  }
  // keyboard + mouse
  const kb = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.045, 0.4), new THREE.MeshLambertMaterial({ color: 0x11150f }));
  kb.position.set(0, 1.12, -1.0); opScene.add(kb);
  const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshLambertMaterial({ color: 0x11150f }));
  mouse.scale.set(1, 0.7, 1.4); mouse.position.set(0.85, 1.11, -0.95); opScene.add(mouse);

  // big wall monitor with the LIVE drone feed behind the terminal
  const wallFrame = new THREE.Mesh(new THREE.BoxGeometry(3.7, 2.2, 0.14), new THREE.MeshLambertMaterial({ color: 0x101418 }));
  wallFrame.position.set(0, 2.62, -4.35); opScene.add(wallFrame);
  const screenMat = new THREE.MeshBasicMaterial({ map: rt.texture });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(3.42, 1.95), screenMat);
  screen.position.set(0, 2.62, -4.26); opScene.add(screen);
  // REC strip above the wall screen
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(3.42, 0.14), new THREE.MeshBasicMaterial({ color: 0x12240e }));
  strip.position.set(0, 3.8, -4.3); opScene.add(strip);

  // side rack with blinking LEDs
  const rack = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.4, 0.4), new THREE.MeshLambertMaterial({ color: 0x171d16 }));
  rack.position.set(3.15, 1.3, -4.3); opScene.add(rack);
  const leds = [];
  for (let i = 0; i < 8; i++) {
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 4),
      new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0xff5040 : 0x4ae05a }));
    led.position.set(2.9 + (i % 2) * 0.5, 0.5 + Math.floor(i / 2) * 0.42, -4.05);
    opScene.add(led); leds.push(led);
  }
  opScene.userData.leds = leds;

  const opCam = new THREE.PerspectiveCamera(60, rt.width / rt.height, 0.1, 60);
  opCam.position.set(0, 1.62, 1.5);
  opCam.lookAt(0, 1.5, -2.4);
  opScene.userData.cam = opCam;
}
// the Ericsson military control terminal itself (GLB) sits on the desk
trackLoad('ترمینال اریکسون', gltfLoader.loadAsync(MODEL_URL.terminal).then(gltf => {
  const term = gltf.scene;
  normalizeModel(term, 1.5);
  term.position.set(0, 1.08, -1.85);
  term.rotation.y = Math.PI;
  opScene.add(term);
  window.__opTerminalLoaded = true;
})).then(() => { terminalSettled = true; maybeEnableLaunch(); });

// ---------- transient GPU resource cleanup ----------
function disposeTree(root, { disposeMaterials = true, disposeGeometry = true } = {}) {
  if (!root) return;
  const geometries = new Set();
  const materials = new Set();
  root.traverse(obj => {
    if (disposeGeometry && obj.geometry && !geometries.has(obj.geometry)) {
      geometries.add(obj.geometry);
      obj.geometry.dispose();
    }
    if (disposeMaterials && obj.material) {
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of list) {
        if (material && !materials.has(material) && typeof material.dispose === 'function') {
          materials.add(material);
          material.dispose();
        }
      }
    }
  });
}

// ---------- explosions ----------
const explosions = [];
function spawnExplosion(pos, big = false) {
  const grp = new THREE.Group();
  grp.position.copy(pos);
  scene.add(grp);
  // fireball
  const fireMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
  const fire = new THREE.Mesh(new THREE.SphereGeometry(3, 14, 10), fireMat);
  grp.add(fire);
  const fire2Mat = new THREE.MeshBasicMaterial({ color: 0xffd23a, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false });
  const fire2 = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8), fire2Mat);
  grp.add(fire2);
  // debris
  const N = big ? 160 : 100;
  const pPos = new Float32Array(N * 3), pVel = [];
  for (let i = 0; i < N; i++) {
    pPos.set([pos.x, pos.y, pos.z], i * 3);
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize()
      .multiplyScalar((big ? 38 : 26) * (0.4 + Math.random()));
    pVel.push(v);
  }
  const debrisGeo = new THREE.BufferGeometry();
  debrisGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  const debrisMat = new THREE.PointsMaterial({ color: 0xffb060, size: big ? 3.2 : 2.2, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  const debris = new THREE.Points(debrisGeo, debrisMat);
  scene.add(debris);
  // smoke
  const smoke = [];
  const smokeMat = new THREE.MeshLambertMaterial({ color: 0x555550, transparent: true, opacity: 0.65 });
  for (let i = 0; i < 9; i++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(2 + Math.random() * 2, 8, 6), smokeMat.clone());
    s.position.set(pos.x + (Math.random() - 0.5) * 10, pos.y + Math.random() * 6, pos.z + (Math.random() - 0.5) * 10);
    scene.add(s);
    smoke.push({ mesh: s, vy: 5 + Math.random() * 5, life: 3 + Math.random() * 2 });
  }
  smokeMat.dispose();
  const light = new THREE.PointLight(0xffa040, big ? 6 : 3, big ? 500 : 300);
  light.position.copy(pos); light.position.y += 10;
  scene.add(light);

  const ex = { t: 0, big, grp, fire, fire2, fireMat, fire2Mat, debris, debrisMat, debrisVel: pVel, smoke, light, done: false };
  ex.update = (dt) => {
    ex.t += dt;
    const k = ex.t / (ex.big ? 1.4 : 1.0);
    const sc = (ex.big ? 26 : 14) * Math.min(1, k * 1.3) + 2;
    fire.scale.setScalar(sc); fire2.scale.setScalar(sc * 0.7);
    fireMat.opacity = Math.max(0, 1 - k * 1.1);
    fire2Mat.opacity = Math.max(0, 1 - k * 1.6);
    const arr = ex.debris.geometry.attributes.position.array;
    for (let i = 0; i < pVel.length; i++) {
      pVel[i].y -= 22 * dt;
      arr[i * 3] += pVel[i].x * dt; arr[i * 3 + 1] += pVel[i].y * dt; arr[i * 3 + 2] += pVel[i].z * dt;
      if (arr[i * 3 + 1] < 0.5) { arr[i * 3 + 1] = 0.5; pVel[i].set(0, 0, 0); }
    }
    ex.debris.geometry.attributes.position.needsUpdate = true;
    debrisMat.opacity = Math.max(0, 1 - ex.t / 2.6);
    for (const s of ex.smoke) {
      s.life -= dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.scale.addScalar(dt * 1.6);
      s.mesh.material.opacity = Math.max(0, s.life * 0.2);
    }
    ex.light.intensity = Math.max(0, (ex.big ? 6 : 3) * (1 - ex.t / 1.2));
    if (ex.t > 4.2) {
      scene.remove(grp, debris, light);
      disposeTree(grp);
      debris.geometry.dispose(); debris.material.dispose();
      ex.smoke.forEach(s => { scene.remove(s.mesh); disposeTree(s.mesh); });
      return false;
    }
    return true;
  };
  explosions.push(ex);
  // screen flash scaled by distance (far explosions shouldn't white-out the screen)
  const camDist = pos.distanceTo(camActivePos());
  const flashOp = camDist < 350 ? 0.85 : camDist < 1200 ? 0.28 : camDist < 2500 ? 0.09 : 0;
  if (flashOp > 0) {
    flashEl.style.transition = 'none';
    flashEl.style.opacity = flashOp;
    requestAnimationFrame(() => {
      flashEl.style.transition = 'opacity 1.2s';
      flashEl.style.opacity = 0;
    });
  }
}

// ---------- SAM missiles ----------
const Q_IDENTITY = new THREE.Quaternion();
const missiles = [];
function spawnMissile(fromPos, label) {
  const g = new THREE.Group();
  const ownsBody = !missileBodyTpl;
  if (missileBodyTpl) {
    g.add(missileBodyTpl.clone(true));
  } else {
    const bm = new THREE.MeshLambertMaterial({ color: 0xd9dde2 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 3.4, 8), bm);
    body.rotation.x = Math.PI / 2; g.add(body);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.1, 8), bm);
    tip.rotation.x = -Math.PI / 2; tip.position.z = -2.2; g.add(tip);
  }
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.4, 2.4, 8),
    new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  flame.rotation.x = Math.PI / 2; flame.position.z = 2.8; g.add(flame);
  g.position.copy(fromPos);
  scene.add(g);
  const m = {
    mesh: g, dir: new THREE.Vector3(0, 1, 0), speed: 95, life: 13, trailT: 0, flame,
    trail: [], ownsBody,
  };
  m.dir.copy(new THREE.Vector3().subVectors(flight.pos, fromPos)).normalize();
  missiles.push(m);
  audio.missileLaunch(fromPos.distanceTo(flight.pos));
  setWarning('هشدار! موشک پدافندی شلیک شد — مانور بده!', false);
}
function spawnTrailPuff(m) {
  const puff = new THREE.Mesh(new THREE.SphereGeometry(1.1, 6, 5),
    new THREE.MeshBasicMaterial({ color: 0xcfd6da, transparent: true, opacity: 0.5, depthWrite: false }));
  puff.position.copy(m.mesh.position);
  scene.add(puff);
  m.trail.push({ mesh: puff, life: 1.3 });
}
function updateMissiles(dt) {
  if (S.phase !== 'fly') return;
  for (let i = missiles.length - 1; i >= 0; i--) {
    const m = missiles[i];
    m.life -= dt;
    // steer toward drone (limited turn => evadable)
    const toTgt = new THREE.Vector3().subVectors(drone.position, m.mesh.position).normalize();
    const angle = m.dir.angleTo(toTgt);
    const maxTurn = 1.15 * dt;
    if (angle > 0.0001) {
      if (angle > maxTurn) {
        const q = new THREE.Quaternion().setFromUnitVectors(m.dir, toTgt);
        const partial = new THREE.Quaternion().slerpQuaternions(Q_IDENTITY, q, maxTurn / angle);
        m.dir.applyQuaternion(partial).normalize();
      } else {
        m.dir.copy(toTgt);
      }
    }
    m.mesh.position.addScaledVector(m.dir, m.speed * dt);
    m.mesh.lookAt(m.mesh.position.clone().add(m.dir));
    m.flame.scale.setScalar(0.8 + Math.random() * 0.5);
    m.trailT -= dt;
    if (m.trailT <= 0) { spawnTrailPuff(m); m.trailT = 0.045; }
    // trail fade
    for (let j = m.trail.length - 1; j >= 0; j--) {
      const p = m.trail[j];
      p.life -= dt;
      p.mesh.material.opacity = Math.max(0, p.life * 0.38);
      if (p.life <= 0) { scene.remove(p.mesh); disposeTree(p.mesh); m.trail.splice(j, 1); }
    }
    const d = m.mesh.position.distanceTo(drone.position);
    // proximity warning gets more urgent as it closes in
    if (d < 260 && d >= 8) {
      setWarning('⚠ موشک در فاصله ' + Math.round(d) + ' متری — مانور تند!', false);
    }
    if (d < 8) {
      // missile visually slams into the drone — destroyDrone spawns the explosion at drone position
      destroyDrone('موشک پدافندی', 'پهپاد توسط موشک پدافندی ناو/جنگنده منهدم شد.');
      break; // destroyDrone already clears every active missile safely.

    }
    if (m.life <= 0) {
      spawnExplosion(m.mesh.position.clone(), false);
      audio.boom(m.mesh.position.distanceTo(camActivePos()), false);
      removeMissile(i, m, false);
    }
  }
}
function removeMissile(i, m, near) {
  if (!m) return;
  scene.remove(m.mesh);
  for (const p of m.trail) { scene.remove(p.mesh); disposeTree(p.mesh); }
  m.trail.length = 0;
  if (m.flame) {
    m.mesh.remove(m.flame);
    disposeTree(m.flame);
  }
  if (m.ownsBody) disposeTree(m.mesh);
  const actualIndex = missiles.indexOf(m);
  if (actualIndex >= 0) missiles.splice(actualIndex, 1);
}

// fighter threat object
let fighter = null, fighterTimer = 0, fighterOwnsMesh = false;
function updateThreat(dt) {
  const alt = flight.pos.y;
  const overSea = flight.pos.z < Z.SEA_START && flight.pos.z > Z.SEA_END;
  threatActive = alt > ALARM_ALT;
  if (!threatActive) return;
  threatTimer -= dt;
  if (threatTimer <= 0) {
    if (overSea) {
      // ship fires SAM
      const shipPos = new THREE.Vector3(colliders.ship.x, 16, colliders.ship.z);
      spawnMissile(shipPos, 'NAVAL SAM');
    } else {
      // interceptor from fighter behind (uses the real F-18 model when loaded)
      if (!fighter) {
        fighterOwnsMesh = !f18Tpl;
        fighter = f18Tpl ? f18Tpl.clone(true) : buildFighter();
        fighter.position.copy(flight.pos).add(new THREE.Vector3(60, 260, 900));
        scene.add(fighter);
        fighterTimer = 0;
      }
      const fp = fighter.position.clone();
      fp.y = flight.pos.y + 180;
      fp.z = flight.pos.z + 700;
      spawnMissile(fp, 'AAM');
    }
    threatTimer = 7.5;
  }
}
let threatActive = false, threatTimer = 2.5;

// fighter fly-past animation
function updateFighter(dt) {
  if (!fighter) return;
  fighter.position.z -= 160 * dt;
  fighter.position.y += 30 * dt;
  fighter.lookAt(fighter.position.clone().add(new THREE.Vector3(0, 8, -100)));
  if (fighter.position.z < flight.pos.z - 1400) {
    scene.remove(fighter);
    if (fighterOwnsMesh) disposeTree(fighter);
    fighter = null; fighterOwnsMesh = false;
  }
}

// ---------- F-18 flyovers over the sea (cross above the drone) ----------
const seaJets = [];
let seaJetTimer = 3.5;
function spawnSeaJet() {
  const ownsMesh = !f18Tpl;
  const g = f18Tpl ? f18Tpl.clone(true) : buildFighter();
  const fromWest = Math.random() < 0.5;
  const y = Math.max(220, flight.pos.y + 120 + Math.random() * 80);
  g.position.set(fromWest ? -2300 : 2300, y, flight.pos.z - 120 - Math.random() * 350);
  g.rotation.y = fromWest ? -Math.PI / 2 : Math.PI / 2;
  scene.add(g);
  seaJets.push({ mesh: g, ownsMesh, trail: [], trailT: 0, vx: (fromWest ? 1 : -1) * 300 });
  audio.jetFlyby(g.position.distanceTo(flight.pos));
}
function updateSeaJets(dt) {
  const overSea = flight.pos.z < Z.SEA_START + 150 && flight.pos.z > Z.SEA_END - 250;
  if (S.phase === 'fly' && overSea && seaJets.length < 2) {
    seaJetTimer -= dt;
    if (seaJetTimer <= 0) { spawnSeaJet(); seaJetTimer = 8 + Math.random() * 7; }
  }
  for (let i = seaJets.length - 1; i >= 0; i--) {
    const j = seaJets[i];
    j.mesh.position.x += j.vx * dt;
    j.mesh.rotation.z = Math.sin(performance.now() / 900 + i) * 0.07;
    // white contrail
    j.trailT -= dt;
    if (j.trailT <= 0) {
      j.trailT = 0.06;
      const puff = new THREE.Mesh(new THREE.SphereGeometry(1.6, 5, 4),
        new THREE.MeshBasicMaterial({ color: 0xe8eef2, transparent: true, opacity: 0.4, depthWrite: false }));
      puff.position.copy(j.mesh.position);
      puff.position.y -= 1.5;
      scene.add(puff);
      j.trail.push({ mesh: puff, life: 2.2 });
    }
    for (let k = j.trail.length - 1; k >= 0; k--) {
      const p = j.trail[k];
      p.life -= dt;
      p.mesh.material.opacity = Math.max(0, p.life * 0.18);
      p.mesh.scale.addScalar(dt * 1.6);
      if (p.life <= 0) { scene.remove(p.mesh); disposeTree(p.mesh); j.trail.splice(k, 1); }
    }
    if (Math.abs(j.mesh.position.x) > 2500) {
      scene.remove(j.mesh);
      if (j.ownsMesh) disposeTree(j.mesh);
      j.trail.forEach(p => { scene.remove(p.mesh); disposeTree(p.mesh); });
      j.trail.length = 0;
      seaJets.splice(i, 1);
    }
  }
}

// ---------- C-RAM close-in defence around the radar target ----------
// rule: near the target (<700 m) flying BELOW 80 m => the C-RAM guns engage
// and after ~1.5-2.8 s of cumulative exposure shoot the drone down.
const CRAM_RANGE = 700, CRAM_ALT_MAX = 80;
let cramEngaged = false, cramKillT = 0, cramTracerT = 0, cramSoundT = 0;
const tracers = [];
function spawnTracer(site) {
  const from = new THREE.Vector3(site.x, 4.5, site.z);
  const dir = flight.pos.clone().sub(from).normalize();
  dir.x += (Math.random() - 0.5) * 0.07;
  dir.y += (Math.random() - 0.5) * 0.05;
  dir.z += (Math.random() - 0.5) * 0.07;
  dir.normalize();
  const t = new THREE.Mesh(new THREE.SphereGeometry(0.9, 5, 4),
    new THREE.MeshBasicMaterial({ color: 0xffc060, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  t.position.copy(from);
  scene.add(t);
  tracers.push({ mesh: t, dir, speed: 620, life: 2.2 });
}
function updateTracers(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const tr = tracers[i];
    tr.life -= dt;
    tr.mesh.position.addScaledVector(tr.dir, tr.speed * dt);
    tr.mesh.material.opacity = Math.max(0, tr.life * 0.55);
    if (tr.life <= 0 || tr.mesh.position.y < 0) { scene.remove(tr.mesh); disposeTree(tr.mesh); tracers.splice(i, 1); }
  }
}
function updateCRAM(dt) {
  if (S.phase !== 'fly') return;
  const d = Math.hypot(flight.pos.x - Z.RADAR.x, flight.pos.z - Z.RADAR.z);
  const inRange = d < CRAM_RANGE && flight.pos.y < CRAM_ALT_MAX && flight.pos.y > 6;
  if (inRange && cramSites.length > 0) {
    let best = null, bd = 1e9;
    for (const s of cramSites) {
      const dd = Math.hypot(flight.pos.x - s.x, flight.pos.z - s.z);
      if (dd < bd) { bd = dd; best = s; }
    }
    if (best) {
      if (!cramEngaged) {
        cramEngaged = true;
        cramKillT = 1.5 + Math.random() * 1.3;
        audio.cramRattle(d);
      } else {
        cramKillT -= dt;
        setWarning('⚠ سی-رام شلیک می‌کند! بلند شو! (' + Math.max(0, cramKillT).toFixed(1) + 's)', false);
      }
      cramTracerT -= dt;
      if (cramTracerT <= 0) { spawnTracer(best); cramTracerT = 0.09; }
      cramSoundT -= dt;
      if (cramSoundT <= 0) { audio.cramRattle(d); cramSoundT = 0.45; }
      if (cramKillT <= 0) {
        destroyDrone('cram', 'پهپاد در ارتفاع خیلی کم توسط سی-رام دشمن هدف قرار گرفت و سرنگون شد.');
      }
    }
  } else if (cramEngaged) {
    cramEngaged = false;
    showMsg('از آتش سی-رام فرار کردی! تا نزدیکی هدف بالای ۸۰ متر پرواز کن', 3.5);
  }
}

// ---------- DOM refs ----------
const $ = id => document.getElementById(id);
const hudEl = $('hud'), briefingEl = $('briefing'), resultsEl = $('results');
const spdEl = $('spd'), altEl = $('alt'), hdgEl = $('hdg'), tgtEl = $('tgt');
const warnEl = $('warning'), msgEl = $('msg');
const fuelFill = $('fuelFill'), fuelPct = $('fuelPct');
const radarCv = $('radar'), radarCtx = radarCv.getContext('2d');
const noseHudEl = $('noseHud'), tgtBoxEl = $('tgtBox');
const opConsole = $('opConsole'), stickZone = $('stickZone'), stickKnob = $('stickKnob'), stickBase = $('stickBase');
const camBtn = $('camBtn'), opThreat = $('opThreat'), flashEl = $('flash');
const boostBtn = $('boostBtn');

// ---------- input ----------
const keys = {};
addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyC') cycleCamera();
  if (e.code === 'KeyR' && S.phase !== 'briefing') location.reload();
  if (e.code.startsWith('Shift')) boostBtn.classList.add('active');
});
addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code.startsWith('Shift')) boostBtn.classList.remove('active');
});

function cycleCamera() {
  if (S.phase !== 'fly' && S.phase !== 'over') return;
  camMode = (camMode + 1) % 3;
  camBtn.textContent = 'دوربین: ' + CAM_NAMES[camMode] + ' [C]';
  noseHudEl.style.display = camMode === 1 ? 'block' : 'none';
  opConsole.style.display = camMode === 2 ? 'flex' : 'none';
  stickZone.style.display = (camMode === 2 || !isTouch) ? 'none' : 'block';
  audio.click();
}
camBtn.addEventListener('click', cycleCamera);

// op console buttons
function bindHold(id, setter) {
  const el = $(id);
  el.addEventListener('pointerdown', e => { e.preventDefault(); setter(1); });
  el.addEventListener('pointerup', () => setter(0));
  el.addEventListener('pointerleave', () => setter(0));
  el.addEventListener('pointercancel', () => setter(0));
}
const opIn = { pitch: 0, turn: 0 };
bindHold('btnPitchUp', v => opIn.pitch = v); // positive pitch always climbs
bindHold('btnPitchDown', v => opIn.pitch = -v);
bindHold('btnYawL', v => opIn.turn = -v);
bindHold('btnYawR', v => opIn.turn = v);

// boost button (hold)
let boostHeld = false;
boostBtn.addEventListener('pointerdown', e => { e.preventDefault(); boostHeld = true; boostBtn.classList.add('active'); });
const boostEnd = () => { boostHeld = false; boostBtn.classList.remove('active'); };
boostBtn.addEventListener('pointerup', boostEnd);
boostBtn.addEventListener('pointerleave', boostEnd);
boostBtn.addEventListener('pointercancel', boostEnd);
function clearFlightInputs() {
  for (const code of Object.keys(keys)) keys[code] = false;
  boostHeld = false;
  stickId = null; stickVec.x = 0; stickVec.y = 0;
  opIn.pitch = 0; opIn.turn = 0;
  look.dragging = false; look.id = null;
  stickKnob.style.transform = 'translate(0,0)';
  boostBtn.classList.remove('active');
}
addEventListener('blur', clearFlightInputs);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearFlightInputs();
    audio.setEngine(0, 1); audio.setAlarm(false); audio.setWind(0);
  } else if (S.phase === 'fly' || S.phase === 'launch') {
    audio.resume();
  }
});


// touch joystick
const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
let stickId = null;
const stickVec = { x: 0, y: 0 };
stickZone.addEventListener('pointerdown', e => {
  if (stickId !== null) return;
  stickId = e.pointerId;
  stickZone.setPointerCapture(e.pointerId);
  moveStick(e);
});
stickZone.addEventListener('pointermove', e => { if (e.pointerId === stickId) moveStick(e); });
const endStick = e => {
  if (e.pointerId !== stickId) return;
  stickId = null; stickVec.x = 0; stickVec.y = 0;
  stickKnob.style.transform = 'translate(0,0)';
};
stickZone.addEventListener('pointerup', endStick);
stickZone.addEventListener('pointercancel', endStick);
function moveStick(e) {
  const r = stickBase.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  stickVec.x = dx; stickVec.y = dy;
  stickKnob.style.transform = `translate(${dx * 30}px,${dy * 30}px)`;
}

function readInput() {
  return resolveFlightInput({
    keys,
    stick: stickVec,
    operator: opIn,
    operatorMode: camMode === 2,
    engineOn: flight.engineOn,
    fuel: flight.fuel,
    boostHeld,
  });
}

// ---------- mission messages ----------
const msgFlags = {};
const PHASE_MSGS = [
  { z: -1450, text: 'ورود به حریم شهر — از بین ساختمان‌ها رد نشو', key: 'city' },
  { z: -2600, text: 'گذرگاه کوهستان — دقیقاً وسط دره برو، ارتفاع کم!', key: 'mtn' },
  { z: -3220, text: 'ورود به دریا — ناو دشمن آنجاست؛ زیر ۲۵۰ متر بمان', key: 'sea' },
  { z: -4430, text: 'ساحل — هدف: رادار بزرگ ساحلی. بزنش!', key: 'coast' },
];
function checkPhaseMsgs() {
  for (const p of PHASE_MSGS) {
    if (!msgFlags[p.key] && flight.pos.z < p.z) {
      msgFlags[p.key] = true;
      showMsg(p.text, 4.5);
      audio.beacon();
    }
  }
}
let msgTimeout = null;
function showMsg(text, dur = 3) {
  msgEl.textContent = text;
  msgEl.style.opacity = 1;
  clearTimeout(msgTimeout);
  msgTimeout = setTimeout(() => msgEl.style.opacity = 0, dur * 1000);
}
function setWarning(text, isInfo) {
  warnEl.textContent = text;
  warnEl.classList.toggle('info', !!isInfo);
}

// ---------- radar map ----------
let sweep = 0;
function drawRadar() {
  const c = radarCtx, W = 150, R = 75;
  c.clearRect(0, 0, W, W);
  // map transform: world x[-2600,2600] z[300,-5200] -> radar square
  const sc = 130 / 5500;
  const px = x => R + x * sc;
  const py = z => R + (z + 2450) * sc;
  // zones
  c.save();
  c.beginPath(); c.arc(R, R, R - 2, 0, 7); c.clip();
  c.fillStyle = '#2c2410'; c.fillRect(0, 0, W, W);
  c.fillStyle = '#3d3216'; c.fillRect(px(-2600), py(300), 2600 * 2 * sc, (300 - -3250) * sc);
  c.fillStyle = '#454540'; c.fillRect(px(-2600), py(-2650), 2600 * 2 * sc, 600 * sc);
  c.fillStyle = '#1d3d55'; c.fillRect(px(-2600), py(-3250), 2600 * 2 * sc, 1200 * sc);
  c.fillStyle = '#3d3216'; c.fillRect(px(-2600), py(-4450), 2600 * 2 * sc, 750 * sc);
  // grid rings
  c.strokeStyle = 'rgba(90,220,90,.28)';
  for (const r of [22, 45, 68]) { c.beginPath(); c.arc(R, R, r, 0, 7); c.stroke(); }
  // sweep
  sweep += 0.035;
  c.strokeStyle = 'rgba(120,255,120,.75)';
  c.beginPath(); c.moveTo(R, R);
  c.lineTo(R + Math.cos(sweep) * 72, R + Math.sin(sweep) * 72);
  c.stroke();
  // ship
  c.fillStyle = '#e8d44a';
  c.beginPath(); c.arc(px(90), py(-3700), 3, 0, 7); c.fill();
  // target (red, pulsing)
  const pulse = 2.5 + Math.sin(performance.now() / 200) * 1.2;
  c.fillStyle = '#ff4433';
  c.beginPath(); c.arc(px(Z.RADAR.x), py(Z.RADAR.z), 3.4, 0, 7); c.fill();
  c.strokeStyle = '#ff4433';
  c.beginPath(); c.arc(px(Z.RADAR.x), py(Z.RADAR.z), 3.4 + pulse, 0, 7); c.stroke();
  // C-RAM kill zone ring (<700 m & <80 m => C-RAM shoots)
  c.strokeStyle = 'rgba(255,90,60,.55)';
  c.setLineDash([3, 3]);
  c.beginPath(); c.arc(px(Z.RADAR.x), py(Z.RADAR.z), CRAM_RANGE * sc, 0, 7); c.stroke();
  c.setLineDash([]);
  // drone arrow (white)
  const dx = px(flight.pos.x), dy = py(flight.pos.z);
  c.save();
  c.translate(dx, dy);
  c.rotate(-flight.yaw);
  c.fillStyle = '#ffffff';
  c.beginPath(); c.moveTo(0, -6); c.lineTo(4, 5); c.lineTo(0, 2.6); c.lineTo(-4, 5);
  c.closePath(); c.fill();
  c.restore();
  // north label
  c.fillStyle = 'rgba(140,240,110,.8)'; c.font = '9px monospace';
  c.fillText('N', R - 3, 11);
  c.restore();
  c.strokeStyle = 'rgba(90,220,90,.5)';
  c.beginPath(); c.arc(R, R, R - 2, 0, 7); c.stroke();
}

// ---------- destroy / win ----------
let overCamT = 0, overCenter = new THREE.Vector3();
let endTimer = null;
let radarDestr = null;
function destroyRadar() {
  if (radarDestr) return;
  const radar = colliders.radar.ref;
  // char all radar materials (burnt look)
  radar.traverse(o => {
    if (o.isMesh && o.material) {
      const list = Array.isArray(o.material) ? o.material : [o.material];
      const darkened = list.map(material => {
        const cloned = material.clone();
        if (cloned.color) cloned.color.multiplyScalar(0.25);
        return cloned;
      });
      o.material = Array.isArray(o.material) ? darkened : darkened[0];
    }
  });
  if (worldBeacon) worldBeacon.material.color.setHex(0x1a1a1a);
  const fx = new THREE.Group();
  fx.position.copy(Z.RADAR).add(new THREE.Vector3(0, 22, 0));
  const fxMats = [];
  scene.add(fx);
  radarDestr = { t: 0, radar, fx, fxMats, baseScale: 1, nextBoom: 0.3 };
  // The 13+ MB explosion model is deliberately deferred until impact.
  // The procedural blast starts immediately, so the cinematic never waits on it.
  spawnExplosion(Z.RADAR.clone().add(new THREE.Vector3(0, 30, 0)), true);
  if (!explosionTpl && !optionalExplosionPromise) {
    optionalExplosionPromise = gltfLoader.loadAsync(MODEL_URL.explosion).then(gltf => {
      explosionTpl = gltf.scene;
      const bounds = new THREE.Box3().setFromObject(explosionTpl);
      const size = bounds.getSize(new THREE.Vector3());
      explosionTpl.scale.setScalar(60 / Math.max(size.x, size.y, size.z, 0.001));
      explosionTpl.traverse(o => {
        if (!o.isMesh || !o.material) return;
        const list = Array.isArray(o.material) ? o.material : [o.material];
        const clones = list.map(material => {
          const m = material.clone(); m.transparent = true; fxMats.push(m); return m;
        });
        o.material = Array.isArray(o.material) ? clones : clones[0];
      });
      fx.add(explosionTpl);
      window.__explosionLoaded = true;
    }).catch(error => console.warn('explosion model failed; keeping procedural effect:', error));
  }
}
function destroyDrone(causeTitle, causeText, win = false) {
  if (S.phase !== 'fly' && S.phase !== 'launch') return;
  S.phase = 'over';
  overCamT = 0;
  overCenter.copy(drone.position);
  spawnExplosion(drone.position.clone(), win || causeTitle === 'هدف');
  audio.boom(0, true);
  audio.setAlarm(false);
  audio.setEngine(0, 1);
  drone.visible = false;
  for (let i = missiles.length - 1; i >= 0; i--) removeMissile(i, missiles[i], false);
  for (let i = tracers.length - 1; i >= 0; i--) {
    const tracer = tracers[i]; scene.remove(tracer.mesh); disposeTree(tracer.mesh); tracers.splice(i, 1);
  }
  if (fighter) { scene.remove(fighter); if (fighterOwnsMesh) disposeTree(fighter); fighter = null; fighterOwnsMesh = false; }
  for (let i = seaJets.length - 1; i >= 0; i--) {
    const jet = seaJets[i];
    jet.trail.forEach(p => { scene.remove(p.mesh); disposeTree(p.mesh); });
    scene.remove(jet.mesh); if (jet.ownsMesh) disposeTree(jet.mesh); seaJets.splice(i, 1);
  }
  setWarning(win ? 'برخورد موفق با هدف!' : 'پهپاد نابود شد!', win);
  setTimeout(() => showResults(win, causeTitle, causeText), 4600);
}
function showResults(win, causeTitle, causeText) {
  S.phase = 'done';
  resultsEl.style.display = 'flex';
  resultsEl.className = win ? 'win' : 'lose';
  $('resTitle').textContent = win ? '✓ مأموریت با موفقیت انجام شد' : '✗ مأموریت شکست خورد';
  const t = ((performance.now() - missionStart) / 1000).toFixed(0);
  $('resText').textContent = win
    ? `رادار ساحلی دشمن منهدم شد. زمان مأموریت: ${t} ثانیه — سوخت باقی‌مانده: ${flight.fuel.toFixed(0)}٪`
    : `${causeText} زمان: ${t} ثانیه`;
}
$('restartBtn').addEventListener('click', () => location.reload());

// ---------- launch sequence ----------
launchBtn.disabled = true;
launchBtn.addEventListener('click', () => {
  if (!assetsReady) return;
  audio.init(); audio.resume(); audio.click();
  audio.stopMusic();
  warmOptionalFlightModels();
  briefingEl.style.display = 'none';
  hudEl.style.display = 'block';
  if (isTouch) stickZone.style.display = 'block';
  S.phase = 'launch';
  missionStart = performance.now();
  audio.launchWhoosh();
  showMsg('پرتاب! پیش‌ران جامد فعال — در حال افزایش ارتفاع...', 4);
  setWarning('PHASE: BOOST', true);
});
let missionStart = 0;

// briefing: rock music on first interaction (browsers require a gesture)
briefingEl.addEventListener('pointerdown', () => {
  audio.init(); audio.resume();
  audio.startMusic();
});

// ---------- briefing mission map ----------
(function drawBriefMap() {
  const cv = document.getElementById('briefMap');
  const c = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const zx = x => W / 2 + (x / 2600) * (W / 2 - 12);
  const zy = z => 14 + ((300 - z) / 5500) * (H - 30);
  const zone = (z1, z2, col) => { c.fillStyle = col; c.fillRect(10, zy(Math.max(z1, z2)), W - 20, Math.abs(zy(z1) - zy(z2))); };
  zone(300, -2650, '#7a6234');   // desert
  zone(-2650, -1500, '#5b5a52'); // city
  zone(-3250, -2650, '#4a3f2c'); // mountains
  zone(-4450, -3250, '#1d4a68'); // sea
  zone(-5200, -4450, '#7a6234'); // coast
  c.font = '12px Tahoma, sans-serif'; c.textAlign = 'center';
  c.fillStyle = '#f0e6c8';
  c.fillText('کویر', zx(0), zy(-700));
  c.fillText('شهر', zx(0), zy(-2000));
  c.fillText('کوهستان', zx(0), zy(-2950));
  c.fillText('دریا', zx(0), zy(-3850));
  c.fillText('ساحل', zx(0), zy(-4800));
  // route
  c.strokeStyle = '#8fe86a'; c.lineWidth = 2.5;
  c.setLineDash([6, 5]);
  c.beginPath(); c.moveTo(zx(0), zy(0)); c.lineTo(zx(0), zy(-4850)); c.stroke();
  c.setLineDash([]);
  // launch marker
  c.fillStyle = '#8fe86a';
  c.beginPath(); c.moveTo(zx(0), zy(0) - 2); c.lineTo(zx(0) - 6, zy(0) - 14); c.lineTo(zx(0) + 6, zy(0) - 14); c.closePath(); c.fill();
  c.fillText('لانچر', zx(0), zy(0) + 8);
  // ship
  c.fillStyle = '#ffd44a'; c.fillRect(zx(90) - 4, zy(-3700) - 3, 8, 6);
  // target radar
  c.fillStyle = '#ff5040';
  c.beginPath(); c.arc(zx(30), zy(-4850), 6, 0, 7); c.fill();
  c.strokeStyle = '#ff5040'; c.lineWidth = 1.5;
  c.beginPath(); c.arc(zx(30), zy(-4850), 10, 0, 7); c.stroke();
  c.fillStyle = '#ff8a7a';
  c.fillText('هدف: رادار', zx(30), zy(-4850) + 24);
  // compass + border
  c.fillStyle = '#cfe3c9'; c.font = 'bold 12px monospace';
  c.fillText('N', W - 16, 14);
  c.strokeStyle = '#3a5c34'; c.lineWidth = 2;
  c.strokeRect(1, 1, W - 2, H - 2);
})();

// ---------- main loop ----------
const clock = new THREE.Clock();
const camActivePos = () => camMode === 1 ? noseCam.position : camChase.position;
const tmpV = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = performance.now() / 1000;

  // radar beacon pulse + dish sway (world life)
  if (colliders.radar.ref) {
    colliders.radar.ref.rotation.y = Math.sin(t * 0.15) * 0.4;
  }
  if (worldBeacon && !radarDestr) worldBeacon.material.color.setHex(Math.sin(t * 6) > 0 ? 0xff4030 : 0x551510);

  // radar destruction animation: tilt, sink, secondary blasts
  if (radarDestr) {
    radarDestr.t += dt;
    const rd = radarDestr.radar;
    rd.rotation.z = Math.min(0.55, radarDestr.t * 0.22);
    rd.position.y = -Math.min(5, radarDestr.t * 1.6);
    radarDestr.fx.rotation.y += dt * 0.4;
    const fsc = Math.min(1.6, 0.5 + radarDestr.t * 0.55);
    radarDestr.fx.scale.setScalar(radarDestr.baseScale * fsc);
    const fOp = Math.max(0, 1 - radarDestr.t / 4.5);
    for (const m of radarDestr.fxMats) m.opacity = fOp;
    // secondary explosions on the compound
    if (radarDestr.t < 3 && !radarDestr.pending) {
      radarDestr.nextBoom -= dt;
      if (radarDestr.nextBoom <= 0) {
        radarDestr.nextBoom = 0.5 + Math.random() * 0.7;
        const p = Z.RADAR.clone().add(new THREE.Vector3((Math.random() - 0.5) * 60, 4 + Math.random() * 14, (Math.random() - 0.5) * 60));
        spawnExplosion(p, false);
        audio.boom(p.distanceTo(camActivePos()), false);
      }
    }
  }

  if (S.phase === 'launch') updateLaunch(dt);
  else if (S.phase === 'fly') updateFlight(dt);
  else if (S.phase === 'over') overCamT += dt;

  updateMissiles(dt);
  updateFighter(dt);
  updateSeaJets(dt);
  updateTracers(dt);
  for (let i = explosions.length - 1; i >= 0; i--) {
    if (!explosions[i].update(dt)) explosions.splice(i, 1);
  }

  // audio ambience
  if (S.phase === 'fly' || S.phase === 'launch') {
    const { turn, pitch, boost } = readInput();
    audio.setEngine(flight.engineOn ? 1 : 0, 0.8 + flight.speed / BASE_SPEED * 0.4 + (S.phase === 'launch' ? 0.3 : 0) + (boost ? 0.25 : 0));
    audio.setWind(Math.min(1, 0.25 + Math.abs(turn) * 0.7));
    audio.setAlarm(threatActive || missiles.length > 0);
    opThreat.textContent = missiles.length > 0 ? '⚠ INCOMING MISSILE' : (threatActive ? '⚠ ALTITUDE' : '');
  } else {
    audio.setEngine(0, 1); audio.setAlarm(false); audio.setWind(0);
  }

  // HUD
  updateHUD();
  drawRadar();

  // camera & render
  updateCamera(dt);
  if (camMode === 2 && (S.phase === 'fly' || S.phase === 'over')) {
    // render drone feed into monitor
    noseCamUpdate();
    renderer.setRenderTarget(rt);
    renderer.render(scene, noseCam);
    renderer.setRenderTarget(null);
    renderer.render(opScene, opScene.userData.cam);
    // blink LEDs
    const leds = opScene.userData.leds;
    leds.forEach((l, i) => l.visible = Math.sin(t * (2 + i * 0.7) + i) > -0.3);
  } else {
    renderer.render(scene, getActiveCam());
  }
}

function updateLaunch(dt) {
  // accelerate along ramp
  flight.speed = Math.min(58, flight.speed + 55 * dt);
  updateFwd();
  flight.pos.addScaledVector(fwd, flight.speed * dt);
  // once above ramp exit altitude, hold gentle climb
  if (flight.pos.y > 60) flight.pitch = THREE.MathUtils.lerp(flight.pitch, 0.35, dt * 1.2);
  if (flight.pos.y > 140) {
    S.phase = 'fly';
    flight.pitch = Math.min(flight.pitch, 0.15); // gentle auto-level at handover
    showMsg('هدایت دستی فعال شد — به سمت هدف شمالی برو', 4);
    setWarning('', true);
    camBtn.textContent = 'دوربین: ' + CAM_NAMES[camMode] + ' [C]';
  }
  drone.position.copy(flight.pos);
  drone.rotation.set(flight.pitch, flight.yaw, 0, 'YXZ');
  // smoke dust at launch site
}

function updateFlight(dt) {
  const inp = readInput();
  const fuelOut = flight.fuel <= 0;
  if (fuelOut && flight.engineOn) {
    flight.engineOn = false;
    showMsg('سوخت تمام شد! موتور خاموش — سقوط اجتنابی', 4);
  }

  // steering
  const turnRate = 0.95, pitchRate = 0.75;
  flight.yaw -= inp.turn * turnRate * dt;
  if (flight.engineOn) {
    flight.pitch += inp.pitch * pitchRate * dt;
  } else {
    flight.pitch = THREE.MathUtils.lerp(flight.pitch, -0.3, dt * 0.5); // glide down
  }
  flight.pitch = THREE.MathUtils.clamp(flight.pitch, -0.85, 0.85);
  // soft ceiling push-down
  if (flight.pos.y > 300) flight.pitch = Math.min(flight.pitch, -0.12);
  flight.roll = THREE.MathUtils.lerp(flight.roll, -inp.turn * 0.75, dt * 6);

  // speed — boost = much faster
  const targetSpeed = flight.engineOn ? (inp.boost ? 85 : BASE_SPEED) : 34;
  flight.speed = THREE.MathUtils.lerp(flight.speed, targetSpeed, dt * (inp.boost ? 1.6 : 0.8));

  updateFwd();
  flight.pos.addScaledVector(fwd, flight.speed * dt);

  // fuel burn: base + turning cost — boost burns DOUBLE fuel
  if (flight.engineOn) {
    const burn = (FUEL_BASE + Math.abs(inp.turn) * 0.55 + Math.abs(inp.pitch) * 0.45) * (inp.boost ? 2 : 1);
    flight.fuel = Math.max(0, flight.fuel - burn * dt);
  }

  // world bounds warn
  if (Math.abs(flight.pos.x) > 2400 || flight.pos.z > 200 || flight.pos.z < Z.MAP_ZMIN + 150) {
    setWarning('خارج از محدوده مأموریت — برگرد!', false);
  }

  // altitude warnings
  if (flight.pos.y > ALARM_ALT) {
    setWarning('⚠ ارتفاع خطرناک! موشک پدافندی فعال شد', false);
  } else if (missiles.length > 0) {
    setWarning('⚠ هشدار موشک — مانور تند بده!', false);
  } else if (flight.fuel < 20 && flight.fuel > 0) {
    setWarning('سوخت کم: ' + flight.fuel.toFixed(0) + '٪', true);
  } else {
    setWarning('', true);
  }

  checkPhaseMsgs();

  // threat system
  updateThreat(dt);
  // C-RAM close-in defence near the target
  updateCRAM(dt);

  // collisions
  const overSea = flight.pos.z < Z.SEA_START && flight.pos.z > Z.SEA_END;
  const col = checkCollision(flight.pos, colliders, overSea);
  if (col.hit) {
    if (col.type === 'radar') {
      destroyRadar();
      destroyDrone('هدف', '', true);
    } else {
      const names = {
        ground: 'برخورد با زمین', water: 'برخورد با سطح دریا', mountain: 'برخورد با کوه!',
        building: 'برخورد با ساختمان!', structure: 'برخورد با تجهیزات زمینی!', palm: 'برخورد با نخل!', ship: 'برخورد با ناو جنگی',
      };
      destroyDrone(col.type, names[col.type] || 'برخورد');
    }
  }

  drone.position.copy(flight.pos);
  drone.rotation.set(flight.pitch, flight.yaw, flight.roll, 'YXZ');
}

function updateHUD() {
  spdEl.textContent = String(Math.round(flight.speed * 3.6)).padStart(3, '0');
  altEl.textContent = String(Math.max(0, Math.round(flight.pos.y))).padStart(3, '0');
  let deg = Math.round((-flight.yaw * 180 / Math.PI) % 360);
  if (deg < 0) deg += 360;
  hdgEl.textContent = String(deg).padStart(3, '0');
  const distKm = flight.pos.distanceTo(Z.RADAR) / 1000;
  tgtEl.textContent = distKm.toFixed(1);
  // fuel capsule
  const f = flight.fuel;
  fuelFill.style.height = f + '%';
  fuelFill.style.background = f > 50 ? 'linear-gradient(#61e05b,#2c9c33)'
    : f > 20 ? 'linear-gradient(#e8d44a,#b58f22)' : 'linear-gradient(#ff5a4e,#a8231a)';
  fuelPct.textContent = f.toFixed(0) + '%';
}

function noseCamUpdate() {
  updateFwd();
  noseCam.position.copy(drone.position).addScaledVector(fwd, 3.2);
  noseCam.position.y -= 0.6;
  noseCam.lookAt(tmpV.copy(drone.position).addScaledVector(fwd, 100));
}

function updateCamera(dt) {
  if (S.phase === 'over') {
    // Ace-Combat style overhead explosion cam
    const rise = 200 + overCamT * 26;
    camChase.position.set(overCenter.x, overCenter.y + rise, overCenter.z + 50);
    camChase.lookAt(overCenter);
    return;
  }
  updateFwd();
  if (camMode === 0) {
    // spring the free-look offset back to the chase view when the mouse is released
    if (!look.dragging) {
      look.yaw = THREE.MathUtils.lerp(look.yaw, 0, 1 - Math.exp(-4 * dt));
      look.pitch = THREE.MathUtils.lerp(look.pitch, 0, 1 - Math.exp(-4 * dt));
    }
    // Ace-Combat style orbit: mouse drag swings the camera around the drone
    // (pitch from slightly-above down to under the drone, yaw up to look behind)
    const phi = THREE.MathUtils.clamp(Math.PI / 2 - 0.32 + look.pitch, 0.12, 2.85);
    const theta = flight.yaw + look.yaw;
    const off = tmpV.setFromSphericalCoords(14.5, phi, theta);
    const desired = drone.position.clone().add(off);
    // keep some ground clearance so looking up from below doesn't clip the terrain
    if (desired.y < 2.2 && flight.pos.y > 4) desired.y = 2.2;
    camChase.position.lerp(desired, 1 - Math.exp(-8 * dt));
    camChase.lookAt(drone.position.clone().addScaledVector(fwd, 6).add(new THREE.Vector3(0, 1.5, 0)));
  } else if (camMode === 1) {
    noseCamUpdate();
    // target box projection
    projectTargetBox();
  }
}
// ---------- mouse free-look (Ace Combat style: drag to orbit the chase camera) ----------
const look = { yaw: 0, pitch: 0, dragging: false, id: null, lx: 0, ly: 0 };
canvas.addEventListener('pointerdown', e => {
  if (isTouch || camMode !== 0) return;               // mobile uses the joystick, nose cam has no look
  look.dragging = true; look.id = e.pointerId;
  look.lx = e.clientX; look.ly = e.clientY;
});
addEventListener('pointermove', e => {
  if (!look.dragging || e.pointerId !== look.id) return;
  look.yaw = THREE.MathUtils.clamp(look.yaw + (e.clientX - look.lx) * 0.0075, -2.7, 2.7);
  // drag down = camera dives under the drone looking up; drag up = bird's-eye view
  look.pitch = THREE.MathUtils.clamp(look.pitch + (e.clientY - look.ly) * 0.006, -1.05, 1.45);
  look.lx = e.clientX; look.ly = e.clientY;
});
const lookEnd = e => {
  if (e.pointerId !== look.id) return;
  look.dragging = false; look.id = null;
};
addEventListener('pointerup', lookEnd);
addEventListener('pointercancel', lookEnd);
addEventListener('blur', () => { look.dragging = false; look.id = null; });

function getActiveCam() {
  if (S.phase === 'over') return camChase;
  return camMode === 1 ? noseCam : camChase;
}

const projV = new THREE.Vector3();
function projectTargetBox() {
  projV.copy(Z.RADAR); projV.y = 40;
  projV.project(noseCam);
  const visible = projV.z < 1 && Math.abs(projV.x) < 0.92 && Math.abs(projV.y) < 0.92;
  tgtBoxEl.style.display = visible ? 'block' : 'none';
  if (visible) {
    tgtBoxEl.style.left = ((projV.x * 0.5 + 0.5) * 100) + '%';
    tgtBoxEl.style.top = ((-projV.y * 0.5 + 0.5) * 100) + '%';
  }
}

function resizeGame() {
  renderer.setPixelRatio(renderPixelRatio());
  renderer.setSize(innerWidth, innerHeight);
  camChase.aspect = noseCam.aspect = innerWidth / innerHeight;
  camChase.updateProjectionMatrix();
  noseCam.updateProjectionMatrix();
  const rtWidth = innerWidth < 700 ? 512 : 640;
  const rtHeight = innerWidth < 700 ? 288 : 360;
  rt.setSize(rtWidth, rtHeight);
  opScene.userData.cam.aspect = rtWidth / rtHeight;
  opScene.userData.cam.updateProjectionMatrix();
}
addEventListener('resize', resizeGame);

// Test/debug state is exposed only when explicitly requested with ?debug=1.
if (new URLSearchParams(location.search).get('debug') === '1') {
  window.__dbg = { flight, S, spawnExplosion, destroyDrone, colliders, Z, scene, spawnMissile, camChase,
    readInput, spawnSeaJet: () => spawnSeaJet(), seaJets, tracers,
    cram: () => ({ engaged: cramEngaged, sites: cramSites, range: CRAM_RANGE, altMax: CRAM_ALT_MAX }) };
}

animate();
