import type { Connector } from "wagmi";

/** The app connects with MetaMask only (see app/providers.tsx). */
export function pickConnector(connectors: readonly Connector[]) {
  return connectors.find((c) => c.id === "metaMask") ?? connectors[0];
}

type Eip1193 = { isMetaMask?: boolean; providers?: Eip1193[] };

/** Whether MetaMask is installed in this browser. */
export function hasMetaMask() {
  if (typeof window === "undefined") return false;
  const eth = (window as { ethereum?: Eip1193 }).ethereum;
  if (!eth) return false;
  return Boolean(eth.isMetaMask || eth.providers?.some((p) => p.isMetaMask));
}

export const NO_METAMASK =
  "MetaMask was not found. Install the MetaMask extension, then reload this page.";

type WalletError = {
  code?: number;
  name?: string;
  shortMessage?: string;
  message?: string;
  cause?: WalletError;
};

function codeOf(err: WalletError | undefined): number | undefined {
  for (let e = err, i = 0; e && i < 5; e = e.cause, i++)
    if (typeof e.code === "number") return e.code;
}

/** A readable explanation of why a MetaMask request failed. */
export function walletErrorMessage(err: unknown) {
  const e = err as WalletError;
  const code = codeOf(e);
  const text = `${e?.name ?? ""} ${e?.shortMessage ?? ""} ${e?.message ?? ""}`;
  if (code === 4001 || /reject|denied|cancel/i.test(text))
    return "You declined the request in MetaMask.";
  if (code === -32002 || /already pending/i.test(text))
    return "MetaMask already has a request waiting. Click the MetaMask icon in your toolbar to approve it.";
  if (/ProviderNotFound|provider not found/i.test(text)) return NO_METAMASK;
  const detail = (e?.shortMessage ?? e?.message ?? "").split("\n")[0].trim();
  return detail
    ? `MetaMask could not connect: ${detail}`
    : "MetaMask did not connect. Unlock MetaMask and try again.";
}

/** Declined or already-pending requests are expected; anything else is logged. */
export function logWalletError(err: unknown) {
  const code = codeOf(err as WalletError);
  if (code === 4001 || code === -32002) return;
  console.warn("MetaMask connection failed", err);
}
