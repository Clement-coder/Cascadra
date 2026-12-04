"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Keyboard,
  LogOut,
  Monitor,
  Moon,
  Pencil,
  Sun,
  Trash2,
} from "lucide-react";
import { formatUnits } from "viem";
import {
  useBalance,
  useConnection,
  useDisconnect,
  useSwitchChain,
} from "wagmi";
import { baseSepolia, unichainSepolia } from "wagmi/chains";
import { Avatar } from "@/components/avatar";
import type { SimIncident } from "@/lib/simulation";

export const CHAINS = [
  { chain: baseSepolia, swatch: "base" },
  { chain: unichainSepolia, swatch: "unichain" },
] as const;

export const chainLabel = (id?: number) =>
  CHAINS.find((c) => c.chain.id === id)?.chain.name;

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/* ------------------------------------------------------------ Profile data */

const PROFILES_KEY = "cascadra.profiles";
type ProfileRecord = { name: string; since: number };

/** Display name + first-seen date, stored per address in this browser. */
export function useProfile(address?: string) {
  const [record, setRecord] = useState<ProfileRecord | null>(null);
  const key = address?.toLowerCase();
  useEffect(() => {
    if (!key) return setRecord(null);
    try {
      const all = JSON.parse(localStorage.getItem(PROFILES_KEY) || "{}");
      if (!all[key]) {
        all[key] = { name: "", since: Date.now() };
        localStorage.setItem(PROFILES_KEY, JSON.stringify(all));
      }
      setRecord(all[key]);
    } catch {
      setRecord({ name: "", since: Date.now() });
    }
  }, [key]);
  const setName = useCallback(
    (name: string) => {
      if (!key) return;
      setRecord((r) => {
        const next = { since: r?.since ?? Date.now(), name: name.trim() };
        try {
          const all = JSON.parse(localStorage.getItem(PROFILES_KEY) || "{}");
          all[key] = next;
          localStorage.setItem(PROFILES_KEY, JSON.stringify(all));
        } catch {}
        return next;
      });
    },
    [key],
  );
  return { name: record?.name ?? "", since: record?.since, setName };
}

/* --------------------------------------------------------------- Helpers */

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {}
      }}
    >
      {copied ? <Check size={15} /> : <Copy size={15} />}
      {copied ? "Copied" : label}
    </button>
  );
}

function Switch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <div className="setting-row">
      <div>
        <strong>{label}</strong>
        <span>{description}</span>
      </div>
      <button
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className="switch"
        onClick={() => onChange(!checked)}
      >
        <i />
      </button>
    </div>
  );
}

function Balance({ address, chainId }: { address: `0x${string}`; chainId: number }) {
  const { data, isLoading, isError } = useBalance({ address, chainId });
  if (isLoading) return <span className="muted-value">Loading…</span>;
  if (isError || !data) return <span className="muted-value">Unavailable</span>;
  const n = Number(formatUnits(data.value, data.decimals));
  return (
    <span className="balance-value">
      {n.toLocaleString(undefined, { maximumFractionDigits: 4 })}{" "}
      <small>{data.symbol}</small>
    </span>
  );
}

/* ---------------------------------------------------------------- Wallet */

