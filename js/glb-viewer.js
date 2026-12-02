/* ============================================================================
   GLB VIEWER — viewer 3D dedicato dell'Hub, MODEL-AGNOSTICO
   ----------------------------------------------------------------------------
   Carica qualsiasi .glb (anche versioni future sostituite in projects/models/)
   e lo incadra SEMPRE perfetto:
     · bounding box calcolato a runtime → centro a origine, base a y=0,
       scala uniforme normalizzata (la proporzione del modello non si tocca)
     · camera "fit" matematica sulla bounding sphere (fov-dipendente)
     · IBL da RoomEnvironment (nessun file HDR esterno) + luci studio con
       ombre morbide PCF
     · OrbitControls con damping, auto-rotazione che si mette in pausa al
       tocco e riprende dopo pochi secondi di inattività
     · toggle sfondo Chiaro/Scuro, Reset vista con tween morbido,
       Play/Pause animazioni (se il glb ne contiene), barra di caricamento
     · dispose() completo: geometrie, materiali, renderer, rAF, listener
   ========================================================================== */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const BG = {
  dark:  { bg: 0x0a0d18, hemiSky: 0x8fa3d8, hemiGround: 0x2a2438, shadow: 0.34 },
  light: { bg: 0xe9e6dc, hemiSky: 0xffffff, hemiGround: 0x8a8578, shadow: 0.22 },
};
const TARGET_SIZE = 26;          // dimensione massima (horizontal) dopo normalizzazione
const AUTO_ROTATE_SPEED = 0.9;
const RESUME_DELAY_MS = 4500;
const HOME_ELEV_DEG = 26;        // elevazione iniziale della camera

/**
 * Monta il viewer dentro `container`.
 * @returns {Promise<object>} api — { restart, dispose, isDark, toggleBackground, ... }
 */
