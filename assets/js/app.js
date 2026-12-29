import { createLandscape } from './landscape.js?v=sky-2';
import { buildTourRoute, sampleTour } from './guidedTour.js';
import * as THREE from 'three';
import { buildPlanWalls } from './planWalls.js?v=terrace-1';
import { OrbitControls } from './controls/OrbitControls.js';
import { GLTFLoader } from './GLTFLoader.js';
import { MeshoptDecoder } from './meshopt_decoder.module.js';
import { RoomEnvironment } from './environments/RoomEnvironment.js';

/* ============================================================
   Setup
============================================================ */
const viewportEl = document.getElementById('viewport');

const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.innerWidth <= 768;

const renderer = new THREE.WebGLRenderer({ antialias: !isMobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(isMobile ? Math.min(window.devicePixelRatio, 1.5) : Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.55;
renderer.shadowMap.enabled = !isMobile;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
viewportEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14171c);
const planWalls = new THREE.Group();
scene.add(planWalls);
scene.fog = new THREE.Fog(0x14171c, 30, 90);

// Environment lighting for realistic PBR materials
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

// Key + fill lights
const hemi = new THREE.HemisphereLight(0xf4f1ea, 0x2a2e35, 0.35);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4e5, 0.85);
sun.position.set(8, 12, 6);
sun.castShadow = !isMobile;
sun.shadow.mapSize.set(isMobile ? 512 : 2048, isMobile ? 512 : 2048);
sun.shadow.camera.near = 0.5;
sun.shadow.camera.far = 60;
sun.shadow.camera.left = -20;
sun.shadow.camera.right = 20;
sun.shadow.camera.top = 20;
sun.shadow.camera.bottom = -20;
sun.shadow.bias = -0.0005;
scene.add(sun);
const updateLandscape = createLandscape(scene, sun, hemi, renderer);

/* ============================================================
   Cameras
============================================================ */
const perspCamera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.05, 500);
perspCamera.position.set(6, 3.2, 6);

const orthoCamera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 500);
orthoCamera.position.set(0, 30, 0);
orthoCamera.up.set(0, 0, -1);
orthoCamera.lookAt(0, 0, 0);

let activeCamera = perspCamera;

/* ============================================================
   Controls
============================================================ */
const orbitControls = new OrbitControls(perspCamera, renderer.domElement);
orbitControls.enableDamping = true;
orbitControls.dampingFactor = 0.08;
orbitControls.minDistance = 0.5;
orbitControls.maxDistance = 60;
orbitControls.maxPolarAngle = Math.PI * 0.495;
orbitControls.target.set(0, 1, 0);

const planControls = new OrbitControls(orthoCamera, renderer.domElement);
planControls.enableRotate = false;
planControls.enableDamping = true;
planControls.dampingFactor = 0.1;
planControls.target.set(0, 0, 0);
planControls.enabled = false;

/* ============================================================
   Loading model
============================================================ */
let modelRoot = null;
let modelBounds = new THREE.Box3();
let modelCenter = new THREE.Vector3();
let modelSize = new THREE.Vector3();
// Finished slab elevations in appartement.glb, in metres. The upper level is split.
const floors = [
  { markers: [[4,-6.15],[6,-4.7],[4.55,-8.7],[1.4,-9],[3.55,-11],[1.7,-13.7],[4,-13.7]],
    heights: [1.283], start: [3.535, -8.03], yaw: -0.6 },
  { markers: [[1.5,-3.5],[5.55,-3.5],[2.73,-6.14],[2.73,-9.57],[1.45,-12.45],[3.85,-12],[5.7,-14]],
    heights: [5.372, 5.016], start: [1.5, -3.5], yaw: -1.15,
    rear: { start: [3.5, -12], yaw: 0 } },
  { markers: [[3.5,-3.6],[4.7,-7],[2.85,-9.57],[4,-13.3]],
    heights: [8.395], start: [2.73, -9.57], yaw: -1.57 }
];
// Intermediate platforms have their own walkable elevation. The first
// opens into the split-level bedroom beside the lower staircase.
const landings = [2.705, 4.305, 6.083, 7.683].map((height, i) => ({
  heights: [height], start: [0.8, i % 2 ? -9.57 : -6.14],
  yaw: i % 2 ? -2.35 : 0, markers: i === 0 ? [[0.8,-6.14],[0.85,-4.65],[1.6,-2.4]] : []
}));
const parking = { heights: [0.127], start: [6.23,-0.85], yaw: 0,
  markers: [[2.6,-2.5],[4,-1.15],[6.23,-0.85]] };
const bedroom = landings[0];
const walkLevels = [...floors, ...landings, parking];
let floor = floors[0];
let entry = floor;
// Static GLB bounds let us reject off-ray meshes before testing triangles.
const walkBounds = new WeakMap();
function walkHits(ray, targets) {
  return ray.intersectObjects(targets.filter(mesh => {
    const box = walkBounds.get(mesh);
    return !box || ray.ray.intersectsBox(box);
  }), false);
}
const walkRay = new THREE.Raycaster();
function floorBelow(x, z) {
  walkRay.set(new THREE.Vector3(x, floor.heights[0] + 1.65, z), new THREE.Vector3(0, -1, 0));
  walkRay.far = 2.2;
  const hit = walkHits(walkRay, floor.targets)[0];
  return hit && isFloorHit(hit) ? hit.point : null;
}

const raycastTargets = [];
// Source handles exported in appartement.glb. Multi-material pieces inherit
// the handle from their parent, including unnamed table and chair parts.
const furnitureMeshes = new Set();
const furnitureRanges = [
  [899, 901], [5805, 5807], // dressing stool bases, bodies and seat cushions
  [2373, 2442], // dining chairs, table, place settings and centrepiece
  [3691, 3711], // both sections of the sofa
  [3808, 3937], [4058, 4087], // upholstered bed, rug and bedside units
  [4165, 4234], // walnut bedroom suite
  [4523, 4558], [4580, 4733] // stone bedroom suite and bedside objects
];

function isFurniture(mesh) {
  for (let node = mesh; node; node = node.parent) {
    const id = node.userData.sourceHandle;
    if (id != null && furnitureRanges.some(([first, last]) => id >= first && id <= last)) return true;
  }
  return false;
}

// Render a small shell of this apartment while the complete GLB is decoding.
// The preview is optional and never blocks the full loader.
let preview = null;
async function showExterior() {
  if (!window.DecompressionStream) return;
  const response = await fetch('assets/exterior.bin');
  if (!response.ok || modelRoot) return;
  const bytes = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if (modelRoot) return;
  const result = await new GLTFLoader().parseAsync(bytes, 'assets/');
  if (modelRoot) return;
  preview = result.scene;
  scene.add(preview);
  modelBounds.setFromObject(preview);
  modelBounds.getCenter(modelCenter);
  modelBounds.getSize(modelSize);
  frameOrbitCamera();
}
showExterior().catch(() => { /* The full model loads independently. */ });

// Keep the shader's light count fixed as the camera moves. The source
// fixtures have limited range, so nearby lights matter most in Walk mode.
const spotFixtures = [], pointFixtures = [];
const lastLightPosition = new THREE.Vector3(Infinity, Infinity, Infinity);
function updateFixtures() {
  const focus = currentMode === 'walk' ? perspCamera.position :
    currentMode === 'plan' ? planControls.target : orbitControls.target;
  if (focus.distanceToSquared(lastLightPosition) < 0.36) return;
  lastLightPosition.copy(focus);
  for (const fixtures of [spotFixtures, pointFixtures]) {
    const limit = fixtures === spotFixtures ? 12 : 4;
    for (const fixture of fixtures) fixture.distanceSq = focus.distanceToSquared(fixture.position);
    fixtures.sort((a, b) => a.distanceSq - b.distanceSq);
    fixtures.forEach(({ light }, i) => { light.visible = i < limit; });
  }
}

