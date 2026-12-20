import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import { MARK_PATH } from "../brand";
import { lerp, NOISE, noiseAt, smooth } from "./beats";
import { buildCrowd, CHECK } from "./crowd";
import { paintRadial, type Fonts } from "./paint";
import { getStory } from "./story";

/*
  Kapı sahnesi, yukarıdan izlenen bir meydan. Işıklı kapının önünde bir kapak, kapağın iki yanında
  işaret biçimli iki nöbetçi, kapının yanında da markanın üç boyutlu işareti olan fedai durur. Meydanda
  insan silüetleri dolaşır ve sıraya girer (crowd.ts): bakiyesi kuralı tutan kapıdan içeri seker,
  tutmayanın altındaki kapak açılır ve ateşe düşer. Fedai gelene eğilip bakar, onaylarken başını
  sallar, geri çevirirken "hayır" der; nöbetçiler ona eşlik eder. Ziyaretçi silüetleri tutup korumalara
  sürükleyebilir, kendi cüzdanını da gönderebilir (`knock`): leylak bir silüet meydana düşer ve aynı
  denetimden geçer; kuralı da ziyaretçi seçer (story.ts). Fedaiye dokununca irkilip tepki verir (`poke`).
  Sahne iki yerde oynar: açılış (meydan işler, kamera yukarıdadır) ve gürültü perdesi (kamera fedainin
  hizasına iner, fedai parçacıklara dağılıp yeniden toplanır). Perde bitince sahne kesilmez: kapı yere
  iner, fedai küçülüp yatarak dizüstünün kapağındaki işarete konar (`hand`, 0 → 1) ve masa sahnesi
  (desk.ts) onun altında büyür.
*/
const PARTS = MARK_PATH.split(/(?=M)/);
const svg = new SVGLoader();
const shapesOf = (d: string) => svg.parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`).paths.flatMap((p) => p.toShapes());

/** İşaretin bir parçasını kalınlaştırır; merkez (0,0,0)'a taşınır, birim hâlâ işaret birimidir (256 × 242). */
function markGeo(d: string, depth: number, bevel: number, seg: number) {
  const g = new THREE.ExtrudeGeometry(shapesOf(d), { depth, curveSegments: seg, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelSegments: 4 });
  g.translate(-128, -121, -depth / 2);
  return g;
}

/** Fedai 2,15 birim boyunda; nöbetçiler 1,45. İşaretin y ekseni aşağı baktığı için ölçek y'de eksi. */
const BIG = 2.15 / 242;
const SMALL = 1.45 / 242;
const PORTAL = new THREE.Vector3(-0.45, 0, -2.3);
const POST = new THREE.Vector3(2.05, 0, -0.55);
/** Fedainin süzüldüğü yükseklik (gövdesinin ortası). */
const HOVER = 1.9;
/** Nöbetçilerin yerdeki yerleri: kapağın iki yanı. */
const SENTRIES = [new THREE.Vector3(CHECK.x - 1.95, 0, CHECK.z + 0.1), new THREE.Vector3(CHECK.x + 1.95, 0, CHECK.z + 0.1)];
/** Açılışta kameranın yerden açısı (radyan) ve kadraja sığması gereken meydan: genişlik, ekrandaki
    yükseklik ve bakılan nokta. Dik ekranda meydan daralır, kapının üstü kadrajın dışında kalabilir. */
const ELEV = 1.0;
const PLAZA = { wide: { w: 10, h: 9.9, x: -0.45, z: 1.25 }, narrow: { w: 6.7, h: 7, x: -0.2, z: 2.2 } };
/** Gürültü perdesinde kameranın fedaiye baktığı yön (x ekseninden açı) ve fedainin ona dönüşü. */
const ACT_ANGLE = Math.atan2(POST.z - PORTAL.z, POST.x - PORTAL.x);
const ACT_YAW = Math.PI / 2 - ACT_ANGLE;
const ORANGE = 0xd53e0f;
const PALETTE = ["#f5f0e8", "#b8a4ff", "#ffc83d", "#ff8fb8", "#7c97ff"];

function arch(w: number, h: number) {
  const r = w / 2;
  const s = new THREE.Shape();
  s.moveTo(-r, 0);
  s.lineTo(-r, h - r);
  s.absarc(0, h - r, r, Math.PI, 0, true);
  s.lineTo(r, 0);
  s.lineTo(-r, 0);
  return s;
}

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
  /** Açılış ekranı ne kadar yukarı kaydı (0 → 1). */
  heroOut: number;
  /** Gürültü perdesinin ilerlemesi; perde ekranda değilse `actOn` false. */
  act: number;
  actOn: boolean;
  /** Masa sahnesine devir (0 → 1) ve fedainin konacağı yer: kapaktaki işaretin merkezi ve boyu. */
  hand: number;
  land: { pos: THREE.Vector3; size: number };
  /** İmleç, -1..1; `pointed` imleç en az bir kez oynadıysa doğrudur. */
  px: number;
  py: number;
  pointed: boolean;
  /** İmlecin o anki ışını (meydan için, yumuşatılmamış); imleç yoksa null. */
  ray: THREE.Ray | null;
  /** Dokunmatik ekran: silüetlerin etiketleri hep açık durur. */
  touch: boolean;
  /** Ekranın CSS pikseliyle yüksekliği: etiketler buna göre boylanır. */
  viewH: number;
  portrait: boolean;
  /** Açılışta sahneye ayrılan alan, ekrana oranla: merkezi ve boyu. Sayfa henüz ölçülmediyse null. */
  stage: { cx: number; cy: number; w: number; h: number } | null;
  camera: THREE.PerspectiveCamera;
  bufferH: number;
}

/** Ziyaretçinin silüetinin durumu: yolda mı, karar ne (henüz yoksa null). */
export interface Guest {
  busy: boolean;
  bal: number;
  ok: boolean | null;
}

export function buildDoor(o: { fonts: Fonts; mobile: boolean; onGuest: (g: Guest) => void }) {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    disposables.push(x);
    return x;
  };

  // ── Işık ──
  const key = new THREE.DirectionalLight(0xfff1e0, 2.1);
  key.position.set(-5, 7, 8);
  const rim = new THREE.DirectionalLight(0x9fb3ff, 1.1);
  rim.position.set(6, 4, -6);
  const doorLight = new THREE.PointLight(0xff7a3c, 12, 16, 1.8);
  doorLight.position.set(PORTAL.x, 2.1, PORTAL.z + 0.9);
  const sky = new THREE.HemisphereLight(0xc9d2ff, 0x1a0d07, 0.4);
  group.add(key, rim, doorLight, sky);

  // ── Kapı ──
  // Çerçeve tek bir kontur: dış kemerden çıkar, iç kemerden geri döner (tabanı açık bir U).
  const frameShape = new THREE.Shape();
  frameShape.moveTo(-1.31, 0);
  frameShape.lineTo(-1.31, 2.4);
  frameShape.absarc(0, 2.4, 1.31, Math.PI, 0, true);
  frameShape.lineTo(1.31, 0);
  frameShape.lineTo(1.1, 0);
  frameShape.lineTo(1.1, 2.4);
  frameShape.absarc(0, 2.4, 1.1, 0, Math.PI, false);
  frameShape.lineTo(-1.1, 0);
  frameShape.lineTo(-1.31, 0);
  const frame = new THREE.Mesh(
    keep(new THREE.ExtrudeGeometry(frameShape, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 3, curveSegments: 40 })),
    keep(new THREE.MeshStandardMaterial({ color: 0x17171b, roughness: 0.62, metalness: 0.12 })),
  );
  frame.position.set(PORTAL.x, 0, PORTAL.z - 0.17);
  const glowMat = keep(
    new THREE.ShaderMaterial({
      uniforms: { uPower: { value: 1.6 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uPower; uniform float uTime; varying vec2 vP;
        void main(){
          vec2 q = vec2(vP.x / 1.1, (vP.y - 1.5) / 1.9);
          float core = exp(-dot(q, q) * 1.5);
          vec3 col = mix(vec3(0.84, 0.17, 0.03), vec3(1.0, 0.80, 0.55), core * core);
          float flick = 0.95 + 0.05 * sin(uTime * 1.7 + vP.y * 3.0);
          gl_FragColor = vec4(col * uPower * flick, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  const glow = new THREE.Mesh(keep(new THREE.ShapeGeometry(arch(2.2, 3.5), 40)), glowMat);
  glow.position.set(PORTAL.x, 0, PORTAL.z);
  // Kapının çevresindeki pus: ışık demeti yokken de kapı "yanıyor" dursun.
  const hazeTex = keep(radialTexture("rgb(255 96 40 / 0.4)"));
  const haze = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: hazeTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 })));
  haze.position.set(PORTAL.x, 2, PORTAL.z - 0.6);
  haze.scale.set(8, 7, 1);
  group.add(frame, glow, haze);

  // ── Fedai ──
  // Mat, yumuşak bir yüzey: parlak oyuncak plastiği yerine kenarlarda hafif bir ışık (sheen).
  const skin = keep(new THREE.MeshPhysicalMaterial({ color: ORANGE, roughness: 0.58, clearcoat: 0.22, clearcoatRoughness: 0.55, sheen: 0.7, sheenColor: 0xff9a6a, sheenRoughness: 0.45 }));
  const dark = keep(new THREE.MeshStandardMaterial({ color: 0x121215, roughness: 0.6 }));
  const seg = o.mobile ? 6 : 10;
  const headGeo = keep(markGeo(PARTS[0]! + PARTS[1]!, 34, 5, seg));
  const eyesGeo = keep(markGeo(PARTS[2]! + PARTS[3]!, 30, 4, seg));
  const torsoGeo = keep(markGeo(PARTS.slice(4).join(""), 34, 5, seg));
  const faceGeo = keep(markGeo(PARTS[1]!, 10, 0, seg));
  // Gözler kısılırken yerinde kalsın diye merkezleri.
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
  guardian.add(solid);
  guardian.position.copy(POST);
  const shadowTex = keep(radialTexture("rgb(0 0 0 / 0.6)"));
  const blobGeo = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const blobMat = keep(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  const guardianShadow = new THREE.Mesh(blobGeo, blobMat);
  guardianShadow.position.set(POST.x, 0.012, POST.z);
  guardianShadow.scale.set(2.9, 1, 1.3);
  group.add(guardian, guardianShadow);

  // ── Parçacıklar: fedainin yüzeyinden örneklenir ──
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
    // Dağınık hâl: fedainin çevresinde, metnin durduğu sol yana taşmayan bir bulut (fedainin kendi ekseninde).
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

  // ── Nöbetçiler: kapağın iki yanında, işaretin küçük hâli ──
  const sentryGeo = keep(markGeo(MARK_PATH, 30, 4, o.mobile ? 3 : 6));
  const sentries = SENTRIES.map((at, i) => {
    const root = new THREE.Group();
    root.rotation.order = "YXZ";
    const mesh = new THREE.Mesh(sentryGeo, skin);
    mesh.scale.set(SMALL, -SMALL, SMALL);
    root.add(mesh);
    const shadow = new THREE.Mesh(blobGeo, blobMat);
    shadow.position.set(at.x, 0.012, at.z);
    group.add(root, shadow);
    return { root, shadow, at, side: i ? 1 : -1 };
  });

  /** Fedainin tepkisi: 1'den 0'a söner; işareti içeri (+) ya da dışarı (-). */
  let react = 0;
  /** Baş sallama (onay) ve "hayır" (ret): 1'den 0'a sayar. */
  let nod = 0;
  let shake = 0;
  /** Denetlerken eğilme ve göz kısma, 0..1. */
  let inspect = 0;
  let blink = 3;
  let eyeX = 0;
  let eyeY = 0;
  let yawBase = 0;
  let pitchBase = 0;
  let live = false;
  /** Dokunulunca irkilme: 1'den 0'a sayar. */
  let poked = 0;
  let rule = getStory().min;
  let guestBal = 0;
  const crowd = buildCrowd({
    fonts: o.fonts,
    mobile: o.mobile,
    guards: [...SENTRIES, new THREE.Vector3(POST.x, 0, POST.z)],
    portal: PORTAL,
    // Karar: fedai ve nöbetçiler tepki verir; ziyaretçinin kendi silüetiyse sayfaya da bildirilir.
    onJudge(yes, mine, bal) {
      react = yes ? 1 : -1;
      if (yes) nod = 1;
      else shake = 1;
      if (mine) o.onGuest({ busy: true, bal, ok: yes });
    },
    onGuestEnd: (ok) => o.onGuest({ busy: false, bal: guestBal, ok }),
  });
  group.add(crowd.group);
  function knock(bal: number) {
    if (!crowd.knock(bal)) return;
    guestBal = bal;
    o.onGuest({ busy: true, bal, ok: null });
  }

  /** Fedaiye dokunuldu: zıplar, gözlerini açar, kapı bir an parlar. */
  function poke() {
    if (poked > 0.35) return;
    poked = 1;
    react = Math.max(react, 0.5);
  }
  const bounds = new THREE.Sphere();
  /** Işın fedaiye değiyor mu (dokunma ve imleç için). */
  const hit = (r: THREE.Ray) => live && guardian.visible && r.intersectsSphere(bounds.set(guardian.position, 1.15));

  const point = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane();
  const ndc = new THREE.Vector2();
  const camDir = new THREE.Vector3();

  function update(f: DoorFrame) {
    const { t, dt } = f;
    // Kural değişti: fedai yeni kuralı başıyla onaylar.
    if (getStory().min !== rule) {
      rule = getStory().min;
      nod = 1;
    }
    const noise = f.actOn ? noiseAt(f.act) : 0;
    const dusty = f.actOn && f.act > 0.004 && f.act < NOISE.formed + 0.05;

    // Devir: kapı yere iner ve ışığı söner; sahnenin ışıkları masanınkilere yerini bırakır.
    const sink = smooth(0, 0.5, f.hand);
    const dim = 1 - smooth(0.25, 0.9, f.hand);
    frame.position.y = glow.position.y = -sink * 4.3;
    key.intensity = 2.1 * dim;
    rim.intensity = 1.1 * dim;
    sky.intensity = 0.4 * dim;
    // Kapı ışığı: perde bitince bir kez parlar.
    const flash = f.actOn ? smooth(NOISE.formed, NOISE.formed + 0.05, f.act) * (1 - smooth(NOISE.formed + 0.05, 1, f.act) * 0.6) : 0;
    const power = (1.5 + flash * 1.2 + Math.max(0, react) * 0.7) * (1 - sink);
    glowMat.uniforms.uPower!.value = power;
    glowMat.uniforms.uTime!.value = t;
    doorLight.intensity = 3.2 * power;
    (haze.material as THREE.SpriteMaterial).opacity = (0.16 + power * 0.1) * (1 - sink);

    // ── Meydan ── Yalnızca açılışta işler. Açılış yukarı kaydıkça kalabalık küçülüp çekilir:
    // kamera gürültü perdesine inerken meydanın içinden geçer.
    const plaza = 1 - smooth(0.08, 0.36, f.heroOut);
    live = plaza > 0.6;
    const tan = Math.tan((f.camera.fov * Math.PI) / 360) * 2;
    const tagH = Math.min(0.8, Math.max(0.3, (26 * tan * f.camera.position.distanceTo(CHECK)) / f.viewH));
    const cs = crowd.update({ t, dt, crowd: plaza, ray: f.ray, portrait: f.portrait, rule, tagH, touch: f.touch });
    /** Fedainin baktığı yer (gözler için -1..1); kimse denetlenmiyorsa null. */
    const gaze: [number, number] | null = cs.inspecting ? [-0.95, -0.6] : null;

    // ── Fedai ──
    react += (0 - react) * Math.min(1, dt * 2.6);
    nod = Math.max(0, nod - dt / 0.6);
    shake = Math.max(0, shake - dt / 0.7);
    inspect += ((gaze ? 1 : 0) - inspect) * Math.min(1, dt * 7);
    poked = Math.max(0, poked - dt / 0.75);
    blink -= dt;
    if (blink < -0.14) blink = 2.4 + Math.random() * 3;
    // Devirde fedai artık kimseye bakmaz: gözleri ortalanır, işaretin kendisi olur.
    const land = smooth(0.06, 0.94, f.hand);
    const calm = 1 - smooth(0, 0.3, f.hand);
    // Bakış: denetlenen cüzdan varsa ona, yoksa imlece. Denetlerken ve "hayır" derken gözler kısılır.
    const lookX = (gaze ? gaze[0] : f.px) * calm;
    const lookY = (gaze ? gaze[1] : f.py) * calm;
    eyeX += (lookX * 7 - eyeX) * Math.min(1, dt * 8);
    eyeY += (-lookY * 5 - eyeY) * Math.min(1, dt * 8);
    const lid = blink < 0 && calm > 0.5 ? 0.12 : 1 - Math.max(inspect * 0.42, Math.min(1, shake * 2) * 0.55) + Math.sin(poked * Math.PI) * 0.22;
    eyes.scale.y = lid;
    eyes.position.set(eyeX, eyeY + EYE_Y * (1 - lid), 10);
    // Beklerken ağırlığını bir yandan öbürüne verir; onayda zıplar, rette cüzdana doğru çıkışır.
    const sway = Math.sin(t * 0.8);
    const bob = Math.sin(t * 1.3) * 0.05;
    const lunge = Math.sin((1 - shake) * Math.PI) * (shake > 0 ? 1 : 0);
    guardian.position.set(POST.x + sway * 0.04 - inspect * 0.1 - lunge * 0.26, HOVER + bob + Math.max(0, react) * 0.2 - inspect * 0.05, POST.z + inspect * 0.12 + lunge * 0.2);
    // Gürültü perdesinde kamera yana geçer; fedai yüzünü ona döner.
    const turn = smooth(0.15, 1, f.heroOut) * ACT_YAW;
    yawBase += (lookX * 0.32 - 0.12 + turn - yawBase) * Math.min(1, dt * 4);
    // Açılışta kamera yukarıdadır: fedai yüzünü ona kaldırır.
    const up = 1 - smooth(0.15, 0.9, f.heroOut);
    pitchBase += (-lookY * 0.1 + inspect * 0.08 - up * 0.55 - pitchBase) * Math.min(1, dt * 4);
    guardian.rotation.y = yawBase + Math.sin((1 - shake) * Math.PI * 5) * 0.3 * shake;
    guardian.rotation.x = pitchBase + Math.sin((1 - nod) * Math.PI * 4) * 0.2 * nod;
    guardian.rotation.z = sway * 0.022 + inspect * 0.07 + lunge * 0.1;
    // Dokununca zıplar ve yana yatıp doğrulur.
    const hop = Math.sin((1 - poked) * Math.PI) * (poked > 0 ? 1 : 0);
    guardian.position.y += hop * 0.32;
    guardian.rotation.z += Math.sin((1 - poked) * Math.PI * 2) * 0.16 * poked;
    // Devir: yay çizerek kapağın üstüne iner, sırtüstü yatar, işaretin boyuna küçülür ve yassılaşır.
    if (land > 0) {
      guardian.position.lerp(f.land.pos, land);
      guardian.position.y += Math.sin(land * Math.PI) * 0.7;
      guardian.rotation.set(lerp(guardian.rotation.x, -Math.PI / 2, land), lerp(guardian.rotation.y, 0, land), lerp(guardian.rotation.z, 0, land));
    }
    guardian.scale.setScalar(lerp(1, f.land.size / 2.15, land));
    solid.scale.z = BIG * lerp(1, 0.08, smooth(0.55, 1, land));
    face.visible = land < 0.7;
    guardian.visible = f.hand < 0.985;
    guardianShadow.visible = land < 0.9;
    guardianShadow.position.set(guardian.position.x, 0.012, guardian.position.z);
    guardianShadow.scale.set(2.9 - bob * 4, 1, 1.3 - bob * 2).multiplyScalar(1 - land);

    // ── Nöbetçiler ── Kapağa dönük durur; denetlenene eğilir, onayda zıplar, rette başlarını sallar.
    for (const s of sentries) {
      const { root } = s;
      root.visible = s.shadow.visible = plaza > 0.01;
      if (!root.visible) continue;
      const beat = Math.sin(t * 1.5 + s.side);
      root.position.set(s.at.x - s.side * inspect * 0.2, 0.86 + beat * 0.04 + Math.max(0, react) * 0.3, s.at.z);
      // Açılış kayarken nöbetçiler fedaiye doğru çekilip onda erir: sahnede tek koruma kalır.
      root.position.lerp(guardian.position, (1 - plaza) ** 2);
      root.rotation.set(-0.72, -s.side * 0.2 + Math.sin((1 - shake) * Math.PI * 5) * 0.3 * shake, s.side * inspect * 0.2 + beat * 0.03);
      root.scale.setScalar(plaza);
      s.shadow.scale.set(1.7 * plaza, 1, 0.9 * plaza).multiplyScalar(plaza);
    }

    // ── Parçacıklar ──
    solid.visible = !dusty;
    dust.visible = dusty;
    if (dusty) {
      dustMat.uniforms.uNoise!.value = noise;
      dustMat.uniforms.uTime!.value = t;
      dustMat.uniforms.uPx!.value = f.bufferH * f.camera.projectionMatrix.elements[5]! * 0.5;
      // İmleç fedainin düzlemine düşürülür, parçacıklar oradan kaçar.
      f.camera.getWorldDirection(camDir);
      plane.setFromNormalAndCoplanarPoint(camDir, guardian.position);
      ray.setFromCamera(ndc.set(f.px, f.py), f.camera);
      if (f.pointed && ray.ray.intersectPlane(plane, point)) dustMat.uniforms.uPoint!.value.copy(guardian.worldToLocal(point));
    }
    return { power, hole: cs.hole, heat: cs.heat };
  }

  /** Kamera: açılıştan gürültü perdesine süzülür, perdede fedainin çevresinde hafifçe döner. */
  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  function cam(f: DoorFrame) {
    const far = f.portrait ? 1.3 : 1;
    const k = smooth(0.15, 1, f.heroOut);
    const orbit = f.actOn ? f.act * 0.55 : 0;
    // Açılış: meydana yukarıdan bakılır; meydan, sayfanın ona ayırdığı alana sığacak uzaklıktan ve o
    // alanın ortasına kaydırılarak çekilir.
    const plaza = f.portrait ? PLAZA.narrow : PLAZA.wide;
    let dist = f.portrait ? 17 : 22;
    let heroX = f.portrait ? 0 : 0.22;
    let heroY = f.portrait ? -0.2 : 0;
    if (f.stage) {
      const tan = Math.tan((f.camera.fov * Math.PI) / 360) * 2;
      dist = Math.min(34, Math.max(11, plaza.h / (tan * f.stage.h), plaza.w / (tan * f.camera.aspect * f.stage.w)));
      heroX = f.stage.cx - 0.5;
      heroY = f.stage.cy - 0.5;
    }
    // Perdede kamera, kapı tam fedainin arkasında kalacak açıya geçer ve çevresinde hafifçe döner.
    const ang = ACT_ANGLE + (orbit - 0.27) * 0.5 + Math.sin(f.t * 0.3) * 0.025;
    pos.set(lerp(plaza.x, POST.x + Math.cos(ang) * 7.6 * far, k), lerp(dist * Math.sin(ELEV), 1.6, k), lerp(plaza.z + dist * Math.cos(ELEV), POST.z + Math.sin(ang) * 7.6 * far, k));
    // Açılışta kamera imleci hafifçe izler: meydanın derinliği böyle hissedilir.
    if (f.pointed) {
      pos.x += f.px * 0.3 * (1 - k);
      pos.z -= f.py * 0.2 * (1 - k);
    }
    look.set(lerp(plaza.x, POST.x, k), lerp(0, HOVER, k), lerp(plaza.z, POST.z, k));
    // Dik ekranda sahne açılışta üstte, başlığın üzerinde durur; perdede metnin altına iner.
    return { pos, look, ox: lerp(heroX, f.portrait ? 0 : 0.21, k), oy: lerp(heroY, f.portrait ? 0.2 : 0, k) };
  }

  return {
    group,
    update,
    cam,
    knock,
    poke,
    hit,
    /** Meydandaki silüetler: tutma, bırakma, imlecin altında tutulabilir biri var mı, elde biri var mı. */
    grab: crowd.grab,
    release: crowd.release,
    over: crowd.over,
    holding: crowd.holding,
    /** Zemindeki ışık havuzunun merkezi. */
    pool: new THREE.Vector3(PORTAL.x, 0, PORTAL.z),
    dispose() {
      crowd.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}
