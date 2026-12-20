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
  lock: string;
  or: string;
  check: string;
  open: string;
  opened: string;
}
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
export function paintLaptop(x: X, W: number, H: number, c: Copy, f: Fonts, s: { typed: number; chips: number; linked: boolean }) {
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
  x.font = `700 32px ${f.mono}`;
  [`USDC ≥ 100`, `${c.or} GANU…JQIL`].forEach((label, i) => {
    if (i >= s.chips) return;
    const w = x.measureText(label).width + 60;
    x.fillStyle = i ? C.sun : C.lilac;
    pill(x, 1000, 240 + i * 92, w, 70);
    x.fill();
    x.fillStyle = C.black;
    x.fillText(label, 1030, 287 + i * 92);
  });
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

/** Telefon ekranı: okuyanın gördüğü link sayfası. */
export function paintPhone(x: X, W: number, H: number, c: Copy, f: Fonts, s: { opened: boolean }) {
  x.fillStyle = "#ebe6dd";
  x.fillRect(0, 0, W, H);
  x.fillStyle = C.black;
  pill(x, W / 2 - 86, 30, 172, 46);
  x.fill();
  mark(x, 56, 132, 170, C.black);
  x.textBaseline = "alphabetic";
  x.font = `800 66px ${f.sans}`;
  x.fillText(c.note, 54, 392);
  x.font = `700 27px ${f.mono}`;
  const cw = x.measureText(`✓ ${c.check}`).width + 44;
  pill(x, 56, 422, cw, 56);
  x.fill();
  x.fillStyle = "#ffffff";
  x.fillText(`✓ ${c.check}`, 78, 459);

  x.setLineDash([12, 10]);
  x.strokeStyle = "rgb(14 14 16 / 0.45)";
  x.lineWidth = 3;
  pill(x, 56, 520, W - 112, 400, 26);
  x.stroke();
  x.setLineDash([]);
  x.font = `600 32px ${f.mono}`;
  x.fillStyle = s.opened ? C.black : "rgb(14 14 16 / 0.42)";
  lines(x, s.opened ? c.sample : c.cipher, W - 176).forEach((row, i) => x.fillText(row, 88, 584 + i * 50));

  x.fillStyle = s.opened ? C.black : C.orange;
  pill(x, 56, 968, W - 112, 116);
  x.fill();
  x.textAlign = "center";
  x.fillStyle = s.opened ? C.sun : "#ffffff";
  x.font = `800 44px ${f.sans}`;
  x.fillText(s.opened ? c.opened : c.open, W / 2, 1041);
  x.fillStyle = "rgb(14 14 16 / 0.45)";
  x.font = `600 24px ${f.mono}`;
  x.fillText("itarel.xyz/l/7Qk2…", W / 2, 1190);
  if (s.opened) {
    x.save();
    x.translate(W - 130, 226);
    x.rotate(-0.2);
    x.fillStyle = C.orange;
    x.beginPath();
    x.arc(0, 0, 92, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = "#ffffff";
    x.font = `800 30px ${f.sans}`;
    x.fillText(c.opened, 0, 10);
    x.restore();
  }
  x.textAlign = "left";
}

/** Kapıdaki cüzdanın bakiye etiketi. `tone`: sırada, içeri alındı, geri çevrildi. */
export function paintTag(x: X, W: number, H: number, f: Fonts, balance: number, tone: "idle" | "yes" | "no") {
  x.clearRect(0, 0, W, H);
  x.fillStyle = tone === "yes" ? C.sun : tone === "no" ? "#26262b" : "#ffffff";
  pill(x, 4, 4, W - 8, H - 8);
  x.fill();
  x.fillStyle = tone === "no" ? C.pink : C.black;
  x.font = `700 ${H * 0.5}px ${f.mono}`;
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.fillText(`${tone === "yes" ? "✓ " : tone === "no" ? "✕ " : ""}${balance}`, W / 2, H / 2 + 3);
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
