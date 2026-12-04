"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import {
  Activity,
  Boxes,
  ChevronDown,
  CircleHelp,
  Download,
  ExternalLink,
  FlaskConical,
  GitBranch,
  LayoutDashboard,
  Check,
  Menu,
  Monitor,
  Moon,
  Network,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sun,
  TriangleAlert,
  Wallet,
  Waves,
  X,
  BookOpen,
  Boxes as MarketIcon,
  Hash,
} from "lucide-react";
import {
  useConnect,
  useConnection,
  useConnectionEffect,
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
  ACTIONS,
  DEFAULT_EDGES,
  MARKETS,
  riskNumber,
  evaluate,
  retryAction,
  startIncident,
  stepIncident,
  type Edge,
  type MarketId,
  type SimIncident,
} from "@/lib/simulation";
import {
  CommandPalette,
  SearchButton,
  useSearchShortcut,
  type PaletteItem,
} from "@/components/command-palette";
import { ViewSkeleton } from "@/components/skeletons";
import {
  ACCOUNT_VIEWS,
  LIVE_VIEWS,
  NAV,
  Sidebar,
  sectionOf,
  useSidebarCollapse,
  type View,
} from "@/components/sidebar";
import {
  ProfileView,
  SettingsView,
  WalletView,
  chainLabel,
  useProfile,
} from "@/components/account";
import { WalletGateScreen, useWalletGate } from "@/components/wallet-gate";
import {
  GovernanceView,
  NetworkBanner,
  OnchainIncidents,
  VaultView,
} from "@/components/protection";
import {
  NO_METAMASK,
  hasMetaMask,
  logWalletError,
  pickConnector,
  walletErrorMessage,
} from "@/lib/wallet";
import { Donut, MiniBars, RiskBars } from "@/components/charts";
import { HeroArt } from "@/components/hero-art";
import { CountUp, useInView, useTween } from "@/components/motion";
import { ScrollEffects, useScrollReveal } from "@/components/scroll-effects";
import { deployments, explorer, readLiveSnapshot } from "@/lib/live";
import { cascadraMarketAbi } from "@/lib/abi";

