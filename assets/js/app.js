import * as THREE from 'three';
import { OrbitControls } from './controls/OrbitControls.js';
import { GLTFLoader } from './GLTFLoader.js';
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
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !isMobile;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
viewportEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14171c);
scene.fog = new THREE.Fog(0x14171c, 30, 90);

// Environment lighting for realistic PBR materials
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

// Key + fill lights
const hemi = new THREE.HemisphereLight(0xf4f1ea, 0x2a2e35, 0.6);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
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
const loaderEl = document.getElementById('loader');
const loaderFill = document.getElementById('loaderFill');
const loaderPct = document.getElementById('loaderPct');
const loaderRing = document.getElementById('loaderRing');

let modelRoot = null;
let modelBounds = new THREE.Box3();
let modelCenter = new THREE.Vector3();
let modelSize = new THREE.Vector3();
let floorY = 0;

const raycastTargets = [];
const furnitureMeshes = [];
const FURNITURE_KEYWORDS = /meuble|furniture|lit\b|bed|sofa|chair|cadeira|table|mesa|armario|wardrobe|closet/i;

const gltfLoader = new GLTFLoader();
gltfLoader.load(
  'assets/appartement.glb',
  (gltf) => {
    modelRoot = gltf.scene;
    modelRoot.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        raycastTargets.push(obj);
        if (obj.material) {
          obj.material.side = THREE.FrontSide;
        }
        // Walk up the node chain looking for a furniture-labeled ancestor
        let p = obj;
        while (p) {
          if (p.name && FURNITURE_KEYWORDS.test(p.name)) {
            furnitureMeshes.push(obj);
            break;
          }
          p = p.parent;
        }
      }
    });
    scene.add(modelRoot);

    modelBounds.setFromObject(modelRoot);
    modelBounds.getCenter(modelCenter);
    modelBounds.getSize(modelSize);
    floorY = modelBounds.min.y;

    frameOrbitCamera();
    frameOrthoCamera();
    positionWalkStart();
    initFurnitureToggle();

    loaderEl.classList.add('hidden');
    // Defer nav-spot generation so the loader disappears immediately
    // and the heavy raycast grid runs after the first frame is painted
    setTimeout(generateNavSpots, 0);
  },
  (xhr) => {
    if (xhr.total) {
      const pct = Math.min(100, Math.round((xhr.loaded / xhr.total) * 100));
      loaderFill.style.width = pct + '%';
      loaderPct.textContent = pct + '%';
      loaderRing.style.strokeDashoffset = String(327 - (327 * pct) / 100);
    }
  },
  (err) => {
    loaderPct.textContent = 'LOAD ERROR';
    console.error('GLB load failed', err);
  }
);

function frameOrbitCamera() {
  const maxDim = Math.max(modelSize.x, modelSize.y, modelSize.z);
  const dist = maxDim * 0.9 || 8;
  perspCamera.position.set(
    modelCenter.x + dist * 0.6,
    modelCenter.y + dist * 0.45,
    modelCenter.z + dist * 0.6
  );
  orbitControls.target.copy(modelCenter);
  orbitControls.update();
}

function frameOrthoCamera() {
  const pad = 1.15;
  const halfW = Math.max(modelSize.x, modelSize.z) * 0.5 * pad;
  orthoCamera.left = -halfW;
  orthoCamera.right = halfW;
  orthoCamera.top = halfW;
  orthoCamera.bottom = -halfW;
  orthoCamera.position.set(modelCenter.x, modelBounds.max.y + Math.max(modelSize.y, 2) * 4, modelCenter.z);
  orthoCamera.near = 0.1;
  orthoCamera.far = (modelBounds.max.y - modelBounds.min.y) * 6 + 20;
  orthoCamera.updateProjectionMatrix();
  planControls.target.set(modelCenter.x, 0, modelCenter.z);
  planControls.update();
}

function positionWalkStart() {
  perspCamera.position.set(modelCenter.x, floorY + 1.65, modelCenter.z + modelSize.z * 0.15);
  yaw = Math.PI;
  pitch = 0;
  perspCamera.quaternion.setFromEuler(new THREE.Euler(0, Math.PI, 0, 'YXZ'));
}
let yaw = Math.PI;
let pitch = 0;

