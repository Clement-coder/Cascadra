"use client";

import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Check,
  ChevronDown,
  CircleHelp,
  Download,
  ExternalLink,
  FlaskConical,
  GitBranch,
  LayoutDashboard,
  Menu,
  Network,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  TriangleAlert,
  Wallet,
  Waves,
  X,
} from "lucide-react";
import {
  useConnect,
  useConnection,
  useConnectors,
  useDisconnect,
  useSwitchChain,
  useWriteContract,
} from "wagmi";
import { parseUnits } from "viem";
import {
  DependencyMap,
  MarketInspector,
  EventFeed,
  ResponsePanel,
  MarketTable,
  IncidentTable,
  Status,
} from "@/components/operations";
import {
  DEFAULT_EDGES,
  MARKETS,
  evaluate,
  retryAction,
  startIncident,
  stepIncident,
  type Edge,
  type MarketId,
  type SimIncident,
} from "@/lib/simulation";
import { deployments, explorer, readLiveSnapshot } from "@/lib/live";
import { cascadraMarketAbi } from "@/lib/abi";

type View =
  "Overview" | "Dependencies" | "Incidents" | "Evaluation" | "Network setup";
const NAV = [
  { title: "Overview", icon: LayoutDashboard },
  { title: "Dependencies", icon: GitBranch },
  { title: "Incidents", icon: Activity },
  { title: "Evaluation", icon: FlaskConical },
  { title: "Network setup", icon: Settings2 },
] as const;
function Logo() {
  return (
    <svg viewBox="0 0 32 36" fill="none" aria-hidden="true">
      <path d="M4 3h24v7H11v6H4V3Z" fill="currentColor" />
      <path d="M11 13h17v7H18v6h-7V13Z" fill="currentColor" opacity=".7" />
      <path d="M18 23h10v10H18V23Z" fill="currentColor" opacity=".4" />
    </svg>
  );
}
function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
function saveJson(value: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function validIncident(value: unknown): value is SimIncident {
  if (!value || typeof value !== "object") return false;
  const i = value as SimIncident;
  return (
    typeof i.id === "string" &&
    Number.isFinite(i.startedAt) &&
    Number.isFinite(i.severity) &&
    ["active", "contained", "blocked", "expired"].includes(i.status) &&
    Array.isArray(i.actions) &&
    i.actions.every(
      (a) =>
        a &&
        typeof a.id === "string" &&
        MARKETS.some((m) => m.id === a.market) &&
        Number.isInteger(a.type) &&
        a.type >= 0 &&
        a.type <= 5,
    ) &&
    Array.isArray(i.events) &&
    Array.isArray(i.completed) &&
    Array.isArray(i.planned) &&
    Array.isArray(i.edges) &&
    !!i.risks &&
    !!i.depths
  );
}

function WalletButton() {
  const connection = useConnection(),
    connect = useConnect(),
    disconnect = useDisconnect(),
    connectors = useConnectors();
  const [error, setError] = useState("");
  const handle = async () => {
    setError("");
    if (connection.isConnected) {
      disconnect.mutate({});
      return;
    }
    if (!connectors[0]) {
      setError(
        "Install a browser wallet to connect. Simulation works without a wallet.",
      );
      return;
    }
    try {
      await connect.mutateAsync({ connector: connectors[0] });
    } catch {
      setError(
        "Wallet connection was not completed. Check that your browser wallet is installed and unlocked.",
      );
    }
  };
  return (
    <div className="wallet-wrap">
      <button
        className="button wallet"
        onClick={handle}
        disabled={connect.isPending}
      >
        <Wallet size={16} />
        {connection.address
          ? `${connection.address.slice(0, 6)}…${connection.address.slice(-4)}`
          : connect.isPending
            ? "Connecting…"
            : "Connect wallet"}
      </button>
      {error && (
        <div className="wallet-error" role="alert">
          <span>{error}</span>
          <button
            className="icon-button"
            aria-label="Dismiss wallet message"
            onClick={() => setError("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

function SimulationDialog({
  dialog,
  onRun,
}: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  onRun: (severity: number, failure: SimIncident["failure"]) => void;
}) {
  const [severity, setSeverity] = useState(90),
    [failure, setFailure] = useState<SimIncident["failure"]>("none");
  return (
    <dialog ref={dialog} className="simulation-dialog">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onRun(severity, failure);
          dialog.current?.close();
        }}
      >
        <div className="dialog-top">
          <span className="icon-tile">
            <Waves size={22} />
          </span>
          <button
            type="button"
            className="icon-button"
            aria-label="Close simulation"
            onClick={() => dialog.current?.close()}
          >
            <X size={20} />
          </button>
        </div>
        <p className="eyebrow">NEW SIMULATION</p>
        <h2>Simulate an incident</h2>
        <p className="muted">Configure an origin event at Market A.</p>
        <label className="range-label" htmlFor="severity">
          Origin severity <strong>{severity}%</strong>
        </label>
        <input
          id="severity"
          type="range"
          min="1"
          max="100"
          value={severity}
          onChange={(e) => setSeverity(Number(e.target.value))}
        />
        <div className="range-captions">
          <span>Low exposure</span>
          <span>Critical exposure</span>
        </div>
        <label htmlFor="failure-mode">Execution scenario</label>
        <div className="select-wrap">
          <select
            id="failure-mode"
            value={failure}
            onChange={(e) =>
              setFailure(e.target.value as SimIncident["failure"])
            }
          >
            <option value="none">Successful execution</option>
            <option value="revert">Market B application reverts</option>
            <option value="funding">
              Market B receiver cannot fund callback
            </option>
            <option value="missing ack">
              Market B acknowledgement never arrives
            </option>
          </select>
          <ChevronDown size={16} />
        </div>
        <div className="notice">
          <FlaskConical size={18} />
          <span>
            This runs locally in your browser. No funds, wallet signatures or
            blockchain transactions are involved. Demo deadlines are
            accelerated.
          </span>
        </div>
        <button className="button primary full" type="submit">
          <Play size={16} />
          Run simulation
        </button>
      </form>
    </dialog>
  );
}

function Evaluation({
  edges,
  initialSeverity,
}: {
  edges: Edge[];
  initialSeverity: number;
}) {
  const [severity, setSeverity] = useState(initialSeverity),
    rows = evaluate(severity, edges);
  const format = (n: number | null) =>
    n === null ? "N/A" : `${(n * 100).toFixed(1)}%`;
  return (
    <>
      <section className="panel evaluation-intro">
        <div>
          <p className="eyebrow">MODEL EVALUATION</p>
          <h2>Response policy comparison</h2>
          <p className="muted">
            All three strategies use the same graph and origin severity. Values
            below are calculated model outputs, not measured testnet
            performance.
          </p>
        </div>
        <div className="evaluation-slider">
          <label htmlFor="evaluation-severity">
            Origin severity <strong>{severity}%</strong>
          </label>
          <input
            id="evaluation-severity"
            type="range"
            min="1"
            max="100"
            value={severity}
            onChange={(e) => setSeverity(Number(e.target.value))}
          />
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Intervention comparison</h2>
            <p>
              Whole-network comparison, including origin A. Exposure criterion:
              modelled risk ≥ 25%.
            </p>
          </div>
          <button
            className="button small"
            onClick={() =>
              saveJson(
                {
                  source: "local deterministic model",
                  severity,
                  edges,
                  results: rows,
                  assumptions: {
                    effectiveness: [0, 0.35, 0.65, 0.35, 0.6, 0.9],
                    productionValidated: false,
                    latency: null,
                    executionCost: null,
                  },
                },
                "cascadra-evaluation.json",
              )
            }
          >
            <Download size={15} />
            Export results
          </button>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Strategy</th>
                <th>Interventions</th>
                <th>Risk coverage</th>
                <th>Unnecessary</th>
                <th>Efficiency</th>
                <th>Modelled reduction</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.strategy}
                  className={row.strategy === "Cascadra" ? "highlight-row" : ""}
                >
                  <td>
                    <strong>{row.strategy}</strong>
                    {row.strategy === "Cascadra" && (
                      <Badge>Current policy</Badge>
                    )}
                  </td>
                  <td>{row.interventions} markets</td>
                  <td>{format(row.coverage)}</td>
                  <td>{row.unnecessary}</td>
                  <td>{format(row.efficiency)}</td>
                  <td>{format(row.weightedReduction)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="two-columns">
        <section className="panel padded">
          <h3>Declared assumptions</h3>
          <p>
            Configured thresholds are 25%, 50% and 75%. Illustrative action
            effectiveness: borrowing and deposit limits 35%, collateral limits
            65%, affected-operation limits 60%, emergency pause 90%.
          </p>
          <p>
            Cascadra does not protect the origin market locally; its residual
            origin exposure remains in coverage and reduction denominators. Risk
            uses fixed-point aggregation. Cyclic ancestor edges are omitted and
            discovery is bounded to three hops. These coefficients are
            demonstration inputs and require calibration.
          </p>
        </section>
        <section className="panel padded">
          <h3>On-chain measurements</h3>
          <div className="measurement-row">
            <span>Median / p95 containment latency</span>
            <Badge>To measure</Badge>
          </div>
          <div className="measurement-row">
            <span>Reactive execution cost</span>
            <Badge>To measure</Badge>
          </div>
          <div className="measurement-row">
            <span>Destination callback cost</span>
            <Badge>To measure</Badge>
          </div>
          <p>
            Collect repeated full-loop testnet trials and transaction receipts
            before publishing performance claims.
          </p>
        </section>
      </div>
    </>
  );
}

function LiveNetwork() {
  const [snapshot, setSnapshot] =
      useState<Awaited<ReturnType<typeof readLiveSnapshot>>>(),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [tx, setTx] = useState("");
  const connection = useConnection(),
    write = useWriteContract(),
    switchChain = useSwitchChain();
  const configured = !!deployments.reactive.address;
  async function refresh() {
    setLoading(true);
    setError("");
    try {
      setSnapshot(await readLiveSnapshot());
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Unable to read testnet state.",
      );
    } finally {
      setLoading(false);
    }
  }
  async function trigger() {
    setError("");
    try {
      if (!connection.address || !deployments.markets.ADAPTER.address)
        throw new Error(
          "Connect the owner wallet and configure the RiskAdapter address first.",
        );
      if (connection.chainId !== 84532)
        await switchChain.mutateAsync({ chainId: 84532 });
      const hash = await write.mutateAsync({
        chainId: 84532,
        address: deployments.markets.ADAPTER.address,
        abi: [
          {
            type: "function" as const,
            name: "reportRisk",
            stateMutability: "nonpayable" as const,
            inputs: [{ name: "score", type: "uint256" }],
            outputs: [],
          },
        ],
        functionName: "reportRisk",
        args: [parseUnits("0.9", 18)],
      });
      setTx(hash);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "The risk transaction was not submitted.",
      );
    }
  }
  const statusNames = [
    "None",
    "Active",
    "Contained",
    "Blocked",
    "Expired",
    "Cancelled",
  ];
  return (
    <>
      <section className="panel network-intro">
        <span className="network-orbit">
          <Network size={30} />
        </span>
        <div>
          <p className="eyebrow">TESTNET CONFIGURATION</p>
          <h2>
            {configured ? "Deployment evidence" : "No deployments configured"}
          </h2>
          <p className="muted">
            {configured
              ? "Read contract code, native funding, provider debt and Reactive logs directly from configured RPC endpoints."
              : "Add contract addresses to the deployment manifest to read testnet state."}
          </p>
          <div className="button-row">
            <button
              className="button"
              onClick={refresh}
              disabled={!configured || loading}
            >
              <RotateCcw size={15} className={loading ? "spin" : ""} />
              {loading ? "Reading testnets…" : "Refresh live evidence"}
            </button>
            <a
              className="button"
              href="/deployment-guide.md"
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={15} />
              Deployment guide
            </a>
          </div>
        </div>
      </section>
      {error && (
        <div className="alert" role="alert">
          <TriangleAlert size={17} />
          <span>{error}</span>
        </div>
      )}
      <section className="panel">
        <div className="panel-heading">
          <h2>Networks</h2>
          <span className="muted-label">Testnet configuration</span>
        </div>
        <div className="table-scroll">
          <table className="network-table">
            <thead>
              <tr>
                <th>Network</th>
                <th>Chain ID</th>
                <th>Role</th>
                <th>Native token</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {[
                {
                  name: "Base Sepolia",
                  id: 84532,
                  role: "Origin / destination",
                  unit: "ETH",
                },
                {
                  name: "Unichain Sepolia",
                  id: 1301,
                  role: "Destination / receipts",
                  unit: "ETH",
                },
                {
                  name: "Reactive Lasna",
                  id: 5318007,
                  role: "Orchestration",
                  unit: "REACT",
                },
              ].map((chain) => (
                <tr key={chain.id}>
                  <td>{chain.name}</td>
                  <td>
                    <code>{chain.id}</code>
                  </td>
                  <td>{chain.role}</td>
                  <td>{chain.unit}</td>
                  <td>
                    <Badge
                      tone={
                        snapshot?.contracts.some(
                          (c) => c.chainId === chain.id && c.hasCode,
                        )
                          ? "success"
                          : "neutral"
                      }
                    >
                      {snapshot?.contracts.some(
                        (c) => c.chainId === chain.id && c.hasCode,
                      )
                        ? "Bytecode found"
                        : "Not checked"}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Contracts</h2>
            <p>Native balance and service-provider debt are read separately.</p>
          </div>
          <Badge>{snapshot?.contracts.length ?? 0} configured</Badge>
        </div>
        {snapshot ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Contract</th>
                  <th>Address</th>
                  <th>Native balance</th>
                  <th>Provider debt</th>
                  <th>Provider reserves</th>
                  <th>Bytecode</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.contracts.map((c) => (
                  <tr key={`${c.chainId}-${c.address}`}>
                    <td>{c.name}</td>
                    <td>
                      <a
                        href={`${explorer(c.chainId)}/address/${c.address}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <code>
                          {c.address.slice(0, 8)}…{c.address.slice(-6)}
                        </code>
                      </a>
                    </td>
                    <td>{Number(c.balance).toFixed(6)}</td>
                    <td>{c.debt === null ? "N/A" : c.debt}</td>
                    <td>{c.reserves === null ? "N/A" : c.reserves}</td>
                    <td>
                      <Badge tone={c.hasCode ? "success" : "danger"}>
                        {c.hasCode ? "Present" : "Missing"}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Contract</th>
                  <th>Network</th>
                  <th>Manifest address</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    name: "CascadraReactive",
                    chain: "Reactive Lasna",
                    address: deployments.reactive.address,
                  },
                  {
                    name: "DependencyRegistry",
                    chain: "Reactive Lasna",
                    address: deployments.reactive.registry,
                  },
                  ...Object.entries(deployments.markets).flatMap(([id, m]) => [
                    {
                      name: `Market ${id}`,
                      chain:
                        m.chainId === 84532
                          ? "Base Sepolia"
                          : "Unichain Sepolia",
                      address: m.address,
                    },
                    {
                      name: `Receiver ${id}`,
                      chain:
                        m.chainId === 84532
                          ? "Base Sepolia"
                          : "Unichain Sepolia",
                      address: m.receiver,
                    },
                  ]),
                ].map((c) => (
                  <tr key={c.name}>
                    <td>{c.name}</td>
                    <td>{c.chain}</td>
                    <td className="manifest-address">
                      <code>{c.address ?? "Not configured"}</code>
                    </td>
                    <td>
                      <Badge>{c.address ? "Not checked" : "No address"}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {snapshot && (
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h2>Observed incidents</h2>
              <p>
                {snapshot.limitedHistory
                  ? "Recent log window only; earlier history may be omitted."
                  : "Within the configured deployment log window."}
              </p>
            </div>
          </div>
          {snapshot.incidents.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Incident</th>
                    <th>Contract status</th>
                    <th>Pending actions</th>
                    <th>Remaining markets</th>
                    <th>Failures</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.incidents.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <code>{i.id.slice(0, 14)}…</code>
                      </td>
                      <td>{statusNames[i.status]}</td>
                      <td>{i.pending}</td>
                      <td>{i.remaining}</td>
                      <td>{i.failures}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state compact">
              <p>No incidents found in the queried block window.</p>
            </div>
          )}
          <div className="live-log-list">
            {snapshot.events.map((e, i) => (
              <a
                key={`${e.tx}-${i}`}
                href={`${explorer(e.chainId)}/tx/${e.tx}`}
                target="_blank"
                rel="noreferrer"
              >
                <Activity size={14} />
                <strong>{e.type}</strong>
                <span>
                  {e.chainId === 84532
                    ? "Base"
                    : e.chainId === 1301
                      ? "Unichain"
                      : "Lasna"}{" "}
                  · {e.block}
                </span>
                <ExternalLink size={13} />
              </a>
            ))}
          </div>
        </section>
      )}
      <section className="panel padded">
        <h3>Submit an owner-authorised risk event</h3>
        <p>
          This sends a real transaction on Base Sepolia and requires its native
          testnet token. Market A only accepts events from its owner. Subsequent
          orchestration runs through Reactive Network.
        </p>
        <button
          className="button"
          onClick={trigger}
          disabled={
            !configured ||
            !deployments.markets.ADAPTER.address ||
            !connection.isConnected ||
            write.isPending ||
            switchChain.isPending
          }
        >
          <Wallet size={16} />
          {write.isPending
            ? "Waiting for wallet…"
            : "Submit 90% testnet risk event"}
        </button>
        {tx && (
          <p>
            <a
              href={`${explorer(84532)}/tx/${tx}`}
              target="_blank"
              rel="noreferrer"
            >
              View submitted transaction <ExternalLink size={13} />
            </a>{" "}
            · Submission is not confirmation; inspect its receipt and refresh
            live evidence.
          </p>
        )}
      </section>
    </>
  );
}

export default function Dashboard() {
  const [view, setView] = useState<View>("Overview"),
    [mode, setMode] = useState<"simulation" | "testnet">("simulation"),
    [selected, setSelected] = useState<MarketId>("B");
  const [edges, setEdges] = useState<Edge[]>(
      DEFAULT_EDGES.map((e) => ({ ...e })),
    ),
    [incidents, setIncidents] = useState<SimIncident[]>([]),
    [incidentId, setIncidentId] = useState("");
  const [autorun, setAutorun] = useState(false),
    [loaded, setLoaded] = useState(false),
    [storageWarning, setStorageWarning] = useState(""),
    [sidebarOpen, setSidebarOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    help = useRef<HTMLDialogElement>(null);
  const incident = incidents.find((i) => i.id === incidentId) ?? incidents[0];
  useEffect(() => {
    try {
      const stored = localStorage.getItem("cascadra.v1");
      if (stored) {
        const parsed: unknown = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.every(validIncident))
          setIncidents(parsed.slice(0, 25));
        else
          setStorageWarning(
            "Saved simulation data could not be restored. Start a new simulation.",
          );
      }
    } catch {
      setStorageWarning(
        "Browser storage is unavailable. This session will stay in memory.",
      );
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded)
      try {
        localStorage.setItem("cascadra.v1", JSON.stringify(incidents));
      } catch {
        setStorageWarning(
          "Simulation history could not be saved to this browser.",
        );
      }
  }, [incidents, loaded]);
  useEffect(() => {
    if (!autorun || !incident) return;
    const id = incident.id;
    const timer = setInterval(
      () =>
        setIncidents((previous) =>
          previous.map((i) => (i.id === id ? stepIncident(i) : i)),
        ),
      900,
    );
    return () => clearInterval(timer);
  }, [autorun, incident?.id]);
  useEffect(() => {
    if (
      incident &&
      (["contained", "expired"].includes(incident.status) ||
        !incident.actions.some(
          (a) =>
            a.status === "pending" || a.status === "awaiting acknowledgement",
        ))
    )
      setAutorun(false);
  }, [incident]);
  const run = (severity: number, failure: SimIncident["failure"]) => {
    const next = startIncident(severity, edges, failure);
    setIncidents((previous) => [next, ...previous].slice(0, 25));
    setIncidentId(next.id);
    setAutorun(true);
    setMode("simulation");
    setView("Overview");
  };
  const updateCurrent = (fn: (i: SimIncident) => SimIncident) => {
    if (incident)
      setIncidents((previous) =>
        previous.map((i) => (i.id === incident.id ? fn(i) : i)),
      );
  };
  const openSimulation = () => dialog.current?.showModal();
  const verified =
    incident?.actions.filter((a) => a.status === "confirmed").length ?? 0;
  const pending =
    incident?.actions.filter(
      (a) => a.status === "pending" || a.status === "awaiting acknowledgement",
    ).length ?? 0;
  const currentEdges = incident?.edges ?? edges;
  const navigate = (next: View) => {
    setView(next);
    setSidebarOpen(false);
    setMode(next === "Network setup" ? "testnet" : "simulation");
  };
  const inspectMarket = (id: MarketId) => {
    setSelected(id);
    document.querySelector(".map-panel")?.scrollIntoView({ block: "nearest" });
  };
  const selectIncident = (id: string) => {
    setIncidentId(id);
    setAutorun(false);
  };
  const viewDescriptions: Record<View, string> = {
    Overview: "Cross-chain risk signals, Tier 1 vault protection and Tier 2 governance escalation.",
    Dependencies: "Registered relationships and propagation parameters.",
    Incidents: "Origin events, requested actions and destination receipts.",
    Evaluation: "Compare response policies under the same model inputs.",
    "Network setup": "Contract deployments, funding and execution evidence.",
  };
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <a className="brand" href="/" aria-label="Cascadra home">
          <span className="logo">
            <Logo />
          </span>
          <span>Cascadra</span>
          <span className="version-label">v2</span>
        </a>
        <div className="workspace-label">
          <span className="workspace-monogram">C</span>
          <div>
            <strong>Position Guardian</strong>
            <span>Development workspace</span>
          </div>
        </div>
        <div className="nav-label">MONITOR</div>
        <nav aria-label="Main navigation">
          {NAV.map((item) => (
            <button
              key={item.title}
              aria-label={item.title}
              aria-current={view === item.title ? "page" : undefined}
              className={view === item.title ? "active" : ""}
              onClick={() => navigate(item.title)}
            >
              <item.icon size={16} />
              <span>{item.title}</span>
              {item.title === "Incidents" && incidents.length > 0 && (
                <b>{incidents.length}</b>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="environment-summary">
            <span className="nav-label">CONFIGURED NETWORKS</span>
            <span>
              <span className="network-swatch base" />
              Base Sepolia<code>84532</code>
            </span>
            <span>
              <span className="network-swatch unichain" />
              Unichain Sepolia<code>1301</code>
            </span>
            <span>
              <span className="network-swatch lasna" />
              Reactive Lasna<code>5318007</code>
            </span>
          </div>
          <button
            className="sidebar-help"
            onClick={() => help.current?.showModal()}
          >
            <CircleHelp size={15} />
            Protocol reference
          </button>
          <div className="sidebar-footer">
            <span>Local development</span>
            <code>
              {deployments.reactive.address ? "Configured" : "Not deployed"}
            </code>
          </div>
        </div>
      </aside>
      {sidebarOpen && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={19} />
            </button>
            <span>Risk operations</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{view}</strong>
          </div>
          <div className="topbar-right">
            <span className="environment-tag">Development</span>
            <WalletButton />
          </div>
        </header>
        <main id="main">
          <div className="page-heading">
            <div>
              <h1>{view === "Network setup" ? "Network setup" : view}</h1>
              <p>{viewDescriptions[view]}</p>
            </div>
            <div className="heading-actions">
              <a
                className="subtle-link desktop-link"
                href="/deployment-guide.md"
                target="_blank"
                rel="noreferrer"
              >
                Documentation
              </a>
              <button className="button primary" onClick={openSimulation}>
                <Plus size={15} />
                Simulate incident
              </button>
            </div>
          </div>
          <div className="mode-bar">
            <div className="mode-tabs" aria-label="Data source">
              <button
                className={mode === "simulation" ? "active" : ""}
                onClick={() => {
                  setMode("simulation");
                  if (view === "Network setup") setView("Overview");
                }}
              >
                Simulation
              </button>
              <button
                className={mode === "testnet" ? "active" : ""}
                onClick={() => {
                  setMode("testnet");
                  setView("Network setup");
                }}
              >
                Testnet
              </button>
            </div>
            <span className="mode-description">
              {mode === "simulation"
                ? "Local data · no on-chain transactions"
                : "Deployment addresses required for live data"}
              <span className="mode-divider">|</span>
              <span>2 destination networks</span>
            </span>
          </div>
          {storageWarning && (
            <div className="alert" role="status">
              <TriangleAlert size={16} />
              {storageWarning}
            </div>
          )}
          {view === "Network setup" || mode === "testnet" ? (
            <LiveNetwork />
          ) : (
            <>
              {view === "Overview" && (
                <>
                  <section
                    className="summary-strip"
                    aria-label="Simulation summary"
                  >
                    <div>
                      <span>Markets</span>
                      <strong>
                        {MARKETS.length}
                        <small>registered</small>
                      </strong>
                    </div>
                    <div>
                      <span>Dependencies</span>
                      <strong>
                        {edges.filter((e) => e.enabled).length}
                        <small>enabled</small>
                      </strong>
                    </div>
                    <div>
                      <span>Open incidents</span>
                      <strong>
                        {
                          incidents.filter(
                            (i) =>
                              i.status === "active" || i.status === "blocked",
                          ).length
                        }
                        <small>in this browser</small>
                      </strong>
                    </div>
                    <div>
                      <span>Confirmed actions</span>
                      <strong>
                        {verified}
                        <small>
                          {pending > 0
                            ? `${pending} pending`
                            : "selected incident"}
                        </small>
                      </strong>
                    </div>
                  </section>
                  <section className="panel tier-legend" aria-label="Severity tiers">
                    <div className="panel-heading">
                      <div className="section-title">
                        <h2>Response tiers</h2>
                        <span className="count">by propagated risk score</span>
                      </div>
                    </div>
                    <div className="tier-grid">
                      <div className="tier-row tier-monitor">
                        <span className="tier-range">0 – 24%</span>
                        <span className="tier-label">Monitor</span>
                        <span className="tier-desc">Acknowledged · no vault change</span>
                      </div>
                      <div className="tier-row tier-moderate">
                        <span className="tier-range">25 – 49%</span>
                        <span className="tier-label">Tier 1 — Restrict</span>
                        <span className="tier-desc">Guardian Vault locks withdrawals</span>
                      </div>
                      <div className="tier-row tier-high">
                        <span className="tier-range">50 – 74%</span>
                        <span className="tier-label">Tier 1 + Tier 2</span>
                        <span className="tier-desc">Vault cap halved · Governance proposal queued</span>
                      </div>
                      <div className="tier-row tier-emergency">
                        <span className="tier-range">75 – 100%</span>
                        <span className="tier-label">Emergency</span>
                        <span className="tier-desc">Vault drained to owner · Emergency proposal queued (1 h timelock)</span>
                      </div>
                    </div>
                  </section>
                  <section className="panel map-panel">
                    <div className="panel-heading topology-heading">
                      <div className="section-title">
                        <h2>Dependency topology</h2>
                        <span className="count">
                          {currentEdges.filter((e) => e.enabled).length} edges
                        </span>
                      </div>
                      <div className="incident-selector">
                        <label htmlFor="active-incident">Incident</label>
                        <div className="select-wrap compact">
                          <select
                            id="active-incident"
                            value={incident?.id ?? ""}
                            disabled={!incidents.length}
                            onChange={(e) => selectIncident(e.target.value)}
                          >
                            {!incidents.length ? (
                              <option value="">None selected</option>
                            ) : (
                              incidents.map((i) => (
                                <option key={i.id} value={i.id}>
                                  {i.id}
                                </option>
                              ))
                            )}
                          </select>
                          <ChevronDown size={13} />
                        </div>
                      </div>
                    </div>
                    <div className="map-layout">
                      <DependencyMap
                        edges={currentEdges}
                        incident={incident}
                        selected={selected}
                        onSelect={setSelected}
                      />
                      <MarketInspector
                        marketId={selected}
                        incident={incident}
                        edges={edges}
                      />
                    </div>
                    <div className="map-footer">
                      <div className="graph-legend">
                        <span>
                          <i className="legend-line" />
                          Dependency
                        </span>
                        <span>
                          <i className="legend-line confirmed" />
                          Confirmed path
                        </span>
                        <span>
                          <i className="legend-line pending" />
                          Pending receipt
                        </span>
                        <span>
                          <i className="legend-line failed" />
                          Failed path
                        </span>
                      </div>
                      <span>
                        3-hop limit<span className="footer-separator">/</span>
                        Risk model v1
                      </span>
                    </div>
                  </section>
                  <MarketTable
                    incident={incident}
                    edges={edges}
                    selected={selected}
                    onSelect={inspectMarket}
                  />
                  <div className="execution-layout">
                    <EventFeed incident={incident} />
                    <ResponsePanel
                      incident={incident}
                      autorun={autorun}
                      onToggle={() => setAutorun(!autorun)}
                      onStep={() => updateCurrent((i) => stepIncident(i))}
                      onRetry={(market) => {
                        updateCurrent((i) => {
                          try {
                            return retryAction(i, market);
                          } catch {
                            return stepIncident(i);
                          }
                        });
                        setAutorun(true);
                      }}
                    />
                  </div>
                </>
              )}
              {view === "Dependencies" && (
                <>
                  <section className="panel">
                    <div className="panel-heading">
                      <div className="section-title">
                        <h2>Dependency registry</h2>
                        <span className="count">{edges.length}</span>
                      </div>
                      <button
                        className="button small"
                        onClick={() =>
                          setEdges(DEFAULT_EDGES.map((e) => ({ ...e })))
                        }
                      >
                        <RotateCcw size={13} />
                        Restore defaults
                      </button>
                    </div>
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>Source</th>
                            <th>Destination</th>
                            <th>Dependency type</th>
                            <th>Weight</th>
                            <th>Sensitivity</th>
                            <th>Effective multiplier</th>
                            <th>Enabled</th>
                          </tr>
                        </thead>
                        <tbody>
                          {edges.map((edge, index) => (
                            <tr key={`${edge.source}-${edge.destination}`}>
                              <td>
                                <span className="market-token">
                                  {edge.source}
                                </span>
                              </td>
                              <td>
                                <span className="market-token">
                                  {edge.destination}
                                </span>
                              </td>
                              <td>{edge.kind}</td>
                              <td>
                                <label className="number-input">
                                  <input
                                    aria-label={`${edge.source} to ${edge.destination} weight`}
                                    type="number"
                                    min="0"
                                    max="100"
                                    value={edge.weight}
                                    onChange={(e) =>
                                      setEdges((previous) =>
                                        previous.map((v, i) =>
                                          i === index
                                            ? {
                                                ...v,
                                                weight: Math.max(
                                                  0,
                                                  Math.min(
                                                    100,
                                                    Math.round(
                                                      Number(e.target.value),
                                                    ),
                                                  ),
                                                ),
                                              }
                                            : v,
                                        ),
                                      )
                                    }
                                  />
                                  <span>%</span>
                                </label>
                              </td>
                              <td>
                                <label className="number-input">
                                  <input
                                    aria-label={`${edge.source} to ${edge.destination} sensitivity`}
                                    type="number"
                                    min="0"
                                    max="100"
                                    value={edge.sensitivity}
                                    onChange={(e) =>
                                      setEdges((previous) =>
                                        previous.map((v, i) =>
                                          i === index
                                            ? {
                                                ...v,
                                                sensitivity: Math.max(
                                                  0,
                                                  Math.min(
                                                    100,
                                                    Math.round(
                                                      Number(e.target.value),
                                                    ),
                                                  ),
                                                ),
                                              }
                                            : v,
                                        ),
                                      )
                                    }
                                  />
                                  <span>%</span>
                                </label>
                              </td>
                              <td className="mono">
                                {(
                                  (edge.weight * edge.sensitivity) /
                                  10000
                                ).toFixed(2)}
                              </td>
                              <td>
                                <input
                                  aria-label={`Enable ${edge.source} to ${edge.destination}`}
                                  type="checkbox"
                                  checked={edge.enabled}
                                  onChange={(e) =>
                                    setEdges((previous) =>
                                      previous.map((v, i) =>
                                        i === index
                                          ? { ...v, enabled: e.target.checked }
                                          : v,
                                      ),
                                    )
                                  }
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="panel-footnote">
                      Changes apply to new simulations. Existing incidents
                      retain their configuration.
                    </div>
                  </section>
                  <section className="panel map-panel">
                    <div className="panel-heading">
                      <h2>Configured topology</h2>
                      <span className="muted-label">
                        Select a market to inspect its inputs
                      </span>
                    </div>
                    <div className="map-layout">
                      <DependencyMap
                        edges={edges}
                        selected={selected}
                        onSelect={setSelected}
                      />
                      <MarketInspector marketId={selected} edges={edges} />
                    </div>
                  </section>
                </>
              )}
              {view === "Incidents" && (
                <>
                  <IncidentTable
                    incidents={incidents}
                    selectedId={incident?.id}
                    onInspect={(id) => {
                      selectIncident(id);
                      setView("Overview");
                    }}
                    onExport={() =>
                      saveJson(
                        { source: "local simulation", incidents },
                        "cascadra-incidents.json",
                      )
                    }
                    onCreate={openSimulation}
                  />
                  <EventFeed incident={incident} />
                </>
              )}
              {view === "Evaluation" && (
                <Evaluation
                  edges={edges}
                  initialSeverity={incident?.severity ?? 90}
                />
              )}
            </>
          )}
          <footer className="page-footer">
            <span>
              Cascadra<span className="footer-separator">/</span>Position
              Guardian · Community Escalation
            </span>
            <span>
              Model scores are uncalibrated. Testnet execution remains
              unverified.
            </span>
          </footer>
        </main>
      </div>
      <SimulationDialog dialog={dialog} onRun={run} />
      <dialog ref={help} className="simulation-dialog help-dialog">
        <button
          className="icon-button dialog-close"
          aria-label="Close explanation"
          onClick={() => help.current?.close()}
        >
          <X size={19} />
        </button>
        <h2>Protocol reference</h2>
        <p>
          Risk events are accepted only from registered source contracts. Each
          incident uses an immutable registry revision.
        </p>
        <p>
          A destination receipt must match the expected receiver, chain,
          incident, market, action and sequence. A failed or unconfirmed action
          cannot unlock the next dependency.
        </p>
        <p>
          Limits: six markets, four outgoing dependencies per market, three
          hops. Recovery and retry require the authorised owner on-chain.
        </p>
        <a
          className="button"
          href="/PROTOCOL.md"
          target="_blank"
          rel="noreferrer"
        >
          Read protocol specification
        </a>
      </dialog>
    </div>
  );
}
