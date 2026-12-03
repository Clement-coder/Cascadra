"use client";

import { useEffect, useRef, useState } from "react";

const reduced = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
 * Tweens from the previously shown value (0 on first run) to `target` once
 * `start` is true. Later target changes animate from wherever it currently is.
 */
export function useTween(
  target: number,
  start: boolean,
  { duration = 1100, delay = 0, ease = easeOutExpo } = {},
) {
  const [value, setValue] = useState(0);
  const shown = useRef(0);
  useEffect(() => {
    if (!start) return;
    if (reduced()) {
      shown.current = target;
      setValue(target);
      return;
    }
    const from = shown.current;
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
  return value;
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
