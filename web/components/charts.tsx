"use client";

import { useState } from "react";
import { CountText, useInView } from "@/components/motion";

/**
 * Small, dependency-free SVG charts.
 * Colour: status tones (success/warning/danger/origin/neutral) carry state and
 * always sit beside a text label; single-series marks use --chart (the accent).
 * Every mark has a hover tooltip; values are written in text inks.
 */
export type Tone =
  | "success"
  | "warning"
  | "danger"
  | "origin"
  | "neutral"
  | "series"
  | "tier-1"
  | "tier-2"
  | "tier-3"
  | "tier-4";

type Tip = { x: number; y: number; title: string; value: string } | null;

function Tooltip({ tip }: { tip: Tip }) {
  if (!tip) return null;
  return (
    <div
      className="chart-tip"
      style={{ left: tip.x, top: tip.y }}
      role="tooltip"
    >
      <span>{tip.title}</span>
      <strong>{tip.value}</strong>
    </div>
  );
}

/* ------------------------------------------------------------------ Donut */

export function Donut({
  segments,
  total,
  size = 64,
  thickness = 8,
  label,
  sublabel,
  ariaLabel,
}: {
  segments: { label: string; value: number; tone: Tone }[];
  total: number;
  size?: number;
  thickness?: number;
  label?: React.ReactNode;
  sublabel?: string;
  ariaLabel: string;
}) {
  const [tip, setTip] = useState<Tip>(null);
  const [ref, seen] = useInView<HTMLDivElement>();
  const r = (size - thickness) / 2,
    c = 2 * Math.PI * r;
  const shown = segments.filter((s) => s.value > 0);
  const gap = shown.length > 1 ? 2 : 0;
  let offset = 0;
  return (
    <div
      ref={ref}
      className="donut"
      style={{ width: size, height: size }}
      role="img"
      aria-label={ariaLabel}
      onMouseLeave={() => setTip(null)}
    >
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        <circle
          className="donut-track"
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={thickness}
        />
        {total > 0 &&
          shown.map((s, i) => {
            const len = seen
              ? Math.max((s.value / total) * c - gap, 0.001)
              : 0.001;
            const el = (
              <circle
                key={s.label}
                className={`donut-seg tone-${s.tone}`}
                cx={size / 2}
                cy={size / 2}
                r={r}
                strokeWidth={thickness}
                strokeDasharray={`${len} ${c}`}
                strokeDashoffset={seen ? -offset : 0}
                style={{ transitionDelay: `${i * 120}ms` }}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
                onMouseMove={(e) => {
                  const box = (
                    e.currentTarget.ownerSVGElement!
                      .parentElement as HTMLElement
                  ).getBoundingClientRect();
                  setTip({
                    x: e.clientX - box.left,
                    y: e.clientY - box.top,
                    title: s.label,
                    value: `${s.value} of ${total}`,
                  });
                }}
              />
            );
            offset += (s.value / total) * c;
            return el;
          })}
      </svg>
      {(label !== undefined || sublabel) && (
        <div className="donut-label">
          {label !== undefined && (
            <strong>
              <CountText text={label} />
            </strong>
          )}
          {sublabel && <span>{sublabel}</span>}
        </div>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

/* --------------------------------------------------------------- Mini bars */

export function MiniBars({
  data,
  max,
  height = 44,
  ariaLabel,
  empty = "No data yet",
}: {
  data: { label: string; value: number; display: string; tone?: Tone }[];
  max: number;
  height?: number;
  ariaLabel: string;
  empty?: string;
}) {
  const [tip, setTip] = useState<Tip>(null);
  const [ref, seen] = useInView<HTMLDivElement>();
  const show = (el: HTMLElement, d: (typeof data)[number]) => {
    const parent = el.parentElement!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    setTip({
      x: box.left - parent.left + box.width / 2,
      y: box.top - parent.top,
      title: d.label,
      value: d.display,
    });
  };
  if (!data.length)
    return (
      <div
        className="mini-bars empty"
        style={{ height }}
        aria-label={ariaLabel}
      >
        <span>{empty}</span>
      </div>
    );
  return (
    <div
      ref={ref}
      className="mini-bars"
      style={{ height }}
      role="group"
      aria-label={ariaLabel}
      onMouseLeave={() => setTip(null)}
    >
      {data.map((d, i) => (
        <span
          key={`${d.label}-${i}`}
          className="mini-bar-hit"
          role="img"
          tabIndex={0}
          aria-label={`${d.label}: ${d.display}`}
          onMouseEnter={(e) => show(e.currentTarget, d)}
          onFocus={(e) => show(e.currentTarget, d)}
          onBlur={() => setTip(null)}
        >
          <i
            className={`mini-bar tone-${d.tone ?? "series"}`}
            style={{
              height: seen
                ? `${Math.max((d.value / (max || 1)) * 100, 4)}%`
                : "0%",
              transitionDelay: `${i * 70}ms`,
            }}
          />
        </span>
      ))}
      <Tooltip tip={tip} />
    </div>
  );
}

/* --------------------------------------------------- Horizontal bar chart */

export function RiskBars({
  rows,
  thresholds = [25, 50, 75],
}: {
  rows: {
    id: string;
    label: string;
    value: number | null;
    tone: Tone;
    note: string;
  }[];
  thresholds?: number[];
}) {
  const [tip, setTip] = useState<Tip>(null);
  const [ref, seen] = useInView<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className="risk-bars"
      onMouseLeave={() => setTip(null)}
    >
      <div className="risk-axis" aria-hidden="true">
        <span />
        <div className="risk-axis-scale">
          {[0, ...thresholds, 100].map((t) => (
            <span key={t} style={{ left: `${t}%` }}>
              {t}%
            </span>
          ))}
        </div>
        <span />
      </div>
      {rows.map((row, i) => (
        <div
          key={row.id}
          className="risk-row"
          onMouseMove={(e) => {
            const box = e.currentTarget.parentElement!.getBoundingClientRect();
            setTip({
              x: e.clientX - box.left,
              y: e.currentTarget.getBoundingClientRect().top - box.top,
              title: `Market ${row.id} · ${row.label}`,
              value:
                row.value === null
                  ? "Not exposed"
                  : `${row.value.toFixed(1)}% · ${row.note}`,
            });
          }}
        >
          <span className="risk-name">
            <span className="market-token">{row.id}</span>
            <span>{row.label}</span>
          </span>
          <div className="risk-plot">
            {thresholds.map((t) => (
              <i key={t} className="risk-threshold" style={{ left: `${t}%` }} />
            ))}
            {row.value !== null && (
              <i
                className={`risk-fill tone-${row.tone}`}
                style={{
                  width: seen ? `${Math.max(row.value, 1)}%` : "0%",
                  transitionDelay: `${i * 80}ms`,
                }}
              />
            )}
          </div>
          <span className="risk-value">
            <strong>
              {row.value === null ? (
                "—"
              ) : (
                <CountText text={`${row.value.toFixed(1)}%`} />
              )}
            </strong>
            <span>{row.note}</span>
          </span>
        </div>
      ))}
      <Tooltip tip={tip} />
    </div>
  );
}

/* -------------------------------------------------------- Inline meter */

export function Meter({
  value,
  tone = "series",
}: {
  value: number;
  tone?: Tone;
}) {
  const [ref, seen] = useInView<HTMLSpanElement>();
  return (
    <span ref={ref} className="meter" aria-hidden="true">
      <i
        className={`tone-${tone}`}
        style={{ width: seen ? `${Math.min(Math.max(value, 0), 100)}%` : "0%" }}
      />
    </span>
  );
}
