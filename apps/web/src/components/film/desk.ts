import * as THREE from "three";
import { MARK_PATH } from "../brand";
import { CARD_ASPECT, CARD_HOLD, clamp01, DEV, devPhase, devTyped, lerp, smooth } from "./beats";
import { paintLaptop, paintLink, paintPhone, paintRadial, type Copy, type Fonts, type PhoneState } from "./paint";
import { getStory, storyBal, storyOk } from "./story";

/*
  İki ekran sahnesi. Lacivert bir altlığın üstünde kapalı bir dizüstü durur. Sahne, kapı sahnesinden
  kesilmeden devralınır: masa, kapaktaki işaretin çevresinde büyür (`grow`) ve fedai o işarete konar.
  Kamera işaretten geri çekilir, kapak açılır, ekran yanar, sır yazılır (tuşlar basılır), kilitlenir.
  Ekrandan bir link kopup havalanır; altlıkta yatan telefon yerden kalkıp dikilir, link ona konar.
  Telefonda ne olacağını ziyaretçinin seçimi belirler (story.ts): kural tutuyorsa sır açılır, tutmuyorsa
  telefon başını sallar ve kilitli kalır. Son perdede kamera yukarı döner, masa kadrajdan çıkar; sayfa
  davetiyeyi bir karta çevirir (devices.tsx). Ekranlar tuvale boyanan dokulardır (paint.ts).
*/
const svgToShapes = (d: string) => {
  // İşaretin alt yolları: dış konturlar ve delikler ShapePath'in kendi iç içelik kuralıyla ayrılır.
  const path = new THREE.ShapePath();
  const tokens = d.match(/[MCZ]|-?\d*\.?\d+/g) ?? [];
  let i = 0;
  const n = () => Number(tokens[i++]);
  while (i < tokens.length) {
    const cmd = tokens[i++];
    if (cmd === "M") path.moveTo(n(), n());
    else if (cmd === "C") {
      // Bir C komutunu birden çok eğri izleyebilir.
      do path.bezierCurveTo(n(), n(), n(), n(), n(), n());
      while (i < tokens.length && !/[MCZ]/.test(tokens[i]!));
    }
  }
  return path.toShapes();
};

/** Köşeleri yuvarlak, kenarları pahlı levha: genişlik × uzunluk, `t` kalınlık. Z ekseni boyunca kalınlaşır. */
function slab(w: number, l: number, t: number, r: number) {
  const s = new THREE.Shape();
  const x = w / 2;
  const y = l / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r);
  s.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y);
  s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r);
  s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  const b = Math.min(t * 0.3, 0.02);
  const g = new THREE.ExtrudeGeometry(s, { depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 3, curveSegments: 16 });
  g.translate(0, 0, -(t - 2 * b) / 2);
  return g;
}

const BASE = { w: 3.2, l: 2.2, t: 0.11 };
const LID = { w: 3.2, l: 2.14, t: 0.07 };
const HINGE_Y = 0.146;
const SCREEN = { w: 2.94, h: 1.8375, px: [1600, 1000] as const };
const PHONE = { w: 0.8, l: 1.64, t: 0.085, sw: 0.72, sh: 1.541, px: [600, 1284] as const };
const PHONE_AT = new THREE.Vector3(2.5, 1.34, 1.05);
/** Telefonun altlıkta yattığı yer. */
const PHONE_REST = new THREE.Vector3(2.55, PHONE.t / 2 + 0.004, 0.5);

/** Kapaktaki işaretin boyu. */
const LOGO_H = 0.62;
/** Kamera yolu: kapaktaki işaretin tepesi → geri çekil, masa görünür → önden açık ekran → ekrana yaklaş →
    geri çekil → telefona dön ve yaklaş → kart telefondan çıkınca yukarı dön, masa kadrajdan çıkar. */