const gltfLoader = new GLTFLoader();
gltfLoader.setMeshoptDecoder(MeshoptDecoder);
gltfLoader.load(
  'assets/appartement.glb',
  (gltf) => {
    modelRoot = gltf.scene;
    if (preview) {
      scene.remove(preview);
      preview.traverse(obj => {
        if (!obj.isMesh) return;
        obj.geometry.dispose();
        obj.material.map?.dispose();
        obj.material.dispose();
      });
      preview = null;
    }
    modelRoot.updateMatrixWorld(true);
    renderer.shadowMap.needsUpdate = true;
    modelRoot.traverse((obj) => {
      // Keep imported fixtures local so light doesn't accumulate across floors.
      if (obj.isSpotLight || obj.isPointLight) {
        const fixtures = obj.isSpotLight ? spotFixtures : pointFixtures;
        fixtures.push({light: obj, position: new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld)});
        obj.intensity *= obj.isSpotLight ? 0.009 : 0.035;
        obj.distance = obj.isSpotLight ? 4.2 : 2.8;
        if (obj.isSpotLight) obj.penumbra = 0.65;
      }
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        raycastTargets.push(obj);
        if (obj.material) {
          obj.material.side = THREE.FrontSide;
        }
        if (isFurniture(obj)) furnitureMeshes.add(obj);
      }
    });
    scene.add(modelRoot);

    const bounds = raycastTargets.map(mesh => new THREE.Box3().setFromObject(mesh));
    raycastTargets.forEach((mesh, i) => walkBounds.set(mesh, bounds[i]));
    modelBounds.makeEmpty();
    for (const box of bounds) modelBounds.union(box);
    modelBounds.getCenter(modelCenter);
    modelBounds.getSize(modelSize);
    for (const level of walkLevels) {
      level.targets = raycastTargets.filter((mesh, i) =>
        bounds[i].max.y >= Math.min(...level.heights) - 0.1 &&
        bounds[i].min.y <= level.heights[0] + 1.65);
    }
    document.getElementById('floorSelectorBtn').disabled = false;
    frameOrbitCamera();
    frameOrthoCamera();
    initFurnitureToggle();

    document.getElementById('toolbar').inert = false;
    showFloorSpots();
  },
  undefined,
  (err) => {
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.textContent = 'The apartment could not load. Refresh to try again.';
    viewportEl.replaceChildren(message);
    console.error('GLB load failed', err);
  }
);

function frameOrbitCamera(keepAngle = false) {
  const direction = keepAngle
    ? perspCamera.position.clone().sub(orbitControls.target).normalize()
    : new THREE.Vector3(perspCamera.aspect < 0.8 ? 0.24 : 0.8, 0.54, 1).normalize();
  const right = new THREE.Vector3().crossVectors(perspCamera.up, direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right);
  const halfFov = Math.tan(THREE.MathUtils.degToRad(perspCamera.fov / 2));
  const verticalSpace = Math.max(0.48, 1 - 2 * viewMargin() / window.innerHeight);
  let distance = 0;
  // Fit every bounding-box corner in perspective without stretching the building.
  for (const x of [-.5,.5]) for (const y of [-.5,.5]) for (const z of [-.5,.5]) {
    const corner = new THREE.Vector3(x,y,z).multiply(modelSize);
    const span = Math.max(Math.abs(corner.dot(right)) / (perspCamera.aspect * .9),
      Math.abs(corner.dot(up)) / verticalSpace);
    distance = Math.max(distance, corner.dot(direction) + span / halfFov);
  }
  orbitControls.maxDistance = Math.max(60, distance * 1.3);
  perspCamera.position.copy(modelCenter).addScaledVector(direction, distance);
  orbitControls.target.copy(modelCenter);
  orbitControls.update();
}

function viewMargin() {
  return Math.min(window.innerHeight * .26, window.innerHeight <= 500 ? 72 : 94);
}

function currentPlan() {
  // Both wings belong to the same plan. The lower split bedroom is
  // above the parking bay but belongs to the main living level.
  const plan = floor === bedroom || floor === landings[1] ? floors[0] :
    landings.includes(floor) ? floors[1] : floor;
  return plan;
}

function planSlice(plan, attach) {
  const cameraY = modelBounds.max.y + 2;
  const bottom = plan === floors[0] || plan === parking ? 0.04 : Math.min(...plan.heights) - 0.09;
  // The terrace parapets are only 0.91 m high. Cut below their coping.
  const cut = plan === floors[2] ? plan.heights[0] + 0.65 :
    plan === floors[0] ? bedroom.heights[0] + 1.12 :
    plan === parking ? 1.12 : Math.max(...plan.heights) + 1.12;
  if (attach) {
    planWalls.clear();
    if (!plan.wallCaps) {
      plan.wallCaps = buildPlanWalls(raycastTargets, cut, plan === floors[2]);
      addPlanStairs(plan.wallCaps, plan);
    }
    planWalls.add(plan.wallCaps);
  }
  return {cameraY, bottom, cut};
}

// Cut horizontally through the walls, above the furniture. Keep both
// first-floor slab heights, but exclude the storey below the open gallery.
function frameOrthoCamera() {
  const aspect = window.innerWidth / window.innerHeight;
  const plan = currentPlan();
  const depth = modelSize.z;
  const centerZ = modelCenter.z;
  const halfH = Math.max(depth, modelSize.x / aspect) * 0.5;
  const margin = viewMargin();
  const height = halfH / (1 - 2 * margin / window.innerHeight);
  orthoCamera.left = -height * aspect;
  orthoCamera.right = height * aspect;
  orthoCamera.top = height;
  orthoCamera.bottom = -height;
  orthoCamera.zoom = 1;

  const {cameraY, bottom, cut} = planSlice(plan, currentMode === 'plan');
  orthoCamera.near = cameraY - cut;
  orthoCamera.far = cameraY - bottom;
  orthoCamera.position.set(modelCenter.x, cameraY, centerZ);
  planControls.target.set(modelCenter.x, bottom, centerZ);
  orthoCamera.updateProjectionMatrix();
  planControls.update();
  orthoCamera.updateMatrixWorld();
}

function positionWalkStart() {
  const [x, z] = entry.start;
  perspCamera.position.set(x, (floorBelow(x, z)?.y ?? floor.heights[0]) + 1.65, z);
  yaw = entry.yaw;
  pitch = -0.19;
  applyLookRotation();
}
let yaw = Math.PI;
let pitch = 0;

/* ============================================================
   Nav spots — Matterport-style click-to-move floor markers.
   Use measured X/Z positions near stair landings and open room areas.
============================================================ */
const navGroup = new THREE.Group();
scene.add(navGroup);
let navSpots = []; // { position: Vector3, mesh: THREE.Mesh }

function isFloorHit(hit) {
  if (floor === parking && (hit.point.z < -5.4 || (hit.point.x > 5.1 && hit.point.z < -1.6))) return false;
  if (!floor.heights.some(y => Math.abs(hit.point.y - y) < 0.10)) return false;
  if (!hit.face) return true;
  const nMatrix = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
  const worldNormal = hit.face.normal.clone().applyMatrix3(nMatrix).normalize();
  return worldNormal.y > 0.55;
}

function showFloorSpots() {
  if (hoveredSpot) hoveredSpot.userData.hoverTarget = 0;
  hoveredSpot = null;
  navGroup.clear();
  const cacheKey = furnitureVisible ? 'furnishedSpots' : 'emptySpots';
  navSpots = floor[cacheKey] ??= generateNavSpots();
  for (const spot of navSpots) navGroup.add(spot.group);
  navGroup.visible = currentMode === 'walk';
}

function generateNavSpots() {
  const kept = floor.markers.map(([x, z]) => floorBelow(x, z)).filter(Boolean);

  const ringGeo = new THREE.RingGeometry(0.16, 0.22, isMobile ? 20 : 32);
  ringGeo.rotateX(-Math.PI / 2);
  const dotGeo = new THREE.CircleGeometry(0.055, 20);
  dotGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false });
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false });
  // Invisible, generously sized disc used only for raycasting so hover/click
  // doesn't require pixel-perfect aim at the thin visual ring
  const hitGeo = new THREE.CircleGeometry(0.42, 16);
  hitGeo.rotateX(-Math.PI / 2);
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });

  return kept.map((p) => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(ringGeo, ringMat.clone());
    const dot = new THREE.Mesh(dotGeo, dotMat.clone());
    const hitArea = new THREE.Mesh(hitGeo, hitMat.clone());
    hitArea.position.y = 0.002;
    g.add(ring, dot, hitArea);
    g.position.set(p.x, p.y + 0.012, p.z);
    g.renderOrder = 5;
    g.userData.basePos = p.clone();
    g.userData.hoverT = 0;
    g.userData.hoverTarget = 0;
    return { position: p, group: g };
  });
}

