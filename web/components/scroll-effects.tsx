"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";

const reducedMotion = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset.motion === "reduce");

/**
 * Page-level scroll polish: native scrolling, a progress line, hero parallax
 * and a back-to-top button.
 */
export function ScrollEffects() {
  const [showTop, setShowTop] = useState(false);

  // Progress line + hero parallax, written straight to their own elements
  // (compositor-only transforms; nothing else on the page restyles).
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    let top = false;
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      const max = Math.max(
        document.documentElement.scrollHeight - window.innerHeight,
        1,
      );
      if (bar.current)
        bar.current.style.transform = `scaleX(${Math.min(y / max, 1)})`;
      const art = document.querySelector<SVGElement>(".hero-art");
      if (art) {
        // Read before writing, so this never forces an extra layout.
        const off = art.getBoundingClientRect().bottom < 0;
        art.classList.toggle("off", off);
        if (!reducedMotion())
          art.style.transform = `translate3d(0, ${Math.min(y, 400) * 0.08}px, 0)`;
      }
      if (y > 640 !== top) setShowTop((top = y > 640));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      <div ref={bar} className="scroll-progress" aria-hidden="true" />
      <button
        className={`back-to-top ${showTop ? "visible" : ""}`}
        aria-label="Back to top"
        tabIndex={showTop ? 0 : -1}
        onClick={() =>
          window.scrollTo({
            top: 0,
            behavior: reducedMotion() ? "auto" : "smooth",
          })
        }
      >
        <ArrowUp size={17} />
      </button>
    </>
  );
}

const SECTION = ".view-content > *, .view-content .execution-layout > *";
const ITEMS = [
  ".summary-strip > .kpi",
  ".tier-grid > .tier-row",
  ".risk-bars > .risk-row",
  ".view-content tbody > tr",
  ".event-list > .event-entry",
  ".response-counts > div",
  ".two-columns > .panel",
].join(", ");

/**
 * Reveal-on-scroll. Only elements that start below the fold are hidden, so
 * nothing above the fold flickers; each group's children cascade in.
 */
export function useScrollReveal(active: boolean, key: string) {
  useEffect(() => {
    if (!active || reducedMotion() || !("IntersectionObserver" in window))
      return;
    const fold = window.innerHeight;
    const targets: HTMLElement[] = [];
    const mark = (el: HTMLElement, kind: "section" | "item") => {
      if (el.getBoundingClientRect().top < fold - 40) return;
      el.classList.add("sr", `sr-${kind}`);
      const index = el.parentElement
        ? Array.prototype.indexOf.call(el.parentElement.children, el)
        : 0;
      el.style.setProperty("--sr-delay", `${Math.min(index, 8) * 55}ms`);
      targets.push(el);
    };
    document
      .querySelectorAll<HTMLElement>(SECTION)
      .forEach((el) => mark(el, "section"));
    document
      .querySelectorAll<HTMLElement>(ITEMS)
      .forEach((el) => mark(el, "item"));
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("sr-in");
          observer.unobserve(entry.target);
        }),
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    targets.forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      targets.forEach((el) =>
        el.classList.remove("sr", "sr-section", "sr-item", "sr-in"),
      );
    };
  }, [active, key]);
}
