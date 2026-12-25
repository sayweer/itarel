import { MARK_PATH, WORDMARK_PATH } from "../brand";

/*
  Filmdeki ekranların ve etiketlerin iki boyutlu çizimleri. Her biri bir tuvale boyanır, tuval de
  üç boyutlu sahnede bir yüzeyin dokusu olur (dizüstü ekranı, telefon ekranı, cüzdan etiketi, link).
*/
export interface Copy {
  note: string;
  sample: string;
  cipher: string;
  title: string;
  secret: string;
  rule: string;
  /** Kuralın düz cümlesi: "En az 100 FERN tutanlar". */
  ruleText: (min: number) => string;
  lock: string;
  /** "Sende 250 FERN var". */
  check: (bal: number) => string;
  open: string;
  checking: string;
  opened: string;
  shut: string;
}
/** Telefondaki deneme: bekliyor · fedai bakıyor · açıldı · kilitli kaldı. */
export type PhoneState = "idle" | "checking" | "open" | "shut";
export interface Fonts {
  sans: string;
  mono: string;
}
type X = CanvasRenderingContext2D;

const C = { black: "#0e0e10", cream: "#f5f0e8", orange: "#d53e0f", lilac: "#b8a4ff", sun: "#ffc83d", pink: "#ff8fb8" };

const pill = (x: X, X0: number, Y0: number, w: number, h: number, r = h / 2) => {
  x.beginPath();
  x.roundRect(X0, Y0, w, h, r);
};

