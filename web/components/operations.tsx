"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Pause,
  Play,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { Donut, Meter } from "@/components/charts";
import { CountText } from "@/components/motion";
import {
  ACTIONS,
  MARKETS,
  percent,
  riskNumber,
  type Edge,
  type MarketId,
  type SimIncident,
} from "@/lib/simulation";

export function Status({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: string;
}) {
  return <span className={`status ${tone}`}>{children}</span>;
}

export function Chain({
  name,
  full = false,
}: {
  name: string;
  full?: boolean;
}) {
  const base = name.startsWith("Base");
  return (
    <span className="chain-name">
      <span
        className={`chain-symbol ${base ? "base" : "unichain"}`}
        aria-hidden="true"
      >
        {base ? <span /> : "U"}
      </span>
      {full ? name : base ? "Base" : "Unichain"}
    </span>
  );
}

function latest(incident: SimIncident | undefined, market: MarketId) {
  return incident?.actions.filter((a) => a.market === market).at(-1);
}
function marketStatus(incident: SimIncident | undefined, market: MarketId) {
  const action = latest(incident, market);
  if (!incident)
    return { label: market === "E" ? "Independent" : "Ready", tone: "neutral" };
  if (market === "A") return { label: "Origin", tone: "origin" };
  if (!incident.planned.includes(market))
    return { label: "Not exposed", tone: "neutral" };
  if (action?.status === "confirmed")
    return { label: "Confirmed", tone: "success" };
  if (action?.status === "failed") return { label: "Failed", tone: "danger" };
  if (action?.status === "expired")
    return { label: "Timed out", tone: "danger" };
  if (action?.status === "awaiting acknowledgement")
    return { label: "Awaiting receipt", tone: "warning" };
  if (action?.status === "pending")
    return { label: "Requested", tone: "warning" };
  return { label: "Ready", tone: "neutral" };
}

export const POS: Record<MarketId, { x: number; y: number }> = {
  A: { x: 28, y: 62 },
  B: { x: 278, y: 62 },
  C: { x: 528, y: 62 },
  F: { x: 778, y: 62 },
  D: { x: 278, y: 238 },
  E: { x: 628, y: 238 },
};

/** Edge path in stage pixels (layout units are a 1000 × 400 grid). */
function edgeGeometry(edge: Edge, w = 1000, h = 400) {
  const s = POS[edge.source],
    d = POS[edge.destination];
  const X = (x: number) => ((x * w) / 1000).toFixed(1),
    Y = (y: number) => ((y * h) / 400).toFixed(1);
  const horizontal = s.y === d.y;
  const path = horizontal
    ? `M ${X(s.x + 188)} ${Y(s.y + 52)} H ${X(d.x - 6)}`
    : `M ${X(s.x + 94)} ${Y(s.y + 104)} V ${Y(d.y + 40)} Q ${X(s.x + 94)} ${Y(d.y + 52)} ${X(s.x + 106)} ${Y(d.y + 52)} H ${X(d.x - 6)}`;
  const labelX = horizontal ? (s.x + 188 + d.x) / 2 : s.x + 94;
  const labelY = horizontal ? s.y + 52 : (s.y + 104 + d.y + 52) / 2;
  return { path, labelX, labelY };
}

/** The same route as edgeGeometry's path, as straight waypoints in px. */
function edgeRoute(edge: Edge, w: number, h: number) {
  const s = POS[edge.source],
    d = POS[edge.destination];
  const pts: [number, number][] =
    s.y === d.y
      ? [
          [s.x + 188, s.y + 52],
          [d.x - 6, d.y + 52],
        ]
      : [
          [s.x + 94, s.y + 104],
          [s.x + 94, d.y + 52],
          [d.x - 6, d.y + 52],
        ];
  return pts.map(([x, y]) => [(x * w) / 1000, (y * h) / 400] as const);
}

/**
 * A pulse travelling along a wire. Animated with transform only, so it runs
 * on the compositor and never repaints the page.
 */