/* ============================================================
   Nav spots — Matterport-style click-to-move floor markers.
   The model has no recorded scan positions, so we scan the floor
   ourselves: cast rays straight down across a grid, keep the hits
   that land on an upward-facing surface near floor level, then
   thin them out to an evenly spaced set of walkable points.
============================================================ */
const navGroup = new THREE.Group();
scene.add(navGroup);
let navSpots = []; // { position: Vector3, mesh: THREE.Mesh }

function isFloorHit(hit) {
  if (hit.point.y > floorY + 0.25) return false;
  if (!hit.face) return true;
  const nMatrix = new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld);
  const worldNormal = hit.face.normal.clone().applyMatrix3(nMatrix).normalize();
  return worldNormal.y > 0.55;
}

function generateNavSpots() {
  const downRay = new THREE.Raycaster();
  downRay.far = modelSize.y + 4;
  // Coarser grid on mobile — fewer raycasts = faster post-load
  const gridDivisions = isMobile ? 14 : 26;
  const step = Math.max(Math.min(modelSize.x, modelSize.z) / gridDivisions, 0.25);
  const candidates = [];

  for (let x = modelBounds.min.x + step / 2; x <= modelBounds.max.x; x += step) {
    for (let z = modelBounds.min.z + step / 2; z <= modelBounds.max.z; z += step) {
      downRay.set(new THREE.Vector3(x, modelBounds.max.y + 2, z), new THREE.Vector3(0, -1, 0));
      const hits = downRay.intersectObjects(raycastTargets, false);
      if (hits.length && isFloorHit(hits[0])) {
        candidates.push(hits[0].point.clone());
      }
    }
  }

  // Greedy spacing filter so dots read as discrete spots, not a solid grid
  const minSpacing = Math.max(Math.min(modelSize.x, modelSize.z) * 0.11, 1.1);
  const kept = [];
  for (const p of candidates) {
    if (kept.every((k) => k.distanceTo(p) >= minSpacing)) kept.push(p);
  }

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

  navSpots = kept.map((p) => {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(ringGeo, ringMat.clone());
    const dot = new THREE.Mesh(dotGeo, dotMat.clone());
    const hitArea = new THREE.Mesh(hitGeo, hitMat.clone());
    hitArea.position.y = 0.002;
    g.add(ring, dot, hitArea);
    g.position.set(p.x, floorY + 0.012, p.z);
    g.renderOrder = 5;
    g.userData.basePos = p.clone();
    g.userData.hoverT = 0;
    g.userData.hoverTarget = 0;
    navGroup.add(g);
    return { position: p, group: g };
  });

  navGroup.visible = currentMode === 'walk';
}

/* ============================================================
   Mode switching: dollhouse(orbit) / walk / plan
============================================================ */
const modeButtons = document.querySelectorAll('.tool-btn[data-mode]');
const walkHintEl = document.getElementById('walkHint');
let currentMode = 'orbit';
const clock = new THREE.Clock();

function setMode(mode) {
  currentMode = mode;
  stopTour();
  modeButtons.forEach((b) => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });

  orbitControls.enabled = mode === 'orbit';
  planControls.enabled = mode === 'plan';
  navGroup.visible = mode === 'walk';
  walkHintEl?.classList.toggle('show', mode === 'walk');
  if (mode === 'walk' && measureActive) {
    measureActive = false;
    btnMeasure.classList.remove('active');
    btnMeasure.setAttribute('aria-pressed', 'false');
    measureToast.classList.remove('show');
  }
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
  } else if (mode === 'walk') {
    activeCamera = perspCamera;
    if (modelRoot && !walkStarted) { positionWalkStart(); walkStarted = true; }
  }
}
let walkStarted = false;

modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => setMode(btn.dataset.mode));
});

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
const LOOK_SENS = 0.0035;

function applyLookRotation() {
  perspCamera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
}

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (currentMode !== 'walk' || measureActive) return;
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
  if (currentMode !== 'walk') return;

  if (isDragging) {
    const dx = e.clientX - dragStart.x;
    const dy = e.clientY - dragStart.y;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragMoved = true;
    yaw -= dx * LOOK_SENS;
    pitch = THREE.MathUtils.clamp(pitch - dy * LOOK_SENS, -1.3, 1.3);
    applyLookRotation();
    dragStart = { x: e.clientX, y: e.clientY };
    return;
  }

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
    const surfaceHits = raycaster.intersectObjects(raycastTargets, false);
    if (surfaceHits.length) placeCursorHotspot(surfaceHits[0]);
    else cursorHotspot.visible = false;
  }
});

