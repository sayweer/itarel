import { clamp01, lerp } from "./film/beats";

type Point = { x: number; y: number };
type Action = { weight: number; paint: (p: number) => Point };

// Cache each line's actual wrap and baseline after layout. Only the reveal changes on scroll.
function handwriting(el: HTMLElement, page: DOMRect): Action {
  const range = document.createRange();
  range.selectNodeContents(el);
  const rows = Array.from(range.getClientRects()).filter(r => r.width > 0);
  const box = el.getBoundingClientRect();
  const line = parseFloat(getComputedStyle(el).lineHeight);
  const lines = Math.max(1, Math.round(el.offsetHeight / line));
  return {
    weight: lines * 1.4,
    paint(p) {
      const i = Math.min(lines-1, Math.floor(lines*p));
      const portion = lines*p - i;
      const r = rows[i] ?? box;
      const pen = lerp(r.left, r.right, portion);
      const x = pen - box.left + 3;
      const top = i * line;
      el.style.clipPath = p >= 1 ? "" : p <= 0 ? "inset(100%)" :
        `polygon(-5% -10%,105% -10%,105% ${top}px,${x}px ${top}px,${x}px ${top+line}px,-5% ${top+line}px)`;
      return { x: pen - page.left, y: r.top + .73*r.height - page.top };
    },
  };
}

function sketch(el: Element, page: DOMRect): Action {
  let total = 0;
  const strokes = Array.from(el.querySelectorAll("path"), path => {
    const length = path.getTotalLength();
    const matrix = path.getScreenCTM()!;
    const start = total;
    total += length;
    path.style.strokeDasharray = String(length);
    return { path, matrix, length, start };
  });
  return {
    weight: 4,
    paint(p) {
      let point = { x: 0, y: 0 };
      for (const { path, matrix, length, start } of strokes) {
        const drawn = Math.min(length, Math.max(0, total * p - start));
        path.style.strokeDashoffset = String(length - drawn);
        if (total * p >= start && total * p <= start + length + .00001) {
          const pos = path.getPointAtLength(drawn).matrixTransform(matrix);
          point = { x: pos.x - page.left, y: pos.y - page.top };
        }
      }
      return point;
    },
  };
}

export function prepareWriting(root: HTMLElement, page: DOMRect) {
  const lines = Array.from(root.querySelectorAll<HTMLElement>("[data-type]"), el => ({
    el, box: el.getBoundingClientRect(), count: el.textContent.length,
  }));
  const result = root.querySelector<HTMLElement>("[data-result]")!;
  const actions = Array.from(root.querySelectorAll<HTMLElement>("[data-write],[data-sketch]"), el => {
    const action = el.hasAttribute("data-write") ? handwriting(el, page) : sketch(el, page);
    return { ...action, progress: -1, point: { x: 0, y: 0 } };
  });
  const total = actions.reduce((n, a) => n + a.weight, 0);

  let previousTyping = -1;
  let previousWriting = -1;
  let nib = { x: 0, y: 0 };
  return (typing: number, writing: number) => {
    if (previousTyping === typing && previousWriting === writing) return nib;
    previousTyping = typing;
    previousWriting = writing;
    const cursor = clamp01((typing - .05) / .74) * lines.length;
    lines.forEach(({ el, box, count }, i) => {
      const t = Math.floor(clamp01(cursor - i)*count)/count;
      el.style.clipPath = t === 1 ? "" : `inset(0 ${100 - t*100}% 0 0)`;
      if (i <= cursor) nib = { x: box.x + box.width*t - page.x, y: box.y + box.height*.68 - page.y };
    });
    result.style.opacity = String(clamp01((typing - .78)/.12));
    let position = clamp01((writing - .05)/.89) * total;
    for (const action of actions) {
      // Avoid a residual clip on the last line after subtracting fractional stroke weights.
      const progress = position >= action.weight - 1e-6 ? 1 : clamp01(position / action.weight);
      if (action.progress !== progress) {
        action.progress = progress;
        action.point = action.paint(progress);
      }
      if (writing > 0 && position >= 0) nib = action.point;
      position -= action.weight;
    }
    return nib;
  };
}