function Logo() {
  return (
    <svg viewBox="0 0 32 36" fill="none" aria-hidden="true">
      <path d="M4 3h24v7H11v6H4V3Z" fill="currentColor" />
      <path d="M11 13h17v7H18v6h-7V13Z" fill="currentColor" opacity=".7" />
      <path d="M18 23h10v10H18V23Z" fill="currentColor" opacity=".45" />
    </svg>
  );
}
function tierOf(score: number) {
  if (score >= 75) return { name: "Emergency", tone: "emergency" };
  if (score >= 50) return { name: "Tier 1 + Tier 2", tone: "high" };
  if (score >= 25) return { name: "Tier 1 · Restrict", tone: "moderate" };
  return { name: "Monitor", tone: "monitor" };
}
function RiskGauge({ value }: { value?: number }) {
  const [ref, seen] = useInView<HTMLDivElement>();
  const v = useTween(value ?? 0, seen && value !== undefined, {
    duration: 1600,
  });
  const tier = value === undefined ? undefined : tierOf(value);
  const size = 160,
    cx = 80,
    cy = 80,
    r = 60,
    sweep = 270,
    start = 135;
  const c = 2 * Math.PI * r,
    arc = (c * sweep) / 360;
  const at = (pct: number, radius: number) => {
    const a = ((start + (sweep * pct) / 100) * Math.PI) / 180;
    // Rounded: Node and browsers differ in the last digits of cos/sin, which
    // would make the server-rendered ticks mismatch on hydration.
    const round = (n: number) => Math.round(n * 100) / 100;
    return [
      round(cx + radius * Math.cos(a)),
      round(cy + radius * Math.sin(a)),
    ] as const;
  };
  const tip = at(v, r);
  return (
    <div ref={ref} className={`gauge ${tier?.tone ?? "idle"}`}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {Array.from({ length: 41 }, (_, i) => {
          const pct = i * 2.5;
          const major = pct % 25 === 0;
          const [x1, y1] = at(pct, major ? 69 : 70.5);
          const [x2, y2] = at(pct, 75);
          return (
            <line
              key={i}
              className={`gauge-tick ${major ? "major" : ""} ${value !== undefined && pct <= v ? "lit" : ""}`}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
            />
          );
        })}
        <circle
          className="gauge-track"
          cx={cx}
          cy={cy}
          r={r}
          strokeDasharray={`${arc} ${c}`}
          transform={`rotate(${start} ${cx} ${cy})`}
        />
        {value !== undefined && (
          <>
            <circle
              className="gauge-value"
              cx={cx}
              cy={cy}
              r={r}
              strokeDasharray={`${(arc * v) / 100} ${c}`}
              transform={`rotate(${start} ${cx} ${cy})`}
            />
            <circle className="gauge-tip" cx={tip[0]} cy={tip[1]} r={6.5} />
          </>
        )}
      </svg>
      <div className="gauge-label">
        <strong>{value === undefined ? "—" : Math.round(v)}</strong>
        <span>{value === undefined ? "no signal" : "% severity"}</span>
        {tier && <em>{tier.name}</em>}
      </div>
    </div>
  );
}
function Hero({
  incident,
  onSimulate,
}: {
  incident?: SimIncident;
  onSimulate: () => void;
}) {
  const complete = incident?.completed.filter((m) => m !== "A").length ?? 0;
  const total = incident ? incident.planned.length - 1 : 0;
  const pending =
    incident?.actions.filter(
      (a) => a.status === "pending" || a.status === "awaiting acknowledgement",
    ).length ?? 0;
  const failed = incident
    ? MARKETS.filter((m) =>
        ["failed", "expired"].includes(
          incident.actions.filter((a) => a.market === m.id).at(-1)?.status ??
            "",
        ),
      ).map((m) => m.id)
    : [];
  const copy = !incident
    ? {
        kicker: "Standing by",
        title: "Network is calm",
        body: "No incidents in this browser. Launch a simulation to watch Cascadra propagate risk across chains and contain the cascade.",
      }
    : incident.status === "contained"
      ? {
          kicker: "Contained",
          title: "Cascade contained",
          body: `All ${total} exposed markets were protected and their receipts verified.`,
        }
      : incident.status === "active"
        ? {
            kicker: "Live response",
            title: "Containing cascade",
            body: `${complete} of ${total} downstream markets verified${pending ? ` · ${pending} awaiting receipt` : ""}.`,
          }
        : incident.status === "blocked"
          ? {
              kicker: "Attention needed",
              title: "Containment blocked",
              body: `Progress is halted at Market ${failed.join(", ") || "?"}. Retry from the response panel.`,
            }
          : {
              kicker: "Expired",
              title: "Incident deadline passed",
              body: "Not every destination returned a receipt before the incident deadline.",
            };
  const tier = incident ? tierOf(incident.severity) : undefined;
  return (
    <section
      className={`hero ${incident?.status ?? "idle"}`}
      aria-label="Incident status"
    >
      <HeroArt />
      <RiskGauge value={incident?.severity} />
      <div className="hero-copy">
        <span className="hero-kicker">
          <span className="pulse" />
          {copy.kicker}
        </span>
        <h2>{copy.title}</h2>
        <p>{copy.body}</p>
        {incident ? (
          <div className="hero-chips">
            <span className={`chip tier-chip ${tier!.tone}`}>
              Origin tier · {tier!.name}
            </span>
            <span className="chip">
              <code>{incident.id}</code>
            </span>
            <span className="chip">
              Started {new Date(incident.startedAt).toLocaleTimeString()}
            </span>
          </div>
        ) : (
          <div className="hero-chips">
            <button className="button primary" onClick={onSimulate}>
              <Play size={15} />
              Launch a simulation
            </button>
          </div>
        )}
      </div>
      {incident && (
        <div className="hero-progress">
          <span>Destinations verified</span>
          <strong>
            <CountUp value={complete} />
            <small>/{total}</small>
          </strong>
          <div className="hero-legend">
            <span>
              <i className="tone-success" />
              Verified {complete}
            </span>
            <span>
              <i className="tone-warning" />
              Pending {pending}
            </span>
            <span>
              <i className="tone-danger" />
              Failed {failed.length}
            </span>
          </div>
          <Donut
            size={88}
            thickness={10}
            total={Math.max(total, 1)}
            label={`${total ? Math.round((complete / total) * 100) : 0}%`}
            ariaLabel={`${complete} of ${total} destinations verified`}
            segments={[
              { label: "Verified", value: complete, tone: "success" },
              { label: "Awaiting receipt", value: pending, tone: "warning" },
              {
                label: "Failed or timed out",
                value: failed.length,
                tone: "danger",
              },
            ]}
          />
        </div>
      )}
    </section>
  );
}
function KpiCharts({
  incident,
  incidents,
  edges,
}: {
  incident?: SimIncident;
  incidents: SimIncident[];
  edges: Edge[];
}) {
  const exposed = incident
    ? incident.planned.filter((m) => m !== "A").length
    : 0;
  const enabled = edges.filter((e) => e.enabled);
  const open = incidents.filter(
    (i) => i.status === "active" || i.status === "blocked",
  ).length;
  const recent = incidents.slice(0, 10).reverse();
  const actions = incident?.actions ?? [];
  const confirmed = actions.filter((a) => a.status === "confirmed").length;
  const waiting = actions.filter(
    (a) => a.status === "pending" || a.status === "awaiting acknowledgement",
  ).length;
  const failed = actions.filter(
    (a) => a.status === "failed" || a.status === "expired",
  ).length;
  const statusTone = (s: SimIncident["status"]) =>
    s === "contained" ? "success" : s === "active" ? "warning" : "danger";
  return (
    <section className="summary-strip" aria-label="Simulation summary">
      <div className="kpi">
        <div className="kpi-copy">
          <span>Markets exposed</span>
          <strong>
            <CountUp value={exposed} />
            <small>of {MARKETS.length - 1} downstream</small>
          </strong>
        </div>
        <Donut
          total={MARKETS.length - 1}
          label={exposed}
          ariaLabel={`${exposed} of ${MARKETS.length - 1} downstream markets exposed`}
          segments={[{ label: "Exposed", value: exposed, tone: "series" }]}
        />
      </div>
      <div className="kpi">
        <div className="kpi-copy">
          <span>Dependencies</span>
          <strong>
            <CountUp value={enabled.length} />
            <small>enabled · multiplier</small>
          </strong>
        </div>
        <MiniBars
          ariaLabel="Effective multiplier per enabled dependency"
          max={1}
          data={enabled.map((e) => {
            const v = (e.weight * e.sensitivity) / 10_000;
            return {
              label: `${e.source} → ${e.destination} · ${e.kind}`,
              value: v,
              display: `× ${v.toFixed(2)}`,
            };
          })}
          empty="None enabled"
        />
      </div>
      <div className="kpi">
        <div className="kpi-copy">
          <span>Open incidents</span>
          <strong>
            <CountUp value={open} />
            <small>of {incidents.length} · severity</small>
          </strong>
        </div>
        <MiniBars
          ariaLabel="Origin severity of recent incidents"
          max={100}
          data={recent.map((i) => ({
            label: `${i.id} · ${i.status}`,
            value: i.severity,
            display: `${i.severity}% severity`,
            tone: statusTone(i.status),
          }))}
          empty="No incidents"
        />
      </div>
      <div className="kpi">
        <div className="kpi-copy">
          <span>Confirmed actions</span>
          <strong>
            <CountUp value={confirmed} />
            <small>
              {waiting
                ? `${waiting} pending`
                : failed
                  ? `${failed} failed`
                  : "selected incident"}
            </small>
          </strong>
        </div>
        <Donut
          total={Math.max(actions.length, 1)}
          label={
            actions.length
              ? `${Math.round((confirmed / actions.length) * 100)}%`
              : "—"
          }
          ariaLabel={`${confirmed} of ${actions.length} actions confirmed`}
          segments={[
            { label: "Confirmed", value: confirmed, tone: "success" },
            { label: "Pending", value: waiting, tone: "warning" },
            { label: "Failed / timed out", value: failed, tone: "danger" },
          ]}
        />
      </div>
    </section>
  );
}

