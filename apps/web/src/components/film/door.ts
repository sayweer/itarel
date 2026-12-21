import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MARK_PATH } from "../brand";
import { lerp, NOISE, noiseAt, smooth } from "./beats";
import { BORDER_X, buildCrowd, CHECK, type GuestEvent } from "./crowd";
import { paintRadial, type Fonts } from "./paint";
import { getStory, SCENARIO_ACCENT } from "./story";

/*
  Ege Alacakaranlığı — Asimetrik anıtsal sınır suru, nokta atışı mızrak ve Akdeniz-klasik iç avlu:
  - Uzak (kuzey, z < 0) duvarlar tam boy anıtsal ve mazgallı; yakın (güney, z > 0) duvarlar alçak kesitli parapet -> karakterler %100 görünür
  - İki burç pilonu (kuzey yüksek kule, güney alçak kaide) + kural rengi kristaller ve açık ışık eşiği
  - Sağ iç avluda klasik sütunlu pergola, iki katlı mermer çeşme ve su damlacıkları, turkuaz havuz, selviler, çiçek açmış begonvil/akasya, banklar, taş fenerler ve ateşböcekleri
  - Sınırda mızraklı tek itarel fedaisi: gerçek vektör->kuaterniyon hizalama ile mızrağın sivri çelik ucu hedefe saplanır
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
const ELEV = 0.62;
const PLAZA = { wide: { w: 14.8, h: 5.4, x: 0.75, z: -0.25 }, narrow: { w: 11.4, h: 5.4, x: 1.45, z: -0.05 } };
const ACT_ANGLE = 1.82;
const ACT_YAW = Math.PI / 2 - ACT_ANGLE;
const ORANGE = 0xd53e0f;
const PALETTE = ["#f5f0e8", "#b8a4ff", "#ffc83d", "#ff8fb8", "#7c97ff"];

const SKY_GROUND_DAY = new THREE.Color(0x3b2c26);
const SKY_GROUND_DARK = new THREE.Color(0x1a0d07);
const SKY_TOP_DAY = new THREE.Color(0xff9b5c);
const SKY_TOP_DARK = new THREE.Color(0xc9d2ff);
const KEY_DAY = new THREE.Color(0xffb76b);
const KEY_DARK = new THREE.Color(0xfff1e0);
const RIM_DAY = new THREE.Color(0xff7b42);
const RIM_DARK = new THREE.Color(0x9fb3ff);

const UP_VEC = new THREE.Vector3(0, 1, 0);
const REST_SPEAR_POS = new THREE.Vector3(0.88, -0.05, 0.25);
const REST_SPEAR_QUAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.04, 0, -0.18));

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

  // ── Işık (Ege Alacakaranlığı: sıcak altın ana ışık, serin alacakaranlık kenar ışığı, sığınak sıcaklığı) ──
  const key = new THREE.DirectionalLight(KEY_DAY.getHex(), 1.95);
  key.position.set(-4, 12, 9);
  const rim = new THREE.DirectionalLight(RIM_DAY.getHex(), 1.05);
  rim.position.set(-7, 7, -8);
  const doorLight = new THREE.PointLight(0xff9b52, 4, 12, 1.8);
  doorLight.position.set(BORDER_X + 0.5, 2.0, 0);
  const sanctuaryLight = new THREE.PointLight(0xffa64d, 6.0, 15, 1.6);
  sanctuaryLight.position.set(5.5, 2.4, -0.8);
  const sky = new THREE.HemisphereLight(SKY_TOP_DAY.getHex(), SKY_GROUND_DAY.getHex(), 0.92);
  group.add(key, rim, doorLight, sanctuaryLight, sky);

  // ── Asimetrik Anıtsal Sınır Suru (kuzey tam boy + mazgal, güney alçak kesitli parapet -> %100 görünürlük) ──
  const archGroup = new THREE.Group();
  const plinthMat = keep(new THREE.MeshStandardMaterial({ color: 0x3e3b3f, roughness: 0.94, metalness: 0.04 }));
  const stoneMat = keep(new THREE.MeshStandardMaterial({ color: 0xb39f84, roughness: 0.88, metalness: 0.02 }));
  const capMat = keep(new THREE.MeshStandardMaterial({ color: 0xd9cbb5, roughness: 0.8, metalness: 0.01 }));
  const bollardMat = keep(new THREE.MeshStandardMaterial({ color: 0x464a54, roughness: 0.94, metalness: 0.05 }));
  const slateMat = keep(new THREE.MeshStandardMaterial({ color: 0x262b36, roughness: 0.62, metalness: 0.3 }));
  const goldTrimMat = keep(new THREE.MeshStandardMaterial({ color: 0xc89d4c, roughness: 0.36, metalness: 0.65 }));

  const addWall = (x: number, z: number, len: number, thick: number, height: number, yaw = 0) => {
    const wall = new THREE.Group();
    wall.position.set(x, 0, z);
    wall.rotation.y = yaw;

    const plinthH = Math.min(0.16, height * 0.25);
    const plinth = new THREE.Mesh(keep(new THREE.BoxGeometry(len + 0.06, plinthH, thick + 0.1)), plinthMat);
    plinth.position.y = plinthH / 2;

    const body = new THREE.Mesh(keep(new THREE.BoxGeometry(len, height, thick)), stoneMat);
    body.position.y = height / 2;

    const capH = 0.08;
    const cap = new THREE.Mesh(keep(new THREE.BoxGeometry(len + 0.08, capH, thick + 0.08)), capMat);
    cap.position.y = height + capH / 2;

    wall.add(plinth, body, cap);
    archGroup.add(wall);
  };

  const addLowCurb = (x: number, z: number, len: number, thick: number, yaw = 0, posts = 3) => {
    const curb = new THREE.Group();
    curb.position.set(x, 0, z);
    curb.rotation.y = yaw;

    const plinth = new THREE.Mesh(keep(new THREE.BoxGeometry(len + 0.04, 0.08, thick + 0.08)), plinthMat);
    plinth.position.y = 0.04;
    const body = new THREE.Mesh(keep(new THREE.BoxGeometry(len, 0.16, thick)), stoneMat);
    body.position.y = 0.16;
    const cap = new THREE.Mesh(keep(new THREE.BoxGeometry(len + 0.06, 0.05, thick + 0.06)), capMat);
    cap.position.y = 0.265;
    curb.add(plinth, body, cap);

    // Alçak taş babalar (görüşü kesmeden mimari sınır verir)
    const postGeo = keep(new THREE.BoxGeometry(0.22, 0.34, thick + 0.06));
    const postCapGeo = keep(new THREE.BoxGeometry(0.28, 0.05, thick + 0.1));
    for (let i = 0; i < posts; i++) {
      const px = -len / 2 + 0.16 + (i / Math.max(1, posts - 1)) * (len - 0.32);
      const p = new THREE.Mesh(postGeo, stoneMat);
      p.position.set(px, 0.17, 0);
      const pc = new THREE.Mesh(postCapGeo, capMat);
      pc.position.set(px, 0.365, 0);
      curb.add(p, pc);
    }
    archGroup.add(curb);
  };

  // Kuzey (uzak, z < 0) ana sınır suru — tam boy anıtsal, payandalı ve mazgallı
  addWall(BORDER_X, -2.695, 0.62, 3.31, 1.16);
  for (const bz of [-3.55, -2.25]) {
    const bPlinth = new THREE.Mesh(keep(new THREE.BoxGeometry(0.98, 0.2, 0.44)), plinthMat);
    bPlinth.position.set(BORDER_X, 0.1, bz);
    const bBody = new THREE.Mesh(keep(new THREE.BoxGeometry(0.88, 1.2, 0.34)), stoneMat);
    bBody.position.set(BORDER_X, 0.6, bz);
    const bCap = new THREE.Mesh(keep(new THREE.BoxGeometry(0.96, 0.09, 0.42)), capMat);
    bCap.position.set(BORDER_X, 1.245, bz);
    archGroup.add(bPlinth, bBody, bCap);
  }
  const merlonGeo = keep(new THREE.BoxGeometry(0.36, 0.2, 0.34));
  const merlonCapGeo = keep(new THREE.BoxGeometry(0.4, 0.05, 0.38));
  for (const mz of [-4.15, -3.65, -3.0, -2.35, -1.7]) {
    const m = new THREE.Mesh(merlonGeo, stoneMat);
    m.position.set(BORDER_X, 1.34, mz);
    const mc = new THREE.Mesh(merlonCapGeo, capMat);
    mc.position.set(BORDER_X, 1.465, mz);
    archGroup.add(m, mc);
  }

  // Güney (yakın, z > 0) ana sınır suru — basamaklı alçak bağlantı + dış sur (karakterlerin önünü asla kapatmaz)
  addWall(BORDER_X, 1.735, 0.54, 0.63, 0.46);
  addWall(BORDER_X, 3.2, 0.58, 2.3, 0.76);
  const sBPlinth = new THREE.Mesh(keep(new THREE.BoxGeometry(0.9, 0.16, 0.42)), plinthMat);
  sBPlinth.position.set(BORDER_X, 0.08, 3.35);
  const sBBody = new THREE.Mesh(keep(new THREE.BoxGeometry(0.8, 0.8, 0.34)), stoneMat);
  sBBody.position.set(BORDER_X, 0.4, 3.35);
  const sBCap = new THREE.Mesh(keep(new THREE.BoxGeometry(0.88, 0.08, 0.4)), capMat);
  sBCap.position.set(BORDER_X, 0.84, 3.35);
  archGroup.add(sBPlinth, sBBody, sBCap);

  // Kuzey koridor ve V-huni duvarları (tam boy, karakterlerin arkasında güçlü çerçeve)
  const corrLen = 2.43;
  const corrMidX = -1.15 + corrLen / 2;
  addWall(corrMidX, -0.82, corrLen, 0.28, 0.86);
  const funDx = 3.25;
  const funDz = 2.04;
  const funLen = Math.hypot(funDx, funDz);
  const funYaw = Math.atan2(funDz, funDx);
  addWall(-2.775, -1.84, funLen, 0.3, 0.86, -funYaw);

  // Güney koridor ve V-huni duvarları (alçak kesitli parapet -> %100 baş-ayak görünürlük)
  addLowCurb(0.05, 0.84, 2.4, 0.26, 0, 3);
  addLowCurb(-2.775, 1.85, funLen, 0.26, funYaw, 4);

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

  // Asimetrik geçiş pilonları: kuzey yüksek burç kulesi + güney alçak kaide, tepelerinde kural rengi kristaller
  const beaconMat = keep(
    new THREE.MeshStandardMaterial({
      color: SCENARIO_ACCENT.holders,
      emissive: SCENARIO_ACCENT.holders,
      emissiveIntensity: 1.45,
      roughness: 0.2,
      metalness: 0.18,
    }),
  );
  const crystalGeo = keep(new THREE.OctahedronGeometry(0.17, 0));
  const crystals: { mesh: THREE.Mesh; baseY: number }[] = [];

  // Kuzey burç kulesi (z = -1.04)
  const npPlinth = new THREE.Mesh(keep(new THREE.BoxGeometry(0.98, 0.2, 0.9)), plinthMat);
  npPlinth.position.set(BORDER_X, 0.1, -1.04);
  const npBody = new THREE.Mesh(keep(new THREE.BoxGeometry(0.86, 1.62, 0.78)), stoneMat);
  npBody.position.set(BORDER_X, 0.81, -1.04);
  const npBand = new THREE.Mesh(keep(new THREE.BoxGeometry(0.9, 0.07, 0.82)), goldTrimMat);
  npBand.position.set(BORDER_X, 1.46, -1.04);
  const npCap = new THREE.Mesh(keep(new THREE.BoxGeometry(0.98, 0.12, 0.9)), capMat);
  npCap.position.set(BORDER_X, 1.66, -1.04);
  const npPed = new THREE.Mesh(keep(new THREE.BoxGeometry(0.44, 0.08, 0.44)), slateMat);
  npPed.position.set(BORDER_X, 1.76, -1.04);
  const nCrystal = new THREE.Mesh(crystalGeo, beaconMat);
  nCrystal.scale.set(0.88, 1.42, 0.88);
  nCrystal.position.set(BORDER_X, 2.04, -1.04);
  crystals.push({ mesh: nCrystal, baseY: 2.04 });
  archGroup.add(npPlinth, npBody, npBand, npCap, npPed, nCrystal);

  // Güney alçak kaide (z = +1.08) — denetim noktasındaki karakterin önünü asla kapatmaz
  const spPlinth = new THREE.Mesh(keep(new THREE.BoxGeometry(0.8, 0.12, 0.76)), plinthMat);
  spPlinth.position.set(BORDER_X, 0.06, 1.08);
  const spBody = new THREE.Mesh(keep(new THREE.BoxGeometry(0.72, 0.42, 0.68)), stoneMat);
  spBody.position.set(BORDER_X, 0.21, 1.08);
  const spCap = new THREE.Mesh(keep(new THREE.BoxGeometry(0.8, 0.07, 0.76)), capMat);
  spCap.position.set(BORDER_X, 0.455, 1.08);
  const spPed = new THREE.Mesh(keep(new THREE.BoxGeometry(0.36, 0.05, 0.36)), slateMat);
  spPed.position.set(BORDER_X, 0.515, 1.08);
  const sCrystal = new THREE.Mesh(crystalGeo, beaconMat);
  sCrystal.scale.set(0.68, 1.08, 0.68);
  sCrystal.position.set(BORDER_X, 0.76, 1.08);
  crystals.push({ mesh: sCrystal, baseY: 0.76 });
  archGroup.add(spPlinth, spBody, spCap, spPed, sCrystal);

  // Açık eşik: arduvaz eşik + ince ışık şeridi + saydam dikey ışık perdesi
  const sill = new THREE.Mesh(keep(new THREE.BoxGeometry(0.46, 0.03, 1.44)), slateMat);
  sill.position.set(BORDER_X, 0.015, 0);
  const thresholdBeamMat = keep(
    new THREE.MeshBasicMaterial({
      color: SCENARIO_ACCENT.holders,
      transparent: true,
      opacity: 0.96,
    }),
  );
  const thresholdBeam = new THREE.Mesh(keep(new THREE.BoxGeometry(0.085, 0.015, 1.38)), thresholdBeamMat);
  thresholdBeam.position.set(BORDER_X, 0.036, 0);

  const curtainMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(SCENARIO_ACCENT.holders) },
        uOpacity: { value: 0.2 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOpacity; uniform float uTime; varying vec2 vUv;
        void main(){
          float vert = (1.0 - smoothstep(0.0, 0.94, vUv.y)) * smoothstep(0.0, 0.06, vUv.y);
          float side = smoothstep(0.0, 0.08, vUv.x) * smoothstep(0.0, 0.08, 1.0 - vUv.x);
          float scan = 0.72 + 0.28 * sin(vUv.y * 22.0 - uTime * 3.8);
          float a = vert * side * uOpacity * scan;
          if (a < 0.005) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
    }),
  );
  const curtain = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.36, 1.28).rotateY(Math.PI / 2)), curtainMat);
  curtain.position.set(BORDER_X, 0.66, 0);
  archGroup.add(sill, thresholdBeam, curtain);

  // ── Sağ İç Avlu: Akdeniz-Klasik Sığınak (Sütunlu Pergola, İki Katlı Çeşme, Çiçeklikler, Banklar, Fenerler) ──
  const marbleCurbMat = keep(new THREE.MeshStandardMaterial({ color: 0xeee5d6, roughness: 0.74, metalness: 0.02 }));
  const marbleLightMat = keep(new THREE.MeshStandardMaterial({ color: 0xf5ede0, roughness: 0.68, metalness: 0.02 }));
  const turfMat = keep(new THREE.MeshStandardMaterial({ color: 0x3b6e44, roughness: 0.92, metalness: 0 }));
  const trunkMat = keep(new THREE.MeshStandardMaterial({ color: 0x5c432e, roughness: 0.92, metalness: 0 }));
  const cypressDarkMat = keep(new THREE.MeshStandardMaterial({ color: 0x25543a, roughness: 0.86, metalness: 0 }));
  const cypressLightMat = keep(new THREE.MeshStandardMaterial({ color: 0x346d4c, roughness: 0.84, metalness: 0 }));
  const shrubDarkMat = keep(new THREE.MeshStandardMaterial({ color: 0x3e7048, roughness: 0.88, metalness: 0 }));
  const shrubLightMat = keep(new THREE.MeshStandardMaterial({ color: 0x528859, roughness: 0.86, metalness: 0 }));
  const blossomMats = [
    keep(new THREE.MeshStandardMaterial({ color: 0xe86a52, roughness: 0.72, metalness: 0 })),
    keep(new THREE.MeshStandardMaterial({ color: 0xf2b34c, roughness: 0.72, metalness: 0 })),
    keep(new THREE.MeshStandardMaterial({ color: 0xf08ca4, roughness: 0.72, metalness: 0 })),
  ];

  // Klasik sütunlu pergola (z = -3.45, x = 3.6..7.8, toplam yükseklik ≤ 1.92)
  const stylobate = new THREE.Mesh(keep(new THREE.BoxGeometry(4.8, 0.18, 0.72)), marbleCurbMat);
  stylobate.position.set(5.7, 0.09, -3.45);
  const colShaftGeo = keep(new THREE.CylinderGeometry(0.105, 0.125, 1.36, 12));
  const colBaseGeo = keep(new THREE.CylinderGeometry(0.16, 0.175, 0.08, 12));
  const colCapGeo = keep(new THREE.BoxGeometry(0.32, 0.09, 0.32));
  archGroup.add(stylobate);
  for (let i = 0; i < 5; i++) {
    const cx = 3.6 + i * 1.05;
    const base = new THREE.Mesh(colBaseGeo, marbleLightMat);
    base.position.set(cx, 0.22, -3.45);
    const shaft = new THREE.Mesh(colShaftGeo, marbleLightMat);
    shaft.position.set(cx, 0.94, -3.45);
    const colCap = new THREE.Mesh(colCapGeo, goldTrimMat);
    colCap.position.set(cx, 1.66, -3.45);
    archGroup.add(base, shaft, colCap);
  }
  const architrave = new THREE.Mesh(keep(new THREE.BoxGeometry(4.92, 0.14, 0.42)), marbleLightMat);
  architrave.position.set(5.7, 1.775, -3.45);
  const pergolaSlatGeo = keep(new THREE.BoxGeometry(0.14, 0.065, 0.76));
  for (let i = 0; i < 9; i++) {
    const slat = new THREE.Mesh(pergolaSlatGeo, goldTrimMat);
    slat.position.set(3.55 + i * 0.538, 1.88, -3.45);
    archGroup.add(slat);
  }
  archGroup.add(architrave);

  // Botanik mermer çiçeklikler
  const addPlanter = (x: number, z: number, w: number, d: number) => {
    const curb = new THREE.Mesh(keep(new THREE.BoxGeometry(w, 0.2, d)), marbleCurbMat);
    curb.position.set(x, 0.1, z);
    const turf = new THREE.Mesh(keep(new THREE.BoxGeometry(w - 0.2, 0.04, d - 0.2)), turfMat);
    turf.position.set(x, 0.21, z);
    archGroup.add(curb, turf);
  };
  addPlanter(5.4, -2.82, 4.4, 0.64);
  addPlanter(5.6, 2.88, 4.8, 0.96);

  const addCypress = (x: number, z: number, s = 1) => {
    const tree = new THREE.Group();
    tree.position.set(x, 0.22, z);
    tree.scale.setScalar(s);
    const trunk = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.05, 0.075, 0.42, 7)), trunkMat);
    trunk.position.y = 0.21;
    const t1 = new THREE.Mesh(keep(new THREE.ConeGeometry(0.28, 0.82, 8)), cypressDarkMat);
    t1.position.y = 0.7;
    const t2 = new THREE.Mesh(keep(new THREE.ConeGeometry(0.22, 0.74, 8)), cypressLightMat);
    t2.position.y = 1.1;
    const t3 = new THREE.Mesh(keep(new THREE.ConeGeometry(0.14, 0.58, 8)), cypressLightMat);
    t3.position.y = 1.46;
    tree.add(trunk, t1, t2, t3);
    archGroup.add(tree);
  };
  // ── Gerçekçi 3D Orman Çam Ağaçları ve Yosunlu Kayalar (dış orman yolu + sığınak sırtı) ──
  const pineDeepMat = keep(new THREE.MeshStandardMaterial({ color: 0x1f3a28, roughness: 0.88, metalness: 0 }));
  const pineOliveMat = keep(new THREE.MeshStandardMaterial({ color: 0x2f4e2e, roughness: 0.86, metalness: 0 }));
  const pineSunMat = keep(new THREE.MeshStandardMaterial({ color: 0x4a6334, roughness: 0.84, metalness: 0 }));
  const boulderMat = keep(new THREE.MeshStandardMaterial({ color: 0x5b564b, roughness: 0.94, metalness: 0.02 }));
  const boulderMossMat = keep(new THREE.MeshStandardMaterial({ color: 0x3f5e34, roughness: 0.92, metalness: 0 }));
  const cedarTrunkGeo = keep(new THREE.CylinderGeometry(0.055, 0.11, 0.62, 7));
  const pineCone1 = keep(new THREE.ConeGeometry(0.46, 0.78, 7));
  const pineCone2 = keep(new THREE.ConeGeometry(0.37, 0.72, 7));
  const pineCone3 = keep(new THREE.ConeGeometry(0.27, 0.64, 7));
  const pineCone4 = keep(new THREE.ConeGeometry(0.16, 0.5, 7));
  const addPineTree = (x: number, z: number, s = 1, sunlit = false) => {
    const pine = new THREE.Group();
    pine.position.set(x, 0, z);
    pine.scale.setScalar(s);
    const trunk = new THREE.Mesh(cedarTrunkGeo, trunkMat);
    trunk.position.y = 0.31;
    const c1 = new THREE.Mesh(pineCone1, pineDeepMat);
    c1.position.y = 0.74;
    const c2 = new THREE.Mesh(pineCone2, sunlit ? pineOliveMat : pineDeepMat);
    c2.position.y = 1.15;
    c2.rotation.y = 0.45;
    const c3 = new THREE.Mesh(pineCone3, sunlit ? pineSunMat : pineOliveMat);
    c3.position.y = 1.54;
    c3.rotation.y = 0.9;
    const c4 = new THREE.Mesh(pineCone4, sunlit ? pineSunMat : pineOliveMat);
    c4.position.y = 1.88;
    c4.rotation.y = 1.3;
    pine.add(trunk, c1, c2, c3, c4);
    archGroup.add(pine);
  };
  const boulderGeo = keep(new THREE.DodecahedronGeometry(0.28, 0));
  const addBoulder = (x: number, z: number, s = 1) => {
    const b = new THREE.Mesh(boulderGeo, boulderMat);
    b.position.set(x, 0.14 * s, z);
    b.scale.set(1.25 * s, 0.68 * s, 1.0 * s);
    b.rotation.set(0.2, x * 1.1, 0.1);
    const moss = new THREE.Mesh(boulderGeo, boulderMossMat);
    moss.position.set(x + 0.04 * s, 0.24 * s, z - 0.03 * s);
    moss.scale.set(0.85 * s, 0.24 * s, 0.72 * s);
    archGroup.add(b, moss);
  };

  // Sol dış orman yolu kenarları (8 çam + 5 yosunlu kaya — kalabalık ve V-huni dışında)
  const leftPines: [number, number, number][] = [
    [-7.3, -3.55, 1.08],
    [-6.1, -3.95, 1.2],
    [-4.85, -3.55, 0.98],
    [-3.15, -3.75, 1.06],
    [-1.95, -3.15, 0.88],
    [-6.9, 3.45, 0.96],
    [-4.65, 3.65, 0.86],
    [-2.4, 3.35, 0.78],
  ];
  for (const [px, pz, ps] of leftPines) addPineTree(px, pz, ps, false);
  const leftBoulders: [number, number, number][] = [
    [-6.4, -2.9, 1.15],
    [-4.55, -2.95, 0.9],
    [-2.25, -2.62, 0.78],
    [-5.8, 3.05, 1.05],
    [-3.35, 2.95, 0.85],
  ];
  for (const [bx, bz, bs] of leftBoulders) addBoulder(bx, bz, bs);

  // Sağ sığınak sırtı ve açıklık kenarları (7 uzun gün batımı çamı)
  const rightPines: [number, number, number][] = [
    [2.7, -4.25, 1.16],
    [3.85, -4.35, 1.26],
    [5.1, -4.38, 1.32],
    [6.45, -4.32, 1.24],
    [7.75, -4.22, 1.18],
    [8.95, -3.65, 1.12],
    [8.55, 2.95, 0.94],
  ];
  for (const [px, pz, ps] of rightPines) addPineTree(px, pz, ps, true);

  addCypress(3.75, -2.82, 0.94);
  addCypress(5.05, -2.82, 1.06);
  addCypress(6.35, -2.82, 0.96);
  addCypress(7.25, -2.82, 0.88);
  addCypress(4.35, 2.88, 0.9);
  addCypress(6.85, 2.88, 1.02);

  const shrubGeo = keep(new THREE.IcosahedronGeometry(0.25, 1));
  const shrubs: [number, number, number, boolean][] = [
    [3.35, -2.76, 0.85, true],
    [4.42, -2.8, 1.05, false],
    [5.72, -2.8, 0.96, true],
    [6.85, -2.82, 0.84, false],
    [7.48, -2.76, 0.78, true],
    [3.68, 2.82, 0.96, false],
    [4.95, 2.88, 1.12, true],
    [5.72, 2.82, 0.9, false],
    [6.28, 2.9, 1.04, true],
    [7.48, 2.84, 0.88, false],
  ];
  for (const [sx, sz, ss, alt] of shrubs) {
    const sh = new THREE.Mesh(shrubGeo, alt ? shrubLightMat : shrubDarkMat);
    sh.position.set(sx, 0.22 + 0.13 * ss, sz);
    sh.scale.set(1.12 * ss, 0.76 * ss, 1.02 * ss);
    archGroup.add(sh);
  }

  // 14 begonvil ve altın akasya çiçek demeti (yeşilliklerde ve sütun diplerinde)
  const blossomGeo = keep(new THREE.DodecahedronGeometry(0.11, 0));
  const blossoms: [number, number, number, number, number][] = [
    [3.36, 0.44, -2.72, 0, 1.0],
    [4.44, 0.46, -2.74, 1, 1.12],
    [5.75, 0.45, -2.72, 2, 0.95],
    [6.82, 0.43, -2.75, 0, 0.98],
    [7.45, 0.42, -2.7, 1, 0.88],
    [3.6, 0.42, -3.2, 2, 0.92],
    [7.8, 0.42, -3.2, 0, 0.96],
    [3.72, 0.44, 2.74, 0, 1.08],
    [4.88, 0.47, 2.78, 1, 1.14],
    [5.12, 0.4, 2.96, 2, 0.86],
    [5.76, 0.43, 2.72, 0, 0.94],
    [6.24, 0.46, 2.8, 1, 1.05],
    [7.42, 0.44, 2.76, 2, 0.92],
    [4.62, 0.38, -2.9, 2, 0.82],
  ];
  for (const [bx, by, bz, mIdx, bs] of blossoms) {
    const bl = new THREE.Mesh(blossomGeo, blossomMats[mIdx]!);
    bl.position.set(bx, by, bz);
    bl.scale.setScalar(bs);
    archGroup.add(bl);
  }

  // İki katlı mermer çeşme ve altın şeritli turkuaz-gök yansımalı havuz (x = 5.3, z = -1.72)
  const poolX = 5.3;
  const poolZ = -1.72;
  const poolBorder = new THREE.Mesh(keep(new THREE.BoxGeometry(3.38, 0.16, 1.04)), marbleLightMat);
  poolBorder.position.set(poolX, 0.08, poolZ);
  const poolTrim = new THREE.Mesh(keep(new THREE.BoxGeometry(3.12, 0.025, 0.78)), goldTrimMat);
  poolTrim.position.set(poolX, 0.164, poolZ);
  const waterMat = keep(
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv;
        void main(){
          float r1 = sin(vUv.x * 28.0 + uTime * 1.6) * cos(vUv.y * 15.0 - uTime * 1.2);
          float r2 = sin((vUv.x + vUv.y) * 21.0 - uTime * 1.05);
          float caustic = smoothstep(-0.45, 0.92, (r1 + r2) * 0.5);
          vec3 deep = vec3(0.08, 0.25, 0.28);
          vec3 sunsetRef = vec3(0.92, 0.46, 0.16);
          vec3 col = mix(deep, sunsetRef, caustic * 0.62 + 0.16);
          float ring = abs(length((vUv - 0.5) * vec2(3.0, 1.0)) - fract(uTime * 0.42) * 0.85);
          col += vec3(0.98, 0.72, 0.36) * (1.0 - smoothstep(0.0, 0.06, ring)) * 0.36;
          float spark = pow(max(0.0, sin(vUv.x * 54.0 - uTime * 2.0) * cos(vUv.y * 28.0 + uTime * 1.5)), 12.0);
          col += vec3(1.0, 0.84, 0.48) * spark * 0.72;
          float rim = smoothstep(0.0, 0.1, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
          col *= mix(0.68, 1.0, rim);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  const water = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.96, 0.68).rotateX(-Math.PI / 2)), waterMat);
  water.position.set(poolX, 0.178, poolZ);

  // Merkezi iki katlı mermer çeşme
  const fBase = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.18, 0.24, 0.34, 10)), marbleLightMat);
  fBase.position.set(poolX, 0.3, poolZ);
  const fBowl1 = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.36, 0.16, 0.11, 12)), marbleLightMat);
  fBowl1.position.set(poolX, 0.48, poolZ);
  const fCol = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.09, 0.11, 0.24, 10)), marbleLightMat);
  fCol.position.set(poolX, 0.63, poolZ);
  const fBowl2 = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.22, 0.1, 0.08, 12)), marbleLightMat);
  fBowl2.position.set(poolX, 0.76, poolZ);
  const fFinial = new THREE.Mesh(keep(new THREE.ConeGeometry(0.075, 0.16, 8)), goldTrimMat);
  fFinial.position.set(poolX, 0.87, poolZ);
  archGroup.add(poolBorder, poolTrim, water, fBase, fBowl1, fCol, fBowl2, fFinial);

  // İki oyma mermer bank ((4.4, 2.14) ve (6.9, 2.14))
  for (const bx of [4.4, 6.9]) {
    const bz = 2.14;
    const seat = new THREE.Mesh(keep(new THREE.BoxGeometry(0.96, 0.08, 0.32)), marbleLightMat);
    seat.position.set(bx, 0.28, bz);
    const legL = new THREE.Mesh(keep(new THREE.BoxGeometry(0.12, 0.24, 0.28)), marbleCurbMat);
    legL.position.set(bx - 0.34, 0.12, bz);
    const legR = new THREE.Mesh(keep(new THREE.BoxGeometry(0.12, 0.24, 0.28)), marbleCurbMat);
    legR.position.set(bx + 0.34, 0.12, bz);
    archGroup.add(seat, legL, legR);
  }

  // 3 sıcak taş fener (x = 3.15, 5.65, 8.1, z = +2.02)
  const lanternGlowMat = keep(
    new THREE.MeshStandardMaterial({
      color: 0xffd584,
      emissive: 0xffb242,
      emissiveIntensity: 1.85,
      roughness: 0.24,
    }),
  );
  for (const lx of [3.15, 5.65, 8.1]) {
    const lz = 2.02;
    const base = new THREE.Mesh(keep(new THREE.BoxGeometry(0.28, 0.08, 0.28)), marbleCurbMat);
    base.position.set(lx, 0.04, lz);
    const post = new THREE.Mesh(keep(new THREE.BoxGeometry(0.13, 0.4, 0.13)), stoneMat);
    post.position.set(lx, 0.28, lz);
    const core = new THREE.Mesh(keep(new THREE.BoxGeometry(0.17, 0.19, 0.17)), lanternGlowMat);
    core.position.set(lx, 0.575, lz);
    const roof = new THREE.Mesh(keep(new THREE.ConeGeometry(0.25, 0.16, 4)), capMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(lx, 0.745, lz);
    archGroup.add(base, post, core, roof);
  }

  // Sabit mimari parça parça çizilmez: aynı malzemeyi paylaşan gövdeler tek geometriye kaynar (yüzlerce
  // çizim çağrısı malzeme sayısına iner). Kıpırdayan kristaller ile saydam ve gölgelendiricili yüzeyler yerinde kalır.
  archGroup.updateMatrixWorld(true);
  const fused = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const still: THREE.Mesh[] = [];
  archGroup.traverse((obj) => {
    const mesh = obj as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!mesh.isMesh || !mesh.material.isMeshStandardMaterial || mesh.material.transparent || crystals.some((c) => c.mesh === mesh)) return;
    const part = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    part.deleteAttribute("uv");
    part.applyMatrix4(mesh.matrixWorld);
    fused.set(mesh.material, [...(fused.get(mesh.material) ?? []), part]);
    still.push(mesh);
  });
  still.forEach((mesh) => mesh.removeFromParent());
  fused.forEach((parts, material) => {
    archGroup.add(new THREE.Mesh(keep(mergeGeometries(parts)), material));
    parts.forEach((part) => part.dispose());
  });
  group.add(archGroup);

  // Çeşmeden fışkıran 28 parıltılı su damlacığı (parabolik yay)
  const DROP_COUNT = 28;
  const dropPhase = new Float32Array(DROP_COUNT);
  const dropAngle = new Float32Array(DROP_COUNT);
  const dropDummy = new Float32Array(DROP_COUNT * 3);
  for (let i = 0; i < DROP_COUNT; i++) {
    dropPhase[i] = i / DROP_COUNT;
    dropAngle[i] = (i * 2.39996) % (Math.PI * 2);
    dropDummy[i * 3] = poolX;
    dropDummy[i * 3 + 1] = 0.85;
    dropDummy[i * 3 + 2] = poolZ;
  }
  const dropsGeo = keep(new THREE.BufferGeometry());
  dropsGeo.setAttribute("position", new THREE.BufferAttribute(dropDummy, 3));
  dropsGeo.setAttribute("aPhase", new THREE.BufferAttribute(dropPhase, 1));
  dropsGeo.setAttribute("aAngle", new THREE.BufferAttribute(dropAngle, 1));
  const dropsMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uAlpha: { value: 1 },
        uPx: { value: 800 },
        uOrigin: { value: new THREE.Vector3(poolX, 0.94, poolZ) },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase; attribute float aAngle;
        uniform float uTime; uniform float uPx; uniform vec3 uOrigin;
        varying float vLife;
        void main(){
          float p = fract(uTime * 0.95 + aPhase);
          float r = p * 0.42;
          vec3 pos = uOrigin + vec3(cos(aAngle) * r, 0.56 * p - 1.32 * p * p, sin(aAngle) * r * 0.72);
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(2.0, (0.065 * (1.0 - p * 0.35)) * uPx / -mv.z);
          vLife = sin(p * 3.14159);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha;
        varying float vLife;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = (1.0 - smoothstep(0.18, 0.5, d)) * vLife * uAlpha * 0.9;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.76, 0.96, 1.0, a);
        }`,
    }),
  );
  const drops = new THREE.Points(dropsGeo, dropsMat);
  group.add(drops);

  // Sağ iç avluda süzülen 55 altın gün batımı poleni / ateşböceği zerresi
  const MOTE_COUNT = 55;
  const moteBase = new Float32Array(MOTE_COUNT * 3);
  const motePhase = new Float32Array(MOTE_COUNT);
  for (let i = 0; i < MOTE_COUNT; i++) {
    moteBase[i * 3] = 2.1 + Math.random() * 7.7;
    moteBase[i * 3 + 1] = 0.3 + Math.random() * 2.4;
    moteBase[i * 3 + 2] = -3.4 + Math.random() * 6.4;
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
          float drift = fract(uTime * 0.055 + aPhase * 0.159);
          vec3 p = position;
          p.y = 0.28 + drift * 2.25;
          p.x += sin(uTime * 0.72 + aPhase) * 0.2;
          p.z += cos(uTime * 0.58 + aPhase * 1.3) * 0.18;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(2.2, (0.095 + 0.05 * sin(uTime * 1.8 + aPhase)) * uPx / -mv.z);
          vTwinkle = sin(drift * 3.14159) * (0.65 + 0.35 * sin(uTime * 2.4 + aPhase * 2.0));
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha;
        varying float vTwinkle;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = (1.0 - smoothstep(0.12, 0.5, d)) * vTwinkle * uAlpha * 0.9;
          if (a < 0.01) discard;
          gl_FragColor = vec4(1.0, 0.84, 0.44, a);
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

  // Mızrak (+Y ekseninde sivri elmas çelik uç: y = -1.15 .. +1.68)
  const spearGroup = new THREE.Group();
  spearGroup.position.copy(REST_SPEAR_POS);
  spearGroup.quaternion.copy(REST_SPEAR_QUAT);
  const shaftMat = keep(new THREE.MeshStandardMaterial({ color: 0x20232b, roughness: 0.42, metalness: 0.68 }));
  const guardGoldMat = keep(new THREE.MeshStandardMaterial({ color: 0xe4b853, roughness: 0.28, metalness: 0.85 }));
  const bladeMat = keep(new THREE.MeshStandardMaterial({ color: 0xf2f6fc, roughness: 0.16, metalness: 0.92 }));
  const pennantMat = keep(new THREE.MeshStandardMaterial({ color: SCENARIO_ACCENT.holders, roughness: 0.68, side: THREE.DoubleSide }));
  const shaft = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.032, 0.038, 2.17, 10)), shaftMat);
  shaft.position.y = -0.065;
  const collar = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.058, 0.05, 0.1, 10)), guardGoldMat);
  collar.position.y = 1.04;
  const crossguard = new THREE.Mesh(keep(new THREE.BoxGeometry(0.24, 0.042, 0.048)), guardGoldMat);
  crossguard.position.y = 1.04;
  const bladeUpper = new THREE.Mesh(keep(new THREE.ConeGeometry(0.11, 0.58, 4)), bladeMat);
  bladeUpper.scale.set(1, 1, 0.36);
  bladeUpper.position.y = 1.39;
  const bladeBase = new THREE.Mesh(keep(new THREE.ConeGeometry(0.11, 0.14, 4)), bladeMat);
  bladeBase.rotation.z = Math.PI;
  bladeBase.scale.set(1, 1, 0.36);
  bladeBase.position.y = 1.09;
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0);
  flagShape.lineTo(-0.56, 0.14);
  flagShape.lineTo(-0.4, -0.02);
  flagShape.lineTo(-0.58, -0.2);
  flagShape.lineTo(0, -0.34);
  flagShape.closePath();
  const pennant = new THREE.Mesh(keep(new THREE.ShapeGeometry(flagShape)), pennantMat);
  pennant.position.set(-0.02, 0.94, 0);
  spearGroup.add(shaft, collar, crossguard, bladeUpper, bladeBase, pennant);
  guardian.add(solid, spearGroup);
  guardian.position.copy(POST);

  const guardianQuat = new THREE.Quaternion();
  const invGuardianQuat = new THREE.Quaternion();
  const spearOriginWorld = new THREE.Vector3();
  const spearDirWorld = new THREE.Vector3();
  const spearDirLocal = new THREE.Vector3();
  const aimQuat = new THREE.Quaternion();
  const targetSpearQuat = new THREE.Quaternion();
  const targetSpearPos = new THREE.Vector3();
  const curSpearPos = REST_SPEAR_POS.clone();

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

    // Devir: bitiş perdesinin arkasında (heroOut > 0.76) sahne dağılmadan yumuşakça iner ve koyu perdeye geçer.
    const sink = smooth(0, 0.5, f.hand);
    const dim = 1 - smooth(0.25, 0.9, f.hand);
    const plaza = 1 - smooth(0.76, 0.96, f.heroOut);
    key.color.copy(KEY_DARK).lerp(KEY_DAY, f.theme);
    key.intensity = lerp(2.1, 1.95, f.theme) * dim;
    rim.color.copy(RIM_DARK).lerp(RIM_DAY, f.theme);
    rim.intensity = lerp(1.1, 1.05, f.theme) * dim;
    sky.color.copy(SKY_TOP_DARK).lerp(SKY_TOP_DAY, f.theme);
    sky.groundColor.copy(SKY_GROUND_DARK).lerp(SKY_GROUND_DAY, f.theme);
    sky.intensity = lerp(0.4, 0.92, f.theme) * dim;
    sanctuaryLight.intensity = lerp(0, 6.0, f.theme) * plaza * dim;
    waterMat.uniforms.uTime!.value = t;

    const power = (1.1 + Math.max(0, react) * 0.4) * (1 - sink);
    doorLight.intensity = lerp(2.6, 1.6, f.theme) * power;

    archGroup.visible = plaza > 0.02;
    archGroup.position.y = plaza < 0.98 ? -(1 - plaza) * 1.4 : 0;
    archGroup.scale.set(1, 1, 1);

    drops.visible = plaza > 0.04;
    if (drops.visible) {
      dropsMat.uniforms.uTime!.value = t;
      dropsMat.uniforms.uAlpha!.value = plaza;
      dropsMat.uniforms.uPx!.value = f.bufferH * f.camera.projectionMatrix.elements[5]! * 0.5;
    }

    motes.visible = plaza > 0.04;
    if (motes.visible) {
      motesMat.uniforms.uTime!.value = t;
      motesMat.uniforms.uAlpha!.value = plaza;
      motesMat.uniforms.uPx!.value = f.bufferH * f.camera.projectionMatrix.elements[5]! * 0.5;
    }

    // Kristal işaretler ve açık ışık eşiği rengi + animasyonu
    crystals.forEach(({ mesh, baseY }, idx) => {
      mesh.position.y = baseY + Math.sin(t * 2.1 + idx * 1.6) * 0.05;
      mesh.rotation.y = t * 0.8 + idx * 0.9;
    });
    ledHold = Math.max(0, ledHold - dt);
    const baseLed = ledHold > 0 ? ledTone : targetAccent;
    beaconMat.color.lerp(baseLed, Math.min(1, dt * 10));
    beaconMat.emissive.lerp(baseLed, Math.min(1, dt * 10));
    beaconMat.emissiveIntensity = ledHold > 0 ? 2.1 : 1.45;
    thresholdBeamMat.color.copy(beaconMat.color);
    curtainMat.uniforms.uColor!.value.copy(beaconMat.color);
    curtainMat.uniforms.uTime!.value = t;

    live = plaza > 0.6;
    const tan = Math.tan((f.camera.fov * Math.PI) / 360) * 2;
    const tagH = Math.min(0.68, Math.max(0.28, (23 * tan * f.camera.position.distanceTo(CHECK)) / f.viewH));
    const cs = crowd.update({ t, dt, crowd: plaza, ray: f.ray, portrait: f.portrait, story, lang: f.lang, tagH, touch: f.touch });

    // Kullanıcı birini duvarın üstünden sürüklerken ışık kristalleri ve perde canlı uyarı verir!
    let curtainOp = cs.inspecting || ledHold > 0 ? 0.45 : 0.2;
    if (cs.holdingOverBorder) {
      beaconMat.color.setHex(cs.heldOk ? 0x22c55e : 0xef4444);
      beaconMat.emissive.setHex(cs.heldOk ? 0x22c55e : 0xef4444);
      beaconMat.emissiveIntensity = 2.15 + Math.sin(t * 14) * 0.5;
      thresholdBeamMat.color.copy(beaconMat.color);
      curtainMat.uniforms.uColor!.value.copy(beaconMat.color);
      curtainOp = 0.48 + Math.sin(t * 14) * 0.12;
    }
    curtainMat.uniforms.uOpacity!.value = curtainOp;

    // ── Mızraklı Fedai Takip Durumu ──
    let chaseYaw = 0;
    let aimTarget: { x: number; y: number; z: number; thrust: number; slerpK: number } | null = null;

    if (chase && plaza > 0.5) {
      chase.timer += dt;
      if (chase.phase === "dash") {
        const tgt = crowd.getTargetPos(chase.id);
        if (!tgt) {
          chase.phase = "return";
          chase.timer = 0;
        } else {
          const destX = tgt.x - 1.45;
          const destZ = tgt.z - 0.25;
          const dx = destX - gPos.x;
          const dz = destZ - gPos.z;
          const dist = Math.hypot(dx, dz);
          const stepSp = Math.min(dist, dt * 11.5);
          if (dist > 0.02) {
            gPos.x += (dx / dist) * stepSp;
            gPos.z += (dz / dist) * stepSp;
          }
          chaseYaw = 0.45;
          aimTarget = { x: tgt.x, y: 0.7, z: tgt.z, thrust: 0.12, slerpK: Math.min(1, dt * 18) };
          if (dist < 0.35 || chase.timer > 1.1) {
            chase.phase = "strike";
            chase.timer = 0;
            crowd.strikePerson(chase.id);
          }
        }
      } else if (chase.phase === "strike") {
        const tgt = crowd.getTargetPos(chase.id);
        const lungeK = Math.sin(Math.min(1, chase.timer / 0.26) * Math.PI);
        chaseYaw = 0.45;
        aimTarget = {
          x: tgt ? tgt.x : gPos.x + 1.45,
          y: 0.7,
          z: tgt ? tgt.z : gPos.z + 0.25,
          thrust: lungeK * 1.05,
          slerpK: Math.min(1, dt * 24),
        };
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

    // Normal ret sırasında hızlı mızrak dürtmesi (sivri uç doğrudan CHECK noktasına!)
    if (jab > 0 && !chase) {
      jab = Math.max(0, jab - dt / 0.46);
      const j = Math.sin((1 - jab) * Math.PI);
      aimTarget = { x: CHECK.x, y: 0.68, z: CHECK.z, thrust: j * 0.78, slerpK: Math.min(1, dt * 26) };
    }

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

    // ÖNCE fedainin konum ve yönelimini hesapla (mızrak kuaterniyon hedeflemesi buna göre yapılır)
    const sway = Math.sin(t * 0.85);
    const bob = Math.sin(t * 1.35) * 0.045;
    guardian.position.set(
      gPos.x + sway * 0.025 - (chase ? 0 : inspect * 0.08),
      HOVER + bob + Math.max(0, react) * 0.16 - (chase ? 0.18 : inspect * 0.04),
      gPos.z + (chase ? 0 : inspect * 0.12),
    );
    const heroYaw = -0.35 + chaseYaw;
    const turn = smooth(0.74, 1, f.heroOut) * (ACT_YAW - heroYaw);
    yawBase += (lookX * 0.24 + heroYaw + turn - yawBase) * Math.min(1, dt * 5);
    const up = 1 - smooth(0.74, 0.96, f.heroOut);
    pitchBase += (-lookY * 0.08 + inspect * 0.1 - up * 0.14 - pitchBase) * Math.min(1, dt * 4);
    guardian.rotation.y = yawBase + Math.sin((1 - shake) * Math.PI * 5) * 0.24 * shake;
    guardian.rotation.x = pitchBase + Math.sin((1 - nod) * Math.PI * 4) * 0.18 * nod;
    guardian.rotation.z = sway * 0.02 + (chase ? -0.18 : inspect * 0.04);

    const hop = Math.sin((1 - poked) * Math.PI) * (poked > 0 ? 1 : 0);
    guardian.position.y += hop * 0.28;
    guardian.rotation.z += Math.sin((1 - poked) * Math.PI * 2) * 0.14 * poked;

    // Gerçek vektör -> kuaterniyon mızrak hizalama: sivri çelik uç (+Y) her zaman doğrudan hedefe bakar!
    guardianQuat.setFromEuler(guardian.rotation);
    invGuardianQuat.copy(guardianQuat).invert();
    if (aimTarget) {
      spearOriginWorld.copy(REST_SPEAR_POS).applyQuaternion(guardianQuat).add(guardian.position);
      spearDirWorld.set(aimTarget.x - spearOriginWorld.x, aimTarget.y - spearOriginWorld.y, aimTarget.z - spearOriginWorld.z);
      if (spearDirWorld.lengthSq() > 1e-5) {
        spearDirWorld.normalize();
        spearDirLocal.copy(spearDirWorld).applyQuaternion(invGuardianQuat).normalize();
        aimQuat.setFromUnitVectors(UP_VEC, spearDirLocal);
        spearGroup.quaternion.slerp(aimQuat, aimTarget.slerpK);
        targetSpearPos.copy(REST_SPEAR_POS).addScaledVector(spearDirLocal, aimTarget.thrust);
        curSpearPos.lerp(targetSpearPos, Math.min(1, dt * 28));
      }
    } else {
      targetSpearQuat.copy(REST_SPEAR_QUAT);
      const idleTilt = Math.sin(t * 1.3) * 0.028;
      aimQuat.setFromEuler(new THREE.Euler(idleTilt * 0.6, 0, idleTilt));
      targetSpearQuat.multiply(aimQuat);
      spearGroup.quaternion.slerp(targetSpearQuat, Math.min(1, dt * 9));
      curSpearPos.lerp(REST_SPEAR_POS, Math.min(1, dt * 10));
    }
    pennant.rotation.y = Math.sin(t * 3.4) * 0.2 + Math.sin(t * 7.2) * 0.05;
    spearGroup.visible = plaza > 0.08;
    spearGroup.scale.setScalar(plaza);
    spearGroup.position.copy(curSpearPos);

    if (land > 0) {
      guardian.position.lerp(f.land.pos, land);
      guardian.position.y += Math.sin(land * Math.PI) * 0.7;
      guardian.rotation.set(lerp(guardian.rotation.x, -Math.PI / 2, land), lerp(guardian.rotation.y, 0, land), lerp(guardian.rotation.z, 0, land));
    }
    // Keep the mark near its apparent size on the lid throughout the camera handoff.
    const markScale = lerp(1, f.portrait ? 0.52 : 0.42, smooth(0.76, 1, f.heroOut));
    guardian.scale.setScalar(lerp(markScale, f.land.size / 1.85, land));
    solid.scale.z = BIG * lerp(1, 0.08, smooth(0.55, 1, land));
    face.visible = land < 0.7;
    guardian.visible = f.hand < 0.985;
    guardianShadow.visible = land < 0.9;
    guardianShadow.position.set(guardian.position.x + 0.15, 0.015, guardian.position.z - 0.05);
    guardianShadow.scale.set(2.1 - bob * 3, 1, 0.95 - bob * 1.4).multiplyScalar(markScale * (1 - land));

    // ── Parçacık dağılması kapalı: fedai her zaman tek parça heykelimsi 3D olarak kalır ve dizüstü kapağına konar ──
    void noise;
    void dusty;
    solid.visible = true;
    dust.visible = false;
    return { power };
  }

  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  function cam(f: DoorFrame) {
    const far = f.portrait ? 1.3 : 1;
    const k = smooth(0.74, 1, f.heroOut);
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
    return { pos, look, ox: lerp(heroX, 0, k), oy: lerp(heroY, 0, k) };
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
