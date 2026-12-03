// TPAC hub for phones: clay model with name tags (A), camera-backed look (A+), AR Quick Look / Scene Viewer (B), 360 views.
// Model frame = the GLB frame (OBJ export: Y up, metres at full size). Hub frame = model at 1:150, base at y 0, centred.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadRender, makeRenderMaterial, setVenueTarget, updateVenueBlends, blendValue } from './venue-render.js?v=20261202194331';

window.TPAC_STARTED = true;                  // three.js and this module loaded (index.html shows a note otherwise)
const DATA = window.TPAC;
// build stamp on every file address, so a phone never keeps an old model or image after an update
const V = '?v=' + encodeURIComponent((DATA.built || '').replace(/\D/g, ''));
const SCALE = 1 / 150;
const UA = navigator.userAgent;
const isIOS = /iP(hone|ad|od)/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(UA);
const isIPhone = /iPhone|iPod/.test(UA);
// in-app browsers (KakaoTalk, Instagram, Facebook, LINE, NAVER...): no AR Quick Look, no Add to Home Screen (12/02)
const inAppBrowser = /KAKAOTALK|Instagram|FBAN|FBAV|FB_IAB|Line\/|NAVER\(inapp|DaumApps|Snapchat|Twitter|LinkedInApp/i.test(UA);
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const $ = (id) => document.getElementById(id);
let VH = innerHeight;                          // the real screen height for layout (relayout() keeps it; 12/02)
// the browser bars follow the logo screen: black while it shows, the page colour after (user 11/30: white bands)
{
  const meta = document.querySelector('meta[name="theme-color"]'), L = document.getElementById('loading');
  const sync = () => { if (meta && L) meta.setAttribute('content', L.classList.contains('done') ? '#f2f2f0' : '#000000'); };
  if (L) new MutationObserver(sync).observe(L, { attributes: true, attributeFilter: ['class'] });
  sync();
}
const D2R = Math.PI / 180;

// ---------------- renderer ----------------
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.autoClear = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;   // as Unity on Quest (no post): the venue render look keeps its own roll-off
// 12/02 re-check: iPhone drops the 3D view (WebGL context) under memory pressure - after time in the background, after AR
// Quick Look, after many 360s - and often never gives it back: the screen stayed black or frozen. -> a note; a tap reloads.
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  try { clearTimeout(flashTimer); } catch { /* before the hints code ran */ }
  const h = $('hint');
  h.innerHTML = 'The 3D view was paused to save memory. <b>Tap here to reload</b>';
  h.classList.remove('hidden'); h.onclick = () => location.reload();
});
canvas.addEventListener('webglcontextrestored', () => location.reload());   // a restored context lacks the built textures

const BG = new THREE.Color(0xf2f2f0);
const hub = new THREE.Scene();
hub.background = BG;
hub.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
hub.environmentIntensity = 0.55;
hub.add(new THREE.HemisphereLight(0xffffff, 0xcfccc4, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-0.8, 1.6, -0.6);
hub.add(sun);

const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 60);
const controls = new OrbitControls(camera, canvas);
controls.enablePan = false;
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.25;
controls.maxDistance = 3.0;
controls.maxPolarAngle = 86 * D2R;
controls.rotateSpeed = 0.7;
controls.zoomSpeed = 0.9;

// ---------------- model ----------------
const modelRoot = new THREE.Group();          // hub frame: 1:150, centred
modelRoot.scale.setScalar(SCALE);
const turntable = new THREE.Group();          // camera mode: turned / moved as a whole
turntable.add(modelRoot);
hub.add(turntable);
let offset = new THREE.Vector3();             // model-frame point that sits at the hub origin
const groups = {};                            // group name -> { node, mats: [] }
let lid = null, lidOpen = false, lidFade = 1;
let modelSize = new THREE.Vector3(0.75, 0.2, 0.7);

// both faces, as the Unity clay shaders (Render Face = Both): single-sided walls stay visible from either side
const clayMat = new THREE.MeshStandardMaterial({ color: 0xf6f5f2, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
const glassMat = new THREE.MeshStandardMaterial({ color: 0xdfe8ec, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });

const toHub = (p) => new THREE.Vector3(p[0], p[1], p[2]).sub(offset).multiplyScalar(SCALE);

function setLoad(f, text) { if (text) $('loadtext').textContent = text; }   // logo only, no progress bar

const draco = new DRACOLoader().setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');
// venue render look (Unity TPAC/Clay Render): lightmaps + material values, loaded before the model
const RENDER = await loadRender('model/', V);
const fxNodes = {};                           // venue -> light fixtures shown only with its render look
new GLTFLoader().setDRACOLoader(draco).load('model/tpac_model.glb' + V, (gltf) => {
  const inner = gltf.scene;
  const box = new THREE.Box3().setFromObject(inner);
  offset.set((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
  inner.position.copy(offset).negate();
  box.getSize(modelSize).multiplyScalar(SCALE);
  modelRoot.add(inner);
  for (const name of ['EXTERIOR', 'LID', 'INTERIOR', 'GRAND_HALL', 'CABARET_RENDER', 'DANCE_HALL', 'BLACK_BOX', 'L5']) {
    const node = inner.getObjectByName(name);
    if (!node) continue;
    const g = { node, mats: [], meshes: [] };
    const clay = clayMat.clone(), glass = glassMat.clone();
    node.traverse((o) => {
      if (!o.isMesh) return;
      const mn = o.material?.name || '';
      const isGlass = mn.toUpperCase().includes('GLASS');
      o.material = RENDER && /^R\d+$/.test(mn) ? makeRenderMaterial(RENDER, +mn.slice(1), clay) : isGlass ? glass : clay;
      o.userData.group = name;
      g.meshes.push(o);
    });
    g.mats = [clay, glass];
    groups[name] = g;
  }
  inner.traverse((o) => {                     // FX_<venue>: light fixtures, render look only
    if (!o.name.startsWith('FX_') || o.parent !== inner) return;
    const venue = o.name.slice(3);
    o.traverse((c) => { if (c.isMesh && RENDER && /^R\d+$/.test(c.material?.name || '')) c.material = makeRenderMaterial(RENDER, +c.material.name.slice(1), clayMat); });
    o.visible = false; fxNodes[venue] = o;
  });
  lid = groups.LID || null;
  if (window.TPAC_DEBUG) Object.assign(window.TPAC_DEBUG, { lid, groups, camera, controls, toHub, renderer });
  buildBase();
  buildTags();
  frameStart();
  setLoad(1, '');
  modelReady = true;
  // AR phones (Android Chrome with Google Play Services for AR): a Start tap is needed to open the camera / AR
  arSupportedP.then((ok) => {
    if (ok) { $('start').classList.remove('hidden'); $('loading').classList.add('ready'); }
    else setTimeout(() => $('loading').classList.add('done'), 150);
  });
  setTimeout(showInstallHint, 2500);
}, (e) => { if (e.total) setLoad(e.loaded / e.total * 0.95); },
(err) => { $('loadtext').textContent = 'Could not load the model'; console.error(err); });

// thin white base board + soft shadow under the model
function buildBase() {
  const w = modelSize.x + 0.04, d = modelSize.z + 0.04, t = 0.018;
  const board = new THREE.Mesh(new THREE.BoxGeometry(w, t, d), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }));
  board.position.y = -t / 2 - 0.0005;
  turntable.add(board); baseParts.push(board);
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'); const gr = x.createRadialGradient(64, 64, 10, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.5, d * 1.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = -t - 0.001;
  turntable.add(sh); baseParts.push(sh);
  // AR only: the Unity hub plinth itself (HUB/Plinth_Real: rounded corners, white body, dark kick, clay board,
  // 1.25 x 1.0 x 0.9 m), exported in the model frame (tools\phone_ar_usdz.py -> model/tpac_plinth.glb), and a soft floor shadow
  plinth = new THREE.Group(); plinth.visible = false; turntable.add(plinth);
  if (window.TPAC_DEBUG) window.TPAC_DEBUG.plinth = plinth;
  new GLTFLoader().load('model/tpac_plinth.glb' + V, (g) => {
    const p = g.scene;
    p.traverse((o) => {
      if (!o.isMesh) return;
      const n = (o.material?.name || '').toUpperCase();
      const rgb = n.includes('KICK') ? [0.16, 0.16, 0.16] : n.includes('BODY') ? [0.80, 0.80, 0.80] : [0.965, 0.96, 0.95];
      o.material = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace), roughness: 0.9 });
    });
    p.position.copy(offset).negate().multiplyScalar(SCALE); p.scale.setScalar(SCALE);   // same frame as the model
    plinth.add(p);
    const bb = new THREE.Box3().setFromObject(p);
    plinth.userData.foot = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.min.y, (bb.min.z + bb.max.z) / 2);
    // floor shadow (Unity FloorShadow: 3.05 x 2.8 m soft dark patch under the plinth)
    const sc = document.createElement('canvas'); sc.width = sc.height = 256;
    const sx = sc.getContext('2d'); const sg = sx.createRadialGradient(128, 128, 30, 128, 128, 128);
    sg.addColorStop(0, 'rgba(0,0,0,0.35)'); sg.addColorStop(0.45, 'rgba(0,0,0,0.18)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
    sx.fillStyle = sg; sx.fillRect(0, 0, 256, 256);
    const fs = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 2.8), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    fs.rotation.x = -Math.PI / 2; fs.position.copy(plinth.userData.foot); fs.position.y += 0.002;
    plinth.add(fs);
  });
}
let plinth = null;
const baseParts = [];                         // the 3D view board + shadow (AR uses the Unity plinth and its board)

