"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Wallet } from "lucide-react";
import { useConnect, useConnection, useConnectors } from "wagmi";

const DASHBOARD = "/dashboard/";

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
    // The injected connector always exists; check for an actual wallet.
    const hasWallet =
      typeof window !== "undefined" &&
      "ethereum" in window &&
      Boolean((window as { ethereum?: unknown }).ethereum);
    if (!connectors[0] || !hasWallet) {
      setError("No browser wallet found. Install one to connect.");
      return;
    }
    try {
      await connect.mutateAsync({ connector: connectors[0] });
      router.push(DASHBOARD);
    } catch (err) {
      // EIP-1193 code 4001: the user declined in their wallet.
      const rejected =
        (err as { code?: number; cause?: { code?: number } })?.code === 4001 ||
        (err as { cause?: { code?: number } })?.cause?.code === 4001 ||
        /reject|denied/i.test(String((err as Error)?.message));
      setError(
        rejected
          ? "Connection request was declined in your wallet."
          : "Connection was not completed. Unlock your wallet and try again.",
      );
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
        <svg
          className="landing-mark"
          viewBox="0 0 32 36"
          fill="none"
          aria-hidden="true"
        >
          <path d="M4 3h24v7H11v6H4V3Z" fill="currentColor" />
          <path d="M11 13h17v7H18v6h-7V13Z" fill="currentColor" opacity=".7" />
          <path d="M18 23h10v10H18V23Z" fill="currentColor" opacity=".45" />
        </svg>
        <h1>
          Contain risk <span>before it cascades.</span>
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
          {error ? (
            <>
              {error}{" "}
              <a href={DASHBOARD}>Explore the simulation instead</a>
            </>
          ) : connection.address ? (
            `Connected as ${connection.address.slice(0, 6)}…${connection.address.slice(-4)}`
          ) : (
            "Base · Unichain · Reactive Network"
          )}
        </span>
      </div>
    </main>
  );
}
