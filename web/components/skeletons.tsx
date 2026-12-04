"use client";

import { HeroArt } from "@/components/hero-art";
import { POS } from "@/components/operations";
import { deployments } from "@/lib/live";
import { ACTIONS, MARKETS, type SimIncident } from "@/lib/simulation";

/**
 * Loading placeholders. Every skeleton reuses the real layout classes and
 * mirrors the data it stands in for (row counts, empty states, incident vs
 * idle), so content replaces it without the page shifting.
 */
export function Sk({
  w = "100%",
  h = 12,
  r = 4,
  className = "",
  style,
}: {
  w?: number | string;
  h?: number | string;
  r?: number | string;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <span
      className={`sk ${className}`}
      style={{ width: w, height: h, borderRadius: r, ...style }}
    />
  );
}

/** A box one text line tall, with a bar inside — keeps line boxes exact. */
function Line({
  w,
  lh,
  h = Math.round(lh * 0.62),
  mt = 0,
}: {
  w: number | string;
  lh: number;
  h?: number;
  mt?: number;
}) {
  return (
    <span className="sk-line" style={{ height: lh, marginTop: mt }}>
      <Sk w={w} h={h} />
    </span>
  );
}

/**
 * The real copy rendered invisibly with a placeholder behind each line box,
 * so bars wrap exactly as the text will at any width.
 */
function T({ children }: { children: React.ReactNode }) {
  return <span className="sk-text">{children}</span>;
}

const Ring = ({ size, thickness }: { size: number; thickness: number }) => (
  <span
    className="sk sk-donut"
    style={{ width: size, height: size, borderWidth: thickness }}
  />
);