function RiskPanel({ incident }: { incident?: SimIncident }) {
  return (
    <section
      className="panel risk-panel"
      aria-label="Propagated risk by market"
    >
      <div className="panel-heading">
        <div>
          <h2>Propagated risk by market</h2>
          <p>
            {incident
              ? `Modelled exposure for ${incident.id}. Lines mark the 25 / 50 / 75% response thresholds.`
              : "Run a simulation to see modelled exposure per market."}
          </p>
        </div>
      </div>
      <RiskBars
        rows={MARKETS.map((m) => {
          const raw = incident?.risks[m.id];
          const value = raw === undefined ? null : riskNumber(raw) * 100;
          const action = incident?.actions
            .filter((a) => a.market === m.id)
            .at(-1);
          return {
            id: m.id,
            label: m.name,
            value: value !== null && value > 0 ? value : null,
            tone: m.id === "A" ? "origin" : "series",
            note:
              m.id === "A"
                ? "Origin"
                : action
                  ? ACTIONS[action.type]
                  : value
                    ? "Monitor"
                    : "Not exposed",
          };
        })}
      />
    </section>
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

type Theme = "dark" | "light";
type Mode = Theme | "system";
const THEME_KEY = "cascadra.theme";
const ACCENT_KEY = "cascadra.accent";
const ACCENTS = [
  { id: "slate", name: "Slate" },
  { id: "blue", name: "Blue" },
  { id: "teal", name: "Teal" },
  { id: "violet", name: "Violet" },
  { id: "amber", name: "Amber" },
  { id: "rose", name: "Rose" },
] as const;
type Accent = (typeof ACCENTS)[number]["id"];
const systemTheme = (): Theme =>
  window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
function readStore(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStore(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {}
}
/** Light reveals from the top-right corner down to the bottom-left; dark reverses it. */
function themeWipe(next: Theme) {
  return next === "light"
    ? [
        "polygon(100% 0%, 100% 0%, 100% 0%)",
        "polygon(100% 0%, 100% 240%, -140% 0%)",
      ]
    : [
        "polygon(0% 100%, 0% 100%, 0% 100%)",
        "polygon(0% 100%, 0% -140%, 240% 100%)",
      ];
}
function useAppearance() {
  const [theme, setTheme] = useState<Theme>("dark"),
    [mode, setMode] = useState<Mode>("system"),
    [accent, setAccentState] = useState<Accent>("slate");
  const animating = useRef(false);
  /** Runs `commit` inside a view transition with the diagonal wipe. */
  const wipe = useCallback((commit: () => void, toward: Theme) => {
    const root = document.documentElement;
    const reduced =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      root.dataset.motion === "reduce";
    // Don't stack transitions; a second toggle just commits immediately.
    if (reduced || !document.startViewTransition || animating.current)
      return commit();
    animating.current = true;
    root.classList.add("theme-transition");
    const transition = document.startViewTransition(commit);
    transition.ready
      .then(() =>
        root.animate(
          { clipPath: themeWipe(toward) },
          {
            duration: 750,
            easing: "cubic-bezier(0.65, 0, 0.35, 1)",
            pseudoElement: "::view-transition-new(root)",
          },
        ),
      )
      .catch(() => {});
    transition.finished.finally(() => {
      animating.current = false;
      root.classList.remove("theme-transition");
    });
  }, []);
  const apply = useCallback(
    (next: Theme) => {
      const root = document.documentElement;
      if (root.dataset.theme === next) return setTheme(next);
      wipe(() => {
        flushSync(() => setTheme(next));
        root.dataset.theme = next;
      }, next);
    },
    [wipe],
  );
  useEffect(() => {
    const root = document.documentElement;
    setTheme(root.dataset.theme === "light" ? "light" : "dark");
    const stored = readStore(THEME_KEY);
    setMode(stored === "light" || stored === "dark" ? stored : "system");
    const a = root.dataset.accent;
    if (ACCENTS.some((x) => x.id === a)) {
      setAccentState(a as Accent);
    } else {
      // Ignore a stale/invalid stored value instead of leaving a dangling token.
      root.dataset.accent = "slate";
      setAccentState("slate");
    }
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const follow = () => {
      const s = readStore(THEME_KEY);
      if (s !== "light" && s !== "dark") apply(systemTheme());
    };
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, [apply]);
  const chooseMode = useCallback(
    (next: Mode) => {
      setMode(next);
      writeStore(THEME_KEY, next === "system" ? null : next);
      apply(next === "system" ? systemTheme() : next);
    },
    [apply],
  );
  const toggle = useCallback(
    () =>
      chooseMode(
        document.documentElement.dataset.theme === "light" ? "dark" : "light",
      ),
    [chooseMode],
  );
  const chooseAccent = useCallback(
    (next: Accent) => {
      const root = document.documentElement;
      writeStore(ACCENT_KEY, next);
      if (root.dataset.accent === next) return;
      // Reuse the theme's wipe direction for the current mode.
      wipe(() => {
        flushSync(() => setAccentState(next));
        root.dataset.accent = next;
      }, root.dataset.theme === "light" ? "light" : "dark");
    },
    [wipe],
  );
  return { theme, mode, accent, toggle, chooseMode, chooseAccent };
}

function AppearanceMenu({
  theme,
  mode,
  accent,
  onMode,
  onAccent,
}: {
  theme: Theme;
  mode: Mode;
  accent: Accent;
  onMode: (mode: Mode) => void;
  onAccent: (accent: Accent) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null),
    menu = useRef<HTMLDivElement>(null),
    toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    // Move focus into the popover so keyboard users can reach the options.
    menu.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  const modes = [
    { id: "light", label: "Light", icon: Sun },
    { id: "dark", label: "Dark", icon: Moon },
    { id: "system", label: "System", icon: Monitor },
  ] as const;
  return (
    <div className="appearance" ref={wrap}>
      <button
        ref={toggle}
        className="icon-button theme-toggle"
        aria-label="Appearance"
        aria-haspopup="true"
        aria-expanded={open}
        title="Appearance"
        onClick={() => setOpen(!open)}
      >
        {theme === "dark" ? <Moon size={17} /> : <Sun size={17} />}
      </button>
      {open && (
        <div
          ref={menu}
          className="appearance-menu"
          role="dialog"
          aria-label="Appearance settings"
        >
          <span className="appearance-label">Theme</span>
          <div
            className="appearance-modes"
            role="radiogroup"
            aria-label="Theme"
          >
            {modes.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={mode === m.id}
                className={mode === m.id ? "active" : ""}
                onClick={() => onMode(m.id)}
              >
                <m.icon size={15} />
                {m.label}
              </button>
            ))}
          </div>
          <span className="appearance-label">Accent colour</span>
          <div
            className="appearance-accents"
            role="radiogroup"
            aria-label="Accent colour"
          >
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                role="radio"
                aria-checked={accent === a.id}
                aria-label={`${a.name} accent`}
                title={a.name}
                className={`swatch swatch-${a.id} ${accent === a.id ? "active" : ""}`}
                onClick={() => onAccent(a.id)}
              >
                {accent === a.id && <Check size={13} />}
              </button>
            ))}
          </div>
          <p className="appearance-note">
            {mode === "system"
              ? `Following your system (${theme}).`
              : `Saved in this browser.`}
          </p>
        </div>
      )}
    </div>
  );
}

