import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clamp01 } from "./beats";
import { paintRadial, paintTag, type Fonts } from "./paint";
import { getStory, type Story } from "./story";

/*
  İki avlulu sınır meydanı:
  - Solda gerçekçi oranlara sahip gezgin kalabalığı (paltolu, çantalı, şapkalı insanlar)
  - Açılı kireçtaşı V-huni duvarları arasından daralarak tek sıraya giren geçiş
  - Sınır duvarındaki metal tarayıcı kapı
  - Sağdaki güneşli iç avluda dairesel taş halka ve yansımalı havuz çevresinde yürüyüp
    ekrandan çıkana kadar görünen gezginler
  - Ziyaretçi bir karakteri tutup duvarın üstünden karşıya atabilir:
    şartı sağlıyorsa sağ avluda yürümeye devam eder; sağlamıyorsa ("kaçak!") mızraklı
    fedai koşup onu mızrağıyla yakalar ve etkisiz hale getirir.
*/
export const BORDER_X = 1.65;
export const CHECK = new THREE.Vector3(BORDER_X, 0, 0);

const SLOTS_WIDE: [number, number][] = [
  [0.9, 0],
  [0.25, 0],
  [-0.4, 0],
  [-1.05, 0],
  [-1.65, -0.34],
  [-1.65, 0.34],
  [-2.3, -0.78],
  [-2.25, 0],
  [-2.3, 0.78],
  [-2.95, -1.2],
  [-2.95, 1.2],
];
const SLOTS_NARROW: [number, number][] = [
  [0.82, 0],
  [0.2, 0],
  [-0.42, 0],
  [-1.06, -0.34],
  [-1.06, 0.34],
  [-1.7, -0.72],
  [-1.7, 0.72],
];

const BALANCES = [250, 12, 1200, 40, 100, 3, 640, 75, 310, 0, 5000, 99, 150, 8, 180, 60, 20, 400];
const VIP_ADDRS = ["G7K…2A", "G4R…9C", "G9T…4M", "G3N…7Q", "G8B…5L", "G5V…1K"];
const OUT_ADDRS = ["G2X…8P", "G6M…3D", "G1W…6F", "G4Z…2R", "G9P…8H", "G7S…4N"];
const ROLES_POOL: ("backstage" | "crew" | "guest")[] = ["backstage", "guest", "crew", "guest", "backstage", "guest", "crew"];

// Gezgin kıyafet paleti: doğal dokuma/toprak tonları, akşamüstü taş zeminde net okunacak kadar canlı
const COATS = [
  0x76855b, // zeytin yeşili
  0xb36645, // yanık toprak
  0x4d6b8a, // arduvaz çivit
  0xd49d44, // sıcak hardal
  0x944952, // bordo-gül
  0xbda98a, // kum beji
  0x578072, // adaçayı-yosun
  0x636c7a, // açık arduvaz
  0xc47344, // pas turuncu
  0xa38e78, // sıcak keten
].map((c) => new THREE.Color(c));

const SKINS = [0xe8c4a6, 0xd4a380, 0xb67f5c, 0x8a5a3c, 0xf0d3bc].map((c) => new THREE.Color(c));
const HAIRS = [0x1c1816, 0x3a281e, 0x5c3b28, 0x7d6a58, 0x8a3b2a, 0x3c5064].map((c) => new THREE.Color(c));
const HAT_COLORS = [0xd8bf8a, 0x62694d, 0xc99044, 0x7b5c43].map((c) => new THREE.Color(c));
const PACK_COLORS = [0x5d4734, 0x4b5340, 0x6e4a35, 0x474542].map((c) => new THREE.Color(c));
const TROUSER_COLORS = [0x2f2d2a, 0x3c3631, 0x2b333d, 0x4a4338].map((c) => new THREE.Color(c));

const COAT_MINE = new THREE.Color(0x7c63e6);
const COAT_GOLD = new THREE.Color(0xc98a22);
const HEAD_SKIN_MINE = new THREE.Color(0xeed7c4);

type Mode = "crowd" | "queue" | "summon" | "check" | "stroll" | "trespass" | "ko" | "held" | "drop" | "gone";

interface Person {
  i: number;
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  homeX: number;
  homeZ: number;
  tx: number;
  tz: number;
  /** Sağ iç avluda yürüme hedef şeridi (havuzdan kaçınır). */
  laneZ: number;
  pause: number;
  facing: number;
  stride: number;
  bal: number;
  vip: boolean;
  addr: string;
  role: "backstage" | "crew" | "guest";
  coat: THREE.Color;
  skin: THREE.Color;
  hair: THREE.Color;
  hatColor: THREE.Color;
  packColor: THREE.Color;
  trouser: THREE.Color;
  hasHat: boolean;
  hasPack: boolean;
  /** Gerçekçi boy çeşitliliği (0.93 – 1.07). */
  height: number;
  mode: Mode;
  clock: number;
  seed: number;
  s: number;
  spin: number;
  tag: THREE.Sprite;
  tex: THREE.CanvasTexture;
  a: number;
  mine: boolean;
  alerted: boolean;
}