/* ============================================================
   Mode switching: dollhouse(orbit) / walk / plan
============================================================ */
const modeButtons = document.querySelectorAll('.tool-btn[data-mode]');
const walkHintEl = document.getElementById('walkHint');
let walkHintTimer;
function hideWalkHint() {
  clearTimeout(walkHintTimer);
  walkHintEl.classList.remove('show');
}
function showEntranceHint() {
  hideWalkHint();
  walkHintEl.classList.add('show');
  walkHintTimer = setTimeout(hideWalkHint, 3500);
}
window.addEventListener('pointerdown', hideWalkHint, true);
window.addEventListener('wheel', hideWalkHint, {capture:true, passive:true});
window.addEventListener('keydown', hideWalkHint, true);
let currentMode = 'orbit';
const clock = new THREE.Clock();

function setMode(mode) {
  walkZoom.hidden = mode !== 'walk';
  if (mode !== 'walk' || currentMode !== 'walk') resetWalkZoom();
  else setPan(false);
  if (mode !== 'walk') { glide = null; walkStarted = false; }
  currentMode = mode;
  planWalls.visible = mode === 'plan';
  stopTour();
  modeButtons.forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });

  orbitControls.enabled = mode === 'orbit';
  planControls.enabled = mode === 'plan';
  navGroup.visible = mode === 'walk';
  hideWalkHint();
  if (measureActive) btnMeasure.click();
  renderer.domElement.style.cursor = measureActive ? 'crosshair' : (mode === 'walk' ? 'grab' : 'default');
  cursorHotspot.visible = false;
  if (mode !== 'walk') {
    if (hoveredSpot) { hoveredSpot.userData.hoverTarget = 0; hoveredSpot = null; }
  }

  if (mode === 'orbit') {
    activeCamera = perspCamera;
    if (modelRoot) frameOrbitCamera();
  } else if (mode === 'plan') {
    activeCamera = orthoCamera;
    if (modelRoot) frameOrthoCamera();
  } else if (mode === 'walk') {
    activeCamera = perspCamera;
    if (modelRoot && !walkStarted) { positionWalkStart(); walkStarted = true; }
  }
}
let walkStarted = false;

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.mode === 'walk' && modelRoot) approachEntrance();
    else setMode(btn.dataset.mode);
  });
});

// Right-hand entrance beside the carport, in model coordinates.
const entrance = new THREE.Vector3(6.23, 1.777, 0.35);
function approachEntrance() {
  const start = perspCamera.position.clone();
  const rotation = perspCamera.quaternion.clone();
  // A rear, overhead or indoor viewpoint has no clear line to the front.
  if (currentMode !== 'orbit' || start.z < 0.2 || start.y > 16) {
    start.set(7.3, 3.6, 9);
    rotation.setFromRotationMatrix(new THREE.Matrix4().lookAt(
      start, new THREE.Vector3(5.8, 2.5, -2), UP_AXIS));
  }
  selectLevel(3);
  walkStarted = true;
  setMode('walk');
  showEntranceHint();
  showFloorSpots();
  navGroup.visible = false;
  const path = new THREE.CubicBezierCurve3(start,
    new THREE.Vector3(start.x, start.y, Math.max(start.z, 6)),
    new THREE.Vector3(entrance.x, entrance.y, 4.5), entrance);
  glide = { entrancePath: path, rotation, t0: performance.now(), duration: 4800 };
}

function updateEntrance(t) {
  const u = THREE.MathUtils.clamp(t, 0, 1);
  // Spend the final part of the move easing towards the bottom step.
  const progress = 1 - (1 - u) ** 3 * (1 + 3 * u);
  const pos = glide.entrancePath.getPointAt(progress);
  perspCamera.position.copy(pos);
  perspCamera.lookAt(6.16, 1.04, -3.25);
  perspCamera.quaternion.slerp(glide.rotation, 1 - THREE.MathUtils.smoothstep(u, 0, 0.5));
  const view = new THREE.Euler().setFromQuaternion(perspCamera.quaternion, 'YXZ');
  yaw = view.y;
  pitch = view.x;
  if (u >= 1) {
    glide = null;
    navGroup.visible = true;
  }
}

/* ---- Free-roaming cursor hotspot: a white ring that follows the mouse
   across ANY surface (floor, wall, furniture) in Walk mode, oriented to
   whatever it's resting on — like Matterport's hover indicator. ---- */
const cursorHotspotGeo = new THREE.RingGeometry(0.1, 0.14, 28);
cursorHotspotGeo.rotateX(-Math.PI / 2);
const cursorHotspotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
const cursorHotspot = new THREE.Mesh(cursorHotspotGeo, cursorHotspotMat);
cursorHotspot.visible = false;
cursorHotspot.renderOrder = 6;
scene.add(cursorHotspot);
const UP_AXIS = new THREE.Vector3(0, 1, 0);

function placeCursorHotspot(hit) {
  cursorHotspot.visible = true;
  const nMatrix = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
  const worldNormal = hit.face ? hit.face.normal.clone().applyMatrix3(nMatrix).normalize() : UP_AXIS;
  cursorHotspot.position.copy(hit.point).addScaledVector(worldNormal, 0.01);
  cursorHotspot.quaternion.setFromUnitVectors(UP_AXIS, worldNormal);
}

/* ---- Walk mode: drag to look, click a nav spot (or any surface) to move ---- */
let isDragging = false;
let dragMoved = false;
let dragStart = { x: 0, y: 0 };
let walkPointer = null;
let dragOrigin;
const LOOK_SENS = 0.0035;

// Change magnification without moving the viewer or altering floor height.
const walkZoom = document.getElementById('walkZoom');
const walkPan = document.getElementById('walkPan');
const walkInstructions = document.getElementById('walkInstructions');
const touchTips = navigator.maxTouchPoints > 0;
const stairTip = document.getElementById('stairTip');
const panTip = document.getElementById('panTip');
if (touchTips) document.getElementById('stairAction').textContent = 'Tap stairs for the next landing';
const panOffset = new THREE.Vector2();
let panEnabled = false;
function setPan(enabled) {
  panEnabled = enabled;
  walkPan.setAttribute('aria-pressed', String(enabled));
  stairTip.hidden = enabled;
  panTip.hidden = !enabled;
  walkInstructions.textContent = enabled
    ? (touchTips ? 'Two-finger drag to look around' : 'Right-drag to look around')
    : 'Drag to look around';
  panTip.textContent = touchTips ? 'Drag to pan \u00b7 Pinch to zoom' : 'Drag to pan \u00b7 Scroll to zoom';
  cursorHotspot.visible = false;
  renderer.domElement.style.cursor = enabled ? 'move' : 'grab';
  if (!enabled) {
    panOffset.set(0, 0);
    perspCamera.clearViewOffset();
  }
}
function panView(dx, dy) {
  const w = window.innerWidth, h = window.innerHeight;
  panOffset.x = THREE.MathUtils.clamp(panOffset.x - dx / w, -1.5, 1.5);
  panOffset.y = THREE.MathUtils.clamp(panOffset.y - dy / h, -1.5, 1.5);
  perspCamera.setViewOffset(w, h, panOffset.x * w, panOffset.y * h, w, h);
}
walkPan.addEventListener('click', () => setPan(!panEnabled));
const zoomReset = document.getElementById('zoomReset');
const zoomIn = document.getElementById('zoomIn');
const zoomOut = document.getElementById('zoomOut');
const touches = new Map();
let zoomTarget = 1;
function setWalkZoom(value) {
  zoomTarget = THREE.MathUtils.clamp(value, 0.7, 4);
  zoomIn.disabled = zoomTarget >= 4;
  zoomOut.disabled = zoomTarget <= 0.7;
  zoomReset.textContent = Number(zoomTarget.toFixed(1)) + '×';
}
function resetWalkZoom() {
  setPan(false);
  touches.clear();
  walkPointer = null;
  isDragging = false;
  setWalkZoom(1);
  perspCamera.zoom = 1;
  perspCamera.updateProjectionMatrix();
}
function updateWalkZoom(dt) {
  if (perspCamera.zoom === zoomTarget) return;
  const next = THREE.MathUtils.damp(perspCamera.zoom, zoomTarget, 16, dt);
  perspCamera.zoom = Math.abs(next - zoomTarget) < 0.001 ? zoomTarget : next;
  perspCamera.updateProjectionMatrix();
}
zoomIn.addEventListener('click', () => setWalkZoom(zoomTarget * 1.25));
zoomOut.addEventListener('click', () => setWalkZoom(zoomTarget / 1.25));
zoomReset.addEventListener('click', resetWalkZoom);
renderer.domElement.addEventListener('wheel', e => {
  if (currentMode !== 'walk') return;
  e.preventDefault();
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
  const delta = e.deltaY * unit * (e.ctrlKey ? 0.012 : 0.002);
  setWalkZoom(zoomTarget * Math.exp(-THREE.MathUtils.clamp(delta, -0.5, 0.5)));
}, { passive: false });

