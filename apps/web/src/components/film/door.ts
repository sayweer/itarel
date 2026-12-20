import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import { MARK_PATH } from "../brand";
import { lerp, NOISE, noiseAt, smooth } from "./beats";
import { BORDER_X, buildCrowd, CHECK, type GuestEvent } from "./crowd";
import { paintRadial, type Fonts } from "./paint";
import { getStory, SCENARIO_ACCENT } from "./story";

/*
  İki avlulu anıtsal sınır suru ve açık geçiş eşiği:
  - Solda tozlu, yıpranmış dış avlu ve kayaç sınır babaları; V-huni taş duvarlarla daralan tek sıra
  - 3 katmanlı taş sur (koyu kaide, kumtaşı gövde, güneşli kireçtaşı taç) ve payandalar
  - Metal kutu kapı yerine iki burç pilonu, tepelerinde kural renginde ışık kristalleri ve açık ışık eşiği
  - Sağda ferah, mermer, çam/selvi ve zeytin bahçeli, turkuaz havuzlu, taş fenerli ve altın ışık zerreli iç avlu
  - Sınırda mızraklı tek itarel fedaisi:
    şartı sağlamayan kaçak sağ avluya atılırsa mızrağıyla üzerine koşup yakalar!
*/
const PARTS = MARK_PATH.split(/(?=M)/);
const svg = new SVGLoader();
const shapesOf = (d: string) => svg.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`).paths.flatMap((p) => p.toShapes());

function markGeo(d: string, depth: number, bevel: number, seg: number) {
  const g = new THREE.ExtrudeGeometry(shapesOf(d), { depth, curveSegments: seg, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelSegments: 4 });
  g.translate(-128, -121, -depth / 2);
  return g;
}

const BIG = 1.85 / 242;
const POST = new THREE.Vector3(2.65, 0, -1.08);
const HOVER = 1.5;
const ELEV = 0.54;
const PLAZA = { wide: { w: 14.4, h: 5.2, x: 0.75, z: -0.1 }, narrow: { w: 11.4, h: 5.2, x: 1.45, z: -0.05 } };
const ACT_ANGLE = 1.82;
const ACT_YAW = Math.PI / 2 - ACT_ANGLE;
const ORANGE = 0xd53e0f;
const PALETTE = ["#f5f0e8", "#b8a4ff", "#ffc83d", "#ff8fb8", "#7c97ff"];

const SKY_GROUND_DAY = new THREE.Color(0xc2cdc6);
const SKY_GROUND_DARK = new THREE.Color(0x1a0d07);
const SKY_TOP_DAY = new THREE.Color(0xf6faf8);
const SKY_TOP_DARK = new THREE.Color(0xc9d2ff);
const KEY_DAY = new THREE.Color(0xfff7ea);
const KEY_DARK = new THREE.Color(0xfff1e0);
const RIM_DAY = new THREE.Color(0xb8d4cf);
const RIM_DARK = new THREE.Color(0x9fb3ff);

function radialTexture(color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  paintRadial(c.getContext("2d")!, 128, color);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface DoorFrame {
  t: number;
  dt: number;
  heroOut: number;
  theme: number;
  act: number;
  actOn: boolean;
  hand: number;
  land: { pos: THREE.Vector3; size: number };
  px: number;
  py: number;
  pointed: boolean;
  ray: THREE.Ray | null;
  touch: boolean;
  viewH: number;
  portrait: boolean;
  stage: { cx: number; cy: number; w: number; h: number } | null;
  camera: THREE.PerspectiveCamera;
  bufferH: number;
  lang: "tr" | "en";
}

export interface Guest {
  busy: boolean;
  bal: number;
  label?: string;
  ok: boolean | null;
  event?: GuestEvent;
}

export function buildDoor(o: { fonts: Fonts; mobile: boolean; onGuest: (g: Guest) => void }) {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    disposables.push(x);
    return x;
  };

  // ── Işık ──
  const key = new THREE.DirectionalLight(KEY_DAY.getHex(), 1.85);
  key.position.set(-4, 12, 9);
  const rim = new THREE.DirectionalLight(RIM_DAY.getHex(), 0.78);
  rim.position.set(8, 6, -5);
  const doorLight = new THREE.PointLight(0xff9b52, 4, 12, 1.8);
  doorLight.position.set(BORDER_X + 0.5, 2.0, 0);
  const sky = new THREE.HemisphereLight(SKY_TOP_DAY.getHex(), SKY_GROUND_DAY.getHex(), 0.85);
  group.add(key, rim, doorLight, sky);

  // ── Anıtsal Sınır Suru, Açık Eşik Pilonları ve Sağ İç Avlu Vahası ──
  const archGroup = new THREE.Group();
  const plinthMat = keep(new THREE.MeshStandardMaterial({ color: 0x6f6458, roughness: 0.94, metalness: 0.02 }));
  const stoneMat = keep(new THREE.MeshStandardMaterial({ color: 0xb6a48c, roughness: 0.88, metalness: 0.02 }));
  const capMat = keep(new THREE.MeshStandardMaterial({ color: 0xd8ccb8, roughness: 0.8, metalness: 0.01 }));
  const bollardMat = keep(new THREE.MeshStandardMaterial({ color: 0x5c5853, roughness: 0.95, metalness: 0.04 }));
  const slateMat = keep(new THREE.MeshStandardMaterial({ color: 0x2d3036, roughness: 0.65, metalness: 0.25 }));

  const addWall = (x: number, z: number, len: number, thick: number, height: number, yaw = 0) => {
    const wall = new THREE.Group();
    wall.position.set(x, 0, z);
    wall.rotation.y = yaw;

    const plinthH = 0.16;
    const plinth = new THREE.Mesh(keep(new THREE.BoxGeometry(len + 0.06, plinthH, thick + 0.1)), plinthMat);
    plinth.position.y = plinthH / 2;

    const body = new THREE.Mesh(keep(new THREE.BoxGeometry(len, height, thick)), stoneMat);
    body.position.y = height / 2;

    const capH = 0.09;
    const cap = new THREE.Mesh(keep(new THREE.BoxGeometry(len + 0.08, capH, thick + 0.08)), capMat);
    cap.position.y = height + capH / 2;

    wall.add(plinth, body, cap);
    archGroup.add(wall);
  };

  // Ana sınır suru (x = 1.65) — üstte başlığın arkasını ferah bırakmak için z = ±0.92 .. ±4.2 arasında
  const surLen = 3.28;
  addWall(BORDER_X, -2.56, 0.58, surLen, 0.96);
  addWall(BORDER_X, 2.56, 0.58, surLen, 0.96);

  // Sur boyunca oyma payandalar (z = ±2.1, ±3.6)
  for (const bz of [-3.6, -2.1, 2.1, 3.6]) {
    const bPlinth = new THREE.Mesh(keep(new THREE.BoxGeometry(0.94, 0.18, 0.44)), plinthMat);
    bPlinth.position.set(BORDER_X, 0.09, bz);
    const bBody = new THREE.Mesh(keep(new THREE.BoxGeometry(0.84, 1.0, 0.34)), stoneMat);
    bBody.position.set(BORDER_X, 0.5, bz);
    const bCap = new THREE.Mesh(keep(new THREE.BoxGeometry(0.92, 0.09, 0.42)), capMat);
    bCap.position.set(BORDER_X, 1.045, bz);
    archGroup.add(bPlinth, bBody, bCap);
  }

  // Tek sıra dar koridor duvarları (-1.15 -> 1.38)
  const corrLen = 2.54;
  const corrMidX = -1.15 + corrLen / 2;
  addWall(corrMidX, -0.78, corrLen, 0.28, 0.78);
  addWall(corrMidX, 0.78, corrLen, 0.28, 0.78);

  // Açılı V-huni duvarları (-4.40, ±2.86) -> (-1.15, ±0.78)
  const funDx = 3.25;
  const funDz = 2.08;
  const funLen = Math.hypot(funDx, funDz);
  const funYaw = Math.atan2(funDz, funDx);
  addWall(-2.775, -1.82, funLen, 0.3, 0.78, -funYaw);
  addWall(-2.775, 1.82, funLen, 0.3, 0.78, funYaw);

  // Sol dış avlu kontrastı: iki yıpranmış koyu taş sınır babası
  const bollardBodyGeo = keep(new THREE.CylinderGeometry(0.14, 0.19, 0.54, 7));
  const bollardCapGeo = keep(new THREE.CylinderGeometry(0.16, 0.14, 0.08, 7));
  for (const bz of [-2.55, 2.55]) {
    const b = new THREE.Mesh(bollardBodyGeo, bollardMat);
    b.position.set(-3.9, 0.27, bz);
    const bc = new THREE.Mesh(bollardCapGeo, plinthMat);
    bc.position.set(-3.9, 0.58, bz);
    archGroup.add(b, bc);
  }

  // Açık mimari geçiş pilonları (z = ±0.92) + tepelerinde yüzen kural kristalleri
  const beaconMat = keep(
    new THREE.MeshStandardMaterial({
      color: SCENARIO_ACCENT.holders,
      emissive: SCENARIO_ACCENT.holders,
      emissiveIntensity: 1.25,
      roughness: 0.22,
      metalness: 0.15,
    }),
  );
  const crystals: THREE.Mesh[] = [];
  const crystalGeo = keep(new THREE.OctahedronGeometry(0.17, 0));
  for (const pz of [-0.92, 0.92]) {
    const pyPlinth = new THREE.Mesh(keep(new THREE.BoxGeometry(0.92, 0.18, 0.86)), plinthMat);
    pyPlinth.position.set(BORDER_X, 0.09, pz);
    const pyBody = new THREE.Mesh(keep(new THREE.BoxGeometry(0.78, 1.48, 0.72)), stoneMat);
    pyBody.position.set(BORDER_X, 0.74, pz);
    const pyFrieze = new THREE.Mesh(keep(new THREE.BoxGeometry(0.84, 0.08, 0.78)), plinthMat);
    pyFrieze.position.set(BORDER_X, 1.42, pz);
    const pyCap = new THREE.Mesh(keep(new THREE.BoxGeometry(0.9, 0.11, 0.84)), capMat);
    pyCap.position.set(BORDER_X, 1.515, pz);
    const pyPedestal = new THREE.Mesh(keep(new THREE.BoxGeometry(0.42, 0.08, 0.42)), slateMat);
    pyPedestal.position.set(BORDER_X, 1.61, pz);

    const crystal = new THREE.Mesh(crystalGeo, beaconMat);
    crystal.scale.set(0.85, 1.38, 0.85);
    crystal.position.set(BORDER_X, 1.94, pz);
    crystals.push(crystal);
    archGroup.add(pyPlinth, pyBody, pyFrieze, pyCap, pyPedestal, crystal);
  }

  // Açık eşik: zeminde arduvaz eşik + ince tarayıcı ışık şeridi + saydam dikey ışık perdesi
  const sill = new THREE.Mesh(keep(new THREE.BoxGeometry(0.44, 0.03, 1.34)), slateMat);
  sill.position.set(BORDER_X, 0.015, 0);
  const thresholdBeamMat = keep(
    new THREE.MeshBasicMaterial({
      color: SCENARIO_ACCENT.holders,
      transparent: true,
      opacity: 0.92,
    }),
  );
  const thresholdBeam = new THREE.Mesh(keep(new THREE.BoxGeometry(0.085, 0.015, 1.24)), thresholdBeamMat);
  thresholdBeam.position.set(BORDER_X, 0.036, 0);

  const curtainMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(SCENARIO_ACCENT.holders) },
        uOpacity: { value: 0.18 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOpacity; uniform float uTime; varying vec2 vUv;
        void main(){
          float vert = (1.0 - smoothstep(0.0, 0.95, vUv.y)) * smoothstep(0.0, 0.06, vUv.y);
          float side = smoothstep(0.0, 0.08, vUv.x) * smoothstep(0.0, 0.08, 1.0 - vUv.x);
          float scan = 0.72 + 0.28 * sin(vUv.y * 22.0 - uTime * 3.8);
          float a = vert * side * uOpacity * scan;
          if (a < 0.005) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
    }),
  );
  const curtain = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.18, 1.32).rotateY(Math.PI / 2)), curtainMat);
  curtain.position.set(BORDER_X, 0.68, 0);
  archGroup.add(sill, thresholdBeam, curtain);

  // ── Sağ İç Avlu Vahası: Güneşli Mermer Çiçeklikler, Selviler, Zeytin Çalıları, Turkuaz Havuz, Fenerler ──
  const marbleCurbMat = keep(new THREE.MeshStandardMaterial({ color: 0xece3d3, roughness: 0.78, metalness: 0.02 }));
  const turfMat = keep(new THREE.MeshStandardMaterial({ color: 0x4d7d49, roughness: 0.92, metalness: 0 }));
  const trunkMat = keep(new THREE.MeshStandardMaterial({ color: 0x5c432e, roughness: 0.92, metalness: 0 }));
  const cypressDarkMat = keep(new THREE.MeshStandardMaterial({ color: 0x2f5a38, roughness: 0.86, metalness: 0 }));
  const cypressLightMat = keep(new THREE.MeshStandardMaterial({ color: 0x3f6f44, roughness: 0.84, metalness: 0 }));
  const shrubDarkMat = keep(new THREE.MeshStandardMaterial({ color: 0x4b7c47, roughness: 0.88, metalness: 0 }));
  const shrubLightMat = keep(new THREE.MeshStandardMaterial({ color: 0x5e8e52, roughness: 0.86, metalness: 0 }));

  const addPlanter = (x: number, z: number, w: number, d: number) => {
    const curb = new THREE.Mesh(keep(new THREE.BoxGeometry(w, 0.2, d)), marbleCurbMat);
    curb.position.set(x, 0.1, z);
    const turf = new THREE.Mesh(keep(new THREE.BoxGeometry(w - 0.22, 0.04, d - 0.22)), turfMat);
    turf.position.set(x, 0.21, z);
    archGroup.add(curb, turf);
  };
  addPlanter(5.4, -2.85, 3.9, 1.05);
  addPlanter(5.6, 2.85, 4.2, 1.05);

  const addCypress = (x: number, z: number, s = 1) => {
    const tree = new THREE.Group();
    tree.position.set(x, 0.22, z);
    tree.scale.setScalar(s);
    const trunk = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.055, 0.08, 0.48, 7)), trunkMat);
    trunk.position.y = 0.24;
    const t1 = new THREE.Mesh(keep(new THREE.ConeGeometry(0.32, 0.92, 8)), cypressDarkMat);
    t1.position.y = 0.78;
    const t2 = new THREE.Mesh(keep(new THREE.ConeGeometry(0.25, 0.86, 8)), cypressLightMat);
    t2.position.y = 1.24;
    const t3 = new THREE.Mesh(keep(new THREE.ConeGeometry(0.16, 0.68, 8)), cypressLightMat);
    t3.position.y = 1.66;
    tree.add(trunk, t1, t2, t3);
    archGroup.add(tree);
  };
  addCypress(4.15, -2.9, 0.96);
  addCypress(5.55, -2.88, 1.12);
  addCypress(6.85, -2.85, 0.92);
  addCypress(4.45, 2.88, 0.94);
  addCypress(6.55, 2.85, 1.06);

  const shrubGeo = keep(new THREE.IcosahedronGeometry(0.26, 1));
  const shrubs: [number, number, number, boolean][] = [
    [3.82, -2.72, 0.95, true],
    [4.85, -2.76, 1.15, false],
    [6.18, -2.82, 0.98, true],
    [7.05, -2.7, 0.82, false],
    [3.92, 2.74, 1.0, false],
    [5.48, 2.8, 1.18, true],
    [7.15, 2.78, 0.9, false],
  ];
  for (const [sx, sz, ss, alt] of shrubs) {
    const sh = new THREE.Mesh(shrubGeo, alt ? shrubLightMat : shrubDarkMat);
    sh.position.set(sx, 0.22 + 0.14 * ss, sz);
    sh.scale.set(1.15 * ss, 0.78 * ss, 1.05 * ss);
    archGroup.add(sh);
  }

  // Yükseltilmiş turkuaz-zümrüt yansımalı süs havuzu (bright marble coping)
  const poolX = 5.1;
  const poolZ = -1.68;
  const poolCopingMat = keep(new THREE.MeshStandardMaterial({ color: 0xf1e9db, roughness: 0.72, metalness: 0.02 }));
  const poolBorder = new THREE.Mesh(keep(new THREE.BoxGeometry(3.34, 0.16, 1.02)), poolCopingMat);
  poolBorder.position.set(poolX, 0.08, poolZ);
  const waterMat = keep(
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv;
        void main(){
          float r1 = sin(vUv.x * 26.0 + uTime * 1.4) * cos(vUv.y * 14.0 - uTime * 1.1);
          float r2 = sin((vUv.x + vUv.y) * 19.0 - uTime * 0.95);
          float sh = (r1 + r2) * 0.5;
          vec3 deep = vec3(0.14, 0.45, 0.48);
          vec3 bright = vec3(0.46, 0.78, 0.78);
          vec3 col = mix(deep, bright, smoothstep(-0.55, 0.9, sh) * 0.62 + 0.16);
          float spark = pow(max(0.0, sin(vUv.x * 52.0 - uTime * 1.8) * cos(vUv.y * 28.0 + uTime * 1.4)), 14.0);
          col += vec3(0.95, 0.86, 0.55) * spark * 0.42;
          float rim = smoothstep(0.0, 0.12, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
          col *= mix(0.72, 1.0, rim);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  const water = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.96, 0.68).rotateX(-Math.PI / 2)), waterMat);
  water.position.set(poolX, 0.166, poolZ);
  archGroup.add(poolBorder, water);

  // İç avlu yürüyüş yolu kenarında iki sıcak taş fener
  const lanternGlowMat = keep(
    new THREE.MeshStandardMaterial({
      color: 0xffd078,
      emissive: 0xffb84d,
      emissiveIntensity: 1.35,
      roughness: 0.3,
    }),
  );
  for (const lx of [3.4, 6.8]) {
    const lz = 1.95;
    const base = new THREE.Mesh(keep(new THREE.BoxGeometry(0.28, 0.08, 0.28)), marbleCurbMat);
    base.position.set(lx, 0.04, lz);
    const post = new THREE.Mesh(keep(new THREE.BoxGeometry(0.14, 0.42, 0.14)), stoneMat);
    post.position.set(lx, 0.29, lz);
    const core = new THREE.Mesh(keep(new THREE.BoxGeometry(0.16, 0.18, 0.16)), lanternGlowMat);
    core.position.set(lx, 0.59, lz);
    const roof = new THREE.Mesh(keep(new THREE.ConeGeometry(0.24, 0.16, 4)), capMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(lx, 0.76, lz);
    archGroup.add(base, post, core, roof);
  }
  group.add(archGroup);

  // Sağ iç avluda süzülen 36 altın güneş zerresi
  const MOTE_COUNT = 36;
  const moteBase = new Float32Array(MOTE_COUNT * 3);
  const motePhase = new Float32Array(MOTE_COUNT);
  for (let i = 0; i < MOTE_COUNT; i++) {
    moteBase[i * 3] = 2.2 + Math.random() * 7.0;
    moteBase[i * 3 + 1] = 0.3 + Math.random() * 2.3;
    moteBase[i * 3 + 2] = -3.1 + Math.random() * 6.2;
    motePhase[i] = Math.random() * Math.PI * 2;
  }
  const motesGeo = keep(new THREE.BufferGeometry());
  motesGeo.setAttribute("position", new THREE.BufferAttribute(moteBase, 3));
  motesGeo.setAttribute("aPhase", new THREE.BufferAttribute(motePhase, 1));
  const motesMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uAlpha: { value: 1 },
        uPx: { value: 800 },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        uniform float uTime; uniform float uPx;
        varying float vTwinkle;
        void main(){
          float drift = fract(uTime * 0.05 + aPhase * 0.159);
          vec3 p = position;
          p.y = 0.3 + drift * 2.3;
          p.x += sin(uTime * 0.7 + aPhase) * 0.18;
          p.z += cos(uTime * 0.55 + aPhase * 1.3) * 0.16;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(2.2, (0.095 + 0.05 * sin(uTime * 1.6 + aPhase)) * uPx / -mv.z);
          vTwinkle = sin(drift * 3.14159) * (0.65 + 0.35 * sin(uTime * 2.2 + aPhase * 2.0));
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha;
        varying float vTwinkle;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = (1.0 - smoothstep(0.15, 0.5, d)) * vTwinkle * uAlpha * 0.85;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.98, 0.82, 0.42, a);
        }`,
    }),
  );
  const motes = new THREE.Points(motesGeo, motesMat);
  group.add(motes);

  // ── Tek İkonik Fedai + 3D Mızrak & Kural Rengi Bayrak ──
  const skin = keep(new THREE.MeshPhysicalMaterial({ color: ORANGE, roughness: 0.56, clearcoat: 0.2, clearcoatRoughness: 0.55, sheen: 0.65, sheenColor: 0xff9a6a, sheenRoughness: 0.45 }));
  const dark = keep(new THREE.MeshStandardMaterial({ color: 0x121215, roughness: 0.6 }));
  const seg = o.mobile ? 6 : 10;
  const headGeo = keep(markGeo(PARTS[0]! + PARTS[1]!, 34, 5, seg));
  const eyesGeo = keep(markGeo(PARTS[2]! + PARTS[3]!, 30, 4, seg));
  const torsoGeo = keep(markGeo(PARTS.slice(4).join(""), 34, 5, seg));
  const faceGeo = keep(markGeo(PARTS[1]!, 10, 0, seg));
  eyesGeo.computeBoundingBox();
  const EYE_Y = (eyesGeo.boundingBox!.min.y + eyesGeo.boundingBox!.max.y) / 2;
  const guardian = new THREE.Group();
  const solid = new THREE.Group();
  solid.scale.set(BIG, -BIG, BIG);
  const head = new THREE.Mesh(headGeo, skin);
  const eyes = new THREE.Mesh(eyesGeo, skin);
  eyes.position.z = 10;
  const torso = new THREE.Mesh(torsoGeo, skin);
  const face = new THREE.Mesh(faceGeo, dark);
  face.position.z = -6;
  solid.add(head, eyes, torso, face);

  // Mızrak (sağ tarafında tutar; saldırıda öne doğru yatay uzanır!)
  const spearGroup = new THREE.Group();
  spearGroup.position.set(0.88, -0.1, 0.25);
  const shaftMat = keep(new THREE.MeshStandardMaterial({ color: 0x26262c, roughness: 0.45, metalness: 0.65 }));
  const bladeMat = keep(new THREE.MeshStandardMaterial({ color: 0xd8dce2, roughness: 0.24, metalness: 0.9 }));
  const pennantMat = keep(new THREE.MeshStandardMaterial({ color: SCENARIO_ACCENT.holders, roughness: 0.72, side: THREE.DoubleSide }));
  const shaft = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.032, 0.038, 2.5, 10)), shaftMat);
  const collar = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.055, 0.048, 0.1, 10)), bladeMat);
  collar.position.y = 1.24;
  const blade = new THREE.Mesh(keep(new THREE.ConeGeometry(0.095, 0.48, 4)), bladeMat);
  blade.scale.set(1, 1, 0.35);
  blade.position.y = 1.5;
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0);
  flagShape.lineTo(-0.56, 0.14);
  flagShape.lineTo(-0.4, -0.02);
  flagShape.lineTo(-0.58, -0.2);
  flagShape.lineTo(0, -0.34);
  flagShape.closePath();
  const pennant = new THREE.Mesh(keep(new THREE.ShapeGeometry(flagShape)), pennantMat);
  pennant.position.set(-0.02, 1.15, 0);
  spearGroup.add(shaft, collar, blade, pennant);
  guardian.add(solid, spearGroup);
  guardian.position.copy(POST);

  const shadowTex = keep(radialTexture("rgb(24 18 12 / 0.34)"));
  const blobGeo = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const blobMat = keep(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  const guardianShadow = new THREE.Mesh(blobGeo, blobMat);
  guardianShadow.position.set(POST.x, 0.015, POST.z);
  guardianShadow.scale.set(2.1, 1, 0.95);
  group.add(guardian, guardianShadow);

  // ── Parçacıklar (Act perdesi) ──
  const COUNT = o.mobile ? 7000 : 20000;
  const home = new Float32Array(COUNT * 3);
  const scatter = new Float32Array(COUNT * 3);
  const seed = new Float32Array(COUNT);
  const tint = new Float32Array(COUNT);
  const v = new THREE.Vector3();
  const samplers: [MeshSurfaceSampler, number, number][] = [
    [new MeshSurfaceSampler(head).build(), 0.42, 0],
    [new MeshSurfaceSampler(torso).build(), 0.92, 0],
    [new MeshSurfaceSampler(eyes).build(), 1, 10],
  ];
  for (let i = 0; i < COUNT; i++) {
    const pick = Math.random();
    const [sampler, , z] = samplers.find(([, upTo]) => pick <= upTo)!;
    sampler.sample(v);
    home[i * 3] = v.x * BIG;
    home[i * 3 + 1] = -v.y * BIG;
    home[i * 3 + 2] = (v.z + z) * BIG;
    scatter[i * 3] = Math.random() * 3.9 - 1.4;
    scatter[i * 3 + 1] = Math.random() * 3.4 - 1.3;
    scatter[i * 3 + 2] = Math.random() * 3.8 - 2.6;
    seed[i] = Math.random();
    tint[i] = Math.random();
  }
  const dustGeo = keep(new THREE.BufferGeometry());
  dustGeo.setAttribute("position", new THREE.BufferAttribute(home, 3));
  dustGeo.setAttribute("aScatter", new THREE.BufferAttribute(scatter, 3));
  dustGeo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  dustGeo.setAttribute("aTint", new THREE.BufferAttribute(tint, 1));
  dustGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9);
  const dustMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uNoise: { value: 0 },
        uTime: { value: 0 },
        uPx: { value: 800 },
        uPoint: { value: new THREE.Vector3(99, 99, 0) },
        uPal: { value: PALETTE.map((c) => new THREE.Color(c)) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aScatter; attribute float aSeed; attribute float aTint;
        uniform float uNoise; uniform float uTime; uniform float uPx; uniform vec3 uPoint;
        varying float vK; varying float vTint;
        void main(){
          float k = smoothstep(0.0, 1.0, clamp(uNoise * 1.4 - aSeed * 0.4, 0.0, 1.0));
          vec3 sc = aScatter + vec3(sin(uTime * 0.6 + aSeed * 40.0), cos(uTime * 0.5 + aSeed * 31.0), sin(uTime * 0.4 + aSeed * 17.0)) * 0.22;
          vec3 p = mix(position, sc, k);
          vec2 d = p.xy - uPoint.xy;
          p.xy += normalize(d + 1e-4) * (1.0 - smoothstep(0.0, 0.95, length(d))) * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(1.5, mix(0.026, 0.012 + 0.034 * fract(aSeed * 7.31), k) * uPx / -mv.z);
          vK = k; vTint = aTint;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uPal[5];
        varying float vK; varying float vTint;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = 1.0 - smoothstep(0.36, 0.5, d);
          if (a < 0.01) discard;
          vec3 loose = uPal[int(vTint * 4.999)];
          vec3 col = mix(vec3(0.92, 0.25, 0.06) * 1.2, loose, smoothstep(0.05, 0.55, vK));
          gl_FragColor = vec4(col, a * mix(1.0, 0.9, vK));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.visible = false;
  guardian.add(dust);

  // ── Tepki ve Kaçak Yakalama (Mızrak Saldırısı) Durumu ──
  let react = 0;
  let nod = 0;
  let shake = 0;
  let jab = 0;
  let inspect = 0;
  let blink = 3;
  let eyeX = 0;
  let eyeY = 0;
  let yawBase = -0.35;
  let pitchBase = 0;
  let live = false;
  let poked = 0;
  let lastRuleKey = "";
  let guestChoice = 0;
  const ledTone = new THREE.Color(SCENARIO_ACCENT.holders);
  let ledHold = 0;
  const gPos = POST.clone();
  const targetAccent = new THREE.Color(SCENARIO_ACCENT.holders);

  let chase: { id: number; phase: "dash" | "strike" | "return"; timer: number } | null = null;

  const crowd = buildCrowd({
    fonts: o.fonts,
    mobile: o.mobile,
    guards: [new THREE.Vector3(POST.x, 0, POST.z)],
    onJudge(yes, mine, label, event) {
      react = yes ? 1 : -1;
      if (yes) nod = 1;
      else {
        shake = 1;
        jab = 1;
      }
      ledTone.setHex(yes ? 0x22c55e : 0xef4444);
      ledHold = 0.85;
      if (mine) o.onGuest({ busy: event ? false : true, bal: guestChoice, label, ok: yes, event });
    },
    onTrespass(target) {
      chase = { id: target.id, phase: "dash", timer: 0 };
      ledTone.setHex(0xef4444);
      ledHold = 1.6;
      shake = 0.8;
      o.onGuest({ busy: true, bal: guestChoice, label: target.label, ok: null });
    },
    onGuestEnd: (ok, event) => o.onGuest({ busy: false, bal: guestChoice, ok, event }),
  });
  group.add(crowd.group);

  function knock(choice: number | string) {
    if (!crowd.knock(choice)) return;
    if (typeof choice === "number") guestChoice = choice;
    o.onGuest({ busy: true, bal: guestChoice, ok: null });
  }

  function poke() {
    if (poked > 0.35) return;
    poked = 1;
    react = Math.max(react, 0.5);
  }
  const bounds = new THREE.Sphere();
  const hit = (r: THREE.Ray) => live && guardian.visible && r.intersectsSphere(bounds.set(guardian.position, 1.1));

  const point = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane();
  const ndc = new THREE.Vector2();
  const camDir = new THREE.Vector3();

  function update(f: DoorFrame) {
    const { t, dt } = f;
    const story = getStory();
    const ruleKey = `${story.scenario}:${story.min}:${story.unlocked}:${story.reqRole}`;
    if (ruleKey !== lastRuleKey) {
      lastRuleKey = ruleKey;
      nod = 0.85;
      targetAccent.set(SCENARIO_ACCENT[story.scenario]);
    }
    pennantMat.color.lerp(targetAccent, Math.min(1, dt * 8));

    const noise = f.actOn ? noiseAt(f.act) : 0;
    const dusty = f.actOn && f.act > 0.004 && f.act < NOISE.formed + 0.05;

    // Devir: mimari ve mızrak yere inip gizlenir, ışıklar koyu sahneye döner.
    const sink = smooth(0, 0.5, f.hand);
    const dim = 1 - smooth(0.25, 0.9, f.hand);
    key.color.copy(KEY_DARK).lerp(KEY_DAY, f.theme);
    key.intensity = lerp(2.1, 1.85, f.theme) * dim;
    rim.color.copy(RIM_DARK).lerp(RIM_DAY, f.theme);
    rim.intensity = lerp(1.1, 0.78, f.theme) * dim;
    sky.color.copy(SKY_TOP_DARK).lerp(SKY_TOP_DAY, f.theme);
    sky.groundColor.copy(SKY_GROUND_DARK).lerp(SKY_GROUND_DAY, f.theme);
    sky.intensity = lerp(0.4, 0.85, f.theme) * dim;
    waterMat.uniforms.uTime!.value = t;

    const power = (1.1 + Math.max(0, react) * 0.4) * (1 - sink);
    doorLight.intensity = lerp(2.6, 1.4, f.theme) * power;

    const plaza = 1 - smooth(0.08, 0.36, f.heroOut);
    archGroup.visible = plaza > 0.02;
    archGroup.position.y = -(1 - plaza) * 1.4;
    archGroup.scale.set(1, Math.max(0.01, plaza), 1);

    motes.visible = plaza > 0.04;
    if (motes.visible) {
      motesMat.uniforms.uTime!.value = t;
      motesMat.uniforms.uAlpha!.value = plaza;
      motesMat.uniforms.uPx!.value = f.bufferH * f.camera.projectionMatrix.elements[5]! * 0.5;
    }

    // Kristal işaretler ve açık ışık eşiği rengi + animasyonu
    crystals.forEach((c, idx) => {
      c.position.y = 1.94 + Math.sin(t * 2.1 + idx * 1.6) * 0.055;
      c.rotation.y = t * 0.8 + idx * 0.9;
    });
    ledHold = Math.max(0, ledHold - dt);
    const baseLed = ledHold > 0 ? ledTone : targetAccent;
    beaconMat.color.lerp(baseLed, Math.min(1, dt * 10));
    beaconMat.emissive.lerp(baseLed, Math.min(1, dt * 10));
    beaconMat.emissiveIntensity = ledHold > 0 ? 1.95 : 1.15;
    thresholdBeamMat.color.copy(beaconMat.color);
    curtainMat.uniforms.uColor!.value.copy(beaconMat.color);
    curtainMat.uniforms.uTime!.value = t;

    live = plaza > 0.6;
    const tan = Math.tan((f.camera.fov * Math.PI) / 360) * 2;
    const tagH = Math.min(0.68, Math.max(0.28, (23 * tan * f.camera.position.distanceTo(CHECK)) / f.viewH));
    const cs = crowd.update({ t, dt, crowd: plaza, ray: f.ray, portrait: f.portrait, story, lang: f.lang, tagH, touch: f.touch });

    // Kullanıcı birini duvarın üstünden sürüklerken ışık kristalleri ve perde canlı uyarı verir!
    let curtainOp = cs.inspecting || ledHold > 0 ? 0.45 : 0.18;
    if (cs.holdingOverBorder) {
      beaconMat.color.setHex(cs.heldOk ? 0x22c55e : 0xef4444);
      beaconMat.emissive.setHex(cs.heldOk ? 0x22c55e : 0xef4444);
      beaconMat.emissiveIntensity = 2.0 + Math.sin(t * 14) * 0.5;
      thresholdBeamMat.color.copy(beaconMat.color);
      curtainMat.uniforms.uColor!.value.copy(beaconMat.color);
      curtainOp = 0.48 + Math.sin(t * 14) * 0.12;
    }
    curtainMat.uniforms.uOpacity!.value = curtainOp;

    // ── Mızraklı Fedai Takip & Saldırı Mekaniği ──
    let spearPitch = 0;
    let spearRoll = -0.18 + Math.sin(t * 1.3) * 0.03;
    let spearX = 0.88;
    let spearZ = 0.25;
    let chaseYaw = 0;

    if (chase && plaza > 0.5) {
      chase.timer += dt;
      if (chase.phase === "dash") {
        const tgt = crowd.getTargetPos(chase.id);
        if (!tgt) {
          chase.phase = "return";
          chase.timer = 0;
        } else {
          const destX = tgt.x - 0.95;
          const destZ = tgt.z;
          const dx = destX - gPos.x;
          const dz = destZ - gPos.z;
          const dist = Math.hypot(dx, dz);
          const stepSp = Math.min(dist, dt * 11.5);
          if (dist > 0.02) {
            gPos.x += (dx / dist) * stepSp;
            gPos.z += (dz / dist) * stepSp;
          }
          chaseYaw = 0.35;
          spearPitch = Math.PI * 0.42;
          spearRoll = -Math.PI * 0.48;
          spearX = 0.98;
          spearZ = 0.55;
          if (dist < 0.35 || chase.timer > 1.1) {
            chase.phase = "strike";
            chase.timer = 0;
            crowd.strikePerson(chase.id);
          }
        }
      } else if (chase.phase === "strike") {
        const lungeK = Math.sin(Math.min(1, chase.timer / 0.26) * Math.PI);
        spearPitch = Math.PI * 0.46;
        spearRoll = -Math.PI * 0.48;
        spearX = 0.98 + lungeK * 0.9;
        spearZ = 0.55;
        if (chase.timer > 0.34) {
          chase.phase = "return";
          chase.timer = 0;
        }
      } else {
        const k = 1 - Math.exp(-dt * 6);
        gPos.lerp(POST, k);
        if (gPos.distanceTo(POST) < 0.06 || chase.timer > 1.2) {
          gPos.copy(POST);
          chase = null;
        }
      }
    } else {
      gPos.lerp(POST, Math.min(1, dt * 8));
      chase = null;
    }

    // Normal ret sırasında hızlı mızrak dürtmesi
    if (jab > 0 && !chase) {
      jab = Math.max(0, jab - dt / 0.45);
      const j = Math.sin((1 - jab) * Math.PI);
      spearPitch = j * 0.45;
      spearRoll = -0.18 - j * 1.1;
      spearX = 0.88 - j * 0.4;
      spearZ = 0.25 + j * 0.45;
    }

    spearGroup.visible = plaza > 0.08;
    spearGroup.scale.setScalar(plaza);
    spearGroup.position.set(spearX, -0.05, spearZ);
    spearGroup.rotation.set(spearPitch, 0, spearRoll);

    const gaze: [number, number] | null = chase ? [0.65, -0.45] : cs.inspecting ? [-0.65, -0.65] : null;
    react += (0 - react) * Math.min(1, dt * 2.6);
    nod = Math.max(0, nod - dt / 0.6);
    shake = Math.max(0, shake - dt / 0.65);
    inspect += ((gaze ? 1 : 0) - inspect) * Math.min(1, dt * 7);
    poked = Math.max(0, poked - dt / 0.75);
    blink -= dt;
    if (blink < -0.14) blink = 2.4 + Math.random() * 3;
    const land = smooth(0.06, 0.94, f.hand);
    const calm = 1 - smooth(0, 0.3, f.hand);
    const lookX = (gaze ? gaze[0] : f.px * 0.85 - 0.15) * calm;
    const lookY = (gaze ? gaze[1] : f.py * 0.75) * calm;
    eyeX += (lookX * 7 - eyeX) * Math.min(1, dt * 8);
    eyeY += (-lookY * 5 - eyeY) * Math.min(1, dt * 8);
    const lid = blink < 0 && calm > 0.5 ? 0.12 : 1 - Math.max(inspect * 0.4, chase ? 0.55 : 0, Math.min(1, shake * 2) * 0.5) + Math.sin(poked * Math.PI) * 0.22;
    eyes.scale.y = lid;
    eyes.position.set(eyeX, eyeY + EYE_Y * (1 - lid), 10);

    const sway = Math.sin(t * 0.85);
    const bob = Math.sin(t * 1.35) * 0.045;
    guardian.position.set(
      gPos.x + sway * 0.025 - (chase ? 0 : inspect * 0.08),
      HOVER + bob + Math.max(0, react) * 0.16 - (chase ? 0.18 : inspect * 0.04),
      gPos.z + (chase ? 0 : inspect * 0.12),
    );
    const heroYaw = -0.35 + chaseYaw;
    const turn = smooth(0.15, 1, f.heroOut) * (ACT_YAW - heroYaw);
    yawBase += (lookX * 0.24 + heroYaw + turn - yawBase) * Math.min(1, dt * 5);
    const up = 1 - smooth(0.15, 0.9, f.heroOut);
    pitchBase += (-lookY * 0.08 + inspect * 0.1 - up * 0.14 - pitchBase) * Math.min(1, dt * 4);
    guardian.rotation.y = yawBase + Math.sin((1 - shake) * Math.PI * 5) * 0.24 * shake;
    guardian.rotation.x = pitchBase + Math.sin((1 - nod) * Math.PI * 4) * 0.18 * nod;
    guardian.rotation.z = sway * 0.02 + (chase ? -0.18 : inspect * 0.04);

    const hop = Math.sin((1 - poked) * Math.PI) * (poked > 0 ? 1 : 0);
    guardian.position.y += hop * 0.28;
    guardian.rotation.z += Math.sin((1 - poked) * Math.PI * 2) * 0.14 * poked;

    if (land > 0) {
      guardian.position.lerp(f.land.pos, land);
      guardian.position.y += Math.sin(land * Math.PI) * 0.7;
      guardian.rotation.set(lerp(guardian.rotation.x, -Math.PI / 2, land), lerp(guardian.rotation.y, 0, land), lerp(guardian.rotation.z, 0, land));
    }
    guardian.scale.setScalar(lerp(1, f.land.size / 1.85, land));
    solid.scale.z = BIG * lerp(1, 0.08, smooth(0.55, 1, land));
    face.visible = land < 0.7;
    guardian.visible = f.hand < 0.985;
    guardianShadow.visible = land < 0.9;
    guardianShadow.position.set(guardian.position.x + 0.15, 0.015, guardian.position.z - 0.05);
    guardianShadow.scale.set(2.1 - bob * 3, 1, 0.95 - bob * 1.4).multiplyScalar(1 - land);

    // ── Parçacıklar (Act) ──
    solid.visible = !dusty;
    dust.visible = dusty;
    if (dusty) {
      dustMat.uniforms.uNoise!.value = noise;
      dustMat.uniforms.uTime!.value = t;
      dustMat.uniforms.uPx!.value = f.bufferH * f.camera.projectionMatrix.elements[5]! * 0.5;
      f.camera.getWorldDirection(camDir);
      plane.setFromNormalAndCoplanarPoint(camDir, guardian.position);
      ray.setFromCamera(ndc.set(f.px, f.py), f.camera);
      if (f.pointed && ray.ray.intersectPlane(plane, point)) dustMat.uniforms.uPoint!.value.copy(guardian.worldToLocal(point));
    }
    return { power };
  }

  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  function cam(f: DoorFrame) {
    const far = f.portrait ? 1.3 : 1;
    const k = smooth(0.15, 1, f.heroOut);
    const orbit = f.actOn ? f.act * 0.55 : 0;
    const plaza = f.portrait ? PLAZA.narrow : PLAZA.wide;
    let dist = f.portrait ? 19 : 23;
    let heroX = 0;
    let heroY = f.portrait ? 0.18 : 0.22;
    if (f.stage) {
      const tan = Math.tan((f.camera.fov * Math.PI) / 360) * 2;
      dist = Math.min(34, Math.max(13, plaza.h / (tan * f.stage.h), plaza.w / (tan * f.camera.aspect * f.stage.w)));
      heroX = f.stage.cx - 0.5;
      heroY = f.stage.cy - 0.5;
    }
    const ang = ACT_ANGLE + (orbit - 0.27) * 0.45 + Math.sin(f.t * 0.3) * 0.025;
    pos.set(
      lerp(plaza.x, POST.x + Math.cos(ang) * 7.4 * far, k),
      lerp(dist * Math.sin(ELEV), 1.6, k),
      lerp(plaza.z + dist * Math.cos(ELEV), POST.z + Math.sin(ang) * 7.4 * far, k),
    );
    if (f.pointed) {
      pos.x += f.px * 0.28 * (1 - k);
      pos.z -= f.py * 0.18 * (1 - k);
    }
    look.set(lerp(plaza.x, POST.x, k), lerp(0.55, HOVER, k), lerp(plaza.z, POST.z, k));
    return { pos, look, ox: lerp(heroX, f.portrait ? 0 : 0.21, k), oy: lerp(heroY, f.portrait ? 0.2 : 0, k) };
  }

  return {
    group,
    update,
    cam,
    knock,
    poke,
    hit,
    grab: crowd.grab,
    release: crowd.release,
    over: crowd.over,
    holding: crowd.holding,
    pool: new THREE.Vector3(BORDER_X + 0.5, 0, 0),
    dispose() {
      crowd.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}
