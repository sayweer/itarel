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
const HERO_PAPER = 0xe5ecea;
const HERO_BG = 0xf2f7f5;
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

  // Zemin: açılışta iki dünya arasındaki refah farkını vurgulayan sınır meydanı (sol tozlu/yıpranmış taş, sağ güneşli mermer & altın halka).
  const floorMat = new THREE.ShaderMaterial({
    uniforms: {
      uPool: { value: new THREE.Vector3() },
      uGlow: { value: 1 },
      uDots: { value: 1 },
      uTheme: { value: 1 },
      uBg: { value: curFloorBg.clone() },
      uRes: { value: new THREE.Vector2(1, 1) },
      uSide: { value: 0 },
    },
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uPool; uniform float uGlow; uniform float uDots; uniform float uTheme; uniform vec3 uBg; uniform vec2 uRes; uniform float uSide; varying vec3 vW;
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
      void main(){
        float dist = length(vW.xz - cameraPosition.xz);
        float far = exp(-dist * mix(0.055, 0.02, uTheme));
        float seamFade = smoothstep(42.0, 11.0, dist);
        float sideMask = smoothstep(1.48, 1.82, vW.x);

        // Sol taraf: daha küçük, pürüzlü, tozlu-boz yıpranmış dış avlu taşları.
        vec2 leftUv = vW.xz / 1.05;
        vec2 leftId = floor(leftUv);
        vec2 leftF = abs(fract(leftUv) - 0.5);
        float leftEdge = max(leftF.x, leftF.y);
        float leftFw = max(fwidth(leftEdge), 0.003);
        float leftGrout = smoothstep(0.476 - leftFw * 1.3, 0.494 + leftFw * 0.4, leftEdge);
        float leftVar = (hash21(leftId) - 0.5) * 0.14;
        float wear = vnoise(vW.xz * 2.2) * 0.075 + vnoise(vW.xz * 6.5) * 0.03;
        vec3 leftCol = vec3(0.76, 0.74, 0.71) * (0.94 + leftVar - wear);
        vec3 leftGroutCol = vec3(0.54, 0.51, 0.48);
        leftCol = mix(leftCol, leftGroutCol, leftGrout * 0.76 * seamFade);

        // Sağ taraf: geniş, parlak, sıcak güneşli mermer/traverten iç avlu plakaları.
        vec2 rightUv = vW.xz / 1.75;
        vec2 rightId = floor(rightUv);
        vec2 rightF = abs(fract(rightUv) - 0.5);
        float rightEdge = max(rightF.x, rightF.y);
        float rightFw = max(fwidth(rightEdge), 0.002);
        float rightGrout = smoothstep(0.491 - rightFw * 1.2, 0.498 + rightFw * 0.35, rightEdge);
        float rightVar = (hash21(rightId) - 0.5) * 0.04;
        float vein = vnoise(vec2(vW.x * 1.1 + vW.z * 0.7, vW.z * 2.4)) * 0.03;
        vec3 rightCol = vec3(0.96, 0.94, 0.87) * (0.985 + rightVar + vein);
        vec3 rightGroutCol = vec3(0.84, 0.80, 0.72);
        rightCol = mix(rightCol, rightGroutCol, rightGrout * 0.5 * seamFade);

        // Sağ iç avluda altın-toprak rengi anıtsal dairesel avlu halkaları ve sıcak bahçe ışığı.
        float rc = length(vW.xz - vec2(5.3, 0.0));
        float rFw = max(fwidth(rc), 0.006);
        float ring1 = smoothstep(3.60 - rFw, 3.60, rc) * (1.0 - smoothstep(3.72, 3.72 + rFw, rc));
        float ring2 = smoothstep(4.10 - rFw, 4.10, rc) * (1.0 - smoothstep(4.19, 4.19 + rFw, rc));
        float ringMask = max(ring1, ring2 * 0.78) * step(1.88, vW.x);
        rightCol = mix(rightCol, vec3(0.80, 0.68, 0.42), ringMask * 0.78);
        float gardenAura = exp(-rc * 0.24) * smoothstep(1.8, 3.1, vW.x);
        rightCol += vec3(0.05, 0.042, 0.022) * gardenAura;

        // Sınırda sol ve sağ dünyaların harmanı.
        vec3 dayCol = mix(leftCol, rightCol, sideMask);

        // Sağ tarafta anıtsal surun doğu güneş gölgesi + V-huni koridor gölgesi.
        float breachMask = smoothstep(0.68, 1.05, abs(vW.z));
        float wallShadow = exp(-max(0.0, vW.x - 1.92) * 1.9) * step(1.75, vW.x) * breachMask;
        float funZ = 0.72 + max(0.0, -1.15 - vW.x) * 0.66;
        float corridorShadow = exp(-max(0.0, funZ - abs(vW.z)) * 2.8) * step(-4.4, vW.x) * step(vW.x, 1.42) * step(abs(vW.z), funZ);
        dayCol *= 1.0 - (wallShadow * 0.16 + corridorShadow * 0.065);

        // Eşik ışığının hafif sıcak yansıması.
        vec2 q = vW.xz - uPool.xz;
        float pool = exp(-length(q) * 0.56) * uGlow;
        vec3 glowDay = vec3(0.95, 0.62, 0.28);
        dayCol = mix(dayCol, glowDay * 0.92, clamp(pool * 0.065, 0.0, 0.14));

        // Koyu sahne (Act / Devices): temiz mat arduvaz zemin.
        vec2 dGrid = abs(fract(vW.xz / 1.4) - 0.5);
        float dEdge = max(dGrid.x, dGrid.y);
        float dFw = max(fwidth(dEdge), 0.002);
        float dLine = smoothstep(0.495 - dFw, 0.499 + dFw * 0.5, dEdge);
        vec3 glowDark = vec3(1.0, 0.36, 0.1);
        vec3 darkCol = uBg + glowDark * (pool * 0.085);
        float quiet = mix(1.0, smoothstep(0.18, 0.58, gl_FragCoord.x / uRes.x), uSide);
        darkCol = mix(darkCol, uBg + vec3(0.05, 0.05, 0.06), dLine * 0.45 * uDots * quiet * clamp(far * 1.3, 0.0, 1.0));

        vec3 col = mix(darkCol, dayCol, uTheme);
        gl_FragColor = vec4(mix(uBg, col, clamp(far, 0.0, 1.0)), 1.0);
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
    scene.environmentIntensity = lerp(0.32, 0.36, heroTheme);
    if (bloomPass) {
      // Güneşli avluda beyaz kafalar parlamasın; koyu sahnede sinematik ışıma korunsun.
      bloomPass.strength = lerp(0.3, 0.04, heroTheme);
      bloomPass.threshold = lerp(1.0, 2.4, heroTheme);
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