/** `far`: dik ekranda kameranın ne kadar geri çekildiği (dar ekrana geniş sahne sığsın diye). */
const SHOTS: { p: number; pos: [number, number, number]; look: [number, number, number]; far: number }[] = [
  { p: DEV.reveal[0], pos: [0, 4.3, 1.1], look: [0, 0.28, 0], far: 1 },
  { p: DEV.reveal[1], pos: [0.7, 9.8, 2.5], look: [0.7, 0.1, 0.3], far: 1.75 },
  { p: DEV.open[1], pos: [0, 3.3, 7.4], look: [0, 0.95, -0.3], far: 1.6 },
  { p: DEV.type[1], pos: [-0.4, 2.1, 5.6], look: [0.05, 1.06, -0.9], far: 1.6 },
  { p: DEV.link[0], pos: [0.9, 2.6, 8.4], look: [0.9, 1.0, -0.1], far: 1.75 },
  { p: DEV.link[1], pos: [1.9, 2.1, 7], look: [1.6, 1.15, 0.3], far: 1.5 },
  { p: DEV.pocket + 0.04, pos: [3.3, 1.75, 6.1], look: [2.42, 1.32, 0.95], far: 0.95 },
  { p: DEV.card[0] + (DEV.card[1] - DEV.card[0]) * CARD_HOLD, pos: [3.3, 1.75, 6.1], look: [2.42, 1.32, 0.95], far: 0.95 },
  { p: DEV.card[1], pos: [3.5, 2.5, 8.2], look: [2.5, 6.6, 0], far: 0.95 },
  { p: 1, pos: [3.5, 2.5, 8.2], look: [2.5, 6.6, 0], far: 0.95 },
];

export interface DeskFrame {
  t: number;
  dt: number;
  p: number;
  portrait: boolean;
  /** İmleç, -1..1. */
  px: number;
  py: number;
  /** Devir: masanın büyüklüğü ve ışığı (0 → 1). */
  grow: number;
  light: number;
  /** Fedai kapağa kondu: işaret artık kapağın üstündedir. */
  landed: boolean;
}

