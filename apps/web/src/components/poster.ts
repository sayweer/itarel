const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Denemelerde teslim edilen dosya: üstünde verilen ad yazan küçük bir logo (SVG). */
export function posterSvg(name: string): string {
  const size = Math.min(62, Math.round(400 / (Math.max(name.length, 1) * 0.66)));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320"><path fill="#f5f0e8" d="M0 0h480v320H0z"/>` +
    `<circle cx="240" cy="172" r="112" fill="#d53e0f"/><circle cx="240" cy="172" r="66" fill="#ffc83d"/>` +
    `<path fill="#273d69" d="M0 200q60-44 120 0t120 0 120 0 120 0v120H0z"/><path fill="none" stroke="#b8a4ff" stroke-width="7" d="M0 222q60-44 120 0t120 0 120 0 120 0"/>` +
    `<text x="240" y="288" text-anchor="middle" fill="#fff" font-family="Arial Black,Arial,Helvetica,sans-serif" font-weight="900" font-size="${size}" letter-spacing="-1">${esc(name)}</text></svg>`
  );
}

/** Yalnızca `<img>` içinde kullanılır: orada SVG betik çalıştıramaz, dışarıdan kaynak yükleyemez. */
export const svgUrl = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