function WirePulse({
  route,
  duration,
  delay,
}: {
  route: (readonly [number, number])[];
  duration: number;
  delay: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const key = route.flat().join(",");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seg = route
      .slice(1)
      .map((p, i) => Math.hypot(p[0] - route[i][0], p[1] - route[i][1]));
    const total = seg.reduce((a, b) => a + b, 0) || 1;
    let run = 0;
    const frames: Keyframe[] = route.map((p, i) => {
      if (i) run += seg[i - 1];
      return {
        transform: `translate3d(${p[0]}px, ${p[1]}px, 0)`,
        offset: run / total,
      };
    });
    frames[0].opacity = 0;
    frames.splice(1, 0, {
      transform: frames[0].transform,
      offset: 0.0001,
      opacity: 1,
    });
    frames[frames.length - 1].opacity = 1;
    frames.push({ ...frames[frames.length - 1], opacity: 0, offset: 1 });
    frames[frames.length - 2].offset = 0.96;
    const anim = el.animate(frames, {
      duration,
      delay,
      iterations: Infinity,
      easing: "cubic-bezier(0.45, 0, 0.55, 1)",
    });
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, duration, delay]);
  return <i ref={ref} className="wire-pulse" aria-hidden="true" />;
}

/* Power-on choreography: the origin boots, then each wire draws out of its
   source and the market it feeds switches on as the wire arrives. */
const BOOT = 160,
  STEP = 560,
  WIRE = 360;
function cascadeDepth(edges: Edge[]) {
  const depth: Partial<Record<MarketId, number>> = { A: 0 };
  const queue: MarketId[] = ["A"];
  while (queue.length) {
    const from = queue.shift()!;
    for (const e of edges)
      if (e.source === from && depth[e.destination] === undefined) {
        depth[e.destination] = depth[from]! + 1;
        queue.push(e.destination);
      }
  }
  const last = Math.max(...Object.values(depth).map(Number)) + 1;
  return (m: MarketId) => depth[m] ?? last;
}
const nodeDelay = (d: number) => BOOT + d * STEP;
const ms = (n: number) => `${Math.round(n)}ms`;

function useStageBoot() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [phase, setPhase] = useState<"armed" | "powered" | "live">("armed");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.motion === "reduce"
    ) {
      setPhase("live");
      return () => ro.disconnect();
    }
    let timer = 0;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        timer = window.setTimeout(() => setPhase("powered"), 180);
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => {
      ro.disconnect();
      io.disconnect();
      clearTimeout(timer);
    };
  }, []);
  return { ref, size, phase, setPhase };
}

function edgeState(edge: Edge, incident?: SimIncident) {
  const action = latest(incident, edge.destination);
  if (
    incident?.completed.includes(edge.source) &&
    incident?.completed.includes(edge.destination)
  )
    return "confirmed";
  if (action?.status === "failed" || action?.status === "expired")
    return "failed";
  if (
    action?.status === "pending" ||
    action?.status === "awaiting acknowledgement"
  )
    return "pending";
  return "";
}

export function DependencyMap(props: {
  edges: Edge[];
  incident?: SimIncident;
  selected: MarketId;
  onSelect: (market: MarketId) => void;
}) {
  // A new incident replays the cascade from the origin.
  return <DependencyStage key={props.incident?.id ?? "idle"} {...props} />;
}