function SkHeading({
  title = 130,
  count = true,
  tools = [] as number[],
  sub = false,
  fullFirstTool = false,
}: {
  title?: number;
  count?: boolean;
  tools?: number[];
  sub?: boolean;
  fullFirstTool?: boolean;
}) {
  return (
    <div className="panel-heading">
      <div>
        <div className="section-title">
          <Line w={title} lh={22} h={15} />
          {count && <Sk w={34} h={22} r={4} />}
        </div>
        {sub && <Line w="min(420px, 70vw)" lh={19.5} h={11} mt={3} />}
      </div>
      {tools.length > 0 && (
        <div className="table-tools">
          {tools.map((w, i) => (
            <Sk
              key={i}
              w={w}
              h={34}
              r={6}
              className={`sk-tool ${fullFirstTool && i === 0 ? "sk-tool-full" : ""}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SkTable({
  columns,
  rows,
  rowHeight,
  mobileRows,
  className = "",
}: {
  columns: number[];
  rows: number;
  rowHeight: number | number[];
  mobileRows?: number[];
  className?: string;
}) {
  return (
    <div className="table-scroll">
      <table className={`sk-table ${className}`}>
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i}>
                <Line w={Math.max(c * 0.5, 34)} lh={16.5} h={9} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, r) => (
            <tr
              key={r}
              style={
                {
                  "--h": `${Array.isArray(rowHeight) ? (rowHeight[r] ?? rowHeight.at(-1)) : rowHeight}px`,
                  "--mh": `${mobileRows ? (mobileRows[r] ?? mobileRows.at(-1)) : Array.isArray(rowHeight) ? (rowHeight[r] ?? rowHeight.at(-1)) : rowHeight}px`,
                } as React.CSSProperties
              }
            >
              {columns.map((c, i) => (
                <td key={i}>
                  <Sk w={c - ((r * 13 + i * 7) % 24)} h={13} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SkFootnote({
  left = 140,
  right = 170,
}: {
  left?: number;
  right?: number;
}) {
  return (
    <div className="panel-footnote">
      <Line w={left} lh={18} h={10} />
      {right > 0 && <Line w={right} lh={18} h={10} />}
    </div>
  );
}

/* ---------------------------------------------------------------- Overview */

function heroCopy(incident?: SimIncident) {
  if (!incident)
    return {
      kicker: "Standing by",
      title: "Network is calm",
      body: "No incidents in this browser. Launch a simulation to watch Cascadra propagate risk across chains and contain the cascade.",
    };
  const total = incident.planned.length - 1;
  const done = incident.completed.filter((m) => m !== "A").length;
  if (incident.status === "contained")
    return {
      kicker: "Contained",
      title: "Cascade contained",
      body: `All ${total} exposed markets were protected and their receipts verified.`,
    };
  if (incident.status === "active")
    return {
      kicker: "Live response",
      title: "Containing cascade",
      body: `${done} of ${total} downstream markets verified · 1 awaiting receipt.`,
    };
  if (incident.status === "blocked")
    return {
      kicker: "Attention needed",
      title: "Containment blocked",
      body: "Progress is halted at Market B. Retry from the response panel.",
    };
  return {
    kicker: "Expired",
    title: "Incident deadline passed",
    body: "Not every destination returned a receipt before the incident deadline.",
  };
}

function HeroSkeleton({ incident }: { incident?: SimIncident }) {
  const copy = heroCopy(incident);
  return (
    <section className="hero sk-hero" aria-hidden="true">
      <HeroArt />
      <div className="gauge">
        <span className="sk sk-ring" />
      </div>
      <div className="hero-copy">
        <span className="hero-kicker">
          <T>{copy.kicker}</T>
        </span>
        <h2>
          <T>{copy.title}</T>
        </h2>
        <p>
          <T>{copy.body}</T>
        </p>
        <div className="hero-chips">
          {incident ? (
            <>
              <Sk w={180} h={28} r={4} />
              <Sk w={110} h={28} r={4} />
              <Sk w={140} h={28} r={4} />
            </>
          ) : (
            <Sk w={206} h={38} r={6} />
          )}
        </div>
      </div>
      {incident && (
        <div className="hero-progress">
          <Line w={130} lh={18} h={11} />
          <Line w={44} lh={45} h={26} />
          <div className="hero-legend">
            {[0, 1, 2].map((i) => (
              <Line key={i} w={80} lh={18} h={9} />
            ))}
          </div>
          <span className="donut">
            <Ring size={88} thickness={10} />
          </span>
        </div>
      )}
    </section>
  );
}

function KpiSkeleton() {
  return (
    <section className="summary-strip" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="kpi">
          <div className="kpi-copy">
            <Line w={96} lh={18.75} h={11} />
            <Line w={26} lh={28.6} h={24} />
            <Line w={100} lh={18} h={10} mt={-1} />
          </div>
          {i === 0 || i === 3 ? (
            <Ring size={64} thickness={8} />
          ) : (
            <div className="mini-bars sk-bars" style={{ height: 44 }}>
              {[55, 80, 40, 65, 30].map((h, k) => (
                <span key={k} className="mini-bar-hit">
                  <Sk w="100%" h={`${h}%`} r="3px 3px 0 0" />
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

const TIERS = [
  ["0 – 24%", "Monitor", "Acknowledged · no vault change"],
  ["25 – 49%", "Tier 1 — Restrict", "Guardian Vault locks withdrawals"],
  [
    "50 – 74%",
    "Tier 1 + Tier 2",
    "Vault cap halved · Governance proposal queued",
  ],
  [
    "75 – 100%",
    "Emergency",
    "Vault drained to owner · Emergency proposal queued (1 h timelock)",
  ],
] as const;

function TiersSkeleton({ incident }: { incident?: SimIncident }) {
  return (
    <section className="panel tier-legend" aria-hidden="true">
      <SkHeading title={120} count={false} />
      <div
        className={`tier-spectrum sk-spectrum ${incident ? "marked" : ""}`}
      />
      <div className="tier-grid">
        {TIERS.map(([range, label, desc]) => (
          <div key={range} className="tier-row sk-tier">
            <span className="tier-range">
              <T>{range}</T>
            </span>
            <span className="tier-label">
              <T>{label}</T>
            </span>
            <span className="tier-desc">
              <T>{desc}</T>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function RiskSkeleton({ incident }: { incident?: SimIncident }) {
  return (
    <section className="panel risk-panel" aria-hidden="true">
      <div className="panel-heading">
        <div>
          <h2>
            <T>Propagated risk by market</T>
          </h2>
          <p>
            <T>
              {incident
                ? `Modelled exposure for ${incident.id}. Lines mark the 25 / 50 / 75% response thresholds.`
                : "Run a simulation to see modelled exposure per market."}
            </T>
          </p>
        </div>
      </div>
      <div className="risk-bars">
        <div className="risk-axis">
          <span />
          <div className="risk-axis-scale">
            <Sk w="100%" h={9} style={{ marginTop: 4 }} />
          </div>
          <span />
        </div>
        {MARKETS.map((m, i) => (
          <div key={m.id} className="risk-row">
            <span className="risk-name">
              <Sk w={22} h={22} r={5} />
              <Sk w={110} h={12} className="sk-hide-mobile" />
            </span>
            <div className="risk-plot sk-plot">
              <Sk
                w={`${[88, 70, 52, 30, 0, 28][i]}%`}
                h="100%"
                r="0 4px 4px 0"
              />
            </div>
            <span className="risk-value">
              <Line w={44} lh={19.5} h={12} />
              <Sk w={120} h={11} className="sk-hide-mobile" />
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function TopologySkeleton({
  footer = true,
  incident,
}: {
  footer?: boolean;
  incident?: SimIncident;
}) {
  return (
    <section className="panel map-panel" aria-hidden="true">
      {footer ? (
        <div className="panel-heading topology-heading">
          <div className="section-title">
            <Line w={150} lh={22} h={15} />
            <Sk w={60} h={22} />
          </div>
          <Sk w={240} h={34} r={6} className="sk-tool" />
        </div>
      ) : (
        <div className="panel-heading">
          <Line w={150} lh={22} h={15} />
          <Line w={230} lh={19.5} h={11} />
        </div>
      )}
      <div className="map-layout">
        <div className="graph-scroll">
          <div className="graph-stage">
            {MARKETS.map((m) => (
              <div
                key={m.id}
                className="graph-node sk-node"
                style={{
                  left: `${POS[m.id].x / 10}%`,
                  top: `${POS[m.id].y / 4}%`,
                }}
              >
                <div className="node-heading">
                  <Sk w={22} h={22} r={5} />
                  <Sk w="60%" h={12} />
                </div>
                <Sk w="70%" h={10} />
                <div className="node-meta">
                  <Sk w="40%" h={11} />
                  <Sk w="28%" h={11} />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="inspector sk-inspector">
          <div className="inspector-label">
            <Sk w={100} h={10} />
            <Sk w={24} h={24} r={6} />
          </div>
          <Line w={170} lh={30} h={22} mt={12} />
          <div className="inspector-subtitle">
            <Sk w={130} h={12} />
            <Sk w={80} h={24} />
          </div>
          <div className="exposure-value">
            <Sk w={110} h={11} />
            <Line w={96} lh={48} h={32} />
          </div>
          <Sk w="100%" h={6} style={{ marginTop: 8 }} />
          <div className="selected-action">
            <Line w={100} lh={17} h={10} />
            <Line w={170} lh={21.75} h={14} />
            {incident && <Line w={140} lh={18} h={10} />}
          </div>
          <div className="detail-list">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i}>
                <Line w={80} lh={19.5} h={12} />
                <Line w={60} lh={19.5} h={12} />
              </div>
            ))}
          </div>
          {incident && (
            <div className="request-reference">
              <Line w={100} lh={17} h={10} />
              <Line w={160} lh={17} h={10} />
            </div>
          )}
          <span className="sk-inspector-link">
            <Line w={110} lh={19.5} h={12} />
          </span>
        </div>
      </div>
      {footer && (
        <div className="map-footer">
          <div className="graph-legend">
            {[96, 118, 118, 92].map((w, i) => (
              <Line key={i} w={w} lh={18} h={10} />
            ))}
          </div>
          <Line w={150} lh={18} h={10} />
        </div>
      )}
    </section>
  );
}

function MarketsSkeleton({ incident }: { incident?: SimIncident }) {
  // Long action names wrap to two lines on desktop, making those rows taller.
  const desktop = MARKETS.map((m) => {
    const action = incident?.actions.filter((a) => a.market === m.id).at(-1);
    return action && ACTIONS[action.type].length > 22 ? 78 : 66;
  });
  return (
    <section className="panel markets-panel" aria-hidden="true">
      <SkHeading title={150} tools={[192, 160]} fullFirstTool />
      <SkTable
        className="sk-markets"
        columns={[170, 80, 90, 90, 150, 90, 64]}
        rows={6}
        rowHeight={desktop}
        mobileRows={[82, 102, 102, 85, 85, 102]}
      />
      <SkFootnote />
    </section>
  );
}

function LogSkeleton({ incident }: { incident?: SimIncident }) {
  const rows = incident ? incident.events.length : 0;
  return (
    <section className="panel events-panel" aria-hidden="true">
      <SkHeading title={120} tools={[170]} />
      <div className="log-columns">
        <Line w={50} lh={16.5} h={9} />
        <Line w={44} lh={16.5} h={9} />
        <Line w={44} lh={16.5} h={9} />
      </div>
      {rows ? (
        <div className="event-list">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="event-entry sk-event">
              <div className="sk-event-row">
                <Sk w={40} h={11} />
                <Sk w={`${55 - ((i * 11) % 25)}%`} h={12} />
                <Sk w={22} h={22} r={5} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="log-empty">
          <Sk w={40} h={40} r={6} style={{ marginBottom: 8 }} />
          <Line w={150} lh={21} h={13} />
          <Line w={230} lh={19.5} h={11} mt={4} />
        </div>
      )}
      <SkFootnote left={160} right={0} />
    </section>
  );
}

function ResponseSkeleton() {
  return (
    <section className="panel flow-panel" aria-hidden="true">
      <div className="panel-heading">
        <Line w={130} lh={22} h={15} />
        <Sk w={70} h={24} />
      </div>
      <div className="response-body">
        <div className="response-progress">
          <Ring size={84} thickness={10} />
          <div>
            <Line w={120} lh={19.5} h={12} />
            <Line w={56} lh={45} h={28} />
          </div>
        </div>
        <div className="response-counts">
          {[0, 1, 2].map((i) => (
            <div key={i}>
              <Line w="70%" lh={29} h={10} />
              <Line w={22} lh={30} h={20} />
            </div>
          ))}
        </div>
        <div className="flow-controls">
          <Sk w="100%" h={32} r={6} />
          <Sk w="100%" h={32} r={6} />
        </div>
      </div>
      <SkFootnote left={230} right={0} />
    </section>
  );
}

function OverviewSkeleton({ incident }: { incident?: SimIncident }) {
  return (
    <>
      <HeroSkeleton incident={incident} />
      <KpiSkeleton />
      <TiersSkeleton incident={incident} />
      <RiskSkeleton incident={incident} />
      <TopologySkeleton incident={incident} />
      <MarketsSkeleton incident={incident} />
      <div className="execution-layout">
        <LogSkeleton incident={incident} />
        <ResponseSkeleton />
      </div>
    </>
  );
}

/* ---------------------------------------------------------- Other views */

function DependenciesSkeleton() {
  return (
    <>
      <section className="panel" aria-hidden="true">
        <SkHeading title={160} tools={[140]} />
        <SkTable
          columns={[60, 60, 110, 80, 80, 80, 40]}
          rows={4}
          rowHeight={62}
        />
        <SkFootnote left={320} right={0} />
      </section>
      <TopologySkeleton footer={false} />
    </>
  );
}

function IncidentsSkeleton({
  incident,
  count,
}: {
  incident?: SimIncident;
  count: number;
}) {
  return (
    <>
      <section className="panel" aria-hidden="true">
        <SkHeading title={140} tools={[150, 150]} />
        {count ? (
          <SkTable
            columns={[130, 100, 60, 90, 60, 80, 80]}
            rows={count}
            rowHeight={56}
          />
        ) : (
          <div className="empty-state">
            <h3>
              <T>No incidents recorded</T>
            </h3>
            <p>
              <T>Simulation incidents are saved in this browser.</T>
            </p>
            <Sk w={140} h={36} r={6} style={{ marginTop: 10 }} />
          </div>
        )}
        <SkFootnote left={300} right={0} />
      </section>
      <LogSkeleton incident={incident} />
    </>
  );
}

function EvaluationSkeleton() {
  return (
    <>
      <section className="panel evaluation-intro" aria-hidden="true">
        <div>
          <p className="eyebrow">
            <T>MODEL EVALUATION</T>
          </p>
          <h2>
            <T>Response policy comparison</T>
          </h2>
          <p className="muted">
            <T>
              All three strategies use the same graph and origin severity.
              Values below are calculated model outputs, not measured testnet
              performance.
            </T>
          </p>
        </div>
        <div className="evaluation-slider">
          <Line w="60%" lh={19.5} h={12} />
          <Sk w="100%" h={6} style={{ margin: "14px 0 10px" }} />
        </div>
      </section>
      <section className="panel" aria-hidden="true">
        <div className="panel-heading">
          <div>
            <h2>
              <T>Intervention comparison</T>
            </h2>
            <p>
              <T>
                Whole-network comparison, including origin A. Exposure
                criterion: modelled risk ≥ 25%.
              </T>
            </p>
          </div>
          <Sk w={140} h={30} r={6} />
        </div>
        <SkTable
          columns={[130, 90, 90, 80, 80, 100]}
          rows={3}
          rowHeight={49}
          mobileRows={[47, 47, 72]}
        />
      </section>
      <div className="two-columns" aria-hidden="true">
        <section className="panel padded">
          <h3>
            <T>Declared assumptions</T>
          </h3>
          <p>
            <T>
              Configured thresholds are 25%, 50% and 75%. Illustrative action
              effectiveness: borrowing and deposit limits 35%, collateral limits
              65%, affected-operation limits 60%, emergency pause 90%.
            </T>
          </p>
          <p>
            <T>
              Cascadra does not protect the origin market locally; its residual
              origin exposure remains in coverage and reduction denominators.
              Risk uses fixed-point aggregation. Cyclic ancestor edges are
              omitted and discovery is bounded to three hops. These coefficients
              are demonstration inputs and require calibration.
            </T>
          </p>
        </section>
        <section className="panel padded">
          <h3>
            <T>On-chain measurements</T>
          </h3>
          {[
            "Median / p95 containment latency",
            "Reactive execution cost",
            "Destination callback cost",
          ].map((label) => (
            <div key={label} className="measurement-row">
              <span>
                <T>{label}</T>
              </span>
              <span className="badge sk-badge">
                <T>To measure</T>
              </span>
            </div>
          ))}
          <p>
            <T>
              Collect repeated full-loop testnet trials and transaction receipts
              before publishing performance claims.
            </T>
          </p>
        </section>
      </div>
    </>
  );
}

function NetworkSkeleton() {
  const configured = !!deployments.reactive.address;
  const contracts = 2 + Object.keys(deployments.markets).length * 2;
  return (
    <>
      <section className="panel network-intro" aria-hidden="true">
        <Sk w={64} h={64} r={6} />
        <div>
          <p className="eyebrow">
            <T>TESTNET CONFIGURATION</T>
          </p>
          <h2>
            <T>
              {configured ? "Deployment evidence" : "No deployments configured"}
            </T>
          </h2>
          <p className="muted">
            <T>
              {configured
                ? "Read contract code, native funding, provider debt and Reactive logs directly from configured RPC endpoints."
                : "Add contract addresses to the deployment manifest to read testnet state."}
            </T>
          </p>
          <div className="button-row">
            <Sk w={180} h={36} r={6} />
            <Sk w={160} h={36} r={6} />
          </div>
        </div>
      </section>
      <section className="panel" aria-hidden="true">
        <SkHeading title={90} count={false} />
        <SkTable
          columns={[130, 70, 150, 70, 100]}
          rows={3}
          rowHeight={53}
          mobileRows={[68]}
        />
      </section>
      <section className="panel" aria-hidden="true">
        <div className="panel-heading">
          <div>
            <h2>
              <T>Contracts</T>
            </h2>
            <p>
              <T>
                Native balance and service-provider debt are read separately.
              </T>
            </p>
          </div>
          <Sk w={110} h={26} r={4} />
        </div>
        <SkTable
          columns={[150, 120, 220, 100]}
          rows={contracts}
          rowHeight={53}
          mobileRows={[68]}
        />
      </section>
      <section className="panel padded" aria-hidden="true">
        <h3>
          <T>Submit an owner-authorised risk event</T>
        </h3>
        <p>
          <T>
            This sends a real transaction on Base Sepolia and requires its
            native testnet token. Market A only accepts events from its owner.
            Subsequent orchestration runs through Reactive Network.
          </T>
        </p>
        <Sk w={240} h={36} r={6} style={{ marginTop: 16 }} />
      </section>
    </>
  );
}

/* Account pages: same classes as the real views, text kept invisible. */
function AccountTitle({ title, count }: { title: string; count?: boolean }) {
  return (
    <div className="section-title">
      <h2>
        <T>{title}</T>
      </h2>
      {count && <Sk w={96} h={22} r={6} />}
    </div>
  );
}

function WalletSkeleton() {
  return (
    <div className="account-stack" aria-hidden="true">
      <section className="panel account-card">
        <div className="account-identity">
          <Sk w={56} h={56} r={8} />
          <div>
            <Line w={190} lh={18} />
            <Line w={320} lh={20} />
          </div>
        </div>
        <div className="account-actions">
          <Sk w={132} h={36} r={6} />
          <Sk w={150} h={36} r={6} />
          <Sk w={118} h={36} r={6} />
        </div>
      </section>
      <section className="panel">
        <AccountTitle title="Networks" count />
        <div className="network-rows">
          {[0, 1].map((i) => (
            <div className="network-row" key={i}>
              <Sk w={10} h={10} r={3} />
              <div className="network-name">
                <Line w={120} lh={20} />
                <Line w={90} lh={16} />
              </div>
              <Sk w={90} h={14} />
              <Sk w={64} h={i ? 36 : 22} r={6} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function ProfileSkeleton({ count }: { count: number }) {
  const rows = Math.min(count, 5);
  return (
    <div className="account-stack" aria-hidden="true">
      <section className="panel account-card">
        <div className="account-identity">
          <Sk w={72} h={72} r={8} />
          <div className="profile-name">
            <Line w={160} lh={30} h={20} />
            <Line w={320} lh={20} />
            <Line w={200} lh={18} />
          </div>
        </div>
      </section>
      <section className="stat-grid">
        {["Incidents simulated", "Contained", "Open", "Last activity"].map(
          (label) => (
            <div className="panel stat" key={label}>
              <span>
                <T>{label}</T>
              </span>
              <Line w={56} lh={30} h={20} />
            </div>
          ),
        )}
      </section>
      <section className="panel">
        <AccountTitle title="Recent activity" count />
        {rows ? (
          <ul className="activity-list">
            {Array.from({ length: rows }, (_, i) => (
              <li key={i}>
                <button tabIndex={-1}>
                  <Sk w={70} h={12} />
                  <Sk w={140} h={12} />
                  <Sk w={74} h={22} r={4} />
                  <Sk w={120} h={12} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="account-empty">
            <T>No simulations yet. Run one from the Overview to see it here.</T>
          </p>
        )}
      </section>
    </div>
  );
}

function SettingRowSk({
  title,
  text,
  control,
}: {
  title: string;
  text: string;
  control: React.ReactNode;
}) {
  return (
    <div className="setting-row">
      <div>
        <strong>
          <T>{title}</T>
        </strong>
        <span>
          <T>{text}</T>
        </span>
      </div>
      {control}
    </div>
  );
}

function SettingsSkeleton({ count }: { count: number }) {
  return (
    <div className="account-stack" aria-hidden="true">
      <section className="panel settings-section">
        <AccountTitle title="Appearance" />
        <SettingRowSk
          title="Theme"
          text="Follow your system, or pick light or dark."
          control={<Sk w={300} h={38} r={8} className="sk-modes" />}
        />
        <SettingRowSk
          title="Accent colour"
          text="Used for highlights, charts and selection."
          control={<Sk w={230} h={30} r={6} />}
        />
      </section>
      <section className="panel settings-section">
        <AccountTitle title="Interface" />
        <SettingRowSk
          title="Collapsed sidebar"
          text="Show the navigation as a compact icon rail on wide screens."
          control={<Sk w={42} h={24} r={999} />}
        />
        <SettingRowSk
          title="Reduce motion"
          text="Turn off loading, chart and scroll animations."
          control={<Sk w={42} h={24} r={999} />}
        />
      </section>
      <section className="panel settings-section">
        <AccountTitle title="Keyboard shortcuts" />
        <dl className="shortcut-list">
          {[
            "Search",
            "Collapse or expand the sidebar",
            "Close a dialog",
          ].map((t) => (
            <div key={t}>
              <dt>
                <T>{t}</T>
              </dt>
              <dd>
                <Sk w={70} h={20} r={4} />
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="panel settings-section">
        <AccountTitle title="Data" />
        <SettingRowSk
          title="Simulation history"
          text={`${count} ${count === 1 ? "incident" : "incidents"} stored in this browser only.`}
          control={<Sk w={130} h={36} r={6} />}
        />
      </section>
    </div>
  );
}

export function ViewSkeleton({
  view,
  incident,
  incidentCount,
}: {
  view: string;
  incident?: SimIncident;
  incidentCount: number;
}) {
  return (
    <div className="view-skeleton" role="status" aria-label="Loading content">
      {view === "Overview" ? (
        <OverviewSkeleton incident={incident} />
      ) : view === "Dependencies" ? (
        <DependenciesSkeleton />
      ) : view === "Incidents" ? (
        <IncidentsSkeleton incident={incident} count={incidentCount} />
      ) : view === "Evaluation" ? (
        <EvaluationSkeleton />
      ) : view === "Wallet" ? (
        <WalletSkeleton />
      ) : view === "Profile" ? (
        <ProfileSkeleton count={incidentCount} />
      ) : view === "Settings" ? (
        <SettingsSkeleton count={incidentCount} />
      ) : (
        <NetworkSkeleton />
      )}
    </div>
  );
}
