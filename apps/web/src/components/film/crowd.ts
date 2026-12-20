import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clamp01 } from "./beats";
import { paintRadial, paintTag, type Fonts } from "./paint";

/*
  Meydan: kapının önünde, yukarıdan izlenen bir kalabalık. İnsan silüetleri (baş + gövde) ortalıkta
  dolaşır, bir kısmı kapının önündeki sıraya girer. Sıranın başındaki kapağın üstüne çıkar, korumalar
  bakiyesine bakar: kuralı tutan kapıdan içeri yürür, tutmayanın ayağının altındaki kapak açılır ve
  ateşe düşer. Ziyaretçi kalabalıkla oynar: silüetler imleçten kaçar (yalnızca yakındakiler; uzaktakiler
  ve imleç gelene dek sıradakiler işine bakar), basılı tutulan silüet havaya kalkar ve korumaların önüne
  bırakılırsa sıra beklemeden denetlenir. Ziyaretçinin kendi cüzdanı (`knock`) leylak bir silüettir.

  Silüetler tek bir çoğaltılmış ağdır (InstancedMesh); gölgeleri de öyle. Bakiye etiketleri yalnızca
  işi olanlarda (sırada, denetimde, elde) ve imlecin yakınındakilerde görünür.
*/
export const CHECK = new THREE.Vector3(-0.45, 0, 1.3);
/** Kapağın yarı kenarı. */
const HATCH = 0.8;
/** Sıra: kapağın önünden kameraya doğru uzar. */
const SLOT_AT = 1.45;
const SLOT_GAP = 0.86;
/** Meydanın sınırları: geniş ve dik ekran. */
const WIDE = { x0: -5.2, x1: 4.3, z0: 0.9, z1: 6.5 };
const NARROW = { x0: -3.3, x1: 2.4, z0: 0.9, z1: 5.1 };
/** İmleçten kaçış yarıçapı ve bırakınca "korumaya teslim" sayılan uzaklık. */
const FLEE = 1.9;
const DROP = 1.9;
const BALANCES = [250, 12, 1200, 40, 100, 3, 640, 75, 310, 0, 5000, 99, 150, 8, 180, 60, 20, 400];
/** Silüetlerin renkleri, ışığın altında parlamasın diye kısılmış. */
const dim = (hex: number, k = 0.6) => new THREE.Color(hex).multiplyScalar(k);
const TINTS = [0xf5f0e8, 0xf5f0e8, 0xf5f0e8, 0xff8fb8, 0x7c97ff, 0xffc83d, 0xe9dcc6].map((c) => dim(c));
const MINE = dim(0xb8a4ff, 0.85);
const GOLD = dim(0xffc83d, 0.9);

type Mode = "roam" | "queue" | "summon" | "check" | "in" | "fall" | "held" | "drop" | "gone";
interface Person {
  i: number;
  x: number;
  z: number;
  /** Yerden yükseklik: elde +, çukurda -. */
  y: number;
  vx: number;
  vz: number;
  tx: number;
  tz: number;
  pause: number;
  bal: number;
  tint: THREE.Color;
  mode: Mode;
  slot: number;
  clock: number;
  seed: number;
  /** Boy: doğarken 0'dan büyür. */
  s: number;
  spin: number;
  tag: THREE.Sprite;
  tex: THREE.CanvasTexture;
  /** Etiketin görünürlüğü, 0..1. */
  a: number;
  /** Etiket yanda mı (sırada, 1) üstte mi (0). */
  k: number;
  mine: boolean;
}

export interface CrowdFrame {
  t: number;
  dt: number;
  /** Meydanın büyüklüğü: açılış yukarı kaydıkça 1'den 0'a iner. */
  crowd: number;
  /** İmlecin ışını; imleç yoksa (dokunmatik, parmak kalkmış) null. */
  ray: THREE.Ray | null;
  portrait: boolean;
  rule: number;
  /** Etiketin dünya birimiyle yüksekliği (ekranda hep okunur boyda kalsın diye kameraya göre). */
  tagH: number;
  /** Dokunmatik ekran: imleç yaklaşamayacağı için etiketler hep açıktır. */
  touch: boolean;
}

