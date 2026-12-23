// Skycrew stage: the 3D set, the drone, its path, and the two views (director's view and drone camera).
//
// Speed rules for this file:
//  - Nothing is drawn unless something changed (`dirty`). A still scene costs no GPU time.
//  - One WebGL canvas draws both views (scissor rectangles), so the set is uploaded to the GPU once.
//  - Shapes and materials are made once and shared; moving things only changes positions.
//  - The path line reuses one buffer and only grows it when a shot needs more points.

import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { TransformControls } from '../vendor/TransformControls.js';
import { KINDS, aimPoint, fovs } from './model.js';

const DEG = Math.PI / 180;
const ACCENT = 0xff7a9c, AMBER = 0xffc46b, BAD = 0xff4d5e;

export function createStage(el, hooks) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // shadows are redrawn only when the set changes
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000);
  renderer.setScissorTest(true);
  el.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  const HORIZON = new THREE.Color(0xffd6bd);
  scene.fog = new THREE.Fog(HORIZON, 180, 1400);

  // ---- sky, ground, light: a soft golden-hour look
  {
    const g = new THREE.SphereGeometry(1800, 32, 16);
    const top = new THREE.Color(0x5f86d8), mid = new THREE.Color(0xf4b3c4), c = new THREE.Color();
    const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const h = Math.max(0, pos.getY(i) / 1800);
      if (h < 0.18) c.copy(HORIZON).lerp(mid, h / 0.18); else c.copy(mid).lerp(top, Math.min(1, (h - 0.18) / 0.5));
      c.toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const sky = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
    sky.matrixAutoUpdate = false;
    scene.add(sky);
  }
  {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const x = cv.getContext('2d');
    x.fillStyle = '#7fa06a'; x.fillRect(0, 0, 256, 256);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 900; i++) {
      x.fillStyle = `rgba(${rnd() < 0.5 ? '60,80,45' : '170,180,120'},${0.05 + rnd() * 0.1})`;
      const s = 3 + rnd() * 16;
      x.beginPath(); x.ellipse(rnd() * 256, rnd() * 256, s, s * (0.4 + rnd() * 0.6), rnd() * 3, 0, 7); x.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(140, 140);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const ground = new THREE.Mesh(new THREE.CircleGeometry(1800, 48), new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    ground.updateMatrix(); ground.matrixAutoUpdate = false;
    scene.add(ground);
  }
  scene.add(new THREE.HemisphereLight(0xffe9dc, 0x5a6448, 1.1));
  const sun = new THREE.DirectionalLight(0xffd2a0, 2.6);
  sun.position.set(-70, 48, 45);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, near: 1, far: 300 });
  sun.shadow.bias = -0.0004;
  scene.add(sun);

  // ---- helpers: everything the director sees but the drone camera must not (drone, path, grid, handles)
  const helpers = new THREE.Group();
  scene.add(helpers);
  const grid = new THREE.GridHelper(400, 80, 0xffffff, 0xffffff);
  grid.material.transparent = true; grid.material.opacity = 0.13; grid.material.depthWrite = false;
  grid.position.y = 0.02;
  helpers.add(grid);

  const mat = {
    body: new THREE.MeshStandardMaterial({ color: 0x2a2630, roughness: 0.5 }),
    nose: new THREE.MeshStandardMaterial({ color: ACCENT, roughness: 0.4, emissive: ACCENT, emissiveIntensity: 0.3 }),
    rotor: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }),
    key: new THREE.MeshBasicMaterial({ color: AMBER }),
    keySel: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x6b4a36, roughness: 1 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x4f7a55, roughness: 1 }),
    wall: new THREE.MeshStandardMaterial({ color: 0xe9dccb, roughness: 0.9 }),
    roof: new THREE.MeshStandardMaterial({ color: 0xb86a5a, roughness: 0.9 }),
    skin: new Map(),
  };
  const geo = {
    key: new THREE.SphereGeometry(0.32, 16, 10),
    body: new THREE.CapsuleGeometry(0.28, 1.0, 4, 12), head: new THREE.SphereGeometry(0.17, 16, 12),
    trunk: new THREE.CylinderGeometry(0.25, 0.35, 2.6, 8), leaf: new THREE.ConeGeometry(2.2, 5.6, 10),
    wall: new THREE.BoxGeometry(8, 4.6, 8), roof: new THREE.ConeGeometry(6.1, 1.6, 4),
  };

  // ---- the drone
  const drone = new THREE.Group();
  {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.7), mat.body);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.16), mat.nose); nose.position.set(0, -0.08, -0.38);
    drone.add(b, nose);
    const armG = new THREE.BoxGeometry(1.5, 0.05, 0.08), rotG = new THREE.CylinderGeometry(0.3, 0.3, 0.02, 20);
    for (const a of [45, -45]) { const arm = new THREE.Mesh(armG, mat.body); arm.rotation.y = a * DEG; drone.add(arm); }
    for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const ro = new THREE.Mesh(rotG, mat.rotor); ro.position.set(x * 0.53, 0.06, z * 0.53); drone.add(ro); }
    drone.traverse((o) => { o.castShadow = false; });
  }
  helpers.add(drone);
  // the pyramid that shows what the camera takes in
  const frustum = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(
    [0, 0, 0, -1, 1, -1, 0, 0, 0, 1, 1, -1, 0, 0, 0, -1, -1, -1, 0, 0, 0, 1, -1, -1, -1, 1, -1, 1, 1, -1, 1, 1, -1, 1, -1, -1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 1, -1], 3)),
  new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.75 }));
  helpers.add(frustum);
  const aimLine = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3)),
    new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.5 }));
  aimLine.frustumCulled = false;
  helpers.add(aimLine);

  // ---- the path: one line in the air, a faint copy on the ground, and a stalk under each keyframe
  const lineOf = (m) => { const l = new THREE.Line(new THREE.BufferGeometry(), m); l.frustumCulled = false; helpers.add(l); return l; };
  const pathLine = lineOf(new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false }));
  const groundLine = lineOf(new THREE.LineBasicMaterial({ color: 0x2a2630, transparent: true, opacity: 0.35 }));
  const stalks = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }));
  stalks.frustumCulled = false;
  helpers.add(stalks);
  let cap = 0, pathPos, pathCol, groundPos;
  const keyGroup = new THREE.Group();
  helpers.add(keyGroup);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.visible = false;
  helpers.add(ring);

  const thingGroup = new THREE.Group();
  scene.add(thingGroup);
  const thingMeshes = new Map();

  // ---- cameras and controls
  const dirCam = new THREE.PerspectiveCamera(50, 1, 0.3, 4000);
  dirCam.position.set(24, 17, 32);
  const droneCam = new THREE.PerspectiveCamera(40, 1, 0.15, 4000);
  droneCam.rotation.order = 'YXZ';
  const orbit = new OrbitControls(dirCam, renderer.domElement);
  orbit.target.set(0, 1.5, 0);
  orbit.enableDamping = true; orbit.dampingFactor = 0.12;
  orbit.maxPolarAngle = Math.PI / 2 - 0.02; orbit.minDistance = 3; orbit.maxDistance = 600;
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
    if (o.userData.keyIndex != null) { o.position.y = Math.max(0.3, o.position.y); hooks.onKeyMoved(o.userData.keyIndex, o.position); }
    else { o.position.y = 0; hooks.onThingMoved(o.userData.thingId, o.position); }
  });

  let view = 'director', aspect = 16 / 9, dirty = true, W = 1, H = 1;
  let sel = { key: null, thing: null }, pipEl = null, frameEl = null, lastFrame = '';

  // ---- picking: a click (not a drag) on a keyframe dot or a thing selects it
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
    const hit = ray.intersectObjects([...keyGroup.children, ...thingGroup.children], true)[0];
    if (!hit) return hooks.onPick(null);
    let o = hit.object;
    while (o && o.userData.keyIndex == null && o.userData.thingId == null) o = o.parent;
    hooks.onPick(o ? (o.userData.keyIndex != null ? { key: o.userData.keyIndex } : { thing: o.userData.thingId }) : null);
  });

  function skin(color) {
    if (!mat.skin.has(color)) mat.skin.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
    return mat.skin.get(color);
  }
  function buildThing(th) {
    const g = new THREE.Group();
    const add = (geometry, material, y, ry = 0) => { const m = new THREE.Mesh(geometry, material); m.position.y = y; m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    if (th.kind === 'tree') { add(geo.trunk, mat.trunk, 1.3); add(geo.leaf, mat.leaf, 5.2); }
    else if (th.kind === 'block') { add(geo.wall, mat.wall, 2.3); add(geo.roof, mat.roof, 5.4, Math.PI / 4); }
    else { g.userData.body = add(geo.body, skin(th.color), 0.78); g.userData.head = add(geo.head, skin(th.color), 1.68); }
    g.userData.thingId = th.id; g.userData.kind = th.kind;
    return g;
  }

  // Bring the 3D set in line with the project. Cheap to call often: it only touches what changed.
  function sync(project, shot, samples, issues, selection) {
    sel = selection;
    let shadows = false;
    const seen = new Set();
    for (const th of project.things) {
      seen.add(th.id);
      let g = thingMeshes.get(th.id);
      if (g && g.userData.kind !== th.kind) { thingGroup.remove(g); g = null; }
      if (!g) { g = buildThing(th); thingMeshes.set(th.id, g); thingGroup.add(g); shadows = true; }
      const s = th.size || 1;
      if (g.position.x !== th.x || g.position.z !== th.z || g.scale.x !== s) { g.position.set(th.x, 0, th.z); g.scale.setScalar(s); shadows = true; }
      if (g.userData.body && g.userData.body.material !== skin(th.color)) { g.userData.body.material = g.userData.head.material = skin(th.color); }
    }
    for (const [id, g] of thingMeshes) if (!seen.has(id)) { thingGroup.remove(g); thingMeshes.delete(id); shadows = true; }
    if (shadows) renderer.shadowMap.needsUpdate = true;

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
    const good = new THREE.Color(ACCENT), bad = new THREE.Color(BAD);
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      pathPos.setXYZ(i, s.x, s.y, s.z); groundPos.setXYZ(i, s.x, 0.04, s.z);
      const c = issues.some((q) => s.t >= q.from - 0.05 && s.t <= q.to + 0.05) ? bad : good;
      pathCol.setXYZ(i, c.r, c.g, c.b);
    }
    if (cap) { pathPos.needsUpdate = pathCol.needsUpdate = groundPos.needsUpdate = true; }
    pathLine.geometry.setDrawRange(0, n); groundLine.geometry.setDrawRange(0, n);

    // keyframe dots and their stalks to the ground
    const keys = shot ? shot.keys : [];
    while (keyGroup.children.length > keys.length) keyGroup.remove(keyGroup.children[keyGroup.children.length - 1]);
    while (keyGroup.children.length < keys.length) { const m = new THREE.Mesh(geo.key, mat.key); m.userData.keyIndex = keyGroup.children.length; keyGroup.add(m); }
    const st = new Float32Array(keys.length * 6);
    keys.forEach((k, i) => {
      const m = keyGroup.children[i];
      m.position.set(k.x, k.y, k.z);
      m.material = i === sel.key ? mat.keySel : mat.key;
      m.scale.setScalar(i === sel.key ? 1.35 : 1);
      st.set([k.x, k.y, k.z, k.x, 0, k.z], i * 6);
    });
    stalks.geometry.setAttribute('position', new THREE.BufferAttribute(st, 3));

    // selection handle
    const th = sel.thing && thingMeshes.get(sel.thing);
    let want = null;
    if (view === 'director' && sel.key != null && keyGroup.children[sel.key]) want = keyGroup.children[sel.key];
    else if (view === 'director' && th) want = th;
    if (want !== gizmo.object && !dragging) {
      if (want) { gizmo.attach(want); gizmo.showY = want.userData.keyIndex != null; } else gizmo.detach();
    }
    ring.visible = !!th;
    if (th) { ring.position.set(th.position.x, 0.06, th.position.z); ring.scale.setScalar(Math.max(1, (KINDS[th.userData.kind].r * th.scale.x) / 0.8)); }
    dirty = true;
  }

  // Put the drone and its camera where the flight says they are.
  function setPose(pose, project, shot, a) {
    aspect = a;
    drone.position.set(pose.x, pose.y, pose.z);
    drone.rotation.y = -pose.yaw * DEG;
    droneCam.position.set(pose.x, pose.y - 0.1, pose.z);
    droneCam.rotation.set(pose.pitch * DEG, -pose.yaw * DEG, 0);
    const f = fovs(pose.focal, aspect);
    droneCam.fov = f.v / DEG; droneCam.aspect = aspect; droneCam.updateProjectionMatrix();
    const L = 3.5;
    frustum.position.copy(droneCam.position); frustum.quaternion.copy(droneCam.quaternion);
    frustum.scale.set(Math.tan(f.h / 2) * L, Math.tan(f.v / 2) * L, L);
    const target = shot && shot.lookAt && project.things.find((t) => t.id === shot.lookAt);
    aimLine.visible = !!target;
    if (target) {
      const p = aimPoint(target), at = aimLine.geometry.attributes.position;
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
    const css = `${f.x},${f.y},${f.w},${f.h}`;
    if (frameEl && css !== lastFrame) {
      lastFrame = css;
      Object.assign(frameEl.style, { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.h + 'px' });
    }
  }
  // Called every animation frame; does nothing unless something changed.
  function render() {
    orbit.update();
    if (!dirty) return false;
    dirty = false;
    const full = { x: 0, y: 0, w: W, h: H };
    let pip = null;
    if (pipEl && pipEl.offsetParent) {
      const a = pipEl.getBoundingClientRect(), b = el.getBoundingClientRect();
      pip = { x: Math.round(a.left - b.left), y: Math.round(a.top - b.top), w: Math.round(a.width), h: Math.round(a.height) };
    }
    if (view === 'director') { drawDirector(full); if (pip) drawDrone(pip); }
    else { drawDrone(full); if (pip) drawDirector(pip); }
    return true;
  }

  function focusOn(p) { orbit.target.set(p.x, Math.max(1, p.y * 0.5), p.z); dirty = true; }

  return { sync, setPose, setView, setOverlays, render, focusOn, invalidate: () => { dirty = true; }, info: () => renderer.info.render, isDragging: () => dragging };
}
