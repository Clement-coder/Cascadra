"use client";

import { useState } from "react";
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

const POS: Record<MarketId, { x: number; y: number }> = {
  A: { x: 28, y: 62 },
  B: { x: 278, y: 62 },
  C: { x: 528, y: 62 },
  F: { x: 778, y: 62 },
  D: { x: 278, y: 238 },
  E: { x: 628, y: 238 },
};

export function DependencyMap({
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
  return (
    <div className="graph-scroll">
      <div className="graph-stage">
        <svg
          className="graph-lines"
          viewBox="0 0 1000 400"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <marker
              id="dependency-end"
              viewBox="0 0 8 8"
              refX="7"
              refY="4"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <path d="M0 0 8 4 0 8" fill="none" stroke="context-stroke" />
            </marker>
          </defs>
          {edges
            .filter((edge) => edge.enabled)
            .map((edge) => {
              const s = POS[edge.source],
                d = POS[edge.destination];
              const verified =
                incident?.completed.includes(edge.source) &&
                incident?.completed.includes(edge.destination);
              const action = latest(incident, edge.destination);
              const failed =
                action?.status === "failed" || action?.status === "expired";
              const pending =
                action?.status === "pending" ||
                action?.status === "awaiting acknowledgement";
              const horizontal = s.y === d.y;
              const path = horizontal
                ? `M ${s.x + 188} ${s.y + 52} H ${d.x - 8}`
                : `M ${s.x + 94} ${s.y + 104} V ${d.y + 44} Q ${s.x + 94} ${d.y + 52} ${s.x + 102} ${d.y + 52} H ${d.x - 8}`;
              const labelX = horizontal ? (s.x + 188 + d.x) / 2 : s.x + 94;
              const labelY = horizontal ? s.y + 24 : d.y + 14;
              return (
                <g
                  key={`${edge.source}-${edge.destination}`}
                  className={`edge ${verified ? "confirmed" : failed ? "failed" : pending ? "pending" : ""}`}
                >
                  <path d={path} markerEnd="url(#dependency-end)" />
                  <rect
                    x={labelX - 24}
                    y={labelY - 13}
                    width="48"
                    height="22"
                    rx="3"
                  />
                  <text x={labelX} y={labelY + 2} textAnchor="middle">
                    {((edge.weight * edge.sensitivity) / 10_000).toFixed(2)}
                  </text>
                </g>
              );
            })}
        </svg>
        {MARKETS.map((market) => {
          const status = marketStatus(incident, market.id);
          return (
            <button
              key={market.id}
              aria-label={`Inspect Market ${market.id}`}
              aria-pressed={selected === market.id}
              className={`graph-node ${status.tone} ${selected === market.id ? "selected" : ""} ${market.id !== "A" && !edges.some((e) => e.enabled && e.destination === market.id) ? "independent" : ""}`}
              style={{
                left: `${POS[market.id].x / 10}%`,
                top: `${POS[market.id].y / 4}%`,
              }}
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
                <code>{percent(incident?.risks[market.id])}</code>
              </div>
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
          <span>Markets completed</span>
          <strong>
            {complete}
            <span> / {total}</span>
          </strong>
        </div>
        <div className="response-track">
          <i style={{ width: `${total ? (complete / total) * 100 : 0}%` }} />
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
                    {percent(incident?.risks[m.id])}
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
