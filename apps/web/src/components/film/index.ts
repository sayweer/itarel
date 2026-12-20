import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { clamp01, DEV, lerp, smooth } from "./beats";
import { buildDesk } from "./desk";
import { buildDoor, type Guest } from "./door";
import type { Copy, Fonts } from "./paint";
import { filmRects, tryOpen } from "./story";

/*
  Turun filmi: sayfanın arkasında duran tek bir WebGL tuvali. İki sahnesi var, kapı (door.ts) ve iki
  ekran (desk.ts); hangisinin oynayacağını ve nereye kadar ilerlediğini sayfadaki `[data-shot]`
  bölümlerinin kaydırma konumu belirler. Sahneler arasında kesme yoktur: iki ekran bölümü ekrana
  girerken (bir ekran boyu kaydırma) kapı yere iner, fedai dizüstünün kapağındaki işarete konar, masa
  onun altında büyür ve kamera bir pozdan ötekine süzülür (`hand`). Kaydırma değerleri yumuşatılarak
  okunur, bu yüzden tekerlek kesik kesik dönse de kamera akar. Tuval tıklama almaz; fedaiye ve telefona
  dokunma, meydandaki silüetleri tutup sürükleme pencereden dinlenir ve ışınla sınanır. Zemin de buradadır:
  kapağın altındaki ateş çukuru için delinir (`uHole`). Hiçbir çekim ekranda değilken kare çizilmez.
*/
export interface FilmOptions {
  copy: Copy;
  fonts: Fonts;
  lang: "tr" | "en";
  onGuest: (g: Guest) => void;
}

const SHOTS = ["hero", "noise", "devices"] as const;
type Shot = (typeof SHOTS)[number];
/** Sayfanın zemin rengi (#0e0e10) ve onun ton eşlemesinden önceki karşılığı: nötr ton eşlemesi koyu
    tonları daha da koyulttuğu için sahne bu açık griyle boyanır, ekrana sayfanın rengi olarak çıkar. */
const PAPER = 0x0e0e10;
const BG = 0x2d2d2e;
const HERO_PAPER = 0x131d33;
const HERO_BG = 0x1d2b47;
const DARK_PAPER = new THREE.Color(PAPER);
const DARK_BG = new THREE.Color(BG);
const HERO_PAPER_COLOR = new THREE.Color(HERO_PAPER);
const HERO_BG_COLOR = new THREE.Color(HERO_BG);

