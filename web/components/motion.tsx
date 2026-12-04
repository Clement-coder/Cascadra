"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

// `useLayoutEffect` warns during SSR, so use `useEffect` there instead. The
// tween only runs in the browser, where the layout effect avoids a flash of
// the final value before the count-up starts.
const useIsoLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

const reduced = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    document.documentElement.dataset.motion === "reduce");

export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeOutExpo = (t: number) =>
  t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);

/** Becomes true once the element has scrolled into view (and stays true). */
export function useInView<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (!("IntersectionObserver" in window)) return setSeen(true);
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

/**
 * Tweens towards `target` once `start` is true. The value starts at `target`
 * so server-rendered / no-JS markup shows real numbers. Values that are already
 * on screen at mount are shown immediately; values that enter the viewport
 * later count up from zero. Later target changes animate from the shown value.
 */
export function useTween(
  target: number,
  start: boolean,
  { duration = 1100, delay = 0, ease = easeOutExpo } = {},
) {
  const [value, setValue] = useState(target);
  const shown = useRef(target);
  const started = useRef(false);
  const mounted = useRef(0);
  if (!mounted.current) mounted.current = Date.now();
  useIsoLayoutEffect(() => {
    if (!start) return;
    if (reduced()) {
      shown.current = target;
      setValue(target);
      return;
    }
    const first = !started.current;
    // Avoid a flash on above-the-fold counters: if the hook started tracking
    // almost immediately after mount, keep the rendered target instead of
    // rewinding to zero. Elements that enter later still count up.
    if (first && Date.now() - mounted.current < 200) {
      started.current = true;
      shown.current = target;
      setValue(target);
      return;
    }
    const from = first ? 0 : shown.current;
    started.current = true;
    shown.current = from;
    setValue(from);
    let frame = 0;
    let begin = 0;
    const tick = (now: number) => {
      if (!begin) begin = now + delay;
      const t = Math.min(Math.max((now - begin) / duration, 0), 1);
      const v = from + (target - from) * ease(t);
      shown.current = v;
      setValue(v);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, start, duration, delay, ease]);
  return start ? value : target;
}

/** Animated number. Counts up when it scrolls into view and re-tweens on change. */
export function CountUp({
  value,
  decimals = 0,
  suffix = "",
  delay = 0,
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  delay?: number;
}) {
  const [ref, seen] = useInView<HTMLSpanElement>();
  const v = useTween(value, seen, { delay });
  return (
    <span ref={ref} className="count-up">
      {v.toFixed(decimals)}
      {suffix}
    </span>
  );
}

/** Renders text, counting up the first number in it ("100%", "4/4", "2"). */
export function CountText({
  text,
  delay = 0,
}: {
  text: React.ReactNode;
  delay?: number;
}) {
  if (typeof text === "number") return <CountUp value={text} delay={delay} />;
  if (typeof text !== "string") return <>{text}</>;
  const match = text.match(/^(\d+(?:\.\d+)?)(.*)$/);
  if (!match) return <>{text}</>;
  const decimals = match[1].includes(".") ? match[1].split(".")[1].length : 0;
  return (
    <CountUp
      value={Number(match[1])}
      decimals={decimals}
      suffix={match[2]}
      delay={delay}
    />
  );
}