function pinchDistance() {
  const [a,b] = touches.values();
  return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
}

function applyLookRotation() {
  perspCamera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
}

let alternateDrag = false;
function dragWalkView(dx, dy, alternate) {
  if (alternate !== panEnabled) {
    panView(dx, dy);
    return;
  }
  const sensitivity = LOOK_SENS / perspCamera.zoom;
  yaw += dx * sensitivity;
  pitch = THREE.MathUtils.clamp(pitch + dy * sensitivity, -1.3, 1.3);
  applyLookRotation();
}

renderer.domElement.addEventListener('contextmenu', e => {
  if (currentMode === 'walk') e.preventDefault();
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (currentMode === 'walk' && e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size > 1) {
      // Neither finger ending a pinch should trigger a walk or stair click.
      walkPointer = null;
      isDragging = false;
      return;
    }
  }
  if (currentMode !== 'walk' || glide?.stairs || glide?.entrancePath) return;
  if (!e.isPrimary || (e.button !== 0 && e.button !== 2)) return;
  alternateDrag = e.button === 2 || e.shiftKey;
  walkPointer = e.pointerId;
  dragOrigin = { x: e.clientX, y: e.clientY };
  isDragging = true;
  dragMoved = false;
  dragStart = { x: e.clientX, y: e.clientY };
});

let hoveredSpot = null;
const HOTSPOT_CURSOR_SVG =
  `<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'>` +
  `<circle cx='14' cy='14' r='10' fill='none' stroke='rgb(201,169,97)' stroke-width='2.5'/>` +
  `<circle cx='14' cy='14' r='3' fill='rgb(244,241,234)'/>` +
  `</svg>`;
const HOTSPOT_CURSOR = `url("data:image/svg+xml;base64,${btoa(HOTSPOT_CURSOR_SVG)}") 14 14, pointer`;

window.addEventListener('pointermove', (e) => {
  if (touches.has(e.pointerId)) {
    const prev = touches.get(e.pointerId);
    const distance = touches.size === 2 ? pinchDistance() : 0;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (distance) {
      setWalkZoom(zoomTarget * pinchDistance() / distance);
      // Each finger contributes half of the two-finger midpoint movement.
      if (!glide?.stairs && !glide?.entrancePath) {
        dragWalkView((e.clientX - prev.x) / 2, (e.clientY - prev.y) / 2, true);
      }
      return;
    }
  }
  if (currentMode !== 'walk' || !e.isPrimary) return;

  if (isDragging) {
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    if (Math.hypot(e.clientX - dragOrigin.x, e.clientY - dragOrigin.y) > 6) dragMoved = true;
    if (!dragMoved) return;
    dragWalkView(dx, dy, alternateDrag);
    dragStart = { x: e.clientX, y: e.clientY };
    return;
  }

  if (measureActive || panEnabled || e.pointerType === 'touch' || e.target !== renderer.domElement) return;
  // Not dragging: check whether the cursor is over a nav spot (precise dot),
  // and separately raycast all geometry so the free hotspot ring can follow
  // the mouse across floor, walls, or furniture.
  const rect = renderer.domElement.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
  mouseNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  mouseNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(mouseNDC, perspCamera);
  const hit = raycaster.intersectObjects(navGroup.children, true)[0];
  const spotGroup = hit ? hit.object.parent : null;

  if (spotGroup !== hoveredSpot) {
    if (hoveredSpot) hoveredSpot.userData.hoverTarget = 0;
    hoveredSpot = spotGroup;
    if (hoveredSpot) hoveredSpot.userData.hoverTarget = 1;
  }
  renderer.domElement.style.cursor = hoveredSpot ? HOTSPOT_CURSOR : 'grab';

  if (hoveredSpot) {
    cursorHotspot.visible = false;
  } else if (raycastTargets.length) {
    const surfaceHits = walkHits(raycaster, visibleTargets);
    if (surfaceHits.length) placeCursorHotspot(surfaceHits[0]);
    else cursorHotspot.visible = false;
  }
});

window.addEventListener('pointercancel', (e) => {
  touches.delete(e.pointerId);
  if (walkPointer === e.pointerId) { walkPointer = null; isDragging = false; }
});
window.addEventListener('pointerup', (e) => {
  touches.delete(e.pointerId);
  if (walkPointer !== e.pointerId) return;
  walkPointer = null;
  if (currentMode !== 'walk') { isDragging = false; return; }
  if (!measureActive && isDragging && !dragMoved && !alternateDrag) handleWalkClick(e);
  isDragging = false;
  if (measureActive || panEnabled) return;
  renderer.domElement.style.cursor = hoveredSpot ? HOTSPOT_CURSOR : 'grab';
});

function handleWalkClick(e) {
  if (glide?.stairs) return;
  const rect = renderer.domElement.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
  mouseNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  mouseNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(mouseNDC, perspCamera);

  // Use the same movement profile for visible markers and floor clicks.
  const spotHits = raycaster.intersectObjects(navGroup.children, true);
  const hits = walkHits(raycaster, visibleTargets);
  const hit = hits[0];
  if (hit && followStairHit(hit)) return;
  if (spotHits.length && (!hit || spotHits[0].distance <= hit.distance + 0.05)) {
    walkTo(spotHits[0].object.parent.userData.basePos);
    return;
  }

  if (!hit) return;

  if (isFloorHit(hit)) {
    walkTo(hit.point);
    return;
  }

  // Clicked a wall/furniture/ceiling: walk toward it and stop a bit short,
  // instead of teleporting into (or through) the surface.
  const camXZ = new THREE.Vector2(perspCamera.position.x, perspCamera.position.z);
  const hitXZ = new THREE.Vector2(hit.point.x, hit.point.z);
  const toHit = hitXZ.clone().sub(camXZ);
  const dist = toHit.length();
  if (dist < 0.05) return;
  toHit.normalize();
  const travel = Math.max(Math.min(dist - 0.6, dist * 0.85), Math.min(dist * 0.3, dist));
  const targetXZ = camXZ.addScaledVector(toHit, travel);
  const destination = floorBelow(targetXZ.x, targetXZ.y);
  if (destination) walkTo(destination);
}

let glide = null; // { start, end, t0, duration }

// Centre lines measured on the treads and landings in appartement.glb.
// Each point is a foot position. Both flights turn twice around the stairwell.
const stairPaths = [
  [[3.95,1.283,-6.14],[3.44,1.283,-6.14],[3.14,1.55,-6.14],
   [1.45,2.53,-6.14],[1.15,2.705,-6.14],[0.8,2.705,-6.14],
   [0.8,2.705,-6.55],[0.8,2.88,-6.8],[0.8,4.13,-8.93],
   [0.8,4.305,-9.26],[0.8,4.305,-9.57],[1.25,4.305,-9.57],
   [1.46,4.48,-9.57],[2.37,5.016,-9.57],[2.73,5.016,-9.57]],
  [[2.73,5.372,-6.14],[2.22,5.372,-6.14],[2.07,5.55,-6.14],
   [1.45,5.905,-6.14],[1.15,6.083,-6.14],[0.8,6.083,-6.14],
   [0.8,6.083,-6.55],[0.8,6.26,-6.8],[0.8,7.505,-8.93],
   [0.8,7.683,-9.26],[0.8,7.683,-9.57],[1.25,7.683,-9.57],
   [1.46,7.86,-9.57],[2.37,8.395,-9.57],[2.73,8.395,-9.57]]
];
const gallery = [[2.73,5.016,-9.57],[2.73,5.016,-7.05],
  [2.73,5.194,-6.8],[2.73,5.372,-6.5],[2.73,5.372,-6.14]];