export function buildCrowd(o: {
  fonts: Fonts;
  mobile: boolean;
  /** Korumaların yerdeki yerleri: silüet bunların yakınına bırakılırsa denetime gider. */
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
  const N = o.mobile ? 13 : 30;
  const QUEUE = o.mobile ? 3 : 5;

  // ── Silüet: simge insan. Omuzdan ayağa daralan bir gövde, üstünde ayrı duran bir baş. ──
  const profile = [[0, 0], [0.13, 0], [0.17, 0.05], [0.25, 0.5], [0.24, 0.6], [0.17, 0.68], [0, 0.7]].map(([r, y]) => new THREE.Vector2(r, y));
  const bodyGeo = new THREE.LatheGeometry(profile, o.mobile ? 14 : 20);
  const headGeo = new THREE.SphereGeometry(0.165, o.mobile ? 14 : 18, o.mobile ? 10 : 12).translate(0, 0.93, 0);
  const personGeo = keep(mergeGeometries([bodyGeo, headGeo])!);
  bodyGeo.dispose();
  headGeo.dispose();
  const bodies = new THREE.InstancedMesh(personGeo, keep(new THREE.MeshStandardMaterial({ roughness: 0.78 })), N + 1);
  bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bodies.frustumCulled = false;
  const blobTex = keep(texture("rgb(0 0 0 / 0.55)"));
  const shadows = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), keep(new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })), N + 1);
  shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shadows.frustumCulled = false;
  group.add(shadows, bodies);

  // ── Kapak ve çukur ──
  const hatch = new THREE.Group();
  hatch.position.copy(CHECK);
  const steel = keep(new THREE.MeshStandardMaterial({ color: 0x24242a, roughness: 0.5, metalness: 0.55 }));
  const rimMat = keep(new THREE.MeshStandardMaterial({ color: 0x17171b, roughness: 0.6, emissive: 0xff5a1a, emissiveIntensity: 0 }));
  const ring = new THREE.Shape();
  const R = HATCH + 0.13;
  ring.moveTo(-R, -R).lineTo(R, -R).lineTo(R, R).lineTo(-R, R).lineTo(-R, -R);
  const hole = new THREE.Path();
  hole.moveTo(-HATCH, -HATCH).lineTo(-HATCH, HATCH).lineTo(HATCH, HATCH).lineTo(HATCH, -HATCH).lineTo(-HATCH, -HATCH);
  ring.holes.push(hole);
  const rim = new THREE.Mesh(keep(new THREE.ExtrudeGeometry(ring, { depth: 0.05, bevelEnabled: false }).rotateX(-Math.PI / 2)), rimMat);
  // İki kanat, dış kenarlarından menteşeli; açılınca aşağı sarkar.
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
  // Kapalıyken kanatların arasından sızan ışık: aşağıda bir şey yanıyor.
  const seamMat = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff6a1f).multiplyScalar(2.2), transparent: true }));
  const seam = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.035, HATCH * 2 - 0.1).rotateX(-Math.PI / 2)), seamMat);
  seam.position.y = 0.05;
  // Çukur: içi görünen bir kutu; dibi sarı, ağzı koyu kırmızı, alev gibi titrer.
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
  // Ağızdan taşan alevler: üç ışıltı, kapak açıkken yükselip söner.
  const flameTex = keep(texture("rgb(255 120 30 / 0.9)"));
  const flames = [0, 1, 2].map((i) => {
    const s = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: flameTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })));
    s.position.set((i - 1) * 0.42, 0.3, (i % 2) * 0.3 - 0.15);
    hatch.add(s);
    return s;
  });
  hatch.add(rim, seam, pit, fire);
  group.add(hatch);
  // Kıvılcımlar: biri düşünce ağızdan fışkırır.
  const SPARKS = 28;
  const sparkPos = new Float32Array(SPARKS * 3);
  const sparkVel = new Float32Array(SPARKS * 3);
  const sparkGeo = keep(new THREE.BufferGeometry());
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeo.boundingSphere = new THREE.Sphere(CHECK.clone(), 8);
  const sparkMat = keep(new THREE.PointsMaterial({ color: new THREE.Color(0xffa040).multiplyScalar(2), size: 0.11, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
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

  // Sıranın şeridi: zeminde iki ince çizgi; sıra yukarıdan da "sıra" diye okunsun.
  const LANE = (QUEUE - 1) * SLOT_GAP + 1;
  const stripGeo = keep(new THREE.BoxGeometry(0.045, 0.02, LANE));
  const stripMat = keep(new THREE.MeshBasicMaterial({ color: 0x6f6f78 }));
  for (const side of [-1, 1]) {
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.position.set(side * 0.62, 0.01, SLOT_AT - 0.45 + LANE / 2);
    hatch.add(strip);
  }

  // ── Kalabalık ──
  let nextBal = 0;
  const people: Person[] = [];
  const paint = (p: Person, tone: "idle" | "yes" | "no") => {
    const c = p.tex.image as HTMLCanvasElement;
    paintTag(c.getContext("2d")!, c.width, c.height, o.fonts, p.bal, tone, p.mine);
    p.tex.needsUpdate = true;
  };
  const slotX = (i: number) => CHECK.x + Math.sin(i * 1.7) * 0.14;
  const slotZ = (i: number) => CHECK.z + SLOT_AT + i * SLOT_GAP;
  const LANE_END = slotZ(QUEUE) + 0.2;
  let bounds = WIDE;
  /** Yeni bir hedef: sıranın şeridi geçilmez, herkes meydanın kendi yanında dolaşır. */
  const wander = (p: Person) => {
    const left = p.x < CHECK.x;
    const from = left ? bounds.x0 : CHECK.x + 1.05;
    const to = left ? CHECK.x - 1.05 : bounds.x1;
    p.tx = from + Math.random() * (to - from);
    p.tz = bounds.z0 + Math.random() * (bounds.z1 - bounds.z0);
  };
  const colorOf = (p: Person, c: THREE.Color) => {
    bodies.setColorAt(p.i, c);
    bodies.instanceColor!.needsUpdate = true;
  };
  for (let i = 0; i <= N; i++) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 104;
    const tex = keep(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    // Etiket ışıma eşiğinin altında kalsın diye biraz kısılır; yoksa yazı parlamada kaybolur.
    const tag = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false, color: 0xeeeeee, opacity: 0 })));
    tag.renderOrder = 5;
    tag.visible = false;
    group.add(tag);
    const mine = i === N;
    const p: Person = { i, x: 0, z: 0, y: 0, vx: 0, vz: 0, tx: 0, tz: 0, pause: Math.random() * 2, bal: 0, tint: mine ? MINE : TINTS[i % TINTS.length]!, mode: mine ? "gone" : "roam", slot: -1, clock: 0, seed: Math.random() * 6.28, s: mine ? 0 : 1, spin: 0, tag, tex, a: 0, k: 0, mine };
    people.push(p);
    bodies.setColorAt(i, p.tint);
    if (mine) continue;
    p.bal = BALANCES[nextBal++ % BALANCES.length]!;
    paint(p, "idle");
    // İlk yerleşim: meydanın iki yanına dağılır.
    p.x = CHECK.x + (i % 2 ? 1 : -1);
    wander(p);
    p.x = p.tx;
    p.z = p.tz;
    wander(p);
  }
  const you = people[N]!;
  /** Sıra, baştan sona. Sahne açılırken dolu başlar: ilk karar hemen görülür. */
  const queue: Person[] = [];
  for (let i = 0; i < QUEUE; i++) {
    const p = people[i]!;
    p.mode = "queue";
    p.x = slotX(i);
    p.z = slotZ(i);
    queue.push(p);
  }
  let held: Person | null = null;
  let station: Person | null = null;
  let open = 0;
  let armed = 0;
  let refill = 1.4;
  let live = false;

  const respawn = (p: Person) => {
    p.bal = BALANCES[nextBal++ % BALANCES.length]!;
    paint(p, "idle");
    colorOf(p, p.tint);
    // Meydanın kenarından girer: soldan, sağdan ya da önden.
    const side = Math.floor(Math.random() * 3);
    p.x = side === 0 ? bounds.x0 - 1.2 : side === 1 ? bounds.x1 + 1.2 : bounds.x0 + Math.random() * (bounds.x1 - bounds.x0);
    p.z = side === 2 ? bounds.z1 + 1.2 : bounds.z0 + Math.random() * (bounds.z1 - bounds.z0);
    p.y = p.vx = p.vz = p.spin = p.s = 0;
    p.pause = 0;
    p.mode = "roam";
    wander(p);
  };
  const judge = (p: Person, rule: number) => {
    const yes = p.bal >= rule;
    paint(p, yes ? "yes" : "no");
    if (yes) colorOf(p, GOLD);
    p.mode = yes ? "in" : "fall";
    p.clock = 0;
    station = null;
    o.onJudge(yes, p.mine, p.bal);
  };
  const finish = (p: Person, ok: boolean | null) => {
    p.mode = "gone";
    p.s = 0;
    p.clock = 0.5 + Math.random() * 1.6;
    if (p.mine) o.onGuestEnd(ok);
  };
  const leaveQueue = (p: Person) => {
    const at = queue.indexOf(p);
    if (at >= 0) queue.splice(at, 1);
  };
  const nearGuards = (x: number, z: number) => Math.hypot(x - CHECK.x, z - CHECK.z) < DROP || o.guards.some((g) => Math.hypot(x - g.x, z - g.z) < DROP * 0.9);

  // ── İmleç ──
  const mid = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.5);
  const at = new THREE.Vector3();
  const centre = new THREE.Vector3();
  /** Işının değdiği, tutulabilir silüet. */
  const pick = (ray: THREE.Ray) => {
    if (!live) return null;
    const reach = (o.mobile ? 0.62 : 0.46) ** 2;
    let best: Person | null = null;
    let bestD = reach;
    for (const p of people) {
      if (p.mode !== "roam" && p.mode !== "queue") continue;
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
      p.mode = "roam";
      p.pause = 0.5;
      wander(p);
    }
  }
  function knock(bal: number) {
    if (you.mode !== "gone" || !live) return false;
    you.bal = bal;
    paint(you, "idle");
    colorOf(you, MINE);
    you.x = CHECK.x + 1.3;
    you.z = CHECK.z + 0.55;
    you.y = 5;
    you.vx = you.vz = you.spin = 0;
    you.s = 1;
    you.clock = 0;
    you.mode = "drop";
    return true;
  }

  const dummy = new THREE.Object3D();
  const fx = new Float32Array(N + 1);
  const fz = new Float32Array(N + 1);
  const steerable = (p: Person) => p.mode === "roam" || p.mode === "queue";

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
    bounds = f.portrait ? NARROW : WIDE;
    const cursor = !!f.ray && !!f.ray.intersectPlane(mid, at);

    // Sıraya katılım: boşluk varsa, kuyruğun ucuna en yakın gezgin sıraya girer.
    refill -= dt;
    if (refill <= 0 && queue.length < QUEUE) {
      refill = 0.9 + Math.random() * 0.8;
      const ex = slotX(queue.length);
      const ez = slotZ(queue.length);
      let best: Person | null = null;
      let bestD = 1e9;
      for (const p of people) {
        if (p.mode !== "roam" || p.s < 0.9) continue;
        const d = Math.hypot(p.x - ex, p.z - ez);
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
    // Kapak boş mu: üstünde kimse yok, kapalı ve az önce geçen yoldan çekildi.
    const free = !station && open < 0.05 && !people.some((p) => p.mode === "fall" || (p.mode === "in" && p.clock < 0.4));
    // Sıranın başı: kapak boşsa ve kimse araya girmediyse denetime yürür.
    const waiting = people.some((p) => p.mode === "summon" || p.mode === "drop");
    const head = queue[0];
    if (free && !waiting && head && Math.hypot(head.x - slotX(0), head.z - slotZ(0)) < 0.3) {
      queue.shift();
      head.mode = "summon";
    }

    // Birbirini itme: kimse kimsenin içinden geçmez.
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
        if (d > 0.56 || d < 1e-4) continue;
        const push = ((0.56 - d) / d) * 4;
        fx[a] = fx[a]! + dx * push;
        fz[a] = fz[a]! + dz * push;
        fx[b] = fx[b]! - dx * push;
        fz[b] = fz[b]! - dz * push;
      }
    }

    let inspecting = false;
    let falling = false;
    // Elinde biri varken imleç daha az ürkütür: korumaya giden yol açılır ama meydan dağılmaz.
    const scare = held ? FLEE * 0.55 : FLEE;
    const away = (1 - f.crowd) ** 2 * 4.5;
    for (const p of people) {
      p.clock += dt;
      let near = 9;
      if (cursor) near = Math.hypot(p.x - at.x, p.z - at.z);
      if (steerable(p)) {
        let wx = 0;
        let wz = 0;
        if (p.mode === "queue") {
          const i = queue.indexOf(p);
          const dx = slotX(i) - p.x;
          const dz = slotZ(i) - p.z;
          const d = Math.hypot(dx, dz);
          const sp = Math.min(1.9, d * 3.2);
          if (d > 0.02) {
            wx = (dx / d) * sp;
            wz = (dz / d) * sp;
          }
        } else {
          p.pause -= dt;
          const dx = p.tx - p.x;
          const dz = p.tz - p.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.3) {
            p.pause = 0.5 + Math.random() * 2.4;
            wander(p);
          } else if (p.tx < CHECK.x !== p.x < CHECK.x) {
            // İmleç onu şeridin öbür yanına sürdü: artık o yanda dolaşır.
            wander(p);
          } else if (p.pause <= 0) {
            wx = (dx / d) * 0.85;
            wz = (dz / d) * 0.85;
          }
          // Gezginler sıranın şeridine ve kapının önüne girmez; sınırın dışına çıkan içeri döner.
          if (Math.abs(p.x - CHECK.x) < 0.85 && p.z > CHECK.z - 1.3 && p.z < LANE_END) wx += (p.x < CHECK.x ? -1 : 1) * 1.4;
          // Korumaların içinden de geçmez.
          for (const g of o.guards) {
            const gx = p.x - g.x;
            const gz = p.z - g.z;
            const gd = Math.hypot(gx, gz);
            if (gd < 1.05 && gd > 1e-3) {
              wx += (gx / gd) * (1.05 - gd) * 6;
              wz += (gz / gd) * (1.05 - gd) * 6;
            }
          }
          if (p.z < bounds.z0) wz += (bounds.z0 - p.z) * 2.2;
          if (p.z > bounds.z1) wz -= (p.z - bounds.z1) * 2.2;
          if (p.x < bounds.x0) wx += (bounds.x0 - p.x) * 2.2;
          if (p.x > bounds.x1) wx -= (p.x - bounds.x1) * 2.2;
        }
        // İmleçten kaçış: yalnızca yakındakiler, yaklaştıkça hızlanarak; imleç onlardan hızlıdır.
        if (near < scare && near > 1e-3) {
          const w = (1 - near / scare) ** 0.7 * 3.3;
          wx += ((p.x - at.x) / near) * w;
          wz += ((p.z - at.z) / near) * w;
        }
        wx += fx[p.i]!;
        wz += fz[p.i]!;
        const k = 1 - Math.exp(-dt * 7);
        p.vx += (wx - p.vx) * k;
        p.vz += (wz - p.vz) * k;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y += (0 - p.y) * Math.min(1, dt * 12);
        p.s += (1 - p.s) * Math.min(1, dt * 5);
      } else if (p.mode === "held") {
        // Elde: imlecin altında, yerden yukarıda; hızına göre sallanır.
        const k = 1 - Math.exp(-dt * 24);
        const nx = cursor ? p.x + (at.x - p.x) * k : p.x;
        const nz = cursor ? p.z + (at.z - p.z) * k : p.z;
        p.vx = (nx - p.x) / Math.max(dt, 1e-3);
        p.vz = (nz - p.z) / Math.max(dt, 1e-3);
        p.x = nx;
        p.z = nz;
        p.y += (0.6 - p.y) * Math.min(1, dt * 14);
      } else if (p.mode === "summon") {
        // Kapak doluysa kenarında, geldiği yanda bekler; boşalınca üstüne çıkar.
        let gx = CHECK.x;
        let gz = CHECK.z;
        if (!free) {
          const ox = p.x - CHECK.x;
          const oz = p.z - CHECK.z;
          const od = Math.hypot(ox, oz);
          gx += od > 0.3 ? (ox / od) * (HATCH + 0.45) : 0;
          gz += od > 0.3 ? (oz / od) * (HATCH + 0.45) : HATCH + 0.45;
        }
        const dx = gx - p.x + fx[p.i]! * 0.15;
        const dz = gz - p.z + fz[p.i]! * 0.15;
        const d = Math.hypot(dx, dz);
        const sp = Math.min(2.6, d * 4 + (free ? 0.4 : 0));
        p.vx = (dx / Math.max(d, 1e-3)) * sp;
        p.vz = (dz / Math.max(d, 1e-3)) * sp;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y += (0 - p.y) * Math.min(1, dt * 10);
        if (d < 0.32 && free && !station) {
          p.mode = "check";
          p.clock = 0;
          station = p;
        }
      } else if (p.mode === "check") {
        inspecting = true;
        p.x += (CHECK.x - p.x) * Math.min(1, dt * 9);
        p.z += (CHECK.z - p.z) * Math.min(1, dt * 9);
        p.vx = p.vz = 0;
        if (p.clock > 0.8) judge(p, f.rule);
      } else if (p.mode === "in") {
        // İçeri: kapıya doğru seker, ışığın içinde küçülür.
        const e = clamp01(p.clock / 1.05);
        p.x = CHECK.x + (o.portal.x - CHECK.x) * e;
        p.z = CHECK.z + (o.portal.z + 0.15 - CHECK.z) * e;
        p.y = Math.abs(Math.sin(e * Math.PI * 3)) * 0.2;
        p.s = 1 - e * 0.55;
        if (e >= 1) finish(p, true);
      } else if (p.mode === "fall") {
        // Kapak açılır; bir an havada kalır, sonra döne döne ateşe düşer.
        falling = falling || p.clock < 0.8;
        const tf = p.clock - 0.16;
        if (tf > 0) {
          p.y = -8 * tf * tf;
          p.spin += dt * 8;
        }
        if (p.clock - dt <= 0.3 && p.clock > 0.3) burst();
        if (p.y < -3) finish(p, false);
      } else if (p.mode === "drop") {
        // Ziyaretçinin silüeti yukarıdan düşer, yere değince kapağa yürür.
        const e = clamp01(p.clock / 0.55);
        p.y = (1 - e) ** 2 * 5;
        if (e >= 1) p.mode = "summon";
      } else if (!p.mine && p.clock > 0) {
        p.clock -= dt * 2;
        if (p.clock <= 0) respawn(p);
      }

      // Çizim
      const gone = p.mode === "gone";
      const speed = Math.hypot(p.vx, p.vz);
      const walk = steerable(p) || p.mode === "summon" ? Math.min(1, speed / 0.8) : 0;
      const size = gone ? 0 : p.s * f.crowd * Math.min(1, f.crowd * 4);
      const step = Math.sin(t * 9 + p.seed);
      // Açılış kayarken kalabalık meydanın ortasından dışarı doğru dağılır (kaydırma geri alınırsa toplanır).
      const ox = p.x - CHECK.x;
      const oz = p.z - CHECK.z - 2.4;
      const far = (away * (0.6 + p.seed * 0.13)) / Math.max(0.4, Math.hypot(ox, oz));
      const px = p.x + ox * far;
      const pz = p.z + oz * far;
      dummy.position.set(px, p.y + Math.abs(step) * 0.06 * walk, pz);
      if (p.mode === "fall") dummy.rotation.set(p.spin * 0.7, 0, p.spin);
      else if (p.mode === "held") dummy.rotation.set(clamp(p.vz * 0.05) + Math.sin(t * 13 + p.seed) * 0.1, 0, clamp(-p.vx * 0.05) + Math.sin(t * 11) * 0.16);
      else if (p.mode === "check") dummy.rotation.set(0, 0, Math.sin(t * 22) * 0.04);
      else dummy.rotation.set(p.vz * 0.11, 0, -p.vx * 0.11 + step * 0.07 * walk);
      dummy.scale.setScalar(Math.max(1e-4, size));
      dummy.updateMatrix();
      bodies.setMatrixAt(p.i, dummy.matrix);
      const lift = 1 / (1 + Math.max(0, p.y) * 1.3);
      dummy.position.set(px, 0.014, pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(0.74 * size * lift, 1, 0.5 * size * lift).multiplyScalar(p.y < -0.05 ? 0 : 1).max(tiny);
      dummy.updateMatrix();
      shadows.setMatrixAt(p.i, dummy.matrix);

      // Etiket: işi olanlarda ve imlecin yakınındakilerde.
      const want = gone ? 0 : p.mode === "roam" ? (f.touch ? 0.85 : near < 1.7 ? 1 : 0) : p.mode === "in" || p.mode === "fall" ? (p.clock < 0.6 ? 1 : 0) : 1;
      p.a += (want - p.a) * Math.min(1, dt * 9);
      p.tag.visible = p.a > 0.02;
      if (p.tag.visible) {
        (p.tag.material as THREE.SpriteMaterial).opacity = p.a * clamp01(f.crowd * 2 - 1);
        // Sırada etiket yana geçer (bir konuk listesi gibi); yoksa başın üstünde durur.
        p.k += ((p.mode === "queue" ? 1 : 0) - p.k) * Math.min(1, dt * 8);
        const above = Math.max(p.y, 0) + 1.2 * p.s + f.tagH * 0.75;
        p.tag.position.set(px + p.k * (0.42 + f.tagH * 1.23), above + (0.6 - above) * p.k, pz);
        // Dokunmatikte gezenlerin etiketi hep açıktır; kalabalığı örtmesin diye küçük durur.
        const th = f.tagH * (f.touch && p.mode === "roam" ? 0.78 : 1);
        p.tag.scale.set(th * 2.46, th, 1);
      }
    }
    bodies.instanceMatrix.needsUpdate = true;
    shadows.instanceMatrix.needsUpdate = true;

    // Kapak: düşen biri varken açık; alevler ağızdan taşar, sonra kapanır.
    open += ((falling ? 1 : 0) - open) * (1 - Math.exp(-dt * (falling ? 26 : 8)));
    leaves[0]!.rotation.z = -open * 1.42;
    leaves[1]!.rotation.z = open * 1.42;
    seamMat.opacity = (0.55 + Math.sin(t * 5) * 0.15) * (1 - open);
    pitMat.uniforms.uTime!.value = t;
    pitMat.uniforms.uHeat!.value = 1.1 + open * 0.7;
    fire.intensity = 1.5 + open * 34;
    flames.forEach((s, i) => {
      const beat = 0.5 + 0.5 * Math.sin(t * (7 + i * 2.3) + i * 2);
      (s.material as THREE.SpriteMaterial).opacity = open * (0.5 + beat * 0.4);
      s.position.y = 0.25 + open * (0.5 + beat * 0.5);
      s.scale.setScalar(open * (1.2 + beat * 0.8));
    });
    // Elindeki silüet korumaların menzilindeyse kapağın çerçevesi yanar: "buraya bırak".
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
    /** Işın tutulabilir bir silüete değiyor mu (imleç için). */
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