export function createFilm(canvas: HTMLCanvasElement, o: FilmOptions) {
  const mobile = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
  // Geniş ekranda kareler ışıma geçişinden (bloom) geçer; kenar yumuşatma orada, çok örnekli hedefte yapılır.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: mobile, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75));
  renderer.toneMapping = THREE.NeutralToneMapping;

  const scene = new THREE.Scene();
  // Arka plan rengi yalnızca çıktı geçişinde (geniş ekran) ton eşlemesinden geçer.
  const curSceneBg = (mobile ? HERO_PAPER_COLOR : HERO_BG_COLOR).clone();
  const curFloorBg = HERO_BG_COLOR.clone();
  scene.background = curSceneBg;
  const fog = new THREE.Fog(curFloorBg.getHex(), 24, 58);
  scene.fog = fog;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.52;
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 90);

  // Zemin: Ege Alacakaranlığı (Aegean Dusk) — teras ötesinde lacivert-altın usturlap gökyüzü, solda koşma örgülü arduvaz avlu, sağda altın halkalı sıcak mermer sığınak.
  const floorMat = new THREE.ShaderMaterial({
    uniforms: {
      uPool: { value: new THREE.Vector3() },
      uGlow: { value: 1 },
      uDots: { value: 1 },
      uTheme: { value: 1 },
      uBg: { value: curFloorBg.clone() },
      uRes: { value: new THREE.Vector2(1, 1) },
      uSide: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uPool; uniform float uGlow; uniform float uDots; uniform float uTheme; uniform vec3 uBg; uniform vec2 uRes; uniform float uSide; uniform float uTime; varying vec3 vW;
      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float ringLine(float r, float radius, float halfW) {
        float fw = max(fwidth(r), 0.005);
        return 1.0 - smoothstep(halfW - fw, halfW + fw, abs(r - radius));
      }
      void main(){
        float dist = length(vW.xz - cameraPosition.xz);
        float far = exp(-dist * mix(0.055, 0.017, uTheme));
        float seamFade = smoothstep(46.0, 10.0, dist);
        float sideMask = smoothstep(1.48, 1.84, vW.x);

        // ── Sol dış avlu: koşma örgülü (running-bond) koyu arduvaz taşlar ──
        vec2 ashScale = vec2(1.45, 0.72);
        float row = floor(vW.z / ashScale.y);
        float rowShift = mod(row, 2.0) * 0.5;
        vec2 leftUv = vec2(vW.x / ashScale.x + rowShift, vW.z / ashScale.y);
        vec2 leftId = floor(leftUv);
        vec2 leftF = abs(fract(leftUv) - 0.5);
        float leftEdge = max(leftF.x * 0.99, leftF.y);
        float leftFw = max(fwidth(leftEdge), 0.003);
        float leftGrout = smoothstep(0.468 - leftFw * 1.2, 0.492 + leftFw * 0.4, leftEdge);
        float leftVar = (hash21(leftId) - 0.5) * 0.28;
        float patina = vnoise(vW.xz * 1.9) * 0.22 + vnoise(vW.xz * 5.8) * 0.08;
        vec3 slateA = vec3(0.050, 0.070, 0.112);
        vec3 slateB = vec3(0.088, 0.114, 0.168);
        vec3 leftCol = mix(slateA, slateB, clamp(0.48 + leftVar + (patina - 0.15), 0.0, 1.0));
        vec3 leftGroutCol = vec3(0.018, 0.025, 0.042);
        leftCol = mix(leftCol, leftGroutCol, leftGrout * 0.82 * seamFade);
        // Sınır soluna düşen hafif soğuk gökyüzü yansıması
        float leftRim = exp(-abs(vW.x - 1.35) * 0.42);
        leftCol += vec3(0.018, 0.028, 0.046) * leftRim;

        // ── Sağ iç sığınak: sıcak fildişi-traverten radyal meydan + pirinç usturlap kakmaları ──
        vec2 rightCenter = vec2(5.3, 0.15);
        vec2 rp = vW.xz - rightCenter;
        float rc = length(rp);
        vec2 rightUv = vW.xz / 1.85;
        vec2 rightId = floor(rightUv);
        vec2 rightF = abs(fract(rightUv) - 0.5);
        float rightEdge = max(rightF.x, rightF.y);
        float rightFw = max(fwidth(rightEdge), 0.002);
        float rightGrout = smoothstep(0.490 - rightFw * 1.1, 0.498 + rightFw * 0.35, rightEdge);
        float rightVar = (hash21(rightId) - 0.5) * 0.055;
        float vein = vnoise(vec2(vW.x * 1.05 + vW.z * 0.65, vW.z * 2.2)) * 0.045;
        vec3 marbleOuter = vec3(0.62, 0.54, 0.41);
        vec3 marbleInner = vec3(0.84, 0.76, 0.61);
        float plazaWarm = exp(-rc * 0.17);
        vec3 rightCol = mix(marbleOuter, marbleInner, plazaWarm * 0.78 + 0.15) * (0.96 + rightVar + vein);
        vec3 rightGroutCol = vec3(0.46, 0.39, 0.30);
        rightCol = mix(rightCol, rightGroutCol, rightGrout * 0.46 * seamFade);

        // Pirinç-altın eşmerkezli usturlap halkaları ve 30° pusula çizgileri
        float inRight = step(1.88, vW.x);
        float r1 = ringLine(rc, 2.55, 0.036);
        float r2 = ringLine(rc, 3.62, 0.048);
        float r3 = ringLine(rc, 4.16, 0.032);
        float ang = atan(rp.y, rp.x);
        float sector = abs(fract(ang / 0.52359878 + 0.5) - 0.5) * rc;
        float sFw = max(fwidth(sector), 0.008);
        float spoke = (1.0 - smoothstep(0.014 - sFw, 0.014 + sFw, sector)) * smoothstep(2.54, 2.66, rc) * (1.0 - smoothstep(4.10, 4.20, rc));
        float brassMask = max(max(r1, r2), max(r3 * 0.85, spoke * 0.55)) * inRight;
        vec3 brassCol = vec3(0.64, 0.46, 0.18);
        rightCol = mix(rightCol, brassCol, brassMask * 0.82);

        // 3 taş fener ve çeşme altındaki sıcak kehribar zemin ışığı havuzları
        float l1 = exp(-length(vW.xz - vec2(3.15, 2.02)) * 0.85);
        float l2 = exp(-length(vW.xz - vec2(5.65, 2.02)) * 0.85);
        float l3 = exp(-length(vW.xz - vec2(8.10, 2.02)) * 0.85);
        float lF = exp(-length(vW.xz - vec2(5.30, -1.72)) * 0.62);
        float lanternPool = clamp((l1 + l2 + l3) * 0.36 + lF * 0.25, 0.0, 0.85) * inRight;
        rightCol += vec3(0.24, 0.145, 0.045) * lanternPool * (0.94 + 0.06 * sin(uTime * 2.2));

        vec3 courtyardCol = mix(leftCol, rightCol, sideMask);

        // Doğu sur gölgesi + V-huni koridor gölgesi
        float breachMask = smoothstep(0.72, 1.08, abs(vW.z));
        float wallShadow = exp(-max(0.0, vW.x - 1.94) * 1.75) * step(1.78, vW.x) * breachMask;
        float funZ = 0.78 + max(0.0, -1.15 - vW.x) * 0.64;
        float corridorShadow = exp(-max(0.0, funZ - abs(vW.z)) * 2.6) * step(-4.4, vW.x) * step(vW.x, 1.38) * step(abs(vW.z), funZ);
        courtyardCol *= 1.0 - (wallShadow * 0.22 + corridorShadow * 0.12);

        // Eşik ışığının sıcak yansıması
        vec2 q = vW.xz - uPool.xz;
        float pool = exp(-length(q) * 0.56) * uGlow;
        courtyardCol = mix(courtyardCol, vec3(0.95, 0.58, 0.24), clamp(pool * 0.075, 0.0, 0.16));

        // ── Teras ötesi (z < -4.55): Ege Alacakaranlığı lacivert-altın usturlap ufku ──
        float terraceMask = smoothstep(-4.42, -4.72, vW.z);
        float rimMask = 1.0 - smoothstep(0.0, 0.16, abs(vW.z + 4.55));
        courtyardCol = mix(courtyardCol, mix(vec3(0.095, 0.12, 0.18), vec3(0.54, 0.44, 0.29), sideMask), rimMask * 0.85);

        float skyDepth = clamp((-vW.z - 4.55) / 22.0, 0.0, 1.0);
        vec3 duskDeep = vec3(0.007, 0.013, 0.036);
        vec3 duskMid = vec3(0.015, 0.034, 0.092);
        vec3 duskCol = mix(duskMid, duskDeep, smoothstep(0.0, 0.85, skyDepth));
        // Sağ sığınak üstünde altın saat sıcaklığı
        float duskGlow = exp(-length((vW.xz - vec2(5.4, -5.2)) * vec2(0.11, 0.18)));
        duskCol += vec3(0.15, 0.09, 0.038) * duskGlow;

        // Gökyüzü/ufuk düzleminde ince usturlap çemberleri ve pusula çentikleri
        vec2 astroP = vW.xz - vec2(1.65, -8.5);
        float astroR = length(astroP);
        float ar1 = ringLine(astroR, 5.5, 0.032);
        float ar2 = ringLine(astroR, 9.2, 0.028);
        float ar3 = ringLine(astroR, 13.6, 0.024);
        float aAng = atan(astroP.y, astroP.x);
        float aTick = abs(fract(aAng / 0.26179939 + 0.5) - 0.5) * astroR;
        float atFw = max(fwidth(aTick), 0.01);
        float ticks = (1.0 - smoothstep(0.022 - atFw, 0.022 + atFw, aTick)) * smoothstep(8.7, 8.85, astroR) * (1.0 - smoothstep(9.5, 9.65, astroR));
        float astroMask = max(max(ar1, ar2 * 0.85), max(ar3 * 0.65, ticks * 0.7)) * smoothstep(26.0, 6.0, dist);
        vec3 astroCol = mix(vec3(0.18, 0.28, 0.52), vec3(0.68, 0.50, 0.22), smoothstep(-3.0, 7.0, vW.x));
        duskCol = mix(duskCol, astroCol, astroMask * 0.28);

        vec3 dayCol = mix(courtyardCol, duskCol, terraceMask);

        // ── Koyu sahne (Act / Devices): aynı usturlap dilinin derin obsidyen yankısı ──
        float dc = length(vW.xz - uPool.xz * 0.5);
        float dr1 = ringLine(dc, 2.8, 0.024);
        float dr2 = ringLine(dc, 4.9, 0.022);
        float dr3 = ringLine(dc, 7.4, 0.020);
        float dRing = max(dr1, max(dr2 * 0.78, dr3 * 0.55));
        float dAng = atan(vW.z, vW.x - uPool.x * 0.5);
        float dSec = abs(fract(dAng / 0.52359878 + 0.5) - 0.5) * dc;
        float dSpoke = (1.0 - smoothstep(0.018, 0.036, dSec)) * smoothstep(2.8, 3.0, dc) * (1.0 - smoothstep(7.2, 7.4, dc));
        vec3 darkCol = uBg + vec3(0.022, 0.036, 0.072) * exp(-dc * 0.16) + vec3(1.0, 0.36, 0.1) * (pool * 0.085);
        float quiet = mix(1.0, smoothstep(0.18, 0.58, gl_FragCoord.x / uRes.x), uSide);
        darkCol = mix(darkCol, uBg + vec3(0.085, 0.115, 0.19), max(dRing, dSpoke * 0.35) * 0.42 * uDots * quiet * clamp(far * 1.4, 0.0, 1.0));

        vec3 col = mix(darkCol, dayCol, uTheme);
        vec3 fogCol = mix(uBg, mix(duskDeep, vec3(0.04, 0.048, 0.068), 0.18), uTheme * 0.35);
        gl_FragColor = vec4(mix(fogCol, col, clamp(far, 0.0, 1.0)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), floorMat);
  scene.add(floor);

  const door = buildDoor({ fonts: o.fonts, mobile, onGuest: o.onGuest });
  const desk = buildDesk({ fonts: o.fonts, copy: o.copy, anisotropy: renderer.capabilities.getMaxAnisotropy() });
  desk.group.visible = false;
  scene.add(door.group, desk.group);

  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  if (!mobile) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.05, 0.45, 2.2);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  let w = 0;
  let h = 0;
  const resize = () => {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    composer?.setPixelRatio(renderer.getPixelRatio());
    composer?.setSize(w, h);
    renderer.getDrawingBufferSize(floorMat.uniforms.uRes!.value);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  /** İmleç: `x/y` yumuşatılmış (-1..1), `cx/cy` ham ekran konumu; `inside` imleç sayfanın üstündeyse doğrudur. */
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, cx: 0, cy: 0, moved: false, inside: false, touch: false };
  const onMove = (e: PointerEvent) => {
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = -((e.clientY / window.innerHeight) * 2 - 1);
    pointer.cx = e.clientX;
    pointer.cy = e.clientY;
    pointer.touch = e.pointerType !== "mouse";
    pointer.inside = true;
    pointer.moved = true;
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  const onLeave = () => (pointer.inside = false);
  document.documentElement.addEventListener("pointerleave", onLeave);

  // Dokunma: sayfanın kendi düğmelerine, linklerine ve karta gelen tıklamalar sahneye geçmez.
  const caster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const rayAt = (x: number, y: number) => {
    caster.setFromCamera(ndc.set((x / w) * 2 - 1, -((y / h) * 2 - 1)), camera);
    return caster.ray;
  };
  const target = (x: number, y: number): "person" | "guardian" | "phone" | null => {
    if (!w || !h) return null;
    const ray = rayAt(x, y);
    if (door.group.visible && door.over(ray)) return "person";
    if (door.group.visible && door.hit(ray)) return "guardian";
    if (desk.group.visible && desk.hit(ray)) return "phone";
    return null;
  };
  const busy = (e: Event) => e.target instanceof Element && !!e.target.closest("a, button, input, textarea, select, label, [data-card]");
  const root = document.documentElement;
  // Silüeti tutma: basılınca imlecin altındaki silüet ele alınır, bırakılana dek imleci izler. Elde biri
  // varken sayfa kaymaz ve metin seçilmez; bırakmanın ardından gelen tıklama sahneye geçmez.
  let grabbed = -1;
  let dropped = false;
  const onDown = (e: PointerEvent) => {
    dropped = false;
    if (e.button !== 0 || grabbed !== -1 || busy(e) || !w || !h || !door.group.visible) return;
    if (!door.grab(rayAt(e.clientX, e.clientY))) return;
    grabbed = e.pointerId;
    onMove(e);
    root.style.cursor = "grabbing";
    root.style.userSelect = "none";
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== grabbed) return;
    grabbed = -1;
    dropped = true;
    door.release();
    root.style.cursor = root.style.userSelect = "";
    hot = "";
    if (pointer.touch) pointer.inside = false;
  };
  const hold = (e: Event) => {
    if (grabbed !== -1 && e.cancelable) e.preventDefault();
  };
  window.addEventListener("pointerdown", onDown);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  window.addEventListener("mousedown", hold);
  window.addEventListener("touchstart", hold, { passive: false });
  window.addEventListener("touchmove", hold, { passive: false });
  const onClick = (e: MouseEvent) => {
    if (dropped || busy(e)) return;
    const hit = target(e.clientX, e.clientY);
    if (hit === "guardian") door.poke();
    else if (hit === "phone") tryOpen();
  };
  window.addEventListener("click", onClick);
  let hot = "";
  const onHover = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || grabbed !== -1) return;
    const hit = busy(e) ? null : target(e.clientX, e.clientY);
    const next = hit === "person" ? "grab" : hit ? "pointer" : "";
    if (next !== hot) root.style.cursor = hot = next;
  };
  window.addEventListener("pointermove", onHover, { passive: true });

  const els: Partial<Record<Shot, HTMLElement | null>> = {};
  /** Açılışta meydana ayrılan alan (`[data-stage]`) ve dar ekranda onun alt kenarına binen seçim paneli
      (`[data-stage-foot]`); kamera meydanı panelin üstünde kalan yere sığdırır. */
  let stageEl: HTMLElement | null = null;
  let footEl: HTMLElement | null = null;
  const find = () => {
    SHOTS.forEach((s) => (els[s] = document.querySelector<HTMLElement>(`[data-shot="${s}"]`)));
    stageEl = document.querySelector<HTMLElement>("[data-stage]");
    footEl = document.querySelector<HTMLElement>("[data-stage-foot]");
  };
  const stage = () => {
    if (!stageEl) return null;
    // Belge koordinatları: sayfa kayarken kadraj değişmez.
    const r = stageEl.getBoundingClientRect();
    const foot = footEl?.getBoundingClientRect();
    const over = foot && foot.top > r.top && foot.top < r.bottom && foot.left < r.right && foot.right > r.left;
    const top = r.top + window.scrollY;
    const bottom = (over ? foot.top - 8 : r.bottom) + window.scrollY;
    if (bottom - top < 60 || r.width < 60) return null;
    return { cx: (r.left + r.width / 2) / w, cy: (top + bottom) / 2 / h, w: r.width / w, h: (bottom - top) / h };
  };
  /** Bir bölümün ekrandaki yeri: görünür mü, sabitken ne kadar ilerledi, ne kadar çıktı, ne kadar girdi. */
  const measure = (el: HTMLElement | null | undefined) => {
    if (!el) return { on: false, pin: 0, out: 0, enter: 0 };
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight;
    return { on: r.bottom > 0 && r.top < vh, pin: clamp01(-r.top / Math.max(1, r.height - vh)), out: clamp01(-r.top / Math.max(1, r.height)), enter: clamp01((vh - r.top) / vh) };
  };

  let curLang: "tr" | "en" = o.lang;
  const cur = { heroOut: 0, act: 0, dev: 0, hand: 0 };
  const from = { pos: new THREE.Vector3(), look: new THREE.Vector3(), ox: 0, oy: 0 };
  let first = true;
  let last = performance.now();
  let frame = 0;
  let raf = 0;
  const start = performance.now();

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (frame++ % 90 === 0) find();
    const hero = measure(els.hero);
    const noise = measure(els.noise);
    const dev = measure(els.devices);
    if (!hero.on && !noise.on && !dev.on) {
      first = true;
      filmRects.band = null;
      return;
    }
    if (!w || !h) return;

    // Yumuşatma: ilk karede ve bir çekime yeni girildiğinde değerler doğrudan oturur.
    const k = first ? 1 : 1 - Math.exp(-dt * 8);
    first = false;
    cur.heroOut += (hero.out - cur.heroOut) * k;
    cur.act += (noise.pin - cur.act) * k;
    cur.dev += (dev.pin - cur.dev) * k;
    cur.hand += ((dev.on ? dev.enter : 0) - cur.hand) * k;
    pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 6);
    pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 6);

    const t = (now - start) / 1000;
    const portrait = w / h < 0.85;
    const hand = cur.hand > 0.999 ? 1 : cur.hand < 0.001 ? 0 : cur.hand;
    const heroTheme = 1 - smooth(0.08, 0.52, cur.heroOut);
    curFloorBg.copy(DARK_BG).lerp(HERO_BG_COLOR, heroTheme);
    curSceneBg.copy(mobile ? DARK_PAPER : DARK_BG).lerp(mobile ? HERO_PAPER_COLOR : HERO_BG_COLOR, heroTheme);
    scene.background = curSceneBg;
    fog.color.copy(curFloorBg);
    floorMat.uniforms.uBg!.value.copy(curFloorBg);
    floorMat.uniforms.uTheme!.value = heroTheme;
    floorMat.uniforms.uTime!.value = t;
    scene.environmentIntensity = lerp(0.32, 0.44, heroTheme);
    if (bloomPass) {
      // Ege alacakaranlığında kristaller, fenerler ve su parıltıları zarif bir ışıma taşır.
      bloomPass.strength = lerp(0.32, 0.22, heroTheme);
      bloomPass.threshold = lerp(1.0, 1.15, heroTheme);
    }

    camera.fov = portrait ? 38 : 28;
    camera.aspect = w / h;
    // Metin zeminin üstüne bindiği yerde (dik ekran, masa sahnesi) ızgara kısılır; son perdede sadeleşir.
    const calm = smooth(DEV.card[0], DEV.card[1], cur.dev);
    floorMat.uniforms.uDots!.value = (portrait ? 0.35 : lerp(0.75, 0.35, hand)) * (1 - calm);
    floorMat.uniforms.uSide!.value = portrait ? 0 : 1 - hand;
    door.group.visible = hand < 1;
    desk.group.visible = hand > 0.2;

    // Masa her karede güncellenir: fedainin konacağı yer (kapaktaki işaret) ondan okunur.
    const grow = smooth(0.2, 0.96, hand);
    const df = { t, dt, p: cur.dev, portrait, px: pointer.x, py: pointer.y, grow: 1 - (1 - grow) ** 3, light: smooth(0.25, 0.9, hand), landed: hand >= 0.985 };
    const ds = desk.update(df);
    const deskShot = desk.cam(df);
    let shot: { pos: THREE.Vector3; look: THREE.Vector3; ox: number; oy: number } = deskShot;
    let glow = ds.lit * 0.5;
    if (hand < 1) {
      const f = { t, dt, heroOut: cur.heroOut, theme: heroTheme, act: cur.act, actOn: noise.on, hand, land: desk.landing, px: pointer.x, py: pointer.y, pointed: pointer.moved, ray: null as THREE.Ray | null, touch: mobile, viewH: h, portrait, stage: hero.on ? stage() : null, camera, bufferH: h * renderer.getPixelRatio(), lang: curLang };
      const doorShot = door.cam(f);
      // Devirde kamera iki poz arasında süzülür; fedai de aynı eğriyle indiği için kadrajın ortasında kalır.
      const e = smooth(0.06, 0.94, hand);
      from.pos.copy(doorShot.pos).lerp(deskShot.pos, e);
      from.look.copy(doorShot.look).lerp(deskShot.look, e);
      from.look.y += Math.sin(e * Math.PI) * 0.7;
      from.ox = lerp(doorShot.ox, deskShot.ox, e);
      from.oy = lerp(doorShot.oy, deskShot.oy, e);
      shot = from;
      // Parçacıkların boyu kameraya bağlı: sahne güncellenmeden önce kamera yerine konur.
      camera.position.copy(shot.pos);
      camera.lookAt(shot.look);
      camera.setViewOffset(w, h, -shot.ox * w, -shot.oy * h, w, h);
      camera.updateMatrixWorld();
      // Meydan imleci ham konumundan okur; dokunmatikte yalnızca elde bir silüet varken.
      if (hero.on && pointer.inside && (!pointer.touch || grabbed !== -1)) f.ray = rayAt(pointer.cx, pointer.cy);
      const s = door.update(f);
      glow = lerp(s.power, glow, e);
      floorMat.uniforms.uPool!.value.copy(door.pool).lerp(desk.pool, e);
    } else {
      floorMat.uniforms.uPool!.value.copy(desk.pool);
    }
    // Açılışta kamera uzaktadır: sis geri çekilir, güneşli avlu genişçe ve net görünür.
    const high = 1 - smooth(0.1, 0.8, cur.heroOut);
    fog.near = 24 + high * 18;
    fog.far = 58 + high * 28;
    floorMat.uniforms.uGlow!.value = glow;
    camera.position.copy(shot.pos);
    camera.lookAt(shot.look);
    camera.setViewOffset(w, h, -shot.ox * w, -shot.oy * h, w, h);
    camera.updateMatrixWorld();
    filmRects.band = hand < 1 ? null : desk.band(camera, w, h);

    if (composer) composer.render(dt);
    else renderer.render(scene, camera);
    if (canvas.style.opacity !== "1") canvas.style.opacity = "1";
  };
  raf = requestAnimationFrame(tick);

  return {
    setCopy: (copy: Copy) => desk.setCopy(copy),
    setLang: (lang: "tr" | "en") => { curLang = lang; },
    /** Ziyaretçinin cüzdanını kapıya gönderir. */
    knock: (choice: number | string) => door.knock(choice),
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointermove", onHover);
      window.removeEventListener("click", onClick);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("mousedown", hold);
      window.removeEventListener("touchstart", hold);
      window.removeEventListener("touchmove", hold);
      root.removeEventListener("pointerleave", onLeave);
      root.style.cursor = root.style.userSelect = "";
      filmRects.band = null;
      door.dispose();
      desk.dispose();
      floor.geometry.dispose();
      floorMat.dispose();
      composer?.dispose();
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
export type Film = ReturnType<typeof createFilm>;
