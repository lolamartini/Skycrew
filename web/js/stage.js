// Swoopera stage: the 3D world (landscape, sky, light), the set, the drone, its path, and the two views.
//
// Speed rules for this file:
//  - Nothing is drawn unless something changed (`dirty`). A still scene costs no GPU time.
//  - One WebGL canvas draws both views (scissor rectangles), so the world is uploaded to the GPU once.
//  - Forests and rocks are "instanced": a thousand trees are one shape drawn a thousand times in one call.
//  - Shapes and materials are made once and shared; moving things only changes positions.
//  - Shadows are redrawn only when the set or the sun moves, and only nearby trees cast them.
//  - The landscape is rebuilt only when the location changes; the sky reflection only when the time settles.
//  - Storyboard pictures are taken one per frame, and only for shots that changed.

import { gait, newPose } from './gait.js';
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { TransformControls } from '../vendor/TransformControls.js';
import { Sky } from '../vendor/Sky.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { KINDS, fovs, lookOf, inScene, placeOf } from './model.js';
import { thingAt, sizeAt, aimAt, groundAt, routeOf, middleOf, setWorld as standOn } from './path.js';
import { drawPlace, lamplight } from './landdraw.js';
import { scenery, fbm, smooth, sunAt } from './terrain.js';
import { isPlace } from './outline.js';
import { simpleShapes, facesOf, meshOf, skin as dress } from './simple.js';
import { named } from './reshape.js';
import { outlineBuilder } from './outline.js';
import { hairGeometry } from './hair.js';
import { treeGeometry, treeMaterials, rockGeometry, rockMaterial, wind, VARIANTS } from './trees.js';

const DEG = Math.PI / 180;
const ACCENT = 0xff8a5c, AMBER = 0xffc978, BAD = 0xff3d6e;

// The shapes of the little car, drawn as side views and given a width with rounded edges. It faces -z.
function carShapes() {
  const side = (pts, width, soft) => { // pts are [along (front is negative), up]
    const s = new THREE.Shape(new THREE.SplineCurve(pts.map(([a, b]) => new THREE.Vector2(a, b))).getPoints(60));
    const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * soft, bevelEnabled: true, bevelThickness: soft, bevelSize: soft * 0.7, bevelSegments: 4, steps: 1, curveSegments: 12 });
    return g.translate(0, 0, soft - width / 2).rotateY(-Math.PI / 2);
  };
  return {
    carBody: side([[-1.95, 0.42], [-2.02, 0.62], [-1.85, 0.84], [-1.2, 0.95], [-0.5, 0.99], [0.5, 0.97], [1.3, 0.96], [1.85, 0.86], [2.0, 0.62], [1.92, 0.42], [1, 0.36], [-1, 0.36], [-1.95, 0.42]], 1.76, 0.2),
    carTrim: mergeGeometries([side([[-2.1, 0.4], [-2.12, 0.46], [-2.0, 0.5], [-1.8, 0.45], [-2.1, 0.4]], 1.62, 0.05), side([[2.1, 0.4], [2.12, 0.46], [2.0, 0.5], [1.8, 0.45], [2.1, 0.4]], 1.62, 0.05)]),
    carTop: side([[-0.75, 0.9], [-0.3, 1.32], [0.2, 1.42], [0.9, 1.38], [1.5, 0.95], [0.4, 0.9], [-0.75, 0.9]], 1.46, 0.12),
    carRoof: side([[-0.32, 1.38], [0.2, 1.46], [0.95, 1.4], [0.9, 1.34], [0.2, 1.38], [-0.32, 1.38]], 1.42, 0.08),
    hub: new THREE.CylinderGeometry(0.17, 0.17, 0.26, 12).rotateZ(Math.PI / 2),
  };
}
let puffMap = null;
function puffPicture() { // one soft, round puff
  if (!puffMap) {
    const c = document.createElement('canvas'), x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 32); c.width = c.height = 64;
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.45, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    puffMap = new THREE.CanvasTexture(c);
  }
  return puffMap;
}
// The flight path as a line of the same width on the screen from near and far, which the graphics card's own lines cannot do (they are always
// one pixel). Each piece between two samples is a flat strip that the shader turns toward the viewer; positions and colors are only written
// when the path changes.
function ribbon(thick = 1.9) {
  const g = new THREE.InstancedBufferGeometry(), wide = new THREE.Vector4();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0;
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, uniforms: { size: { value: new THREE.Vector3(1, 1, 3) } },
    vertexShader: `uniform vec3 size; attribute vec3 a, b, ca, cb; varying vec3 tint;
      void main() {
        vec4 p = modelViewMatrix * vec4(a, 1.), q = modelViewMatrix * vec4(b, 1.); float near = -0.12;
        if (p.z > near && q.z > near) { gl_Position = vec4(2., 2., 2., 1.); return; }
        if (p.z > near) p = mix(q, p, (near - q.z) / (p.z - q.z)); else if (q.z > near) q = mix(p, q, (near - p.z) / (q.z - p.z));
        vec4 u = projectionMatrix * p, v = projectionMatrix * q; vec2 way = (v.xy / v.w - u.xy / u.w) * size.xy; float len = length(way); way = len > 1e-4 ? way / len : vec2(1., 0.);
        vec4 o = position.x < .5 ? u : v; float w = size.z;
        o.xy += (vec2(-way.y, way.x) * position.y + way * (position.x * 2. - 1.) * .6) * w / size.xy * o.w; tint = position.x < .5 ? ca : cb; gl_Position = o;
      }`,
    fragmentShader: 'varying vec3 tint; void main() { gl_FragColor = vec4(tint, 1.);\n#include <colorspace_fragment>\n}' });
  const l = new THREE.Mesh(g, m); l.frustumCulled = false; l.raycast = () => {};
  l.onBeforeRender = (r) => { r.getCurrentViewport(wide); m.uniforms.size.value.set(wide.z / 2, wide.w / 2, thick * r.getPixelRatio() * (wide.z < 420 * r.getPixelRatio() ? 0.6 : 1)); m.uniformsNeedUpdate = true; };
  return l;
}
const SIZE = 3400, SEG = 300; // the landscape: 3.4 km across