export interface CrowdFrame {
  t: number;
  dt: number;
  crowd: number;
  ray: THREE.Ray | null;
  portrait: boolean;
  story: Story;
  lang: "tr" | "en";
  tagH: number;
  touch: boolean;
}

export type GuestEvent = "smuggle_ok" | "smuggle_caught";

export function evaluatePerson(p: Pick<Person, "bal" | "vip" | "role">, s: Story) {
  switch (s.scenario) {
    case "holders":
      return p.bal >= s.min;
    case "wallets":
      return p.vip;
    case "capsule":
      return s.unlocked;
    case "role":
      return p.role === s.reqRole;
  }
}

export function formatTag(p: Pick<Person, "bal" | "addr" | "role">, s: Story, lang: "tr" | "en"): string {
  switch (s.scenario) {
    case "holders":
      return String(p.bal);
    case "wallets":
      return p.addr;
    case "capsule":
      return s.unlocked ? "20:00" : "19:00";
    case "role":
      if (lang === "tr") return p.role === "backstage" ? "KULİS" : p.role === "crew" ? "EKİP" : "MİSAFİR";
      return p.role === "backstage" ? "STAGE" : p.role === "crew" ? "CREW" : "GUEST";
  }
}

export function buildCrowd(o: {
  fonts: Fonts;
  mobile: boolean;
  guards: THREE.Vector3[];
  onJudge: (yes: boolean, mine: boolean, label: string, event?: GuestEvent) => void;
  onTrespass: (target: { id: number; x: number; z: number; mine: boolean; label: string }) => void;
  onGuestEnd: (ok: boolean | null, event?: GuestEvent) => void;
}) {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    disposables.push(x);
    return x;
  };
  const N = o.mobile ? 22 : 44;
  const slots = o.mobile ? SLOTS_NARROW : SLOTS_WIDE;
  const QUEUE = slots.length;

  // ── Gerçekçi insan geometrileri (+X ileri, +Y yukarı, +Z sağ, boy ~1.16) ──
  const seg = o.mobile ? 8 : 12;
  // Palto / tunik gövde (geniş omuz, hafif dar bel, etekte açılma)
  const coatProfile = [
    [0, 0.38],
    [0.145, 0.38],
    [0.162, 0.48],
    [0.132, 0.62],
    [0.162, 0.77],
    [0.135, 0.83],
    [0.055, 0.855],
    [0, 0.855],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const torsoGeo = keep(new THREE.LatheGeometry(coatProfile, seg));

  // Boyun + oval baş
  const neckGeo = new THREE.CylinderGeometry(0.045, 0.052, 0.09, 8).translate(0, 0.875, 0);
  const skullGeo = new THREE.SphereGeometry(0.112, seg, 10).scale(0.96, 1.08, 0.88).translate(0, 0.99, 0);
  const headGeo = keep(mergeGeometries([neckGeo, skullGeo])!);
  neckGeo.dispose();
  skullGeo.dispose();

  // Saç / başörtüsü başlığı (başın üst ve arka kısmını sarar)
  const hairGeo = keep(
    new THREE.SphereGeometry(0.118, seg, 8, 0, Math.PI * 2, 0, Math.PI * 0.6)
      .scale(1.0, 1.06, 0.93)
      .rotateZ(0.28)
      .translate(-0.014, 1.005, 0),
  );

  // Geniş kenarlı hasır / gezgin şapkası
  const brimGeo = new THREE.CylinderGeometry(0.225, 0.235, 0.018, seg + 2).translate(0, 1.055, 0);
  const crownGeo = new THREE.CylinderGeometry(0.098, 0.118, 0.095, seg).translate(0, 1.1, 0);
  const hatGeo = keep(mergeGeometries([brimGeo, crownGeo])!);
  brimGeo.dispose();
  crownGeo.dispose();

  // Gezgin sırt çantası (-X sırt tarafında)
  const packGeo = keep(new THREE.BoxGeometry(0.125, 0.26, 0.21).translate(-0.168, 0.65, 0));

  // Kol (omuz pivotu 0,0,0 -> -Y aşağı)
  const sleeveGeo = new THREE.CylinderGeometry(0.044, 0.033, 0.29, 8).translate(0, -0.145, 0);
  const handGeo = new THREE.SphereGeometry(0.032, 7, 7).translate(0, -0.305, 0);
  const armGeo = keep(mergeGeometries([sleeveGeo, handGeo])!);
  sleeveGeo.dispose();
  handGeo.dispose();

  // Bacak + bot (kalça pivotu 0,0,0 -> -Y aşağı, bot +X ileri uzanır)
  const pantGeo = new THREE.CylinderGeometry(0.054, 0.038, 0.36, 8).translate(0, -0.18, 0);
  const bootGeo = new THREE.BoxGeometry(0.118, 0.062, 0.068).translate(0.024, -0.39, 0);
  const legGeo = keep(mergeGeometries([pantGeo, bootGeo])!);
  pantGeo.dispose();
  bootGeo.dispose();

  const coatMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0.02 }));
  const skinMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.0 }));
  const hairMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.02 }));
  const hatMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0 }));
  const packMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.02 }));
  const legMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.02 }));

  const makeInst = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.InstancedMesh(geo, mat, N + 1);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    return m;
  };
  const torsos = makeInst(torsoGeo, coatMat);
  const heads = makeInst(headGeo, skinMat);
  const hairs = makeInst(hairGeo, hairMat);
  const hats = makeInst(hatGeo, hatMat);
  const packs = makeInst(packGeo, packMat);
  const leftArms = makeInst(armGeo, coatMat);
  const rightArms = makeInst(armGeo, coatMat);
  const leftLegs = makeInst(legGeo, legMat);
  const rightLegs = makeInst(legGeo, legMat);

  const blobTex = keep(texture("rgb(28 20 12 / 0.34)"));
  const shadows = new THREE.InstancedMesh(
    keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
    keep(new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })),
    N + 1,
  );
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadows.frustumCulled = false;
  group.add(shadows, leftLegs, rightLegs, torsos, packs, leftArms, rightArms, heads, hairs, hats);

  // ── Vurgu kıvılcımları ve şok halkası (mızrak darbesi / ret) ──
  const SPARKS = 32;
  const sparkPos = new Float32Array(SPARKS * 3);
  const sparkVel = new Float32Array(SPARKS * 3);
  const sparkGeo = keep(new THREE.BufferGeometry());
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeo.boundingSphere = new THREE.Sphere(CHECK.clone(), 16);
  const sparkMat = keep(
    new THREE.PointsMaterial({
      color: new THREE.Color(0xff4a2a).multiplyScalar(1.8),
      size: 0.14,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    }),
  );
  const sparks = new THREE.Points(sparkGeo, sparkMat);
  sparks.frustumCulled = false;
  const ringMat = keep(new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  const shockRing = new THREE.Mesh(keep(new THREE.RingGeometry(0.18, 0.34, 24).rotateX(-Math.PI / 2)), ringMat);
  shockRing.position.y = 0.04;
  shockRing.visible = false;
  group.add(sparks, shockRing);
  let sparkLife = 0;

  const triggerBurst = (x: number, y: number, z: number, color = 0xff4a2a) => {
    sparkLife = 1;
    sparkMat.color.setHex(color).multiplyScalar(1.7);
    ringMat.color.setHex(color);
    shockRing.position.set(x, 0.04, z);
    shockRing.visible = true;
    for (let i = 0; i < SPARKS; i++) {
      sparkPos[i * 3] = x + (Math.random() - 0.5) * 0.25;
      sparkPos[i * 3 + 1] = y + (Math.random() - 0.5) * 0.25;
      sparkPos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.25;
      const a = Math.random() * Math.PI * 2;
      const r = 1.6 + Math.random() * 2.8;
      sparkVel[i * 3] = Math.cos(a) * r;
      sparkVel[i * 3 + 1] = 2.0 + Math.random() * 3.0;
      sparkVel[i * 3 + 2] = Math.sin(a) * r;
    }
  };

  // ── Sol bekleme kalabalığı noktaları (V-huni duvarlarının arkasında, yoğun ve doğal) ──
  const crowdSlots: [number, number][] = [];
  const xMin = o.mobile ? -4.5 : -6.5;
  const xMax = o.mobile ? -2.15 : -3.2;
  const rows = o.mobile ? 4 : 6;
  const cols = o.mobile ? 4 : 6;
  for (let c = 0; c < cols; c++) {
    const cx = xMax - (c / Math.max(1, cols - 1)) * (xMax - xMin);
    const fan = 1.35 + (c / Math.max(1, cols - 1)) * 0.85;
    for (let r = 0; r < rows; r++) {
      const rz = ((r / Math.max(1, rows - 1)) * 2 - 1) * fan;
      const stagger = r % 2 ? -0.15 : 0.15;
      crowdSlots.push([cx + stagger, Math.max(-2.22, Math.min(2.22, rz))]);
    }
  }

  let nextIdx = 0;
  const people: Person[] = [];
  let lastRuleKey = "";
  const ruleKeyOf = (s: Story, lang: string) => `${s.scenario}:${s.min}:${s.unlocked}:${s.reqRole}:${lang}`;

  const paint = (p: Person, tone: "idle" | "yes" | "no", story: Story, lang: "tr" | "en") => {
    const c = p.tex.image as HTMLCanvasElement;
    paintTag(c.getContext("2d")!, c.width, c.height, o.fonts, formatTag(p, story, lang), tone, p.mine);
    p.tex.needsUpdate = true;
  };
  const setColors = (p: Person, coat: THREE.Color, skin = p.skin) => {
    torsos.setColorAt(p.i, coat);
    leftArms.setColorAt(p.i, coat);
    rightArms.setColorAt(p.i, coat);
    heads.setColorAt(p.i, skin);
    hairs.setColorAt(p.i, p.hair);
    hats.setColorAt(p.i, p.hatColor);
    packs.setColorAt(p.i, p.packColor);
    leftLegs.setColorAt(p.i, p.trouser);
    rightLegs.setColorAt(p.i, p.trouser);
    torsos.instanceColor!.needsUpdate = true;
    leftArms.instanceColor!.needsUpdate = true;
    rightArms.instanceColor!.needsUpdate = true;
    heads.instanceColor!.needsUpdate = true;
    hairs.instanceColor!.needsUpdate = true;
    hats.instanceColor!.needsUpdate = true;
    packs.instanceColor!.needsUpdate = true;
    leftLegs.instanceColor!.needsUpdate = true;
    rightLegs.instanceColor!.needsUpdate = true;
  };

  const assignAttrs = (p: Person, idx: number) => {
    p.bal = BALANCES[idx % BALANCES.length]!;
    p.vip = idx % 2 === 0;
    p.addr = p.vip ? VIP_ADDRS[Math.floor(idx / 2) % VIP_ADDRS.length]! : OUT_ADDRS[Math.floor(idx / 2) % OUT_ADDRS.length]!;
    p.role = ROLES_POOL[idx % ROLES_POOL.length]!;
  };

  const pickStrollLane = (zHint = 0) => {
    // Havuz bölgesi (z ≈ -1.72) ve güney bank/çiçeklikler (z ≥ 2.02) dışında güvenli mermer koridor.
    const choices = [-0.5, 0.1, 0.72, 1.32];
    if (zHint > 0.6) return Math.min(1.46, 0.88 + Math.random() * 0.58);
    return choices[Math.floor(Math.random() * choices.length)]!;
  };

  const initStory = getStory();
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
      laneZ: pickStrollLane(),
      pause: 1 + Math.random() * 3.5,
      facing: 0,
      stride: Math.random() * Math.PI * 2,
      bal: 0,
      vip: false,
      addr: "G2X…8P",
      role: "guest",
      coat: mine ? COAT_MINE : COATS[i % COATS.length]!,
      skin: mine ? HEAD_SKIN_MINE : SKINS[i % SKINS.length]!,
      hair: HAIRS[(i * 3) % HAIRS.length]!,
      hatColor: HAT_COLORS[(i * 5) % HAT_COLORS.length]!,
      packColor: PACK_COLORS[(i * 7) % PACK_COLORS.length]!,
      trouser: TROUSER_COLORS[(i * 2) % TROUSER_COLORS.length]!,
      hasHat: !mine && i % 3 === 0,
      hasPack: !mine && i % 2 === 0,
      height: mine ? 1.03 : 0.94 + ((i * 37) % 14) * 0.01,
      mode: mine ? "gone" : "crowd",
      clock: 0,
      seed: Math.random() * 6.28,
      s: mine ? 0 : 1,
      spin: 0,
      tag,
      tex,
      a: 0,
      mine,
      alerted: false,
    };
    people.push(p);
    setColors(p, p.coat, p.skin);
    if (mine) continue;
    assignAttrs(p, nextIdx++);
    paint(p, "idle", initStory, "en");
  }

  const you = people[N]!;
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
  // İlk karede sağ iç avluda da yürüyen 3 gezgin hazır başlasın (referans fotoğraftaki gibi canlı).
  const initialStrollers: [number, number][] = [
    [3.8, -0.35],
    [5.6, 0.72],
    [7.4, 1.38],
  ];
  initialStrollers.forEach(([sx, sz], idx) => {
    const p = people[QUEUE + idx];
    if (!p) return;
    p.mode = "stroll";
    p.x = sx;
    p.z = sz;
    p.laneZ = sz;
    p.vx = 1.15;
    p.facing = 0;
    p.clock = 1;
    p.bal = Math.max(250, p.bal);
    p.vip = true;
    p.addr = VIP_ADDRS[idx % VIP_ADDRS.length]!;
    p.role = "backstage";
    paint(p, "yes", initStory, "en");
  });

  let held: Person | null = null;
  let station: Person | null = null;
  let refill = 0.5;
  let live = false;
  let activeLang: "tr" | "en" = "en";

  const respawn = (p: Person, story: Story) => {
    assignAttrs(p, nextIdx++);
    paint(p, "idle", story, activeLang);
    setColors(p, p.coat, p.skin);
    p.x = o.mobile ? -4.8 - Math.random() * 0.8 : -7.2 - Math.random() * 1.2;
    p.z = p.homeZ;
    p.tx = p.homeX;
    p.tz = p.homeZ;
    p.y = p.vx = p.vz = p.spin = 0;
    p.s = 0.08;
    p.facing = 0;
    p.pause = 0;
    p.alerted = false;
    p.mode = "crowd";
  };

  const judge = (p: Person, story: Story) => {
    const yes = evaluatePerson(p, story);
    const label = formatTag(p, story, activeLang);
    paint(p, yes ? "yes" : "no", story, activeLang);
    p.mode = yes ? "stroll" : "ko";
    if (yes) {
      setColors(p, COAT_GOLD, p.skin);
      p.laneZ = pickStrollLane(p.z);
    } else {
      triggerBurst(p.x, 0.65, p.z, 0xff4229);
    }
    p.clock = 0;
    station = null;
    o.onJudge(yes, p.mine, label);
  };

  const finish = (p: Person, ok: boolean | null, event?: GuestEvent) => {
    p.mode = "gone";
    p.s = 0;
    p.alerted = false;
    p.clock = 0.35 + Math.random() * 0.8;
    if (p.mine) o.onGuestEnd(ok, event);
  };

  const leaveQueue = (p: Person) => {
    const at = queue.indexOf(p);
    if (at >= 0) queue.splice(at, 1);
  };

  // ── İmleç ve sınır üstünden fırlatma / tutma ──
  const mid = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.6);
  const at = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const pick = (ray: THREE.Ray) => {
    if (!live) return null;
    const reach = (o.mobile ? 0.64 : 0.5) ** 2;
    let best: Person | null = null;
    let bestD = reach;
    for (const p of people) {
      if (p.mode !== "crowd" && p.mode !== "queue" && p.mode !== "stroll") continue;
      const d = ray.distanceSqToPoint(centre.set(p.x, 0.6, p.z));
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
    p.alerted = false;
    held = p;
    return true;
  }
  function release() {
    const p = held;
    held = null;
    if (!p) return;
    const story = getStory();
    // Sağ iç avluya atıldıysa: şartı sağlıyorsa geçer, sağlamıyorsa kaçak olarak mızraklı fedai kovalar!
    if (p.x > BORDER_X + 0.12) {
      const ok = evaluatePerson(p, story);
      const label = formatTag(p, story, activeLang);
      if (ok) {
        paint(p, "yes", story, activeLang);
        setColors(p, COAT_GOLD, p.skin);
        p.mode = "stroll";
        p.laneZ = p.z < -0.95 ? -0.4 : p.z;
        p.clock = 0;
        o.onJudge(true, true, label, "smuggle_ok");
      } else {
        paint(p, "no", story, activeLang);
        p.mode = "trespass";
        p.clock = 0;
        p.alerted = true;
        o.onTrespass({ id: p.i, x: p.x, z: p.z, mine: true, label });
      }
      return;
    }
    // Kapıya yakın bırakıldıysa sırayı atlayıp denetime girer.
    if (Math.hypot(p.x - CHECK.x, p.z - CHECK.z) < 1.5) {
      p.mode = "summon";
    } else {
      p.mode = "crowd";
      p.pause = 0.7;
      p.tx = p.homeX;
      p.tz = p.homeZ;
    }
  }

  function strikePerson(id: number) {
    const p = people[id];
    if (!p || p.mode === "ko" || p.mode === "gone") return;
    p.mode = "ko";
    p.clock = 0;
    p.alerted = false;
    triggerBurst(p.x, 0.72, p.z, 0xff2e2e);
    o.onJudge(false, true, formatTag(p, getStory(), activeLang), "smuggle_caught");
  }

  function getTargetPos(id: number) {
    const p = people[id];
    if (!p || (p.mode !== "trespass" && p.mode !== "held")) return null;
    return { x: p.x, z: p.z, active: p.mode === "trespass" };
  }

  function knock(choice: number | string) {
    if (you.mode !== "gone" || !live) return false;
    const story = getStory();
    if (typeof choice === "number") {
      you.bal = choice;
      you.vip = choice >= 100;
      you.addr = you.vip ? "G7K…2A" : "G2X…8P";
      you.role = choice >= 100 ? "backstage" : "guest";
    } else if (choice === "vip" || choice === "pass") {
      you.vip = true;
      you.addr = "G7K…2A";
      you.role = story.reqRole;
      you.bal = Math.max(250, story.min);
    } else {
      you.vip = false;
      you.addr = "G2X…8P";
      you.role = "guest";
      you.bal = 12;
    }
    paint(you, "idle", story, activeLang);
    setColors(you, COAT_MINE, HEAD_SKIN_MINE);
    you.x = CHECK.x - 0.85;
    you.z = 0.0;
    you.y = 4.6;
    you.vx = you.vz = you.spin = 0;
    you.facing = 0;
    you.s = 1;
    you.clock = 0;
    you.mode = "drop";
    return true;
  }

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
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);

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
    const { t, dt, story } = f;
    activeLang = f.lang;
    group.visible = f.crowd > 0.01;
    live = f.crowd > 0.9;
    if (!group.visible) {
      if (held) release();
      if (you.mode !== "gone") finish(you, null);
      return { inspecting: false, holdingOverBorder: false, heldOk: false };
    }
    if (!live && held) release();

    // Kural veya dil değiştiyse etiketleri anında tazele.
    const rk = ruleKeyOf(story, f.lang);
    if (rk !== lastRuleKey) {
      lastRuleKey = rk;
      for (const p of people) {
        if (p.mode === "gone" || p.mode === "stroll") continue;
        const tone = p.mode === "trespass" || p.mode === "ko" ? "no" : "idle";
        paint(p, tone, story, f.lang);
      }
    }

    const cursor = !!f.ray && !!f.ray.intersectPlane(mid, at);
    const holdingOverBorder = !!held && held.x > BORDER_X + 0.12;
    const heldOk = !!held && evaluatePerson(held, story);

    // Denetimdeki kişi dışarı alındıysa veya durum değiştiyse istasyonu kilitten kurtar.
    if (station && station.mode !== "check") station = null;

    // Sıraya katılım
    refill -= dt;
    if (refill <= 0 && queue.length < QUEUE) {
      refill = 0.45;
      const [ex, ez] = slots[queue.length]!;
      let best: Person | null = null;
      let bestD = 1e9;
      for (const p of people) {
        if (p.mode !== "crowd" || p.s < 0.65) continue;
        const d = Math.hypot(p.x - ex, (p.z - ez) * 0.7) - p.x * 0.16;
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

    const free = !station && !people.some((p) => p.mode === "ko" && p.x < BORDER_X + 0.5 && p.clock < 0.4);
    const waiting = people.some((p) => p.mode === "summon" || p.mode === "drop");
    const head = queue[0];
    if (free && !waiting && head && Math.hypot(head.x - slots[0]![0], head.z - slots[0]![1]) < 0.34) {
      queue.shift();
      head.mode = "summon";
    }

    // Yumuşak ayrım kuvveti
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
        if (d > 0.5) continue;
        const nx = d > 1e-3 ? dx / d : Math.cos(a * 2.1 + b);
        const nz = d > 1e-3 ? dz / d : Math.sin(a * 2.1 + b);
        const push = Math.min(2.6, (0.5 - d) * 4.5);
        fx[a] = fx[a]! + nx * push;
        fz[a] = fz[a]! + nz * push;
        fx[b] = fx[b]! - nx * push;
        fz[b] = fz[b]! - nz * push;
      }
    }

    let inspecting = false;
    const away = (1 - f.crowd) ** 2 * 4.4;

    for (const p of people) {
      if (p.mode !== "gone") p.clock += dt;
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
          const sp = Math.min(1.6, d * 2.8);
          if (d > 0.02) {
            wx = (dx / d) * sp;
            wz = (dz / d) * sp;
          }
        } else {
          p.pause -= dt;
          const dx = p.tx - p.x;
          const dz = p.tz - p.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.14 && p.pause <= 0) {
            p.pause = 3.2 + Math.random() * 2.6;
            p.tx = p.homeX + (Math.random() - 0.5) * 0.34;
            p.tz = Math.max(-2.22, Math.min(2.22, p.homeZ + (Math.random() - 0.5) * 0.34));
          } else if (d >= 0.14) {
            const sp = near < 1.0 && !held ? 0.08 : Math.min(1.0, Math.max(0.28, d * 1.4));
            wx = (dx / d) * sp;
            wz = (dz / d) * sp;
          }
          // V-huni duvarlarının gerisinde kal.
          const crowdRight = o.mobile ? -1.85 : -2.6;
          if (p.x > crowdRight) wx -= (p.x - crowdRight) * 3.5;
        }
        wx += fx[p.i]! * (p.mode === "queue" ? 0.42 : 0.68);
        wz += fz[p.i]! * (p.mode === "queue" ? 0.42 : 0.68);
        const k = 1 - Math.exp(-dt * 6.5);
        p.vx += (wx - p.vx) * k;
        p.vz += (wz - p.vz) * k;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.x = Math.max(-8.4, Math.min(BORDER_X - 0.65, p.x));
        p.z = Math.max(-2.25, Math.min(2.25, p.z));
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
        p.y += (1.05 - p.y) * Math.min(1, dt * 14);
      } else if (p.mode === "summon") {
        let gx = CHECK.x;
        let gz = CHECK.z;
        if (!free) {
          gx = CHECK.x - 0.72;
          gz = 0;
        }
        const dx = gx - p.x;
        const dz = gz - p.z;
        const d = Math.hypot(dx, dz);
        const sp = Math.min(1.85, d * 3.2 + (free ? 0.35 : 0));
        p.vx = (dx / Math.max(d, 1e-3)) * sp;
        p.vz = (dz / Math.max(d, 1e-3)) * sp;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y += (0 - p.y) * Math.min(1, dt * 10);
        if (d < 0.22 && free && !station) {
          p.mode = "check";
          p.clock = 0;
          station = p;
        }
      } else if (p.mode === "check") {
        inspecting = true;
        p.x += (CHECK.x - p.x) * Math.min(1, dt * 9);
        p.z += (CHECK.z - p.z) * Math.min(1, dt * 9);
        p.vx = p.vz = 0;
        if (p.clock > 0.75) judge(p, story);
      } else if (p.mode === "stroll") {
        // Sınırı geçti: sağ iç avluda mermer kordon boyunca havuz ve çiçekliklerden kaçınıp yürür.
        const speed = 1.25 + (p.i % 4) * 0.08;
        let targetZ = Math.max(-0.52, Math.min(1.48, p.laneZ));
        if (p.x > 2.8 && p.x < 7.2 && targetZ < -0.85) targetZ = -0.35;
        const dz = targetZ - p.z;
        p.vx = speed;
        p.vz = Math.max(-0.85, Math.min(0.85, dz * 1.8));
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y += (0 - p.y) * Math.min(1, dt * 10);
        p.s += (1 - p.s) * Math.min(1, dt * 6);
        if (p.x > 10.2) finish(p, true);
      } else if (p.mode === "trespass") {
        // Kaçak: sağ tarafa kaçmaya çalışır (fedai mızrağıyla yetişip yakalar!).
        p.vx = 0.72;
        p.vz = Math.sin(t * 7 + p.seed) * 0.35;
        p.x = Math.min(8.2, p.x + p.vx * dt);
        p.z = Math.max(-2.1, Math.min(2.1, p.z + p.vz * dt));
        p.y += (0 - p.y) * Math.min(1, dt * 12);
      } else if (p.mode === "ko") {
        // Mızrak darbesiyle komik savrulma ve duman gibi sönme.
        const e = clamp01(p.clock / 0.58);
        p.x -= dt * 1.15 * (1 - e);
        p.y = Math.sin(e * Math.PI) * 0.85;
        p.spin += dt * 13;
        p.s = Math.max(0.01, 1 - Math.max(0, (e - 0.35) / 0.65));
        if (e >= 1) finish(p, false);
      } else if (p.mode === "drop") {
        const e = clamp01(p.clock / 0.48);
        p.y = (1 - e) ** 2 * 4.6;
        if (e >= 1) p.mode = "summon";
      } else if (!p.mine && p.clock > 0) {
        p.clock -= dt;
        if (p.clock <= 0) respawn(p, story);
      }

      // ── Yönelim & eklemli animasyon ──
      const gone = p.mode === "gone";
      const speed = Math.hypot(p.vx, p.vz);
      const walk = steerable(p) || p.mode === "summon" || p.mode === "stroll" || p.mode === "trespass" ? Math.min(1, speed / 0.7) : 0;
      p.stride += speed * dt * (p.mode === "trespass" ? 13 : 8.4);

      let targetYaw = 0;
      if (p.mode === "check") targetYaw = 0.25;
      else if (p.mode === "crowd" && near < 1.25 && cursor && !held) targetYaw = Math.atan2(-(at.z - p.z), at.x - p.x);
      else if (speed > 0.16) targetYaw = Math.atan2(-p.vz, p.vx);
      else if (p.mode === "queue") targetYaw = Math.atan2(p.z * 0.4, 1.5);
      p.facing = turnToward(p.facing, targetYaw, Math.min(1, dt * 8));

      const size = gone ? 0 : p.s * p.height * f.crowd * Math.min(1, f.crowd * 4);
      const stepSin = Math.sin(p.stride);
      const bob = walk > 0.05 ? Math.abs(stepSin) * 0.036 * walk : Math.sin(t * 2.1 + p.seed) * 0.008;

      const ox = p.x - BORDER_X * 0.4;
      const oz = p.z;
      const far = (away * (0.55 + p.seed * 0.08)) / Math.max(0.5, Math.hypot(ox, oz));
      const px = p.x + ox * far;
      const pz = p.z + oz * far;

      bodyPos.set(px, p.y + bob * size, pz);
      if (p.mode === "ko") {
        bodyEuler.set(p.spin * 0.3, p.facing, p.spin);
      } else if (p.mode === "held") {
        bodyEuler.set(clamp(p.vz * 0.05) + Math.sin(t * 11 + p.seed) * 0.07, p.facing, clamp(-p.vx * 0.05) + Math.sin(t * 12) * 0.09);
      } else if (p.mode === "check") {
        bodyEuler.set(0, p.facing, Math.sin(t * 14) * 0.02);
      } else {
        bodyEuler.set(stepSin * 0.025 * walk, p.facing, -0.055 * walk);
      }
      bodyQuat.setFromEuler(bodyEuler);
      bodyScale.setScalar(Math.max(1e-4, size));
      bodyMat.compose(bodyPos, bodyQuat, bodyScale);

      torsos.setMatrixAt(p.i, bodyMat);
      heads.setMatrixAt(p.i, bodyMat);
      hairs.setMatrixAt(p.i, bodyMat);
      hats.setMatrixAt(p.i, p.hasHat && !gone ? bodyMat : zeroMat);
      packs.setMatrixAt(p.i, p.hasPack && !gone ? bodyMat : zeroMat);

      const lArmZ = -stepSin * 0.52 * walk;
      const rArmZ = stepSin * 0.52 * walk;
      let lArmX = 0.09;
      let rArmX = -0.09;
      let lLegZ = stepSin * 0.62 * walk;
      let rLegZ = -stepSin * 0.62 * walk;

      if (p.mode === "trespass") {
        // Panikle kollarını kaldırıp kaçıyor!
        const flail = Math.sin(t * 20 + p.seed);
        lArmX = 2.0 + flail * 0.35;
        rArmX = -2.0 + flail * 0.35;
        lLegZ = Math.sin(t * 24 + p.seed) * 0.78;
        rLegZ = -lLegZ;
      } else if (p.mode === "held" || p.mode === "ko") {
        const flail = Math.sin(t * 22 + p.seed);
        lArmX = 2.1 + flail * 0.4;
        rArmX = -2.1 + flail * 0.4;
        lLegZ = Math.sin(t * 24 + p.seed) * 0.65;
        rLegZ = -lLegZ;
      }

      limbPos.set(0, 0.77, -0.175);
      limbEuler.set(lArmX, 0, lArmZ);
      limbQuat.setFromEuler(limbEuler);
      limbLocal.compose(limbPos, limbQuat, limbScale);
      limbWorld.multiplyMatrices(bodyMat, limbLocal);
      leftArms.setMatrixAt(p.i, limbWorld);

      limbPos.set(0, 0.77, 0.175);
      limbEuler.set(rArmX, 0, rArmZ);
      limbQuat.setFromEuler(limbEuler);
      limbLocal.compose(limbPos, limbQuat, limbScale);
      limbWorld.multiplyMatrices(bodyMat, limbLocal);
      rightArms.setMatrixAt(p.i, limbWorld);

      limbPos.set(0, 0.42, -0.075);
      limbEuler.set(0, 0, lLegZ);
      limbQuat.setFromEuler(limbEuler);
      limbLocal.compose(limbPos, limbQuat, limbScale);
      limbWorld.multiplyMatrices(bodyMat, limbLocal);
      leftLegs.setMatrixAt(p.i, limbWorld);

      limbPos.set(0, 0.42, 0.075);
      limbEuler.set(0, 0, rLegZ);
      limbQuat.setFromEuler(limbEuler);
      limbLocal.compose(limbPos, limbQuat, limbScale);
      limbWorld.multiplyMatrices(bodyMat, limbLocal);
      rightLegs.setMatrixAt(p.i, limbWorld);

      // Güneş yönüne hafif kaydırılmış temas gölgesi
      const lift = 1 / (1 + Math.max(0, p.y) * 1.1);
      shadowDummy.position.set(px + 0.14, 0.015, pz - 0.05);
      shadowDummy.rotation.set(0, 0, 0);
      shadowDummy.scale.set(0.68 * size * lift, 1, 0.42 * size * lift).max(tiny);
      shadowDummy.updateMatrix();
      shadows.setMatrixAt(p.i, shadowDummy.matrix);

      // Etiket görünürlüğü: temiz, yalnızca kritik kişilerde ve imleç yakınındakilerde
      const qi = p.mode === "queue" ? queue.indexOf(p) : -1;
      const maxQueueTags = f.portrait || o.mobile ? 1 : 3;
      const want = gone || p.mode === "ko"
        ? 0
        : p.mode === "check" || p.mode === "summon" || p.mode === "held" || p.mode === "drop" || p.mode === "trespass" || p.mine
          ? 1
          : p.mode === "stroll"
            ? near < 1.2 || p.x < 3.6
              ? 1
              : 0
            : p.mode === "queue"
              ? qi >= 0 && qi < maxQueueTags
                ? 1
                : near < 1.2
                  ? 1
                  : 0
              : near < 1.2
                ? 1
                : 0;
      p.a += (want - p.a) * Math.min(1, dt * 9);
      p.tag.visible = p.a > 0.02;
      if (p.tag.visible) {
        (p.tag.material as THREE.SpriteMaterial).opacity = p.a * clamp01(f.crowd * 2 - 1);
        const stagger = qi >= 0 ? (qi % 2 ? (f.portrait || o.mobile ? 0.44 : 0.34) : 0) : 0;
        const checkLift = p.mode === "check" ? (f.portrait || o.mobile ? 0.34 : 0.16) : 0;
        const above = Math.max(p.y, 0) + 1.3 * p.s * p.height + f.tagH * 0.42 + stagger + checkLift;
        p.tag.position.set(px, above, pz);
        p.tag.scale.set(f.tagH * 2.38, f.tagH, 1);
      }
    }

    torsos.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    hairs.instanceMatrix.needsUpdate = true;
    hats.instanceMatrix.needsUpdate = true;
    packs.instanceMatrix.needsUpdate = true;
    leftArms.instanceMatrix.needsUpdate = true;
    rightArms.instanceMatrix.needsUpdate = true;
    leftLegs.instanceMatrix.needsUpdate = true;
    rightLegs.instanceMatrix.needsUpdate = true;
    shadows.instanceMatrix.needsUpdate = true;

    // Kıvılcım ve şok halkası güncellemesi
    if (sparkLife > 0) {
      sparkLife = Math.max(0, sparkLife - dt / 0.58);
      for (let i = 0; i < SPARKS; i++) {
        sparkVel[i * 3 + 1] = sparkVel[i * 3 + 1]! - 10 * dt;
        sparkPos[i * 3] = sparkPos[i * 3]! + sparkVel[i * 3]! * dt;
        sparkPos[i * 3 + 1] = sparkPos[i * 3 + 1]! + sparkVel[i * 3 + 1]! * dt;
        sparkPos[i * 3 + 2] = sparkPos[i * 3 + 2]! + sparkVel[i * 3 + 2]! * dt;
      }
      sparkGeo.attributes.position!.needsUpdate = true;
      const ringScale = 1 + (1 - sparkLife) * 3.8;
      shockRing.scale.setScalar(ringScale);
      ringMat.opacity = sparkLife * 0.72;
    } else {
      shockRing.visible = false;
    }
    sparkMat.opacity = sparkLife;
    sparks.visible = sparkLife > 0;

    return { inspecting, holdingOverBorder, heldOk };
  }

  return {
    group,
    update,
    grab,
    release,
    knock,
    getTargetPos,
    strikePerson,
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
