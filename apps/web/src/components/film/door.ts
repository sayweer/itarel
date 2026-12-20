import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import { MARK_PATH } from "../brand";
import { lerp, NOISE, noiseAt, smooth } from "./beats";
import { BORDER_X, buildCrowd, CHECK, type GuestEvent } from "./crowd";
import { paintRadial, type Fonts } from "./paint";
import { getStory, SCENARIO_ACCENT } from "./story";

/*
  İki avlulu kireçtaşı sınır kapısı:
  - Soldan sağa V-hunili taş duvarlar ve anıtsal bölme duvarı
  - Geçişte metal tarayıcı kapı ve eşik şeridi
  - Sağ iç avluda yansımalı süs havuzu
  - Kapının yanında mızraklı tek itarel fedaisi:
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

const SKY_GROUND_DAY = new THREE.Color(0xd8c8b0);
const SKY_GROUND_DARK = new THREE.Color(0x1a0d07);
const SKY_TOP_DAY = new THREE.Color(0xfffaf0);
const SKY_TOP_DARK = new THREE.Color(0xc9d2ff);
const KEY_DAY = new THREE.Color(0xfff6e8);
const KEY_DARK = new THREE.Color(0xfff1e0);
const RIM_DAY = new THREE.Color(0xc6d8ff);
const RIM_DARK = new THREE.Color(0x9fb3ff);

function radialTexture(color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  paintRadial(c.getContext("2d")!, 128, color);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function hazardTexture() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const x = c.getContext("2d")!;
  x.fillStyle = "#262523";
  x.fillRect(0, 0, 256, 64);
  x.fillStyle = "#d9a230";
  for (let i = -64; i < 320; i += 32) {
    x.beginPath();
    x.moveTo(i, 64);
    x.lineTo(i + 16, 64);
    x.lineTo(i + 32, 0);
    x.lineTo(i + 16, 0);
    x.closePath();
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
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

  // ── Anıtsal İki Avlulu Kireçtaşı Mimari ──
  const archGroup = new THREE.Group();
  const stoneMat = keep(new THREE.MeshStandardMaterial({ color: 0xded2be, roughness: 0.9, metalness: 0.02 }));
  const capMat = keep(new THREE.MeshStandardMaterial({ color: 0xe9e0d0, roughness: 0.84, metalness: 0.01 }));

  const addWall = (x: number, z: number, len: number, thick: number, height: number, yaw = 0) => {
    const w = new THREE.Mesh(keep(new THREE.BoxGeometry(len, height, thick)), stoneMat);
    w.position.set(x, height / 2, z);
    w.rotation.y = yaw;
    const cap = new THREE.Mesh(keep(new THREE.BoxGeometry(len + 0.04, 0.07, thick + 0.06)), capMat);
    cap.position.set(x, height + 0.035, z);
    cap.rotation.y = yaw;
    archGroup.add(w, cap);
  };

  // Ana sınır bölme duvarı (x = 1.65) — üstte başlığın arkasını temiz bırakmak için ölçülü uzunlukta
  addWall(BORDER_X, -4.18, 0.48, 7.0, 0.78);
  addWall(BORDER_X, 4.18, 0.48, 7.0, 0.78);

  // Tek sıra dar taş koridor duvarları (-1.15 -> 1.38)
  const corrLen = 2.54;
  const corrMidX = -1.15 + corrLen / 2;
  addWall(corrMidX, -0.78, corrLen, 0.24, 0.72);
  addWall(corrMidX, 0.78, corrLen, 0.24, 0.72);

  // Açılı V-huni duvarları (-4.40, ±2.86) -> (-1.15, ±0.78)
  const funDx = 3.25;
  const funDz = 2.08;
  const funLen = Math.hypot(funDx, funDz);
  const funYaw = Math.atan2(funDz, funDx);
  addWall(-2.775, -1.82, funLen, 0.26, 0.72, -funYaw);
  addWall(-2.775, 1.82, funLen, 0.26, 0.72, funYaw);

  // Sarı-siyah eşik uyarı şeridi
  const hazardMat = keep(new THREE.MeshBasicMaterial({ map: keep(hazardTexture()) }));
  const stripe = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.32, 0.18).rotateX(-Math.PI / 2).rotateY(Math.PI / 2)), hazardMat);
  stripe.position.set(1.12, 0.015, 0);
  archGroup.add(stripe);

  // Metal tarayıcı kapı (x = 1.65, z = 0)
  const metalMat = keep(new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.4, metalness: 0.72 }));
  const scannerPillarGeo = keep(new THREE.BoxGeometry(0.36, 1.88, 0.12));
  const leftPillar = new THREE.Mesh(scannerPillarGeo, metalMat);
  leftPillar.position.set(BORDER_X, 0.94, -0.62);
  const rightPillar = new THREE.Mesh(scannerPillarGeo, metalMat);
  rightPillar.position.set(BORDER_X, 0.94, 0.62);
  const topBeam = new THREE.Mesh(keep(new THREE.BoxGeometry(0.42, 0.18, 1.4)), metalMat);
  topBeam.position.set(BORDER_X, 1.94, 0);
  const scannerLedMat = keep(
    new THREE.MeshStandardMaterial({
      color: 0xe5a91a,
      emissive: 0xe5a91a,
      emissiveIntensity: 1.0,
      roughness: 0.3,
    }),
  );
  const scannerLed = new THREE.Mesh(keep(new THREE.BoxGeometry(0.44, 0.055, 0.92)), scannerLedMat);
  scannerLed.position.set(BORDER_X, 1.89, 0);
  archGroup.add(leftPillar, rightPillar, topBeam, scannerLed);

  // Sağ iç avluda yansımalı süs havuzu (referans fotoğraftaki gibi)
  const poolX = 4.95;
  const poolZ = -1.68;
  const poolBorderGeo = keep(new THREE.BoxGeometry(3.26, 0.14, 0.98));
  const poolBorder = new THREE.Mesh(poolBorderGeo, capMat);
  poolBorder.position.set(poolX, 0.07, poolZ);
  const waterMat = keep(
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vUv;
        void main(){
          float r1 = sin(vUv.x * 26.0 + uTime * 1.4) * cos(vUv.y * 14.0 - uTime * 1.1);
          float r2 = sin((vUv.x + vUv.y) * 18.0 - uTime * 0.9);
          float sh = (r1 + r2) * 0.5;
          vec3 deep = vec3(0.24, 0.33, 0.34);
          vec3 skyRef = vec3(0.56, 0.65, 0.66);
          vec3 col = mix(deep, skyRef, smoothstep(-0.6, 0.9, sh) * 0.52 + 0.15);
          float rim = smoothstep(0.0, 0.12, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
          col *= mix(0.65, 1.0, rim);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  const water = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.88, 0.64).rotateX(-Math.PI / 2)), waterMat);
  water.position.set(poolX, 0.146, poolZ);
  archGroup.add(poolBorder, water);
  group.add(archGroup);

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

    // Tarayıcı LED rengi
    ledHold = Math.max(0, ledHold - dt);
    const baseLed = ledHold > 0 ? ledTone : targetAccent;
    scannerLedMat.color.lerp(baseLed, Math.min(1, dt * 10));
    scannerLedMat.emissive.lerp(baseLed, Math.min(1, dt * 10));
    scannerLedMat.emissiveIntensity = ledHold > 0 ? 1.8 : 0.95;

    live = plaza > 0.6;
    const tan = Math.tan((f.camera.fov * Math.PI) / 360) * 2;
    const tagH = Math.min(0.68, Math.max(0.28, (23 * tan * f.camera.position.distanceTo(CHECK)) / f.viewH));
    const cs = crowd.update({ t, dt, crowd: plaza, ray: f.ray, portrait: f.portrait, story, lang: f.lang, tagH, touch: f.touch });

    // Kullanıcı birini duvarın üstünden sürüklerken tarayıcı kapısı canlı uyarı verir!
    if (cs.holdingOverBorder) {
      scannerLedMat.color.setHex(cs.heldOk ? 0x22c55e : 0xef4444);
      scannerLedMat.emissive.setHex(cs.heldOk ? 0x22c55e : 0xef4444);
      scannerLedMat.emissiveIntensity = 2.0 + Math.sin(t * 14) * 0.5;
    }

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
