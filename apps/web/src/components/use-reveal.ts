import { useEffect, type RefObject } from "react";

/** Kökün içindeki her `[data-rv]` öğesi ekrana girdiğinde `.on` alır (globals.css `.rv`); `seen` ilk girişte çağrılır. */
export function useReveal(root: RefObject<HTMLElement | null>, seen?: (el: HTMLElement) => void) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting && e.boundingClientRect.top >= window.innerHeight) continue;
          e.target.classList.add("on");
          seen?.(e.target as HTMLElement);
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -4% 0px", threshold: 0.01 },
    );
    el.querySelectorAll<HTMLElement>("[data-rv]").forEach((n) => {
      if (n.getBoundingClientRect().top < window.innerHeight * 0.98) {
        n.classList.add("on");
        seen?.(n);
      } else {
        io.observe(n);
      }
    });
    return () => io.disconnect();
    // `seen` yalnızca ilk kurulumda okunur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);
}