// Project complete flights onto the cut plane, including treads that lie
// above the cut or below the visible slab. Coordinates are in GLB metres.
function addPlanStairs(group, plan) {
  const tiles = [], outlines = [];
  function tread(x1, z1, x2, z2) {
    const a = [x1,0,z1], b = [x1,0,z2], c = [x2,0,z2], d = [x2,0,z1];
    tiles.push(...a,...b,...c,...a,...c,...d);
    outlines.push(...a,...b,...b,...c,...c,...d,...d,...a);
  }
  if (plan === parking || plan === floors[0]) {
    const edges = [-1.59,-1.89,-2.19,-2.83,-3.12,-3.42,-3.73];
    edges.slice(1).forEach((z,i) => tread(5.32,z,6.84,edges[i]));
  }
  if (plan !== parking) {
    const count = plan === floors[0] ? 8 : 4;
    for (let i = 0; i < count; i++)
      tread(1 + i*.305,-6.65,1 + (i+1)*.305,-5.63);
    tread(.29,-6.65,1,-5.63);
    for (let i = 0; i < 8; i++)
      tread(.29,-6.65-(i+1)*.305,1.31,-6.65-i*.305);
    tread(.29,-10.05,1.31,-9.09);
    for (let i = 0; i < 4; i++)
      tread(1.31+i*.305,-10.05,1.31+(i+1)*.305,-9.09);
    if (plan === floors[1]) tread(2.22,-6.95,3.24,-6.65);
  }
  function geometry(vertices) {
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  }
  const style = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false };
  const fill = new THREE.Mesh(geometry(tiles), new THREE.MeshBasicMaterial({ ...style, color: 0xe5dfd5 }));
  const lines = new THREE.LineSegments(geometry(outlines), new THREE.LineBasicMaterial({ ...style, color: 0x776e62 }));
  fill.renderOrder = 22;
  lines.renderOrder = 23;
  group.add(fill, lines);
}

function followStairHit(hit) {
  const p = hit.point;
  if ((floor === parking || floor === floors[0]) && p.x > 5.3 &&
      p.z < -1.53 && p.z > -3.67 && p.y <= 1.3) {
    takeStairs(floor === parking ? 1 : -1);
    return true;
  }
  // The bedroom threshold is on the first turn of the lower stairs.
  if (floor === floors[0] && Math.abs(p.y - 2.695) < 0.05 &&
      p.z > -5.64 && p.x < 5.32) {
    takeStairs(1);
    return true;
  }
  if (floor === parking) return false;
  let obj = hit.object;
  while (obj && obj.userData.sourceHandle == null) obj = obj.parent;
  const id = obj?.userData.sourceHandle;
  if (id === 1579 && floor === floors[1]) {
    takeStairs(perspCamera.position.y - 1.65 < 5.2 ? 1 : -1);
    return true;
  }
  const stairPart = [1042,1045,1046,1306,2076,2367,1049,1530,1551,1804,2059,2087].includes(id);
  if (!stairPart && !/^stair(case|_2)_/i.test(obj?.name || '')) return false;
  const delta = hit.point.y - (perspCamera.position.y - 1.65);
  if (Math.abs(delta) < 0.02) return false;
  takeStairs(Math.sign(delta));
  return true;
}

function entranceSteps() {
  return [[6.23,0.127,-1.52],[6.23,0.29,-1.82],[6.23,0.62,-2.54],
    [6.23,0.95,-3.18],[6.23,1.283,-3.86],[6.23,1.283,-4.65]];
}

function useEntrance(up) {
  const path = entranceSteps();
  path.unshift([6.23,0.127,-0.85]);
  if (!up) {
    path.reverse();
    if (perspCamera.position.z < -5.6) {
      path.unshift([6.12,1.283,-6.14], [6.12,1.283,-5.55]);
    }
  }
  rideStairs(path, up ? 0 : 3, false);
}

// One transition per click. The gallery connects two distinct landing heights.
const stops = [floors[0], landings[0], landings[1], floors[1],
  floors[1], landings[2], landings[3], floors[2]];
function splitFlight(path) {
  return [path.slice(0, 6), path.slice(5, 11), path.slice(10)];
}
const flights = [...splitFlight(stairPaths[0]), gallery, ...splitFlight(stairPaths[1])];

function takeStairs(direction) {
  if (glide?.stairs || glide?.entrancePath) return;
  if (currentMode !== 'walk') setMode('walk');
  const feet = perspCamera.position.y - 1.65;
  if (floor === parking) return direction > 0 ? useEntrance(true) : undefined;
  if (floor === floors[0] && direction < 0) return useEntrance(false);
  const from = floor === floors[1] && feet > 5.2 ? 4 : stops.indexOf(floor);
  const to = from + direction;
  if (!stops[to]) return;
  const path = [...flights[Math.min(from, to)]];
  if (direction < 0) path.reverse();
  if (from === 0 && perspCamera.position.z > -5.6) {
    path.unshift([6.12,1.283,-5.55], [6.12,1.283,-6.14]);
  }
  if (floor === bedroom && perspCamera.position.z > -4.9) {
    path.unshift([0.85,2.692,-4.65], [0.82,2.695,-5.48]);
  }
  const target = floors.indexOf(stops[to]);
  rideStairs(path, target, to === 3);
  glide.stop = to;
  glide.direction = direction;
}

function rideStairs(path, target, rear) {
  stopTour();
  floorSelector.classList.remove('open');
  cursorHotspot.visible = false;
  navGroup.visible = false;
  const points = path.map(([x,y,z]) => new THREE.Vector3(x,y + 1.65,z));
  const start = perspCamera.position.clone();
  // Always start at the current camera position, even for distant steps.
  const distance = start.distanceTo(points[0]);
  if (distance > 0.1) points.unshift(start);
  else points[0] = start;
  const stairs = new THREE.CatmullRomCurve3(points);
  glide = { stairs, target, rear, yaw, heading: yaw, pitch, elapsed: 0,
    duration: 0.32 + stairs.getLength() * 0.53 };
}

function updateStairs(t) {
  const { stairs, target, rear } = glide;
  const u = THREE.MathUtils.clamp(t, 0, 1);
  const progress = walkProgress(u, 0.16);
  const pos = stairs.getPointAt(progress);
  const look = stairs.getPointAt(Math.min(1, progress + 0.065))
    .sub(stairs.getPointAt(Math.max(0, progress - 0.025)));
  const blend = THREE.MathUtils.smoothstep(u, 0, 0.12);
  const angle = Math.atan2(-look.x, -look.z) - glide.heading;
  glide.heading += Math.atan2(Math.sin(angle), Math.cos(angle));
  yaw = THREE.MathUtils.lerp(glide.yaw, glide.heading, blend);
  pitch = THREE.MathUtils.lerp(glide.pitch,
    -0.24 + 0.68 * Math.atan2(look.y, Math.hypot(look.x, look.z)), blend);
  perspCamera.position.copy(pos);
  applyLookRotation();
  const platform = stops[glide.stop];
  const index = landings.indexOf(platform);
  if (index >= 0) {
    // Turn away from the corner so the visitor can see the available paths.
    const facing = index % 2 ? -2.35 : (index === 0 && glide.direction > 0 ? -2.85 : -0.78);
    const turn = facing - yaw;
    const settle = THREE.MathUtils.smoothstep(u, 0.58, 1);
    yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * settle;
    pitch = THREE.MathUtils.lerp(pitch, -0.32, settle);
    applyLookRotation();
  }
  if (u < 1) return;
  glide = null;
  if (index >= 0) selectLanding(index);
  else selectLevel(target, rear);
  showFloorSpots();
}

function selectLanding(index) {
  const platform = landings[index];
  if (platform === bedroom) {
    selectLevel(0);
    floor = entry = bedroom;
  } else {
    floor = entry = platform;
    for (const opt of floorOptions) opt.classList.remove('active');
    document.getElementById('floorSelectorLabel').textContent = 'Landing ' + (index + 1);
  }
}

// Integrate a smooth acceleration ramp, cruise, and matching deceleration.
// Short ramps avoid a long pause at either end of a walk.
function walkProgress(t, ramp) {
  if (t > 0.5) return 1 - walkProgress(1 - t, ramp);
  if (t >= ramp) return (t - ramp / 2) / (1 - ramp);
  const u = t / ramp;
  return ramp * u * u * u * (1 - u / 2) / (1 - ramp);
}

function walkTo(point) {
  const start = perspCamera.position.clone();
  const end = new THREE.Vector3(point.x, point.y + 1.65, point.z);
  // A click across the split level ends at the connecting landing.
  if (floor === floors[1] && Math.abs(end.y - start.y) > 0.2) {
    takeStairs(Math.sign(end.y - start.y));
    return;
  }
  const distance = start.distanceTo(end);
  if (distance < 0.025) { glide = null; return; }
  const duration = Math.max(0.32, 0.22 + distance / 2.65);
  const ramp = Math.min(0.34, 0.22 / duration);
  const incoming = glide?.velocity?.clone() ?? new THREE.Vector3();
  incoming.clampLength(0, Math.min(2.65, distance * 6));
  glide = { start, end, duration, ramp, incoming, elapsed: 0,
    velocity: incoming.clone(), previous: start.clone() };
}

