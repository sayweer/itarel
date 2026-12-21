import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clamp01, lerp, smooth } from "./beats";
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

  // Zemin & Fon: sıcak siyah bir alan; üstünde işaretin üç halkası, ekrandan büyük ve odak dışı köz gibi durur. Sahnenin altında koyu bir zemin, sağda fener ışığında taş avlu.
  const floorMat = new THREE.ShaderMaterial({
    uniforms: {
      uPool: { value: new THREE.Vector3() },
      uGlow: { value: 1 },
      uTheme: { value: 1 },
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
    },
    // Masaüstünde titreşim son geçişte (glow.ts) eklenir; telefonda ara hedef olmadığı için burada.
    dithering: mobile,
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uPool; uniform float uGlow; uniform float uTheme; uniform vec2 uRes; uniform float uTime; varying vec3 vW;
      #include <common>
      #include <dithering_pars_fragment>
      float ringLine(float r, float radius, float halfW) {
        float fw = max(fwidth(r), 0.005);
        return 1.0 - smoothstep(halfW - fw, halfW + fw, abs(r - radius));
      }
      void main(){
        // Koyu sahnede (Act / Devices) zemin saf siyahtır: desenin hiçbiri hesaplanmaz.
        if (uTheme <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
        vec2 sUv = gl_FragCoord.xy / max(uRes, vec2(1.0));
        float aspect = uRes.x / max(uRes.y, 1.0);
        vec2 p = (sUv - 0.5) * vec2(aspect, 1.0);

        // ── Alan: sıcak siyah ──
        vec3 col = vec3(0.008, 0.004, 0.003);

        // ── Köz: işaretin üç halkası, ekrandan büyük ve odak dışı. Başlık, baş halkasının içinde durur. ──
        float t = uTime * 0.05;
        // Dar ekranda işaret küçülür ki yaylar kadrajda kalsın.
        float S = 1.94 * clamp(aspect / 1.75, 0.53, 1.0);
        vec2 c = vec2(0.0, 0.24) - S * vec2(0.03, 0.17) + 0.012 * vec2(sin(t * 1.3), cos(t));
        vec3 breathe = 0.92 + 0.08 * sin(uTime * 0.35 + vec3(0.0, 2.1, 4.2));
        vec3 d = vec3(length(p - c - S * vec2(0.03, 0.17)) - S * 0.32, length(p - c - S * vec2(-0.265, -0.186)) - S * 0.27, length(p - c - S * vec2(0.24, -0.186)) - S * 0.29) / S;
        // Geniş hale + daha dar çekirdek bant: halkalar eriyip tek leke olmaz, yay olarak seçilir.
        float halo = dot(exp(-d * d / 0.0144), breathe);
        float core = dot(exp(-d * d / 0.0022), breathe);
        col += vec3(0.50, 0.050, 0.006) * (halo * 0.20 + core * 0.16);
        col += vec3(0.95, 0.32, 0.05) * smoothstep(1.1, 2.4, halo + core) * 0.20;

        // ── Meydanın oturduğu zemin: halkalar burada kısılır, koyu sıcak bir sahne kalır ──
        vec2 g = (vW.xz - vec2(1.2, 0.3)) * vec2(0.078, 0.14);
        float stage = exp(-pow(dot(g, g), 1.5));
        vec3 ground = vec3(0.026, 0.014, 0.010);
        // Kalabalıktan kapıya uzanan hafif aydınlık yol
        ground += vec3(0.030, 0.014, 0.006) * exp(-abs(vW.z) * 0.62) * smoothstep(-8.2, -1.5, vW.x) * (1.0 - smoothstep(1.2, 1.9, vW.x));
        col = mix(col, ground, stage * 0.92);

        // Sağ iç sığınak: ışıkta yıkanan sıcak taş avlu, kenarı karanlığa erir
        vec2 rp = vW.xz - vec2(5.3, 0.15);
        float rc = length(rp);
        vec2 pe = (vW.xz - vec2(5.5, 0.15)) / vec2(4.5, 2.75);
        float plazaMask = (1.0 - smoothstep(0.55, 1.25, dot(pe, pe))) * smoothstep(1.55, 2.05, vW.x);
        vec3 stoneCol = mix(vec3(0.34, 0.235, 0.14), vec3(0.70, 0.53, 0.32), exp(-rc * 0.24) * 0.8 + 0.12);
        float sRing = ringLine(rc, 3.65, 0.044) * step(1.9, vW.x);
        stoneCol = mix(stoneCol, vec3(0.84, 0.58, 0.24), sRing * 0.62);
        col = mix(col, stoneCol, plazaMask);

        // Fener ve çeşme ışık havuzları
        float l1 = exp(-length(vW.xz - vec2(3.15, 2.02)) * 0.82);
        float l2 = exp(-length(vW.xz - vec2(5.65, 2.02)) * 0.82);
        float l3 = exp(-length(vW.xz - vec2(8.10, 2.02)) * 0.82);
        float lF = exp(-length(vW.xz - vec2(5.30, -1.72)) * 0.6);
        float lanternPool = clamp((l1 + l2 + l3) * 0.38 + lF * 0.22, 0.0, 0.9);
        col += vec3(0.28, 0.145, 0.036) * lanternPool * (0.94 + 0.06 * sin(uTime * 2.2)) * mix(0.3, 1.0, plazaMask);

        // Doğu sur gölgesi + V-huni koridor gölgesi
        float breachMask = smoothstep(0.72, 1.08, abs(vW.z)) * (1.0 - smoothstep(3.6, 4.6, abs(vW.z)));
        float wallShadow = exp(-max(0.0, vW.x - 1.94) * 1.75) * smoothstep(1.7, 1.94, vW.x) * breachMask;
        float funZ = 0.78 + max(0.0, -1.15 - vW.x) * 0.64;
        float corridorShadow = exp(-max(0.0, funZ - abs(vW.z)) * 2.5) * step(-4.4, vW.x) * step(vW.x, 1.38) * step(abs(vW.z), funZ);
        col *= 1.0 - (wallShadow * 0.26 + corridorShadow * 0.14);

        // Eşik ışığının sıcak turuncu yansıması
        float pool = exp(-length(vW.xz - uPool.xz) * 0.56) * uGlow;
        col = mix(col, vec3(0.95, 0.50, 0.18), clamp(pool * 0.09, 0.0, 0.18));

        gl_FragColor = vec4(col * uTheme, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <dithering_fragment>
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
    floorMat.uniforms.uTheme!.value = heroTheme;
    floorMat.uniforms.uTime!.value = t;
    scene.environmentIntensity = lerp(0.32, 0.46, heroTheme);

    camera.fov = portrait ? 38 : 28;
    camera.aspect = w / h;
    // Metin zeminin üstüne bindiği yerde (dik ekran, masa sahnesi) ızgara kısılır; son perdede sadeleşir.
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