// Unity desktop start view: camera at Unity-local (-46.0, 67.3, -216.8) of the model = GLB (46.0, 67.3, -216.8)
function frameStart() {
  const target = new THREE.Vector3(0, 0.08, 0);
  const start = toHub([46.0, 67.3, -216.8]);
  const dir = start.clone().sub(target).normalize();
  // stand back until the whole model width fits the screen (a tall phone needs more distance)
  const hfov = 2 * Math.atan(Math.tan(camera.fov * D2R / 2) * camera.aspect);
  const dist = Math.max((Math.max(modelSize.x, modelSize.z) * 0.62) / Math.tan(hfov / 2), 0.9);
  camera.position.copy(target).addScaledVector(dir, dist);
  controls.target.copy(target);
  controls.update();
}

// ---------------- name tags ----------------
const tags = [];
function buildTags() {
  const host = $('tags');
  for (const s of DATA.spaces) {
    if (!s.anchor) continue;
    const el = document.createElement('div'); el.className = 'tag';
    el.innerHTML = `<div class="stem"></div><div class="dot"></div><div class="hit"></div><div class="pill">${s.name}</div>`;   // name only (user 11/29: no subtitle / level)
    host.appendChild(el);
    const pill = el.querySelector('.pill');
    const has = s.views.length > 0;
    if (!has) el.querySelector('.dot').style.opacity = 0.45;
    const tap = (e) => { e.stopPropagation(); if (has) tapSelect(s); };
    pill.addEventListener('click', tap);
    el.querySelector('.hit').addEventListener('click', tap);
    tags.push({ s, el, pill, stemEl: el.querySelector('.stem'), dotEl: el.querySelector('.dot'),
      dot: toHub(s.anchor), top: null, sx: 0, sy: 0, tx: 0, ty: 0, vis: false, w: 0, h: 0 });
  }
  for (const t of tags) t.top = t.dot.clone().add(new THREE.Vector3(0, t.s.stem, 0));
}
const _v = new THREE.Vector3();
// the camera that draws the hub: the phone's AR camera while in AR, else the 3D view camera
const viewCam = () => (renderer.xr.isPresenting ? renderer.xr.getCamera() : camera);
function project(p, obj) {
  _v.copy(p).applyMatrix4(obj.matrixWorld).project(viewCam());
  return { x: (_v.x * 0.5 + 0.5) * innerWidth, y: (-_v.y * 0.5 + 0.5) * VH, behind: _v.z > 1 };
}
const _camW = new THREE.Vector3();
function updateTags() {
  const order = [];
  viewCam().getWorldPosition(_camW);
  for (const t of tags) {
    const a = project(t.dot, turntable), b = project(t.top, turntable);
    t.vis = !a.behind && !b.behind;
    t.el.classList.toggle('off', !t.vis);
    if (!t.vis) continue;
    t.sx = a.x; t.sy = a.y; t.tx = b.x; t.ty = b.y;
    const len = Math.max(0, a.y - b.y);
    t.el.style.transform = `translate(${a.x}px, ${a.y}px)`;
    t.stemEl.style.height = len + 'px'; t.stemEl.style.top = -len + 'px';
    t.pill.style.left = (b.x - a.x) + 'px'; t.pill.style.top = (b.y - a.y) + 'px';
    // 12/02 review: the pill size is read only when its look changes (reading it every frame forced a layout per tag)
    if (t._mk !== t.pill.className + t.pill.textContent) { t._mk = t.pill.className + t.pill.textContent; t.w = t.pill.offsetWidth; t.h = t.pill.offsetHeight; }
    order.push([t, _camW.distanceTo(_v.copy(t.top).applyMatrix4(turntable.matrixWorld))]);
  }
  order.sort((p, q) => q[1] - p[1]).forEach(([t], i) => { t.el.style.zIndex = i + 1; });
}

// ---------------- reticle: what the screen centre points at ----------------
const ray = new THREE.Raycaster();
let focus = null;                                       // space under the reticle / highlighted
function spaceForGroup(g) { return DATA.spaces.find((s) => s.group === g && s.views.length); }
function pickAt(x, y, slack) {
  // the dots first (and the name of the selected one), then the venue volumes
  let best = null, bd = 1e9;
  for (const t of tags) {
    if (!t.vis || !t.s.views.length) continue;
    let d = Math.hypot(x - t.sx, y - t.sy);
    if (t.s === focus) {
      const cx = t.tx, cy = t.ty - t.h / 2;
      d = Math.min(d, Math.hypot(Math.max(0, Math.abs(x - cx) - t.w / 2), Math.max(0, Math.abs(y - cy) - t.h / 2)));
    }
    if (d <= slack && d < bd) { bd = d; best = t.s; }
  }
  if (best) return best;
  const vc = viewCam();
  ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -(y / VH) * 2 + 1), vc.isArrayCamera && vc.cameras.length ? vc.cameras[0] : vc);
  const meshes = [];
  for (const [name, g] of Object.entries(groups)) if (g.node.visible) meshes.push(...g.meshes);
  const hit = ray.intersectObjects(meshes, false)[0];
  return hit ? spaceForGroup(hit.object.userData.group) || null : null;
}
const tagsLive = () => lidOpen && lidFade < 0.05;
function setFocus(s) {
  if (s === focus) return;
  focus = s;
  $('reticle').classList.toggle('on', !!s);
  for (const t of tags) t.el.classList.toggle('on', t.s === s);
  setVenueTarget(s ? s.group : null);        // the venue under the reticle shows its render look (Unity hover)
}