function updateGlide(dt) {
  if (!glide) return;
  if (glide.entrancePath) return updateEntrance((performance.now() - glide.t0) / glide.duration);
  if (dt <= 0) return;
  if (glide.stairs) {
    glide.elapsed += dt;
    return updateStairs(glide.elapsed / glide.duration);
  }
  const move = glide;
  move.elapsed += dt;
  const t = Math.min(1, move.elapsed / move.duration);
  const pos = perspCamera.position;
  const progress = walkProgress(t, move.ramp);
  pos.lerpVectors(move.start, move.end, progress);
  // Carry the previous stride through acceleration, then account for the
  // distance it covered so we still stop exactly on the selected point.
  const u = Math.min(1, t / move.ramp);
  const carry = u - u * u * u * (1 - u / 2);
  pos.addScaledVector(move.incoming, move.duration * move.ramp * (carry - progress / 2));
  move.velocity.subVectors(pos, move.previous).divideScalar(dt);
  move.previous.copy(pos);
  if (t >= 1) glide = null;
}

/* ============================================================
   Compass readout
============================================================ */
const compassNeedle = document.getElementById('compassNeedle');

const compassNorth = document.getElementById('compassNorth');
const cameraRight = new THREE.Vector3();
let lastNorthAngle;

function updateCompass() {
  // Model north is -Z. Camera right stays horizontal even in a top-down view.
  activeCamera.updateWorldMatrix(true, false);
  cameraRight.setFromMatrixColumn(activeCamera.matrixWorld, 0);
  const angle = Math.atan2(-cameraRight.z, cameraRight.x);
  if (angle === lastNorthAngle) return;
  lastNorthAngle = angle;
  compassNeedle.setAttribute('transform', 'rotate(' + THREE.MathUtils.radToDeg(angle) + ' 30 30)');
  compassNorth.setAttribute('x', 30 + 20 * Math.sin(angle));
  compassNorth.setAttribute('y', 30 - 20 * Math.cos(angle));
}

/* ============================================================
   Measure tool — persistent multi-measurement with floating
   distance labels (stays visible until cleared, and you can take
   several measurements in a row instead of just one at a time).
============================================================ */
const btnMeasure = document.getElementById('btnMeasure');
const measureToast = document.getElementById('measureToast');
const clearMeasurementsBtn = document.getElementById('clearMeasurements');
let measureActive = false;
const measureKind = document.getElementById('measureKind');
const measureMessage = document.getElementById('measureMessage');
measureKind.addEventListener('change', cancelPoint);
const measurements = [];
const raycaster = new THREE.Raycaster();
const mouseNDC = new THREE.Vector2();
const measureRay = new THREE.Raycaster();
const overlay = { color:0x32e2ff, depthTest:false, depthWrite:false, transparent:true, toneMapped:false };
const rulerMaterial = new THREE.LineBasicMaterial(overlay);
const markerMaterial = new THREE.PointsMaterial({...overlay, size:8, sizeAttenuation:false});
let pending = null, press = null;

function promptMeasure(message) {
  measureKind.hidden = currentMode !== 'walk';
  measureMessage.textContent = message || (pending ? 'Select the second point' :
    currentMode === 'walk' ? 'Pick two points' : currentMode === 'plan' ? 'Select two points · Plan distance' : 'Select two points · 3D distance');
  clearMeasurementsBtn.classList.toggle('show', !!pending || measurements.length > 0);
}

function cancelPoint() {
  press = null;
  if (pending) {
    scene.remove(pending.marker);
    pending.marker.geometry.dispose();
    pending = null;
  }
  promptMeasure();
}

btnMeasure.addEventListener('click', () => {
  if (!measureActive) {
    stopTour();
    if (!glide?.stairs && !glide?.entrancePath) glide = null;
    if (autoRotate) btnRotate.click();
  }
  measureActive = !measureActive;
  cancelPoint();
  btnMeasure.classList.toggle('active', measureActive);
  btnMeasure.setAttribute('aria-pressed', String(measureActive));
  measureToast.classList.toggle('show', measureActive);
  cursorHotspot.visible = false;
  if (currentMode === 'walk') {
    navGroup.visible = !measureActive && !glide;
    hideWalkHint();
  }
  renderer.domElement.style.cursor = measureActive ? 'crosshair' :
    currentMode === 'walk' ? (panEnabled ? 'move' : 'grab') : 'default';
});

function pickDimension(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  mouseNDC.set(2*(e.clientX-rect.left)/rect.width-1, 1-2*(e.clientY-rect.top)/rect.height);
  if (Math.max(Math.abs(mouseNDC.x),Math.abs(mouseNDC.y)) > 1) return;
  activeCamera.updateMatrixWorld();
  measureRay.setFromCamera(mouseNDC,activeCamera);
  const hits = walkHits(measureRay,visibleTargets);
  if (currentMode === 'plan') {
    planWalls.updateMatrixWorld(true);
    measureRay.intersectObject(planWalls,true,hits);
  }
  // The camera clips by view depth, not distance along an oblique ray.
  const view = new THREE.Vector3();
  const hit = hits.find(h => {
    if (!h.object.isMesh) return false;
    for (let node=h.object; node; node=node.parent) if (!node.visible) return false;
    const mat = Array.isArray(h.object.material) ? h.object.material[h.face.materialIndex] : h.object.material;
    if (!mat?.visible || mat.opacity === 0) return false;
    const depth = -view.copy(h.point).applyMatrix4(activeCamera.matrixWorldInverse).z;
    return depth >= activeCamera.near && depth <= activeCamera.far;
  });
  if (hit && currentMode === 'walk') {
    const mat = Array.isArray(hit.object.material) ? hit.object.material[hit.face.materialIndex] : hit.object.material;
    if ((mat.transparent && mat.opacity < .95) || mat.transmission > 0) return null;
  }
  return hit?.point;
}

function dimension(a,b,kind) {
  if (kind === 'Horizontal') return Math.hypot(b.x-a.x,b.z-a.z);
  if (kind === 'Height') return Math.abs(b.y-a.y);
  return a.distanceTo(b);
}

function recordDimension(point) {
  if (point === null) return promptMeasure('Glass ? pick a solid surface');
  if (!point || !Number.isFinite(point.lengthSq())) return promptMeasure('Pick a model surface');
  if (!pending) {
    const marker = new THREE.Points(new THREE.BufferGeometry().setFromPoints([point]),markerMaterial);
    marker.renderOrder = 1001;
    scene.add(marker);
    pending = {point,marker};
    return promptMeasure();
  }
  const a = pending.point, b = point;
  const kind = currentMode === 'plan' ? 'Horizontal' : currentMode === 'walk' ? measureKind.value : '3D';
  const distance = dimension(a,b,kind);
  if (distance < .001) return promptMeasure('Select a different second point');
  const geometry = new THREE.BufferGeometry().setFromPoints([a,b]);
  const line = new THREE.Line(geometry,rulerMaterial);
  line.renderOrder = 1000;
  const ends = new THREE.Points(geometry,markerMaterial);
  ends.renderOrder = 1001;
  line.add(ends);
  scene.add(line);
  const labelEl = document.createElement('div');
  labelEl.className = 'measure-label';
  labelEl.textContent = (currentMode === 'walk' ? kind+'  ' : '') + distance.toFixed(3)+' m · '+(distance/0.3048).toFixed(2)+' ft';
  document.body.appendChild(labelEl);
  measurements.push({a,b,line,labelEl,mode:currentMode,level:floor});
  cancelPoint();
}

function updateMeasureLabels() {
  if (!measurements.length) return;
  activeCamera.updateMatrixWorld();
  const rect = renderer.domElement.getBoundingClientRect();
  const mid = new THREE.Vector3();
  for (const m of measurements) {
    mid.addVectors(m.a,m.b).multiplyScalar(.5).project(activeCamera);
    m.line.visible = m.mode === currentMode && (currentMode === 'orbit' || m.level === floor) && !tour;
    const visible = m.line.visible && Math.max(Math.abs(mid.x),Math.abs(mid.y),Math.abs(mid.z)) <= 1;
    m.labelEl.style.display = visible ? 'block' : 'none';
    if (!visible) continue;
    m.labelEl.style.left = rect.left+(mid.x+1)*rect.width/2+'px';
    m.labelEl.style.top = rect.top+(1-mid.y)*rect.height/2+'px';
  }
}

clearMeasurementsBtn.addEventListener('click', () => {
  for (const m of measurements) {
    scene.remove(m.line);
    m.line.geometry.dispose();
    m.labelEl.remove();
  }
  measurements.length = 0;
  cancelPoint();
});

