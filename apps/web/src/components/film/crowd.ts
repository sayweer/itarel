import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clamp01 } from "./beats";
import { paintRadial, paintTag, type Fonts } from "./paint";

/*
  Meydan: soldan sağa yatay akışla çalışan mimari bir giriş avlusu.
  Sol tarafta toplanan kalabalık, kadife halatlı pirinç direklerin arasından
  daralarak (3 kişi → 2 kişi → tek sıra) kontrol noktasına ilerler.
  Kapağın üstünde duran karakteri tek bir fedai denetler:
  kuralı tutan kollarını kaldırıp ışıklı kapıya yürür, tutmayanın altındaki kapak açılır.

  Karakterler kafa + göz + gövde + salınan kollar + yürüyen bacaklardan oluşan
  eklemli 3D figürlerdir; tek bir gövde dönüşümünden hesaplanan InstancedMesh
  katmanlarıyla minimum çizim çağrısında çalışır.
*/
export const CHECK = new THREE.Vector3(2.85, 0, 0);
/** Kapağın yarı kenarı. */
const HATCH = 0.68;

/** Daralan yatay sıra konumları (0 = en ön, tek sıra). */
const SLOTS_WIDE: [number, number][] = [
  [1.75, 0],
  [1.0, 0],
  [0.25, 0],
  [-0.5, 0],
  [-1.25, -0.34],
  [-1.25, 0.34],
  [-2.05, -0.74],
  [-2.0, 0],
  [-2.05, 0.74],
];
const SLOTS_NARROW: [number, number][] = [
  [1.75, 0],
  [1.0, 0],
  [0.25, 0],
  [-0.55, -0.34],
  [-0.55, 0.34],
  [-1.3, 0],
];

/** Tutulan silüet korumaya bu kadar yakın bırakılırsa doğrudan denetlenir. */
const DROP = 1.85;
const BALANCES = [250, 12, 1200, 40, 100, 3, 640, 75, 310, 0, 5000, 99, 150, 8, 180, 60, 20, 400];

/** Güneşli krem zeminde net öne çıkan kıyafet paleti. */
const OUTFITS = [
  0x273d69, // koyu lacivert
  0x3559e0, // kobalt mavi
  0xe0a31a, // sıcak hardal
  0xe56b98, // mercan pembe
  0x1e7a6e, // orman camgöbeği
  0x6f4e96, // sıcak erik
  0x2e313b, // arduvaz füme
  0xd46a34, // sıcak toprak turuncu
].map((c) => new THREE.Color(c));

const HEAD_DEFAULT = new THREE.Color(0xf1e7da);
const HEAD_GOLD = new THREE.Color(0xfad97b);
const HEAD_MINE = new THREE.Color(0xd9ccff);
const MINE = new THREE.Color(0x8e72f5);
const GOLD = new THREE.Color(0xeaa81d);

type Mode = "crowd" | "queue" | "summon" | "check" | "in" | "fall" | "held" | "drop" | "gone";

interface Person {
  i: number;
  x: number;
  z: number;
  /** Yerden yükseklik: elde +, çukurda -. */
  y: number;
  vx: number;
  vz: number;
  /** Kalabalıktaki düzenli bekleme noktası. */
  homeX: number;
  homeZ: number;
  tx: number;
  tz: number;
  pause: number;
  facing: number;
  stride: number;
  bal: number;
  tint: THREE.Color;
  mode: Mode;
  clock: number;
  seed: number;
  /** Boy: doğarken 0'dan büyür. */
  s: number;
  spin: number;
  tag: THREE.Sprite;
  tex: THREE.CanvasTexture;
  /** Etiketin görünürlüğü, 0..1. */
  a: number;
  mine: boolean;
}

export interface CrowdFrame {
  t: number;
  dt: number;
  /** Meydanın görünürlüğü: açılış yukarı kaydıkça 1'den 0'a iner. */
  crowd: number;
  /** İmlecin ışını; yoksa null. */
  ray: THREE.Ray | null;
  portrait: boolean;
  rule: number;
  /** Etiketin dünya birimiyle yüksekliği. */
  tagH: number;
  /** Dokunmatik ekran. */
  touch: boolean;
}

