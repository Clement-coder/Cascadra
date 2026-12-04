"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  Activity,
  CircleHelp,
  FlaskConical,
  GitBranch,
  Landmark,
  LayoutDashboard,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Avatar } from "@/components/avatar";

export type View =
  | "Overview"
  | "Dependencies"
  | "Incidents"
  | "Evaluation"
  | "Network setup"
  | "Vault"
  | "Governance"
  | "Wallet"
  | "Profile"
  | "Settings";

type NavItem = { title: View; icon: LucideIcon };

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Monitor",
    items: [
      { title: "Overview", icon: LayoutDashboard },
      { title: "Dependencies", icon: GitBranch },
      { title: "Incidents", icon: Activity },
      { title: "Evaluation", icon: FlaskConical },
    ],
  },
  {
    label: "Protect",
    items: [
      { title: "Vault", icon: ShieldCheck },
      { title: "Governance", icon: Landmark },
    ],
  },
  { label: "Network", items: [{ title: "Network setup", icon: Network }] },
  {
    label: "Account",
    items: [
      { title: "Wallet", icon: Wallet },
      { title: "Profile", icon: UserRound },
      { title: "Settings", icon: Settings },
    ],
  },
];

export const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
export const ACCOUNT_VIEWS: View[] = ["Wallet", "Profile", "Settings"];
/** Views that always read live contracts, so the Simulation/Testnet switch does not apply. */
export const LIVE_VIEWS: View[] = ["Vault", "Governance"];
export const sectionOf = (view: View) =>
  NAV_GROUPS.find((g) => g.items.some((i) => i.title === view))?.label ??
  "Monitor";

const SIDEBAR_KEY = "cascadra.sidebar";

/**
 * Collapsed state lives on <html data-sidebar> (set before paint by the
 * layout script), so the rail never flashes open on load.
 */
export function useSidebarCollapse() {
  const [collapsed, setCollapsed] = useState(false);
  useLayoutEffect(() => {
    setCollapsed(document.documentElement.dataset.sidebar === "collapsed");
  }, []);
  const set = (next: boolean) => {
    setCollapsed(next);
    const root = document.documentElement;
    if (next) root.dataset.sidebar = "collapsed";
    else delete root.dataset.sidebar;
    try {
      localStorage.setItem(SIDEBAR_KEY, next ? "collapsed" : "expanded");
    } catch {}
  };
  return [collapsed, set] as const;
}

function Logo() {
  return (
    <svg viewBox="0 0 32 36" fill="none" aria-hidden="true">
      <path d="M4 3h24v7H11v6H4V3Z" fill="currentColor" />
      <path d="M11 13h17v7H18v6h-7V13Z" fill="currentColor" opacity=".7" />
      <path d="M18 23h10v10H18V23Z" fill="currentColor" opacity=".45" />
    </svg>
  );
}

export function Sidebar({
  view,
  onNavigate,
  incidentCount,
  open,
  collapsed,
  onToggleCollapsed,
  onHelp,
  address,
  displayName,
  chainName,
}: {
  view: View;
  onNavigate: (view: View) => void;
  incidentCount: number;
  open: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onHelp: () => void;
  address?: string;
  displayName?: string;
  chainName?: string;
}) {
  const nav = useRef<HTMLElement>(null);
  const [indicator, setIndicator] = useState<{ y: number; h: number } | null>(
    null,
  );
  // The highlight glides to the active item; re-measured whenever the
  // nav's geometry changes (collapse, resize, font load).
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    const measure = () => {
      const active = el.querySelector<HTMLElement>("button.active");
      setIndicator(
        active ? { y: active.offsetTop, h: active.offsetHeight } : null,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);

  const short = address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "";
  return (
    <aside className={`sidebar ${open ? "open" : ""}`}>
      <div className="sidebar-head">
        <a className="brand" href="/" aria-label="Cascadra home">
          <span className="logo">
            <Logo />
          </span>
          <span className="sidebar-text brand-name">Cascadra</span>
          <span className="sidebar-text version-label">v2</span>
        </a>
        <button
          className="sidebar-collapse"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-keyshortcuts="Control+B Meta+B"
          title={`${collapsed ? "Expand" : "Collapse"} sidebar (Ctrl+B)`}
          onClick={onToggleCollapsed}
        >
          {collapsed ? (
            <PanelLeftOpen size={16} />
          ) : (
            <PanelLeftClose size={16} />
          )}
        </button>
      </div>

      <nav ref={nav} aria-label="Main navigation" className="sidebar-nav">
        <span
          className="nav-indicator"
          aria-hidden="true"
          style={
            indicator
              ? {
                  transform: `translateY(${indicator.y}px)`,
                  height: indicator.h,
                  opacity: 1,
                }
              : { opacity: 0 }
          }
        />
        {NAV_GROUPS.map((group) => (
          <div className="nav-group" key={group.label}>
            <span className="nav-label">
              <span className="sidebar-text">{group.label}</span>
            </span>
            {group.items.map((item) => (
              <button
                key={item.title}
                aria-label={item.title}
                aria-current={view === item.title ? "page" : undefined}
                className={view === item.title ? "active" : ""}
                data-tip={item.title}
                onClick={() => onNavigate(item.title)}
              >
                <item.icon size={17} />
                <span className="sidebar-text">{item.title}</span>
                {item.title === "Incidents" && incidentCount > 0 && (
                  <b>{incidentCount}</b>
                )}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <button
          className="sidebar-help"
          data-tip="Protocol reference"
          onClick={onHelp}
        >
          <CircleHelp size={17} />
          <span className="sidebar-text">Protocol reference</span>
        </button>
        {address && (
          <button
            className={`sidebar-user ${view === "Profile" ? "active" : ""}`}
            data-tip={displayName || short}
            aria-label={`Profile: ${displayName || short}`}
            onClick={() => onNavigate("Profile")}
          >
            <Avatar address={address} size={32} />
            <span className="sidebar-text sidebar-user-text">
              <strong>{displayName || short}</strong>
              <small>
                <i aria-hidden="true" />
                {chainName ?? "Connected"}
              </small>
            </span>
          </button>
        )}
      </div>
    </aside>
  );
}