export function WalletView() {
  const connection = useConnection();
  const disconnect = useDisconnect();
  const switchChain = useSwitchChain();
  const address = connection.address;
  if (!address) return null;
  const current = CHAINS.find((c) => c.chain.id === connection.chainId);
  const explorer = (current?.chain ?? baseSepolia).blockExplorers.default.url;
  return (
    <div className="account-stack">
      <section className="panel account-card">
        <div className="account-identity">
          <Avatar address={address} size={56} />
          <div>
            <span className="account-kicker">
              <i className="status-dot" aria-hidden="true" />
              Connected with MetaMask
            </span>
            <code className="account-address">{address}</code>
          </div>
        </div>
        <div className="account-actions">
          <CopyButton text={address} label="Copy address" />
          <a
            className="button"
            href={`${explorer}/address/${address}`}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink size={15} />
            View on explorer
          </a>
          <button
            className="button danger"
            onClick={() => disconnect.mutate({})}
          >
            <LogOut size={15} />
            Disconnect
          </button>
        </div>
      </section>

      <section className="panel">
        <div className="section-title">
          <h2>Networks</h2>
          <span className="count">
            {current ? `On ${current.chain.name}` : "Unsupported network"}
          </span>
        </div>
        <div className="network-rows">
          {CHAINS.map(({ chain, swatch }) => {
            const active = chain.id === connection.chainId;
            return (
              <div key={chain.id} className={`network-row ${active ? "active" : ""}`}>
                <span className={`network-swatch ${swatch}`} aria-hidden="true" />
                <div className="network-name">
                  <strong>{chain.name}</strong>
                  <code>Chain ID {chain.id}</code>
                </div>
                <Balance address={address} chainId={chain.id} />
                {active ? (
                  <span className="status success">Active</span>
                ) : (
                  <button
                    className="button"
                    disabled={switchChain.isPending}
                    onClick={() => switchChain.mutate({ chainId: chain.id })}
                  >
                    Switch
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {switchChain.error && (
          <p className="account-error" role="alert">
            Network switch was not completed in your wallet.
          </p>
        )}
      </section>
    </div>
  );
}

/* --------------------------------------------------------------- Profile */

export function ProfileView({
  profile,
  incidents,
  onOpenIncident,
}: {
  profile: ReturnType<typeof useProfile>;
  incidents: SimIncident[];
  onOpenIncident: (id: string) => void;
}) {
  const { address } = useConnection();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(profile.name);
  if (!address) return null;
  const contained = incidents.filter((i) => i.status === "contained").length;
  const open = incidents.filter(
    (i) => i.status === "active" || i.status === "blocked",
  ).length;
  const last = incidents[0];
  const stats = [
    { label: "Incidents simulated", value: String(incidents.length) },
    { label: "Contained", value: String(contained) },
    { label: "Open", value: String(open) },
    {
      label: "Last activity",
      value: last ? new Date(last.startedAt).toLocaleDateString() : "—",
    },
  ];
  const save = () => {
    profile.setName(draft);
    setEditing(false);
  };
  return (
    <div className="account-stack">
      <section className="panel account-card">
        <div className="account-identity">
          <Avatar address={address} size={72} />
          <div className="profile-name">
            {editing ? (
              <form
                className="profile-edit"
                onSubmit={(e) => {
                  e.preventDefault();
                  save();
                }}
              >
                <input
                  aria-label="Display name"
                  value={draft}
                  maxLength={32}
                  autoFocus
                  placeholder="Display name"
                  onChange={(e) => setDraft(e.target.value)}
                />
                <button className="button primary" type="submit">
                  Save
                </button>
                <button
                  className="button"
                  type="button"
                  onClick={() => {
                    setDraft(profile.name);
                    setEditing(false);
                  }}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <h2>
                {profile.name || short(address)}
                <button
                  className="icon-button"
                  aria-label="Edit display name"
                  onClick={() => {
                    setDraft(profile.name);
                    setEditing(true);
                  }}
                >
                  <Pencil size={14} />
                </button>
              </h2>
            )}
            <code className="account-address">{address}</code>
            <span className="account-meta">
              Position owner
              {profile.since &&
                ` · Member since ${new Date(profile.since).toLocaleDateString(undefined, { month: "long", year: "numeric" })}`}
            </span>
          </div>
        </div>
      </section>

      <section className="stat-grid" aria-label="Activity summary">
        {stats.map((s) => (
          <div className="panel stat" key={s.label}>
            <span>{s.label}</span>
            <strong>{s.value}</strong>
          </div>
        ))}
      </section>

      <section className="panel">
        <div className="section-title">
          <h2>Recent activity</h2>
          <span className="count">{Math.min(incidents.length, 5)} latest</span>
        </div>
        {incidents.length ? (
          <ul className="activity-list">
            {incidents.slice(0, 5).map((i) => (
              <li key={i.id}>
                <button onClick={() => onOpenIncident(i.id)}>
                  <code>{i.id}</code>
                  <span>{i.severity}% origin severity</span>
                  <span className={`status ${i.status === "contained" ? "success" : i.status === "active" ? "warning" : "danger"}`}>
                    {i.status}
                  </span>
                  <time>{new Date(i.startedAt).toLocaleString()}</time>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="account-empty">
            No simulations yet. Run one from the Overview to see it here.
          </p>
        )}
      </section>
    </div>
  );
}

/* -------------------------------------------------------------- Settings */

const ACCENTS = ["slate", "blue", "teal", "violet", "amber", "rose"] as const;
const MOTION_KEY = "cascadra.motion";

export function SettingsView<M extends string, A extends string>({
  themeMode,
  accent,
  onMode,
  onAccent,
  collapsed,
  onCollapsed,
  incidentCount,
  onClearHistory,
}: {
  themeMode: M;
  accent: A;
  onMode: (mode: M) => void;
  onAccent: (accent: A) => void;
  collapsed: boolean;
  onCollapsed: (next: boolean) => void;
  incidentCount: number;
  onClearHistory: () => void;
}) {
  const [reduced, setReduced] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    setReduced(document.documentElement.dataset.motion === "reduce");
  }, []);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);
  const setMotion = (next: boolean) => {
    setReduced(next);
    const root = document.documentElement;
    if (next) root.dataset.motion = "reduce";
    else delete root.dataset.motion;
    try {
      localStorage.setItem(MOTION_KEY, next ? "reduce" : "full");
    } catch {}
  };
  const modes = [
    { id: "light", label: "Light", icon: Sun },
    { id: "dark", label: "Dark", icon: Moon },
    { id: "system", label: "System", icon: Monitor },
  ] as const;
  return (
    <div className="account-stack">
      <section className="panel settings-section">
        <div className="section-title">
          <h2>Appearance</h2>
        </div>
        <div className="setting-row">
          <div>
            <strong>Theme</strong>
            <span>Follow your system, or pick light or dark.</span>
          </div>
          <div className="appearance-modes" role="radiogroup" aria-label="Theme">
            {modes.map((m) => (
              <button
                key={m.id}
                role="radio"
                aria-checked={themeMode === m.id}
                className={themeMode === m.id ? "active" : ""}
                onClick={() => onMode(m.id as unknown as M)}
              >
                <m.icon size={15} />
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div className="setting-row">
          <div>
            <strong>Accent colour</strong>
            <span>Used for highlights, charts and selection.</span>
          </div>
          <div className="appearance-accents" role="radiogroup" aria-label="Accent colour">
            {ACCENTS.map((a) => (
              <button
                key={a}
                role="radio"
                aria-checked={accent === a}
                aria-label={`${a[0].toUpperCase()}${a.slice(1)} accent colour`}
                className={`swatch swatch-${a} ${accent === a ? "active" : ""}`}
                onClick={() => onAccent(a as unknown as A)}
              >
                {accent === a && <Check size={13} />}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="panel settings-section">
        <div className="section-title">
          <h2>Interface</h2>
        </div>
        <Switch
          label="Collapsed sidebar"
          description="Show the navigation as a compact icon rail on wide screens."
          checked={collapsed}
          onChange={onCollapsed}
        />
        <Switch
          label="Reduce motion"
          description="Turn off loading, chart and scroll animations."
          checked={reduced}
          onChange={setMotion}
        />
      </section>

      <section className="panel settings-section">
        <div className="section-title">
          <h2>Keyboard shortcuts</h2>
          <Keyboard size={16} className="section-icon" />
        </div>
        <dl className="shortcut-list">
          <div>
            <dt>Search</dt>
            <dd><kbd>Ctrl</kbd><kbd>K</kbd> or <kbd>/</kbd></dd>
          </div>
          <div>
            <dt>Collapse or expand the sidebar</dt>
            <dd><kbd>Ctrl</kbd><kbd>B</kbd></dd>
          </div>
          <div>
            <dt>Close a dialog</dt>
            <dd><kbd>Esc</kbd></dd>
          </div>
        </dl>
      </section>

      <section className="panel settings-section">
        <div className="section-title">
          <h2>Data</h2>
        </div>
        <div className="setting-row">
          <div>
            <strong>Simulation history</strong>
            <span>
              {incidentCount} {incidentCount === 1 ? "incident" : "incidents"}{" "}
              stored in this browser only.
            </span>
          </div>
          <button
            className="button danger"
            disabled={!incidentCount}
            onClick={() => {
              if (!confirming) return setConfirming(true);
              setConfirming(false);
              onClearHistory();
            }}
          >
            <Trash2 size={15} />
            {confirming ? "Click again to clear" : "Clear history"}
          </button>
        </div>
      </section>
    </div>
  );
}