export function buildCrowd(o: {
  fonts: Fonts;
  mobile: boolean;
  /** Fedainin yerdeki konumu: silüet yakınına bırakılırsa denetime gider. */
  guards: THREE.Vector3[];
  portal: THREE.Vector3;
  onJudge: (yes: boolean, mine: boolean, bal: number) => void;
  onGuestEnd: (ok: boolean | null) => void;
}) {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    disposables.push(x);
    return x;
  };
  const N = o.mobile ? 18 : 32;
  const slots = o.mobile ? SLOTS_NARROW : SLOTS_WIDE;
  const QUEUE = slots.length;

  // ── Eklemli 3D karakter parçaları (+X yönüne bakar, +Y yukarı, +Z sağ) ──
  const seg = o.mobile ? 10 : 14;
  const torsoGeo = keep(new THREE.CapsuleGeometry(0.145, 0.22, 6, seg).translate(0, 0.5, 0));
  const headGeo = keep(new THREE.SphereGeometry(0.165, seg + 2, 10).translate(0, 0.88, 0));
  const eyeL = new THREE.SphereGeometry(0.025, 8, 8).translate(0.142, 0.895, -0.056);
  const eyeR = new THREE.SphereGeometry(0.025, 8, 8).translate(0.142, 0.895, 0.056);
  const eyesGeo = keep(mergeGeometries([eyeL, eyeR])!);
  eyeL.dispose();
  eyeR.dispose();
  // Omuz ve kalça eksenleri (0,0,0)'da; uzuv -Y yönünde aşağı sarkar.
  const armGeo = keep(new THREE.CapsuleGeometry(0.048, 0.18, 4, 8).translate(0, -0.135, 0));
  const legGeo = keep(new THREE.CapsuleGeometry(0.054, 0.19, 4, 8).translate(0, -0.15, 0));

  const outfitMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.68, metalness: 0.02 }));
  const headMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.01 }));
  const eyeMat = keep(new THREE.MeshStandardMaterial({ color: 0x16161a, roughness: 0.35 }));
  const legMat = keep(new THREE.MeshStandardMaterial({ color: 0x20222a, roughness: 0.7 }));

  const makeInst = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.InstancedMesh(geo, mat, N + 1);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    return m;
  };
  const torsos = makeInst(torsoGeo, outfitMat);
  const leftArms = makeInst(armGeo, outfitMat);
  const rightArms = makeInst(armGeo, outfitMat);
  const heads = makeInst(headGeo, headMat);
  const eyes = makeInst(eyesGeo, eyeMat);
  const leftLegs = makeInst(legGeo, legMat);
  const rightLegs = makeInst(legGeo, legMat);

  const blobTex = keep(texture("rgb(28 22 16 / 0.28)"));
  const shadows = new THREE.InstancedMesh(
    keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
    keep(new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })),
    N + 1,
  );
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadows.frustumCulled = false;
  group.add(shadows, leftLegs, rightLegs, torsos, leftArms, rightArms, heads, eyes);

  // ── Mimari şerit, pirinç direkler ve kadife halat hunisi ──
  const decor = new THREE.Group();
  const runnerMat = keep(new THREE.MeshStandardMaterial({ color: 0xd53e0f, roughness: 0.82, metalness: 0.02 }));
  const trimMat = keep(new THREE.MeshStandardMaterial({ color: 0xf5efe4, roughness: 0.72 }));

  const approachStart = -2.35;
  const approachEnd = CHECK.x - HATCH - 0.14;
  const approachLen = approachEnd - approachStart;
  const approachRunner = new THREE.Mesh(keep(new THREE.BoxGeometry(approachLen, 0.012, 0.94)), runnerMat);
  approachRunner.position.set((approachStart + approachEnd) / 2, 0.006, 0);
  decor.add(approachRunner);
  for (const s of [-1, 1]) {
    const trim = new THREE.Mesh(keep(new THREE.BoxGeometry(approachLen, 0.015, 0.045)), trimMat);
    trim.position.set((approachStart + approachEnd) / 2, 0.007, s * 0.45);
    decor.add(trim);
  }

  const exitStart = CHECK.x + HATCH + 0.14;
  const exitEnd = o.portal.x + 0.15;
  const exitLen = exitEnd - exitStart;
  const exitRunner = new THREE.Mesh(keep(new THREE.BoxGeometry(exitLen, 0.012, 1.04)), runnerMat);
  exitRunner.position.set((exitStart + exitEnd) / 2, 0.006, 0);
  decor.add(exitRunner);
  for (const s of [-1, 1]) {
    const trim = new THREE.Mesh(keep(new THREE.BoxGeometry(exitLen, 0.015, 0.045)), trimMat);
    trim.position.set((exitStart + exitEnd) / 2, 0.007, s * 0.5);
    decor.add(trim);
  }

  // Pirinç başlıklı direkler ve sarkan kadife halatlar
  const postMat = keep(new THREE.MeshStandardMaterial({ color: 0x26262c, roughness: 0.42, metalness: 0.65 }));
  const brassMat = keep(new THREE.MeshStandardMaterial({ color: 0xe4b45c, roughness: 0.3, metalness: 0.8 }));
  const ropeMat = keep(new THREE.MeshStandardMaterial({ color: 0xc93a10, roughness: 0.78 }));
  const baseGeo = keep(new THREE.CylinderGeometry(0.11, 0.13, 0.04, 16));
  const shaftGeo = keep(new THREE.CylinderGeometry(0.024, 0.028, 0.56, 12));
  const capGeo = keep(new THREE.SphereGeometry(0.046, 12, 10));

  const postCoords: [number, number][] = [
    [-3.1, 1.65],
    [-1.75, 1.05],
    [-0.35, 0.58],
    [0.85, 0.58],
    [1.95, 0.58],
  ];
  for (const side of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (const [px, pz] of postCoords) {
      const z = side * pz;
      const base = new THREE.Mesh(baseGeo, postMat);
      base.position.set(px, 0.02, z);
      const shaft = new THREE.Mesh(shaftGeo, postMat);
      shaft.position.set(px, 0.3, z);
      const cap = new THREE.Mesh(capGeo, brassMat);
      cap.position.set(px, 0.6, z);
      decor.add(base, shaft, cap);
      pts.push(new THREE.Vector3(px, 0.52, z));
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const midPt = new THREE.Vector3((a.x + b.x) / 2, 0.41, (a.z + b.z) / 2);
      const curve = new THREE.QuadraticBezierCurve3(a, midPt, b);
      const rope = new THREE.Mesh(keep(new THREE.TubeGeometry(curve, 14, 0.022, 8, false)), ropeMat);
      decor.add(rope);
    }
  }
  group.add(decor);

  // ── Kapak ve çukur ──
  const hatch = new THREE.Group();
  hatch.position.copy(CHECK);
  const steel = keep(new THREE.MeshStandardMaterial({ color: 0x26262e, roughness: 0.48, metalness: 0.58 }));
  const rimMat = keep(new THREE.MeshStandardMaterial({ color: 0x1b1b21, roughness: 0.55, emissive: 0xff5a1a, emissiveIntensity: 0 }));
  const ring = new THREE.Shape();
  const R = HATCH + 0.13;
  ring.moveTo(-R, -R).lineTo(R, -R).lineTo(R, R).lineTo(-R, R).lineTo(-R, -R);
  const hole = new THREE.Path();
  hole.moveTo(-HATCH, -HATCH).lineTo(-HATCH, HATCH).lineTo(HATCH, HATCH).lineTo(HATCH, -HATCH).lineTo(-HATCH, -HATCH);
  ring.holes.push(hole);
  const rim = new THREE.Mesh(keep(new THREE.ExtrudeGeometry(ring, { depth: 0.05, bevelEnabled: false }).rotateX(-Math.PI / 2)), rimMat);
  const leafGeo = keep(new THREE.BoxGeometry(HATCH, 0.05, HATCH * 2));
  const leaves = [-1, 1].map((side) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * HATCH, 0.02, 0);
    const leaf = new THREE.Mesh(leafGeo, steel);
    leaf.position.x = -side * HATCH * 0.5;
    pivot.add(leaf);
    hatch.add(pivot);
    return pivot;
  });
  const seamMat = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff6a1f).multiplyScalar(2.0), transparent: true }));
  const seam = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.036, HATCH * 2 - 0.1).rotateX(-Math.PI / 2)), seamMat);
  seam.position.y = 0.052;
  const pitMat = keep(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { uTime: { value: 0 }, uHeat: { value: 1 } },
      vertexShader: /* glsl */ `varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform float uHeat; varying vec3 vP;
        void main(){
          float d = clamp((1.5 - vP.y) / 3.0, 0.0, 1.0);
          float lick = sin(vP.x * 9.0 + uTime * 6.0) * sin(vP.z * 9.0 - uTime * 5.0) * 0.5 + 0.5;
          float tongue = smoothstep(0.25, 0.95, d + lick * 0.3 * sin(uTime * 3.0 + vP.x * 4.0 + vP.z * 3.0));
          vec3 col = mix(vec3(0.34, 0.03, 0.0), vec3(1.0, 0.72, 0.18), tongue) * (0.85 + lick * 0.5 * d);
          gl_FragColor = vec4(col * uHeat, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  const pit = new THREE.Mesh(keep(new THREE.BoxGeometry(HATCH * 2, 3, HATCH * 2)), pitMat);
  pit.position.y = -1.5;
  const fire = new THREE.PointLight(0xff5a1a, 0, 9, 1.6);
  fire.position.y = 0.5;
  const flameTex = keep(texture("rgb(255 120 30 / 0.9)"));
  const flames = [0, 1, 2].map((i) => {
    const s = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: flameTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })));
    s.position.set((i - 1) * 0.36, 0.3, (i % 2) * 0.25 - 0.12);
    hatch.add(s);
    return s;
  });
  hatch.add(rim, seam, pit, fire);
  group.add(hatch);

  const SPARKS = 28;
  const sparkPos = new Float32Array(SPARKS * 3);
  const sparkVel = new Float32Array(SPARKS * 3);
  const sparkGeo = keep(new THREE.BufferGeometry());
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeo.boundingSphere = new THREE.Sphere(CHECK.clone(), 8);
  const sparkMat = keep(new THREE.PointsMaterial({ color: new THREE.Color(0xff9c36).multiplyScalar(1.8), size: 0.11, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  group.add(sparks);
  let sparkLife = 0;
  const burst = () => {
    sparkLife = 1;
    for (let i = 0; i < SPARKS; i++) {
      sparkPos[i * 3] = CHECK.x + (Math.random() - 0.5) * HATCH;
      sparkPos[i * 3 + 1] = 0.05;
      sparkPos[i * 3 + 2] = CHECK.z + (Math.random() - 0.5) * HATCH;
      sparkVel[i * 3] = (Math.random() - 0.5) * 2.4;
      sparkVel[i * 3 + 1] = 2.6 + Math.random() * 3.4;
      sparkVel[i * 3 + 2] = (Math.random() - 0.5) * 2.4;
    }
  };

  // ── Kalabalık yerleşimi (huni ağzından geride, çakışmasız) ──
  const crowdSlots: [number, number][] = [];
  const xMin = o.mobile ? -4.1 : -5.9;
  const xMax = o.mobile ? -2.05 : -2.95;
  const rows = o.mobile ? 4 : 5;
  const cols = o.mobile ? 4 : 5;
  for (let c = 0; c < cols; c++) {
    const cx = xMax - (c / Math.max(1, cols - 1)) * (xMax - xMin);
    const fan = 1.15 + (c / Math.max(1, cols - 1)) * 0.45;
    for (let r = 0; r < rows; r++) {
      const rz = ((r / Math.max(1, rows - 1)) * 2 - 1) * fan;
      const stagger = (r % 2 ? -0.14 : 0.14);
      crowdSlots.push([cx + stagger, Math.max(-1.65, Math.min(1.65, rz))]);
    }
  }

  let nextBal = 0;
  const people: Person[] = [];
  const paint = (p: Person, tone: "idle" | "yes" | "no") => {
    const c = p.tex.image as HTMLCanvasElement;
    paintTag(c.getContext("2d")!, c.width, c.height, o.fonts, p.bal, tone, p.mine);
    p.tex.needsUpdate = true;
  };
  const setOutfit = (p: Person, outfit: THREE.Color, head: THREE.Color) => {
    torsos.setColorAt(p.i, outfit);
    leftArms.setColorAt(p.i, outfit);
    rightArms.setColorAt(p.i, outfit);
    heads.setColorAt(p.i, head);
    torsos.instanceColor!.needsUpdate = true;
    leftArms.instanceColor!.needsUpdate = true;
    rightArms.instanceColor!.needsUpdate = true;
    heads.instanceColor!.needsUpdate = true;
  };
  const resetPersonColor = (p: Person) => setOutfit(p, p.tint, p.mine ? HEAD_MINE : HEAD_DEFAULT);

  for (let i = 0; i <= N; i++) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 104;
    const tex = keep(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    const tag = new THREE.Sprite(
      keep(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false, color: 0xfafafa, opacity: 0 })),
    );
    tag.renderOrder = 5;
    tag.visible = false;
    group.add(tag);
    const mine = i === N;
    const [hx, hz] = crowdSlots[i % crowdSlots.length]!;
    const p: Person = {
      i,
      x: hx,
      z: hz,
      y: 0,
      vx: 0,
      vz: 0,
      homeX: hx,
      homeZ: hz,
      tx: hx,
      tz: hz,
      pause: 1 + Math.random() * 3.5,
      facing: Math.atan2(-(-hz), -2.1 - hx),
      stride: Math.random() * Math.PI * 2,
      bal: 0,
      tint: mine ? MINE : OUTFITS[i % OUTFITS.length]!,
      mode: mine ? "gone" : "crowd",
      clock: 0,
      seed: Math.random() * 6.28,
      s: mine ? 0 : 1,
      spin: 0,
      tag,
      tex,
      a: 0,
      mine,
    };
    people.push(p);
    resetPersonColor(p);
    if (mine) continue;
    p.bal = BALANCES[nextBal++ % BALANCES.length]!;
    paint(p, "idle");
  }

  const you = people[N]!;
  /** Sıra: baştan (0) huninin ağzına (QUEUE - 1). Açılışta dolu başlar. */
  const queue: Person[] = [];
  for (let i = 0; i < QUEUE; i++) {
    const p = people[i]!;
    const [sx, sz] = slots[i]!;
    p.mode = "queue";
    p.x = sx;
    p.z = sz;
    p.tx = sx;
    p.tz = sz;
    p.facing = Math.atan2(sz * 0.25, 1);
    queue.push(p);
  }
  let held: Person | null = null;
  let station: Person | null = null;
  let open = 0;
  let armed = 0;
  let refill = 0.6;
  let live = false;

  const respawn = (p: Person) => {
    p.bal = BALANCES[nextBal++ % BALANCES.length]!;
    paint(p, "idle");
    resetPersonColor(p);
    p.x = o.mobile ? -4.5 : -6.8;
    p.z = p.homeZ + (Math.random() - 0.5) * 0.3;
    p.tx = p.homeX;
    p.tz = p.homeZ;
    p.y = p.vx = p.vz = p.spin = 0;
    p.s = 0.2;
    p.facing = 0;
    p.pause = 0;
    p.mode = "crowd";
  };
  const judge = (p: Person, rule: number) => {
    const yes = p.bal >= rule;
    paint(p, yes ? "yes" : "no");
    if (yes) setOutfit(p, GOLD, HEAD_GOLD);
    p.mode = yes ? "in" : "fall";
    p.clock = 0;
    station = null;
    o.onJudge(yes, p.mine, p.bal);
  };
  const finish = (p: Person, ok: boolean | null) => {
    p.mode = "gone";
    p.s = 0;
    p.clock = 0.35 + Math.random() * 0.9;
    if (p.mine) o.onGuestEnd(ok);
  };
  const leaveQueue = (p: Person) => {
    const at = queue.indexOf(p);
    if (at >= 0) queue.splice(at, 1);
  };
  const nearGuards = (x: number, z: number) =>
    Math.hypot(x - CHECK.x, z - CHECK.z) < DROP || o.guards.some((g) => Math.hypot(x - g.x, z - g.z) < DROP * 0.95);

  // ── İmleç ve tutma ──
  const mid = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.5);
  const at = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const pick = (ray: THREE.Ray) => {
    if (!live) return null;
    const reach = (o.mobile ? 0.62 : 0.48) ** 2;
    let best: Person | null = null;
    let bestD = reach;
    for (const p of people) {
      if (p.mode !== "crowd" && p.mode !== "queue") continue;
      const d = ray.distanceSqToPoint(centre.set(p.x, 0.55, p.z));
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  };
  function grab(ray: THREE.Ray) {
    const p = held ? null : pick(ray);
    if (!p) return false;
    leaveQueue(p);
    p.mode = "held";
    held = p;
    return true;
  }
  function release() {
    const p = held;
    held = null;
    if (!p) return;
    if (nearGuards(p.x, p.z)) p.mode = "summon";
    else {
      p.mode = "crowd";
      p.pause = 0.8;
      p.tx = p.homeX;
      p.tz = p.homeZ;
    }
  }
  function knock(bal: number) {
    if (you.mode !== "gone" || !live) return false;
    you.bal = bal;
    paint(you, "idle");
    resetPersonColor(you);
    you.x = CHECK.x - 0.65;
    you.z = 0.95;
    you.y = 5;
    you.vx = you.vz = you.spin = 0;
    you.facing = Math.atan2(-0.95, 0.65);
    you.s = 1;
    you.clock = 0;
    you.mode = "drop";
    return true;
  }

  // Sıfır bellek ayırımlı matris yardımcıları
  const bodyPos = new THREE.Vector3();
  const bodyEuler = new THREE.Euler(0, 0, 0, "YXZ");
  const bodyQuat = new THREE.Quaternion();
  const bodyScale = new THREE.Vector3();
  const bodyMat = new THREE.Matrix4();

  const limbPos = new THREE.Vector3();
  const limbEuler = new THREE.Euler(0, 0, 0, "ZXY");
  const limbQuat = new THREE.Quaternion();
  const limbScale = new THREE.Vector3(1, 1, 1);
  const limbLocal = new THREE.Matrix4();
  const limbWorld = new THREE.Matrix4();

  const shadowDummy = new THREE.Object3D();
  const fx = new Float32Array(N + 1);
  const fz = new Float32Array(N + 1);
  const steerable = (p: Person) => p.mode === "crowd" || p.mode === "queue";

  const turnToward = (cur: number, target: number, alpha: number) => {
    let d = target - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return cur + d * alpha;
  };

  function update(f: CrowdFrame) {
    const { t, dt } = f;
    group.visible = f.crowd > 0.01;
    live = f.crowd > 0.9;
    if (!group.visible) {
      if (held) release();
      if (you.mode !== "gone") finish(you, null);
      return { inspecting: false, hole: 0, heat: 0 };
    }
    if (!live && held) release();
    const cursor = !!f.ray && !!f.ray.intersectPlane(mid, at);

    // Sıraya düzenli katılım: kuyrukta boşluk varsa huninin ağzına en yakın bekleyen kişi girer.
    refill -= dt;
    if (refill <= 0 && queue.length < QUEUE) {
      refill = 0.55;
      const [ex, ez] = slots[queue.length]!;
      let best: Person | null = null;
      let bestD = 1e9;
      for (const p of people) {
        if (p.mode !== "crowd" || p.s < 0.85) continue;
        // Öne en yakın (en yüksek x) karakterleri tercih et.
        const d = Math.hypot(p.x - ex, (p.z - ez) * 0.7) - p.x * 0.15;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      if (best) {
        best.mode = "queue";
        queue.push(best);
      }
    }

    // Kapak boşsa sıranın başı doğrudan denetime geçer.
    const free = !station && open < 0.05 && !people.some((p) => p.mode === "fall" || (p.mode === "in" && p.clock < 0.35));
    const waiting = people.some((p) => p.mode === "summon" || p.mode === "drop");
    const head = queue[0];
    if (free && !waiting && head && Math.hypot(head.x - slots[0]![0], head.z - slots[0]![1]) < 0.32) {
      queue.shift();
      head.mode = "summon";
    }

    // Yumuşak ayrım: karakterler birbirinin içinden geçmez (kuvvet sınırlı, fırlatma yok).
    fx.fill(0);
    fz.fill(0);
    for (let a = 0; a < N; a++) {
      const p = people[a]!;
      if (!steerable(p) && p.mode !== "summon") continue;
      for (let b = a + 1; b < N; b++) {
        const q = people[b]!;
        if (!steerable(q) && q.mode !== "summon") continue;
        const dx = p.x - q.x;
        const dz = p.z - q.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.54) continue;
        const nx = d > 1e-3 ? dx / d : Math.cos(a * 2.1 + b);
        const nz = d > 1e-3 ? dz / d : Math.sin(a * 2.1 + b);
        const push = Math.min(2.6, (0.54 - d) * 4.5);
        fx[a] = fx[a]! + nx * push;
        fz[a] = fz[a]! + nz * push;
        fx[b] = fx[b]! - nx * push;
        fz[b] = fz[b]! - nz * push;
      }
    }

    let inspecting = false;
    let falling = false;
    const away = (1 - f.crowd) ** 2 * 4.2;

    for (const p of people) {
      p.clock += dt;
      let near = 9;
      if (cursor) near = Math.hypot(p.x - at.x, p.z - at.z);

      if (steerable(p)) {
        let wx = 0;
        let wz = 0;
        if (p.mode === "queue") {
          const qi = queue.indexOf(p);
          const [sx, sz] = slots[qi]!;
          const dx = sx - p.x;
          const dz = sz - p.z;
          const d = Math.hypot(dx, dz);
          const sp = Math.min(1.55, d * 2.8);
          if (d > 0.02) {
            wx = (dx / d) * sp;
            wz = (dz / d) * sp;
          }
        } else {
          // Kalabalıkta sakin ve düzenli bekleme: kendi noktasının çevresinde çok küçük adımlar.
          p.pause -= dt;
          const dx = p.tx - p.x;
          const dz = p.tz - p.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.14 && p.pause <= 0) {
            p.pause = 3 + Math.random() * 2.5;
            p.tx = p.homeX + (Math.random() - 0.5) * 0.36;
            p.tz = Math.max(-1.72, Math.min(1.72, p.homeZ + (Math.random() - 0.5) * 0.36));
          } else if (d >= 0.14) {
            const sp = near < 1.1 && !held ? 0.1 : Math.min(1.05, Math.max(0.28, d * 1.4));
            wx = (dx / d) * sp;
            wz = (dz / d) * sp;
          }
          // Tek sıra halatlarının dışına taşmasın.
          const crowdRight = o.mobile ? -1.6 : -2.45;
          if (p.x > crowdRight) wx -= (p.x - crowdRight) * 3.5;
          if (p.z < -1.8) wz += (-1.8 - p.z) * 3.0;
          if (p.z > 1.8) wz -= (p.z - 1.8) * 3.0;
        }
        wx += fx[p.i]! * (p.mode === "queue" ? 0.45 : 0.7);
        wz += fz[p.i]! * (p.mode === "queue" ? 0.45 : 0.7);
        const k = 1 - Math.exp(-dt * 6.5);
        p.vx += (wx - p.vx) * k;
        p.vz += (wz - p.vz) * k;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.x = Math.max(-6.8, Math.min(CHECK.x - 0.8, p.x));
        p.z = Math.max(-1.85, Math.min(1.85, p.z));
        p.y += (0 - p.y) * Math.min(1, dt * 12);
        p.s += (1 - p.s) * Math.min(1, dt * 5);
      } else if (p.mode === "held") {
        const k = 1 - Math.exp(-dt * 24);
        const nx = cursor ? p.x + (at.x - p.x) * k : p.x;
        const nz = cursor ? p.z + (at.z - p.z) * k : p.z;
        p.vx = (nx - p.x) / Math.max(dt, 1e-3);
        p.vz = (nz - p.z) / Math.max(dt, 1e-3);
        p.x = nx;
        p.z = nz;
        p.y += (0.65 - p.y) * Math.min(1, dt * 14);
      } else if (p.mode === "summon") {
        let gx = CHECK.x;
        let gz = CHECK.z;
        if (!free) {
          gx = CHECK.x - HATCH - 0.35;
          gz = p.mine ? 0.85 : 0;
        }
        const dx = gx - p.x;
        const dz = gz - p.z;
        const d = Math.hypot(dx, dz);
        const sp = Math.min(1.9, d * 3.2 + (free ? 0.35 : 0));
        p.vx = (dx / Math.max(d, 1e-3)) * sp;
        p.vz = (dz / Math.max(d, 1e-3)) * sp;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y += (0 - p.y) * Math.min(1, dt * 10);
        if (d < 0.28 && free && !station) {
          p.mode = "check";
          p.clock = 0;
          station = p;
        }
      } else if (p.mode === "check") {
        inspecting = true;
        p.x += (CHECK.x - p.x) * Math.min(1, dt * 9);
        p.z += (CHECK.z - p.z) * Math.min(1, dt * 9);
        p.vx = p.vz = 0;
        if (p.clock > 0.85) judge(p, f.rule);
      } else if (p.mode === "in") {
        const e = clamp01(p.clock / 1.15);
        p.x = CHECK.x + (o.portal.x - CHECK.x) * e;
        p.z = CHECK.z + (o.portal.z - CHECK.z) * e;
        p.vx = 1.8;
        p.vz = 0;
        p.y = Math.abs(Math.sin(e * Math.PI * 3)) * 0.16;
        p.s = 1 - Math.max(0, (e - 0.65) / 0.35) * 0.65;
        if (e >= 1) finish(p, true);
      } else if (p.mode === "fall") {
        falling = falling || p.clock < 0.8;
        const tf = p.clock - 0.16;
        if (tf > 0) {
          p.y = -8.5 * tf * tf;
          p.spin += dt * 8.5;
        }
        if (p.clock - dt <= 0.3 && p.clock > 0.3) burst();
        if (p.y < -3) finish(p, false);
      } else if (p.mode === "drop") {
        const e = clamp01(p.clock / 0.52);
        p.y = (1 - e) ** 2 * 5;
        if (e >= 1) p.mode = "summon";
      } else if (!p.mine && p.clock > 0) {
        p.clock -= dt;
        if (p.clock <= 0) respawn(p);
      }

      // ── Yönelim ve yürüme fazı ──
      const gone = p.mode === "gone";
      const speed = Math.hypot(p.vx, p.vz);
      const walk = steerable(p) || p.mode === "summon" || p.mode === "in" ? Math.min(1, speed / 0.72) : 0;
      p.stride += speed * dt * 8.5;

      let targetYaw = 0;
      if (p.mode === "check") targetYaw = 0.38; // Fedaiye doğru hafif yukarı/sola bakar
      else if (p.mode === "crowd" && near < 1.35 && cursor && !held) targetYaw = Math.atan2(-(at.z - p.z), at.x - p.x);
      else if (speed > 0.2) targetYaw = Math.atan2(-p.vz, p.vx);
      else if (p.mode === "queue") targetYaw = Math.atan2(p.z * 0.4, 1.5);
      else if (p.mode === "crowd") targetYaw = Math.atan2(p.z * 0.35, -2.0 - p.x > 0 ? -2.0 - p.x : 1.0);
      p.facing = turnToward(p.facing, targetYaw, Math.min(1, dt * 7.5));

      const size = gone ? 0 : p.s * f.crowd * Math.min(1, f.crowd * 4);
      const stepSin = Math.sin(p.stride);
      const bob = walk > 0.05 ? Math.abs(stepSin) * 0.042 * walk : Math.sin(t * 2.2 + p.seed) * 0.012;

      const ox = p.x - CHECK.x * 0.4;
      const oz = p.z;
      const far = (away * (0.55 + p.seed * 0.1)) / Math.max(0.5, Math.hypot(ox, oz));
      const px = p.x + ox * far;
      const pz = p.z + oz * far;

      bodyPos.set(px, p.y + bob * size, pz);
      if (p.mode === "fall") {
        bodyEuler.set(p.spin * 0.65, p.facing, p.spin);
      } else if (p.mode === "held") {
        bodyEuler.set(clamp(p.vz * 0.06) + Math.sin(t * 11 + p.seed) * 0.08, p.facing, clamp(-p.vx * 0.06) + Math.sin(t * 13) * 0.1);
      } else if (p.mode === "check") {
        bodyEuler.set(0, p.facing, Math.sin(t * 16) * 0.03);
      } else {
        bodyEuler.set(stepSin * 0.03 * walk, p.facing, -0.045 * walk);
      }
      bodyQuat.setFromEuler(bodyEuler);
      bodyScale.setScalar(Math.max(1e-4, size));
      bodyMat.compose(bodyPos, bodyQuat, bodyScale);

      torsos.setMatrixAt(p.i, bodyMat);
      heads.setMatrixAt(p.i, bodyMat);
      eyes.setMatrixAt(p.i, bodyMat);

      // Uzuv açıları (yerel: +X ileri, -Y aşağı, +Z sağ; ileri-geri salınım Z ekseni etrafında)
      let lArmZ = -stepSin * 0.6 * walk;
      let rArmZ = stepSin * 0.6 * walk;
      let lArmX = 0.11;
      let rArmX = -0.11;
      let lLegZ = stepSin * 0.68 * walk;
      let rLegZ = -stepSin * 0.68 * walk;

      if (p.mode === "in") {
        // Kutlayarak kollarını havaya kaldırıp kapıya yürür
        lArmX = 2.62 + Math.sin(t * 14 + p.seed) * 0.22;
        rArmX = -2.62 - Math.sin(t * 14 + p.seed) * 0.22;
        lArmZ = 0.25;
        rArmZ = 0.25;
        lLegZ = Math.sin(t * 18 + p.seed) * 0.72;
        rLegZ = -lLegZ;
      } else if (p.mode === "held" || p.mode === "fall") {
        // Havada çırpınan kollar ve bacaklar
        const flail = Math.sin(t * 22 + p.seed);
        lArmX = 2.15 + flail * 0.45;
        rArmX = -2.15 + flail * 0.45;
        lArmZ = flail * 0.4;
        rArmZ = -flail * 0.4;
        lLegZ = Math.sin(t * 24 + p.seed) * 0.68;
        rLegZ = -lLegZ;
      } else if (p.mode === "check") {
        lArmX = 0.18;
        rArmX = -0.18;
        lArmZ = 0.18;
        rArmZ = 0.18;
      }

      // Sol Kol (-Z)
      limbPos.set(0, 0.6, -0.175);
      limbEuler.set(lArmX, 0, lArmZ);
      limbQuat.setFromEuler(limbEuler);
      limbLocal.compose(limbPos, limbQuat, limbScale);
      limbWorld.multiplyMatrices(bodyMat, limbLocal);
      leftArms.setMatrixAt(p.i, limbWorld);

      // Sağ Kol (+Z)
      limbPos.set(0, 0.6, 0.175);
      limbEuler.set(rArmX, 0, rArmZ);
      limbQuat.setFromEuler(limbEuler);
      limbLocal.compose(limbPos, limbQuat, limbScale);
      limbWorld.multiplyMatrices(bodyMat, limbLocal);
      rightArms.setMatrixAt(p.i, limbWorld);

      // Sol Bacak (-Z)
      limbPos.set(0, 0.3, -0.078);
      limbEuler.set(0, 0, lLegZ);
      limbQuat.setFromEuler(limbEuler);
      limbLocal.compose(limbPos, limbQuat, limbScale);
      limbWorld.multiplyMatrices(bodyMat, limbLocal);
      leftLegs.setMatrixAt(p.i, limbWorld);

      // Sağ Bacak (+Z)
      limbPos.set(0, 0.3, 0.078);
      limbEuler.set(0, 0, rLegZ);
      limbQuat.setFromEuler(limbEuler);
      limbLocal.compose(limbPos, limbQuat, limbScale);
      limbWorld.multiplyMatrices(bodyMat, limbLocal);
      rightLegs.setMatrixAt(p.i, limbWorld);

      // Gölge
      const lift = 1 / (1 + Math.max(0, p.y) * 1.3);
      shadowDummy.position.set(px, 0.014, pz);
      shadowDummy.rotation.set(0, 0, 0);
      shadowDummy.scale
        .set(0.66 * size * lift, 1, 0.48 * size * lift)
        .multiplyScalar(p.y < -0.05 ? 0 : 1)
        .max(tiny);
      shadowDummy.updateMatrix();
      shadows.setMatrixAt(p.i, shadowDummy.matrix);

      // Bakiye etiketi: mobilde çakışmasın diye daha az etiket ve kademeli yükseklik.
      const qi = p.mode === "queue" ? queue.indexOf(p) : -1;
      const maxQueueTags = f.portrait || o.mobile ? 2 : 4;
      const want = gone
        ? 0
        : p.mode === "check" || p.mode === "summon" || p.mode === "held" || p.mode === "drop" || p.mine
          ? 1
          : p.mode === "in" || p.mode === "fall"
            ? p.clock < 0.65
              ? 1
              : 0
            : p.mode === "queue"
              ? qi >= 0 && qi < maxQueueTags
                ? 1
                : near < 1.35
                  ? 1
                  : 0
              : near < 1.35
                ? 1
                : 0;
      p.a += (want - p.a) * Math.min(1, dt * 9);
      p.tag.visible = p.a > 0.02;
      if (p.tag.visible) {
        (p.tag.material as THREE.SpriteMaterial).opacity = p.a * clamp01(f.crowd * 2 - 1);
        const stagger = qi >= 0 ? (qi % 2 ? (f.portrait || o.mobile ? 0.48 : 0.36) : 0) : 0;
        const above = Math.max(p.y, 0) + 1.24 * p.s + f.tagH * 0.48 + stagger;
        p.tag.position.set(px, above, pz);
        p.tag.scale.set(f.tagH * 2.38, f.tagH, 1);
      }
    }

    torsos.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    eyes.instanceMatrix.needsUpdate = true;
    leftArms.instanceMatrix.needsUpdate = true;
    rightArms.instanceMatrix.needsUpdate = true;
    leftLegs.instanceMatrix.needsUpdate = true;
    rightLegs.instanceMatrix.needsUpdate = true;
    shadows.instanceMatrix.needsUpdate = true;

    // Mimari dekor: kaydırınca yumuşakça iner ve ölçeklenir.
    decor.visible = f.crowd > 0.02;
    decor.position.y = -(1 - f.crowd) * 0.35;
    decor.scale.set(1, Math.max(0.01, f.crowd), 1);

    // Kapak: düşen biri varken açılır.
    open += ((falling ? 1 : 0) - open) * (1 - Math.exp(-dt * (falling ? 26 : 8)));
    leaves[0]!.rotation.z = -open * 1.42;
    leaves[1]!.rotation.z = open * 1.42;
    seamMat.opacity = (0.55 + Math.sin(t * 5) * 0.15) * (1 - open);
    pitMat.uniforms.uTime!.value = t;
    pitMat.uniforms.uHeat!.value = 1.1 + open * 0.7;
    fire.intensity = 1.2 + open * 30;
    flames.forEach((s, i) => {
      const beat = 0.5 + 0.5 * Math.sin(t * (7 + i * 2.3) + i * 2);
      (s.material as THREE.SpriteMaterial).opacity = open * (0.5 + beat * 0.4);
      s.position.y = 0.25 + open * (0.45 + beat * 0.45);
      s.scale.setScalar(open * (1.1 + beat * 0.75));
    });
    armed += ((held && nearGuards(held.x, held.z) ? 1 : 0) - armed) * Math.min(1, dt * 10);
    rimMat.emissiveIntensity = armed * (1.6 + Math.sin(t * 9) * 0.5) + open * 1.2;
    hatch.scale.set(f.crowd, 1, f.crowd);

    if (sparkLife > 0) {
      sparkLife = Math.max(0, sparkLife - dt / 0.9);
      for (let i = 0; i < SPARKS; i++) {
        sparkVel[i * 3 + 1] = sparkVel[i * 3 + 1]! - 9 * dt;
        sparkPos[i * 3] = sparkPos[i * 3]! + sparkVel[i * 3]! * dt;
        sparkPos[i * 3 + 1] = sparkPos[i * 3 + 1]! + sparkVel[i * 3 + 1]! * dt;
        sparkPos[i * 3 + 2] = sparkPos[i * 3 + 2]! + sparkVel[i * 3 + 2]! * dt;
      }
      sparkGeo.attributes.position!.needsUpdate = true;
    }
    sparkMat.opacity = sparkLife;
    sparks.visible = sparkLife > 0;

    return { inspecting, hole: HATCH * f.crowd, heat: open };
  }

  return {
    group,
    update,
    grab,
    release,
    knock,
    over: (ray: THREE.Ray) => !held && !!pick(ray),
    holding: () => !!held,
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}

const tiny = new THREE.Vector3(1e-4, 1e-4, 1e-4);
const clamp = (v: number) => Math.max(-0.5, Math.min(0.5, v));
function texture(color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  paintRadial(c.getContext("2d")!, 128, color);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