function DependencyStage({
  edges,
  incident,
  selected,
  onSelect,
}: {
  edges: Edge[];
  incident?: SimIncident;
  selected: MarketId;
  onSelect: (market: MarketId) => void;
}) {
  const enabled = edges.filter((edge) => edge.enabled);
  const depthOf = cascadeDepth(enabled);
  const { ref, size, phase, setPhase } = useStageBoot();
  const finalDelay =
    nodeDelay(Math.max(...MARKETS.map((m) => depthOf(m.id)))) + 900;
  useEffect(() => {
    if (phase !== "powered") return;
    const t = window.setTimeout(() => setPhase("live"), finalDelay);
    return () => clearTimeout(t);
  }, [phase, finalDelay, setPhase]);
  const { w, h } = size;
  const origin = POS.A;
  return (
    <div className="graph-scroll">
      <div ref={ref} className={`graph-stage ${phase}`}>
        <i className="graph-scan" aria-hidden="true" />
        {incident && w > 0 && (
          <div
            className="graph-shock"
            aria-hidden="true"
            style={{
              left: ((origin.x + 94) * w) / 1000,
              top: ((origin.y + 52) * h) / 400,
            }}
          >
            {[0, 1].map((k) => (
              <i key={k} style={{ animationDelay: ms(BOOT + k * 260) }} />
            ))}
          </div>
        )}
        {phase === "live" &&
          w > 0 &&
          enabled.map((edge, index) => {
            const state = edgeState(edge, incident);
            if (state === "failed") return null;
            return (
              <span
                key={`pulse-${edge.source}${edge.destination}`}
                className={`edge-pulse ${state}`}
              >
                <WirePulse
                  route={edgeRoute(edge, w, h)}
                  duration={state === "pending" ? 1400 : 2800}
                  delay={index * 450}
                />
              </span>
            );
          })}
        {w > 0 && (
          <svg
            className="graph-lines"
            viewBox={`0 0 ${w} ${h}`}
            width={w}
            height={h}
            aria-hidden="true"
          >
            {enabled.map((edge) => {
              const { path } = edgeGeometry(edge, w, h);
              const state = edgeState(edge, incident);
              const id = `wire-${edge.source}${edge.destination}`;
              const start = nodeDelay(depthOf(edge.source)) + 240;
              const timing = {
                "--d": ms(start),
                "--wire": ms(WIRE + (edge.source === "A" ? 0 : 60)),
              } as React.CSSProperties;
              return (
                <g
                  key={`${edge.source}-${edge.destination}`}
                  className={`edge ${state}`}
                  style={timing}
                >
                  <mask
                    id={id}
                    maskUnits="userSpaceOnUse"
                    x={0}
                    y={0}
                    width={w}
                    height={h}
                  >
                    <path className="wire-reveal" d={path} pathLength={1} />
                  </mask>
                  <path className="wire" d={path} mask={`url(#${id})`} />
                  <path className="wire-head" d={path} pathLength={1} />
                </g>
              );
            })}
          </svg>
        )}
        {enabled.map((edge) => {
          const { labelX, labelY } = edgeGeometry(edge);
          const state = edgeState(edge, incident);
          return (
            <span
              key={`label-${edge.source}-${edge.destination}`}
              className={`edge-label ${state}`}
              style={
                {
                  left: `${labelX / 10}%`,
                  top: `${labelY / 4}%`,
                  "--d": ms(nodeDelay(depthOf(edge.source)) + 240 + WIRE * 0.6),
                } as React.CSSProperties
              }
              title={`${edge.kind} · weight ${edge.weight}% × sensitivity ${edge.sensitivity}%`}
            >
              {((edge.weight * edge.sensitivity) / 10_000).toFixed(2)}
            </span>
          );
        })}
        {MARKETS.map((market) => {
          const status = marketStatus(incident, market.id);
          const risk = riskNumber(incident?.risks[market.id]);
          const delay = nodeDelay(depthOf(market.id));
          return (
            <button
              key={market.id}
              aria-label={`Inspect Market ${market.id}`}
              aria-pressed={selected === market.id}
              className={`graph-node ${status.tone} ${selected === market.id ? "selected" : ""} ${market.id !== "A" && !edges.some((e) => e.enabled && e.destination === market.id) ? "independent" : ""}`}
              style={
                {
                  left: `${POS[market.id].x / 10}%`,
                  top: `${POS[market.id].y / 4}%`,
                  "--d": ms(delay),
                } as React.CSSProperties
              }
              onClick={() => onSelect(market.id)}
            >
              <div className="node-heading">
                <span className="market-token">{market.id}</span>
                <strong>{market.name}</strong>
                <span
                  className={`node-network ${market.chain.startsWith("Base") ? "base" : "unichain"}`}
                  title={market.chain}
                />
              </div>
              <span className="node-asset">{market.asset}</span>
              <div className="node-meta">
                <span>{status.label}</span>
                <code>
                  {phase === "armed" ? (
                    percent(incident?.risks[market.id]).replace(/\d/g, "0")
                  ) : (
                    <CountText
                      text={percent(incident?.risks[market.id])}
                      delay={phase === "powered" ? delay + 120 : 0}
                    />
                  )}
                </code>
              </div>
              <span className="node-bar" aria-hidden="true">
                <i style={{ width: `${risk * 100}%` }} />
              </span>
            </button>
          );
        })}
        <div className="independent-label">No registered exposure</div>
        <div className="plot-label">
          <span>DIRECTED DEPENDENCIES</span>
          <span>Weights × sensitivity</span>
        </div>
      </div>
    </div>
  );
}

