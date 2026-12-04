"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useConnection } from "wagmi";

/**
 * The dashboard requires a connected wallet. On load the wallet library
 * restores a previous session asynchronously, so "disconnected" is only
 * trusted after a short grace period; then we send the visitor to the
 * landing page to connect.
 */
export function useWalletGate() {
  const { status } = useConnection();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const latest = useRef(status);
  latest.current = status;
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (status !== "disconnected") return;
    const timer = setTimeout(() => {
      if (latest.current === "disconnected") router.replace("/");
    }, 700);
    return () => clearTimeout(timer);
  }, [status, router]);
  return mounted && status === "connected";
}

export function WalletGateScreen() {
  return (
    <main className="gate" aria-live="polite">
      <svg className="gate-mark" viewBox="0 0 32 36" fill="none" aria-hidden="true">
        <path d="M4 3h24v7H11v6H4V3Z" fill="currentColor" />
        <path d="M11 13h17v7H18v6h-7V13Z" fill="currentColor" opacity=".7" />
        <path d="M18 23h10v10H18V23Z" fill="currentColor" opacity=".45" />
      </svg>
      <p>Checking your wallet…</p>
      <noscript>
        <p>
          The dashboard needs a connected wallet. <a href="/">Go to start</a>
        </p>
      </noscript>
    </main>
  );
}