/** Metni genişliğe göre satırlara böler; sığmayan tek kelimeyi harf harf kırar. */
function lines(x: X, text: string, maxW: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    let w = word;
    while (x.measureText(w).width > maxW) {
      if (line) out.push(line);
      line = "";
      let n = w.length - 1;
      while (n > 1 && x.measureText(w.slice(0, n)).width > maxW) n--;
      out.push(w.slice(0, n));
      w = w.slice(n);
    }
    const next = line ? `${line} ${w}` : w;
    if (x.measureText(next).width > maxW) {
      out.push(line);
      line = w;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

function mark(x: X, X0: number, Y0: number, h: number, color: string) {
  const s = h / 242;
  x.save();
  x.translate(X0, Y0);
  x.scale(s, s);
  x.fillStyle = color;
  x.fill(new Path2D(MARK_PATH), "evenodd");
  x.restore();
}

/** Dizüstü ekranı: link oluşturma formu. `typed` yazılan harf sayısı, `chips` görünen kural sayısı. */
export function paintLaptop(x: X, W: number, H: number, c: Copy, f: Fonts, s: { typed: number; chips: number; linked: boolean; min: number }) {
  x.fillStyle = "#101013";
  x.fillRect(0, 0, W, H);

  mark(x, 70, 34, 62, C.cream);
  x.save();
  x.translate(150, 46);
  x.scale(0.44, 0.44);
  x.fillStyle = C.cream;
  x.fill(new Path2D(WORDMARK_PATH), "evenodd");
  x.restore();
  x.font = `700 24px ${f.mono}`;
  const net = "Stellar testnet";
  const nw = x.measureText(net).width + 44;
  x.fillStyle = "rgb(255 255 255 / 0.1)";
  pill(x, W - 70 - nw, 40, nw, 50);
  x.fill();
  x.fillStyle = C.cream;
  x.textBaseline = "middle";
  x.fillText(net, W - 70 - nw + 22, 66);

  // Sol kart: başlık ve sır.
  x.strokeStyle = "rgb(255 255 255 / 0.16)";
  x.lineWidth = 3;
  pill(x, 70, 140, 880, 790, 40);
  x.stroke();
  x.textBaseline = "alphabetic";
  x.fillStyle = "rgb(255 255 255 / 0.5)";
  x.font = `700 26px ${f.sans}`;
  x.fillText(c.title, 114, 208);
  x.fillText(c.secret, 114, 356);
  x.fillStyle = C.cream;
  x.font = `800 72px ${f.sans}`;
  x.fillText(c.note, 112, 290);
  x.setLineDash([14, 12]);
  x.strokeStyle = "rgb(255 255 255 / 0.28)";
  pill(x, 112, 380, 796, 506, 26);
  x.stroke();
  x.setLineDash([]);
  x.font = `600 40px ${f.mono}`;
  const body = s.linked ? c.cipher : c.sample.slice(0, s.typed);
  const rows = lines(x, body, 720);
  x.fillStyle = s.linked ? "rgb(255 255 255 / 0.5)" : C.cream;
  rows.forEach((row, i) => x.fillText(row, 148, 452 + i * 60));
  if (!s.linked) {
    const last = rows[rows.length - 1] ?? "";
    x.fillStyle = C.orange;
    x.fillRect(148 + x.measureText(last).width + 6, 416 + Math.max(0, rows.length - 1) * 60, 20, 46);
  }

  // Sağ sütun: kural ve kilitle düğmesi.
  x.fillStyle = "rgb(255 255 255 / 0.5)";
  x.font = `700 26px ${f.sans}`;
  x.fillText(c.rule, 1000, 208);
  x.font = `700 36px ${f.mono}`;
  if (s.chips > 0) {
    const label = `FERN ≥ ${s.min}`;
    x.fillStyle = C.lilac;
    pill(x, 1000, 240, x.measureText(label).width + 64, 78);
    x.fill();
    x.fillStyle = C.black;
    x.fillText(label, 1032, 292);
  }
  if (s.chips > 1) {
    x.fillStyle = C.cream;
    x.font = `700 34px ${f.sans}`;
    lines(x, c.ruleText(s.min), 520).forEach((row, i) => x.fillText(row, 1004, 386 + i * 46));
  }
  x.font = `700 32px ${f.mono}`;
  // Üç anahtar payı: kilitlenince yanar.
  ["k1", "k2", "k3"].forEach((k, i) => {
    x.fillStyle = s.linked ? C.sun : "rgb(255 255 255 / 0.1)";
    pill(x, 1000 + i * 178, 690, 162, 64);
    x.fill();
    x.fillStyle = s.linked ? C.black : "rgb(255 255 255 / 0.5)";
    x.textAlign = "center";
    x.fillText(k, 1081 + i * 178, 733);
    x.textAlign = "left";
  });
  x.fillStyle = s.linked ? C.sun : C.orange;
  pill(x, 1000, 800, 530, 124);
  x.fill();
  x.textAlign = "center";
  if (s.linked) {
    x.fillStyle = C.black;
    x.font = `700 32px ${f.mono}`;
    x.fillText("itarel.xyz/l/7Qk2… ✓", 1265, 873);
  } else {
    x.fillStyle = "#ffffff";
    x.font = `800 46px ${f.sans}`;
    x.fillText(c.lock, 1265, 878);
  }
  x.textAlign = "left";
}

/** Telefon ekranı: okuyanın gördüğü link sayfası (app/l/[id]): turuncu noktalı bant, bandın kenarından
    bakan fedai, kural, ziyaretçinin bakiyesi, şifreli metin ve Aç düğmesi. Sonuç ziyaretçinin seçtiği
    kurala ve cüzdana göre boyanır. */
export function paintPhone(x: X, W: number, H: number, c: Copy, f: Fonts, s: { state: PhoneState; min: number; bal: number; lifted: boolean }) {
  const opened = s.state === "open";
  const shut = s.state === "shut";
  x.fillStyle = C.black;
  x.fillRect(0, 0, W, H);
  x.fillStyle = "#232328";
  pill(x, W / 2 - 80, 28, 160, 42);
  x.fill();

  // Bant: davetiye. Kart olarak ekrandan çıktıysa (`lifted`) yerinde boş bir yuva kalır.
  x.textBaseline = "alphabetic";
  if (s.lifted) {
    x.fillStyle = "#151518";
    pill(x, 28, 100, W - 56, 380, 40);
    x.fill();
    x.setLineDash([14, 12]);
    x.strokeStyle = "rgb(255 255 255 / 0.2)";
    x.lineWidth = 3;
    pill(x, 31, 103, W - 62, 374, 38);
    x.stroke();
    x.setLineDash([]);
  } else {
    x.save();
    pill(x, 28, 100, W - 56, 380, 40);
    x.clip();
    x.fillStyle = C.orange;
    x.fillRect(0, 0, W, H);
    x.fillStyle = "rgb(0 0 0 / 0.13)";
    for (let yy = 112; yy < 480; yy += 24) for (let xx = 40 + ((yy / 24) % 2) * 12; xx < W - 28; xx += 24) x.fillRect(xx, yy, 5, 5);
    x.restore();
    mark(x, 62, 132, 54, "#ffffff");
    x.fillStyle = "#ffffff";
    x.font = `800 58px ${f.sans}`;
    const title = lines(x, c.note, W - 130);
    title.forEach((row, i) => x.fillText(row, 62, 268 + i * 62));
    x.fillStyle = "rgb(255 255 255 / 0.78)";
    x.font = `600 23px ${f.mono}`;
    x.fillText("itarel.xyz/l/7Qk2…", 62, 284 + title.length * 62);
    mark(x, W - 236, 372, 176, C.cream);
  }

  // Kural
  x.fillStyle = "rgb(245 240 232 / 0.55)";
  x.font = `700 25px ${f.sans}`;
  x.fillText(c.rule, 44, 610);
  x.fillStyle = "#19191d";
  pill(x, 40, 632, W - 80, 104, 26);
  x.fill();
  x.strokeStyle = "rgb(255 255 255 / 0.14)";
  x.lineWidth = 3;
  x.stroke();
  x.fillStyle = C.cream;
  x.font = `800 33px ${f.sans}`;
  x.fillText(c.ruleText(s.min), 68, 696);
  // Bakiye: sonuç belli olana dek nötr, sonra ✓ ya da ✕.
  x.font = `700 26px ${f.mono}`;
  const check = `${opened ? "✓ " : shut ? "✕ " : ""}${c.check(s.bal)}`;
  const cw = x.measureText(check).width + 44;
  x.fillStyle = opened ? C.sun : shut ? C.pink : "#2a2a30";
  pill(x, 40, 758, cw, 56);
  x.fill();
  x.fillStyle = opened || shut ? C.black : C.cream;
  x.fillText(check, 62, 795);

  // Sır
  x.setLineDash([12, 10]);
  x.strokeStyle = "rgb(255 255 255 / 0.3)";
  pill(x, 40, 846, W - 80, 228, 26);
  x.stroke();
  x.setLineDash([]);
  x.font = `600 30px ${f.mono}`;
  x.fillStyle = opened ? C.cream : "rgb(245 240 232 / 0.4)";
  lines(x, opened ? c.sample : c.cipher, W - 140).slice(0, 4).forEach((row, i) => x.fillText(row, 70, 902 + i * 46));

  x.fillStyle = opened ? C.sun : shut ? "#26262b" : s.state === "checking" ? "#8a2c10" : C.orange;
  pill(x, 40, 1106, W - 80, 116);
  x.fill();
  x.textAlign = "center";
  x.fillStyle = opened ? C.black : shut ? C.pink : "#ffffff";
  x.font = `800 44px ${f.sans}`;
  x.fillText(opened ? `✓ ${c.opened}` : shut ? `✕ ${c.shut}` : s.state === "checking" ? c.checking : c.open, W / 2, 1179);
  x.textAlign = "left";
}

/** Meydandaki silüetin etiketi. `tone`: bekliyor, içeri alındı, geri çevrildi; `mine` ziyaretçinin kendisi. */
export function paintTag(x: X, W: number, H: number, f: Fonts, label: string, tone: "idle" | "yes" | "no", mine = false) {
  x.clearRect(0, 0, W, H);
  x.fillStyle = tone === "yes" ? C.sun : tone === "no" ? "#26262b" : mine ? C.lilac : "#faf6ef";
  pill(x, 6, 6, W - 12, H - 12);
  x.fill();
  x.lineWidth = 4;
  x.strokeStyle = tone === "no" ? "rgba(255, 143, 184, 0.42)" : "rgba(14, 14, 16, 0.22)";
  x.stroke();
  x.fillStyle = tone === "no" ? C.pink : C.black;
  const size = label.length > 8 ? H * 0.34 : label.length > 5 ? H * 0.39 : H * 0.46;
  x.font = `700 ${size}px ${f.mono}`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(`${tone === "yes" ? "✓ " : tone === "no" ? "✕ " : ""}${label}`, W / 2, H / 2 + 2);
  x.textAlign = "left";
}

/** Dizüstünden telefona uçan link. */
export function paintLink(x: X, W: number, H: number, f: Fonts) {
  x.clearRect(0, 0, W, H);
  x.fillStyle = C.sun;
  pill(x, 4, 4, W - 8, H - 8);
  x.fill();
  x.fillStyle = C.black;
  x.font = `700 ${H * 0.42}px ${f.mono}`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText("itarel.xyz/l/7Qk2…", W / 2, H / 2 + 3);
  x.textAlign = "left";
}

/** Yumuşak gölge ve ışık haleleri için merkezden kenara sönen daire. */
export function paintRadial(x: X, size: number, color: string) {
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgb(0 0 0 / 0)");
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
}