// Commit only taps. Drags, right buttons and two-finger gestures navigate.
renderer.domElement.addEventListener('pointerdown', e => {
  press = measureActive && e.isPrimary && e.button === 0 && !e.shiftKey && !glide && modelRoot ?
    {id:e.pointerId,x:e.clientX,y:e.clientY} : null;
},true);
window.addEventListener('pointermove', e => {
  if (press?.id === e.pointerId && Math.hypot(e.clientX-press.x,e.clientY-press.y)>6) press=null;
});
window.addEventListener('pointercancel', () => { press=null; });
window.addEventListener('pointerup', e => {
  if (press?.id !== e.pointerId) return;
  const tap = Math.hypot(e.clientX-press.x,e.clientY-press.y)<=6;
  press=null;
  if (tap && measureActive) recordDimension(pickDimension(e));
});

/* ============================================================
   Autorotate / Reset / Fullscreen
============================================================ */
const btnRotate = document.getElementById('btnRotate');
let autoRotate = false;
btnRotate.addEventListener('click', () => {
  autoRotate = !autoRotate;
  btnRotate.classList.toggle('active', autoRotate);
  btnRotate.setAttribute('aria-pressed', String(autoRotate));
  orbitControls.autoRotate = autoRotate;
  orbitControls.autoRotateSpeed = 1.1;
});

document.getElementById('btnReset').addEventListener('click', () => {
  if (currentMode === 'walk') resetWalkZoom();
  if (!modelRoot) return;
  if (currentMode === 'orbit') frameOrbitCamera();
  else if (currentMode === 'plan') frameOrthoCamera();
  else if (currentMode === 'walk') {
    stopTour();
    glide = null;
    navGroup.visible = true;
    positionWalkStart();
  }
});

document.getElementById('btnFullscreen').addEventListener('click', () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
});

/* ============================================================
   VR mode (WebXR) — opens a modal (like Matterport's "View in
   VR" prompt) instead of a plain disabled button. If the
   browser/device actually supports WebXR, "Enter VR" starts a
   real immersive session; otherwise the modal explains what's
   needed, since that's a device/browser capability a web page
   can't add on its own.
============================================================ */
const vrModal = document.getElementById('vrModal');
const vrModalText = document.getElementById('vrModalText');
const vrModalSub = document.getElementById('vrModalSub');
const vrEnterBtn = document.getElementById('vrEnterBtn');
let vrSupported = false;
let currentXRSession = null;

function openVRModal() {
  vrModal.classList.add('show');
}
function closeVRModal() {
  vrModal.classList.remove('show');
}
document.getElementById('btnVR').addEventListener('click', openVRModal);
document.getElementById('vrModalClose').addEventListener('click', closeVRModal);
vrModal.addEventListener('click', (e) => { if (e.target === vrModal) closeVRModal(); });

if (navigator.xr && navigator.xr.isSessionSupported) {
  navigator.xr.isSessionSupported('immersive-vr').then((supported) => {
    vrSupported = supported;
    if (supported) {
      vrModalText.textContent = 'Your browser supports VR. Put on your headset and select Enter VR below.';
      vrModalSub.textContent = 'Recommended: Meta Quest 2/3, or any WebXR-capable headset.';
      vrEnterBtn.disabled = false;
    } else {
      vrModalText.textContent = "This browser/device doesn't support WebXR VR sessions.";
      vrModalSub.textContent = 'Try opening this page in a VR headset\u2019s browser (e.g. Meta Quest), or a desktop browser with a headset connected.';
      vrEnterBtn.disabled = true;
    }
  }).catch(() => {
    vrModalText.textContent = "This browser/device doesn't support WebXR VR sessions.";
    vrModalSub.textContent = 'Try opening this page in a VR headset\u2019s browser, or a desktop browser with a headset connected.';
    vrEnterBtn.disabled = true;
  });
} else {
  vrModalText.textContent = "This browser/device doesn't support WebXR.";
  vrModalSub.textContent = 'Try opening this page in a VR headset\u2019s browser (e.g. Meta Quest), or a WebXR-capable desktop browser.';
  vrEnterBtn.disabled = true;
}

vrEnterBtn.addEventListener('click', async () => {
  if (!vrSupported || currentXRSession) return;
  try {
    const session = await navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor'],
    });
    currentXRSession = session;
    await renderer.xr.setSession(session);
    closeVRModal();
    session.addEventListener('end', () => { currentXRSession = null; });
  } catch (err) {
    vrModalSub.textContent = 'Could not start the VR session: ' + err.message;
  }
});

/* ============================================================
   Show / hide furniture
============================================================ */
const btnFurniture = document.getElementById('btnFurniture');
let furnitureVisible = true;
let visibleTargets = raycastTargets;
let emptyTargets;

function initFurnitureToggle() {
  emptyTargets = raycastTargets.filter(mesh => !furnitureMeshes.has(mesh));
  for (const level of walkLevels) {
    level.furnishedTargets = level.targets;
    level.emptyTargets = level.targets.filter(mesh => !furnitureMeshes.has(mesh));
  }
  btnFurniture.disabled = furnitureMeshes.size === 0;
}

btnFurniture.addEventListener('click', () => {
  if (!furnitureMeshes.size) return;
  furnitureVisible = !furnitureVisible;
  renderer.shadowMap.needsUpdate = true;
  for (const mesh of furnitureMeshes) mesh.visible = furnitureVisible;

  // Three.js raycasts include invisible meshes. Keep picking, measurements
  // and both floors' walkable surfaces in sync with the displayed scene.
  visibleTargets = furnitureVisible ? raycastTargets : emptyTargets;
  for (const level of walkLevels) {
    level.targets = furnitureVisible ? level.furnishedTargets : level.emptyTargets;
  }
  stopTour();
  if (!glide?.stairs && !glide?.entrancePath) glide = null;
  cursorHotspot.visible = false;
  showFloorSpots();
  if (glide?.stairs || glide?.entrancePath) navGroup.visible = false;
  btnFurniture.classList.toggle('active', !furnitureVisible);
  btnFurniture.setAttribute('aria-pressed', String(!furnitureVisible));
  btnFurniture.title = furnitureVisible ? 'Hide furniture' : 'Show furniture';
});

/* ============================================================
   Floor selector
============================================================ */
const floorSelector = document.getElementById('floorSelector');
document.getElementById('floorSelectorBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  moreMenu.classList.remove('open');
  floorSelector.classList.toggle('open');
});
const floorOptions = document.querySelectorAll('.floor-option[data-floor]');

function selectLevel(index, rear = false) {
  floor = index === 3 ? parking : floors[index];
  entry = rear ? floor.rear : floor;
  for (const opt of floorOptions) {
    const selected = Number(opt.dataset.floor) === index;
    opt.classList.toggle('active', selected);
    if (selected) document.getElementById('floorSelectorLabel').textContent = opt.firstChild.textContent.split(' · ')[0];
  }
}

floorOptions.forEach((opt) => {
  opt.addEventListener('click', () => {
    selectLevel(Number(opt.dataset.floor));
    glide = null;
    walkStarted = false;
    if (currentMode === 'plan') {
      cancelPoint();
      frameOrthoCamera();
    } else {
      setMode('walk');
    }
    showFloorSpots();
    floorSelector.classList.remove('open');
  });
});

/* ============================================================
   "More" options popover (auto-rotate / reset view)
============================================================ */
const moreMenu = document.getElementById('moreMenu');
const compactTools = window.matchMedia('(max-width:640px), (max-height:500px)');
const secondaryTools = ['btnShare','btnVR','btnFullscreen'].map(id => document.getElementById(id));
const toolsAnchor = secondaryTools[2].nextElementSibling;
function layoutTools() {
  moreMenu.classList.remove('open');
  if (compactTools.matches) moreMenu.prepend(...secondaryTools);
  else toolsAnchor.before(...secondaryTools);
}
compactTools.addEventListener('change', layoutTools);
layoutTools();
document.getElementById('btnMore').addEventListener('click', (e) => {
  e.stopPropagation();
  floorSelector.classList.remove('open');
  moreMenu.classList.toggle('open');
});
document.addEventListener('click', () => {
  moreMenu.classList.remove('open');
  floorSelector.classList.remove('open');
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  moreMenu.classList.remove('open');
  floorSelector.classList.remove('open');
});

