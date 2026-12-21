import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clamp01, DEV, lerp, smooth } from "./beats";
import { buildDesk } from "./desk";
import { buildDoor, type Guest } from "./door";
import { createGlow } from "./glow";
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
const PAPER = 0x000000;
const BG = 0x000000;
const HERO_PAPER = 0x24161b;
const HERO_BG = 0x382022;
const DARK_PAPER = new THREE.Color(PAPER);
const DARK_BG = new THREE.Color(BG);
const HERO_PAPER_COLOR = new THREE.Color(HERO_PAPER);
const HERO_BG_COLOR = new THREE.Color(HERO_BG);

export function createFilm(canvas: HTMLCanvasElement, o: FilmOptions) {
  const mobile = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
  // Geniş ekranda kareler ışıma geçişinden (bloom) geçer; kenar yumuşatma orada, çok örnekli hedefte yapılır.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: mobile, powerPreference: "high-performance" });
  let ratio = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75);
  renderer.setPixelRatio(ratio);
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

  // Zemin & Ufuk: Gün Batımı Ormanı — üstte turuncu-altın gün batımı gökyüzü ve sisli çam sırtları; solda organik orman toprak yolu, sağda güneşli orman açıklığı ve sıcak doğal taş avlu.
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
      float hash11(float x) {
        return fract(sin(x * 127.1) * 43758.5453123);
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
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p = p * 2.03 + vec2(17.1, 31.7);
          a *= 0.5;
        }
        return v;
      }
      float ringLine(float r, float radius, float halfW) {
        float fw = max(fwidth(r), 0.005);
        return 1.0 - smoothstep(halfW - fw, halfW + fw, abs(r - radius));
      }
      // Dişli çam tepeleri ve yumuşak dağ sırtı
      float pineRidge(float x, float base, float hillAmp, float treeFreq, float treeAmp, float seed) {
        float hill = sin(x * 3.1 + seed) * hillAmp + sin(x * 6.7 - seed * 1.4) * hillAmp * 0.45;
        float cell = floor(x * treeFreq + seed * 3.0);
        float fx = fract(x * treeFreq + seed * 3.0);
        float spike = 1.0 - abs(fx * 2.0 - 1.0);
        float h = 0.42 + 0.58 * hash11(cell + seed * 19.3);
        float spire = pow(spike, 0.72) * h * treeAmp;
        float subSpike = (1.0 - abs(fract(x * treeFreq * 1.9 + seed) * 2.0 - 1.0)) * treeAmp * 0.42;
        return base + hill + max(spire, subSpike);
      }
      void main(){
        // Koyu sahnede (Act / Devices) zemin saf siyahtır: desenin hiçbiri hesaplanmaz.
        if (uTheme <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        float dist = length(vW.xz - cameraPosition.xz);
        float far = exp(-dist * mix(0.055, 0.015, uTheme));
        vec2 sUv = gl_FragCoord.xy / max(uRes, vec2(1.0));
        float aspect = uRes.x / max(uRes.y, 1.0);
        float sideMask = smoothstep(1.48, 1.84, vW.x);

        // ── Sol dış arazi: organik orman toprak yolu, yosun ve çam iğnesi dokusu ──
        float soilFbm = fbm(vW.xz * 0.85);
        float detail = vnoise(vW.xz * 6.8) * 0.5 + vnoise(vW.xz * 15.2) * 0.5;
        vec3 earthDark = vec3(0.088, 0.054, 0.036);
        vec3 earthMid = vec3(0.148, 0.096, 0.062);
        vec3 earthPath = vec3(0.215, 0.142, 0.090);
        vec3 leftCol = mix(earthDark, earthMid, soilFbm);
        // Kalabalıktan huniye doğru hafifçe açılmış ayak yolu
        float pathMask = exp(-abs(vW.z) * 0.62) * smoothstep(-8.2, -1.5, vW.x);
        leftCol = mix(leftCol, earthPath, pathMask * 0.65);
        // Kenarlarda doğal orman yosunu lekeleri
        float mossNoise = fbm(vW.xz * 0.95 + vec2(9.2, -4.1));
        float mossMask = smoothstep(0.52, 0.74, mossNoise) * (1.0 - pathMask * 0.75);
        leftCol = mix(leftCol, vec3(0.052, 0.082, 0.032), mossMask * 0.78);
        // İnce çakıl / çam iğnesi grenleri
        leftCol *= 0.9 + detail * 0.22;

        // ── Sağ iç sığınak: güneşli orman açıklığı çimi + sıcak doğal traverten taş meydan ──
        vec2 rightCenter = vec2(5.3, 0.15);
        vec2 rp = vW.xz - rightCenter;
        float rc = length(rp);
        float grassFbm = fbm(vW.xz * 1.1 + vec2(3.7, 7.1));
        vec3 grassShade = vec3(0.068, 0.132, 0.038);
        vec3 grassSun = vec3(0.165, 0.248, 0.064);
        vec3 grassCol = mix(grassShade, grassSun, grassFbm * 0.8 + exp(-rc * 0.18) * 0.25);

        // Organik kenarlı doğal taş avlu alanı (merkez koridor ve çeşme çevresi)
        float edgeWobble = (fbm(vW.xz * 0.95) - 0.5) * 0.72;
        float plazaBox = max(abs(vW.z - 0.15) - 2.38, abs(vW.x - 5.25) - 4.15);
        float plazaMask = 1.0 - smoothstep(-0.35, 0.65, plazaBox + edgeWobble * 0.45);
        // İnce organik traverten taş dokusu (sert kare ızgara yok)
        vec2 stoneUv = vW.xz * 0.62 + vec2(vnoise(vW.xz * 1.1) - 0.5, vnoise(vW.xz * 1.1 + 11.0) - 0.5) * 0.09;
        vec2 stId = floor(stoneUv);
        vec2 stF = abs(fract(stoneUv) - 0.5);
        float stEdge = max(stF.x, stF.y);
        float stFw = max(fwidth(stEdge), 0.003);
        float stGrout = smoothstep(0.478 - stFw * 1.2, 0.496 + stFw * 0.4, stEdge);
        float stVar = (hash21(stId) - 0.5) * 0.08;
        float vein = fbm(vW.xz * 1.65) * 0.075;
        vec3 stoneOuter = vec3(0.48, 0.35, 0.21);
        vec3 stoneInner = vec3(0.76, 0.59, 0.36);
        vec3 stoneCol = mix(stoneOuter, stoneInner, exp(-rc * 0.19) * 0.75 + 0.18) * (0.94 + stVar + vein);
        stoneCol = mix(stoneCol, vec3(0.32, 0.24, 0.15), stGrout * 0.42 * smoothstep(42.0, 10.0, dist));

        // Tek sıcak altın sığınak halkası
        float sRing = ringLine(rc, 3.65, 0.044) * step(1.9, vW.x);
        stoneCol = mix(stoneCol, vec3(0.84, 0.58, 0.24), sRing * 0.62);

        vec3 rightCol = mix(grassCol, stoneCol, plazaMask);

        // Ağaç gölgeli benekli gün batımı ışığı + 3 fener / çeşme kehribar havuzları
        float dapple = smoothstep(0.38, 0.78, fbm(vW.xz * 0.9 - vec2(uTime * 0.025, 0.0)));
        rightCol *= 0.88 + dapple * 0.22;
        float l1 = exp(-length(vW.xz - vec2(3.15, 2.02)) * 0.82);
        float l2 = exp(-length(vW.xz - vec2(5.65, 2.02)) * 0.82);
        float l3 = exp(-length(vW.xz - vec2(8.10, 2.02)) * 0.82);
        float lF = exp(-length(vW.xz - vec2(5.30, -1.72)) * 0.6);
        float lanternPool = clamp((l1 + l2 + l3) * 0.38 + lF * 0.22, 0.0, 0.9);
        rightCol += vec3(0.28, 0.145, 0.036) * lanternPool * (0.94 + 0.06 * sin(uTime * 2.2));

        vec3 courtyardCol = mix(leftCol, rightCol, sideMask);

        // Doğu sur gölgesi + V-huni koridor gölgesi
        float breachMask = smoothstep(0.72, 1.08, abs(vW.z));
        float wallShadow = exp(-max(0.0, vW.x - 1.94) * 1.75) * step(1.78, vW.x) * breachMask;
        float funZ = 0.78 + max(0.0, -1.15 - vW.x) * 0.64;
        float corridorShadow = exp(-max(0.0, funZ - abs(vW.z)) * 2.5) * step(-4.4, vW.x) * step(vW.x, 1.38) * step(abs(vW.z), funZ);
        courtyardCol *= 1.0 - (wallShadow * 0.26 + corridorShadow * 0.14);

        // Eşik ışığının sıcak turuncu yansıması
        vec2 q = vW.xz - uPool.xz;
        float pool = exp(-length(q) * 0.56) * uGlow;
        courtyardCol = mix(courtyardCol, vec3(0.95, 0.50, 0.18), clamp(pool * 0.09, 0.0, 0.18));

        // ── Ufuk ötesi (z < -4.55): Gerçekçi turuncu gün batımı gökyüzü + 3 katman sisli çam ormanı sırtları ──
        float terraceMask = smoothstep(-4.35, -4.78, vW.z);
        float horizonFog = smoothstep(38.0, 14.0, dist);
        courtyardCol = mix(mix(vec3(0.18, 0.08, 0.045), vec3(0.32, 0.15, 0.07), sideMask), courtyardCol, horizonFog);

        // Dikey gün batımı gradyanı (üstte koyu erik-gül okunabilirlik, ufukta alev turuncusu & altın)
        vec3 zenithCol = vec3(0.024, 0.011, 0.020);
        vec3 roseCol = vec3(0.16, 0.030, 0.024);
        vec3 vermilionCol = vec3(0.56, 0.11, 0.020);
        vec3 honeyCol = vec3(0.90, 0.38, 0.08);
        vec3 skyCol = mix(honeyCol, vermilionCol, smoothstep(0.45, 0.62, sUv.y));
        skyCol = mix(skyCol, roseCol, smoothstep(0.60, 0.79, sUv.y));
        skyCol = mix(skyCol, zenithCol, smoothstep(0.76, 0.99, sUv.y));

        // Yumuşak yatay gün batımı bulut şeritleri
        float cNoise = fbm(vec2(sUv.x * 4.8 + uTime * 0.008, sUv.y * 16.0));
        float cloudBand = smoothstep(0.52, 0.78, cNoise) * smoothstep(0.54, 0.66, sUv.y) * (1.0 - smoothstep(0.82, 0.94, sUv.y));
        skyCol = mix(skyCol, mix(vec3(0.85, 0.32, 0.09), vec3(0.34, 0.075, 0.048), smoothstep(0.64, 0.86, sUv.y)), cloudBand * 0.42);

        // Batan güneş diski + yumuşak atmosferik hale + altın ışık huzmeleri
        vec2 sunPos = vec2(0.66, 0.56);
        vec2 sunD = (sUv - sunPos) * vec2(aspect, 1.0);
        float sunR = length(sunD);
        float sunHalo = exp(-sunR * 2.8) * 0.55 + exp(-sunR * 7.5) * 0.8;
        float sunDisc = 1.0 - smoothstep(0.042, 0.068, sunR);
        float shaftAng = atan(sunD.y, sunD.x);
        float shafts = pow(max(0.0, sin(shaftAng * 6.0 - 0.5) * 0.5 + 0.5), 4.0) * exp(-sunR * 2.6) * smoothstep(0.44, 0.56, sUv.y);
        skyCol += vec3(1.0, 0.46, 0.14) * sunHalo * 0.75;
        skyCol += vec3(1.0, 0.82, 0.48) * (sunDisc * 0.95 + shafts * 0.16);

        // 3 katmanlı sisli çam ormanı dağ sırtları
        float rFar = pineRidge(sUv.x, 0.555, 0.026, 26.0, 0.024, 1.2);
        float rMid = pineRidge(sUv.x, 0.505, 0.022, 34.0, 0.032, 4.7);
        float rNear = pineRidge(sUv.x, 0.452, 0.018, 42.0, 0.044, 9.1);
        float fwY = max(fwidth(sUv.y), 0.002);

        float farMask = 1.0 - smoothstep(rFar - fwY, rFar + fwY, sUv.y);
        skyCol = mix(skyCol, vec3(0.32, 0.085, 0.045), farMask * 0.88);
        // Uzak sırt ile orta sırt arası sıcak gün batımı sisi
        skyCol += vec3(0.55, 0.21, 0.065) * exp(-abs(sUv.y - 0.525) * 16.0) * 0.24;

        float midMask = 1.0 - smoothstep(rMid - fwY, rMid + fwY, sUv.y);
        skyCol = mix(skyCol, vec3(0.12, 0.038, 0.030), midMask * 0.95);
        skyCol += vec3(0.38, 0.15, 0.05) * exp(-abs(sUv.y - 0.47) * 18.0) * 0.22;

        float nearMask = 1.0 - smoothstep(rNear - fwY, rNear + fwY, sUv.y);
        float nearRim = exp(-max(0.0, rNear - sUv.y) * 95.0) * nearMask;
        vec3 nearForestCol = vec3(0.024, 0.022, 0.020) + vec3(0.45, 0.19, 0.05) * nearRim * 0.85;
        skyCol = mix(skyCol, nearForestCol, nearMask);

        vec3 dayCol = mix(courtyardCol, skyCol, terraceMask);

        // ── Koyu sahne (Act / Devices): %100 saf siyah (#000000), sıfır parlama ──
        vec3 darkCol = vec3(0.0);

        vec3 col = mix(darkCol, dayCol, uTheme);
        // Gökyüzü (terraceMask) uzaklık sisine karışmasın; yalnızca zemin ve alt koyu sahne sislenir.
        float fogAmt = mix(1.0 - clamp(far, 0.0, 1.0), (1.0 - clamp(far, 0.0, 1.0)) * (1.0 - terraceMask), uTheme);
        gl_FragColor = vec4(mix(col, uBg, fogAmt), 1.0);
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

  const bloom = mobile ? null : createGlow(renderer);

  let w = 0;
  let h = 0;
  const resize = () => {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const px = renderer.getDrawingBufferSize(floorMat.uniforms.uRes!.value);
    bloom?.setSize(px.x, px.y);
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

  // Gölgelendiriciler ilk karede değil, arka planda derlenir; tuval ancak açılış sahnesi hazır olunca çizilir.
  // Programlar çizilecekleri hedefe ve o an görünen ışıklara göre ayrışır: kapı sahnesinden masaya geçerken
  // ışık sayısı değiştiği için malzemeler yeniden derlenir. O iki düzen (devir, masa) film ekranda değilken
  // ısıtılır, yoksa sahne devrinde kare takılır.
  let ready = false;
  let warmed = false;
  let dead = false;
  const warm = (doorOn: boolean, deskOn: boolean) => {
    if (dead) return;
    const was = [door.group.visible, desk.group.visible] as const;
    // Sahnede olmayanın malzemesi derlenmez, görünmeyenin ışığı sayılmaz.
    scene.remove(door.group, desk.group);
    if (doorOn) scene.add(door.group);
    if (deskOn) scene.add(desk.group);
    door.group.visible = desk.group.visible = true;
    renderer.setRenderTarget(bloom ? bloom.target : null);
    const done = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    scene.remove(door.group, desk.group).add(door.group, desk.group);
    [door.group.visible, desk.group.visible] = was;
    return done;
  };
  void warm(true, false)?.then(() => (ready = true));

  let curLang: "tr" | "en" = o.lang;
  const cur = { heroOut: 0, act: 0, dev: 0, hand: 0 };
  const from = { pos: new THREE.Vector3(), look: new THREE.Vector3(), ox: 0, oy: 0 };
  let first = true;
  let last = performance.now();
  let frame = 0;
  let raf = 0;
  const start = performance.now();

  // Çözünürlük ayarı: karelerin dörtte birinden fazlası iki pencere üst üste gecikirse piksel oranı bir
  // basamak iner. Geri çıkmaz: gidip gelen netlik, biraz yumuşak ama akıcı bir sahneden daha çok göze batar.
  const pace = { n: 0, late: 0, strikes: 0 };

  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    if (!ready) return;
    const gap = now - last;
    const dt = Math.min(0.05, gap / 1000);
    last = now;
    if (frame++ % 90 === 0) find();
    const hero = measure(els.hero);
    const noise = measure(els.noise);
    const dev = measure(els.devices);
    if (!hero.on && !noise.on && !dev.on) {
      first = true;
      filmRects.band = null;
      if (!warmed) {
        warmed = true;
        void warm(true, true)?.then(() => warm(false, true));
      }
      return;
    }
    if (!w || !h) return;

    // Yumuşatma: ilk karede ve bir çekime yeni girildiğinde değerler doğrudan oturur.
    const k = first ? 1 : 1 - Math.exp(-dt * 8);
    if (!first && gap < 100) {
      pace.n++;
      if (gap > 20) pace.late++;
      if (pace.n === 60) {
        pace.strikes = pace.late > 15 ? pace.strikes + 1 : 0;
        pace.n = pace.late = 0;
        if (pace.strikes === 2 && ratio > 1) {
          pace.strikes = 0;
          ratio = Math.max(1, ratio - 0.25);
          renderer.setPixelRatio(ratio);
          resize();
        }
      }
    }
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
    const heroTheme = 1 - smooth(0.72, 0.96, cur.heroOut);
    curFloorBg.copy(DARK_BG).lerp(HERO_BG_COLOR, heroTheme);
    curSceneBg.copy(mobile ? DARK_PAPER : DARK_BG).lerp(mobile ? HERO_PAPER_COLOR : HERO_BG_COLOR, heroTheme);
    scene.background = curSceneBg;
    fog.color.copy(curFloorBg);
    floorMat.uniforms.uBg!.value.copy(curFloorBg);
    floorMat.uniforms.uTheme!.value = heroTheme;
    floorMat.uniforms.uTime!.value = t;
    scene.environmentIntensity = lerp(0.32, 0.46, heroTheme);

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

    // Gün batımında güneş, fenerler, kristaller ve su parıltıları sıcak sinematik bir ışıma taşır.
    if (bloom) bloom.render(scene, camera, lerp(0.32, 0.24, heroTheme), lerp(1.0, 1.12, heroTheme));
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
      dead = true;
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
      bloom?.dispose();
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
export type Film = ReturnType<typeof createFilm>;