// Taps (user 11/29). AR (Android): the reticle selects, one tap anywhere opens the selected space.
// Elsewhere (iPhone, 3D view): first tap on a dot / venue selects it (render look + name), a second tap on it opens the 360,
// a tap on empty space clears the selection.
function tapSelect(s) {
  if (mode !== 'hub' || busy || !tagsLive()) return;
  if (inAR()) { if (s) openSpace(s); return; }
  if (s && s === focus) openSpace(s); else setFocus(s);
}
// 12/02 re-check: a pinch whose second finger lifted first, quickly, could count as a tap (and open a 360) -> a gesture
// that ever had two fingers down is never a tap
let down = null; const _ptrs = new Set();
canvas.addEventListener('pointerdown', (e) => {
  _ptrs.add(e.pointerId);
  if (_ptrs.size > 1) { if (down) down.multi = true; return; }
  down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, multi: false };
});
const _ptrEnd = (e) => { _ptrs.delete(e.pointerId); if (!_ptrs.size && down?.multi) down = null; };
canvas.addEventListener('pointercancel', _ptrEnd);
addEventListener('pointerup', (e) => { if (e.target !== canvas) _ptrEnd(e); });     // released over a button / outside
canvas.addEventListener('pointerup', (e) => {
  const d = down; _ptrEnd(e);
  if (!d || d.multi || d.id !== e.pointerId) return;
  const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y), dt = performance.now() - d.t;
  down = null;
  if (mode !== 'hub' || moved > 10 || dt > 450 || !tagsLive()) return;
  tapSelect(pickAt(e.clientX, e.clientY, 22));
});

// ---------------- lid ----------------
$('btnLid').addEventListener('click', () => {
  lidOpen = !lidOpen;
  $('btnLid').textContent = lidOpen ? 'Close Model' : 'Open Model';
  updateARLink();
});
function updateLid(dt) {
  if (!lid) return;
  // as Unity's TPAC_LidController: the venues are only on while the lid is opening / off (the lobby stays on)
  const venuesOn = lidOpen || lidFade < 1;
  for (const n of ['GRAND_HALL', 'DANCE_HALL', 'BLACK_BOX', 'L5', 'CABARET_RENDER']) if (groups[n]) groups[n].node.visible = venuesOn;
  const want = lidOpen ? 0 : 1;
  if (lidFade === want) return;
  // user 11/29: the whole lid switches off / on at once, no fade
  lidFade = want;
  lid.node.visible = lidFade > 0.5;
  for (const n of ['GRAND_HALL', 'DANCE_HALL', 'BLACK_BOX', 'L5', 'CABARET_RENDER']) if (groups[n]) groups[n].node.visible = lidOpen;
}

// ---------------- Spaces list (every space, also the ones with no volume in the model) ----------------
let spacesOpen = false;
function buildSpaces() {
  const list = $('spacerows'); list.innerHTML = '';
  for (const s of DATA.spaces) {
    const b = document.createElement('button');
    b.innerHTML = `<span>${s.name}</span><svg class="chev" viewBox="0 0 24 24"><path d="M9.5 6.5 15 12l-5.5 5.5"/></svg>`;
    b.disabled = !s.views.length;
    b.addEventListener('click', () => { closeSpaces(); openSpace(s); });
    list.appendChild(b);
  }
}
buildSpaces();
function placeSpaces() {
  const r = $('btnSpaces').getBoundingClientRect(), bar = $('hubbar').getBoundingClientRect(), L = $('spacelist');
  L.style.left = Math.max(12 + SAFE.l, Math.min(r.left, innerWidth - L.offsetWidth - 12 - SAFE.r)) + 'px';
  L.style.bottom = (document.documentElement.clientHeight - bar.top + 14) + 'px';   // layout-viewport frame, as the bar
}
function openSpaces() { spacesOpen = true; placeSpaces(); $('spacelist').classList.add('open'); $('btnSpaces').classList.add('open'); $('spacesLabel').textContent = 'Close'; }
function closeSpaces() { spacesOpen = false; $('spacelist').classList.remove('open'); $('btnSpaces').classList.remove('open'); $('spacesLabel').textContent = 'Spaces'; }
$('btnSpaces').addEventListener('click', () => (spacesOpen ? closeSpaces() : openSpaces()));
canvas.addEventListener('pointerdown', () => { if (spacesOpen) closeSpaces(); });

// ---------------- AR (Android Chrome, WebXR): the model is placed on the floor / a table and stays there ----------------
let modelReady = false, xrSession = null, hitSource = null, placed = false, placeSince = 0;
const arSupportedP = (navigator.xr && navigator.xr.isSessionSupported) ? navigator.xr.isSessionSupported('immersive-ar').catch(() => false) : Promise.resolve(false);
const inAR = () => !!xrSession;
const placeRing = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.105, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
placeRing.visible = false; hub.add(placeRing);
$('btn3D').addEventListener('click', () => $('loading').classList.add('done'));
$('btnStartAR').addEventListener('click', startAR);
async function startAR() {
  try {
    xrSession = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'local-floor'], domOverlay: { root: $('ui') } });
  } catch (err) { xrSession = null; flash('AR could not start on this phone'); $('loading').classList.add('done'); return; }
  // 12/02 review: a failure half-way used to leave the session set and the logo screen up
  try {
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    await renderer.xr.setSession(xrSession);
    hitSource = await xrSession.requestHitTestSource({ space: await xrSession.requestReferenceSpace('viewer') });
  } catch (err) {
    const s = xrSession; xrSession = null; hitSource = null; renderer.xr.enabled = false;
    s?.end().catch(() => {});
    flash('AR could not start on this phone'); $('loading').classList.add('done'); return;
  }
  document.body.classList.add('ar');
  if (plinth) plinth.visible = true;
  baseParts.forEach((o) => { o.visible = false; });
  $('loading').classList.add('done');
  hub.background = null; controls.enabled = false;
  $('btnAR').classList.add('hidden'); $('btnMove').classList.remove('hidden');
  startPlacing();
  xrSession.addEventListener('select', () => { if (placed && mode === 'hub' && focus) openSpace(focus); });
  xrSession.addEventListener('end', () => {
    xrSession = null; hitSource = null; renderer.xr.enabled = false;
    if (plinth) plinth.visible = false;
    baseParts.forEach((o) => { o.visible = true; });
    document.body.classList.remove('ar'); hub.background = BG; controls.enabled = true;
    $('btnAR').classList.remove('hidden'); $('btnMove').classList.add('hidden'); $('placehint').classList.add('hidden');
    turntable.visible = true; turntable.position.set(0, 0, 0); turntable.rotation.set(0, 0, 0); placeRing.visible = false;
    sphere.position.set(0, 0, 0); sphere.rotation.set(0, 0, 0);     // 12/02 review: the 360 leaves its AR offsets
    if (mode === 'pano') controls.enabled = false;
    frameStart(); resize();
  });
}
// buttons / lists in the overlay must not also count as an AR tap (registered once; 12/02 review: it piled up per AR start)
$('ui').addEventListener('beforexrselect', (e) => { if (e.target.closest('button, a, .poplist, .hit, .pill')) e.preventDefault(); });
function startPlacing() { placed = false; placeSince = 0; turntable.visible = false; $('placehint').classList.remove('hidden'); setFocus(null); }
$('btnMove').addEventListener('click', startPlacing);
const _hm = new THREE.Matrix4(), _hp = new THREE.Vector3(), _cp = new THREE.Vector3();
// the first steady floor / table hit in front of the phone: the model is set down there, upright, entrance toward the visitor
function updatePlacing(frame) {
  if (placed || !hitSource || !frame) return;
  const hits = frame.getHitTestResults(hitSource);
  const ref = renderer.xr.getReferenceSpace();
  const pose = hits.length ? hits[0].getPose(ref) : null;
  if (!pose) { placeRing.visible = false; placeSince = 0; return; }
  _hm.fromArray(pose.transform.matrix); _hp.setFromMatrixPosition(_hm);
  placeRing.position.copy(_hp); placeRing.visible = true;
  if (!placeSince) placeSince = performance.now();
  if (performance.now() - placeSince < 700) return;
  renderer.xr.getCamera().getWorldPosition(_cp);
  // the plinth stands on the hit point (its centre, its foot on the floor); the model sits on it at 0.9 m as in the hub
  const yaw = Math.atan2(-(_cp.x - _hp.x), -(_cp.z - _hp.z));
  turntable.rotation.set(0, yaw, 0);
  const foot = plinth?.userData.foot ? plinth.userData.foot.clone().applyEuler(turntable.rotation) : new THREE.Vector3();
  turntable.position.copy(_hp).sub(foot);
  turntable.visible = true; placed = true; placeRing.visible = false;
  $('placehint').classList.add('hidden');
}