function WalletButton() {
  const connection = useConnection(),
    connect = useConnect(),
    disconnect = useDisconnect(),
    connectors = useConnectors();
  const router = useRouter();
  const [error, setError] = useState("");
  // Leaving the session sends you back to the landing page. This fires only
  // when an active connection ends (here or from the wallet itself), so
  // exploring the simulation without a wallet is unaffected.
  const toLanding = useCallback(() => router.replace("/"), [router]);
  useConnectionEffect({ onDisconnect: toLanding });
  const handle = async () => {
    setError("");
    if (connection.isConnected) {
      disconnect.mutate({});
      return;
    }
    const connector = pickConnector(connectors);
    if (!connector || !hasMetaMask()) {
      setError(NO_METAMASK);
      return;
    }
    try {
      await connect.mutateAsync({ connector });
    } catch (err) {
      logWalletError(err);
      setError(walletErrorMessage(err));
    }
  };
  return (
    <div className="wallet-wrap">
      <button
        className="button wallet"
        onClick={handle}
        disabled={connect.isPending}
        title={connection.isConnected ? "Disconnect wallet" : undefined}
      >
        <Wallet size={16} />
        {connection.address
          ? `${connection.address.slice(0, 6)}…${connection.address.slice(-4)}`
          : connect.isPending
            ? "Connecting…"
            : (
              <span>
                Connect<span className="wallet-word"> wallet</span>
              </span>
            )}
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
          style={{ "--val": `${severity}%` } as React.CSSProperties}
          value={severity}
          onChange={(e) => setSeverity(Number(e.target.value))}
        />
        <div className="range-captions">
          <span>Low exposure</span>
          <span>Critical exposure</span>
        </div>
        <div className={`tier-preview ${tierOf(severity).tone}`}>
          <span>Expected origin tier</span>
          <strong>{tierOf(severity).name}</strong>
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
            style={{ "--val": `${severity}%` } as React.CSSProperties}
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

function Dashboard() {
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
    help = useRef<HTMLDialogElement>(null),
    palette = useRef<HTMLDialogElement>(null);
  const {
    theme,
    mode: themeMode,
    accent,
    toggle: toggleTheme,
    chooseMode,
    chooseAccent,
  } = useAppearance();
  const openPalette = useCallback(() => {
    const d = palette.current;
    if (d && !d.open) {
      dialog.current?.close();
      help.current?.close();
      d.showModal();
    }
  }, []);
  useSearchShortcut(openPalette);
  const [collapsed, setCollapsed] = useSidebarCollapse();
  const connection = useConnection();
  const profile = useProfile(connection.address);
  const isLive = LIVE_VIEWS.includes(view);
  const isAccount = ACCOUNT_VIEWS.includes(view) || isLive;
  // Ctrl/Cmd+B collapses the sidebar (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "b") return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      setCollapsed(document.documentElement.dataset.sidebar !== "collapsed");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setCollapsed]);
  const incident = incidents.find((i) => i.id === incidentId) ?? incidents[0];
  const [switching, setSwitching] = useState(false);
  const firstView = useRef(true);
  useLayoutEffect(() => {
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    setSwitching(true);
    const timer = setTimeout(() => setSwitching(false), 260);
    return () => clearTimeout(timer);
  }, [view, mode]);
  // The initial view is server-rendered; only route changes show a skeleton.
  const showSkeleton = switching && !isLive;
  useScrollReveal(!showSkeleton, `${view}-${mode}`);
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
  const paletteItems = useMemo<PaletteItem[]>(
    () => [
      ...NAV.map((item) => ({
        id: `page-${item.title}`,
        group: "Pages",
        label: item.title,
        hint: "Go to page",
        icon: item.icon,
        run: () => navigate(item.title),
      })),
      {
        id: "action-simulate",
        group: "Actions",
        label: "New simulation",
        hint: "Simulate an origin event",
        keywords: "run incident start",
        icon: Play,
        run: () => openSimulation(),
      },
      {
        id: "action-theme",
        group: "Actions",
        label: `Switch to ${theme === "dark" ? "light" : "dark"} theme`,
        keywords: "theme dark light mode appearance",
        icon: theme === "dark" ? Sun : Moon,
        run: toggleTheme,
      },
      {
        id: "action-system-theme",
        group: "Actions",
        label: "Use system theme",
        keywords: "theme auto os appearance",
        icon: Monitor,
        run: () => chooseMode("system"),
      },
      ...(incidents.length
        ? [
            {
              id: "action-export",
              group: "Actions",
              label: "Export incident history",
              hint: "JSON",
              keywords: "download save",
              icon: Download,
              run: () =>
                saveJson(
                  { source: "local simulation", incidents },
                  "cascadra-incidents.json",
                ),
            },
          ]
        : []),
      {
        id: "action-protocol",
        group: "Actions",
        label: "Protocol reference",
        keywords: "help docs specification",
        icon: CircleHelp,
        run: () => help.current?.showModal(),
      },
      {
        id: "action-guide",
        group: "Actions",
        label: "Deployment guide",
        keywords: "docs documentation testnet",
        icon: BookOpen,
        run: () => window.open("/deployment-guide.md", "_blank", "noreferrer"),
      },
      ...MARKETS.map((m) => ({
        id: `market-${m.id}`,
        group: "Markets",
        label: m.name,
        hint: `Market ${m.id} · ${m.chain}`,
        keywords: `${m.asset} ${m.role} ${m.id}`,
        icon: MarketIcon,
        run: () => {
          setSelected(m.id);
          setView("Overview");
          setMode("simulation");
          setTimeout(
            () =>
              document
                .querySelector(".map-panel")
                ?.scrollIntoView({ behavior: "smooth", block: "start" }),
            420,
          );
        },
      })),
      ...incidents.map((i) => ({
        id: `incident-${i.id}`,
        group: "Incidents",
        label: i.id,
        hint: `${i.severity}% · ${i.status}`,
        keywords: `${i.status} ${i.failure}`,
        icon: Hash,
        run: () => {
          selectIncident(i.id);
          setView("Overview");
          setMode("simulation");
        },
      })),
    ],
    [incidents, theme],
  );
  const viewDescriptions: Record<View, string> = {
    Overview:
      "Cross-chain risk signals, Tier 1 vault protection and Tier 2 governance escalation.",
    Dependencies: "Registered relationships and propagation parameters.",
    Incidents: "Origin events, requested actions and destination receipts.",
    Evaluation: "Compare response policies under the same model inputs.",
    "Network setup": "Contract deployments, funding and execution evidence.",
    Vault: "Tier 1: your Guardian Vault on Base Sepolia and the risk it is watching.",
    Governance:
      "Tier 2: proposals Cascadra filed for the community, with timelocks and veto.",
    Wallet: "Your connected wallet, balances and networks.",
    Profile: "Your identity and simulation activity in this browser.",
    Settings: "Appearance, interface and data preferences.",
  };
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <Sidebar
        view={view}
        onNavigate={navigate}
        incidentCount={incidents.length}
        open={sidebarOpen}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed(!collapsed)}
        onHelp={() => help.current?.showModal()}
        address={connection.address}
        displayName={profile.name}
        chainName={chainLabel(connection.chainId)}
      />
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
            <span>
              {sectionOf(view) === "Monitor" ? "Risk operations" : sectionOf(view)}
            </span>
            <span className="breadcrumb-slash">/</span>
            <strong>{view}</strong>
          </div>
          <div className="topbar-right">
            <SearchButton onOpen={openPalette} />
            <AppearanceMenu
              theme={theme}
              mode={themeMode}
              accent={accent}
              onMode={chooseMode}
              onAccent={chooseAccent}
            />
            <span className="environment-tag">
              <span className="pulse" />
              Development
            </span>
            <WalletButton />
          </div>
        </header>
        <main id="main">
          <NetworkBanner />
          <div className="page-top">
          <div className="page-heading">
            <div className="page-title">
              <h1>{view === "Network setup" ? "Network setup" : view}</h1>
              <p>{viewDescriptions[view]}</p>
            </div>
            <div className="heading-actions" hidden={isAccount}>
              <a
                className="subtle-link desktop-link"
                href="/deployment-guide.md"
                target="_blank"
                rel="noreferrer"
              >
                Documentation
              </a>
              <button
                className="button primary"
                aria-label="Simulate incident"
                onClick={openSimulation}
              >
                <Plus size={15} />
                <span>
                  Simulate<span className="simulate-word"> incident</span>
                </span>
              </button>
            </div>
          </div>
          <div className="mode-bar" hidden={isAccount}>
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
          </div>
          {storageWarning && (
            <div className="alert" role="status">
              <TriangleAlert size={16} />
              {storageWarning}
            </div>
          )}
          <div
            className="view-content"
            key={`${view}-${mode}`}
            hidden={showSkeleton}
          >
            {view === "Network setup" || (mode === "testnet" && !isAccount) ? (
                <LiveNetwork />
              ) : (
                <>
                  {view === "Overview" && (
                    <>
                      <Hero incident={incident} onSimulate={openSimulation} />
                      <KpiCharts
                        incident={incident}
                        incidents={incidents}
                        edges={edges}
                      />
                      <section
                        className="panel tier-legend"
                        aria-label="Severity tiers"
                      >
                        <div className="panel-heading">
                          <div className="section-title">
                            <h2>Response tiers</h2>
                            <span className="count">
                              by propagated risk score
                            </span>
                          </div>
                        </div>
                        <div className="tier-spectrum" aria-hidden="true">
                          {incident && (
                            <i style={{ left: `${incident.severity}%` }}>
                              <b>Origin {incident.severity}%</b>
                            </i>
                          )}
                        </div>
                        <div className="tier-grid">
                          <div
                            className={`tier-row tier-monitor ${incident && tierOf(incident.severity).tone === "monitor" ? "current" : ""}`}
                          >
                            <span className="tier-range">0 – 24%</span>
                            <span className="tier-label">Monitor</span>
                            <span className="tier-desc">
                              Acknowledged · no vault change
                            </span>
                          </div>
                          <div
                            className={`tier-row tier-moderate ${incident && tierOf(incident.severity).tone === "moderate" ? "current" : ""}`}
                          >
                            <span className="tier-range">25 – 49%</span>
                            <span className="tier-label">
                              Tier 1 — Restrict
                            </span>
                            <span className="tier-desc">
                              Guardian Vault locks withdrawals
                            </span>
                          </div>
                          <div
                            className={`tier-row tier-high ${incident && tierOf(incident.severity).tone === "high" ? "current" : ""}`}
                          >
                            <span className="tier-range">50 – 74%</span>
                            <span className="tier-label">Tier 1 + Tier 2</span>
                            <span className="tier-desc">
                              Vault cap halved · Governance proposal queued
                            </span>
                          </div>
                          <div
                            className={`tier-row tier-emergency ${incident && tierOf(incident.severity).tone === "emergency" ? "current" : ""}`}
                          >
                            <span className="tier-range">75 – 100%</span>
                            <span className="tier-label">Emergency</span>
                            <span className="tier-desc">
                              Vault drained to owner · Emergency proposal queued
                              (1 h timelock)
                            </span>
                          </div>
                        </div>
                      </section>
                      <RiskPanel incident={incident} />
                      <section className="panel map-panel">
                        <div className="panel-heading topology-heading">
                          <div className="section-title">
                            <h2>Dependency topology</h2>
                            <span className="count">
                              {currentEdges.filter((e) => e.enabled).length}{" "}
                              edges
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
                            3-hop limit
                            <span className="footer-separator">/</span>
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
                                                          Number(
                                                            e.target.value,
                                                          ),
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
                                                          Number(
                                                            e.target.value,
                                                          ),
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
                                              ? {
                                                  ...v,
                                                  enabled: e.target.checked,
                                                }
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
                      <OnchainIncidents />
                    </>
                  )}
                  {view === "Evaluation" && (
                    <Evaluation
                      edges={edges}
                      initialSeverity={incident?.severity ?? 90}
                    />
                  )}
                  {view === "Vault" && <VaultView />}
                  {view === "Governance" && <GovernanceView />}
                  {view === "Wallet" && <WalletView />}
                  {view === "Profile" && (
                    <ProfileView
                      profile={profile}
                      incidents={incidents}
                      onOpenIncident={(id) => {
                        selectIncident(id);
                        navigate("Incidents");
                      }}
                    />
                  )}
                  {view === "Settings" && (
                    <SettingsView
                      themeMode={themeMode}
                      accent={accent}
                      onMode={chooseMode}
                      onAccent={chooseAccent}
                      collapsed={collapsed}
                      onCollapsed={setCollapsed}
                      incidentCount={incidents.length}
                      onClearHistory={() => {
                        setIncidents([]);
                        setIncidentId("");
                      }}
                    />
                  )}
                </>
              )}
          </div>
          {showSkeleton && (
            <ViewSkeleton
              view={mode === "testnet" ? "Network setup" : view}
              incident={incident}
              incidentCount={incidents.length}
            />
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
      <CommandPalette dialog={palette} items={paletteItems} />
      <ScrollEffects />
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

/** The dashboard opens only with a connected wallet. */
export default function DashboardPage() {
  const ready = useWalletGate();
  return ready ? <Dashboard /> : <WalletGateScreen />;
}