/* ============================================================
   Share modal
============================================================ */
const shareModal = document.getElementById('shareModal');
document.getElementById('btnShare').addEventListener('click', () => {
  const url = window.location.href;
  document.getElementById('shareLinkInput').value = url;
  document.getElementById('shareFacebook').href = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
  document.getElementById('shareX').href = `https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}`;
  document.getElementById('shareLinkedIn').href = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;
  document.getElementById('shareEmail').href = `mailto:?subject=${encodeURIComponent('Apartment — Interactive Walkthrough')}&body=${encodeURIComponent(url)}`;
  shareModal.classList.add('show');
});
document.getElementById('shareModalClose').addEventListener('click', () => shareModal.classList.remove('show'));
shareModal.addEventListener('click', (e) => { if (e.target === shareModal) shareModal.classList.remove('show'); });
document.getElementById('shareCopyBtn').addEventListener('click', async () => {
  const input = document.getElementById('shareLinkInput');
  const btn = document.getElementById('shareCopyBtn');
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select();
    document.execCommand('copy');
  }
  const original = btn.textContent;
  btn.textContent = 'Copied';
  setTimeout(() => { btn.textContent = original; }, 1500);
});

/* ============================================================
   Guided tour from the entrance to the terrace
============================================================ */
const btnPlay = document.getElementById('btnPlay');
const playIcon = document.getElementById('playIcon');
const pauseIcon = document.getElementById('pauseIcon');
let tour = null;

function setTourButton() {
  const playing = !!tour && !tour.paused;
  playIcon.style.display = playing ? 'none' : '';
  pauseIcon.style.display = playing ? '' : 'none';
  btnPlay.classList.toggle('active', playing);
  btnPlay.setAttribute('aria-pressed', String(playing));
  btnPlay.title = (playing ? 'Pause' : tour ? 'Resume' : 'Play') + ' guided tour';
  btnPlay.setAttribute('aria-label', btnPlay.title);
}

function startTour() {
  if (!modelRoot) return;
  glide = null;
  selectLevel(3);
  walkStarted = true;
  setMode('walk');
  resetWalkZoom();
  tour = { frames: buildTourRoute(entranceSteps(), flights), index: 0, elapsed: 0, paused: false };
  navGroup.visible = false;
  hideWalkHint();
  setTourButton();
  updateTour(0);
}

function stopTour() {
  if (!tour) return;
  tour = null;
  setTourButton();
  showFloorSpots();
  hideWalkHint();
}

btnPlay.addEventListener('click', () => {
  if (!tour) return startTour();
  tour.paused = !tour.paused;
  setTourButton();
});

renderer.domElement.addEventListener('pointerdown', stopTour, true);
renderer.domElement.addEventListener('wheel', stopTour, { passive: true });
walkZoom.addEventListener('click', stopTour, true);

function updateTour(dt) {
  if (!tour || tour.paused) return;
  const { frames } = tour;
  tour.elapsed += dt;
  while (true) {
    const current = frames[tour.index], next = frames[tour.index + 1];
    const moving = tour.elapsed - current.hold;
    if (!next) {
      if (moving >= 0) stopTour();
      return;
    }
    const t = THREE.MathUtils.clamp(moving / next.duration, 0, 1);
    sampleTour(frames, tour.index, t, perspCamera);
    yaw = perspCamera.rotation.y;
    pitch = perspCamera.rotation.x;
    if (t < 1) return;
    tour.elapsed = moving - next.duration;
    tour.index++;
    if (next.level !== current.level) {
      const platform = stops[next.level];
      const landing = landings.indexOf(platform);
      if (landing >= 0) selectLanding(landing);
      else selectLevel(floors.indexOf(platform), next.level === 3); // Rear end of gallery
    }
  }
}


/* ============================================================
   Resize
============================================================ */
window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  perspCamera.aspect = w / h;
  if (panEnabled) panView(0, 0);
  perspCamera.updateProjectionMatrix();
  if ((modelRoot || preview) && currentMode === 'orbit') frameOrbitCamera(true);
  if (modelRoot && currentMode === 'plan') frameOrthoCamera();

});

/* ============================================================
   Render loop
============================================================ */
function updateNavHover(dt) {
  const speed = Math.min(dt * 9, 1);
  for (const g of navGroup.children) {
    const ud = g.userData;
    ud.hoverT += (ud.hoverTarget - ud.hoverT) * speed;
    const s = 1 + ud.hoverT * 0.45;
    g.scale.set(s, 1, s);
    const ring = g.children[0], dot = g.children[1];
    if (ring) ring.material.opacity = 0.85 + ud.hoverT * 0.15;
    if (dot) dot.material.opacity = 0.95;
  }
}

// North-up mini plan. Only capture a new image on the first visit to
// each floor and furniture configuration. Only the marker moves per frame.
const locator = document.getElementById('locator');
const locatorPin = document.getElementById('locatorPin');
const locatorCamera = new THREE.OrthographicCamera();
locatorCamera.up.set(0,0,-1);
let locatorImage;

function capturePlan(plan) {
  const {cameraY,bottom,cut} = planSlice(plan,true);
  const depth = modelSize.z + .12;
  const width = modelSize.x + .12;
  const camera = locatorCamera;
  Object.assign(camera,{left:-width/2,right:width/2,top:depth/2,bottom:-depth/2,
    near:cameraY-cut,far:cameraY-bottom});
  camera.position.set(modelCenter.x,cameraY,modelCenter.z);
  camera.lookAt(modelCenter.x,0,modelCenter.z);
  camera.updateProjectionMatrix();
  const canvas = document.createElement('canvas');
  canvas.height=512;
  canvas.width=Math.round(canvas.height*width/depth);
  const ctx=canvas.getContext('2d');
  const viewport=renderer.getViewport(new THREE.Vector4());
  const source=renderer.domElement;
  const pixels=Math.min(256,source.width,Math.floor(source.height/2));
  const units=pixels/renderer.getPixelRatio();
  const hidden=scene.children.filter(o=>o.visible && o!==modelRoot && !o.isLight && o!==planWalls);
  const intensity=scene.environmentIntensity;
  const background=scene.background;
  try {
    for(const o of hidden) o.visible=false;
    planWalls.visible=true;
    scene.environmentIntensity=.65;
    scene.background=new THREE.Color(0xf4f4f4);
    renderer.setViewport(0,0,units,units*2);
    renderer.render(scene,camera);
    ctx.drawImage(source,0,source.height-2*pixels,pixels,2*pixels,0,0,canvas.width,canvas.height);
  } finally {
    renderer.setViewport(viewport);
    scene.environmentIntensity=intensity;
    scene.background=background;
    planWalls.visible=false;
    for(const o of hidden) o.visible=true;
  }
  const markers=plan===floors[0] ? [...plan.markers,...bedroom.markers] : plan.markers;
  ctx.fillStyle='#161616';
  ctx.strokeStyle='#fff';
  ctx.lineWidth=2;
  ctx.shadowColor='#00000088';
  ctx.shadowBlur=7;
  for(const [x,z] of markers){
    ctx.beginPath();
    ctx.arc(canvas.width*(.5+(x-modelCenter.x)/width),canvas.height*(.5+(z-modelCenter.z)/depth),8,0,Math.PI*2);
    ctx.fill();
    ctx.stroke();
  }
  return {canvas,width,depth};
}

function updateLocator(){
  const pos=perspCamera.position;
  const show=currentMode==='walk' && modelRoot && !renderer.xr.isPresenting &&
    Math.abs(pos.z-modelCenter.z)<modelSize.z/2+.7;
  locator.hidden=!show;
  if(!show)return;
  const plan=currentPlan();
  const key=furnitureVisible?'mapFurnished':'mapEmpty';
  const image=plan[key] ??= capturePlan(plan);
  if(locatorImage!==image){
    locator.style.aspectRatio=String(image.width/image.depth);
    locator.replaceChildren(image.canvas,locatorPin);
    locatorImage=image;
  }
  locatorPin.style.left=(50+100*(pos.x-modelCenter.x)/image.width)+'%';
  locatorPin.style.top='clamp(7px, '+(50+100*(pos.z-modelCenter.z)/image.depth)+'%, calc(100% - 7px))';
}

function animate() {
  if (!modelRoot && !preview) return;
  const dt = Math.min(clock.getDelta(), 0.05);

  if (currentMode === 'orbit') orbitControls.update();
  else if (currentMode === 'plan') planControls.update();
  else if (currentMode === 'walk') {
    updateWalkZoom(dt);
    updateGlide(dt);
    updateNavHover(dt);
    updateTour(dt);
  }

  updateCompass();

  if (measureActive) navGroup.visible = false;
  updateMeasureLabels();
  if (modelRoot) updateFixtures();
  updateLandscape(activeCamera, currentMode === 'plan', dt);
  updateLocator();
  renderer.render(scene, activeCamera);
}
renderer.setAnimationLoop(animate);