// ---------------- B: AR Quick Look (iPhone) / Scene Viewer (Android) ----------------
function updateARLink() {
  const a = $('btnAR');
  // iPhone: one AR file (tools\phone_ar_usdz.py): plinth + model, lid on; Open / Close Model buttons on the plinth,
  // Grand Hall tag = its render look. View in AR first shows the instructions card; its Start AR link opens Quick Look.
  // View in AR is a plain button (11/29): as an <a rel="ar"> Safari opened Quick Look itself and the card never showed
  if (isIOS) {
    $('arGo').href = `model/tpac_ar.usdz${V}#allowsContentScaling=0`;
  } else if (isAndroid) {
    const file = new URL(`model/${lidOpen ? 'tpac_ar_open' : 'tpac_ar_closed'}.glb${V}`, location.href).href;
    a.dataset.href = `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(file)}&mode=ar_only&resizable=false&title=TPAC#Intent;scheme=https;package=com.google.ar.core;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(location.href)};end;`;
  } else a.classList.add('hidden');
}
updateARLink();
const OPEN_IN = `open this page in <b>${isIOS ? 'Safari' : 'Chrome'}</b> (the ••• menu, then <b>Open in ${isIOS ? 'Safari' : 'Browser'}</b>)`;
$('btnAR').addEventListener('click', () => {
  // 12/02 re-check: in-app browsers (KakaoTalk, Instagram...) cannot open AR - the tap only showed the raw file
  if (inAppBrowser) { flash(`AR needs the phone's own browser: ${OPEN_IN}`, 6000); return; }
  if (isIOS) $('arsheet').classList.remove('hidden');
  else if (isAndroid && $('btnAR').dataset.href) location.href = $('btnAR').dataset.href;
});
$('arCancel').addEventListener('click', () => $('arsheet').classList.add('hidden'));
$('arGo').addEventListener('click', () => setTimeout(() => $('arsheet').classList.add('hidden'), 400));

// ---------------- phone motion (360 'look around by moving the phone' button) ----------------
// (the Camera button / A+ camera-backed view was removed 11/29: it could not anchor the model on iPhone)
const orient = { q: new THREE.Quaternion(), ok: false };
function deviceQuat(e, out) {
  const euler = new THREE.Euler(e.beta * D2R, e.alpha * D2R, -e.gamma * D2R, 'YXZ');
  out.setFromEuler(euler);
  out.multiply(new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2));
  const so = (screen.orientation?.angle ?? window.orientation ?? 0) * D2R;
  out.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -so));
  return out;
}
window.addEventListener('deviceorientation', (e) => {
  if (e.alpha == null) return;
  deviceQuat(e, orient.q); orient.ok = true;
  // 12/02 review: on iPhone the first reading can come well after motion is switched on -> the view is lined up on it
  try { if (look.gyroPending) { look.gyroOff = yawOf(orient.q) - look.yaw * D2R; look.gyroPending = false; } } catch { /* before the 360 code is set up */ }
});
// 'granted' | 'denied' | 'error' (iPhone: no tap behind the ask, so no popup either). Must be called inside a tap handler.
function askMotion() {
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    return DeviceOrientationEvent.requestPermission().then((r) => (r === 'granted' ? 'granted' : 'denied'), () => 'error');
  }
  return Promise.resolve('granted');
}
// 12/02 user (as SUNY): the tap that opens a space from the model (name tag, Spaces list) also asks for phone motion,
// and motion is on when allowed. Someone who said no (or turned it off) gets a note on the motion button; tapping the
// note or the button asks again / turns motion on, and turns it off when it is on.
const phoneUI = isIOS || isAndroid;
let motionAsked = false, motionDenied = false, motionUserOff = false, tipTimer = 0, tipOnce = false, gyroWait = 0;
function setMotion(on) {
  look.gyro = on; look.gyroPending = on; $('btnGyro').classList.toggle('on', on);
  if (!$('motiontip').classList.contains('hidden')) showMotionTip();
  // 12/02 re-check: allowed but no sensor readings (no gyroscope, in-app browsers) used to freeze the 360 -> give it
  // 1.5 s, then motion goes off again and dragging works as before
  clearTimeout(gyroWait);
  if (on) gyroWait = setTimeout(() => {
    if (look.gyro && look.gyroPending) { setMotion(false); motionUserOff = true; flash('Phone motion is not available here. Drag to look around.', 3500); }
  }, 1500);
}
function motionOn() {                          // call from a tap
  return askMotion().then((r) => {
    if (r === 'granted') { motionDenied = false; motionUserOff = false; setMotion(true); return true; }
    if (r === 'denied') { motionDenied = true; if (mode === 'pano') showMotionTip(); }
    return false;
  });
}
function showMotionTip() {
  if (mode !== 'pano' || !phoneUI || $('btnGyro').classList.contains('hidden')) return;   // (hidden: no place to point at yet)
  const tip = $('motiontip'), b = $('btnGyro').getBoundingClientRect();
  $('mtTitle').textContent = look.gyro ? 'Motion On' : 'Look Around by Moving Your Phone';
  $('mtSub').textContent = look.gyro ? 'Tap to Turn Off' : 'Tap to Turn On';
  tip.style.top = (b.bottom + 10) + 'px';
  tip.style.right = Math.max(8, innerWidth - b.right) + 'px';
  tip.style.setProperty('--ax', (b.width / 2 - 6) + 'px');
  tip.classList.remove('hidden'); $('btnGyro').classList.add('hint');
  clearTimeout(tipTimer); tipTimer = setTimeout(hideMotionTip, 5000);
}
function hideMotionTip() { clearTimeout(tipTimer); $('motiontip').classList.add('hidden'); $('btnGyro').classList.remove('hint'); }
function toggleMotion() {
  hideMotionTip();
  if (look.gyro) { motionUserOff = true; setMotion(false); return; }
  motionOn().then((ok) => {
    if (!ok && motionDenied) flash(isStandalone
      ? 'Motion access is off. Close the TPAC app (swipe it away) and open it again to be asked again.'
      : 'Motion access is off for this page. Close the page and open it again to be asked again.', 4500);
  });
}
const yawOf = (q) => { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q); return Math.atan2(f.x, -f.z); };