export function MarketInspector({
  marketId,
  incident,
  edges,
}: {
  marketId: MarketId;
  incident?: SimIncident;
  edges: Edge[];
}) {
  const market = MARKETS.find((m) => m.id === marketId)!;
  const action = latest(incident, marketId);
  const status = marketStatus(incident, marketId);
  const parents = (incident?.edges ?? edges).filter(
    (e) => e.destination === marketId && e.enabled,
  );
  const confirmedParents = parents.filter((e) =>
    incident?.completed.includes(e.source),
  ).length;
  return (
    <aside className="inspector">
      <div className="inspector-label">
        Market details<span className="key-hint">{market.id}</span>
      </div>
      <h3>{market.name}</h3>
      <div className="inspector-subtitle">
        <span className="market-role">{market.role}</span>
        <Status tone={status.tone}>{status.label}</Status>
      </div>
      <div className="exposure-value">
        <span>Modelled exposure</span>
        <strong>{percent(incident?.risks[marketId])}</strong>
      </div>
      <div className="risk-track">
        <i
          style={{ width: `${riskNumber(incident?.risks[marketId]) * 100}%` }}
        />
      </div>
      <div className="selected-action">
        <span>Protective action</span>
        <strong>
          {action
            ? ACTIONS[action.type]
            : marketId === "A" && incident
              ? "Origin not restricted"
              : !parents.length && marketId !== "A"
                ? "No intervention required"
                : "Not assessed"}
        </strong>
        {action && (
          <code>
            Sequence {action.sequence} · {action.status}
          </code>
        )}
      </div>
      <dl className="detail-list">
        <div>
          <dt>Network</dt>
          <dd>
            <Chain name={market.chain} />
          </dd>
        </div>
        <div>
          <dt>Chain ID</dt>
          <dd>
            <code>{market.chain.startsWith("Base") ? "84532" : "1301"}</code>
          </dd>
        </div>
        <div>
          <dt>Dependency</dt>
          <dd>{parents.map((p) => p.kind).join(", ") || "None"}</dd>
        </div>
        <div>
          <dt>Upstream</dt>
          <dd>{parents.map((p) => p.source).join(", ") || "—"}</dd>
        </div>
        {parents.length > 0 && (
          <div>
            <dt>Upstream gate</dt>
            <dd>
              <code>
                {confirmedParents} / {parents.length}
              </code>
            </dd>
          </div>
        )}
      </dl>
      {action && (
        <div className="request-reference">
          <span>Action reference</span>
          <code title={action.id}>{action.id}</code>
        </div>
      )}
      <a
        className="subtle-link inspector-link"
        href="/PROTOCOL.md"
        target="_blank"
        rel="noreferrer"
      >
        View action policy
      </a>
    </aside>
  );
}

export function EventFeed({ incident }: { incident?: SimIncident }) {
  const [filter, setFilter] = useState("all");
  const events = [...(incident?.events ?? [])]
    .reverse()
    .filter(
      (e) =>
        filter === "all" ||
        (filter === "receipts"
          ? e.type.includes("Acknowledg")
          : e.tone === "danger" || e.type.includes("Expired")),
    );
  return (
    <section className="panel events-panel">
      <div className="panel-heading">
        <div className="section-title">
          <h2>Execution log</h2>
          <span className="count">{incident?.events.length ?? 0}</span>
        </div>
        <div className="select-wrap compact">
          <select
            aria-label="Filter execution events"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All events</option>
            <option value="receipts">Receipts</option>
            <option value="errors">Failures & timeouts</option>
          </select>
          <ChevronDown size={13} />
        </div>
      </div>
      <div className="log-columns">
        <span>Elapsed</span>
        <span>Event</span>
        <span>Market</span>
      </div>
      {!events.length ? (
        <div className="log-empty">
          <span className="log-empty-marker">—</span>
          <p>
            {incident ? "No events match this filter." : "No events recorded."}
          </p>
          <span>
            {incident
              ? "Choose another event type."
              : "Events appear here when a simulation starts."}
          </span>
        </div>
      ) : (
        <div className="event-list" aria-live="polite">
          {events.map((event) => (
            <details
              className={`event-entry ${event.tone}`}
              key={`${incident?.id}-${event.id}`}
              open={event.type === "IncidentContained"}
            >
              <summary>
                <time>
                  +{((event.at - incident!.startedAt) / 1000).toFixed(1)}s
                </time>
                <code>{event.type}</code>
                <span>{event.market}</span>
                <ChevronRight size={13} />
              </summary>
              <p>{event.detail}</p>
            </details>
          ))}
        </div>
      )}
      <div className="panel-footnote">
        {incident
          ? `${events.length} of ${incident.events.length} events · local simulation`
          : "Awaiting origin event"}
      </div>
    </section>
  );
}

