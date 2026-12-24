// Skycrew stage: the 3D world (landscape, sky, light), the set, the drone, its path, and the two views.
//
// Speed rules for this file:
//  - Nothing is drawn unless something changed (`dirty`). A still scene costs no GPU time.
//  - One WebGL canvas draws both views (scissor rectangles), so the world is uploaded to the GPU once.
//  - Forests and rocks are "instanced": a thousand trees are one shape drawn a thousand times in one call.
//  - Shapes and materials are made once and shared; moving things only changes positions.
//  - Shadows are redrawn only when the set or the sun moves, and only nearby trees cast them.
//  - The landscape is rebuilt only when the location changes; the sky reflection only when the time settles.

import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { TransformControls } from '../vendor/TransformControls.js';
import { Sky } from '../vendor/Sky.js';
import { KINDS, fovs } from './model.js';
import { thingAt, aimAt, groundAt, routeOf } from './path.js';
import { scenery, fbm, smooth, sunAt } from './terrain.js';
import { treeGeometry, treeMaterials, rockGeometry, rockMaterial, wind, VARIANTS } from './trees.js';

const DEG = Math.PI / 180;
const ACCENT = 0xff8a5c, AMBER = 0xffc978, BAD = 0xff3d6e;
const SIZE = 3400, SEG = 300; // the landscape: 3.4 km across