// touches (360: drag to look, two fingers to zoom)
const touches = new Map();
canvas.addEventListener('pointerdown', (e) => { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
canvas.addEventListener('pointermove', (e) => {
  const p = touches.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x; p.x = e.clientX; p.y = e.clientY;
  if (mode === 'pano') panoDrag(dx, e.clientY - (p.py ?? e.clientY), e);
  p.py = e.clientY;
});
const endTouch = (e) => { touches.delete(e.pointerId); };
canvas.addEventListener('pointerup', endTouch); canvas.addEventListener('pointercancel', endTouch);
addEventListener('pointerup', endTouch); addEventListener('pointercancel', endTouch);   // released off the canvas (12/02)
function pinchLen() { const [a, b] = [...touches.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; }

// ---------------- 360 viewer ----------------
// Transitions as in Unity (TPAC_PanoramaViewer, Dip To Black, 11/29): nothing moves while the picture can be seen.
//   model -> 360: black fades in over the model (0.3 s), the view is set while dark, the view comes up (0.4 s)
//   view -> view (also < >, Other Spaces): quick cut to dark (0.1 s), new view comes up (0.3 s)
//   360 -> model: the view goes dark (0.3 s), the black fades away and the model is there (0.4 s)
const pano = new THREE.Scene();
const panoCam = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
const PANO_VS = `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
// Same mapping as Unity's TPAC_PanoramaStereo: u = heading / 360 + 0.5 (heading clockwise from Unity +z = three -z)
const PANO_FS = `
uniform sampler2D t0, t1, tp; uniform float full, opacity, dim; varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float u = atan(d.x, -d.z) * 0.15915494 + 0.5;
  float v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5;
  vec4 c = vec4(0.0);
  // both halves are always read (texture reads inside a branch gave a dotted seam where the halves meet)
  float uu = u * 2.0;
  vec4 a = texture2D(t0, vec2(clamp(uu, 0.0, 1.0), v)), b = texture2D(t1, vec2(clamp(uu - 1.0, 0.0, 1.0), v)), p = texture2D(tp, vec2(u, v));
  if (full > 0.5) c = uu < 1.0 ? a : b;
  else if (full > -0.5) c = p;
  gl_FragColor = vec4(c.rgb * dim, opacity);
  #include <colorspace_fragment>
}`;
const sphere = new THREE.Mesh(new THREE.SphereGeometry(50, 96, 64), new THREE.ShaderMaterial({
  vertexShader: PANO_VS, fragmentShader: PANO_FS, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false,
  uniforms: { t0: { value: null }, t1: { value: null }, tp: { value: null }, full: { value: -1 }, opacity: { value: 0 }, dim: { value: 0 } } }));
sphere.frustumCulled = false; pano.add(sphere);
const U = sphere.material.uniforms;
window.TPAC_DEBUG = { U, look: null, cam: null };
const texLoader = new THREE.TextureLoader();
function loadTex(url) {
  return new Promise((res, rej) => texLoader.load(url, (t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; res(t);
  }, undefined, rej));
}
function setTextures(tp) {
  for (const k of ['t0', 't1', 'tp']) { if (U[k].value && U[k].value !== tp) U[k].value.dispose(); U[k].value = null; }
  U.tp.value = tp; U.full.value = tp ? 0 : -1;
}

let mode = 'hub';                            // 'hub' | 'pano'
let cur = { s: null, i: 0 }, loadToken = 0, busy = false;
const look = { yaw: 0, pitch: 0, fov: 75, vy: 0, gyro: false, gyroOff: 0, gyroPending: false };
window.TPAC_DEBUG.look = look; window.TPAC_DEBUG.cam = panoCam;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
// frame-stepped fade: a slow frame (e.g. an image upload) can not skip the fade, it only slows it
function ramp(sec, set) {
  return new Promise((res) => {
    let t = 0, last = performance.now();
    set(0);
    const step = () => {
      const now = performance.now(); t += Math.min(now - last, 34) / 1000; last = now;
      const k = Math.min(1, t / sec);
      set(THREE.MathUtils.smoothstep(k, 0, 1));
      if (k < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
}

// every view of every space, in catalog order (the < > buttons, as TPAC_ControllerButtons.Step)
const ALL = [];
for (const s of DATA.spaces) s.views.forEach((v, i) => ALL.push({ s, i }));

function applyView(s, i) {                   // while dark: the camera takes the view's start direction and zoom at once
  const v = s.views[i];
  cur = { s, i };
  lastYP = null; look.yaw = v.yaw; look.pitch = THREE.MathUtils.clamp(v.pitch, -60, 60); look.fov = v.fov > 0 ? v.fov : 75; look.vy = 0;
  // AR: the phone looks around by itself; turn the sphere so the view's start direction is where the phone points now
  sphere.rotation.set(0, 0, 0);
  if (inAR()) {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(renderer.xr.getCamera().getWorldQuaternion(new THREE.Quaternion()));
    sphere.rotation.y = v.yaw * D2R - Math.atan2(f.x, -f.z);
  }
  if (look.gyro && orient.ok && !look.gyroPending) look.gyroOff = yawOf(orient.q) - look.yaw * D2R;
  snapFov = true;
  updatePanoCam(0);
}
// Load a view: the preview always, the full halves if they come quickly. Everything is decoded and sent to the GPU
// here, while the screen is dark, so nothing stalls or pops once the view is visible.
async function loadView(v) {
  const fullP = Promise.all([loadTex(`pano/${v.key}_0.jpg${V}`), loadTex(`pano/${v.key}_1.jpg${V}`)]);
  fullP.catch(() => {});
  // 12/02 review: on a weak signal a stalled image kept the screen black with every button locked -> give up after 12 s
  const tpP = loadTex(`pano/${v.key}_p.jpg${V}`);
  const late = sleep(12000).then(() => { throw new Error('timeout'); }); late.catch(() => {});   // (no stray error once loaded)
  let tp;
  try { tp = await Promise.race([tpP, late]); }
  catch (e) { tpP.then((t) => t.dispose(), () => {}); throw e; }        // a preview that comes after giving up is freed
  const full = await Promise.race([fullP, sleep(900).then(() => null)]).catch(() => null);
  return { tp, full, fullP };
}
// a load that is no longer wanted (Replay / Back mid-load) gives its textures back
function disposeLoad(r) {
  if (!r) return;
  r.tp?.dispose(); r.full?.forEach((t) => t.dispose());
  if (!r.full) r.fullP.then((ab) => ab.forEach((t) => t.dispose())).catch(() => {});
}
function install(r, token) {
  setTextures(r.tp);
  renderer.initTexture(r.tp);
  const put = ([a, b]) => { renderer.initTexture(a); renderer.initTexture(b); U.t0.value = a; U.t1.value = b; U.full.value = 1; };
  if (r.full) put(r.full);
  else r.fullP.then((ab) => { if (token === loadToken && U.tp.value === r.tp) put(ab); else ab.forEach((t) => t.dispose()); }).catch(() => {});
}
async function comeUp(sec) {
  await nextFrame(); await nextFrame();      // the new camera and image are drawn while still dark
  await ramp(sec, (k) => { U.dim.value = k; });
}
let hubView = null;
async function openSpace(s, i = 0) {
  if (!s.views.length || busy) return;
  if (mode === 'pano') return cutTo(s, i);
  // the first space opened by a tap asks for phone motion right here, inside the tap (iPhone only asks from a tap)
  let askP = null;
  if (phoneUI && !inAR() && !motionAsked) { motionAsked = true; askP = motionOn(); }
  closeSpaces(); closeList();                  // 12/01 user: no sub panel left open across a screen change
  // 12/01 user (as Unity): Back to Model returns to the model view you left, with the venue you had picked
  hubView = { pos: camera.position.clone(), target: controls.target.clone(), focus, aspect: camera.aspect };
  // 12/02 review: the model's orbit control kept taking the 360 drags and pinches and replayed them on Back to Model
  controls.enabled = false;
  busy = true; setFocus(null);
  const token = ++loadToken;
  const viewP = loadView(s.views[i]);
  // 1. black fades in over the model
  mode = 'pano'; U.dim.value = 0; U.opacity.value = 0; setTextures(null);
  await ramp(0.3, (k) => { U.opacity.value = k; });
  document.body.classList.add('pano');
  $('hubbar').classList.add('hidden');
  // 2. dark: image + camera set
  let r; try { r = await viewP; } catch { flash('Could not load this view. Check your connection.'); }
  if (token !== loadToken) { disposeLoad(r); return; }
  // 12/02 re-check: a failed first load left a black 360 with its bar -> back to the model instead
  if (!r) { busy = false; await backToModel(); return; }
  install(r, token);
  applyView(s, i); buildPanoBar(); showBar(true);
  // 3. the view comes up
  await comeUp(0.4);
  busy = false;
  // motion off after the ask (said no, or no popup could show) -> the note on the motion button; the first time with
  // motion on it says how to turn it off
  const ok = askP ? await askP : look.gyro;
  if (mode === 'pano' && ((!ok && !motionUserOff) || !tipOnce)) { tipOnce = true; showMotionTip(); }
}
async function cutTo(s, i) {
  if (busy || (s === cur.s && i === cur.i)) return;
  busy = true; closeList();
  const token = ++loadToken, prev = cur;
  cur = { s, i }; updateBarState();            // highlight moves at once
  const viewP = loadView(s.views[i]);
  const from = U.dim.value;
  await ramp(0.1, (k) => { U.dim.value = from * (1 - k); });
  // 12/02 re-check: the old view's two full-size halves (~130 MB on the GPU) stayed while the new ones loaded - on an
  // iPhone, quick < > taps could get the app killed. Now dark, they go; the small preview stays as the fallback.
  for (const k of ['t0', 't1']) { if (U[k].value) U[k].value.dispose(); U[k].value = null; }
  if (U.tp.value) U.full.value = 0;
  let r; try { r = await viewP; } catch { flash('Could not load this view'); }
  if (token !== loadToken) { busy = false; disposeLoad(r); return; }
  // 12/02 review: a view that failed to load used to take the bar's name over the old picture -> the old view comes back
  if (!r) { cur = prev; updateBarState(); await comeUp(0.3); busy = false; return; }
  install(r, token);
  applyView(s, i); buildPanoBar();
  await comeUp(0.3);
  busy = false;
}
async function backToModel() {
  if (mode !== 'pano' || busy) return;
  busy = true; closeList(); showBar(false);
  const from = U.dim.value;
  await ramp(0.3, (k) => { U.dim.value = from * (1 - k); });
  loadToken++; setTextures(null);
  document.body.classList.remove('pano');
  $('hubbar').classList.remove('hidden');
  mode = 'hub';
  if (hubView && !inAR()) {
    camera.position.copy(hubView.pos); controls.target.copy(hubView.target);
    // 12/02 review: the phone may have turned while in the 360 -> same direction, distance for the screen shape now
    if (hubView.aspect && Math.abs(camera.aspect - hubView.aspect) > 0.02) {
      const off = camera.position.clone().sub(controls.target);
      off.setLength(THREE.MathUtils.clamp(off.length() * fitDist(camera.aspect) / fitDist(hubView.aspect), controls.minDistance, controls.maxDistance));
      camera.position.copy(controls.target).add(off);
    }
    controls.update();
  }
  if (!inAR()) controls.enabled = true;
  if (hubView && hubView.focus && tagsLive()) setFocus(hubView.focus);
  hubView = null;
  await ramp(0.4, (k) => { U.opacity.value = 1 - k; });
  busy = false;
}
function step(dir) {
  const n = ALL.findIndex((e) => e.s === cur.s && e.i === cur.i);
  if (n < 0 || ALL.length < 2) return;
  const e = ALL[((n + dir) % ALL.length + ALL.length) % ALL.length];
  cutTo(e.s, e.i);
}

// ---- bar: [Other Spaces] [<] [views] [>] [Back to model]  (A3-1) ----
// (12/02 re-check: no motion button on a computer - it froze dragging there)
function showBar(on) { if (!on) hideMotionTip(); $('panobar').classList.toggle('hidden', !on); $('btnGyro').classList.toggle('hidden', !on || !phoneUI); if (on) fitBar(); }
let barSpace = null;                         // the space whose view buttons the bar shows
function buildPanoBar() {
  const s = cur.s, box = $('views');
  box.innerHTML = ''; barSpace = s;
  // 12/01 (as Unity TPAC_PanoramaUI 11/30): a single-view space shows its own name in the middle, marked as the current
  // one, so the bar keeps the same shape everywhere and says where you are
  const nameOnly = s.views.length === 1;
  const multi = s.views.length > 1 || nameOnly;
  $('panobar').classList.toggle('single', !multi);
  box.classList.toggle('hidden', !multi);
  s.views.forEach((v, i) => {
    const b = document.createElement('button'); b.textContent = nameOnly ? s.name : v.name;
    b.addEventListener('click', () => cutTo(s, i));
    box.appendChild(b);
  });
  updateBarState();
  fitBar();
  // Other Spaces list: the OTHER spaces only (the open one is left out), names only
  const list = $('otherrows'); list.innerHTML = '';
  for (const o of DATA.spaces) {
    if (o === s) continue;
    const b = document.createElement('button');
    b.innerHTML = `<span>${o.name}</span><svg class="chev" viewBox="0 0 24 24"><path d="M9.5 6.5 15 12l-5.5 5.5"/></svg>`;
    b.disabled = !o.views.length;
    b.addEventListener('click', () => cutTo(o, 0));
    list.appendChild(b);
  }
}
function updateBarState() {
  const views = $('views');
  // 12/02 user: on [>] into the next space its first view lit up on the old space's buttons for a moment -> the
  // highlight moves only within the space the bar shows; the new space's bar comes with its own
  if (cur.s !== barSpace) return;
  [...views.children].forEach((b, i) => b.classList.toggle('on', i === cur.i));
  // a narrow phone may not show every view name: keep the current one in sight
  const on = views.children[cur.i];
  // 12/02 user: the selected name must always show whole -> centred where possible, never under the 14 px edge fades
  if (on && views.scrollWidth > views.clientWidth + 1) {
    const max = views.scrollWidth - views.clientWidth;
    const left = Math.max(0, Math.min(max, on.offsetLeft - (views.clientWidth - on.offsetWidth) / 2));
    views.scrollTo({ left, behavior: fitting ? 'auto' : 'smooth' });
  }
}
// one row when everything fits the screen, otherwise two rows ([<] views [>] on top); smaller view pills if still too wide
let fitting = false;
function fitBar() {
  const bar = $('panobar'), views = $('views');
  if (bar.classList.contains('hidden')) return;
  bar.classList.remove('stack', 'tight');
  const room = innerWidth - SAFE.l - SAFE.r - 24;
  // natural width of one row: the two side buttons at their own size + [<] views [>] at full length
  const need = $('btnOther').offsetWidth + $('btnBack').offsetWidth + bar.querySelector('.mid').scrollWidth + 2 * 14;
  if (need > room) bar.classList.add('stack');
  if (views.scrollWidth > views.clientWidth + 1) bar.classList.add('tight');
  views.classList.toggle('scroll', views.scrollWidth > views.clientWidth + 1);
  fitting = true; updateBarState(); fitting = false;      // a new layout jumps straight to the selected view
  if (listOpen) placeList();
}
// 12/01 user: in landscape the camera covered the left of the bar while the right kept an empty margin. iOS reports the
// same inset on both sides; only the side the camera is on needs it (screen angle 90 = camera left, 270 = camera right).
const SAFE = { l: 0, r: 0 };
const _probe = document.createElement('div');
_probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px);padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
document.body.appendChild(_probe);
function updateSafe() {
  const cs = getComputedStyle(_probe), il = parseFloat(cs.paddingLeft) || 0, ir = parseFloat(cs.paddingRight) || 0;
  const ang = ((screen.orientation?.angle ?? window.orientation ?? 0) + 360) % 360;
  if (innerWidth > innerHeight && (il > 0 || ir > 0)) {
    const m = Math.max(il, ir);
    // 12/01 user: the side away from the camera was too tight -> half the inset there
    const h = Math.round(m * 0.5);
    SAFE.l = ang === 90 ? m : h; SAFE.r = ang === 270 ? m : h;
    if (ang !== 90 && ang !== 270) { SAFE.l = il; SAFE.r = ir; }
  } else { SAFE.l = il; SAFE.r = ir; }
  document.documentElement.style.setProperty('--sl', SAFE.l + 'px');
  document.documentElement.style.setProperty('--sr', SAFE.r + 'px');
}
updateSafe();
// TEMP 12/02 (one iPhone check, remove after): on the logo screen only, the sizes iOS gives + a red line where the screen
// bottom should be (screen height) and a cyan line at the page's own bottom -> one screenshot shows which one is real
const _dg = document.createElement('div'), _dr = document.createElement('div'), _dc = document.createElement('div');
_dg.style.cssText = 'position:fixed;left:10px;right:10px;top:calc(env(safe-area-inset-top,0px) + 60px);z-index:99;font:12px/1.5 monospace;color:#0f0;pointer-events:none;white-space:pre-wrap';
_dr.style.cssText = 'position:fixed;left:0;right:0;height:4px;background:#f00;z-index:99;pointer-events:none';
_dc.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:4px;background:#0ff;z-index:99;pointer-events:none';
document.body.append(_dg, _dr, _dc);
function diagShow() {
  if ($('loading').classList.contains('done')) { _dg.remove(); _dr.remove(); _dc.remove(); return; }
  const cs = getComputedStyle(_probe), full = innerHeight >= innerWidth ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  _dr.style.top = (full - 40) + 'px';
  _dg.textContent = `screen ${screen.width} x ${screen.height}\ninner ${innerWidth} x ${innerHeight}\nclient ${document.documentElement.clientHeight}\nvisual ${Math.round(visualViewport?.height || 0)} top ${Math.round(visualViewport?.offsetTop || 0)}\nsafe top ${cs.paddingTop} bottom ${cs.paddingBottom}\nstandalone ${isStandalone ? 'yes' : 'no'}  v ${document.querySelector('script[src*="app.js"]')?.src.split('v=')[1] || ''}`;
  setTimeout(diagShow, 500);
}
diagShow();
// 12/02 user (iPhone): after landscape and back to portrait the hub buttons sat higher than at the start - Safari kept
// the landscape scroll / height -> on every turn the page goes back to the top and takes the window's real height
function relayout(withResize = true) {
  // 12/02 review: the 3D view could stay stretched when iOS reported the new size late -> resize() on every pass
  if (scrollX || scrollY) window.scrollTo(0, 0);
  // 12/02 user: every height correction (screen height, tallest seen, safe-area top) misfired on the iPhone and the
  // layout was right before them -> removed; the page keeps its own height, as before (backup app_before_heightrevert.js)
  // 12/02: the full-screen height tries put the buttons off the bottom on the iPhone -> none (backup app_before_revert2.js)
  // 12/02 user's iPhone screenshots (launch logo + hub): the page is drawn from the very top (black under the status bar)
  // but ends one status bar height short of the screen bottom; the light strip below is outside the page. In the normal
  // shot the page reaches the bottom. -> only in that state (iPhone home-screen app, page under the status bar, short by
  // that status bar height) the full-screen layers are stretched to the screen bottom (--apph / --vvb). The earlier try
  // left the buttons with no margin: there iOS also reports no home-bar inset -> the usual 34 px is put back.
  // 12/02 iPhone numbers: clientHeight stays 812 even when all is right (inner 874) -> the page height is innerHeight
  const root = document.documentElement, ch = innerHeight;
  VH = ch;
  let fix = false;
  if (isIOS && isIPhone && isStandalone && Math.abs((window.visualViewport?.scale || 1) - 1) < 0.01) {
    const cs = getComputedStyle(_probe), st = parseFloat(cs.paddingTop) || 0, sb = parseFloat(cs.paddingBottom) || 0;
    const full = innerHeight >= innerWidth ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
    // 12/02 user video: flicker up / down - switching the page height on and off made iOS report the other height each
    // time -> in portrait the page always takes the full screen height (from short-by-status-bar up to full), so the
    // setting never toggles; when iOS gives the full height, --vvb is 0 and nothing moves.
    if (st >= 20 && ch <= full && full - ch <= st + 12) {
      fix = true; VH = full;
      root.style.setProperty('--apph', full + 'px');
      root.style.setProperty('--vvb', (ch - full) + 'px');
      if (sb < 1) root.style.setProperty('--safe-b', '34px'); else root.style.removeProperty('--safe-b');
    }
  }
  if (!fix) { root.style.removeProperty('--apph'); root.style.removeProperty('--vvb'); root.style.removeProperty('--safe-b'); }
  updateSafe(); fitBar();
  if (withResize) { resize(); if (!$('motiontip').classList.contains('hidden')) showMotionTip(); if (spacesOpen) placeSpaces(); }
}
relayout(false);                               // at start: resize() runs later, once its state exists
addEventListener('orientationchange', () => { for (const t of [60, 300, 700, 1200]) setTimeout(relayout, t); });
window.visualViewport?.addEventListener('resize', () => requestAnimationFrame(() => relayout()));
window.visualViewport?.addEventListener('scroll', () => requestAnimationFrame(() => relayout()));
// coming back to the page (app switch, AR Quick Look, back from another tab): Safari may hand back a stale layout
const _back = () => { for (const t of [0, 250, 700]) setTimeout(relayout, t); };
addEventListener('pageshow', _back);
document.addEventListener('visibilitychange', () => { if (!document.hidden) _back(); });
addEventListener('resize', () => requestAnimationFrame(() => { relayout(); if (spacesOpen) placeSpaces(); }));
let listOpen = false;
function placeList() {
  // left edge on the Other Spaces button, bottom just above the whole bar (on a tall phone the bar has two rows)
  const r = $('btnOther').getBoundingClientRect(), bar = $('panobar').getBoundingClientRect(), L = $('otherlist');
  L.style.left = Math.max(12 + SAFE.l, Math.min(r.left, innerWidth - L.offsetWidth - 12 - SAFE.r)) + 'px';
  L.style.bottom = (document.documentElement.clientHeight - bar.top + 14) + 'px';   // layout-viewport frame, as the bar
}
function openList() { listOpen = true; $('panobar').classList.add('listopen'); placeList(); $('otherlist').classList.add('open'); $('btnOther').classList.add('open'); $('otherLabel').textContent = 'Close'; }
function closeList() { listOpen = false; $('panobar').classList.remove('listopen'); $('otherlist').classList.remove('open'); $('btnOther').classList.remove('open'); $('otherLabel').textContent = 'Other Spaces'; }
$('btnOther').addEventListener('click', () => (listOpen ? closeList() : openList()));
$('btnPrev').addEventListener('click', () => step(-1));
$('btnNext').addEventListener('click', () => step(1));
$('btnBack').addEventListener('click', backToModel);
addEventListener('keydown', (e) => {
  if (mode !== 'pano') return;
  if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1); else if (e.key === 'Escape') backToModel();
});
$('btnGyro').addEventListener('click', toggleMotion);
$('motiontip').addEventListener('click', toggleMotion);
document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#motiontip, #btnGyro')) hideMotionTip(); }, true);

// drag to look, pinch / wheel to zoom
function panoDrag(dx, dy) {
  if (touches.size > 1 || busy) return;
  const k = look.fov / VH;
  if (look.gyro && orient.ok && !look.gyroPending) look.gyroOff += dx * k * D2R;   // (12/02: only while readings come)
  else { look.yaw -= dx * k; look.pitch = THREE.MathUtils.clamp(look.pitch + dy * k, -85, 85); look.vy = -dx * k * 60; }
}
let pf0 = 0, fov0 = 75, snapFov = false;
canvas.addEventListener('pointerdown', () => { if (mode === 'pano' && touches.size === 2) { pf0 = pinchLen(); fov0 = look.fov; } });
canvas.addEventListener('pointermove', () => { if (mode === 'pano' && touches.size === 2 && pf0) look.fov = THREE.MathUtils.clamp(fov0 * pf0 / pinchLen(), 25, 100); });
canvas.addEventListener('pointerup', () => { pf0 = 0; });
canvas.addEventListener('pointerdown', () => { if (listOpen) closeList(); });
canvas.addEventListener('wheel', (e) => { if (mode === 'pano') look.fov = THREE.MathUtils.clamp(look.fov + Math.sign(e.deltaY) * 5, 25, 100); }, { passive: true });

// 12/01 user (as SUNY): the bar steps back while the view turns, by finger or by phone motion, and returns 1.4 s after
let lookTimer = 0, lastYP = null, lookHold = 0;
// 12/01 user: with phone motion on, the bar stayed faint even while tapping it -> a touch on the bar (or any button) brings
// it back at once and keeps it up for 2.5 s; phone motion only counts when it is a real turn (over 25 deg/s), not hand shake
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest && e.target.closest('#panobar, .poplist, button')) {
    lookHold = performance.now() + 2500; clearTimeout(lookTimer); document.body.classList.remove('looking');
  }
}, true);
function looking() {
  if (mode !== 'pano' || performance.now() < lookHold) return;
  document.body.classList.add('looking');
  clearTimeout(lookTimer); lookTimer = setTimeout(() => document.body.classList.remove('looking'), 1400);
}
function updatePanoCam(dt) {
  if (!touches.size && !look.gyro && Math.abs(look.vy) > 0.01) { look.yaw += look.vy * dt; look.vy *= Math.pow(0.04, dt); }
  if (mode === 'pano') {
    const dd = lastYP ? Math.abs(look.yaw - lastYP[0]) + Math.abs(look.pitch - lastYP[1]) : 0;
    if (lastYP && (look.gyro ? dd / Math.max(dt, 1e-3) > 25 : dd > 0.25)) looking();
    lastYP = [look.yaw, look.pitch];
  } else lastYP = null;
  if (look.gyro && orient.ok && !look.gyroPending) {
    panoCam.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), look.gyroOff).multiply(orient.q);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(panoCam.quaternion);
    look.yaw = Math.atan2(f.x, -f.z) / D2R; look.pitch = Math.asin(THREE.MathUtils.clamp(f.y, -1, 1)) / D2R;
  } else panoCam.rotation.set(look.pitch * D2R, -look.yaw * D2R, 0, 'YXZ');
  // the saved field of view is vertical on a wide screen; on a tall phone keep it as the horizontal one
  const a = innerWidth / VH;
  const vfov = a >= 1 ? look.fov : Math.min(115, 2 * Math.atan(Math.tan(look.fov * D2R / 2) / a) / D2R);
  if (snapFov) { panoCam.fov = vfov; snapFov = false; panoCam.updateProjectionMatrix(); }
  else if (Math.abs(panoCam.fov - vfov) > 0.01) { panoCam.fov += (vfov - panoCam.fov) * Math.min(1, dt * 12); panoCam.updateProjectionMatrix(); }
}

// ---------------- hints ----------------
let flashTimer = 0;
function flash(text, ms = 2600) {
  const h = $('hint'); h.innerHTML = text; h.classList.remove('hidden');
  clearTimeout(flashTimer); flashTimer = setTimeout(() => h.classList.add('hidden'), ms);
}
function showInstallHint() {
  if (isStandalone || !(isIOS || isAndroid)) return;
  if (inAppBrowser) { flash(`For AR and to keep TPAC as an app, ${OPEN_IN}`, 7000); return; }
  try { if (localStorage.getItem('tpacHint')) return; localStorage.setItem('tpacHint', '1'); } catch { /* private mode */ }
  if (isIOS && /CriOS/.test(UA)) flash('To keep TPAC as an app: tap <b>Share</b> in the address bar, then <b>Add to Home Screen</b>', 7000);
  else if (isIOS) flash('To keep TPAC as an app: tap <b>Share</b>, then <b>Add to Home Screen</b>', 7000);
  else flash('To keep TPAC as an app: open the browser menu, then <b>Add to Home screen</b>', 7000);
}
$('hint').addEventListener('click', () => $('hint').classList.add('hidden'));

// ---------------- Replay Intro (top right, as the SUNY viewer): back to the very start, intro logo first ----------------
let replaying = false;
$('btnReplay').addEventListener('click', async () => {
  if (replaying || !modelReady) return;
  replaying = true;
  const L = $('loading');
  $('start').classList.add('hidden');
  L.classList.remove('done', 'ready');                 // the black logo screen fades in over everything
  await sleep(550);
  // reset while covered: no 360, lists closed, lid closed, nothing selected, start view
  loadToken++; busy = false; mode = 'hub';
  setTextures(null); U.opacity.value = 0; U.dim.value = 0;
  document.body.classList.remove('pano');
  showBar(false); closeList(); closeSpaces();
  $('hubbar').classList.remove('hidden');
  lidOpen = false; $('btnLid').textContent = 'Open Model'; updateARLink();
  setFocus(null);
  // 12/02 re-check: Replay from a 360 left the model's orbit control off (model frozen) and motion half reset
  hubView = null; if (!inAR()) controls.enabled = true;
  setMotion(false); clearTimeout(gyroWait); motionAsked = false; tipOnce = false; motionUserOff = false;   // motionDenied stays: iOS will not ask again
  if (xrSession) await xrSession.end().catch(() => {});
  frameStart();
  // then as at the first start: AR phones get Start / 3D View, the others see the logo a moment and the model
  if (await arSupportedP) { $('start').classList.remove('hidden'); L.classList.add('ready'); }
  else { await sleep(1600); L.classList.add('done'); }
  replaying = false;
});

// ---------------- loop ----------------
// distance at which the whole model fits the screen width for this screen shape
function fitDist(aspect) {
  const hfov = 2 * Math.atan(Math.tan(camera.fov * D2R / 2) * aspect);
  return Math.max((Math.max(modelSize.x, modelSize.z) * 0.62) / Math.tan(hfov / 2), 0.9);
}
let lastAspect = 0;
function resize() {
  if (renderer.xr.isPresenting) return;
  const a = innerWidth / VH;
  renderer.setSize(innerWidth, VH, false);
  camera.aspect = panoCam.aspect = a;
  camera.updateProjectionMatrix(); panoCam.updateProjectionMatrix();
  // phone turned (portrait <-> landscape): same view direction, the distance rescaled so the model fits as before
  if (modelReady && lastAspect && Math.abs(a - lastAspect) > 0.02) {
    const k = fitDist(a) / fitDist(lastAspect);
    const off = camera.position.clone().sub(controls.target);
    off.setLength(THREE.MathUtils.clamp(off.length() * k, controls.minDistance, controls.maxDistance));
    camera.position.copy(controls.target).add(off);
    controls.update();
  }
  lastAspect = a;
  if (spacesOpen) placeSpaces();
}
resize();                                      // later resizes: relayout() (one pass, with the right height; 12/02)

const clock = new THREE.Clock();
renderer.setAnimationLoop((time, frame) => {
  const dt = Math.min(0.05, clock.getDelta());
  const ar = inAR();
  updateLid(dt);
  updateVenueBlends(dt);
  for (const [venue, n] of Object.entries(fxNodes)) n.visible = blendValue(venue) > 0.01 && (lidOpen || lidFade < 1);
  if (ar) updatePlacing(frame);
  const panoFull = mode === 'pano' && U.opacity.value >= 1;
  if (!panoFull) {
    if (!ar) controls.update();
    turntable.updateMatrixWorld(true);
    updateTags();
    const live = tagsLive() && (!ar || placed);
    document.body.classList.toggle('closed', !live);
    if (mode === 'hub' && !busy) {
      if (!live) setFocus(null);
      else if (ar) setFocus(pickAt(innerWidth / 2, VH / 2, 18));   // AR: the reticle points (Unity hover)
    }
  }
  if (ar) {
    renderer.xr.getCamera().getWorldPosition(sphere.position);              // the 360 surrounds the phone
    renderer.autoClear = true;
    if (!panoFull) { renderer.render(hub, camera); renderer.autoClear = false; }
    if (U.opacity.value > 0) renderer.render(pano, camera);
    renderer.autoClear = false;
    return;
  }
  if (mode === 'pano') updatePanoCam(dt);
  renderer.clear();
  if (!panoFull) renderer.render(hub, camera);
  if (U.opacity.value > 0) renderer.render(pano, panoCam);
});