export function ResponsePanel({
  incident,
  autorun,
  onToggle,
  onStep,
  onRetry,
}: {
  incident?: SimIncident;
  autorun: boolean;
  onToggle: () => void;
  onStep: () => void;
  onRetry: (market: MarketId) => void;
}) {
  const confirmed =
    incident?.actions.filter((a) => a.status === "confirmed").length ?? 0;
  const pending =
    incident?.actions.filter(
      (a) => a.status === "pending" || a.status === "awaiting acknowledgement",
    ).length ?? 0;
  const failures = incident
    ? MARKETS.filter((m) =>
        ["failed", "expired"].includes(latest(incident, m.id)?.status ?? ""),
      )
    : [];
  const complete = incident?.completed.filter((m) => m !== "A").length ?? 0;
  const total = incident ? incident.planned.length - 1 : 0;
  const terminal =
    !incident || ["contained", "expired"].includes(incident.status);
  return (
    <section className="panel flow-panel">
      <div className="panel-heading">
        <h2>Response status</h2>
        {incident ? (
          <Status
            tone={
              incident.status === "contained"
                ? "success"
                : incident.status === "active"
                  ? "warning"
                  : "danger"
            }
          >
            {incident.status}
          </Status>
        ) : (
          <Status>Idle</Status>
        )}
      </div>
      <div className="response-body">
        <div className="response-progress">
          <Donut
            size={84}
            thickness={10}
            total={Math.max(total, 1)}
            label={`${complete}/${total}`}
            ariaLabel={`${complete} of ${total} markets completed`}
            segments={[
              { label: "Completed", value: complete, tone: "success" },
              {
                label: "Awaiting verification",
                value: pending,
                tone: "warning",
              },
              {
                label: "Failed / timed out",
                value: failures.length,
                tone: "danger",
              },
            ]}
          />
          <div>
            <span>Markets completed</span>
            <strong>
              {complete}
              <span> / {total}</span>
            </strong>
          </div>
        </div>
        <dl className="response-counts">
          <div>
            <dt>Confirmed actions</dt>
            <dd>{confirmed}</dd>
          </div>
          <div>
            <dt>Awaiting verification</dt>
            <dd>{pending}</dd>
          </div>
          <div>
            <dt>Failed / timed out</dt>
            <dd className={failures.length ? "text-danger" : ""}>
              {failures.length}
            </dd>
          </div>
        </dl>
        {failures.length > 0 && (
          <div className="response-error">
            Downstream progression is blocked at{" "}
            {failures.map((m) => m.id).join(", ")}.
          </div>
        )}
        <div className="flow-controls">
          <button
            className="button small"
            disabled={terminal}
            onClick={onToggle}
          >
            {autorun ? <Pause size={13} /> : <Play size={13} />}{" "}
            {autorun ? "Pause playback" : "Auto playback"}
          </button>
          <button
            className="button small"
            disabled={terminal || autorun}
            onClick={onStep}
          >
            Next step
          </button>
        </div>
        {failures.map((m) => (
          <button
            className="button retry-button"
            key={m.id}
            disabled={incident?.status === "expired"}
            onClick={() => onRetry(m.id)}
          >
            <RotateCcw size={13} />
            Retry Market {m.id}
          </button>
        ))}
      </div>
      <div className="panel-footnote">
        Demo deadlines: 15s per action · 60s per incident
      </div>
    </section>
  );
}

