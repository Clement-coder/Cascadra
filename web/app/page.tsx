"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Wallet } from "lucide-react";
import { useConnect, useConnection, useConnectors } from "wagmi";
import {
  NO_METAMASK,
  hasMetaMask,
  logWalletError,
  pickConnector,
  walletErrorMessage,
} from "@/lib/wallet";

const DASHBOARD = "/dashboard/";
const NAME = "Cascadra";
const HEADLINE = ["Contain", "risk", "before", "it", "cascades."];

/** Landing: one centred hero, one action. Connecting opens the dashboard. */
export default function Landing() {
  const router = useRouter();
  const connection = useConnection();
  const connect = useConnect();
  const connectors = useConnectors();
  const [error, setError] = useState("");

  const enter = async () => {
    setError("");
    if (connection.isConnected) return router.push(DASHBOARD);
    const connector = pickConnector(connectors);
    if (!connector || !hasMetaMask()) {
      setError(NO_METAMASK);
      return;
    }
    try {
      await connect.mutateAsync({ connector });
      router.push(DASHBOARD);
    } catch (err) {
      // Already connected (e.g. a session that was still restoring): go in.
      if ((err as Error)?.name === "ConnectorAlreadyConnectedError")
        return router.push(DASHBOARD);
      logWalletError(err);
      setError(walletErrorMessage(err));
    }
  };

  const label = connection.isConnected
    ? "Open dashboard"
    : connect.isPending
      ? "Connecting…"
      : "Connect wallet";

  return (
    <main className="landing">
      <div className="landing-inner">
        <div className="landing-brand" role="img" aria-label={NAME}>
          <span className="landing-mark-wrap" aria-hidden="true">
            <i className="landing-ring" />
            <i className="landing-ring" />
            <svg className="landing-mark" viewBox="0 0 32 36" fill="none">
              <path className="b1" d="M4 3h24v7H11v6H4V3Z" fill="currentColor" />
              <path
                className="b2"
                d="M11 13h17v7H18v6h-7V13Z"
                fill="currentColor"
                opacity=".7"
              />
              <path
                className="b3"
                d="M18 23h10v10H18V23Z"
                fill="currentColor"
                opacity=".45"
              />
            </svg>
          </span>
          <span className="landing-word" aria-hidden="true">
            {NAME.split("").map((c, i) => (
              <span key={i} style={{ "--i": i } as React.CSSProperties}>
                {c}
              </span>
            ))}
          </span>
        </div>
        <h1 aria-label={HEADLINE.join(" ")}>
          {HEADLINE.map((w, i) => (
            <span
              key={w}
              aria-hidden="true"
              className={i >= 2 ? "muted" : undefined}
              style={{ "--i": i } as React.CSSProperties}
            >
              {w}
            </span>
          ))}
        </h1>
        <p>
          Cascadra watches DeFi risk across chains, protects your positions
          automatically and escalates severe events to governance.
        </p>
        <button
          className="button primary landing-cta"
          onClick={enter}
          disabled={connect.isPending}
        >
          <Wallet size={18} />
          {label}
          {connection.isConnected && <ArrowRight size={17} />}
        </button>
        <span className="landing-note" role={error ? "alert" : undefined}>
          {error
            ? error
            : connection.address
              ? `Connected as ${connection.address.slice(0, 6)}…${connection.address.slice(-4)}`
              : "Base · Unichain · Reactive Network"}
        </span>
      </div>
    </main>
  );
}
