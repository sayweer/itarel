import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { clamp01, DEV, lerp, smooth } from "./beats";
import { CHECK } from "./crowd";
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
  onGuest: (g: Guest) => void;
}

const SHOTS = ["hero", "noise", "devices"] as const;
type Shot = (typeof SHOTS)[number];
/** Sayfanın zemin rengi (#0e0e10) ve onun ton eşlemesinden önceki karşılığı: nötr ton eşlemesi koyu
    tonları daha da koyulttuğu için sahne bu açık griyle boyanır, ekrana sayfanın rengi olarak çıkar. */
const PAPER = 0x0e0e10;
const BG = 0x2d2d2e;

export function createFilm(canvas: HTMLCanvasElement, o: FilmOptions) {
  const mobile = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
  // Geniş ekranda kareler ışıma geçişinden (bloom) geçer; kenar yumuşatma orada, çok örnekli hedefte yapılır.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: mobile, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 1.75));
  renderer.toneMapping = THREE.NeutralToneMapping;

  const scene = new THREE.Scene();
  // Arka plan rengi yalnızca çıktı geçişinde (geniş ekran) ton eşlemesinden geçer.
  scene.background = new THREE.Color(mobile ? PAPER : BG);
  const fog = new THREE.Fog(BG, 16, 44);
  scene.fog = fog;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.32;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 90);

  // Zemin: markanın noktalı dokusu. Noktalar uzakta söner, kapının ışığı düşen yerde turuncuya döner.
  const floorMat = new THREE.ShaderMaterial({
    uniforms: { uPool: { value: new THREE.Vector3() }, uGlow: { value: 1 }, uDots: { value: 1 }, uBg: { value: new THREE.Color(BG) }, uRes: { value: new THREE.Vector2(1, 1) }, uSide: { value: 0 }, uHole: { value: new THREE.Vector3() }, uHeat: { value: 0 } },
    vertexShader: /* glsl */ `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uPool; uniform float uGlow; uniform float uDots; uniform vec3 uBg; uniform vec2 uRes; uniform float uSide; uniform vec3 uHole; uniform float uHeat; varying vec3 vW;
      void main(){
        // Kapağın altındaki çukur: zemin orada delinir (x, z, yarı kenar).
        vec2 hole = abs(vW.xz - uHole.xy);
        if (max(hole.x, hole.y) < uHole.z) discard;
        vec2 cell = fract(vW.xz / 0.44) - 0.5;
        float d = length(cell);
        float aa = fwidth(d);
        float dotMask = 1.0 - smoothstep(0.15 - aa, 0.15 + aa, d);
        float dist = length(vW.xz - cameraPosition.xz);
        float far = exp(-dist * 0.06);
        // Metnin durduğu sol yanda ve kameranın dibinde noktalar söner: göz önce başlığa, sonra kapıya gider.
        float quiet = mix(1.0, smoothstep(0.2, 0.62, gl_FragCoord.x / uRes.x), uSide) * mix(0.3, 1.0, smoothstep(5.0, 12.0, dist));
        // Işık havuzu kameraya doğru uzar.
        vec2 q = vW.xz - uPool.xz;
        q.y *= q.y > 0.0 ? 0.42 : 1.6;
        float pool = exp(-length(q) * 0.55) * uGlow;
        vec3 glow = vec3(1.0, 0.36, 0.1);
        // Kapak açılınca çukurun ateşi çevresindeki zemine vurur.
        float ember = exp(-length(vW.xz - uHole.xy) * 0.9) * uHeat;
        vec3 col = uBg + glow * (pool * 0.09 + ember * 0.5);
        col = mix(col, vec3(0.17, 0.17, 0.19) + glow * (pool * 0.75 + ember * 1.6), dotMask * clamp(far * 1.5, 0.0, 1.0) * uDots * quiet);
        gl_FragColor = vec4(mix(uBg, col, far), 1.0);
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
  if (!mobile) {
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.6, 1));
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

  const cur = { heroOut: 0, act: 0, dev: 0, hand: 0 };
  const hole = floorMat.uniforms.uHole!.value as THREE.Vector3;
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
    camera.fov = portrait ? 44 : 30;
    camera.aspect = w / h;
    // Metin zeminin üstüne bindiği yerde (dik ekran, masa sahnesi) noktalar kısılır; yatay ekranda
    // metin solda durur, noktalar yalnızca o yanda söner. Son perdede zemin büsbütün sadeleşir.
    const calm = smooth(DEV.card[0], DEV.card[1], cur.dev);
    floorMat.uniforms.uDots!.value = (portrait ? 0.4 : lerp(0.9, 0.4, hand)) * (1 - calm);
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
      const f = { t, dt, heroOut: cur.heroOut, act: cur.act, actOn: noise.on, hand, land: desk.landing, px: pointer.x, py: pointer.y, pointed: pointer.moved, ray: null as THREE.Ray | null, touch: mobile, viewH: h, portrait, stage: hero.on ? stage() : null, camera, bufferH: h * renderer.getPixelRatio() };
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
      hole.set(CHECK.x, CHECK.z, s.hole);
      floorMat.uniforms.uHeat!.value = s.heat;
      glow = lerp(s.power, glow, e);
      floorMat.uniforms.uPool!.value.copy(door.pool).lerp(desk.pool, e);
    } else {
      floorMat.uniforms.uPool!.value.copy(desk.pool);
      hole.z = 0;
      floorMat.uniforms.uHeat!.value = 0;
    }
    // Açılışta kamera uzaktadır: sis geri çekilir, meydan soluk görünmez.
    const high = 1 - smooth(0.1, 0.8, cur.heroOut);
    fog.near = 16 + high * 22;
    fog.far = 44 + high * 30;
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
    /** Ziyaretçinin cüzdanını kapıya gönderir; açılış ekranda değilse ya da bir cüzdan yoldaysa bir şey yapmaz. */
    knock: (bal: number) => door.knock(bal),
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