export function MarketTable({
  incident,
  edges,
  selected,
  onSelect,
}: {
  incident?: SimIncident;
  edges: Edge[];
  selected: MarketId;
  onSelect: (market: MarketId) => void;
}) {
  const [query, setQuery] = useState(""),
    [chain, setChain] = useState("all");
  const markets = MARKETS.filter(
    (m) =>
      `${m.id} ${m.name} ${m.asset}`
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (chain === "all" || m.chain.startsWith(chain)),
  );
  return (
    <section className="panel markets-panel">
      <div className="panel-heading">
        <div className="section-title">
          <h2>Registered markets</h2>
          <span className="count">{MARKETS.length}</span>
        </div>
        <div className="table-tools">
          <label className="search-input">
            <Search size={14} />
            <input
              aria-label="Search markets"
              placeholder="Filter markets…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                aria-label="Clear market search"
                className="icon-button"
                onClick={() => setQuery("")}
              >
                <X size={12} />
              </button>
            )}
          </label>
          <div className="select-wrap compact">
            <select
              aria-label="Filter markets by network"
              value={chain}
              onChange={(e) => setChain(e.target.value)}
            >
              <option value="all">All networks</option>
              <option value="Base">Base Sepolia</option>
              <option value="Unichain">Unichain Sepolia</option>
            </select>
            <ChevronDown size={13} />
          </div>
        </div>
      </div>
      <div className="table-scroll">
        <table className="market-table">
          <thead>
            <tr>
              <th>Market</th>
              <th>Network</th>
              <th>Dependency</th>
              <th className="numeric">Risk score</th>
              <th>Selected action</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {markets.map((m) => {
              const action = latest(incident, m.id),
                state = marketStatus(incident, m.id),
                parents = (incident?.edges ?? edges).filter(
                  (e) => e.destination === m.id && e.enabled,
                );
              return (
                <tr
                  key={m.id}
                  className={selected === m.id ? "selected-row" : ""}
                >
                  <td>
                    <div className="market-cell">
                      <span className="market-token">{m.id}</span>
                      <span>
                        <strong>{m.name}</strong>
                        <code>{m.asset}</code>
                      </span>
                    </div>
                  </td>
                  <td>
                    <Chain name={m.chain} />
                  </td>
                  <td>
                    {parents.map((e) => e.kind).join(", ") ||
                      (m.id === "A" ? "Origin" : "None")}
                  </td>
                  <td className="numeric mono">
                    <span className="risk-cell">
                      {incident?.risks[m.id] !== undefined && (
                        <Meter
                          value={riskNumber(incident.risks[m.id]) * 100}
                          tone={m.id === "A" ? "origin" : "series"}
                        />
                      )}
                      {percent(incident?.risks[m.id])}
                    </span>
                  </td>
                  <td className="action-cell">
                    {action ? ACTIONS[action.type] : "—"}
                  </td>
                  <td>
                    <Status tone={state.tone}>{state.label}</Status>
                  </td>
                  <td>
                    <button
                      className="row-action"
                      aria-label={`View details for Market ${m.id}`}
                      onClick={() => onSelect(m.id)}
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!markets.length && (
          <div className="table-empty">No markets match “{query}”.</div>
        )}
      </div>
      <div className="panel-footnote">
        {markets.length} markets · 2 networks
        <span>Registry configuration · simulation</span>
      </div>
    </section>
  );
}

export function IncidentTable({
  incidents,
  selectedId,
  onInspect,
  onExport,
  onCreate,
}: {
  incidents: SimIncident[];
  selectedId?: string;
  onInspect: (id: string) => void;
  onExport: () => void;
  onCreate: () => void;
}) {
  const [filter, setFilter] = useState("all");
  const filtered = incidents.filter(
    (i) => filter === "all" || i.status === filter,
  );
  return (
    <section className="panel">
      <div className="panel-heading">
        <div className="section-title">
          <h2>Incident history</h2>
          <span className="count">{incidents.length}</span>
        </div>
        <div className="table-tools">
          <div className="select-wrap compact">
            <select
              aria-label="Filter incidents by status"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="contained">Contained</option>
              <option value="blocked">Blocked</option>
              <option value="expired">Expired</option>
            </select>
            <ChevronDown size={13} />
          </div>
          <button
            className="button small"
            disabled={!incidents.length}
            onClick={onExport}
          >
            <Download size={13} />
            Export history
          </button>
        </div>
      </div>
      {!incidents.length ? (
        <div className="empty-state">
          <h3>No incidents recorded</h3>
          <p>Simulation incidents are saved in this browser.</p>
          <button className="button" onClick={onCreate}>
            Start simulation
          </button>
        </div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Incident ID</th>
                <th>Origin</th>
                <th className="numeric">Severity</th>
                <th>Status</th>
                <th className="numeric">Confirmed</th>
                <th>Started</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((i) => (
                <tr
                  key={i.id}
                  className={selectedId === i.id ? "selected-row" : ""}
                >
                  <td>
                    <code>{i.id}</code>
                  </td>
                  <td>A / Base Sepolia</td>
                  <td className="numeric mono">{i.severity}%</td>
                  <td>
                    <Status
                      tone={
                        i.status === "contained"
                          ? "success"
                          : i.status === "active"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {i.status}
                    </Status>
                  </td>
                  <td className="numeric mono">
                    {i.actions.filter((a) => a.status === "confirmed").length}
                  </td>
                  <td className="mono">
                    {new Date(i.startedAt).toLocaleTimeString()}
                  </td>
                  <td>
                    <button
                      className="row-action"
                      onClick={() => onInspect(i.id)}
                    >
                      View trace
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && (
            <div className="table-empty">No {filter} incidents.</div>
          )}
        </div>
      )}
      <div className="panel-footnote">
        Local records · simulation IDs are not transaction hashes
      </div>
    </section>
  );
}