export function createStage(el, hooks) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); // sharp on fine screens, but never more than twice the work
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
  const hemi = new THREE.HemisphereLight(0xffffff, 0x666666, 1); hemi.layers.enableAll(); // lights shine on every layer (see fuse)
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 3); sun.layers.enableAll();
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 500 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.06;
  scene.add(sun);
  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene();
  let envRT = null, envDirty = true;

  // ---- shared shapes and materials
  const detail = (() => { // a fine gray grain multiplied over the landscape colors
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
    water: new THREE.MeshStandardMaterial({ color: 0x2c6d8c, roughness: 0.42, metalness: 0.15, transparent: true, opacity: 0.94, envMapIntensity: 0.22 }),
    body: new THREE.MeshStandardMaterial({ color: 0x2a2630, roughness: 0.5 }),
    nose: new THREE.MeshStandardMaterial({ color: ACCENT, roughness: 0.4, emissive: ACCENT, emissiveIntensity: 0.3 }),
    rotor: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }),
    key: new THREE.MeshBasicMaterial({ color: AMBER, toneMapped: false }),
    keySel: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    walk: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.DoubleSide }),
    skin: new Map(),
    blush: new THREE.MeshBasicMaterial({ color: 0xff7d8f, transparent: true, opacity: 0.4 }), rim: new THREE.MeshStandardMaterial({ color: 0xc9838f, roughness: 0.35, metalness: 0.6 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x24222b, roughness: 0.6 }),
    cat: new THREE.MeshStandardMaterial({ color: 0xe39a52, roughness: 0.85 }), cream: new THREE.MeshStandardMaterial({ color: 0xfbefdc, roughness: 0.85 }),
    shine: new THREE.MeshStandardMaterial({ color: 0x241c26, roughness: 0.12 }), frame: new THREE.MeshStandardMaterial({ color: 0x17141a, roughness: 0.25, side: THREE.DoubleSide }), lensClear: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    cream: new THREE.MeshStandardMaterial({ color: 0xfbf1dc, roughness: 0.8, side: THREE.DoubleSide }), gold: new THREE.MeshStandardMaterial({ color: 0xe8c268, roughness: 0.3, metalness: 0.7 }), pearl: new THREE.MeshStandardMaterial({ color: 0xfff7ee, roughness: 0.2 }), scarf: new THREE.MeshStandardMaterial({ color: 0xc8524a, roughness: 0.95 }), denim: new THREE.MeshStandardMaterial({ color: 0x3d5878, roughness: 0.85 }), glint: new THREE.MeshBasicMaterial({ color: 0xffffff }), lip: new THREE.MeshStandardMaterial({ color: 0xb4505c, roughness: 0.6 }),
    fuzz: new THREE.MeshStandardMaterial({ color: 0xf2b21c, roughness: 1 }),
    pale: new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.9 }),
    wing: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }),
    feather: new THREE.MeshStandardMaterial({ color: 0x4a4650, roughness: 0.9, side: THREE.DoubleSide }),
    screen: new THREE.MeshStandardMaterial({ color: 0xcfe6ee, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.22 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff3d0, emissive: 0xffe2a0, emissiveIntensity: 1.4, roughness: 0.3 }), brake: new THREE.MeshStandardMaterial({ color: 0xc22a2a, emissive: 0xff2a1a, emissiveIntensity: 0.7, roughness: 0.4 }), seat: new THREE.MeshStandardMaterial({ color: 0x6b4030, roughness: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1c2733, roughness: 0.15, metalness: 0.4 }),
  };
  const geo = {
    key: new THREE.SphereGeometry(0.32, 16, 10),
head: new THREE.SphereGeometry(0.2, 18, 14),
    torso: new THREE.CapsuleGeometry(0.2, 0.3, 4, 14).scale(1, 1, 0.78), leg: new THREE.CapsuleGeometry(0.085, 0.36, 4, 12), arm: new THREE.CapsuleGeometry(0.062, 0.2, 4, 10), // half a limb each, joined at the knee or the elbow
    hand: new THREE.SphereGeometry(0.068, 10, 8), shoe: new THREE.SphereGeometry(0.085, 10, 8).scale(0.95, 0.6, 1.55), blush: new THREE.SphereGeometry(0.036, 8, 6).scale(1, 0.7, 0.4),
    dress: new THREE.LatheGeometry([[0.0, 0.7], [0.29, 0.7], [0.31, 0.74], [0.215, 0.95], [0.145, 1.12], [0.17, 1.24], [0.165, 1.33], [0.1, 1.4], [0.055, 1.43], [0, 1.43]].map(([r, y]) => new THREE.Vector2(r, y)), 20).scale(1, 1, 0.82),
    legSlim: new THREE.CapsuleGeometry(0.066, 0.37, 4, 12), armSlim: new THREE.CapsuleGeometry(0.048, 0.21, 4, 10),
    rim: new THREE.TorusGeometry(0.05, 0.0075, 6, 20), bridge: new THREE.BoxGeometry(0.045, 0.012, 0.012), eye: new THREE.SphereGeometry(0.026, 8, 6),
    walk: new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2),
    // props
    // A collar that lies on the shoulders of the dress, just outside its surface, open at the front (`gap`, in radians).
    collar: (gap) => new THREE.LatheGeometry([[0.112, 1.398], [0.136, 1.378], [0.153, 1.353], [0.161, 1.336], [0.158, 1.331], [0.15, 1.345], [0.132, 1.37], [0.11, 1.39]].map(([r, y]) => new THREE.Vector2(r, y)), 28, Math.PI + gap / 2, Math.PI * 2 - gap).scale(1, 1, 0.82),
    wrap: new THREE.TorusGeometry(0.13, 0.034, 8, 26).rotateX(Math.PI / 2).scale(1, 1, 0.84),
    catEar: new THREE.ConeGeometry(0.042, 0.085, 4), catLeg: new THREE.CapsuleGeometry(0.026, 0.15, 3, 6).translate(0, -0.095, 0), catTail: new THREE.CapsuleGeometry(0.024, 0.26, 3, 6).translate(0, 0.15, 0),
    catCurl: new THREE.TorusGeometry(0.16, 0.028, 6, 14, Math.PI * 1.15).rotateX(Math.PI / 2).rotateY(-0.64),
    stripeA: new THREE.SphereGeometry(1, 24, 5, 0, Math.PI * 2, 1.571, 0.437).rotateX(Math.PI / 2), stripeB: new THREE.SphereGeometry(1, 24, 4, 0, Math.PI * 2, 0.881, 0.433).rotateX(Math.PI / 2), // bands on a ball whose axis runs nose to tail
    // Face parts for a head of radius 1, facing -z, drawn ON the surface so they look right from every side:
    // `grin` is a smile (a thin curved line), `cheek` and `cheekBig` are round patches of blush.
    grin: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => { const u = i / 4 - 1, t = u * 0.17, d = 0.075 * (1 - u * u); return new THREE.Vector3(Math.cos(d) * Math.sin(t), -Math.sin(d), -Math.cos(d) * Math.cos(t)).multiplyScalar(1.004); })), 16, 0.022, 5),
    cheek: new THREE.SphereGeometry(1.008, 14, 4, 0, Math.PI * 2, 0, 0.185).rotateX(-Math.PI / 2), cheekBig: new THREE.SphereGeometry(1.012, 14, 4, 0, Math.PI * 2, 0, 0.3).rotateX(-Math.PI / 2), rimBold: new THREE.TorusGeometry(0.062, 0.0105, 8, 26), box: new THREE.BoxGeometry(1, 1, 1), hoop: new THREE.TorusGeometry(1, 0.06, 6, 28).rotateX(Math.PI / 2), feeler: new THREE.CapsuleGeometry(0.004, 0.07, 2, 5),
    ball: new THREE.SphereGeometry(1, 16, 12), band: new THREE.TorusGeometry(1, 0.3, 8, 18), disc: new THREE.CircleGeometry(1, 16),
    wingB: new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.16, 0.75, 0.1, 0.02, 0, 0, 0.14, 0, 0, -0.16, 0, 0, 0.14, -0.75, 0.1, 0.02, 0, 0, 0.1, 0.13, 0, 0.42, -0.13, 0, 0.42], 3)),
    ...carShapes(), wheel: new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14).rotateZ(Math.PI / 2),
  };
  geo.wingB.computeVertexNormals();
  geo.collarRound = geo.collar(0.5); geo.collarOpen = geo.collar(1.1); delete geo.collar;

  // ---- the landscape: built once for each place, and kept for the four used last, so a film can cut between places without waiting
  const land_ = new THREE.Group(), lands = new Map(); // what scenery() gave -> the group drawn for it, the one used last at the end
  scene.add(land_);
  let cur = null;
  function setWorld(id) {
    const sc = scenery(id); standOn(sc); // the sums and the picture are always about the same ground
    if (cur === sc) return;
    if (cur) lands.get(cur).group.visible = false;
    cur = sc;
    const kept = lands.get(sc);
    if (kept) { lands.delete(sc); lands.set(sc, kept); kept.group.visible = true; if (sc.L.water != null) mat.water.color.set(sc.L.colors.water); renderer.shadowMap.needsUpdate = true; envDirty = true; dirty = true; return; }
    if (lands.size > 3) { const [old, q] = lands.entries().next().value; lands.delete(old); land_.remove(q.group); for (const o of q.group.children) { if (o.isInstancedMesh) o.dispose(); else o.geometry.dispose(); for (const m of o.userData.own || []) { if (m.map) m.map.dispose(); m.dispose(); } } }
    const world = new THREE.Group(); lands.set(sc, { group: world }); land_.add(world);
    const L = sc.L, g = sc.ground, C = Object.fromEntries(Object.entries(L.colors).map(([k, v]) => [k, new THREE.Color(v)]));
    const c = new THREE.Color();
    if (sc.real) for (const m of drawPlace(sc, detail.image, mat.land)) world.add(m);
    else {
    const land = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG).rotateX(-Math.PI / 2), pos = land.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, g(pos.getX(i), pos.getZ(i)));
    land.computeVertexNormals();
    const nor = land.attributes.normal, col = new Float32Array(pos.count * 3);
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
    }
    if (L.water != null) {
      mat.water.color.set(L.colors.water);
      const water = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 1.6, SIZE * 1.6).rotateX(-Math.PI / 2), mat.water);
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
    const near = (t) => (t.fine === undefined ? Math.hypot(t.x, t.z) < 160 : t.fine), pick = (t) => Math.floor(t.tint * 7919) % VARIANTS;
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
    night = 1 - day; cabinLight(); lamplight(night); // windows, lantern, and fairy lights come up as the daylight goes
    renderer.toneMappingExposure = 1.05 - 0.27 * day - 0.2 * (1 - warm) * day; // blue hour is exposed up, like a camera would
    renderer.shadowMap.needsUpdate = true;
    envKey = cur.id + '|' + hours;
    if (settled) envDirty = true;
    dirty = true;
  }
  // A blurred copy of the sky for the water to reflect.
  // The last few are kept, so a cut from one hour to another in a playing film costs nothing the second time.
  const envs = new Map();
  let envKey = '';
  function bakeEnv() {
    envDirty = false;
    const have = envs.get(envKey);
    if (have) { envs.delete(envKey); envs.set(envKey, have); envRT = have; mat.water.envMap = have.texture; return; }
    sky.material.uniforms.showSunDisc.value = 0;
    envScene.add(sky);
    const rt = pmrem.fromScene(envScene);
    scene.add(sky);
    sky.material.uniforms.showSunDisc.value = 1;
    envs.set(envKey, rt); if (envs.size > 8) { const [old, q] = envs.entries().next().value; envs.delete(old); q.dispose(); }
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
  const frustum = ribbon(1.2); helpers.add(frustum); // what the camera sees: four edges from the lens and the frame at their ends
  {
    const ends = new THREE.InstancedInterleavedBuffer(new Float32Array([0, 0, 0, -1, 1, -1, 0, 0, 0, 1, 1, -1, 0, 0, 0, -1, -1, -1, 0, 0, 0, 1, -1, -1, -1, 1, -1, 1, 1, -1, 1, 1, -1, 1, -1, -1, 1, -1, -1, -1, -1, -1, -1, -1, -1, -1, 1, -1]), 6, 1), g = frustum.geometry;
    g.setAttribute('a', new THREE.InterleavedBufferAttribute(ends, 3, 0)); g.setAttribute('b', new THREE.InterleavedBufferAttribute(ends, 3, 3)); g.instanceCount = ends.count;
    for (const k of ['ca', 'cb']) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(ends.count * 3).fill(0.9), 3));
  }
  const aimLine = line(lm(ACCENT, 0.55));
  aimLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0], 3));
  const pathLine = ribbon(); helpers.add(pathLine);
  const groundLine = line(lm(0x1c1820, 0.4));
  const stalks = line(lm(0xffffff, 0.4), true);
  const walkLines = line(lm(0xffffff, 0.75), true);
  const ghost = line(lm(0xffffff, 0.45)); // the original recording behind an edited flight
  let ghostOf = null;
  const cage = line(lm(ACCENT, 0.5), true); // the flight check's outline of the selected 3D model
  let cageOf = null;
  let cap = 0, pathPos, pathCol, groundPos;
  const keyGroup = new THREE.Group(), walkGroup = new THREE.Group();
  helpers.add(keyGroup, walkGroup);
  const walkMarks = new Map();
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, side: THREE.DoubleSide }));
  ring.visible = false;
  helpers.add(ring);

  // where the drone takes off and lands: a ring with an H, which can be picked and dragged
  const pad = new THREE.Group();
  {
    const m = new THREE.MeshBasicMaterial({ color: 0x8fe3d8, toneMapped: false, side: THREE.DoubleSide }), bar = (w, d, x) => { const b = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m); b.position.x = x; return b; };
    pad.add(new THREE.Mesh(new THREE.RingGeometry(1.15, 1.35, 40).rotateX(-Math.PI / 2), m), bar(0.16, 1.1, -0.36), bar(0.16, 1.1, 0.36), bar(0.6, 0.16, 0));
    const hit = new THREE.Mesh(new THREE.CircleGeometry(1.4, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.12, color: 0x8fe3d8, depthWrite: false }));
    pad.add(hit); pad.userData.pad = true;
  }
  helpers.add(pad);

  // the handle that moves a whole shot
  const grip = new THREE.Mesh(new THREE.OctahedronGeometry(0.45), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  grip.userData.grip = true; grip.visible = false;
  helpers.add(grip);

  // practicing a planned shot: its path, a dot for every second, and a pale drone flying it. Seen by the drone camera too.
  const guide = new THREE.Group(), GUIDE = new THREE.Color(0x7ad7c4);
  guide.visible = false; scene.add(guide);
  const guideLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: GUIDE, toneMapped: false })), guideDots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: GUIDE, size: 0.28, toneMapped: false }));
  const lead = drone.clone(), leadSkin = new THREE.MeshBasicMaterial({ color: GUIDE, transparent: true, opacity: 0.75, toneMapped: false });
  lead.traverse((o) => { if (o.isMesh) o.material = leadSkin; });
  guideLine.frustumCulled = guideDots.frustumCulled = false;
  guide.add(guideLine, guideDots, lead);
  function setGuide(samples) { // samples 0.1 s apart, or null to put it away
    guide.visible = !!samples; dirty = true;
    if (!samples) return;
    guideLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(samples.flatMap((q) => [q.x, q.y, q.z]), 3));
    guideDots.geometry.setAttribute('position', new THREE.Float32BufferAttribute(samples.filter((q, i) => i % 10 === 0).flatMap((q) => [q.x, q.y, q.z]), 3));
  }
  function moveGuide(p, me) { // the pale drone; it steps aside when it would fill the picture
    lead.position.set(p.x, p.y, p.z); lead.rotation.y = -p.yaw * DEG;
    lead.visible = Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z) > 3; dirty = true;
  }

  const thingGroup = new THREE.Group();
  const dustGroup = new THREE.Group();
  scene.add(thingGroup, dustGroup);
  const thingMeshes = new Map();

  // ---- cameras and controls
  const dirCam = new THREE.PerspectiveCamera(50, 1, 0.5, 6000);
  dirCam.position.set(34, 9, 44); // low enough that the opening view takes in the mountains and sky
  const droneCam = new THREE.PerspectiveCamera(40, 1, 0.3, 6000);
  droneCam.rotation.order = 'YXZ';
  const snapCam = new THREE.PerspectiveCamera(40, 1, 0.3, 6000); // takes the storyboard pictures
  snapCam.rotation.order = 'YXZ';
  const LOW = 0.03, HIGH = 1.95; // how far the Director's view tips: from straight down to well above the horizon
  const orbit = new OrbitControls(dirCam, renderer.domElement);
  orbit.target.set(0, 1.5, 0);
  orbit.enableDamping = true; orbit.dampingFactor = 0.12;
  orbit.minPolarAngle = LOW; orbit.maxPolarAngle = HIGH; orbit.minDistance = 0.5; orbit.maxDistance = 900;
  orbit.addEventListener('change', () => { dirty = true; });
  const gizmo = new TransformControls(dirCam, renderer.domElement);
  gizmo.setSize(matchMedia('(pointer: coarse)').matches ? 1.1 : 0.75); // arrows a finger can hold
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
    if (o.userData.shape) { o.position.y = o.userData.from.y; hooks.onShapeMoved(o.position.x - o.userData.from.x, o.position.z - o.userData.from.z); }
    else if (o.userData.grip) { const w = o.userData.was, d = [o.position.x - w.x, o.position.y - w.y, o.position.z - w.z]; w.copy(o.position); hooks.onShotMoved(...d); }
    else if (o.userData.pad) { o.position.y = g + 0.06; hooks.onPadMoved(o.position); }
    else if (o.userData.keyIndex != null) { o.position.y = Math.max(g + 0.3, o.position.y); hooks.onKeyMoved(o.userData.keyIndex, o.position); }
    else if (o.userData.walk) { o.position.y = o.userData.walk.air ? Math.max(g + 0.1, o.position.y) : g + 0.1; hooks.onWalkMoved(o.userData.walk.id, o.userData.walk.i, o.position, o.position.y - g - 0.1); }
    else { const air = KINDS[o.userData.kind].air; o.position.y = air ? Math.max(g, o.position.y) : g; hooks.onThingMoved(o.userData.thingId, o.position, o.position.y - g); }
  });

  let view = 'director', aspect = 16 / 9, dirty = true, W = 1, H = 1, warmup = 3;
  let capture = null; // the size of the video being recorded, if one is
  let sel = { key: null, thing: null, walk: null }, pipEl = null, frameEl = null, lastFrame = '';

  // ---- picking: a click (not a drag) on a keyframe dot, a walk point, or a thing selects it
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; }); // a second finger means a pinch, not a tap
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || view !== 'director' || dragging || gizmo.axis) { down = null; return; }
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    const finger = e.pointerType === 'touch';
    if (moved > (finger ? 10 : 4)) return;
    const b = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(ptr, dirCam);
    if (hooks.onRay(aimed())) return; // one of the room tools
    if (hooks.onGround(groundHit())) return; // drawing a route
    const dot = finger && dotNear(e.clientX - b.left, e.clientY - b.top, b);
    if (dot) return hooks.onPick(dot.keyIndex != null ? { key: dot.keyIndex } : { thing: dot.walk.id, walk: dot.walk.i });
    const hit = ray.intersectObjects([...keyGroup.children, ...walkGroup.children, ...thingGroup.children.filter((g) => g.visible), pad], true)[0];
    if (!hit) return hooks.onPick(null);
    let o = hit.object;
    while (o && o.userData.keyIndex == null && o.userData.thingId == null && !o.userData.walk && !o.userData.pad) o = o.parent;
    if (!o) return hooks.onPick(null);
    hooks.onPick(o.userData.pad ? { pad: true } : o.userData.keyIndex != null ? { key: o.userData.keyIndex } : o.userData.walk ? { thing: o.userData.walk.id, walk: o.userData.walk.i } : { thing: o.userData.thingId });
  });

  // A finger is wider than a keyframe's dot: the nearest dot within 22 pixels of the tap counts as touched.
  const dotAt = new THREE.Vector3();
  function dotNear(x, y, b) {
    let best = null, far = 22;
    for (const o of [...keyGroup.children, ...walkGroup.children]) {
      if (!o.visible || (o.userData.keyIndex == null && !o.userData.walk)) continue;
      o.getWorldPosition(dotAt).project(dirCam);
      if (dotAt.z > 1) continue; // behind the view
      const d = Math.hypot((dotAt.x + 1) / 2 * b.width - x, (1 - dotAt.y) / 2 * b.height - y);
      if (d < far) { far = d; best = o.userData; }
    }
    return best;
  }

  // For the room tools: where the ray starts, which way it goes, and what it meets first (only looked up if asked for).
  const aimed = () => ({ o: ray.ray.origin.toArray(), d: ray.ray.direction.toArray(), hit() {
    const h = ray.intersectObjects(thingGroup.children.filter((g) => g.visible), true).find((q) => q.object.isMesh), g = groundHit(), far = g ? Math.hypot(g.x - this.o[0], groundAt(g.x, g.z) - this.o[1], g.z - this.o[2]) : Infinity;
    if (!h || h.distance > far) return g && { p: [g.x, groundAt(g.x, g.z), g.z], thing: null }; let o = h.object; while (o && o.userData.thingId == null) o = o.parent; return { p: h.point.toArray(), thing: o ? o.userData.thingId : null };
  } });
  function rayAt(e) { const b = renderer.domElement.getBoundingClientRect(); ptr.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(ptr, dirCam); return aimed(); }
  // Lines and dots the tools draw over the set, and the handle that moves one wall or box.
  const toolLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x7fe0ff, depthTest: false, transparent: true, toneMapped: false })), toolDots = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: 0x7fe0ff, size: 11, sizeAttenuation: false, depthTest: false, transparent: true, toneMapped: false })), shapeGrip = new THREE.Object3D();
  toolLines.renderOrder = toolDots.renderOrder = 9; toolLines.frustumCulled = toolDots.frustumCulled = false; toolLines.visible = toolDots.visible = false; shapeGrip.userData = { shape: true, from: new THREE.Vector3() }; helpers.add(toolLines, toolDots, shapeGrip);
  function setMarks(m) {
    toolLines.visible = !!(m && m.lines && m.lines.length); toolDots.visible = !!(m && m.dots && m.dots.length); dirty = true;
    if (toolLines.visible) toolLines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(m.lines, 3)); if (toolDots.visible) toolDots.geometry.setAttribute('position', new THREE.Float32BufferAttribute(m.dots, 3));
    if (m && m.grip && !(dragging && gizmo.object === shapeGrip)) { shapeGrip.position.set(...m.grip); shapeGrip.userData.from.copy(shapeGrip.position); }
  }

  // where the ray from the Director's eye meets the ground, or null (the sky, or a very distant hill)
  function groundHit() {
    const o = ray.ray.origin, d = ray.ray.direction, above = (t) => o.y + d.y * t - groundAt(o.x + d.x * t, o.z + d.z * t);
    let a = 0;
    for (let t = 0.5; t < 400; t *= 1.04) {
      if (above(t) > 0) { a = t; continue; }
      let b = t; for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (above(m) > 0) a = m; else b = m; }
      return { x: o.x + d.x * b, z: o.z + d.z * b };
    }
    return null;
  }
  renderer.domElement.addEventListener('dblclick', (e) => {
    if (view !== 'director' || !hooks.onFrame) return;
    const b = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(ptr, dirCam);
    const hit = ray.intersectObjects(thingGroup.children.filter((g) => g.visible), true)[0];
    let o = hit && hit.object;
    while (o && o.userData.thingId == null) o = o.parent;
    if (o) hooks.onFrame(o.userData.thingId);
  });

  function hairMat(color) { // hair shapes carry their own light and dark; the color comes from here
    const key = 'hair' + color;
    if (!mat.skin.has(key)) mat.skin.set(key, new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: 0.5, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.22 })); // a little of its own color, so dark hair in shade is not a black shape
    return mat.skin.get(key);
  }
  function skin(color) {
    if (!mat.skin.has(color)) mat.skin.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.7 }));
    return mat.skin.get(color);
  }
  // Imported 3D models (glTF binary, as Unreal, Blender, and most 3D tools export). The loader is only fetched the
  // first time a model is used, so it costs nothing when a film has none.
  const models = new Map(), outline = new THREE.MeshBasicMaterial({ color: 0xff8a5c, wireframe: true });
  // A place redrawn in simple shapes (simple.js), worked out from its 3D file the first time it is asked for: plain colors, or wearing
  // the pictures of the video.
  // What the simple shapes of a model are made from, worked out from its 3D file the first time it is needed.
  function plainOf(m) {
    if (m.raw) return m.raw;
    const pos = [], tri = [], col = [], uv = [], v = new THREE.Vector3(); let W = 0, H = 0, px = null; m.holder.updateWorldMatrix(true, true);
    m.holder.traverse((o) => { const img = o.isMesh && o.material.map && o.material.map.image; if (!img || px) return; const cv = document.createElement('canvas'), k = Math.min(1, 4096 / Math.max(img.width, img.height)); W = cv.width = Math.round(img.width * k); H = cv.height = Math.round(img.height * k); const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, W, H); px = x.getImageData(0, 0, W, H).data; });
    const film = { pos: [], tri: [], uv: [], px, W, H }; // only the part that has pictures
    m.holder.traverse((o) => {
      if (!o.isMesh) return; const p = o.geometry.attributes.position, t = px && o.geometry.attributes.uv, vc = o.geometry.attributes.color, ix = o.geometry.index, base = pos.length / 3, from = film.pos.length / 3;
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); pos.push(v.x, v.y, v.z); if (t) { film.pos.push(v.x, v.y, v.z); film.uv.push(t.getX(i), t.getY(i)); } }
      for (let i = 0; i + 2 < ix.count; i += 3) {
        const a = ix.getX(i), b = ix.getX(i + 1), c = ix.getX(i + 2); tri.push(base + a, base + b, base + c);
        if (t) { film.tri.push(from + a, from + b, from + c); const s = Math.min(W - 1, Math.max(0, Math.floor(((t.getX(a) + t.getX(b) + t.getX(c)) / 3) * W))), r = Math.min(H - 1, Math.max(0, Math.floor(((t.getY(a) + t.getY(b) + t.getY(c)) / 3) * H))), q = (r * W + s) * 4; col.push(px[q], px[q + 1], px[q + 2]); }
        else if (vc) col.push(vc.getX(a) * 255, vc.getY(a) * 255, vc.getZ(a) * 255); else col.push(170, 165, 160);
      }
    });
    m.film = px ? { ...film, pos: Float32Array.from(film.pos), tri: Uint32Array.from(film.tri), uv: Float32Array.from(film.uv) } : null; m.tiles = new Map();
    return (m.raw = named(simpleShapes({ pos, tri, col })));
  }
  const shapesOf = (th) => th.shapes || (models.has(th.model) ? plainOf(models.get(th.model)) : null);
  // `m.built` keeps the last few looks that were drawn, by name, so going back and forth (undo, or two copies of a room) costs nothing
  function simpleOf(m, th, dressed) {
    const raw = plainOf(m), shapes = th.shapes || raw, name = (dressed ? 'dressed' : 'plain') + shapes.rev; m.built = m.built || new Map(); if (m.built.has(name)) return m.built.get(name).clone(true);
    const { faces, edges } = facesOf(shapes), geoOf = (d, more) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(d.nor, 3)); g.setAttribute(...more); g.setIndex(d.idx); return g; };
    const out = new THREE.Group(), lines = new THREE.BufferGeometry(); lines.setAttribute('position', new THREE.Float32BufferAttribute(edges, 3));
    if (dressed && m.film) {
      const { side, px } = dress(faces, m.film, 2048, m.tiles, shapes.wipes), cv = document.createElement('canvas'); cv.width = cv.height = side; cv.getContext('2d').putImageData(new ImageData(px, side, side), 0, 0);
      const map = new THREE.CanvasTexture(cv); map.colorSpace = THREE.SRGBColorSpace; map.flipY = false; map.generateMipmaps = false; map.minFilter = THREE.LinearFilter;
      const d = meshOf(faces, side); out.add(new THREE.Mesh(geoOf(d, ['uv', new THREE.Float32BufferAttribute(d.uv, 2)]), new THREE.MeshBasicMaterial({ map, toneMapped: false })));
    } else {
      const c = new THREE.Color(), tint = (d) => { for (let i = 0; i < d.col.length; i += 3) { c.setRGB(d.col[i], d.col[i + 1], d.col[i + 2], THREE.SRGBColorSpace); d.col[i] = c.r; d.col[i + 1] = c.g; d.col[i + 2] = c.b; } return geoOf(d, ['color', new THREE.Float32BufferAttribute(d.col, 3)]); };
      const ground = new THREE.Mesh(tint(meshOf(faces.filter((f) => f.kind === 'floor'))), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })); ground.receiveShadow = true; // people's shadows still fall on it
      out.add(ground, new THREE.Mesh(tint(meshOf(faces.filter((f) => f.kind !== 'floor'))), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
    }
    out.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#2a2228', transparent: true, opacity: dressed ? 0.18 : 0.35 })));
    m.built.set(name, out);
    if (m.built.size > 4) { const [k, gone] = m.built.entries().next().value; m.built.delete(k); if (![...thingMeshes.values()].some((g) => g.userData.built === k && models.get(g.userData.model) === m)) gone.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); }
    return out.clone(true);
  }
  async function addModel(id, buffer) {
    const { GLTFLoader } = await import('../vendor/loaders/GLTFLoader.js');
    const root = (await new GLTFLoader().parseAsync(buffer, '')).scene;
    const box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    if (!(size.x + size.y + size.z > 0) || !Number.isFinite(size.y)) throw new Error('The model is empty.');
    root.position.set(root.position.x - mid.x, root.position.y - box.min.y, root.position.z - mid.z); // stand it on the ground, centered
    let triangles = 0;
    root.traverse((o) => { if (o.isMesh) { const lit = !o.material.isMeshBasicMaterial; o.castShadow = o.receiveShadow = lit; if (!lit) o.material.toneMapped = false; /* a place from a video: the light is already in its pictures */ triangles += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; } });
    // The flight check's outline: every triangle, as it stands on the set, dropped into a grid seen from above.
    root.updateWorldMatrix(true, true);
    const ob = outlineBuilder(size.x, size.z), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry.attributes.position) return;
      const pos = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : pos.count;
      for (let i = 0; i + 2 < n; i += 3) {
        a.fromBufferAttribute(pos, ix ? ix.getX(i) : i).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(pos, ix ? ix.getX(i + 1) : i + 1).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(pos, ix ? ix.getX(i + 2) : i + 2).applyMatrix4(o.matrixWorld);
        ob.add(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      }
    });
    const holder = new THREE.Group(); holder.add(root);
    models.set(id, { holder });
    for (const [tid, g] of thingMeshes) if (g.userData.model === id) { if (gizmo.object === g) gizmo.detach(); thingGroup.remove(g); thingMeshes.delete(tid); } // rebuilt on the next sync
    dirty = true;
    return { h: Math.round(size.y * 100) / 100, r: Math.round(Math.max(size.x, size.z) * 50) / 100, triangles: Math.round(triangles), shape: ob.done() };
  }

  // ---- the building: a log cabin, made once and shared by every building on the set.
  // Four shapes: everything wooden, stone, or growing (colored corner by corner, with a wood grain), the shingled
  // roof, everything that glows (windows, lantern, fairy lights), and a pool of warm light on the ground at dusk.
  let cabinParts = null, night = 0;
  const glowMat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffb45a, emissiveIntensity: 0.8, roughness: 0.4 });
  const poolMat = new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const woodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, emissive: 0x7a3f1c, emissiveIntensity: 0 });
  const roomMat = new THREE.MeshBasicMaterial({ vertexColors: true }); // the inside of the cabin: lit by its own lamp and fire, not by the sun
  const cabinLight = () => { roomMat.color.setRGB(0.86 + 0.14 * night, 0.82 - 0.04 * night, 0.76 - 0.2 * night); glowMat.emissiveIntensity = 0.7 + 1.3 * night; poolMat.opacity = 0.75 * night; woodMat.emissiveIntensity = 0.22 * night; }; // at dusk the logs catch a little of the window light
  function cabin() {
    if (cabinParts) return cabinParts;
    const parts = [], glow = [], c = new THREE.Color(), X = 3.2, Z = 2.5, R = 0.2, STEP = 0.36, N = 8, TOP = R + (N - 0.5) * STEP + R * 0.6, RISE = 1.9;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = (list) => list[Math.floor(rnd() * list.length)];
    const shade = (color, by = 0.08) => c.set(color).offsetHSL((rnd() - 0.5) * 0.02, 0, (rnd() - 0.5) * by).getStyle();
    const paint = (g, color, ends) => {
      const n = g.attributes.position.count, col = new Float32Array(n * 3), nor = g.attributes.normal;
      for (let i = 0; i < n; i++) c.set(ends && Math.abs(nor.getY(i)) > 0.9 ? ends : color).toArray(col, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g;
    };
    const box = (w, h, d, color, x, y, z, list = parts) => list.push(paint(new THREE.BoxGeometry(w, h, d), color).translate(x, y, z));
    const ball = (r, color, x, y, z, sx = 1, sy = 1, sz = 1, list = parts) => list.push(paint(new THREE.SphereGeometry(r, 7, 5), color).scale(sx, sy, sz).translate(x, y, z));
    const log = (len, along, x, y, z, r = R, color = '#7d5a3c') => { // a round log with pale cut ends, each a slightly different weathered brown
      const g = paint(new THREE.CylinderGeometry(r, r, len, 12), shade(color, 0.1), '#d9bb8c');
      parts.push((along === 'x' ? g.rotateZ(Math.PI / 2) : along === 'z' ? g.rotateX(Math.PI / 2) : g).translate(x, y, z));
    };
    for (let i = 0; i < N; i++) { // walls: logs laid in turn, crossing at the corners
      log(X * 2 + 0.9, 'x', 0, R + i * STEP, -Z);
      if (i > 5) log(X * 2 + 0.9, 'x', 0, R + i * STEP, Z); else { log(2.23, 'x', -2.535, R + i * STEP, Z); log(4.03, 'x', 1.635, R + i * STEP, Z); } // the front wall leaves a doorway
      for (const x of [-X, X]) log(Z * 2 + 0.9, 'z', x, R + (i + 0.5) * STEP, 0);
    }
    for (let i = 1; i * STEP < RISE - 0.15; i++) for (const x of [-X, X]) log(Z * 2 * (1 - (i * STEP) / RISE) + 0.25, 'z', x, TOP - R * 0.6 + i * STEP, 0); // gables
    log(X * 2 + 1.5, 'x', 0, TOP + RISE + 0.12, 0, 0.16); // ridge beam
    // a skirt of river stones round the foot of the walls
    for (let k = 0; k < 2; k++) for (let u = -1; u <= 1; u += 0.09) {
      const along = (k ? Z : X) + 0.3, off = (k ? X : Z) + 0.2;
      for (const sg of [-1, 1]) { const a = u * along + (rnd() - 0.5) * 0.1, b = sg * (off + rnd() * 0.08), r = 0.17 + rnd() * 0.1; if (!k && sg > 0 && Math.abs(a + 0.9) < 0.75) continue; ball(r, shade('#8f8a84', 0.14), k ? b : a, r * 0.55, k ? a : b, 1.25, 0.75, 1); }
    }
    // porch: a plank deck, two posts, a small roof over the door, and a lantern
    const FZ = Z + R, DX = -0.9, ROSE = '#d98a9c', CREAM = '#f4e8d4';
    for (let i = 0; i < 6; i++) box(2.5, 0.12, 0.2, shade('#8a6b4a', 0.1), DX, 0.16, FZ + 0.12 + i * 0.215);
    box(1.3, 0.1, 0.34, '#8f8a84', DX, 0.05, FZ + 1.5);
    for (const sx of [-1.1, 1.1]) log(2.1, 'y', DX + sx, 1.27, FZ + 1.2, 0.075, '#6f5136');
    parts.push(paint(new THREE.BoxGeometry(2.7, 0.1, 1.55), '#5a4034').rotateX(0.3).translate(DX, 2.42, FZ + 0.68));
    box(2.4, 0.1, 0.1, '#6f5136', DX, 2.24, FZ + 1.2);
    const door = []; // the door is a shape of its own, hung on a hinge, so it can open (see placeThings)
    box(0.95, 1.9, 0.08, ROSE, DX, 1.17, FZ + 0.05, door); box(1.15, 0.12, 0.16, CREAM, DX, 2.18, FZ + 0.05); // door and lintel
    for (const sx of [-1, 1]) box(0.1, 1.95, 0.14, CREAM, DX + sx * 0.52, 1.17, FZ + 0.04);
    for (const dy of [0.62, 1.5]) box(0.62, 0.5, 0.03, '#c97a8d', DX, dy + 0.1, FZ + 0.085, door); // door panels
    box(0.07, 0.07, 0.07, '#e9c46a', DX + 0.34, 1.12, FZ + 0.11, door); // door knob
    door.push(paint(new THREE.TorusGeometry(0.2, 0.055, 6, 16), '#55813f').translate(DX, 1.62, FZ + 0.12)); // a wreath on the door
    for (let i = 0; i < 7; i++) ball(0.045, pick(['#ffb3c7', '#fff1f4', '#ff7a9c']), DX + Math.cos(i * 0.9) * 0.2, 1.62 + Math.sin(i * 0.9) * 0.2, FZ + 0.17, 1, 1, 1, door);
    box(0.02, 0.2, 0.02, '#2e2a2a', DX + 0.95, 2.1, FZ + 1.15); box(0.17, 0.04, 0.17, '#2e2a2a', DX + 0.95, 2.0, FZ + 1.15); box(0.13, 0.2, 0.13, '#ffd58a', DX + 0.95, 1.88, FZ + 1.15, glow); box(0.17, 0.03, 0.17, '#2e2a2a', DX + 0.95, 1.77, FZ + 1.15);
    const cat0 = parts.length;
    { // a ginger cat sitting on the porch, watching the meadow (a shape of her own: she steps aside when the film has a cat with a route)
      const cx = DX - 0.78, cz = FZ + 0.82, y0 = 0.22, G = '#e39a52', W = '#fbefdc';
      ball(0.16, G, cx, y0 + 0.17, cz, 0.85, 1.1, 0.95); ball(0.1, W, cx, y0 + 0.16, cz + 0.085, 0.8, 1.15, 0.7); // body and bib
      ball(0.105, G, cx, y0 + 0.42, cz + 0.04, 1.05, 0.95, 0.95); ball(0.05, W, cx, y0 + 0.39, cz + 0.115, 1.1, 0.75, 0.7); // head and muzzle
      for (const sg of [-1, 1]) {
        parts.push(paint(new THREE.ConeGeometry(0.042, 0.085, 4), G).translate(cx + sg * 0.062, y0 + 0.535, cz + 0.03));
        ball(0.017, '#2e2630', cx + sg * 0.042, y0 + 0.44, cz + 0.132); ball(0.045, W, cx + sg * 0.06, y0 + 0.035, cz + 0.12, 0.8, 0.7, 1.2); // eyes and front paws
      }
      ball(0.012, '#f08fa0', cx, y0 + 0.405, cz + 0.152);
      parts.push(paint(new THREE.TorusGeometry(0.16, 0.028, 6, 14, Math.PI * 1.15), G).rotateX(Math.PI / 2).rotateY(2.5).translate(cx, y0 + 0.035, cz + 0.01)); // tail curled round her feet
    }
    const porchCat = parts.splice(cat0);
    // ---- the room inside: one warm, lamp-lit room, seen through the open door (and ready for scenes indoors).
    // It is drawn without the sun (its own light is painted in), so it glows the same at noon and at dusk.
    const room = [], F = 0.21, CEIL = 3.0, rb = (w, h, d, color, x, y, z) => box(w, h, d, color, x, y, z, room), rball = (r, color, x, y, z, sx = 1, sy = 1, sz = 1) => ball(r, color, x, y, z, sx, sy, sz, room);
    const rcyl = (r, h, color, x, y, z, r2 = r) => room.push(paint(new THREE.CylinderGeometry(r2, r, h, 14), color).translate(x, y, z));
    for (let i = 0; i < 12; i++) rb(0.5, 0.04, 4.56, shade('#b78655', 0.08), -2.75 + i * 0.5, F - 0.02, 0); // floorboards
    rb(1.0, 0.05, 0.62, '#a5764a', DX, F - 0.025, Z + 0.02); // the sill
    rb(5.96, 0.04, 4.56, '#8a6a4a', 0, CEIL, 0); for (const bx of [-1.8, 0, 1.8]) rb(0.14, 0.16, 4.5, '#6a4c33', bx, CEIL - 0.1, 0); // ceiling and beams
    const WALL = '#c79a68';
    rb(5.96, CEIL - F, 0.04, WALL, 0, (CEIL + F) / 2, -2.27); for (const sx of [-1, 1]) rb(0.04, CEIL - F, 4.56, WALL, sx * 2.97, (CEIL + F) / 2, 0); // back and side walls
    rb(1.57, CEIL - F, 0.04, WALL, -2.185, (CEIL + F) / 2, 2.27); rb(3.37, CEIL - F, 0.04, WALL, 1.285, (CEIL + F) / 2, 2.27); rb(1.0, 0.85, 0.04, WALL, DX, 2.575, 2.27); // front wall, round the doorway
    for (let i = 1; i < 8; i++) { const y = F + i * 0.35; rb(5.9, 0.014, 0.012, '#9c7448', 0, y, -2.245); for (const sx of [-1, 1]) rb(0.012, 0.014, 4.5, '#9c7448', sx * 2.945, y, 0); rb(3.3, 0.014, 0.012, '#9c7448', 1.285, y, 2.245); rb(1.5, 0.014, 0.012, '#9c7448', -2.185, y, 2.245); } // the lines between the logs
    const pane = (x, y, z, side) => { // a window from the inside: the evening outside, a cream frame, rose curtains
      const b = (a, bb, cc, color, dx, dy, list = room) => (side ? box(cc, bb, a, color, x, y + dy, z + dx, list) : box(a, bb, cc, color, x + dx, y + dy, z, list));
      b(0.95, 0.9, 0.03, '#ffe2b0', 0, 0, glow); b(1.1, 0.07, 0.05, CREAM, 0, 0.48); b(1.1, 0.07, 0.05, CREAM, 0, -0.48); b(0.04, 0.9, 0.05, CREAM, 0, 0); b(0.95, 0.04, 0.05, CREAM, 0, 0);
      for (const sg of [-1, 1]) { b(0.07, 0.96, 0.05, CREAM, sg * 0.51, 0); b(0.26, 1.05, 0.07, '#e7a3b3', sg * 0.6, -0.04); }
      b(1.5, 0.04, 0.08, '#6a4c33', 0, 0.56);
    };
    pane(1.35, 1.75, 2.235, false); pane(2.935, 1.75, 0, true); pane(-2.935, 1.75, 0.2, true); pane(0.4, 1.75, -2.235, false);
    for (const [r, col, h] of [[1.2, '#c9788a', 0.012], [0.92, '#f4e8d4', 0.018], [0.62, '#d98a9c', 0.024], [0.3, '#f4e8d4', 0.03]]) rcyl(r, h, col, -0.1, F + h / 2, 0.4); // a braided rug
    // the fireplace: a stone stack under the chimney, its hearth open to the room, a fire, a mantel with candles
    for (let i = 0; i < 9; i++) rb(1.0 - (i % 2) * 0.05, 0.33, 0.9 - ((i + 1) % 2) * 0.05, shade('#a39d96', 0.12), 1.9, F + 0.165 + i * 0.31, -1.1);
    rb(0.08, 0.72, 0.62, '#2a211d', 1.385, F + 0.42, -1.1); rb(0.55, 0.06, 1.3, '#8f8a84', 1.2, F + 0.03, -1.1);
    for (const [dz, hgt, col] of [[-0.13, 0.34, '#ff8a3c'], [0.02, 0.46, '#ffb347'], [0.15, 0.3, '#ff9a4a'], [0.05, 0.24, '#ffe08a']]) glow.push(paint(new THREE.ConeGeometry(0.1, hgt, 6), col).translate(1.33, F + 0.1 + hgt / 2, -1.1 + dz));
    for (const dz of [-0.16, 0.0, 0.16]) room.push(paint(new THREE.CylinderGeometry(0.045, 0.045, 0.3, 7), '#5a4034').rotateZ(Math.PI / 2).translate(1.3, F + 0.1, -1.1 + dz));
    rb(0.2, 0.07, 1.16, '#6a4c33', 1.33, 1.22, -1.1);
    for (const dz of [-0.42, 0.4]) { rb(0.045, 0.16, 0.045, CREAM, 1.31, 1.335, -1.1 + dz); ball(0.03, '#ffe08a', 1.31, 1.44, -1.1 + dz, 1, 1.5, 1, glow); }
    rb(0.03, 0.26, 0.34, CREAM, 1.36, 1.39, -1.08); rb(0.035, 0.2, 0.28, '#9cc3b4', 1.355, 1.39, -1.08); // a framed picture on the mantel
    for (let i = 0; i < 5; i++) room.push(paint(new THREE.CylinderGeometry(0.06, 0.06, 0.42, 7), shade('#7d5a3c', 0.12), '#d9bb8c').rotateX(Math.PI / 2).translate(1.2 + (i % 3) * 0.13 + (i > 2 ? 0.065 : 0), F + 0.06 + (i > 2 ? 0.11 : 0), -0.15));
    rball(0.3, '#e7a3b3', 0.75, F + 0.06, -0.75, 1, 0.28, 1); rball(0.24, '#f4e8d4', 0.75, F + 0.09, -0.75, 1, 0.22, 1); // the cat's cushion by the fire
    // an armchair turned to the fire, with a cushion and a blanket over its arm
    rb(0.72, 0.26, 0.72, '#7fb7a6', 0.1, F + 0.27, -1.45); rb(0.18, 0.78, 0.72, '#74ab9a', -0.2, F + 0.55, -1.45); for (const dz of [-0.36, 0.36]) rb(0.66, 0.2, 0.14, '#74ab9a', 0.13, F + 0.5, -1.45 + dz);
    rball(0.2, '#f6d9a8', 0.0, F + 0.56, -1.45, 0.6, 1, 1); rb(0.3, 0.3, 0.16, '#d98a9c', 0.2, F + 0.5, -1.08);
    // bookshelf on the back wall, facing the door
    rb(1.3, 1.9, 0.04, '#5e4430', -0.9, F + 0.95, -2.22); for (const sx of [-1, 1]) rb(0.05, 1.9, 0.28, '#6a4c33', -0.9 + sx * 0.65, F + 0.95, -2.1);
    for (let r = 0; r < 5; r++) {
      rb(1.3, 0.04, 0.28, '#6a4c33', -0.9, F + 0.04 + r * 0.46, -2.1);
      if (r === 4) break;
      for (let bx = -1.5; bx < -0.36;) { const w = 0.05 + rnd() * 0.06, h = 0.2 + rnd() * 0.14; if (rnd() < 0.86) rb(w, h, 0.19, pick(['#c9788a', '#7fb7a6', '#e9c46a', '#8f78d6', '#f4e8d4', '#d98a9c', '#6f8fb5', '#b5654a', '#9cc3b4']), bx + w / 2, F + 0.06 + r * 0.46 + h / 2, -2.08); bx += w + 0.008; }
    }
    rcyl(0.07, 0.12, '#d9cdb8', -0.5, F + 1.96, -2.1); for (let i = 0; i < 5; i++) rball(0.07, shade('#5d8a48', 0.14), -0.5 + (rnd() - 0.5) * 0.14, F + 2.08 + rnd() * 0.1, -2.1 + (rnd() - 0.5) * 0.1); // a plant on top
    // the bed along the wall: a quilt of pastel squares, two pillows
    rb(1.05, 0.3, 2.05, '#6a4c33', -2.38, F + 0.15, -0.95); rb(1.0, 0.16, 2.0, '#fbf3e6', -2.38, F + 0.38, -0.95); rb(1.05, 0.85, 0.07, '#6a4c33', -2.38, F + 0.5, -1.99);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 5; j++) rb(0.335, 0.035, 0.29, pick(['#f6c5d0', '#cfe3d6', '#f7e3b0', '#d9cbee', '#f4e8d4', '#e7a3b3', '#b9d6e8']), -2.715 + i * 0.335, F + 0.475, -1.35 + j * 0.29);
    for (const sx of [-0.24, 0.24]) rball(0.2, '#fffaf0', -2.38 + sx, F + 0.52, -1.72, 1, 0.42, 0.75);
    for (const [py, pz, col] of [[1.75, -1.3, '#9cc3b4'], [1.55, -0.75, '#f6c5d0'], [1.9, -0.6, '#e9c46a']]) { rb(0.03, 0.34, 0.28, CREAM, -2.94, py, pz); rb(0.035, 0.26, 0.2, col, -2.935, py, pz); } // pictures above it
    // a round table for two by the window: a teapot, two mugs, flowers
    rcyl(0.5, 0.05, '#a5764a', 1.75, F + 0.74, 1.35); rcyl(0.07, 0.72, '#6a4c33', 1.75, F + 0.36, 1.35); rcyl(0.24, 0.04, '#6a4c33', 1.75, F + 0.02, 1.35);
    for (const [sx, sz] of [[-0.78, 0.05], [0.62, 0.45]]) { rcyl(0.19, 0.05, '#e7a3b3', 1.75 + sx, F + 0.46, 1.35 + sz); rcyl(0.15, 0.44, '#6a4c33', 1.75 + sx, F + 0.22, 1.35 + sz, 0.17); }
    rball(0.085, '#f4e8d4', 1.7, F + 0.84, 1.3, 1.1, 0.9, 1.1); rcyl(0.045, 0.09, '#e7a3b3', 1.5, F + 0.81, 1.5); rcyl(0.045, 0.09, '#9cc3b4', 1.95, F + 0.81, 1.22);
    rcyl(0.05, 0.16, '#b9d6e8', 1.9, F + 0.85, 1.55); for (let i = 0; i < 5; i++) rball(0.05, pick(['#ff9bb8', '#ffc2d4', '#fff1f4', '#f77fa6']), 1.9 + (rnd() - 0.5) * 0.16, F + 1.0 + rnd() * 0.1, 1.55 + (rnd() - 0.5) * 0.16);
    // a hanging lamp over the rug, coats by the door, boots, a fern
    rb(0.015, 0.5, 0.015, '#2e2a2a', -0.1, CEIL - 0.27, 0.4); room.push(paint(new THREE.ConeGeometry(0.3, 0.22, 14, 1, true), '#f6d9a8').translate(-0.1, CEIL - 0.6, 0.4)); ball(0.085, '#ffe2a8', -0.1, CEIL - 0.68, 0.4, 1, 1, 1, glow);
    rb(0.9, 0.08, 0.04, '#6a4c33', -2.2, 1.75, 2.23); rb(0.34, 0.75, 0.12, '#d98a9c', -2.4, 1.33, 2.17); rb(0.3, 0.6, 0.1, '#7ad7c4', -2.0, 1.4, 2.18); rball(0.13, '#e9c46a', -2.2, 1.86, 2.17, 1.2, 0.5, 1);
    for (const bx of [-1.75, -1.6]) rb(0.1, 0.22, 0.2, '#6b4a3a', bx, F + 0.11, 2.05);
    rcyl(0.14, 0.22, '#c9788a', -2.6, F + 0.11, 1.75, 0.17); for (let i = 0; i < 9; i++) rball(0.1, shade('#4f8040', 0.14), -2.6 + (rnd() - 0.5) * 0.3, F + 0.36 + rnd() * 0.3, 1.75 + (rnd() - 0.5) * 0.3, 0.6, 1.3, 0.6);
    // windows: lit panes, cream frames, rose shutters, curtains, and a flower box
    const win = (x, y, z, side) => {
      const w = 0.95, h = 0.9, t = 0.07, out = Math.sign(side ? x : z);
      const b = (a, bb, cc, color, dx, dy, dz, list) => (side ? box(cc, bb, a, color, x + dz * out, y + dy, z + dx, list) : box(a, bb, cc, color, x + dx, y + dy, z + dz * out, list));
      b(w, h, 0.06, '#ffd58a', 0, 0, 0, glow);
      for (const sg of [-1, 1]) {
        b(w + 2 * t, t, 0.1, CREAM, 0, (sg * h) / 2, 0.01); b(t, h, 0.1, CREAM, (sg * w) / 2, 0, 0.01);
        b(0.2, h * 0.62, 0.03, '#fbe9ee', sg * (w / 2 - 0.13), h * 0.17, 0.04); // curtains drawn to the sides
        b(0.34, h + 0.1, 0.05, ROSE, sg * (w / 2 + 0.25), 0, 0.02); b(0.24, 0.03, 0.06, '#c97a8d', sg * (w / 2 + 0.25), 0.2, 0.03); b(0.24, 0.03, 0.06, '#c97a8d', sg * (w / 2 + 0.25), -0.2, 0.03);
      }
      b(0.04, h, 0.09, CREAM, 0, 0, 0.01); b(w, 0.04, 0.09, CREAM, 0, 0, 0.01);
      b(w + 0.16, 0.18, 0.24, '#6a4a30', 0, -h / 2 - 0.15, 0.15);
      for (let i = 0; i < 9; i++) {
        const f = (i / 8 - 0.5) * w, o = (0.1 + rnd() * 0.12) * out, fy = y - h / 2 + rnd() * 0.1;
        ball(0.07, shade('#4f8040', 0.12), side ? x + o : x + f, fy - 0.05, side ? z + f : z + o);
        ball(0.06, pick(['#ff7a9c', '#ffd166', '#ffb3c7', '#fff4f0', '#c9a0ff']), side ? x + o : x + f + 0.03, fy + 0.03, side ? z + f + 0.03 : z + o);
      }
    };
    win(1.35, 1.75, FZ + 0.02, false); win(X + R + 0.02, 1.75, 0, true); win(-X - R - 0.02, 1.75, 0.2, true); win(0.4, 1.75, -FZ - 0.02, false);
    // chimney of rounded stones
    for (let i = 0; i < 11; i++) box(0.86 - (i % 2) * 0.05, 0.34, 0.86 - ((i + 1) % 2) * 0.05, shade('#918b85', 0.12), 1.9, 2.6 + i * 0.32, -1.1);
    box(1.02, 0.14, 1.02, '#6f6a66', 1.9, 6.02, -1.1);
    // climbing roses: each wall is a flat sheet (u across, y up); a stem wanders up it, dropping leaves and blooms
    const WALLS = { f: [0, (u, y, o) => v.set(u, y, FZ + o)], r: [Math.PI / 2, (u, y, o) => v.set(X + R + o, y, -u)], b: [Math.PI, (u, y, o) => v.set(-u, y, -FZ - o)], l: [-Math.PI / 2, (u, y, o) => v.set(-X - R - o, y, u)] };
    const leafG = new THREE.SphereGeometry(1, 5, 3), BLOOM = ['#ff9bb8', '#ffc2d4', '#fff1f4', '#f77fa6', '#ffd9e3'];
    const leaf = (wall, u, y, big = 1) => {
      const [turn, at] = WALLS[wall];
      q.setFromEuler(e.set((rnd() - 0.5) * 0.9, turn + (rnd() - 0.5) * 0.7, rnd() * 6.28, 'YXZ'));
      const s = (0.085 + rnd() * 0.05) * big;
      m4.compose(at(u, y, 0.05 + rnd() * 0.07), q, sc.set(s, s * 1.3, s * 0.22));
      parts.push(paint(leafG.clone(), shade(rnd() < 0.2 ? '#7ba04e' : '#4c7a3a', 0.14)).applyMatrix4(m4));
    };
    const bloom = (wall, u, y) => {
      const at = WALLS[wall][1], r = 0.055 + rnd() * 0.035, p = at(u, y, 0.1 + rnd() * 0.05).clone();
      ball(r, pick(BLOOM), p.x, p.y, p.z, 1, 0.85, 1);
      const o = at(u, y, 0.1 + r + 0.03); ball(r * 0.4, '#ffd166', (o.x + p.x) / 2, p.y, (o.z + p.z) / 2);
    };
    const vine = (wall, u0, top, lo, hi, then) => { // climb between lo and hi, then (optionally) creep sideways or into the gable
      const pts = [], at = WALLS[wall][1];
      let u = u0, y = 0.05;
      const step = (du, dy, a, b) => {
        pts.push(at(u, y, 0.04).clone());
        for (let k = 0; k < 3; k++) leaf(wall, u + (rnd() - 0.5) * 0.42, y + (rnd() - 0.5) * 0.3);
        if (rnd() < 0.34) bloom(wall, u + (rnd() - 0.5) * 0.36, y + (rnd() - 0.5) * 0.24);
        u = Math.min(b, Math.max(a, u + du + (rnd() - 0.5) * 0.26)); y += dy;
      };
      while (y < top) step(0, 0.15 + rnd() * 0.07, lo, hi);
      if (then === 'gable') while (y < TOP + RISE - 0.45) { const half = Z * (1 - (y - TOP) / RISE) - 0.25; step(-u * 0.12, 0.13 + rnd() * 0.06, -half, half); }
      else if (then) for (let k = 0; k < 20; k++) { y = top + (rnd() - 0.5) * 0.12; step(then * 0.17, 0, -3, 3); }
      parts.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.02, 5), '#5a4a2e'));
    };
    vine('f', 2.75, TOP - 0.28, 2.42, 3.05, -1); vine('f', -2.7, 2.1, -3.0, -2.25);
    vine('r', -1.75, TOP - 0.1, -2.3, -1.05, 'gable'); vine('l', -1.7, TOP - 0.1, -2.3, -0.9, 'gable'); vine('b', 2.4, TOP - 0.3, 1.9, 3.0, -1);
    for (let i = 0; i < 26; i++) { // one more winds up the right-hand porch post
      const a = i * 0.75, y = 0.3 + i * 0.075, px = DX + 1.1 + Math.cos(a) * 0.12, pz = FZ + 1.2 + Math.sin(a) * 0.12, s = 0.07 + rnd() * 0.03;
      q.setFromEuler(e.set(rnd() * 3, rnd() * 3, rnd() * 3)); m4.compose(v.set(px, y, pz), q, sc.set(s, s * 1.3, s * 0.25));
      parts.push(paint(leafG.clone(), shade('#4c7a3a', 0.14)).applyMatrix4(m4));
      if (i % 5 === 2) ball(0.06, pick(BLOOM), px + Math.cos(a) * 0.05, y, pz + Math.sin(a) * 0.05);
    }
    // a bed of lavender and daisies along the front, and a few tufts round the back
    for (let i = 0; i < 16; i++) {
      const fx = 0.5 + rnd() * 2.6, fz = FZ + 0.35 + rnd() * 0.5, tall = 0.28 + rnd() * 0.22;
      ball(0.16, shade('#5d8a48', 0.14), fx, 0.1, fz, 1, 0.8, 1);
      parts.push(paint(new THREE.ConeGeometry(0.05, tall, 5), pick(['#a98be0', '#8f78d6', '#c9a0ff', '#fff4f0', '#ffb3c7'])).translate(fx + (rnd() - 0.5) * 0.1, 0.16 + tall / 2, fz + (rnd() - 0.5) * 0.1));
    }
    // fairy lights hung in three swags under the front eave
    const a = Math.atan2(RISE, Z), run = Z + 0.75, len = run / Math.cos(a), eave = TOP + RISE + 0.4 - Math.tan(a) * run - 0.16;
    for (let i = 0; i <= 27; i++) { const f = i / 27, sag = Math.sin(((f * 3) % 1) * Math.PI) * 0.17; ball(0.045, '#ffe2a8', -X - 0.5 + f * (X * 2 + 1), eave - sag, run - 0.06, 1, 1, 1, glow); }
    // roof: two slabs of weathered wooden shingles with moss, and boards closing the gable ends
    const slabs = [];
    for (const sg of [1, -1]) {
      slabs.push(new THREE.BoxGeometry(X * 2 + 1.3, 0.14, len).rotateX(sg * a).translate(0, TOP + RISE + 0.4 - (Math.tan(a) * run) / 2, (sg * run) / 2));
      for (const ex of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(0.07, 0.24, len + 0.06), '#f0e2cc').rotateX(sg * a).translate(ex * (X + 0.66), TOP + RISE + 0.36 - (Math.tan(a) * run) / 2, (sg * run) / 2));
    }
    const canvas = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return [cv, cv.getContext('2d')]; };
    const texture = (cv, rx, ry) => { const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const [rc, x] = canvas(256, 256);
    x.fillStyle = '#3a2e2a'; x.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 8; r++) for (let k = -1; k < 9; k++) { // rows of shingles, each row shifted half a shingle
      x.fillStyle = `hsl(${18 + rnd() * 14}, ${14 + rnd() * 12}%, ${24 + rnd() * 13}%)`;
      x.beginPath(); x.roundRect(k * 32 + (r % 2) * 16 + 1, r * 32 + 2, 30, 31, [0, 0, 9, 9]); x.fill();
      x.fillStyle = 'rgba(0,0,0,.28)'; x.fillRect(k * 32 + (r % 2) * 16, r * 32, 32, 3);
    }
    for (let i = 0; i < 46; i++) { // moss
      x.fillStyle = `hsla(${88 + rnd() * 26}, ${32 + rnd() * 18}%, ${30 + rnd() * 12}%, ${0.25 + rnd() * 0.4})`;
      const mx = rnd() * 256, my = rnd() * 256, mr = 4 + rnd() * 13;
      for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) { x.beginPath(); x.ellipse(mx + dx, my + dy, mr, mr * (0.4 + rnd() * 0.5), rnd() * 3, 0, 7); x.fill(); }
    }
    const [gc, g2] = canvas(128, 256); // wood grain: fine streaks along the log, a few knots
    g2.fillStyle = '#e6e0d8'; g2.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 150; i++) { g2.strokeStyle = rnd() < 0.6 ? `rgba(40,24,10,${0.05 + rnd() * 0.16})` : `rgba(255,246,230,${0.06 + rnd() * 0.14})`; g2.lineWidth = 0.6 + rnd() * 1.6; const gx = rnd() * 128; g2.beginPath(); g2.moveTo(gx, 0); g2.bezierCurveTo(gx + (rnd() - 0.5) * 7, 85, gx + (rnd() - 0.5) * 7, 170, gx, 256); g2.stroke(); }
    for (let i = 0; i < 4; i++) { g2.fillStyle = 'rgba(45,26,12,.4)'; g2.beginPath(); g2.ellipse(rnd() * 128, rnd() * 256, 2.5, 6, 0, 0, 7); g2.fill(); }
    const [pc, p2] = canvas(128, 128), grad = p2.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,.9)'); grad.addColorStop(0.5, 'rgba(255,255,255,.3)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    p2.fillStyle = grad; p2.fillRect(0, 0, 128, 128);
    poolMat.map = new THREE.CanvasTexture(pc);
    const pool = mergeGeometries([new THREE.PlaneGeometry(6.5, 5).rotateX(-Math.PI / 2).translate(0.3, 0.06, FZ + 1.9), new THREE.PlaneGeometry(3.5, 3.5).rotateX(-Math.PI / 2).translate(X + 1.6, 0.06, 0), new THREE.PlaneGeometry(3.5, 3.5).rotateX(-Math.PI / 2).translate(-X - 1.6, 0.06, 0.2),
      // and soft halos hanging in the air in front of each window and the lantern
      new THREE.PlaneGeometry(2.6, 2.4).translate(1.35, 1.75, FZ + 0.3), new THREE.PlaneGeometry(2.6, 2.4).rotateY(Math.PI).translate(0.4, 1.75, -FZ - 0.3),
      new THREE.PlaneGeometry(2.6, 2.4).rotateY(Math.PI / 2).translate(X + R + 0.3, 1.75, 0), new THREE.PlaneGeometry(2.6, 2.4).rotateY(-Math.PI / 2).translate(-X - R - 0.3, 1.75, 0.2),
      new THREE.PlaneGeometry(1.5, 1.5).translate(DX + 0.95, 1.88, FZ + 1.3)]);
    cabinLight();
    cabinParts = [
      [mergeGeometries(parts), Object.assign(woodMat, { map: texture(gc, 1, 2) }), true],
      [mergeGeometries(slabs), new THREE.MeshStandardMaterial({ map: texture(rc, 5, 2.5), roughness: 0.95 }), true],
      [mergeGeometries(glow), glowMat, false],
      [pool, poolMat, false],
    ];
    const roomG = mergeGeometries(room), rc2 = roomG.attributes.color, rn = roomG.attributes.normal; // paint the lamp's light and shade into the room
    for (let i = 0; i < rc2.count; i++) { const k = 0.66 + 0.34 * Math.max(0, rn.getX(i) * 0.36 + rn.getY(i) * 0.86 + rn.getZ(i) * 0.36) + 0.1 * Math.abs(rn.getX(i)); rc2.setXYZ(i, rc2.getX(i) * k, rc2.getY(i) * k, rc2.getZ(i) * k); }
    cabinParts.push([roomG, roomMat, false]);
    cabinParts.cat = mergeGeometries(porchCat);
    cabinParts.door = mergeGeometries(door).translate(-(DX - 0.475), 0, -(FZ + 0.05)); cabinParts.hinge = [DX - 0.475, FZ + 0.05]; cabinParts.doorway = [DX, FZ];
    return cabinParts;
  }
  // a thing's shape is rebuilt when this changes (a person's clothes are only re-tinted, see sync)
  const sigOf = (th) => th.kind + '|' + (th.kind === 'person' ? JSON.stringify(lookOf(th)) : th.kind === 'tree' ? (th.style || '') + (th.variant ?? '') : th.kind === 'car' ? JSON.stringify([th.color, th.open, th.rider, th.cat]) : th.color) + '|' + (th.kind === 'model' ? models.has(th.model) + (th.look || '') + (th.look !== 'film' && th.shapes ? th.shapes.rev : '') : '');

  function buildThing(th) {
    const g = new THREE.Group();
    const add = (geometry, material, y, ry = 0) => { const m = new THREE.Mesh(geometry, material); m.position.y = y; m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; g.add(m); return m; };
    const put = (geometry, material, x, y, z, sx = 1, sy = sx, sz = sx) => { const m = add(geometry, material, y); m.position.x = x; m.position.z = z; m.scale.set(sx, sy, sz); return m; };
    if (th.kind === 'tree') { const style = th.style === 'round' ? 'round' : 'pine', v = Number.isFinite(th.variant) ? th.variant : [...th.id].reduce((n, ch) => n + ch.charCodeAt(0), 0); add(treeGeometry(style, style === 'round' ? '#5d9a4c' : '#4a7a50', v % VARIANTS, true), treeMaterials(style, true), 0); }
    else if (th.kind === 'model') { // an imported file, or a coral outline of its size until the file has loaded
      const m = models.get(th.model), d = th.dims || KINDS.model;
      g.userData.model = th.model; g.userData.built = (th.look === 'dressed' ? 'dressed' : 'plain') + (th.shapes ? th.shapes.rev : '');
      if (m) g.add((th.look === 'simple' || th.look === 'dressed') && isPlace(th) ? simpleOf(m, th, th.look === 'dressed') : m.holder.clone(true)); else add(new THREE.BoxGeometry(d.r * 2, d.h, d.r * 2), outline, d.h / 2).castShadow = false;
    } else if (th.kind === 'block') {
      const C = cabin(), hinge = new THREE.Group(), leaf = new THREE.Mesh(C.door, woodMat);
      for (const [geometry, material, solid] of C) { const m = add(geometry, material, 0); m.castShadow = m.receiveShadow = solid; }
      hinge.position.set(C.hinge[0], 0, C.hinge[1]); leaf.castShadow = true; hinge.add(leaf); g.add(hinge);
      g.userData.door = hinge; g.userData.doorway = C.doorway;
      const lamp = new THREE.PointLight(0xffc48a, 7, 6, 1.6); lamp.position.set(-0.1, 2.2, 0.4); lamp.layers.enableAll(); g.add(lamp); // the one real light: the room's lamp, so people indoors (and on the porch) are lit by it. No shadows.
      g.userData.porchCat = new THREE.Mesh(C.cat, woodMat); g.userData.porchCat.castShadow = true; g.add(g.userData.porchCat);
    }
    else if (th.kind === 'car') {
      // A small rounded car; `open` takes the roof off. `rider` (a person's look) drives it, and `cat` rides beside them.
      const paint = skin(th.color), body = new THREE.Group(); g.add(body);
      const on = (geometry, material, x, y, z, sx = 1, sy = sx, sz = sx) => { const m = put(geometry, material, x, y, z, sx, sy, sz); body.add(m); return m; };
      on(geo.carBody, paint, 0, 0, 0); on(geo.carTrim, mat.cream, 0, 0, 0); on(geo.box, mat.dark, 0, 0.36, 0, 1.5, 0.2, 3.3);
      for (const sd of [-1, 1]) {
        on(geo.ball, mat.cream, sd * 0.55, 0.74, -2.06, 0.19, 0.19, 0.1); on(geo.ball, mat.lamp, sd * 0.55, 0.74, -2.12, 0.145, 0.145, 0.08); // headlamps
        on(geo.ball, mat.brake, sd * 0.55, 0.72, 2.09, 0.11, 0.11, 0.08); on(geo.ball, paint, sd * 0.98, 1.0, -0.5, 0.11, 0.08, 0.06); // tail lamps, mirrors
      }
      if (th.open) {
        on(geo.box, mat.seat, 0, 0.93, 0.3, 1.32, 0.05, 1.5); on(geo.box, mat.seat, 0, 1.02, 1.02, 1.3, 0.36, 0.16); // the open cockpit and its seat back
        const w = on(geo.box, mat.screen, 0, 1.17, -0.56, 1.36, 0.42, 0.03); w.rotation.x = 0.45; on(geo.box, mat.cream, 0, 1.37, -0.46, 1.42, 0.035, 0.05);
      } else { on(geo.carTop, mat.glass, 0, 0, 0); on(geo.carRoof, paint, 0, 0, 0); }
      if (th.rider) {
        const who = buildThing({ ...th.rider, kind: 'person', id: th.id + 'r' }), R = who.userData.rig; who.userData = {}; who.position.set(-0.34, 0.12, 0.42); who.scale.setScalar(0.9);
        for (const l of R.legs) l.visible = false;
        for (const a of R.arms) a.rotation.x = 0.8; for (const a of R.fores) a.rotation.x = 0.5;
        body.add(who); g.userData.rider = R;
      }
      if (th.cat) { const c = buildThing({ kind: 'cat', id: th.id + 'c' }), C = c.userData.cat; c.userData = {}; C.trot.visible = false; c.position.set(0.36, 0.93, 0.3); c.scale.setScalar(1.25); body.add(c); g.userData.catHead = C.head; }
      g.userData.car = { body, wheels: [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, z]) => { const w = put(geo.wheel, mat.dark, x * 0.84, 0.34, z * 1.32), hub = new THREE.Mesh(geo.hub, mat.cream); w.add(hub); return w; }) };
    } else if (th.kind === 'cat') { // a ginger cat with two poses, sitting and trotting (see placeThings); she faces -z
      const bit = (parent, geometry, material, x, y, z, sx = 1, sy = sx, sz = sx) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; parent.add(m); return m; };
      const grp = (parent, x, y, z) => { const q = new THREE.Group(); q.position.set(x, y, z); parent.add(q); return q; };
      const sit = grp(g, 0, 0, 0), trot = grp(g, 0, 0, 0), head = grp(g, 0, 0.42, -0.04);
      bit(sit, geo.ball, mat.cat, 0, 0.17, 0, 0.136, 0.176, 0.152); bit(sit, geo.ball, mat.cream, 0, 0.16, -0.085, 0.08, 0.115, 0.07); // body and bib
      const paws = [-1, 1].map((sd) => bit(sit, geo.ball, mat.cream, sd * 0.06, 0.035, -0.12, 0.036, 0.032, 0.054));
      const curl = grp(sit, 0, 0.035, 0); bit(curl, geo.catCurl, mat.cat, 0, 0, 0); // tail curled round her feet
      bit(head, geo.ball, mat.cat, 0, 0, 0, 0.11, 0.1, 0.1); bit(head, geo.ball, mat.cream, 0, -0.03, -0.075, 0.055, 0.038, 0.035);
      const ears = [-1, 1].map((sd) => bit(head, geo.catEar, mat.cat, sd * 0.062, 0.115, 0.01));
      for (const sd of [-1, 1]) { bit(head, geo.ball, mat.dark, sd * 0.042, 0.02, -0.092, 0.017); bit(head, geo.ball, mat.glint, sd * 0.046, 0.027, -0.106, 0.005).castShadow = false; }
      bit(head, geo.ball, mat.lip, 0, -0.015, -0.112, 0.012);
      const trunk = bit(trot, geo.ball, mat.cat, 0, 0.25, 0.02, 0.105, 0.1, 0.23); bit(trot, geo.ball, mat.cream, 0, 0.215, -0.1, 0.07, 0.06, 0.1);
      const legs = [[-1, -0.13], [1, -0.13], [-1, 0.16], [1, 0.16]].map(([sd, z]) => { const q = grp(trot, sd * 0.055, 0.2, z); bit(q, geo.catLeg, mat.cat, 0, 0, 0); bit(q, geo.ball, mat.cream, 0, -0.185, -0.012, 0.032, 0.024, 0.042); return q; });
      const tail = grp(trot, 0, 0.3, 0.22); bit(tail, geo.catTail, mat.cat, 0, 0, 0); bit(tail, geo.ball, mat.cream, 0, 0.3, 0, 0.03);
      g.userData.cat = { sit, trot, head, paws, curl, ears, legs, tail, trunk, ph: (th.id.charCodeAt(0) || 0) * 0.7 };
    } else if (th.kind === 'bird') {
      put(geo.ball, mat.feather, 0, 0.12, 0, 0.1, 0.09, 0.3); put(geo.ball, mat.pale, 0, 0.14, -0.3, 0.07);
      g.userData.flap = put(geo.wingB, mat.feather, 0, 0.14, 0);
    } else if (th.kind === 'bee') { // a round, fuzzy bumblebee with a face: she bobs and her wings beat (see placeThings)
      const body = new THREE.Group(); g.add(body);
      const bit = (geometry, material, x, y, z, sx = 1, sy = sx, sz = sx, shadow = true) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = shadow; body.add(m); return m; };
      bit(geo.ball, mat.fuzz, 0, 0.13, 0.075, 0.108, 0.102, 0.118); // a plump golden body
      bit(geo.stripeA, mat.dark, 0, 0.13, 0.075, 0.1095, 0.1035, 0.1195); bit(geo.stripeB, mat.dark, 0, 0.13, 0.075, 0.1095, 0.1035, 0.1195); // two dark stripes, wrapped round her like bands of fur
      bit(geo.ball, mat.pale, 0, 0.122, 0.178, 0.05, 0.048, 0.04); // a pale tail
      bit(geo.ball, mat.fuzz, 0, 0.152, -0.065, 0.088); // head
      for (const sd of [1, -1]) {
        bit(geo.ball, mat.shine, sd * 0.036, 0.166, -0.138, 0.023, 0.027, 0.018, false); bit(geo.ball, mat.glint, sd * 0.042, 0.176, -0.153, 0.0075, 0.0075, 0.005, false); // big bright eyes
        const ch = bit(geo.cheekBig, mat.blush, 0, 0.152, -0.065, 0.088, 0.088, 0.088, false); ch.rotation.order = 'YXZ'; ch.rotation.set(-0.2, -sd * 0.78, 0); // rosy cheeks, painted on
        const f = bit(geo.feeler, mat.dark, sd * 0.03, 0.262, -0.092, 1, 1, 1, false); f.rotation.set(-0.45, 0, -sd * 0.3); bit(geo.ball, mat.dark, sd * 0.041, 0.296, -0.109, 0.011, 0.011, 0.011, false); // antennae
        bit(geo.ball, mat.dark, sd * 0.05, 0.045, 0.02, 0.012, 0.03, 0.012, false); bit(geo.ball, mat.dark, sd * 0.045, 0.05, 0.1, 0.012, 0.028, 0.012, false); // little dangling feet
      }
      bit(geo.grin, mat.dark, 0, 0.152, -0.065, 0.088, 0.088, 0.088, false).rotation.x = -0.1; // and a smile
      g.userData.body = body;
      g.userData.wings = [1, -1].map((sd) => { // each wing hangs from a hinge on her back, so it can beat
        const hinge = new THREE.Group(), w = new THREE.Mesh(geo.disc, mat.wing);
        hinge.position.set(sd * 0.035, 0.225, 0.02); w.rotation.set(-Math.PI / 2, 0, sd * 0.35); w.position.set(sd * 0.1, 0, 0.02); w.scale.set(0.115, 0.06, 1);
        hinge.add(w); body.add(hinge);
        return hinge;
      });
    } else { // a small figure: clothes in the chosen color; build, hair, skin, and glasses from the person's look
      const L = lookOf(th), woman = L.figure !== 'man', tone = skin(L.skin), hair = skin(L.hairColor), shirt = skin(th.color), dark = skin(woman ? '#4a3a4e' : '#3b3644');
      // The figure is jointed so it can move: `fig` bounces, `top` (everything above the hips) leans and twists,
      // `head` turns and nods, and each arm and leg swings from its own pivot. placeThings does the moving.
      const fig = new THREE.Group(), top = new THREE.Group(), head = new THREE.Group(), HIP = 0.82, NECK = 1.42;
      g.add(fig); fig.add(top); top.add(head); top.position.y = HIP; head.position.y = NECK - HIP;
      const part = (parent, base, geometry, material, x, y, z, shadow = true) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y - base, z); m.castShadow = shadow; m.receiveShadow = shadow; parent.add(m); return m; };
      const limb = (parent, base, geometry, material, x, y, drop, lean) => {
        const pivot = new THREE.Group(), m = new THREE.Mesh(geometry, material);
        pivot.position.set(x, y - base, 0); pivot.rotation.z = lean; m.position.y = -drop; m.castShadow = true; m.receiveShadow = true;
        pivot.add(m); parent.add(pivot);
        return pivot;
      };
      const torso = woman ? part(top, HIP, geo.dress, shirt, 0, 0, 0) : part(top, HIP, geo.torso, shirt, 0, 1.1, 0);
      part(head, NECK, geo.head, tone, 0, 1.55, 0);
      for (const ex of [-0.075, 0.075]) { part(head, NECK, geo.eye, mat.shine, ex, 1.56, -0.183, false); part(head, NECK, geo.ball, mat.glint, ex + 0.009, 1.57, -0.2035, false).scale.setScalar(0.0062); }
      const grin = part(head, NECK, geo.grin, mat.lip, 0, 1.55, 0, false); grin.scale.setScalar(0.2); grin.rotation.x = -0.3; // a small smile, drawn on the face
      const legs = [-1, 1].map((sx) => limb(fig, 0, woman ? geo.legSlim : geo.leg, dark, sx * (woman ? 0.085 : 0.105), HIP, 0.19, 0));
      const arms = [-1, 1].map((sx) => limb(top, HIP, woman ? geo.armSlim : geo.arm, shirt, sx * (woman ? 0.215 : 0.255), woman ? 1.34 : 1.33, 0.115, sx * (woman ? 0.2 : 0.16)));
      // the lower half of each limb hangs from the upper, and a foot from each shin
      const half = (upper, geometry, material, at, drop) => { const pivot = new THREE.Group(), m = new THREE.Mesh(geometry, material); pivot.position.y = -at; m.position.y = -drop; m.castShadow = m.receiveShadow = true; pivot.add(m); upper.add(pivot); return pivot; };
      const fores = arms.map((a) => half(a, woman ? geo.armSlim : geo.arm, shirt, 0.25, 0.12)), shins = legs.map((l) => half(l, woman ? geo.legSlim : geo.leg, dark, 0.38, 0.19));
      for (const a of fores) { const h = new THREE.Mesh(geo.hand, tone); h.position.y = -0.27; h.scale.setScalar(woman ? 0.85 : 1); a.add(h); }
      const feet = shins.map((l) => { const p = new THREE.Group(), sh = new THREE.Mesh(geo.shoe, skin(woman ? '#8a5a44' : '#2e2a2a')); p.position.y = -0.38; sh.position.z = -0.04; sh.castShadow = true; p.add(sh); l.add(p); return p; });
      if (woman) for (const sd of [-1, 1]) { const ch = part(head, NECK, geo.cheek, mat.blush, 0, 1.55, 0, false); ch.scale.setScalar(0.2); ch.rotation.order = 'YXZ'; ch.rotation.set(-0.26, -sd * 0.65, 0); }
      // hair: sculpted in hair.js, in the person's hair color; ribbons and flowers match their clothes
      const H = hairGeometry(L.hair), trims = H.trim ? [part(head, NECK, H.trim, shirt, 0, 1.55, 0)] : [];
      part(head, NECK, H.hair, hairMat(L.hairColor), 0, 1.55, 0);
      const loose = H.loose ? part(head, NECK, H.loose, hairMat(L.hairColor), 0, 1.55, 0) : null; // loose strands swing about the middle of the head
      if (L.glasses && L.frames === 'black') { // big round black frames: clear lenses with a glint, and arms that tuck into the hair
        for (const sd of [-1, 1]) {
          part(head, NECK, geo.rimBold, mat.frame, sd * 0.08, 1.556, -0.205, false); part(head, NECK, geo.disc, mat.lensClear, sd * 0.08, 1.556, -0.204, false).scale.set(0.06, 0.06, 1);
          const gl = part(head, NECK, geo.box, mat.glint, sd * 0.08 - 0.022, 1.58, -0.2085, false); gl.scale.set(0.007, 0.03, 0.002); gl.rotation.z = -0.6;
          const arm = part(head, NECK, geo.box, mat.frame, sd * 0.158, 1.562, -0.12, false); arm.scale.set(0.01, 0.012, 0.19); arm.rotation.y = sd * 0.22;
        }
        part(head, NECK, geo.box, mat.frame, 0, 1.57, -0.207, false).scale.set(0.04, 0.012, 0.01);
      } else if (L.glasses) { // round glasses
        for (const ex of [-0.075, 0.075]) part(head, NECK, geo.rim, mat.rim, ex, 1.56, -0.205, false);
        part(head, NECK, geo.bridge, mat.rim, 0, 1.565, -0.205, false);
      }
      if (woman && L.outfit !== 'dress') { // small things worn over the dress
        const wear = (geometry, material, x, y, z, sx, sy, sz) => { const m = part(top, HIP, geometry, material, x, y, z); m.scale.set(sx, sy, sz); return m; };
        if (L.outfit === 'collar') { // a round cream collar, three buttons, a belt, and a cream hem
          wear(geo.collarRound, mat.cream, 0, 0, 0, 1, 1, 1);
          for (const [y, z] of [[1.31, -0.139], [1.25, -0.142], [1.19, -0.134]]) wear(geo.ball, mat.cream, 0, y, z, 0.013, 0.013, 0.008);
          wear(geo.hoop, mat.frame, 0, 1.12, 0, 0.146, 0.22, 0.12); wear(geo.hoop, mat.cream, 0, 0.722, 0, 0.262, 0.22, 0.215);
        } else if (L.outfit === 'scarf') { // a chunky scarf wound round the neck, one end hanging down the front
          wear(geo.wrap, mat.scarf, 0, 1.366, 0, 1, 1, 1).rotation.z = 0.06;
          const end = wear(geo.ball, mat.scarf, 0.075, 1.285, -0.137, 0.046, 0.085, 0.016); end.rotation.set(-0.1, 0, -0.08); // the loose end lies flat against the dress
        } else if (L.outfit === 'coat') { // a smart belted coat: dark velvet lapels, two rows of gold buttons, pearls at the neck and ears
          for (const sd of [-1, 1]) {
            for (const [y, z] of [[1.235, -0.143], [1.175, -0.134]]) wear(geo.ball, mat.gold, sd * 0.045, y, z, 0.014, 0.014, 0.008);
            const ear = part(head, NECK, geo.ball, mat.pearl, sd * 0.199, 1.5, -0.02, false); ear.scale.setScalar(0.017);
          }
          wear(geo.collarOpen, mat.frame, 0, 0, 0, 1, 1, 1); // a dark velvet collar, open at the throat
          for (let i = -3; i <= 3; i++) { const a = i * 0.17; wear(geo.ball, mat.pearl, Math.sin(a) * 0.142, 1.352 - Math.cos(a * 2.2) * 0.012, -Math.cos(a) * 0.142 * 0.82 - 0.006, 0.0105, 0.0105, 0.0105); } // a string of pearls in the opening
          wear(geo.hoop, mat.frame, 0, 1.12, 0, 0.147, 0.34, 0.121); wear(geo.box, mat.gold, 0, 1.12, -0.123, 0.04, 0.034, 0.008); // belt and buckle
          wear(geo.hoop, mat.frame, 0, 0.722, 0, 0.262, 0.22, 0.215); // a dark hem
        } else { // a denim pinafore: bib, straps, a pocket, and a waistband over the dress
          wear(geo.box, mat.denim, 0, 1.255, -0.137, 0.17, 0.17, 0.02).rotation.x = -0.06;
          for (const sd of [-1, 1]) { const st = wear(geo.box, mat.denim, sd * 0.075, 1.375, -0.075, 0.03, 0.02, 0.17); st.rotation.x = 0.75; wear(geo.ball, mat.cream, sd * 0.07, 1.325, -0.146, 0.013, 0.013, 0.008); }
          wear(geo.box, mat.cream, 0, 1.235, -0.15, 0.075, 0.06, 0.006);
          wear(geo.hoop, mat.denim, 0, 1.12, 0, 0.15, 0.32, 0.124);
        }
      }
      g.userData.tint = [torso, arms[0].children[0], arms[1].children[0], fores[0].children[0], fores[1].children[0], ...trims];
      let ph = 0; for (const ch of String(th.id)) ph = (ph * 31 + ch.charCodeAt(0)) % 628; // so two people never sway in step
      g.userData.rig = { fig, top, head, legs, shins, feet, arms, fores, loose, lx: 0, lz: 0,
        ph: ph / 100, lean: [arms[0].rotation.z, arms[1].rotation.z] };
    }
    g.userData.thingId = th.id; g.userData.kind = th.kind; g.userData.sig = sigOf(th);
    return g;
  }
  // Stand everything where it is at time t (walkers move), on the ground.
  let lastThings = [], nowT = 0;
  const stride = newPose();
  // Put everything where it is at time t, and give the living things their small movements. All of it is worked
  // out from t alone (nothing is remembered between frames), so scrubbing backwards looks the same as playing.
  const ease = (v) => v * v * (3 - 2 * v);
  // Loose strands of hair: the swing from walking (worked out in placeThings) plus, when the wind is on, a flutter.
  const breeze = (g) => {
    const R = g.userData.rig;
    if (!R || !R.loose) return;
    const w = wind.time.value, a = windOn ? 1 : 0, ph = R.ph;
    R.loose.rotation.set(R.lx + a * (0.05 * Math.sin(w * 1.9 + ph) + 0.03 * Math.sin(w * 4.3 + ph * 2) + 0.03), 0, R.lz + a * (0.06 * Math.sin(w * 1.3 + ph * 2) + 0.025 * Math.sin(w * 3.7 + ph)));
  };
  // The dust a car throws up in the desert. Worked out from the time alone, like every pose: puff k was left behind at
  // a moment in the past, and stays there, growing and thinning. The puffs' materials are shared by all cars.
  const PUFFS = 22, PUFF_EVERY = 0.075, puffMats = [];
  function dust(th, ud, t) {
    if (!ud.dust) {
      if (!puffMats.length) for (let k = 0; k < PUFFS; k++) puffMats.push(new THREE.SpriteMaterial({ map: puffPicture(), color: 0xd9a878, transparent: true, depthWrite: false, opacity: 0 }));
      ud.dust = puffMats.map((m) => { const q = new THREE.Sprite(m); q.raycast = () => {}; q.visible = false; dustGroup.add(q); return q; });
    }
    const now = Math.floor(t / PUFF_EVERY), life = PUFFS * PUFF_EVERY;
    for (let k = 0; k < PUFFS; k++) {
      const n = now - k, at = n * PUFF_EVERY, age = t - at, q = ud.dust[k], p = thingAt(th, at);
      q.visible = at > 0 && p.moving && p.speed > 3;
      puffMats[k].opacity = 0.8 * Math.min(1, age / 0.12) * (1 - age / life) * (1 - 0.6 * night);
      if (!q.visible) continue;
      const h = (p.heading ?? 0) * DEG, side = (n % 2 ? 0.8 : -0.8) + 0.5 * Math.sin(n * 12.9), x = p.x - Math.sin(h) * 1.9 + Math.cos(h) * side, z = p.z + Math.cos(h) * 1.9 + Math.sin(h) * side, r = 0.6 + age * 1.9 + 0.25 * Math.sin(n * 7.7);
      q.position.set(x, groundAt(x, z) + 0.15 + r * 0.32, z); q.scale.set(r, r * 0.8, 1);
    }
  }
  const hush = (ud) => { if (ud.dust) for (const q of ud.dust) q.visible = false; };
  function placeThings(t, remember = true) {
    if (remember) nowT = t;
    let moved = false;
    for (const th of lastThings) {
      const g = thingMeshes.get(th.id);
      if (!g) continue;
      const ud = g.userData, p = ud.at = thingAt(th, t);
      if (dragging && gizmo.object === g) continue;
      const s = sizeAt(th, t);
      let y = groundAt(p.x, p.z) + p.y;
      // movers face the way they are going; a model's own "front" is unknown, so its Turn is added on top
      let ry = -(th.kind === 'model' ? (p.heading || 0) + (th.turn || 0) : p.heading ?? (th.turn || 0)) * DEG;
      if (ud.wings && !p.moving) { // a hovering bee turns to look at someone: whoever is beside her, or anyone on their way to her
        let a = null, da = 8, b = null, db = 30;
        for (const o of lastThings) {
          if (o.kind !== 'person') continue;
          const q = thingAt(o, t), d = Math.hypot(q.x - p.x, q.z - p.z);
          if (d < da) { da = d; a = q; }
          if (q.moving && d < db) { db = d; b = q; }
        }
        if (a || b) {
          const to = (q) => Math.atan2(q.x - p.x, -(q.z - p.z)), turn = (from, goal, w) => from + (((goal - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * w;
          let h = a ? to(a) : to(b);
          if (a && b) h = turn(h, to(b), ease(Math.min(1, (30 - db) / 6)));
          ry = -turn(-ry, h, Math.min(ease(Math.min(1, p.still / 1.2)), ease(Math.min(1, p.until / 1.0))));
        }
      }
      if (ud.wings) { // a bumblebee: wings a blur, a lazy bob, and roll, nose down when she is going somewhere
        const beat = Math.sin(t * 61), go = p.moving ? Math.min(1, p.speed / 4) : 0, b = ud.body;
        ud.wings[0].rotation.z = 0.2 + 0.6 * beat; ud.wings[1].rotation.z = -0.2 - 0.6 * beat;
        b.position.y = 0.045 * Math.sin(t * 2.3) + 0.018 * Math.sin(t * 5.3); b.rotation.z = 0.14 * Math.sin(t * 1.7); b.rotation.x = -0.28 * go + 0.06 * Math.sin(t * 1.3);
        b.rotation.y = 0.12 * Math.sin(t * 0.9);
        if (ud.lastT !== t) { ud.lastT = t; moved = true; }
      } else if (ud.car) { // a car: wheels turn with the distance covered, and it jiggles a little over the ground
        const go = p.moving ? Math.min(1, p.speed / 8) : 0, r = -p.dist / (0.34 * s), B = ud.car.body, bump = go * (0.02 * Math.sin(p.dist * 1.9) + 0.012 * Math.sin(p.dist * 4.3));
        if (ud.lastT !== t && (p.moving || ud.rider)) { ud.lastT = t; moved = true; }
        for (const w of ud.car.wheels) w.rotation.x = r;
        B.position.y = bump; B.rotation.x = 0.012 * go * Math.sin(p.dist * 1.3); B.rotation.z = 0.014 * go * Math.sin(p.dist * 0.9);
        if (ud.rider) { ud.rider.head.rotation.set(-0.05 + bump * 3, 0.12 * Math.sin(t * 0.7), bump * 2); if (ud.rider.loose) ud.rider.loose.rotation.x = -0.12 * go; }
        if (ud.catHead) ud.catHead.rotation.set(0, 0.5 * Math.sin(t * 0.8), 0.06 * Math.sin(t * 1.7));
        if (cur.L.mesas) dust(th, ud, t);
      } else if (ud.flap) { // a bird: slow wingbeats, then a glide
        const k = Math.sin(t * 5.2), up = Math.sin(t * 0.7) > 0.55 ? 0.6 : k * 3.2;
        if (ud.flap.scale.y !== up) { ud.flap.scale.y = up; moved = true; }
      } else if (ud.cat) { // a cat: she trots with her tail up; sitting, she swishes it, watches whoever is near, and washes a paw now and then
        const C = ud.cat, ph = C.ph;
        if (ud.lastT !== t) { ud.lastT = t; moved = true; }
        C.sit.visible = !p.moving; C.trot.visible = p.moving;
        if (p.moving) {
          const c = p.dist * 13, sw = 0.55 * Math.sin(c);
          C.legs[0].rotation.x = sw; C.legs[3].rotation.x = sw; C.legs[1].rotation.x = -sw; C.legs[2].rotation.x = -sw;
          C.trot.position.y = 0.012 * Math.abs(Math.sin(c)); C.tail.rotation.set(-0.35 + 0.08 * Math.sin(c * 0.5), 0, 0.3 * Math.sin(c * 0.25));
          C.head.position.set(0, 0.34 + C.trot.position.y, -0.27); C.head.rotation.set(0.05 * Math.sin(c), 0.1 * Math.sin(c * 0.5), 0);
        } else {
          const wash = ease(Math.min(1, Math.max(0, (Math.sin(t * 0.33 + ph) - 0.72) / 0.12))); // every so often she washes a paw
          let look = 0, bd = 8;
          for (const o of lastThings) { // ...otherwise she watches the nearest person within 8 m
            if (o.kind !== 'person') continue;
            const q = thingMeshes.get(o.id)?.userData.at; if (!q) continue;
            const d = Math.hypot(q.x - p.x, q.z - p.z);
            if (d < bd) { bd = d; look = ((Math.atan2(q.x - p.x, -(q.z - p.z)) / DEG - (p.heading ?? th.turn ?? 0) + 540) % 360) - 180; }
          }
          C.head.position.set(0, 0.42 - 0.07 * wash, -0.04 - 0.05 * wash);
          C.head.rotation.set(0.75 * wash + 0.1 * wash * Math.sin(t * 9), -Math.max(-85, Math.min(85, look)) * DEG * (1 - wash) + 0.25 * wash, 0.05 * Math.sin(t * 0.6 + ph) * (1 - wash));
          C.paws[0].position.set(-0.06 + 0.03 * wash, 0.035 + 0.2 * wash, -0.12 - 0.03 * wash);
          C.curl.rotation.y = 0.22 * Math.sin(t * 1.6 + ph) + 0.1 * Math.sin(t * 3.7 + ph);
          C.ears[0].rotation.z = 0.25 * Math.max(0, Math.sin(t * 2.3 + ph) - 0.9) * 10 * 0.3; C.ears[1].rotation.z = -0.25 * Math.max(0, Math.sin(t * 1.9 + ph + 2) - 0.9) * 10 * 0.3;
        }
      } else if (ud.rig) {
        const R = ud.rig, ph = R.ph;
        if (ud.lastT !== t) { ud.lastT = t; moved = true; }
        if (p.moving) { // walking or running (gait.js); the first and last moments blend with standing still
          const v = p.speed / s, G = gait(p.step, v, stride), q = thingAt(th, t + 0.05), w = ease(Math.min(1, Math.hypot(q.x - p.x, q.z - p.z) / 0.05 / Math.min(1, p.speed * 0.7))), run = G.run, tw = Math.cos(p.step);
          for (let i = 0; i < 2; i++) {
            R.legs[i].rotation.x = G.thigh[i] * w; R.shins[i].rotation.x = -G.knee[i] * w; R.feet[i].rotation.x = G.ankle[i] * w;
            R.arms[i].rotation.x = G.shoulder[i] * w; R.fores[i].rotation.x = 0.1 + (G.elbow[i] - 0.1) * w;
R.arms[i].rotation.z = R.lean[i] + ((i ? 1 : -1) * G.wide[i] - R.lean[i]) * w; R.fores[i].rotation.z = 0; // arms swing beside the skirt, not through it
          }
          R.fig.position.y = G.hips * w; R.fig.rotation.z = Math.sin(p.step) * 0.02 * w;
          R.top.rotation.set(-(0.03 + 0.12 * run) * w, -tw * (0.06 + 0.1 * run) * w, 0); // shoulders turn against the hips
          R.head.rotation.set((0.02 + 0.1 * run) * w, tw * (0.05 + 0.09 * run) * w, 0); // ...and the head stays looking ahead
          if (R.loose) { R.lx = 0.05 * Math.sin(p.step * 2 + 0.9) - 0.07 * run; R.lz = 0.055 * Math.sin(p.step + 0.9); } // loose hair bounces a beat behind each step, and trails when she runs
        } else { // standing: breathing, shifting weight, arms that are never quite still, a look around now and then
          const br = Math.sin(t * 1.25 + ph);
          for (let i = 0; i < 2; i++) { R.legs[i].rotation.x = R.shins[i].rotation.x = R.feet[i].rotation.x = R.fores[i].rotation.z = 0; R.fores[i].rotation.x = 0.1; }
          R.arms[0].rotation.x = 0.05 * Math.sin(t * 0.8 + ph); R.arms[1].rotation.x = 0.05 * Math.sin(t * 0.7 + ph + 2);
          R.arms[0].rotation.z = R.lean[0] - 0.03 * br; R.arms[1].rotation.z = R.lean[1] + 0.03 * br;
          R.fig.position.y = 0; R.fig.rotation.z = 0.022 * Math.sin(t * 0.43 + ph);
          R.top.rotation.set(0.014 * br, 0.05 * Math.sin(t * 0.31 + ph), 0.012 * Math.sin(t * 0.43 + ph + 1));
          if (R.loose) { R.lx = 0.012 * Math.sin(t * 0.9 + ph); R.lz = 0.016 * Math.sin(t * 0.7 + ph); }
          R.head.rotation.set(0.03 * Math.sin(t * 0.52 + ph), 0.16 * Math.sin(t * 0.37 + ph) * Math.sin(t * 0.11 + ph), 0.035 * Math.sin(t * 0.61 + ph));
        }
      }
      if (ud.rig && ud.rig.loose) breeze(g);
      if (g.position.x !== p.x || g.position.z !== p.z || g.position.y !== y || g.scale.x !== s || g.rotation.y !== ry) { g.position.set(p.x, y, p.z); g.scale.setScalar(s); g.rotation.y = ry; moved = true; }
    }
    // A cabin door swings inward for anyone who comes up to it, and closes behind them.
    for (const th of lastThings) {
      if (th.kind !== 'block') continue;
      const g = thingMeshes.get(th.id), hinge = g && g.userData.door;
      if (!hinge) continue;
      const c = Math.cos(g.rotation.y), sn = Math.sin(g.rotation.y), [lx, lz] = g.userData.doorway, k = g.scale.x;
      const wx = g.position.x + k * (lx * c + lz * sn), wz = g.position.z + k * (-lx * sn + lz * c);
      let near = 1e9;
      for (const o of lastThings) { if (o.kind !== 'person' && o.kind !== 'cat') continue; const og = thingMeshes.get(o.id), q = og && og.userData.at; if (q) near = Math.min(near, Math.hypot(q.x - wx, q.z - wz)); }
      const open = 1.45 * ease(Math.min(1, Math.max(0, (2.2 * k - near) / (0.8 * k))));
      const pc = !lastThings.some((o) => o.kind === 'cat'); if (g.userData.porchCat.visible !== pc) { g.userData.porchCat.visible = pc; moved = true; } // the porch cat makes way for a cat with a life of her own
      if (hinge.rotation.y !== open) { hinge.rotation.y = open; moved = true; }
    }
    // People notice who is near: the head turns to the closest person within 10 m, or a bumblebee within 5 m.
    for (const th of lastThings) {
      if (th.kind !== 'person') continue;
      const g = thingMeshes.get(th.id), R = g && g.userData.rig, me = g && g.userData.at;
      if (!R || !me) continue;
      // the nearest person within 10 m and the nearest bee within 5 m; a person wins her attention as they come close
      let best = null, bd = 1e9, bee = null, beeD = 1e9;
      for (const o of lastThings) {
        if (o === th || (o.kind !== 'person' && o.kind !== 'bee')) continue;
        const og = thingMeshes.get(o.id), q = og && og.userData.at;
        if (!q) continue;
        const d = Math.hypot(q.x - me.x, q.z - me.z);
        if (o.kind === 'bee') { if (d < 5 && d < beeD) { beeD = d; bee = og; } } else if (d < 10 && d < bd) { bd = d; best = og; }
      }
      const gaze = (og, far, eye) => { // [how far round to turn (degrees), how far to tip (radians), how strongly]
        const q = og.userData.at, dx = q.x - me.x, dz = q.z - me.z, d = Math.hypot(dx, dz);
        const rel = ((Math.atan2(dx, -dz) / DEG + g.rotation.y / DEG + 540) % 360) - 180; // how far round from straight ahead
        const w = ease(Math.min(1, (1 - d / far) / 0.3)) * ease(Math.min(1, Math.max(0, (150 - Math.abs(rel)) / 50))); // fades in with nearness; nothing behind her back
        const dy = og.position.y + eye * og.scale.x - (g.position.y + 1.55 * g.scale.x);
        return [Math.max(-70, Math.min(70, rel)), Math.max(-0.5, Math.min(0.5, Math.atan2(dy, Math.max(0.3, d)))), w, rel, d];
      };
      const P = best ? gaze(best, 10, 1.55) : [0, 0, 0, 0, 0], B = bee ? gaze(bee, 5, 0.15) : [0, 0, 0], wb = B[2] * (1 - P[2]), w = Math.min(1, P[2] + wb);
      if (w <= 0) continue;
      const turn = P[0] * P[2] + B[0] * wb, rel = P[3], d = P[4], q = best && best.userData.at;
      R.head.rotation.y = R.head.rotation.y * (1 - w) - turn * DEG * 0.8; R.top.rotation.y += -turn * DEG * 0.2;
      R.head.rotation.x += (P[1] * P[2] + B[1] * wb) * 0.8;
      // two people who stop face to face within arm's reach take each other's hands
      if (best && best.userData.rig && d < 1.3 && !me.moving) {
        // the hands come up over a second or so once both have stopped, and let go just before either sets off again
        const calm = Math.min(1, Math.min(me.still, q.still) / 1.3, Math.min(me.until, q.until) / 0.9);
        const h = ease(Math.min(1, (1.3 - d) / 0.25)) * ease(Math.min(1, Math.max(0, (50 - Math.abs(rel)) / 25))) * ease(Math.max(0, calm));
        // each hand reaches for the point halfway between them, a little to its own side, so the two pairs of hands meet
        const L = 0.52, fx = (d / 2) * Math.sin(rel * DEG), fz = (d / 2) * Math.cos(rel * DEG);
        R.arms.forEach((arm, i) => {
          const sx = i ? 1 : -1, rz = Math.asin(Math.max(-0.9, Math.min(0.9, (fx - sx * 0.095) / L))), rx = Math.asin(Math.max(0, Math.min(0.99, fz / (L * Math.cos(rz)))));
          arm.rotation.x += (rx + 0.05 * Math.sin(t * 1.1) - arm.rotation.x) * h; arm.rotation.z += (rz - arm.rotation.z) * h; R.fores[i].rotation.x *= 1 - h; // held hands swing a little, together
        });
        R.top.rotation.x *= 1 - h; R.top.rotation.y *= 1 - h; R.top.rotation.z *= 1 - h;
      }
    }
    if (moved) { renderer.shadowMap.needsUpdate = true; dirty = true; }
  }

  // Only the people and props of the scene that is open are drawn; the others keep their shapes, unseen.
  let allThings = [], sceneNow = null;
  function cast() {
    lastThings = allThings.every((t) => inScene(t, sceneNow)) ? allThings : allThings.filter((t) => inScene(t, sceneNow));
    for (const th of allThings) { const g = thingMeshes.get(th.id), on = inScene(th, sceneNow) || !!(fused && inScene(th, fused.from)); if (g && g.visible !== on) { g.visible = on; if (!on) hush(g.userData); renderer.shadowMap.needsUpdate = true; dirty = true; } }
  }
  let film = null; // the film being shown: a scene may be somewhere else than the one before
  function setScene(id) { if (id === sceneNow && !allThings.length) return; sceneNow = id; if (film) setWorld(placeOf(film, id)); cast(); }

  // Two scenes melting into each other during one unbroken move: same place, same light, same camera. Only the people
  // and props that differ need to change, so the set is drawn once and just those are faded, instead of drawing the
  // whole picture twice. `from` is the scene being left, `k` runs from 0 to 1; fuse(null) ends it.
  let fused = null;
  const FADE = { out: 1, in: 0, mode: '' }, shade = { out: new THREE.MeshDepthMaterial({ alphaHash: true }), in: new THREE.MeshDepthMaterial({ alphaHash: true }) }, keep = {};
  function fadeBefore(side) {
    return (r, sc, cam, g, m) => {
      if (!FADE.mode) return;
      keep.c = m.colorWrite; keep.d = m.depthWrite; keep.f = m.depthFunc; keep.b = m.blending; keep.o = m.opacity; keep.s = m.blendSrc; keep.e = m.blendDst;
      if (FADE.mode === 'hide') { m.colorWrite = false; m.depthWrite = false; } // there for its shadow only
      else if (FADE.mode === 'depth') { m.colorWrite = false; m.depthWrite = !m.transparent; } // so that nobody shows through themselves
      else if (FADE.mode === 'clear') { m.colorWrite = false; m.depthWrite = !m.transparent; m.depthFunc = THREE.AlwaysDepth; }
      else if (m.transparent) m.opacity *= FADE[side];
      else { m.blending = THREE.CustomBlending; m.blendSrc = THREE.ConstantAlphaFactor; m.blendDst = THREE.OneMinusConstantAlphaFactor; m.blendAlpha = Math.max(0.002, FADE[side]); } // never exactly 0: three.js takes that for "not set" and draws them solid
    };
  }
  const fadeAfter = (r, sc, cam, g, m) => { if (FADE.mode) { m.colorWrite = keep.c; m.depthWrite = keep.d; m.depthFunc = keep.f; m.blending = keep.b; m.opacity = keep.o; m.blendSrc = keep.s; m.blendDst = keep.e; } };
  const before = { out: fadeBefore('out'), in: fadeBefore('in') };
  function fuse(from, k = 0) {
    if (fused && (from === null || fused.from !== from || fused.to !== sceneNow)) {
      for (const [side, list] of [['out', fused.out], ['in', fused.in]]) for (const g of list) g.traverse((m) => {
        if (!m.isMesh) return;
        m.layers.disable(side === 'out' ? 1 : 2); delete m.onBeforeRender; delete m.onAfterRender; if (m.customDepthMaterial === shade[side]) m.customDepthMaterial = undefined;
      });
      fused = null; cast(); renderer.shadowMap.needsUpdate = true; dirty = true;
    }
    if (from === null) return;
    if (!fused) {
      const was = allThings.filter((t) => inScene(t, from)), f = { from, to: sceneNow, was, out: [], in: [] };
      for (const th of allThings) { const a = inScene(th, from), b = inScene(th, sceneNow), g = thingMeshes.get(th.id); if (g && a !== b) f[a ? 'out' : 'in'].push(g); }
      for (const [side, list] of [['out', f.out], ['in', f.in]]) for (const g of list) g.traverse((m) => {
        if (!m.isMesh) return;
        m.layers.enable(side === 'out' ? 1 : 2); m.onBeforeRender = before[side]; m.onAfterRender = fadeAfter; if (m.castShadow && g.userData.kind !== 'tree') m.customDepthMaterial = shade[side];
      });
      fused = f; cast();
    }
    // the new faces come up over the old, and only then do the old ones go: nobody turns to glass on the way
    FADE.in = ease(Math.min(1, k / 0.6)); FADE.out = 1 - ease(Math.max(0, (k - 0.4) / 0.6));
    shade.in.opacity = FADE.in; shade.out.opacity = FADE.out;
  }
  // What the drone's camera sees, into the current frame.
  function shoot() {
    if (!fused) return renderer.render(scene, droneCam);
    const gl = renderer.getContext(), auto = renderer.autoClear, pass = (layer, mode) => { FADE.mode = mode; droneCam.layers.set(layer); renderer.render(scene, droneCam); };
    try {
      FADE.mode = 'hide'; renderer.render(scene, droneCam);
      renderer.autoClear = false;
      pass(1, 'depth'); pass(1, 'fade');
      gl.depthRange(1, 1); pass(1, 'clear'); gl.depthRange(0, 1); // forget where the old ones stood, so the new can be drawn over them
      pass(2, 'depth'); pass(2, 'fade');
    } finally { gl.depthRange(0, 1); FADE.mode = ''; droneCam.layers.set(0); renderer.autoClear = auto; }
  }
  // Before a film starts: draw everything in it once, out of sight, and prepare the sky's reflections for each hour, so
  // that nothing has to be made at the moment of a cut.
  function warm(hours) { // { place: [hours of the day] }
    const places = Object.keys(hours);
    if (!cur) return;
    if (places.length > 1) for (const id of places.slice(-4)) { setWorld(id); for (const h of hours[id] || []) { setTime(h, true); bakeEnv(); } vp({ x: 0, y: 0, w: 2, h: 2 }); renderer.render(scene, droneCam); }
    else for (const h of hours[places[0]]) { setTime(h, true); bakeEnv(); }
    const seen = [], shown_ = [];
    for (const g of thingMeshes.values()) { shown_.push([g, g.visible]); g.visible = true; g.traverse((m) => { if (m.isMesh && m.frustumCulled) { seen.push(m); m.frustumCulled = false; } }); }
    renderer.shadowMap.needsUpdate = true;
    vp({ x: 0, y: 0, w: 2, h: 2 }); renderer.render(scene, droneCam);
    for (const m of seen) m.frustumCulled = true;
    for (const [g, on] of shown_) g.visible = on;
    renderer.shadowMap.needsUpdate = true; dirty = true;
  }

  // Bring the 3D set in line with the project. Cheap to call often: it only touches what changed.
  function sync(project, shot, samples, issues, selection, t) {
    sel = selection;
    film = project; setWorld(placeOf(project, sceneNow));
    allThings = project.things; cast();
    const seen = new Set();
    for (const th of project.things) {
      seen.add(th.id);
      let g = thingMeshes.get(th.id);
      if (g && g.userData.sig !== sigOf(th)) { if (gizmo.object === g) gizmo.detach(); thingGroup.remove(g); g = null; }
      if (!g) { g = buildThing(th); thingMeshes.set(th.id, g); thingGroup.add(g); renderer.shadowMap.needsUpdate = true; }
      if (g.userData.tint && g.userData.tint[0].material !== skin(th.color)) for (const m of g.userData.tint) m.material = skin(th.color);
    }
    for (const [id, g] of thingMeshes) if (!seen.has(id)) { thingGroup.remove(g); if (g.userData.dust) dustGroup.remove(...g.userData.dust); thingMeshes.delete(id); renderer.shadowMap.needsUpdate = true; }
    cast(); placeThings(t);
    if (selection.at && !(dragging && gizmo.object === pad)) pad.position.set(selection.at.x, selection.at.y + 0.06, selection.at.z);

    // routes: a line from each mover's mark through its points (curved if the route is), with a disc on each point
    const wl = [], live = new Set();
    for (const th of project.things) {
      const R = routeOf(th), air = !!KINDS[th.kind].air;
      if (!R || !inScene(th, sceneNow)) continue;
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
      pathPos = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 3), 3, 1); // each piece reads its own sample and the next one
      pathCol = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 3), 3, 1);
      groundPos = new THREE.BufferAttribute(new Float32Array(cap * 3), 3);
      pathLine.geometry.dispose(); for (const [k, from, at] of [['a', pathPos, 0], ['b', pathPos, 3], ['ca', pathCol, 0], ['cb', pathCol, 3]]) pathLine.geometry.setAttribute(k, new THREE.InterleavedBufferAttribute(from, 3, at));
      groundLine.geometry.setAttribute('position', groundPos);
    }
    const good = cA.set(ACCENT), bad = cB.set(BAD);
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      pathPos.array[i * 3] = s.x; pathPos.array[i * 3 + 1] = s.y; pathPos.array[i * 3 + 2] = s.z; groundPos.setXYZ(i, s.x, groundAt(s.x, s.z) + 0.07, s.z);
      const c = issues.some((q) => s.t >= q.from - 0.05 && s.t <= q.to + 0.05) ? bad : good;
      pathCol.array[i * 3] = c.r; pathCol.array[i * 3 + 1] = c.g; pathCol.array[i * 3 + 2] = c.b;
    }
    if (cap) { pathPos.needsUpdate = pathCol.needsUpdate = groundPos.needsUpdate = true; }
    pathLine.geometry.instanceCount = Math.max(0, n - 1); groundLine.geometry.setDrawRange(0, n);

    const src = shot && shot.source ? shot.source.samples : null;
    if (src !== ghostOf) { ghostOf = src; ghost.geometry.setAttribute('position', new THREE.Float32BufferAttribute(src ? src.flatMap((q) => [q[1], q[2], q[3]]) : [], 3)); }

    // keyframe dots and their stalks to the ground
    const keys = shot ? shot.keys : [];
    while (keyGroup.children.length > keys.length) keyGroup.remove(keyGroup.children[keyGroup.children.length - 1]);
    while (keyGroup.children.length < keys.length) { const m = new THREE.Mesh(geo.key, mat.key); m.userData.keyIndex = keyGroup.children.length; keyGroup.add(m); }
    const st = new Float32Array(keys.length * 6), dotSize = project.things.some(isPlace) ? (shot && shot.source && shot.source.kind === 'walk' ? 0.13 : 0.3) : 1; // smaller dots in a real room, and smaller still for a walk, which has many
    keys.forEach((k, i) => {
      const m = keyGroup.children[i];
      if (!(dragging && gizmo.object === m)) m.position.set(k.x, k.y, k.z);
      m.material = i === sel.key ? mat.keySel : mat.key;
      m.scale.setScalar((i === sel.key ? 1.35 : 1) * dotSize);
      st.set([k.x, k.y, k.z, k.x, groundAt(k.x, k.z), k.z], i * 6);
    });
    stalks.geometry.setAttribute('position', new THREE.BufferAttribute(st, 3));

    grip.visible = !!sel.shot && keys.length > 0;
    if (grip.visible && !(dragging && gizmo.object === grip)) { const m = middleOf(shot); grip.position.set(m.x, m.y, m.z); grip.userData.was = grip.position.clone(); }

    // selection handle
    const th = sel.thing && thingMeshes.get(sel.thing);
    let want = null;
    if (view === 'director') {
      if (sel.draw) want = null;
      else if (sel.tool) want = sel.tool === 'grip' ? shapeGrip : null;
      else if (sel.shot && keys.length) want = grip;
      else if (sel.pad) want = pad;
      else if (sel.key != null && keyGroup.children[sel.key]) want = keyGroup.children[sel.key];
      else if (sel.thing && sel.walk != null) want = walkMarks.get(sel.thing + ':' + sel.walk) || null;
      else if (th && th.visible) want = th;
    }
    if (want !== gizmo.object && !dragging) {
      if (want) { gizmo.attach(want); gizmo.showY = want.userData.shape ? false : want.userData.grip || want.userData.keyIndex != null || !!(want.userData.walk ? want.userData.walk.air : KINDS[want.userData.kind] && KINDS[want.userData.kind].air); } else gizmo.detach();
    }
    // a selected 3D model shows the outline the flight check uses, as a coral cage
    const picked = th && th.userData.kind === 'model' ? project.things.find((q) => q.id === sel.thing) : null, shape = picked && picked.solid !== false && picked.shape && !picked.shape.vox ? picked.shape : null;
    if (shape !== cageOf) {
      cageOf = shape || null;
      const v = [];
      if (shape) {
        const cx = shape.w / shape.nx, cz = shape.d / shape.nz;
        for (let j = 0; j < shape.nz; j++) for (let i = 0; i < shape.nx; i++) {
          const c = j * shape.nx + i, lo = shape.lo[c], hi = shape.hi[c];
          if (hi == null) continue;
          const x0 = -shape.w / 2 + i * cx, x1 = x0 + cx, z0 = -shape.d / 2 + j * cz, z1 = z0 + cz;
          for (const y of [lo, hi]) v.push(x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0);
          for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) v.push(x, lo, z, x, hi, z);
        }
      }
      cage.geometry.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    }
    cage.visible = !!shape;
    if (shape) { cage.position.copy(th.position); cage.rotation.y = th.rotation.y; cage.scale.copy(th.scale); }
    ring.visible = !!th && th.visible && !project.things.some((q) => q.id === sel.thing && isPlace(q)); // round a whole room it would only be in the way
    if (th) { ring.position.set(th.position.x, th.position.y + 0.08, th.position.z); ring.scale.setScalar(Math.max(1, (KINDS[th.userData.kind].r * th.scale.x) / 0.8)); }
    dirty = true;
  }

  function aim(cam, pose, a) {
    cam.position.set(pose.x, pose.y - 0.1, pose.z);
    cam.rotation.set(pose.pitch * DEG, -pose.yaw * DEG, 0);
    const f = fovs(pose.focal, a);
    cam.fov = f.v / DEG; cam.aspect = a; cam.updateProjectionMatrix();
    return f;
  }
  // Put the drone and its camera where the flight says they are at time t.
  function setPose(pose, project, shot, a, t) {
    aspect = a;
    if (fused) { const now = lastThings; lastThings = fused.was; placeThings(t, false); lastThings = now; } // the ones who are leaving carry on with what they were doing
    placeThings(t);
    drone.position.set(pose.x, pose.y, pose.z);
    drone.rotation.y = -pose.yaw * DEG;
    const f = aim(droneCam, pose, aspect);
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

  const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    if (capture) return; // a video is being recorded at its own size
    W = Math.max(1, el.clientWidth); H = Math.max(1, el.clientHeight);
    renderer.setSize(W, H, false);
    renderer.domElement.style.width = W + 'px'; renderer.domElement.style.height = H + 'px';
    dirty = true;
  }
  new ResizeObserver(resize).observe(el);
  resize();

  const vp = (r) => { const y = (capture ? capture.h : H) - r.y - r.h; /* a video's canvas has the video's height, not the window's */  renderer.setViewport(r.x, y, r.w, r.h); renderer.setScissor(r.x, y, r.w, r.h); };
  function drawDirector(r) {
    helpers.visible = true; gizmoObj.visible = !!gizmo.object;
    dirCam.aspect = r.w / r.h; dirCam.updateProjectionMatrix();
    if (fused) for (const g of fused.out) g.visible = false; // from outside, only the new scene
    vp(r); renderer.render(scene, dirCam);
    if (fused) for (const g of fused.out) g.visible = true;
  }
  function drawDrone(r) {
    vp(r); renderer.clear();
    let w = r.w, h = r.w / aspect;
    if (h > r.h) { h = r.h; w = r.h * aspect; }
    const f = { x: Math.round(r.x + (r.w - w) / 2), y: Math.round(r.y + (r.h - h) / 2), w: Math.round(w), h: Math.round(h) };
    helpers.visible = false; gizmoObj.visible = false;
    vp(f); shoot();
    lastDrone = f;
    const css = `${f.x},${f.y},${f.w},${f.h}`;
    if (frameEl && css !== lastFrame) {
      lastFrame = css;
      Object.assign(frameEl.style, { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.h + 'px' });
    }
  }
  const pipRect = () => {
    if (!pipEl || !pipEl.offsetParent) return null;
    const a = pipEl.getBoundingClientRect(), b = el.getBoundingClientRect();
    return { x: Math.round(a.left - b.left), y: Math.round(a.top - b.top), w: Math.round(a.width), h: Math.round(a.height) };
  };
  function drawViews(which = 'both') {
    const full = { x: 0, y: 0, w: W, h: H }, pip = which === 'both' ? pipRect() : null;
    if (which === 'drone' || (which === 'both' && view !== 'director')) { drawDrone(full); if (pip) drawDirector(pip); }
    else { drawDirector(full); if (pip) drawDrone(pip); }
  }

  // ---- storyboard pictures: what the drone camera sees at one moment of a shot, copied into a small canvas.
  // They are drawn in a corner of the main canvas just before the normal draw covers it again, one per frame,
  // so a film with many shots never makes the screen stutter.
  const snaps = [];
  function snapshot(target, pose, a, t, done) { // `target` is a 2D canvas already sized in pixels
    const i = snaps.findIndex((q) => q.target === target);
    if (i >= 0) snaps.splice(i, 1);
    snaps.push({ target, pose, a, t, done }); dirty = true;
  }
  function takeSnap(job) {
    const pr = renderer.getPixelRatio(), cv = renderer.domElement;
    const w = Math.min(job.target.width, cv.width), h = Math.min(job.target.height, cv.height);
    aim(snapCam, job.pose, job.a);
    const guided = guide.visible; guide.visible = false;
    const back = nowT;
    placeThings(job.t, false);
    helpers.visible = false; gizmoObj.visible = false;
    vp({ x: 0, y: 0, w: w / pr, h: h / pr });
    renderer.render(scene, snapCam);
    job.target.getContext('2d').drawImage(cv, 0, 0, w, h, 0, 0, job.target.width, job.target.height);
    placeThings(back, false); guide.visible = guided;
    if (job.done) job.done();
  }

  // ---- recording a video: the canvas becomes exactly the video's size and shows only the drone camera
  let tick = null; // the moment the wind is drawn for, while a video is made picture by picture
  function setTick(t) { tick = t; }
  function setCapture(size) {
    capture = size || null;
    const st = renderer.domElement.style;
    if (capture) {
      renderer.setPixelRatio(1); renderer.setSize(capture.w, capture.h, false);
      st.width = '100%'; st.height = '100%'; st.objectFit = 'contain';
    } else { st.objectFit = ''; renderer.setPixelRatio(dpr()); resize(); }
    dirty = true;
  }

  // Called every animation frame; does nothing unless something changed.
  function render() {
    if (wheelLeft) glide();
    if (orbit.update()) aboveGround();
    if (windOn) { wind.time.value = tick ?? performance.now() / 1000; dirty = true; thingMeshes.forEach(breeze); } // wind is the one thing that redraws all the time
    if (!dirty || !cur) return false;
    dirty = false;
    if (envDirty) bakeEnv();
    if (capture) {
      helpers.visible = false; gizmoObj.visible = false;
      vp({ x: 0, y: 0, w: capture.w, h: capture.h }); shoot();
      return true;
    }
    if (snaps.length) { takeSnap(snaps.shift()); if (snaps.length) dirty = true; }
    drawViews();
    if (warmup-- > 0) dirty = true; // the sky prepares its clouds on the first draw; draw again so they show
    return true;
  }

  // Copy the drone camera's picture, as it is right now, onto a small canvas: for storyboard thumbnails and for
  // the outgoing picture of a dissolve. It draws one frame to do it, so it is only for moments, never every frame.
  let lastDrone = null;
  // Draws the drone's picture for another moment (set up with setScene and setPose just before) into a canvas, without
  // showing it. The next render() draws the real one over it. For dissolves, where both shots keep moving.
  function echo(cv) {
    if (!cur) return;
    const x = cv.getContext('2d'), src = renderer.domElement;
    if (capture) {
      helpers.visible = false; gizmoObj.visible = false;
      vp({ x: 0, y: 0, w: capture.w, h: capture.h }); renderer.render(scene, droneCam);
      x.drawImage(src, 0, 0, cv.width, cv.height);
    } else {
      drawDrone({ x: 0, y: 0, w: W, h: H });
      const k = src.width / W, w = Math.round(lastDrone.w * k), h = Math.round(lastDrone.h * k);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      x.drawImage(src, lastDrone.x * k, lastDrone.y * k, w, h, 0, 0, w, h);
    }
    dirty = true;
  }
  function grab(cv) {
    dirty = true;
    if (!capture && (el.clientWidth !== W || el.clientHeight !== H)) resize(); // the page has just changed shape and the observer has not said so yet
    if (!render() || !lastDrone) return false;
    const k = renderer.domElement.width / W, x = cv.getContext('2d');
    x.drawImage(renderer.domElement, lastDrone.x * k, lastDrone.y * k, lastDrone.w * k, lastDrone.h * k, 0, 0, cv.width, cv.height);
    return true;
  }

  // ---- a speed test that does not depend on the screen's refresh: draw, wait until the graphics card has
  // really finished (reading one pixel back forces that), and time it. Gives the middle value of `n` draws.
  function measure(n = 24) {
    if (!cur || capture) return null;
    const gl = renderer.getContext(), px = new Uint8Array(4), info = renderer.info.render;
    if (envDirty) bakeEnv();
    let triangles = 0;
    const time = (which, shadows) => {
      const ms = [];
      for (let i = 0; i < n + 3; i++) {
        if (shadows) renderer.shadowMap.needsUpdate = true;
        const t0 = performance.now();
        drawViews(which);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        if (i >= 3) ms.push(performance.now() - t0); // the first few draws warm things up
        if (which !== 'both') triangles = info.triangles;
      }
      ms.sort((a, b) => a - b);
      return Math.round(ms[ms.length >> 1] * 10) / 10;
    };
    const both = time('both', false), director = time('director', false), tris = triangles, drone = time('drone', false), moving = time('both', true);
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    dirty = true;
    return { both, director, drone, moving, triangles: tris + triangles, width: renderer.domElement.width, height: renderer.domElement.height,
      pixelRatio: renderer.getPixelRatio(), gpu: ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'unknown', location: cur.L.name };
  }

  function focusOn(p) { orbit.target.set(p.x, p.y, p.z); dirty = true; }
  // Saved viewpoints: where the director's camera is and what it looks at, as plain numbers, and going back to one.
  const r1 = (v) => Math.round(v * 10) / 10;
  function viewpoint() { const C = dirCam.position, T = orbit.target; return { p: [r1(C.x), r1(C.y), r1(C.z)], t: [r1(T.x), r1(T.y), r1(T.z)] }; }
  // The director's own camera as a drone pose: "put the drone where I am standing".
  const looking = new THREE.Vector3();
  function eye() { dirCam.getWorldDirection(looking); return { x: dirCam.position.x, y: dirCam.position.y, z: dirCam.position.z, yaw: ((Math.atan2(looking.x, -looking.z) / DEG) + 360) % 360, pitch: Math.asin(looking.y) / DEG }; }
  function goTo(v) { dirCam.position.set(v.p[0], v.p[1], v.p[2]); orbit.target.set(v.t[0], v.t[1], v.t[2]); dirty = true; }
  // Keeps the director's camera with a moving point: the camera shifts by as much as the point did, so the angle and
  // the distance chosen with the mouse are kept. With `dist`, it first comes in to that distance (the snap).
  // Roaming: the keyboard or a controller carries the director's camera and the point it looks at across the set
  // together, following the rise and fall of the ground; turning, tilting, and closing in go round that point, as a
  // mouse drag does. `v` holds amounts from -1 to 1 (see `roam` in fly.js). No allocations.
  const roamBall = new THREE.Spherical();
  function roam(v, dt, groundAt) {
    const T = orbit.target, C = dirCam.position;
    nearOff.copy(C).sub(T);
    const dist = nearOff.length(), sp = Math.max(4, dist * 0.9) * (v.fast ? 3 : 1) * dt, flat = Math.hypot(nearOff.x, nearOff.z) || 1, fx = -nearOff.x / flat, fz = -nearOff.z / flat;
    const g0 = groundAt(T.x, T.z);
    T.x += (fx * v.f - fz * v.r) * sp; T.z += (fz * v.f + fx * v.r) * sp;
    T.y = Math.max(groundAt(T.x, T.z) + 0.3, T.y + groundAt(T.x, T.z) - g0 + v.u * sp * 0.6);
    roamBall.setFromVector3(nearOff);
    roamBall.theta -= v.yaw * 1.5 * dt;
    roamBall.phi = Math.min(HIGH, Math.max(LOW, roamBall.phi + v.tilt * 1.1 * dt));
    nearOff.setFromSpherical(roamBall);
    C.set(T.x + nearOff.x, T.y + nearOff.y, T.z + nearOff.z);
    if (v.zoom) push(v.zoom * 1.5 * dt, groundAt);
    aboveGround(groundAt);
    dirty = true;
  }
  // Moves the Director's view along its line of sight; `f` is a share of the distance to what it looks at (over 0 is
  // closer). There is no wall to run into: the point it turns about is carried along ahead, and near the ground the
  // drop eases off while the rest of the movement goes on, so it skims along instead of stopping.
  const CLOSE = 2, FLOOR = 0.7;
  function push(f, groundAt = groundHere) {
    const T = orbit.target, C = dirCam.position;
    nearOff.copy(T).sub(C);
    const r = nearOff.length() || 1; nearOff.divideScalar(r);
    const s = f * Math.max(4, r);
    if (s < 0) { const k = Math.max(s, r - orbit.maxDistance); C.addScaledVector(nearOff, Math.min(0, k)); aboveGround(groundAt); dirty = true; return; }
    let dy = nearOff.y * s;
    const room = Math.max(0, C.y - groundAt(C.x, C.z) - FLOOR);
    if (dy < 0) dy = -room * (1 - Math.exp(dy / Math.max(0.01, room)));
    C.x += nearOff.x * s; C.z += nearOff.z * s; C.y += dy;
    C.y = Math.max(C.y, groundAt(C.x, C.z) + FLOOR);
    // the point stays where it was until it is close, then moves on ahead; never below the ground
    let d = Math.max(CLOSE, r - s);
    if (nearOff.y < -0.02) d = Math.min(d, Math.max(0.35, (C.y - groundAt(C.x, C.z) - 0.3) / -nearOff.y));
    T.copy(C).addScaledVector(nearOff, d);
    dirty = true;
  }
  const groundHere = (x, z) => groundAt(x, z);
  function aboveGround(ground = groundHere) { // lifts the whole view rather than letting it dip into a hill
    const C = dirCam.position, up = ground(C.x, C.z) + FLOOR - C.y;
    if (up > 1e-4) { C.y += up; orbit.target.y += up; dirty = true; }
  }
  // Dragging and scrolling on the small Director's view: the same movements as on the big one.
  function turnBy(dx, dy) {
    nearOff.copy(dirCam.position).sub(orbit.target); roamBall.setFromVector3(nearOff);
    roamBall.theta -= dx; roamBall.phi = Math.min(HIGH, Math.max(LOW, roamBall.phi - dy));
    nearOff.setFromSpherical(roamBall); dirCam.position.copy(orbit.target).add(nearOff); aboveGround(); dirty = true;
  }
  // The wheel asks for a movement; render() spreads it over the next moments so that it glides.
  let wheelLeft = 0, wheelAt = 0;
  function scroll(e) { wheelLeft = Math.min(1.5, Math.max(-1.5, wheelLeft - e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) * 0.0016)); wheelAt = performance.now(); dirty = true; }
  el.addEventListener('wheel', (e) => {
    if (e.target !== renderer.domElement || view !== 'director') return;
    e.preventDefault(); e.stopPropagation(); // instead of OrbitControls' own zoom, which stops at the point it turns about
    if (!dragging) scroll(e);
  }, { capture: true, passive: false });
  function glide() {
    const now = performance.now(), k = 1 - Math.exp(-(now - wheelAt) / 70);
    wheelAt = now;
    push(wheelLeft * k); wheelLeft *= 1 - k;
    if (Math.abs(wheelLeft) < 0.002) wheelLeft = 0;
    dirty = true;
  }
  const nearOff = new THREE.Vector3();
  function stayNear(x, y, z, dist) {
    nearOff.copy(dirCam.position).sub(orbit.target);
    if (dist) { nearOff.setLength(dist); if (nearOff.y < 0.28 * dist) { nearOff.y = 0.28 * dist; nearOff.setLength(dist); } } // not from so low that the ground hides the scene
    else if (Math.abs(x - orbit.target.x) + Math.abs(y - orbit.target.y) + Math.abs(z - orbit.target.z) < 1e-4) return;
    orbit.target.set(x, y, z); dirCam.position.set(x + nearOff.x, y + nearOff.y, z + nearOff.z); dirty = true;
  }

  let windOn = false;
  const setWind = (on) => { windOn = !!on; wind.amp.value = on ? 1 : 0; dirty = true; };
  return { setScene, eye, measure, snapshot, grab, echo, setTick, setGuide, moveGuide, turnBy, scroll, fuse, warm, setCapture, canvas: renderer.domElement, addModel, hasModel: (id) => models.has(id), shapesOf, rayAt, setMarks, setWind, sync, setPose, setView, setTime, setOverlays, render, focusOn, viewpoint, goTo, stayNear, roam, invalidate: () => { dirty = true; }, info: () => renderer.info.render, isDragging: () => dragging };
}