window.addEventListener('pointerup', (e) => {
  if (currentMode !== 'walk') { isDragging = false; return; }
  if (isDragging && !dragMoved) handleWalkClick(e);
  isDragging = false;
  renderer.domElement.style.cursor = hoveredSpot ? HOTSPOT_CURSOR : 'grab';
});

function handleWalkClick(e) {
  const rect = renderer.domElement.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
  mouseNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  mouseNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(mouseNDC, perspCamera);

  // Nav spots take priority — precise teleport to a marked dot
  const spotHits = raycaster.intersectObjects(navGroup.children, true);
  if (spotHits.length) {
    teleportTo(spotHits[0].object.parent.userData.basePos);
    return;
  }

  if (raycastTargets.length === 0) return;
  const hits = raycaster.intersectObjects(raycastTargets, false);
  if (!hits.length) return;
  const hit = hits[0];

  if (isFloorHit(hit)) {
    teleportTo(hit.point);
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
  teleportTo(new THREE.Vector3(targetXZ.x, 0, targetXZ.y));
}

let glide = null; // { start, end, t0, duration }

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function teleportTo(point) {
  const start = perspCamera.position.clone();
  const end = new THREE.Vector3(point.x, floorY + 1.65, point.z);
  const dist = start.distanceTo(end);
  const duration = THREE.MathUtils.clamp(dist * 260, 380, 1500);
  glide = { start, end, t0: performance.now(), duration };
}

function updateGlide() {
  if (!glide) return;
  const t = (performance.now() - glide.t0) / glide.duration;
  if (t >= 1) {
    perspCamera.position.copy(glide.end);
    glide = null;
    return;
  }
  perspCamera.position.lerpVectors(glide.start, glide.end, easeInOutCubic(t));
}

/* ============================================================
   Compass readout
============================================================ */
const compassNeedle = document.getElementById('compassNeedle');

function updateCompass() {
  const dir = new THREE.Vector3();
  activeCamera.getWorldDirection(dir);
  const az = (Math.atan2(dir.x, -dir.z) * 180) / Math.PI;
  compassNeedle.setAttribute('transform', `rotate(${az} 30 30)`);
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
let measurePoints = [];
let measureDots = [];
const measurements = []; // { a, b, line, dotA, dotB, labelEl }
const raycaster = new THREE.Raycaster();
const mouseNDC = new THREE.Vector2();

btnMeasure.addEventListener('click', () => {
  measureActive = !measureActive;
  btnMeasure.classList.toggle('active', measureActive);
  btnMeasure.setAttribute('aria-pressed', String(measureActive));
  measurePoints = [];
  measureDots.forEach((d) => scene.remove(d));
  measureDots = [];
  renderer.domElement.style.cursor = measureActive ? 'crosshair' : (currentMode === 'walk' ? 'grab' : 'default');
  if (measureActive) {
    showToast('Click two points to measure — take as many as you like', true);
  } else {
    measureToast.classList.remove('show');
  }
});

function showToast(text, persist) {
  measureToast.textContent = text;
  measureToast.classList.add('show');
  if (!persist) {
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => measureToast.classList.remove('show'), 2600);
  }
}

function addMeasurement(a, b) {
  const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
  const mat = new THREE.LineDashedMaterial({ color: 0x5fb4c4, dashSize: 0.12, gapSize: 0.08, linewidth: 1 });
  const line = new THREE.Line(geo, mat);
  line.computeLineDistances();
  scene.add(line);

  const labelEl = document.createElement('div');
  labelEl.className = 'measure-label';
  const dist = a.distanceTo(b);
  labelEl.textContent = `${dist.toFixed(2)} m`;
  document.body.appendChild(labelEl);

  measurements.push({ a: a.clone(), b: b.clone(), line, labelEl });
  clearMeasurementsBtn.classList.add('show');
}

function updateMeasureLabels() {
  if (measurements.length === 0) return;
  const mid = new THREE.Vector3();
  for (const m of measurements) {
    mid.addVectors(m.a, m.b).multiplyScalar(0.5);
    const projected = mid.clone().project(activeCamera);
    const visible = projected.z < 1;
    if (!visible) { m.labelEl.style.display = 'none'; continue; }
    m.labelEl.style.display = 'block';
    m.labelEl.style.left = ((projected.x * 0.5 + 0.5) * window.innerWidth) + 'px';
    m.labelEl.style.top = ((-projected.y * 0.5 + 0.5) * window.innerHeight) + 'px';
  }
}

clearMeasurementsBtn.addEventListener('click', () => {
  measurements.forEach((m) => { scene.remove(m.line); m.labelEl.remove(); });
  measurements.length = 0;
  clearMeasurementsBtn.classList.remove('show');
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (!measureActive || currentMode === 'walk' || raycastTargets.length === 0) return;
  const rect = renderer.domElement.getBoundingClientRect();
  mouseNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  mouseNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(mouseNDC, activeCamera);
  const hits = raycaster.intersectObjects(raycastTargets, false);
  if (hits.length === 0) return;

  const point = hits[0].point.clone();
  const dotGeo = new THREE.SphereGeometry(Math.max(modelSize.length() * 0.003, 0.02), 12, 12);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0x5fb4c4 });
  const dot = new THREE.Mesh(dotGeo, dotMat);
  dot.position.copy(point);
  scene.add(dot);
  measureDots.push(dot);
  measurePoints.push(point);

  if (measurePoints.length === 2) {
    addMeasurement(measurePoints[0], measurePoints[1]);
    measureDots.forEach((d) => scene.remove(d));
    measureDots = [];
    measurePoints = [];
    showToast('Click two points to measure — take as many as you like', true);
  } else {
    showToast('Click a second point…', true);
  }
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
  if (!modelRoot) return;
  if (currentMode === 'orbit') frameOrbitCamera();
  else if (currentMode === 'plan') { planControls.target.set(modelCenter.x, 0, modelCenter.z); frameOrthoCamera(); }
  else if (currentMode === 'walk') { positionWalkStart(); applyLookRotation(); }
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
   Note: this glTF only tags one object with a furniture-style
   name (the bedroom bed group); everything else — sofa, dining
   table, kitchen counters — is baked into the same per-room mesh
   as the walls and floor, so it can't be isolated. The toggle
   below hides whatever it can identify; it's written generically
   so it picks up more pieces automatically if you ever swap in a
   model that keeps furniture as separate objects.
============================================================ */
const btnFurniture = document.getElementById('btnFurniture');
let furnitureVisible = true;

function initFurnitureToggle() {
  if (!btnFurniture) return;
  furnitureMeshes.forEach((m) => { m.material = m.material.clone(); m.material.transparent = true; });
  if (furnitureMeshes.length === 0) {
    btnFurniture.disabled = true;
    btnFurniture.title = 'No separately-tagged furniture objects found in this model';
    btnFurniture.style.opacity = 0.35;
    btnFurniture.style.cursor = 'not-allowed';
  }
}

let furnitureFade = null; // { t0, duration, to }

btnFurniture?.addEventListener('click', () => {
  if (furnitureMeshes.length === 0) return;
  furnitureVisible = !furnitureVisible;
  if (furnitureVisible) furnitureMeshes.forEach((m) => { m.visible = true; });
  furnitureFade = { t0: performance.now(), duration: 700, to: furnitureVisible };
  btnFurniture.classList.toggle('active', !furnitureVisible);
  btnFurniture.setAttribute('aria-pressed', String(!furnitureVisible));
  btnFurniture.title = furnitureVisible ? 'Hide furniture' : 'Show furniture';
});

function updateFurnitureFade() {
  if (!furnitureFade) return;
  const p = Math.min((performance.now() - furnitureFade.t0) / furnitureFade.duration, 1);
  const eased = easeInOutCubic(p);
  const opacity = furnitureFade.to ? eased : 1 - eased;
  furnitureMeshes.forEach((m) => { m.material.opacity = opacity; });
  if (p >= 1) {
    if (!furnitureFade.to) furnitureMeshes.forEach((m) => { m.visible = false; });
    furnitureFade = null;
  }
}

/* ============================================================
   First-run hint
============================================================ */
const hintEl = document.getElementById('hint');
document.getElementById('hintClose').addEventListener('click', () => hintEl.classList.add('hidden'));

/* ============================================================
   Floor selector — this apartment is a single floor, so there's
   only one entry, but it's wired up generically (data-floor
   attributes) so more floors could be added later.
============================================================ */
const floorSelector = document.getElementById('floorSelector');
document.getElementById('floorSelectorBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  floorSelector.classList.toggle('open');
});
document.querySelectorAll('.floor-option').forEach((opt) => {
  opt.addEventListener('click', () => {
    document.querySelectorAll('.floor-option').forEach((o) => o.classList.remove('active'));
    opt.classList.add('active');
    document.getElementById('floorSelectorLabel').textContent = opt.firstChild.textContent;
    floorSelector.classList.remove('open');
  });
});