export function createStage(el, hooks) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setClearColor(0x000000);
  renderer.setScissorTest(true);
  el.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xffffff, 0.00052);
  const sky = new Sky();
  sky.scale.setScalar(5000);
  scene.add(sky);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x666666, 1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 500 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.06;
  scene.add(sun);
  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  let envRT = null, envDirty = true;

  // ---- shared shapes and materials
  const detail = (() => { // a fine grey grain multiplied over the landscape colours
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const x = cv.getContext('2d');
    x.fillStyle = '#f2f2f2'; x.fillRect(0, 0, 256, 256);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 2600; i++) {
      x.fillStyle = rnd() < 0.55 ? `rgba(0,0,0,${0.02 + rnd() * 0.035})` : `rgba(255,255,255,${0.03 + rnd() * 0.06})`;
      const s = 1.5 + rnd() * 6, px = rnd() * 256, py = rnd() * 256, a = rnd() * 3, e = 0.4 + rnd() * 0.6;
      for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) { x.beginPath(); x.ellipse(px + dx, py + dy, s, s * e, a, 0, 7); x.fill(); } // wraps, so tiles don't show seams
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(SIZE / 14, SIZE / 14);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    return tex;
  })();
  const mat = {
    land: new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: 0x2c6d8c, roughness: 0.09, metalness: 0.15, transparent: true, opacity: 0.94, envMapIntensity: 0.22 }),
    body: new THREE.MeshStandardMaterial({ color: 0x2a2630, roughness: 0.5 }),
    nose: new THREE.MeshStandardMaterial({ color: ACCENT, roughness: 0.4, emissive: ACCENT, emissiveIntensity: 0.3 }),
    rotor: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }),
    key: new THREE.MeshBasicMaterial({ color: AMBER, toneMapped: false }),
    keySel: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    wall: new THREE.MeshStandardMaterial({ color: 0xe9dccb, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ color: 0xa95a4a, roughness: 0.9 }),
    walk: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.DoubleSide }),
    skin: new Map(),
    dark: new THREE.MeshStandardMaterial({ color: 0x24222b, roughness: 0.6 }),
    trousers: new THREE.MeshStandardMaterial({ color: 0x34384c, roughness: 0.85 }),
    lens: new THREE.MeshStandardMaterial({ color: 0xcfe6ff, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
    fuzz: new THREE.MeshStandardMaterial({ color: 0xf2b21c, roughness: 1 }),
    pale: new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.9 }),
    wing: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
    feather: new THREE.MeshStandardMaterial({ color: 0x4a4650, roughness: 0.9, side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1c2733, roughness: 0.15, metalness: 0.4 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x5b3d2e, roughness: 0.9 }),
    window: new THREE.MeshStandardMaterial({ color: 0xffe2b0, roughness: 0.4, emissive: 0xffa94d, emissiveIntensity: 0.3 }), // lit from inside; glows as the day ends (see setTime)
  };
  const geo = {
    key: new THREE.SphereGeometry(0.32, 16, 10),
    body: new THREE.CapsuleGeometry(0.28, 1.0, 4, 12), head: new THREE.SphereGeometry(0.17, 16, 12),
    wall: new THREE.BoxGeometry(8, 4.6, 8), roof: new THREE.ConeGeometry(6.1, 1.6, 4),
    walk: new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2),
    // people (they face north, -z, until turned)
    leg: new THREE.CapsuleGeometry(0.085, 0.7, 3, 10), torso: new THREE.CapsuleGeometry(0.17, 0.38, 4, 12), arm: new THREE.CapsuleGeometry(0.06, 0.48, 3, 8),
    face: new THREE.SphereGeometry(0.125, 18, 14), cap: new THREE.SphereGeometry(0.137, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
    bun: new THREE.SphereGeometry(0.068, 12, 10), wisp: new THREE.CapsuleGeometry(0.014, 0.1, 2, 6), fall: new THREE.CapsuleGeometry(0.1, 0.26, 3, 10),
    rim: new THREE.TorusGeometry(0.047, 0.011, 6, 18), lens: new THREE.CircleGeometry(0.045, 16), bridge: new THREE.BoxGeometry(0.03, 0.012, 0.012), temple: new THREE.BoxGeometry(0.01, 0.012, 0.13),
    // props
    ball: new THREE.SphereGeometry(1, 16, 12), band: new THREE.TorusGeometry(1, 0.3, 8, 18), disc: new THREE.CircleGeometry(1, 16),
    wingB: new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.16, 0.75, 0.1, 0.02, 0, 0, 0.14, 0, 0, -0.16, 0, 0, 0.14, -0.75, 0.1, 0.02, 0, 0, 0.1, 0.13, 0, 0.42, -0.13, 0, 0.42], 3)),
    door: new THREE.BoxGeometry(1.05, 2.1, 0.1), pane: new THREE.BoxGeometry(1.25, 1.1, 0.08), sill: new THREE.BoxGeometry(1.5, 0.1, 0.16), chimney: new THREE.BoxGeometry(0.7, 1.7, 0.7),
    carBody: new THREE.BoxGeometry(1.8, 0.62, 4.2), carTop: new THREE.BoxGeometry(1.6, 0.56, 2.1), wheel: new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14).rotateZ(Math.PI / 2),
  };
  geo.wingB.computeVertexNormals();

  // ---- the landscape: rebuilt only when the location changes
  const world = new THREE.Group();
  scene.add(world);
  let cur = null, water = null;
  function setWorld(id) {
    const sc = scenery(id);
    if (cur === sc) return;
    cur = sc;
    for (const o of [...world.children]) { world.remove(o); if (o.isInstancedMesh) o.dispose(); else o.geometry.dispose(); }
    const L = sc.L, g = sc.ground, C = Object.fromEntries(Object.entries(L.colors).map(([k, v]) => [k, new THREE.Color(v)]));
    const land = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2), pos = land.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, g(pos.getX(i), pos.getZ(i)));
    land.computeVertexNormals();
    const nor = land.attributes.normal, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), ny = nor.getY(i), v = fbm(x / 37, z / 37, L.seed + 3, 3);
      c.copy(C.grass).lerp(C.grass2, smooth(0.35, 0.7, v));
      if (L.water != null) c.lerp(C.sand, 1 - smooth(L.water + 0.2, L.water + 1.4, y));
      const steep = 1 - smooth(0.66, 0.86, ny);
      if (steep > 0) c.lerp(C.rock, steep).multiplyScalar(L.mesas ? 0.86 + 0.14 * Math.sin(y * 0.42) : 1);
      c.lerp(C.snow, smooth(L.snowLine - 25, L.snowLine + 35, y + (v - 0.5) * 70) * smooth(0.4, 0.7, ny));
      c.toArray(col, i * 3);
    }
    land.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const ground = new THREE.Mesh(land, mat.land);
    ground.receiveShadow = true; ground.matrixAutoUpdate = false;
    world.add(ground);
    water = null;
    if (L.water != null) {
      mat.water.color.set(L.colors.water);
      water = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 1.6, SIZE * 1.6).rotateX(-Math.PI / 2), mat.water);
      water.position.y = L.water; water.updateMatrix(); water.matrixAutoUpdate = false;
      world.add(water);
    }
    // forests: nearby trees cast shadows, distant ones don't need to
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    const plant = (list, geometry, material, base, shadow, sy = 1, sz = 1) => {
      if (!list.length) return;
      const inst = new THREE.InstancedMesh(geometry, material, list.length);
      list.forEach((t, i) => {
        m4.compose(p.set(t.x, t.y - 0.12 * t.s, t.z), q.setFromAxisAngle(up, t.turn), s.set(t.s, t.s * sy, t.s * sz));
        inst.setMatrixAt(i, m4);
        inst.setColorAt(i, c.set(base).offsetHSL((t.tint - 0.5) * 0.05, 0, (t.tint - 0.5) * 0.2));
      });
      inst.castShadow = shadow; inst.receiveShadow = true; inst.matrixAutoUpdate = false;
      world.add(inst);
    };
    // Trees you can get close to are grown in full detail, in several variants, and cast shadows.
    // Trees far away use a simple version of the same recipe: at that distance the difference can't be seen.
    const near = (t) => Math.hypot(t.x, t.z) < 160, pick = (t) => Math.floor(t.tint * 7919) % VARIANTS;
    for (let v = 0; v < VARIANTS; v++) {
      plant(sc.trees.filter((t) => near(t) && pick(t) === v), treeGeometry(L.trees.style, L.trees.color, v, true), treeMaterials(L.trees.style, true), '#ffffff', true);
      if (v < 2) plant(sc.trees.filter((t) => !near(t) && pick(t) % 2 === v), treeGeometry(L.trees.style, L.trees.color, v, false), treeMaterials(L.trees.style, false), '#ffffff', false);
    }
    for (let v = 0; v < 3; v++) plant(sc.rocks.filter((_, i) => i % 3 === v), rockGeometry(v), rockMaterial(), L.colors.rock, true, 0.7, 0.85);
    renderer.shadowMap.needsUpdate = true; envDirty = true; dirty = true;
  }

  // ---- sky and light for a time of day
  const cA = new THREE.Color(), cB = new THREE.Color(), cC = new THREE.Color();
  const mix3 = (out, night, cool, warmC, day, warm) => out.set(cool).lerp(cB.set(warmC), warm).multiplyScalar(1).lerp(cC.set(night), 1 - day);
  function setTime(hours, settled = true) {
    const { azimuth, elevation: e } = sunAt(hours), L = cur.L, u = sky.material.uniforms;
    const day = smooth(-6, 8, e), warm = 1 - smooth(4, 30, e);
    const dir = (el) => new THREE.Vector3(Math.sin(azimuth * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(azimuth * DEG) * Math.cos(el * DEG));
    u.sunPosition.value.copy(dir(Math.max(e, 0.8))); // before sunrise and after sunset the sky keeps a twilight glow
    u.rayleigh.value = L.sky.rayleigh * (1 + 1.3 * warm);
    u.mieCoefficient.value = L.sky.mie; u.mieDirectionalG.value = 0.8;
    u.cloudCoverage.value = L.sky.clouds; u.cloudDensity.value = 0.5; u.cloudElevation.value = 0.5;
    sun.position.copy(dir(Math.max(e, 5))).multiplyScalar(220);
    mix3(sun.color, '#9db4e8', '#fff4e4', '#ff9a52', day, warm);
    sun.intensity = 4.6 * smooth(-3, 10, e) * (1 - 0.2 * warm) + 0.9 * (1 - day);
    mix3(hemi.color, '#6f86c8', '#cfe1ff', '#ffcfae', day, warm * 0.75);
    mix3(hemi.groundColor, '#2a3048', '#6c6b55', '#7c5a47', day, warm);
    hemi.intensity = 1.5 + 0.5 * day;
    mix3(scene.fog.color, '#2c3a5c', '#b4cde8', '#f1b697', day, warm);
    mat.window.emissiveIntensity = 0.25 + 2.6 * (1 - smooth(-4, 14, e));
    renderer.toneMappingExposure = 1.05 - 0.27 * day - 0.2 * (1 - warm) * day; // blue hour is exposed up, like a camera would
    renderer.shadowMap.needsUpdate = true;
    if (settled) envDirty = true;
    dirty = true;
  }
  // A blurred copy of the sky for the water to reflect.
  function bakeEnv() {
    envDirty = false;
    sky.material.uniforms.showSunDisc.value = 0;
    envScene.add(sky);
    const rt = pmrem.fromScene(envScene);
    scene.add(sky);
    sky.material.uniforms.showSunDisc.value = 1;
    if (envRT) envRT.dispose();
    envRT = rt;
    mat.water.envMap = rt.texture; mat.water.needsUpdate = true;
  }

  // ---- helpers: everything the director sees but the drone camera must not (drone, path, grid, handles)
  const helpers = new THREE.Group();
  scene.add(helpers);
  const grid = new THREE.GridHelper(120, 24, 0xffffff, 0xffffff);
  grid.material.transparent = true; grid.material.opacity = 0.1; grid.material.depthWrite = false; grid.material.toneMapped = false;
  grid.position.y = 0.04;
  helpers.add(grid);

  const drone = new THREE.Group();
  {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.7), mat.body);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.16), mat.nose); nose.position.set(0, -0.08, -0.38);
    drone.add(b, nose);
    const armG = new THREE.BoxGeometry(1.5, 0.05, 0.08), rotG = new THREE.CylinderGeometry(0.3, 0.3, 0.02, 20);
    for (const a of [45, -45]) { const arm = new THREE.Mesh(armG, mat.body); arm.rotation.y = a * DEG; drone.add(arm); }
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const ro = new THREE.Mesh(rotG, mat.rotor); ro.position.set(x * 0.53, 0.06, z * 0.53); drone.add(ro); }
  }
  helpers.add(drone);
  const line = (m, segments) => { const l = new (segments ? THREE.LineSegments : THREE.Line)(new THREE.BufferGeometry(), m); l.frustumCulled = false; helpers.add(l); return l; };
  const lm = (color, opacity = 1) => new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, toneMapped: false });
  const frustum = line(lm(0xffffff, 0.8), true);
  frustum.geometry.setAttribute('position', new THREE.Float32BufferAttribute(
    [0, 0, 0, -1, 1, -1, 0, 0, 0, 1, 1, -1, 0, 0, 0, -1, -1, -1, 0, 0, 0, 1, -1, -1, -1, 1, -1, 1, 1, -1, 1, 1, -1, 1, -1, -1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 1, -1], 3));
  const aimLine = line(lm(ACCENT, 0.55));
  aimLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
  const pathLine = line(new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }));
  const groundLine = line(lm(0x1c1820, 0.4));
  const stalks = line(lm(0xffffff, 0.4), true);
  const walkLines = line(lm(0xffffff, 0.75), true);
  const ghost = line(lm(0xffffff, 0.45)); // the original recording behind an edited flight
  let ghostOf = null;
  let cap = 0, pathPos, pathCol, groundPos;
  const keyGroup = new THREE.Group(), walkGroup = new THREE.Group();
  helpers.add(keyGroup, walkGroup);
  const walkMarks = new Map();
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.DoubleSide }));
  ring.visible = false;
  helpers.add(ring);

  const thingGroup = new THREE.Group();
  scene.add(thingGroup);
  const thingMeshes = new Map();

  // ---- cameras and controls
  const dirCam = new THREE.PerspectiveCamera(50, 1, 0.5, 6000);
  dirCam.position.set(34, 9, 44); // low enough that the opening view takes in the mountains and sky
  const droneCam = new THREE.PerspectiveCamera(40, 1, 0.3, 6000);
  droneCam.rotation.order = 'YXZ';
  const orbit = new OrbitControls(dirCam, renderer.domElement);
  orbit.target.set(0, 1.5, 0);
  orbit.enableDamping = true; orbit.dampingFactor = 0.12;
  orbit.maxPolarAngle = Math.PI / 2 - 0.03; orbit.minDistance = 3; orbit.maxDistance = 900;
  orbit.addEventListener('change', () => { dirty = true; });
  const gizmo = new TransformControls(dirCam, renderer.domElement);
  gizmo.setSize(0.75);
  const gizmoObj = gizmo.getHelper ? gizmo.getHelper() : gizmo;
  scene.add(gizmoObj);
  let dragging = false;
  gizmo.addEventListener('dragging-changed', (e) => {
    dragging = e.value; orbit.enabled = !e.value && view === 'director';
    if (!e.value) hooks.onMoveEnd();
  });
  gizmo.addEventListener('change', () => { dirty = true; });
  gizmo.addEventListener('objectChange', () => {
    const o = gizmo.object;
    if (!o) return;
    const g = groundAt(o.position.x, o.position.z);
    if (o.userData.keyIndex != null) { o.position.y = Math.max(g + 0.3, o.position.y); hooks.onKeyMoved(o.userData.keyIndex, o.position); }
    else if (o.userData.walk) { o.position.y = o.userData.walk.air ? Math.max(g + 0.1, o.position.y) : g + 0.1; hooks.onWalkMoved(o.userData.walk.id, o.userData.walk.i, o.position, o.position.y - g - 0.1); }
    else { const air = KINDS[o.userData.kind].air; o.position.y = air ? Math.max(g, o.position.y) : g; hooks.onThingMoved(o.userData.thingId, o.position, o.position.y - g); }
  });

  let view = 'director', aspect = 16 / 9, dirty = true, W = 1, H = 1, warmup = 3;
  let sel = { key: null, thing: null, walk: null }, pipEl = null, frameEl = null, lastFrame = '';

  // ---- picking: a click (not a drag) on a keyframe dot, a walk point or a thing selects it
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || view !== 'director' || dragging || gizmo.axis) { down = null; return; }
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 4) return;
    const b = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(ptr, dirCam);
    const hit = ray.intersectObjects([...keyGroup.children, ...walkGroup.children, ...thingGroup.children], true)[0];
    if (!hit) return hooks.onPick(null);
    let o = hit.object;
    while (o && o.userData.keyIndex == null && o.userData.thingId == null && !o.userData.walk) o = o.parent;
    if (!o) return hooks.onPick(null);
    hooks.onPick(o.userData.keyIndex != null ? { key: o.userData.keyIndex } : o.userData.walk ? { thing: o.userData.walk.id, walk: o.userData.walk.i } : { thing: o.userData.thingId });
  });

  function skin(color) {
    if (!mat.skin.has(color)) mat.skin.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
    return mat.skin.get(color);
  }
  // Imported 3D models (glTF binary, as Unreal, Blender and most 3D tools export). The loader is only fetched the
  // first time a model is used, so it costs nothing when a film has none.
  const models = new Map(), outline = new THREE.MeshBasicMaterial({ color: 0xff8a5c, wireframe: true });
  async function addModel(id, buffer) {
    const { GLTFLoader } = await import('../vendor/loaders/GLTFLoader.js');
    const root = (await new GLTFLoader().parseAsync(buffer, '')).scene;
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    if (!(size.x + size.y + size.z > 0) || !Number.isFinite(size.y)) throw new Error('The model is empty.');
    root.position.set(root.position.x - mid.x, root.position.y - box.min.y, root.position.z - mid.z); // stand it on the ground, centred
    let triangles = 0;
    root.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
    const holder = new THREE.Group(); holder.add(root);
    models.set(id, { holder });
    for (const [tid, g] of thingMeshes) if (g.userData.model === id) { if (gizmo.object === g) gizmo.detach(); thingGroup.remove(g); thingMeshes.delete(tid); } // rebuilt on the next sync
    dirty = true;
    return { h: Math.round(size.y * 100) / 100, r: Math.round(Math.max(size.x, size.z) * 50) / 100, triangles: Math.round(triangles) };
  }

  const HAIR = { bun: 1, short: 1, long: 1 };
  const lookOf = (th) => ({ hair: 'short', hairColor: '#3a2a22', skin: '#e2b594', glasses: false, ...(th.look || {}) });
  const sigOf = (th) => th.kind + '|' + th.color + '|' + (th.kind === 'person' ? JSON.stringify(th.look || 0) : '') + '|' + (th.kind === 'model' ? models.has(th.model) : '');
  function buildThing(th) {
    const g = new THREE.Group();
    const add = (geometry, material, y, ry = 0) => { const m = new THREE.Mesh(geometry, material); m.position.y = y; m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    const put = (geometry, material, x, y, z, sx = 1, sy = sx, sz = sx) => { const m = add(geometry, material, y); m.position.x = x; m.position.z = z; m.scale.set(sx, sy, sz); return m; };
    if (th.kind === 'tree') add(treeGeometry('pine', '#4a7a50', [...th.id].reduce((n, ch) => n + ch.charCodeAt(0), 0) % VARIANTS, true), treeMaterials('pine', true), 0);
    else if (th.kind === 'model') { // an imported file, or a coral outline of its size until the file has loaded
      const m = models.get(th.model), d = th.dims || KINDS.model;
      g.userData.model = th.model;
      if (m) g.add(m.holder.clone(true)); else add(new THREE.BoxGeometry(d.r * 2, d.h, d.r * 2), outline, d.h / 2).castShadow = false;
    } else if (th.kind === 'block') { // a cabin: the door is on the side it faces, with a lit window on every wall
      add(geo.wall, mat.wall, 2.3); add(geo.roof, mat.roof, 5.4, Math.PI / 4);
      put(geo.door, mat.wood, 1.3, 1.05, -4.02); put(geo.chimney, mat.wood, -1.9, 5.5, 1.6);
      for (const [x, z, turn] of [[-1.4, -4.02, 0], [-1.7, 4.02, 0], [1.7, 4.02, 0], [4.02, 0, 1], [-4.02, 0, 1]]) {
        put(geo.pane, mat.window, x, 2.35, z).rotation.y = turn * Math.PI / 2; put(geo.sill, mat.wood, x, 1.75, z).rotation.y = turn * Math.PI / 2;
      }
    }
    else if (th.kind === 'car') {
      const paint = skin(th.color);
      put(geo.carBody, paint, 0, 0.66, 0); put(geo.carTop, mat.glass, 0, 1.24, 0.25); put(geo.carTop, paint, 0, 1.5, 0.25, 0.98, 0.1, 0.96);
      for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) put(geo.wheel, mat.dark, x * 0.86, 0.34, z * 1.35);
    } else if (th.kind === 'bird') {
      put(geo.ball, mat.feather, 0, 0.12, 0, 0.1, 0.09, 0.3); put(geo.ball, mat.pale, 0, 0.14, -0.3, 0.07);
      put(geo.wingB, mat.feather, 0, 0.14, 0);
    } else if (th.kind === 'bee') { // a round, furry bumblebee: dark head, golden thorax, striped tail with a pale tip
      put(geo.ball, mat.dark, 0, 0.11, -0.15, 0.055); put(geo.ball, mat.fuzz, 0, 0.12, -0.05, 0.085);
      put(geo.ball, mat.dark, 0, 0.11, 0.045, 0.092, 0.088, 0.07); put(geo.ball, mat.fuzz, 0, 0.11, 0.1, 0.086, 0.082, 0.06); put(geo.ball, mat.pale, 0, 0.105, 0.15, 0.06, 0.058, 0.05);
      for (const sd of [1, -1]) { const w = put(geo.disc, mat.wing, sd * 0.13, 0.22, -0.02, 0.15, 0.07, 1); w.rotation.set(-1.25, 0, sd * 0.5); w.castShadow = false; }
    } else { // a person: clothes in their colour, a face, hair, and glasses if they wear them
      const L = lookOf(th), cloth = skin(th.color), face = skin(L.skin), hair = skin(L.hairColor);
      for (const sd of [1, -1]) { put(geo.leg, mat.trousers, sd * 0.1, 0.44, 0); put(geo.arm, cloth, sd * 0.25, 1.1, 0).rotation.z = sd * 0.12; }
      put(geo.torso, cloth, 0, 1.14, 0, 1.08, 1, 0.78); put(geo.face, face, 0, 1.47, 0, 0.42, 0.5, 0.42); // chest, and a neck
      put(geo.face, face, 0, 1.6, 0, 1, 1.12, 1);
      if (HAIR[L.hair]) put(geo.cap, hair, 0, 1.615, 0.012).rotation.x = 0.42;
      if (L.hair === 'bun') { // a messy bun: a knot high on the back of the head with a few strands that got away
        put(geo.bun, hair, 0, 1.775, 0.085, 1, 0.9, 1); put(geo.bun, hair, 0.035, 1.8, 0.11, 0.5); put(geo.bun, hair, -0.04, 1.765, 0.125, 0.45);
        for (const [x, y, z, rx, rz] of [[0.03, 1.85, 0.07, 0.5, -0.5], [-0.045, 1.84, 0.1, -0.3, 0.7], [0.07, 1.79, 0.12, 0.9, -1.1], [0.118, 1.58, -0.045, 0.1, 0.12], [-0.12, 1.59, -0.04, 0.15, -0.1]]) put(geo.wisp, hair, x, y, z).rotation.set(rx, 0, rz);
      } else if (L.hair === 'long') put(geo.fall, hair, 0, 1.44, 0.075, 1, 1, 0.7);
      if (L.glasses) {
        for (const sd of [1, -1]) { put(geo.rim, mat.dark, sd * 0.054, 1.62, -0.121); put(geo.lens, mat.lens, sd * 0.054, 1.62, -0.121).castShadow = false; put(geo.temple, mat.dark, sd * 0.106, 1.622, -0.06); }
        put(geo.bridge, mat.dark, 0, 1.625, -0.123);
      }
    }
    g.userData.thingId = th.id; g.userData.kind = th.kind; g.userData.sig = sigOf(th);
    return g;
  }
  // Stand everything where it is at time t (walkers move), on the ground.
  let lastThings = [];
  function placeThings(t) {
    let moved = false;
    for (const th of lastThings) {
      const g = thingMeshes.get(th.id);
      if (!g || (dragging && gizmo.object === g)) continue;
      const p = thingAt(th, t), y = groundAt(p.x, p.z) + p.y, s = th.size || 1;
      // movers face the way they are going; a model's own "front" is unknown, so its Turn is added on top
      const ry = -(th.kind === 'model' ? (p.heading || 0) + (th.turn || 0) : p.heading ?? (th.turn || 0)) * DEG;
      if (g.position.x !== p.x || g.position.z !== p.z || g.position.y !== y || g.scale.x !== s || g.rotation.y !== ry) { g.position.set(p.x, y, p.z); g.scale.setScalar(s); g.rotation.y = ry; moved = true; }
    }
    if (moved) { renderer.shadowMap.needsUpdate = true; dirty = true; }
  }

  // Bring the 3D set in line with the project. Cheap to call often: it only touches what changed.
  function sync(project, shot, samples, issues, selection, t) {
    sel = selection;
    setWorld(project.settings.location);
    lastThings = project.things;
    const seen = new Set();
    for (const th of project.things) {
      seen.add(th.id);
      let g = thingMeshes.get(th.id);
      if (g && g.userData.sig !== sigOf(th)) { if (gizmo.object === g) gizmo.detach(); thingGroup.remove(g); g = null; }
      if (!g) { g = buildThing(th); thingMeshes.set(th.id, g); thingGroup.add(g); renderer.shadowMap.needsUpdate = true; }
    }
    for (const [id, g] of thingMeshes) if (!seen.has(id)) { thingGroup.remove(g); thingMeshes.delete(id); renderer.shadowMap.needsUpdate = true; }
    placeThings(t);

    // routes: a line from each mover's mark through its points (curved if the route is), with a disc on each point
    const wl = [], live = new Set();
    for (const th of project.things) {
      const R = routeOf(th), air = !!KINDS[th.kind].air;
      if (!R) continue;
      for (const leg of R.legs) wl.push(leg.a.x, groundAt(leg.a.x, leg.a.z) + leg.a.y + 0.1, leg.a.z, leg.b.x, groundAt(leg.b.x, leg.b.z) + leg.b.y + 0.1, leg.b.z);
      th.walk.forEach((b, i) => {
        const id = th.id + ':' + i;
        live.add(id);
        let m = walkMarks.get(id);
        if (!m) { m = new THREE.Mesh(geo.walk, mat.walk); walkMarks.set(id, m); walkGroup.add(m); }
        m.userData.walk = { id: th.id, i, air };
        if (!(dragging && gizmo.object === m)) m.position.set(b.x, groundAt(b.x, b.z) + (b.y || 0) + 0.1, b.z);
        m.scale.setScalar((sel.thing === th.id && sel.walk === i ? 1.5 : 1) * (th.kind === 'bee' ? 0.4 : 1));
      });
    }
    for (const [id, m] of walkMarks) if (!live.has(id)) { if (gizmo.object === m) gizmo.detach(); walkGroup.remove(m); walkMarks.delete(id); }
    walkLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(wl, 3));

    // path
    const n = samples.length;
    if (n > cap) {
      cap = Math.max(256, n * 2);
      pathPos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
      pathCol = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
      groundPos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
      pathLine.geometry.setAttribute('position', pathPos); pathLine.geometry.setAttribute('color', pathCol);
      groundLine.geometry.setAttribute('position', groundPos);
    }
    const good = cA.set(ACCENT), bad = cB.set(BAD);
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      pathPos.setXYZ(i, s.x, s.y, s.z); groundPos.setXYZ(i, s.x, groundAt(s.x, s.z) + 0.07, s.z);
      const c = issues.some((q) => s.t >= q.from - 0.05 && s.t <= q.to + 0.05) ? bad : good;
      pathCol.setXYZ(i, c.r, c.g, c.b);
    }
    if (cap) { pathPos.needsUpdate = pathCol.needsUpdate = groundPos.needsUpdate = true; }
    pathLine.geometry.setDrawRange(0, n); groundLine.geometry.setDrawRange(0, n);

    const src = shot && shot.source ? shot.source.samples : null;
    if (src !== ghostOf) { ghostOf = src; ghost.geometry.setAttribute('position', new THREE.Float32BufferAttribute(src ? src.flatMap((q) => [q[1], q[2], q[3]]) : [], 3)); }

    // keyframe dots and their stalks to the ground
    const keys = shot ? shot.keys : [];
    while (keyGroup.children.length > keys.length) keyGroup.remove(keyGroup.children[keyGroup.children.length - 1]);
    while (keyGroup.children.length < keys.length) { const m = new THREE.Mesh(geo.key, mat.key); m.userData.keyIndex = keyGroup.children.length; keyGroup.add(m); }
    const st = new Float32Array(keys.length * 6);
    keys.forEach((k, i) => {
      const m = keyGroup.children[i];
      if (!(dragging && gizmo.object === m)) m.position.set(k.x, k.y, k.z);
      m.material = i === sel.key ? mat.keySel : mat.key;
      m.scale.setScalar(i === sel.key ? 1.35 : 1);
      st.set([k.x, k.y, k.z, k.x, groundAt(k.x, k.z), k.z], i * 6);
    });
    stalks.geometry.setAttribute('position', new THREE.BufferAttribute(st, 3));

    // selection handle
    const th = sel.thing && thingMeshes.get(sel.thing);
    let want = null;
    if (view === 'director') {
      if (sel.key != null && keyGroup.children[sel.key]) want = keyGroup.children[sel.key];
      else if (sel.thing && sel.walk != null) want = walkMarks.get(sel.thing + ':' + sel.walk) || null;
      else if (th) want = th;
    }
    if (want !== gizmo.object && !dragging) {
      if (want) { gizmo.attach(want); gizmo.showY = want.userData.keyIndex != null || !!(want.userData.walk ? want.userData.walk.air : KINDS[want.userData.kind] && KINDS[want.userData.kind].air); } else gizmo.detach();
    }
    ring.visible = !!th;
    if (th) { ring.position.set(th.position.x, th.position.y + 0.08, th.position.z); ring.scale.setScalar(Math.max(1, (KINDS[th.userData.kind].r * th.scale.x) / 0.8)); }
    dirty = true;
  }

  // Put the drone and its camera where the flight says they are at time t.
  function setPose(pose, project, shot, a, t) {
    aspect = a;
    placeThings(t);
    drone.position.set(pose.x, pose.y, pose.z);
    drone.rotation.y = -pose.yaw * DEG;
    droneCam.position.set(pose.x, pose.y - 0.1, pose.z);
    droneCam.rotation.set(pose.pitch * DEG, -pose.yaw * DEG, 0);
    const f = fovs(pose.focal, aspect);
    droneCam.fov = f.v / DEG; droneCam.aspect = aspect; droneCam.updateProjectionMatrix();
    const L = 3.5;
    frustum.position.copy(droneCam.position); frustum.quaternion.copy(droneCam.quaternion);
    frustum.scale.set(Math.tan(f.h / 2) * L, Math.tan(f.v / 2) * L, L);
    const target = shot && shot.lookAt && project.things.find((q) => q.id === shot.lookAt);
    aimLine.visible = !!target;
    if (target) {
      const p = aimAt(target, t), at = aimLine.geometry.attributes.position;
      at.setXYZ(0, pose.x, pose.y, pose.z); at.setXYZ(1, p.x, p.y, p.z); at.needsUpdate = true;
    }
    dirty = true;
  }

  function setView(v) {
    view = v; orbit.enabled = v === 'director' && !dragging;
    if (v !== 'director') gizmo.detach();
    dirty = true;
  }
  function setOverlays(pip, frame) { pipEl = pip; frameEl = frame; }

  function resize() {
    W = Math.max(1, el.clientWidth); H = Math.max(1, el.clientHeight);
    renderer.setSize(W, H, false);
    renderer.domElement.style.width = W + 'px'; renderer.domElement.style.height = H + 'px';
    dirty = true;
  }
  new ResizeObserver(resize).observe(el);
  resize();

  const vp = (r) => { const y = H - r.y - r.h; renderer.setViewport(r.x, y, r.w, r.h); renderer.setScissor(r.x, y, r.w, r.h); };
  function drawDirector(r) {
    helpers.visible = true; gizmoObj.visible = !!gizmo.object;
    dirCam.aspect = r.w / r.h; dirCam.updateProjectionMatrix();
    vp(r); renderer.render(scene, dirCam);
  }
  function drawDrone(r) {
    vp(r); renderer.clear();
    let w = r.w, h = r.w / aspect;
    if (h > r.h) { h = r.h; w = r.h * aspect; }
    const f = { x: Math.round(r.x + (r.w - w) / 2), y: Math.round(r.y + (r.h - h) / 2), w: Math.round(w), h: Math.round(h) };
    helpers.visible = false; gizmoObj.visible = false;
    vp(f); renderer.render(scene, droneCam);
    lastDrone = f;
    const css = `${f.x},${f.y},${f.w},${f.h}`;
    if (frameEl && css !== lastFrame) {
      lastFrame = css;
      Object.assign(frameEl.style, { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.h + 'px' });
    }
  }
  // Called every animation frame; does nothing unless something changed.
  function render() {
    orbit.update();
    if (windOn) { wind.time.value = performance.now() / 1000; dirty = true; } // wind is the one thing that redraws all the time
    if (!dirty || !cur) return false;
    dirty = false;
    if (envDirty) bakeEnv();
    const full = { x: 0, y: 0, w: W, h: H };
    let pip = null;
    if (pipEl && pipEl.offsetParent) {
      const a = pipEl.getBoundingClientRect(), b = el.getBoundingClientRect();
      pip = { x: Math.round(a.left - b.left), y: Math.round(a.top - b.top), w: Math.round(a.width), h: Math.round(a.height) };
    }
    if (view === 'director') { drawDirector(full); if (pip) drawDrone(pip); }
    else { drawDrone(full); if (pip) drawDirector(pip); }
    if (warmup-- > 0) dirty = true; // the sky prepares its clouds on the first draw; draw again so they show
    return true;
  }

  // Copy the drone camera's picture, as it is right now, onto a small canvas: for storyboard thumbnails and for
  // the outgoing picture of a dissolve. It draws one frame to do it, so it is only for moments, never every frame.
  let lastDrone = null;
  function snapshot(cv) {
    dirty = true;
    if (!render() || !lastDrone) return false;
    const k = renderer.domElement.width / W, x = cv.getContext('2d');
    x.drawImage(renderer.domElement, lastDrone.x * k, lastDrone.y * k, lastDrone.w * k, lastDrone.h * k, 0, 0, cv.width, cv.height);
    return true;
  }

  function focusOn(p) { orbit.target.set(p.x, p.y, p.z); dirty = true; }

  let windOn = false;
  const setWind = (on) => { windOn = !!on; wind.amp.value = on ? 1 : 0; dirty = true; };
  return { addModel, hasModel: (id) => models.has(id), setWind, sync, setPose, setView, setTime, setOverlays, render, snapshot, focusOn, invalidate: () => { dirty = true; }, info: () => renderer.info.render, isDragging: () => dragging };
}