export function buildDesk(o: { fonts: Fonts; copy: Copy; anisotropy: number }) {
  let copy = o.copy;
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    disposables.push(x);
    return x;
  };
  const painted = (w: number, h: number) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const tex = keep(new THREE.CanvasTexture(c));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = o.anisotropy;
    return { tex, x: c.getContext("2d")!, w, h };
  };

  // ── Işık ──
  const key = new THREE.DirectionalLight(0xfff1e0, 2.6);
  key.position.set(-4, 8, 6);
  const rim = new THREE.DirectionalLight(0xff8a4c, 1.6);
  rim.position.set(5, 3, -6);
  const sky = new THREE.HemisphereLight(0xc9d2ff, 0x10131c, 0.7);
  group.add(key, rim, sky);

  // ── Altlık ──
  const mat = new THREE.Mesh(keep(slab(6.3, 3.9, 0.06, 0.34)).rotateX(-Math.PI / 2), keep(new THREE.MeshStandardMaterial({ color: 0x273d69, roughness: 0.82 })));
  mat.position.set(0.95, 0.03, 0.15);
  group.add(mat);
  const rig = new THREE.Group();
  rig.position.y = 0.06;
  group.add(rig);

  const shadowC = document.createElement("canvas");
  shadowC.width = shadowC.height = 128;
  paintRadial(shadowC.getContext("2d")!, 128, "rgb(0 0 0 / 0.7)");
  const shadowTex = keep(new THREE.CanvasTexture(shadowC));
  const blobGeo = keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const blobMat = keep(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  const lapShadow = new THREE.Mesh(blobGeo, blobMat);
  lapShadow.position.y = 0.004;
  lapShadow.scale.set(4.6, 1, 3.4);
  const phoneShadow = new THREE.Mesh(blobGeo, keep(blobMat.clone()));
  rig.add(lapShadow, phoneShadow);

  // ── Dizüstü ──
  const metal = keep(new THREE.MeshStandardMaterial({ color: 0x74747e, metalness: 0.9, roughness: 0.36, envMapIntensity: 2.4 }));
  const base = new THREE.Mesh(keep(slab(BASE.w, BASE.l, BASE.t, 0.14)).rotateX(-Math.PI / 2), metal);
  base.position.y = BASE.t / 2;
  rig.add(base);

  // Tuşlar: dört sıra on dörder tuş, altta boşluk çubuğuyla bir sıra.
  const PITCH = 0.212;
  const keyMat = keep(new THREE.MeshStandardMaterial({ color: 0x0d0d10, roughness: 0.55 }));
  const keyGeo = keep(new THREE.BoxGeometry(0.185, 0.028, 0.185));
  const slots: [number, number][] = [];
  for (let r = 0; r < 5; r++) for (let c = 0; c < 14; c++) if (r < 4 || c < 3 || c > 7) slots.push([(c - 6.5) * PITCH, -0.83 + r * PITCH]);
  const keys = new THREE.InstancedMesh(keyGeo, keyMat, slots.length);
  const press = new Float32Array(slots.length);
  const m4 = new THREE.Matrix4();
  const KEY_Y = BASE.t + 0.012;
  slots.forEach(([x, z], i) => keys.setMatrixAt(i, m4.makeTranslation(x, KEY_Y, z)));
  const space = new THREE.Mesh(keep(new THREE.BoxGeometry(PITCH * 5 - 0.027, 0.028, 0.185)), keyMat);
  space.position.set(-1.5 * PITCH, KEY_Y, -0.83 + 4 * PITCH);
  const pad = new THREE.Mesh(keep(new THREE.PlaneGeometry(1.2, 0.72).rotateX(-Math.PI / 2)), keep(new THREE.MeshStandardMaterial({ color: 0x5c5c66, metalness: 0.5, roughness: 0.62, envMapIntensity: 1.6 })));
  pad.position.set(0, BASE.t + 0.001, 0.62);
  rig.add(keys, space, pad);

  // Kapak: arka kenardaki menteşeden döner. Yerel eksende ekran +Z'ye, kapağın üstü +Y'ye bakar.
  const lid = new THREE.Group();
  lid.position.set(0, HINGE_Y, -BASE.l / 2 + 0.02);
  const shell = new THREE.Mesh(keep(slab(LID.w, LID.l, LID.t, 0.14)), metal);
  shell.position.set(0, LID.l / 2, -LID.t / 2);
  const bezel = new THREE.Mesh(keep(new THREE.PlaneGeometry(LID.w - 0.1, LID.l - 0.1)), keep(new THREE.MeshStandardMaterial({ color: 0x050506, roughness: 0.7, envMapIntensity: 0.3 })));
  bezel.position.set(0, LID.l / 2, 0.001);
  const lap = painted(SCREEN.px[0], SCREEN.px[1]);
  const screenMat = keep(new THREE.MeshBasicMaterial({ map: lap.tex, toneMapped: false }));
  const screen = new THREE.Mesh(keep(new THREE.PlaneGeometry(SCREEN.w, SCREEN.h)), screenMat);
  screen.position.set(0, LID.l / 2 + 0.01, 0.002);
  // Kapağın sırtındaki işaret: kapak kapalıyken kameraya düz görünecek yönde.
  const logoMat = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd53e0f).multiplyScalar(1.5), side: THREE.DoubleSide }));
  const logo = new THREE.Mesh(keep(new THREE.ShapeGeometry(svgToShapes(MARK_PATH), 8)), logoMat);
  const LOGO = LOGO_H / 242;
  logo.scale.set(LOGO, LOGO, LOGO);
  logo.position.set(-128 * LOGO, LID.l / 2 - 121 * LOGO, -LID.t - 0.002);
  const screenLight = new THREE.PointLight(0xffe4d2, 0, 7, 1.6);
  screenLight.position.set(0, 0.9, 1.1);
  lid.add(shell, bezel, screen, logo, screenLight);
  const hinge = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.045, 0.045, 2.3, 16).rotateZ(Math.PI / 2)), keyMat);
  hinge.position.copy(lid.position);
  rig.add(lid, hinge);

  // ── Telefon ──
  const phone = new THREE.Group();
  const phoneBody = new THREE.Mesh(keep(slab(PHONE.w, PHONE.l, PHONE.t, 0.13)), keep(new THREE.MeshStandardMaterial({ color: 0x17171b, metalness: 0.7, roughness: 0.3 })));
  const ph = painted(PHONE.px[0], PHONE.px[1]);
  const phoneMat = keep(new THREE.MeshBasicMaterial({ map: ph.tex, toneMapped: false }));
  const phoneScreen = new THREE.Mesh(keep(new THREE.PlaneGeometry(PHONE.sw, PHONE.sh)), phoneMat);
  phoneScreen.position.z = PHONE.t / 2 + 0.001;
  phone.add(phoneBody, phoneScreen);
  rig.add(phone);

  // ── Uçan link ──
  const link = painted(640, 128);
  paintLink(link.x, link.w, link.h, o.fonts);
  const linkSprite = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: link.tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false })));
  const sparkC = document.createElement("canvas");
  sparkC.width = sparkC.height = 64;
  paintRadial(sparkC.getContext("2d")!, 64, "rgb(255 200 61 / 1)");
  const sparkTex = keep(new THREE.CanvasTexture(sparkC));
  const sparks = Array.from({ length: 14 }, () => new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: sparkTex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }))));
  rig.add(linkSprite, ...sparks);

  let shown = { typed: -1, chips: -1, linked: false, state: "idle" as PhoneState, min: -1, bal: -1, lifted: false, first: true };
  const repaint = (typed: number, chips: number, linked: boolean, state: PhoneState, min: number, bal: number, lifted: boolean) => {
    if (shown.first || typed !== shown.typed || chips !== shown.chips || linked !== shown.linked || min !== shown.min) {
      paintLaptop(lap.x, lap.w, lap.h, copy, o.fonts, { typed, chips, linked, min });
      lap.tex.needsUpdate = true;
    }
    if (shown.first || state !== shown.state || min !== shown.min || bal !== shown.bal || lifted !== shown.lifted) {
      paintPhone(ph.x, ph.w, ph.h, copy, o.fonts, { state, min, bal, lifted });
      ph.tex.needsUpdate = true;
    }
    shown = { typed, chips, linked, state, min, bal, lifted, first: false };
  };
  /** Telefonun sonuca tepkisi: açılınca sevinir (cheer), kilitli kalınca başını sallar (nope); 1'den 0'a. */
  let cheer = 0;
  let nope = 0;
  /** Fedainin konacağı yer: kapaktaki işaretin merkezi (dünya koordinatı) ve o anki boyu. */
  const landing = { pos: new THREE.Vector3(), size: LOGO_H };

  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const curve = (e: number, out: THREE.Vector3) => {
    const a = 1 - e;
    return out.set(a * a * from.x + 2 * a * e * mid.x + e * e * to.x, a * a * from.y + 2 * a * e * mid.y + e * e * to.y, a * a * from.z + 2 * a * e * mid.z + e * e * to.z);
  };

  function update(f: DeskFrame) {
    const { p, t } = f;
    const open = smooth(DEV.open[0], DEV.open[1], p);
    const phase = devPhase(p);
    tappable = p > DEV.pocket && p < DEV.card[0];
    carding = p >= DEV.card[0] && p < DEV.card[1];
    const typed = devTyped(p, copy.sample.length);
    const typing = clamp01((p - DEV.type[0]) / (DEV.type[1] - DEV.type[0]));
    // Yeni bir harf yazıldıysa bir tuş basılır.
    if (!shown.first && typed > shown.typed && phase === 0) press[(typed * 7 + 3) % press.length] = 1;
    // Telefonda ne görüneceğini ziyaretçinin kuralı ve cüzdanı belirler.
    const st = getStory();
    const state: PhoneState = phase < 2 || st.attempt === "idle" ? "idle" : st.attempt === "checking" ? "checking" : storyOk(st) ? "open" : "shut";
    if (!shown.first && state !== shown.state) {
      if (state === "open") cheer = 1;
      if (state === "shut") nope = 1;
    }
    // Kart telefondan ayrılınca bandın yeri boş kalır: çıkan şey ekrandaki davetiyenin kendisidir.
    repaint(typed, typing > 0.75 ? 2 : typing > 0.5 ? 1 : 0, phase >= 1, state, st.min, storyBal(st), p > DEV.card[0] + (DEV.card[1] - DEV.card[0]) * 0.03);
    cheer = Math.max(0, cheer - f.dt / 0.7);
    nope = Math.max(0, nope - f.dt / 0.6);

    // Devir: masa, kapaktaki işaretin çevresinde büyür; ışıkları kapı sahnesinden devralır.
    group.scale.setScalar(Math.max(0.001, f.grow));
    logo.visible = f.landed;
    key.intensity = 2.6 * f.light;
    rim.intensity = 1.6 * f.light;
    sky.intensity = 0.7 * f.light;

    lid.rotation.x = lerp(Math.PI / 2, -0.27, open);
    const lit = smooth(0.45, 0.85, open);
    const rise = smooth(DEV.phone[0], DEV.phone[1], p);
    // Telefon gelince dizüstünün ekranı kısılır; bakış telefona geçer.
    screenMat.color.setScalar(lit * (1 - rise * 0.55));
    screenLight.intensity = lit * 5 * (1 - rise * 0.6);
    for (let i = 0; i < press.length; i++) {
      if (press[i]! < 0.01) continue;
      press[i]! *= Math.exp(-f.dt * 14);
      keys.setMatrixAt(i, m4.makeTranslation(slots[i]![0], KEY_Y - press[i]! * 0.016, slots[i]![1]));
      keys.instanceMatrix.needsUpdate = true;
    }

    // Telefon altlıkta ekranı kapalı yatar; link yola çıkınca yerden kalkar, dikilir ve ekranı yanar.
    phone.position.lerpVectors(PHONE_REST, PHONE_AT, rise);
    phone.position.y += Math.sin(rise * Math.PI) * 0.25 + Math.sin(t * 1.4) * 0.03 * rise + Math.sin((1 - cheer) * Math.PI) * (cheer > 0 ? 0.16 : 0);
    // Fedai bakarken telefon titrer; kilitli kalınca "hayır" der gibi iki yana döner.
    const wiggle = (state === "checking" ? Math.sin(t * 34) * 0.015 : 0) + Math.sin((1 - nope) * Math.PI * 4) * 0.2 * nope;
    phone.rotation.set(lerp(-Math.PI / 2, -0.1, rise), -0.42 * rise + wiggle, lerp(0.22, 0, rise) + Math.sin(t * 1.1) * 0.012 * rise);
    phoneMat.color.setScalar(0.03 + 0.87 * smooth(0.3, 0.85, rise));
    phoneShadow.position.set(phone.position.x, 0.004, phone.position.z - 0.25 * rise);
    phoneShadow.scale.set(lerp(1.15, 1.7, rise), 1, lerp(1.95, 1, rise));
    (phoneShadow.material as THREE.MeshBasicMaterial).opacity = lerp(0.85, 0.6, rise);

    // Link: ekrandaki düğmeden kalkar, telefonun üstüne iner.
    const fly = smooth(DEV.link[0], DEV.link[1], p);
    const flying = fly > 0.001 && fly < 0.999;
    linkSprite.visible = flying;
    if (flying) {
      lid.updateWorldMatrix(true, false);
      lid.localToWorld(from.set(0.78, 0.34, 0.02));
      rig.worldToLocal(from);
      // Hedef telefonun varacağı yer: link havadayken telefon da yükselir, tepede buluşurlar.
      to.copy(PHONE_AT);
      to.y += 0.25;
      mid.lerpVectors(from, to, 0.5);
      mid.y += 1.2;
      mid.z += 0.2;
      curve(fly, linkSprite.position);
      const s = Math.sin(fly * Math.PI) * 0.35 + 0.65;
      linkSprite.scale.set(1.15 * s, 0.23 * s, 1);
    }
    sparks.forEach((sp, i) => {
      const e = fly - 0.02 - i * 0.022;
      sp.visible = flying && e > 0;
      if (!sp.visible) return;
      curve(e, sp.position);
      const k = 1 - i / sparks.length;
      sp.scale.setScalar(0.07 + k * 0.12);
      (sp.material as THREE.SpriteMaterial).opacity = k * 0.9;
    });
    lid.updateWorldMatrix(true, false);
    lid.localToWorld(landing.pos.set(0, LID.l / 2, -LID.t - 0.012));
    landing.size = LOGO_H * group.scale.x;
    return { lit };
  }

  /** Işın telefona değiyor mu (telefon dikilmiş ve açılmayı beklerken). */
  const caster = new THREE.Raycaster();
  let tappable = false;
  const hit = (r: THREE.Ray) => {
    if (!tappable) return false;
    caster.ray.copy(r);
    return caster.intersectObject(phoneBody, false).length > 0;
  };
  /** Telefondaki davetiye bandının ekrandaki yeri (CSS pikseli): bandın içine, kartın en boy oranıyla
      oturan dörtgenin dört köşesi (sol üst, sağ üst, sağ alt, sol alt). Telefon dikilmemişse null. */
  const corner = new THREE.Vector3();
  const BAND = { x: PHONE.sw / 2 - (28 / PHONE.px[0]) * PHONE.sw, y: PHONE.sh / 2 - (290 / PHONE.px[1]) * PHONE.sh };
  const BAND_H = BAND.x / CARD_ASPECT;
  const quad: number[] = [];
  function band(camera: THREE.Camera, w: number, h: number) {
    if (!tappable && !carding) return null;
    [[-BAND.x, BAND.y + BAND_H], [BAND.x, BAND.y + BAND_H], [BAND.x, BAND.y - BAND_H], [-BAND.x, BAND.y - BAND_H]].forEach(([cx, cy], i) => {
      phoneScreen.localToWorld(corner.set(cx!, cy!, 0)).project(camera);
      quad[i * 2] = (corner.x * 0.5 + 0.5) * w;
      quad[i * 2 + 1] = (-corner.y * 0.5 + 0.5) * h;
    });
    return quad;
  }
  let carding = false;

  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  function cam(f: DeskFrame) {
    let i = 0;
    while (i < SHOTS.length - 2 && f.p > SHOTS[i + 1]!.p) i++;
    const a = SHOTS[i]!;
    const b = SHOTS[i + 1]!;
    const e = smooth(a.p, b.p, f.p);
    const far = f.portrait ? lerp(a.far, b.far, e) : 1;
    pos.set(lerp(a.pos[0], b.pos[0], e), lerp(a.pos[1], b.pos[1], e) * (f.portrait ? 1.25 : 1), lerp(a.pos[2], b.pos[2], e) * far);
    look.set(lerp(a.look[0], b.look[0], e), lerp(a.look[1], b.look[1], e), lerp(a.look[2], b.look[2], e));
    // Kaydırma dururken de sahne yaşasın: kamera ağır ağır salınır ve imleci hafifçe izler.
    pos.x += Math.sin(f.t * 0.4) * 0.07 + f.px * 0.3;
    pos.y += Math.cos(f.t * 0.33) * 0.04 + f.py * 0.14;
    // Metin üstte durur; sahne ekranın alt yarısına doğru kayar.
    return { pos, look, ox: 0, oy: f.portrait ? 0.02 : 0.085 };
  }

  return {
    group,
    update,
    cam,
    pool: new THREE.Vector3(0, 0, 0.8),
    landing,
    hit,
    band,
    setCopy(next: Copy) {
      copy = next;
      shown.first = true;
    },
    dispose: () => disposables.forEach((d) => d.dispose()),
  };
}