/* ============================================================
   "More" options popover (auto-rotate / reset view)
============================================================ */
const moreMenu = document.getElementById('moreMenu');
document.getElementById('btnMore').addEventListener('click', (e) => {
  e.stopPropagation();
  moreMenu.classList.toggle('open');
});
document.addEventListener('click', () => {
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
  document.getElementById('shareEmail').href = `mailto:?subject=${encodeURIComponent('Appartement — Interactive Walkthrough')}&body=${encodeURIComponent(url)}`;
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
   Guided tour ("Play") — automatically glides through every nav
   spot in a sensible order, pausing to look around at each one,
   like Matterport's autoplay walkthrough.
============================================================ */
const btnPlay = document.getElementById('btnPlay');
const playIcon = document.getElementById('playIcon');
const pauseIcon = document.getElementById('pauseIcon');
let tour = null; // { path, index, stage: 'moving'|'pausing', t0 }

function buildTourPath() {
  if (navSpots.length === 0) return [];
  const remaining = navSpots.map((s) => s.position.clone());
  const path = [remaining.shift()];
  while (remaining.length) {
    const last = path[path.length - 1];
    let bestIdx = 0, bestDist = Infinity;
    remaining.forEach((p, i) => {
      const d = last.distanceTo(p);
      if (d < bestDist) { bestDist = d; bestIdx = i; }
    });
    path.push(remaining.splice(bestIdx, 1)[0]);
  }
  return path;
}

function startTour() {
  if (!modelRoot || navSpots.length === 0) return;
  if (currentMode !== 'walk') setMode('walk');
  tour = { path: buildTourPath(), index: 0, stage: 'moving', t0: performance.now() };
  teleportTo(tour.path[0]);
  playIcon.style.display = 'none';
  pauseIcon.style.display = '';
  btnPlay.classList.add('active');
}

function stopTour() {
  if (!tour) return;
  tour = null;
  playIcon.style.display = '';
  pauseIcon.style.display = 'none';
  btnPlay.classList.remove('active');
}

btnPlay.addEventListener('click', () => { if (tour) stopTour(); else startTour(); });

// Manual interaction cancels the guided tour
renderer.domElement.addEventListener('pointerdown', () => { if (tour) stopTour(); });

function updateTour(dt) {
  if (!tour) return;
  if (tour.stage === 'moving') {
    if (!glide) {
      tour.stage = 'pausing';
      tour.t0 = performance.now();
    }
  } else if (tour.stage === 'pausing') {
    yaw += dt * 0.12;
    applyLookRotation();
    if (performance.now() - tour.t0 > 2200) {
      tour.index = (tour.index + 1) % tour.path.length;
      teleportTo(tour.path[tour.index]);
      tour.stage = 'moving';
    }
  }
}

/* ============================================================
   Corner bracket frame (signature element) — draws on resize
============================================================ */
function drawCorners() {
  const w = window.innerWidth, h = window.innerHeight, m = 24, len = 32;
  document.getElementById('corner-tl').setAttribute('d', `M${m},${m + len} L${m},${m} L${m + len},${m}`);
  document.getElementById('corner-tr').setAttribute('d', `M${w - m - len},${m} L${w - m},${m} L${w - m},${m + len}`);
  document.getElementById('corner-bl').setAttribute('d', `M${m},${h - m - len} L${m},${h - m} L${m + len},${h - m}`);
  document.getElementById('corner-br').setAttribute('d', `M${w - m - len},${h - m} L${w - m},${h - m} L${w - m},${h - m - len}`);
}
drawCorners();

/* ============================================================
   Resize
============================================================ */
window.addEventListener('resize', () => {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  perspCamera.aspect = w / h;
  perspCamera.updateProjectionMatrix();
  const aspect = w / h;
  const halfH = (orthoCamera.top - orthoCamera.bottom) / 2 || 10;
  orthoCamera.left = -halfH * aspect;
  orthoCamera.right = halfH * aspect;
  orthoCamera.updateProjectionMatrix();
  drawCorners();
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

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);

  if (currentMode === 'orbit') orbitControls.update();
  else if (currentMode === 'plan') planControls.update();
  else if (currentMode === 'walk') {
    updateGlide();
    updateNavHover(dt);
    updateTour(dt);
  }

  updateCompass();
  updateFurnitureFade();
  updateMeasureLabels();
  renderer.render(scene, activeCamera);
}
renderer.setAnimationLoop(animate);