export async function mountViewer(container, opts = {}) {
  const modelUrl = opts.url;
  const onProgress = opts.onProgress || (() => {});
  const onError = opts.onError || (() => {});

  /* ---------- renderer / scene / camera ---------- */
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    preserveDrawingBuffer: true,      // abilita i test automatici sui pixel
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 16 / 10, 0.1, 4000);

  /* ---------- environment (IBL senza file esterni) ---------- */
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;

  /* ---------- luci studio ---------- */
  const hemi = new THREE.HemisphereLight(BG.dark.hemiSky, BG.dark.hemiGround, 0.55);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff1dc, 2.1);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xcfe0ff, 0.5);
  scene.add(fill);

  /* ---------- controlli ---------- */
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.screenSpacePanning = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = AUTO_ROTATE_SPEED;
  controls.maxPolarAngle = Math.PI * 0.495;   // non scendere sotto il suolo

  let autoRotateEnabled = true;
  let resumeTimer = null;
  controls.addEventListener('start', () => {
    controls.autoRotate = false;
    if (resumeTimer) clearTimeout(resumeTimer);
  });
  controls.addEventListener('end', () => {
    if (resumeTimer) clearTimeout(resumeTimer);
    if (autoRotateEnabled) resumeTimer = setTimeout(() => { controls.autoRotate = true; }, RESUME_DELAY_MS);
  });

  /* ---------- stato interno ---------- */
  let modelRoot = null;         // gruppo normalizzato
  let mixer = null;
  let animAction = null;
  let animPaused = false;
  renderer.domElement.addEventListener('viewer:play', () => { animPaused = false; });
  renderer.domElement.addEventListener('viewer:pause', () => { animPaused = true; });
  let rafId = 0;
  let disposed = false;
  let isDark = true;
  let fitted = null;            // { dist, targetY, radius }
  const clock = new THREE.Clock();
  const camTween = { active: false, t: 0, fromPos: new THREE.Vector3(), toPos: new THREE.Vector3(), fromTgt: new THREE.Vector3(), toTgt: new THREE.Vector3() };

  /* ---------- dimensionamento ---------- */
  function resize() {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  /* ---------- caricamento + auto-inquadratura ---------- */
  const draco = new DRACOLoader();
  draco.setDecoderPath('vendor/draco/gltf/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);

  function clearModel() {
    if (!modelRoot) return;
    scene.remove(modelRoot);
    modelRoot.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) {
        for (const k of Object.keys(m)) {
          const v = m[k];
          if (v && v.isTexture) v.dispose();
        }
        m.dispose();
      }
    });
    modelRoot = null;
    if (mixer) { mixer.stopAllAction(); mixer = null; animAction = null; }
  }

  async function load(url) {
    onProgress(0);
    const gltf = await loader.loadAsync(url, (e) => {
      if (e.lengthComputable && e.total) onProgress(Math.round((e.loaded / e.total) * 92));
      else onProgress(-1); // progress opaco (decode draco): barra a marce
    });
    if (disposed) return;
    clearModel();

    modelRoot = gltf.scene;
    modelRoot.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

    /* ---- auto-centratura matematica (funziona con QUALSIASI modello) ----
       I mesh "di terra" (piatti e con footprint enorme: suoli, piazzali,
       asfalti) non devono dominare l'inquadratura: restano nella scena ma
       vengono esclusi dal box di FIT. Se tutto fosse "di terra" si usa il
       box completo. Così un modello sostituito ( scala/mesh diversi) si
       inquadra sempre sul suo contenuto reale. */
    const fullBox = new THREE.Box3().setFromObject(modelRoot);
    const fullSize = fullBox.getSize(new THREE.Vector3());
    const fullFoot = Math.max(1e-6, fullSize.x * fullSize.z);
    const hThr = Math.max(0.6, fullSize.y * 0.03);
    const fitBox = new THREE.Box3();
    let hasContent = false;
    const groundLikeMeshes = [];
    const tmpBox = new THREE.Box3();
    const tmpSize = new THREE.Vector3();
    modelRoot.updateWorldMatrix(true, true);
    modelRoot.traverse((o) => {
      if (!o.isMesh) return;
      tmpBox.setFromObject(o);
      tmpBox.getSize(tmpSize);
      const groundLike = tmpSize.y <= hThr && (tmpSize.x * tmpSize.z) >= 0.25 * fullFoot;
      if (groundLike) groundLikeMeshes.push({ mesh: o, foot: tmpSize.x * tmpSize.z });
      else { fitBox.union(tmpBox); hasContent = true; }
    });
    if (!hasContent) fitBox.copy(fullBox);

    const fitSize = fitBox.getSize(new THREE.Vector3());
    const fitCenter = fitBox.getCenter(new THREE.Vector3());
    const maxDim = Math.max(fitSize.x, fitSize.z, fitSize.y) || 1;
    const s = TARGET_SIZE / maxDim;

    const group = new THREE.Group();
    group.add(modelRoot);
    modelRoot.position.set(-fitCenter.x, -fitBox.min.y, -fitCenter.z); // contenuto centrato, base a y=0
    group.scale.setScalar(s);
    scene.add(group);
    modelRoot = group; // il gruppo è la root normalizzata

    /* I "suoli" enormi (footprint ≥ 4× il contenuto: fondi urbani lontanissimi)
       verrebbero solo a riempire l'inquadratura di grigio: li nascondiamo
       dalla scena showcase (restano nel file, tornano se il modello cambia). */
    const fitFoot = Math.max(1e-6, fitSize.x * fitSize.z);
    for (const g of groundLikeMeshes) {
      if (g.foot >= 4 * fitFoot) g.mesh.visible = false;
    }

    /* ---- fitting camera sul contenuto (asse per asse, non sfera) ---- */
    const wSize = fitSize.clone().multiplyScalar(s);
    const wDiag = Math.hypot(wSize.x, wSize.z) || 1;
    const fovRad = (camera.fov * Math.PI) / 180;
    const tanV = Math.tan(fovRad / 2);
    const tanH = tanV * Math.max(0.5, camera.aspect);
    const el = THREE.MathUtils.degToRad(HOME_ELEV_DEG);
    const dist = Math.max(
      (wDiag / 2) / tanH,
      ((wDiag / 2) * Math.sin(el) + (wSize.y / 2) * Math.cos(el)) / tanV
    ) * 1.28;
    const radius = wDiag / 2;
    const targetY = wSize.y / 2;
    fitted = { dist, targetY, radius };

    /* luce/orizzonte in proporzione al modello */
    const L = Math.max(wSize.x, wSize.z) * 1.3;
    key.position.set(L * 0.7, L * 0.9, L * 0.55);
    fill.position.set(-L * 0.8, L * 0.5, -L * 0.6);
    const sb = Math.max(wSize.x, wSize.z) * 0.8;
    key.shadow.camera.left = -sb;
    key.shadow.camera.right = sb;
    key.shadow.camera.top = sb;
    key.shadow.camera.bottom = -sb;
    key.shadow.camera.near = L * 0.1;
    key.shadow.camera.far = L * 3;
    key.shadow.camera.updateProjectionMatrix();

    controls.target.set(0, targetY, 0);
    controls.minDistance = dist * 0.25;
    controls.maxDistance = dist * 4;
    camera.near = radius * 0.01;
    camera.far = radius * 40;
    camera.updateProjectionMatrix();
    resetView(true);

    /* ---- animazioni (generiche: se il glb non ne ha, il bottone resta nascosto) ---- */
    if (gltf.animations && gltf.animations.length) {
      mixer = new THREE.AnimationMixer(group);
      animAction = mixer.clipAction(gltf.animations[0]);
      animAction.play();
    }

    /* statistiche reali per la barra info del viewer */
    let meshes = 0, materials = new Set(), verts = 0;
    group.traverse((o) => {
      if (o.isMesh) {
        meshes++;
        const mm = Array.isArray(o.material) ? o.material : [o.material];
        mm.forEach((x) => x && materials.add(x.uuid));
        const pos = o.geometry && o.geometry.attributes && o.geometry.attributes.position;
        if (pos) verts += pos.count;
      }
    });

    onProgress(100);
    return {
      animations: gltf.animations ? gltf.animations.length : 0,
      meshes, materials: materials.size, verts,
    };
  }

  /* ---------- reset vista con tween morbido ---------- */
  function homePose() {
    const az = THREE.MathUtils.degToRad(38);
    const el = THREE.MathUtils.degToRad(HOME_ELEV_DEG);
    const d = fitted ? fitted.dist : 40;
    const ty = fitted ? fitted.targetY : 4;
    const pos = new THREE.Vector3(
      Math.sin(az) * Math.cos(el) * d,
      ty + Math.sin(el) * d,
      Math.cos(az) * Math.cos(el) * d
    );
    return { pos, tgt: new THREE.Vector3(0, ty, 0) };
  }
  function resetView(instant = false) {
    const { pos, tgt } = homePose();
    if (instant) {
      camera.position.copy(pos);
      controls.target.copy(tgt);
      controls.update();
      return;
    }
    camTween.active = true; camTween.t = 0;
    camTween.fromPos.copy(camera.position); camTween.toPos.copy(pos);
    camTween.fromTgt.copy(controls.target); camTween.toTgt.copy(tgt);
  }

  /* ---------- sfondo chiaro/scuro ---------- */
  function applyBackground(dark) {
    isDark = dark;
    const p = dark ? BG.dark : BG.light;
    scene.background = new THREE.Color(p.bg);
    hemi.color.setHex(p.hemiSky);
    hemi.groundColor.setHex(p.hemiGround);
    renderer.toneMappingExposure = dark ? 1.05 : 0.95;
  }
  applyBackground(true);

  /* ---------- loop ---------- */
  let firstFrameDone = false;
  let loopOn = true;
  function tick() {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    if (!loopOn) return;              // freeze: stop rendering (screenshot/test)
    const dt = clock.getDelta();
    if (mixer && !animPaused) mixer.update(dt);
    if (camTween.active) {
      camTween.t = Math.min(1, camTween.t + dt * 2.2);
      const k = 1 - Math.pow(1 - camTween.t, 3); // easeOutCubic
      camera.position.lerpVectors(camTween.fromPos, camTween.toPos, k);
      controls.target.lerpVectors(camTween.fromTgt, camTween.toTgt, k);
      if (camTween.t >= 1) camTween.active = false;
    }
    controls.update();
    renderer.render(scene, camera);
    if (!firstFrameDone) {
      firstFrameDone = true;
      const info = { animations: animAction ? 1 : 0 };
      window.__VIEWER_READY = true;
      container.dispatchEvent(new CustomEvent('viewer-ready', { bubbles: true, detail: info }));
    }
  }

  /* ---------- avvio ---------- */
  resize();
  let loadInfo = { animations: 0 };
  try {
    loadInfo = (await load(modelUrl)) || { animations: 0 };
  } catch (err) {
    onError(err && err.message ? err.message : String(err));
    throw err;
  }
  if (disposed) return api;
  tick();

  /* ---------- API pubblica ---------- */
  const api = {
    loadInfo,
    freeze(on) { loopOn = !on; },   // congela il rendering (screenshot/headless)
    /** fa avanzare la rotazione automatica SENZA renderizzare (test headless):
        OrbitControls.update() applica autoRotate ad ogni chiamata. */
    testSpin(seconds = 1.5) {
      const a0 = controls.getAzimuthalAngle();
      const steps = Math.max(2, Math.round(seconds / 0.05));
      for (let i = 0; i < steps; i++) controls.update(0.05);
      const a1 = controls.getAzimuthalAngle();
      return { a0, a1, delta: Math.abs(a1 - a0), autoRotate: controls.autoRotate };
    },
    /** stato per i test automatici (angoli camera reali di OrbitControls) */
    debug() {
      return {
        azimuth: controls.getAzimuthalAngle(),
        polar: controls.getPolarAngle(),
        autoRotate: controls.autoRotate,
        loopOn,
        dist: camera.position.distanceTo(controls.target),
      };
    },
    get isDark() { return isDark; },
    get autoRotate() { return autoRotateEnabled; },
    setAutoRotate(on) {
      autoRotateEnabled = !!on;
      controls.autoRotate = autoRotateEnabled;
      if (resumeTimer) { clearTimeout(resumeTimer); resumeTimer = null; }
    },
    toggleBackground() { applyBackground(!isDark); return isDark; },
    resetView() { resetView(false); },
    restart() {
      clearModel();
      firstFrameDone = false;
      window.__VIEWER_READY = false;
      return load(modelUrl).then((info) => {
        if (info) api.loadInfo = info;
        if (!firstFrameDone && !disposed) tick();
        return api.loadInfo;
      });
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (resumeTimer) clearTimeout(resumeTimer);
      ro.disconnect();
      controls.dispose();
      clearModel();
      envRT.dispose(); pmrem.dispose();
      draco.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
      window.__VIEWER_READY = false;
      window.__VIEWER_API = null;
    },
  };
  window.__VIEWER_API = api;
  return api;
}