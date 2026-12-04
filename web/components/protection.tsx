"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  CircleCheck,
  ExternalLink,
  Gavel,
  Landmark,
  LockKeyhole,
  LockKeyholeOpen,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  formatEther,
  isAddress,
  isHex,
  parseEther,
  zeroAddress,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import {
  useConnection,
  usePublicClient,
  useReadContracts,
  useSwitchChain,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";
import {
  governanceEscalatorAbi,
  guardianVaultAbi,
  riskAdapterAbi,
} from "@/lib/abi";
import {
  INCIDENT_STATUS,
  deployments,
  explorer,
  readOnchainIncidents,
} from "@/lib/live";
import { logWalletError, walletErrorMessage } from "@/lib/wallet";
import { Sk } from "@/components/skeletons";

/* ------------------------------------------------------------------ chains */

const BASE = 84532;
const UNICHAIN = 1301;
export const SUPPORTED_CHAIN_IDS = [BASE, UNICHAIN];
const CHAIN_NAMES: Record<number, string> = {
  [BASE]: "Base Sepolia",
  [UNICHAIN]: "Unichain Sepolia",
  5318007: "Reactive Lasna",
};

const VAULT = deployments.markets.GUARDIAN_VAULT;
const GOV = deployments.markets.GOVERNANCE_ESCALATOR;
const ADAPTER = deployments.markets.ADAPTER;

const short = (value: string, head = 6, tail = 4) =>
  `${value.slice(0, head)}…${value.slice(-tail)}`;
const eth = (wei?: bigint, digits = 4) =>
  wei === undefined ? "—" : Number(formatEther(wei)).toFixed(digits);
const pct = (scaled?: bigint) =>
  scaled === undefined ? "—" : `${(Number(formatEther(scaled)) * 100).toFixed(1)}%`;

/** Shown when MetaMask is on a network Cascadra does not use. */
export function NetworkBanner() {
  const connection = useConnection();
  const switchChain = useSwitchChain();
  const [error, setError] = useState("");
  const id = connection.chainId;
  if (!connection.isConnected || !id || SUPPORTED_CHAIN_IDS.includes(id))
    return null;
  return (
    <div className="network-banner" role="alert">
      <TriangleAlert size={17} />
      <div>
        <strong>MetaMask is on an unsupported network</strong>
        <span>
          {error ||
            `Chain ${id} is not used by Cascadra. Switch to Base Sepolia to use your vault, or Unichain Sepolia for governance.`}
        </span>
      </div>
      <button
        className="button primary"
        disabled={switchChain.isPending}
        onClick={async () => {
          setError("");
          try {
            await switchChain.mutateAsync({ chainId: BASE });
          } catch (e) {
            logWalletError(e);
            setError(walletErrorMessage(e));
          }
        }}
      >
        {switchChain.isPending ? "Switching…" : "Switch to Base Sepolia"}
      </button>
    </div>
  );
}

/* --------------------------------------------------------------- tx helper */

const REVERTS: [RegExp, string][] = [
  [/WithdrawalsLocked/, "Withdrawals are locked by Cascadra while risk is elevated."],
  [/DepositsLocked/, "Deposits are locked while risk is elevated."],
  [/\bPaused\b/, "The vault is paused after an emergency. The owner must recover it first."],
  [/TimelockActive/, "The timelock has not ended yet."],
  [/AlreadyFinalised/, "This proposal was already executed or vetoed."],
  [/ExecutionFailed/, "The proposal's target call reverted."],
  [/OwnableUnauthorizedAccount/, "Only the contract owner can do this."],
  [/insufficient funds/i, "Not enough ETH in your wallet to cover the amount and gas."],
];

function txErrorMessage(err: unknown, invalidInput?: string) {
  const text = `${(err as { shortMessage?: string })?.shortMessage ?? ""} ${(err as Error)?.message ?? ""}`;
  for (const [re, msg] of REVERTS) if (re.test(text)) return msg;
  if (invalidInput && /InvalidInput/.test(text)) return invalidInput;
  return walletErrorMessage(err).replace(
    "MetaMask could not connect",
    "Transaction failed",
  );
}

type WriteParams = Parameters<ReturnType<typeof useWriteContract>["mutateAsync"]>[0];

/** Sends one transaction at a time on a fixed chain and tracks its receipt. */
function useTx(chainId: number, onConfirmed: () => void) {
  const write = useWriteContract();
  const [hash, setHash] = useState<Hex>();
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const receipt = useWaitForTransactionReceipt({ hash, chainId });
  const status = receipt.data?.status;
  useEffect(() => {
    if (status === "success") onConfirmed();
    if (status === "reverted") setError("The transaction reverted on-chain.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  const send = async (
    what: string,
    params: { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint },
    invalidInput?: string,
  ) => {
    setError("");
    setHash(undefined);
    setLabel(what);
    try {
      setHash(await write.mutateAsync({ ...params, chainId } as unknown as WriteParams));
    } catch (e) {
      logWalletError(e);
      setError(txErrorMessage(e, invalidInput));
    }
  };
  const busy = write.isPending || (!!hash && receipt.isLoading);
  return {
    send,
    busy,
    view: (
      <TxStatus
        chainId={chainId}
        label={label}
        hash={hash}
        signing={write.isPending}
        waiting={!!hash && receipt.isLoading}
        done={status === "success"}
        error={error}
        onDismiss={() => {
          setError("");
          setHash(undefined);
        }}
      />
    ),
  };
}

function TxStatus({
  chainId,
  label,
  hash,
  signing,
  waiting,
  done,
  error,
  onDismiss,
}: {
  chainId: number;
  label: string;
  hash?: Hex;
  signing: boolean;
  waiting: boolean;
  done: boolean;
  error: string;
  onDismiss: () => void;
}) {
  if (!signing && !waiting && !done && !error) return null;
  const link = hash && (
    <a href={`${explorer(chainId)}/tx/${hash}`} target="_blank" rel="noreferrer">
      View transaction <ExternalLink size={12} />
    </a>
  );
  return (
    <div
      className={`tx-status ${error ? "error" : done ? "done" : ""}`}
      role={error ? "alert" : "status"}
    >
      {error ? (
        <TriangleAlert size={15} />
      ) : done ? (
        <CircleCheck size={15} />
      ) : (
        <span className="tx-spinner" aria-hidden="true" />
      )}
      <span>
        {error
          ? error
          : signing
            ? `${label}: confirm in MetaMask…`
            : waiting
              ? `${label}: waiting for the block…`
              : `${label}: confirmed.`}
      </span>
      {!error && link}
      {(error || done) && (
        <button className="icon-button" aria-label="Dismiss" onClick={onDismiss}>
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/** Replaces an action with a network switch when MetaMask is elsewhere. */
function OnChain({
  chainId,
  children,
}: {
  chainId: number;
  children: React.ReactNode;
}) {
  const connection = useConnection();
  const switchChain = useSwitchChain();
  if (connection.chainId === chainId) return <>{children}</>;
  return (
    <button
      className="button"
      disabled={switchChain.isPending}
      onClick={() =>
        switchChain.mutateAsync({ chainId }).catch(logWalletError)
      }
    >
      Switch to {CHAIN_NAMES[chainId]}
    </button>
  );
}

function NotDeployed({
  icon: Icon,
  title,
  text,
}: {
  icon: typeof ShieldCheck;
  title: string;
  text: string;
}) {
  return (
    <section className="panel empty-state">
      <span className="empty-icon">
        <Icon size={22} />
      </span>
      <h2>{title}</h2>
      <p>{text}</p>
      <p className="empty-hint">
        Add its address to <code>deployments/testnet.json</code> after following
        the deployment guide.
      </p>
    </section>
  );
}

/* ---------------------------------------------------------- event history */

type LogItem = {
  name: string;
  args: Record<string, unknown>;
  block: bigint;
  tx: Hex;
};

/** Recent events of one contract, newest first, scanning back in chunks. */
function useRecentEvents(
  chainId: number,
  address: Address | null,
  abi: Abi,
  refreshKey: number,
  maxBlocks = 20_000n,
) {
  const client = usePublicClient({ chainId });
  return useQuery({
    queryKey: ["events", chainId, address, refreshKey],
    enabled: !!address && !!client,
    staleTime: 30_000,
    queryFn: async () => {
      const items: LogItem[] = [];
      const head = await client!.getBlockNumber();
      const floor = head > maxBlocks ? head - maxBlocks : 0n;
      for (let end = head; end >= floor && items.length < 20; ) {
        const start = end > floor + 1999n ? end - 1999n : floor;
        const logs = await client!.getContractEvents({
          address: address!,
          abi,
          fromBlock: start,
          toBlock: end,
        });
        for (const log of logs.reverse())
          if (log.transactionHash)
            items.push({
              name: (log as { eventName?: string }).eventName ?? "Event",
              args: ((log as { args?: Record<string, unknown> }).args ?? {}),
              block: log.blockNumber ?? 0n,
              tx: log.transactionHash,
            });
        if (start === floor) break;
        end = start - 1n;
      }
      return items.slice(0, 20);
    },
  });
}

/* -------------------------------------------------------------- risk source */

const TIER_NAMES = ["Monitor", "Tier 1 · Restrict", "Tier 1 + Tier 2", "Emergency"];
const tierOf = (score: number) =>
  score >= 0.75 ? 3 : score >= 0.5 ? 2 : score >= 0.25 ? 1 : 0;

function RiskSource() {
  const address = ADAPTER.address;
  const [refresh, setRefresh] = useState(0);
  const base = { address: address ?? zeroAddress, abi: riskAdapterAbi, chainId: BASE } as const;
  const reads = useReadContracts({
    contracts: [
      { ...base, functionName: "aavePool" },
      { ...base, functionName: "aaveAsset" },
      { ...base, functionName: "currentRisk" },
      { ...base, functionName: "lastUtilization" },
      { ...base, functionName: "lastObservedAt" },
      { ...base, functionName: "riskFloor" },
      { ...base, functionName: "alertThreshold" },
      { ...base, functionName: "incidentNonce" },
      { ...base, functionName: "observe" },
    ],
    query: { enabled: !!address, refetchInterval: 20_000 },
  });
  const tx = useTx(BASE, () => {
    reads.refetch();
    setRefresh((n) => n + 1);
  });
  if (!address) return null;
  const [pool, asset, risk, , observedAt, floor, threshold, nonce, live] =
    reads.data ?? [];
  const automatic =
    pool?.status === "success" && pool.result !== zeroAddress;
  const preview =
    live?.status === "success"
      ? (live.result as readonly [bigint, bigint])
      : undefined;
  const score = preview ? Number(formatEther(preview[1])) : undefined;
  return (
    <section className="panel" aria-labelledby="risk-source-title">
      <div className="section-title">
        <h2 id="risk-source-title">What Cascadra is watching</h2>
        <span className={`status ${automatic ? "success" : "neutral"}`}>
          {automatic ? "Automatic · Aave V3" : "Manual reports"}
        </span>
      </div>
      {reads.isLoading ? (
        <div className="risk-source-body">
          <Sk w="60%" h={14} />
          <Sk w="40%" h={14} />
        </div>
      ) : automatic ? (
        <div className="risk-source-body">
          <div className="risk-readout">
            <div>
              <span>Aave utilization now</span>
              <strong>{preview ? pct(preview[0]) : "—"}</strong>
            </div>
            <div>
              <span>Risk score now</span>
              <strong>{preview ? pct(preview[1]) : "—"}</strong>
            </div>
            <div>
              <span>Response</span>
              <strong>{score === undefined ? "—" : TIER_NAMES[tierOf(score)]}</strong>
            </div>
          </div>
          {preview && (
            <div
              className="risk-bar"
              role="meter"
              aria-label="Risk score"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((score ?? 0) * 100)}
            >
              <span style={{ width: `${(score ?? 0) * 100}%` }} />
              {[25, 50, 75].map((t) => (
                <i key={t} style={{ left: `${t}%` }} />
              ))}
            </div>
          )}
          <p className="muted-note">
            Reserve <code>{short(String(asset?.result ?? ""))}</code> on pool{" "}
            <code>{short(String(pool?.result ?? ""))}</code>. Utilization up to{" "}
            {pct(floor?.result as bigint)} counts as normal; incidents start at a{" "}
            {pct(threshold?.result as bigint)} score. Last on-chain reading{" "}
            {observedAt?.result
              ? new Date(Number(observedAt.result) * 1000).toLocaleString()
              : "never"}{" "}
            · recorded {pct(risk?.result as bigint)} · {String(nonce?.result ?? 0)}{" "}
            incidents raised.
          </p>
          <div className="account-actions">
            <OnChain chainId={BASE}>
              <button
                className="button"
                disabled={tx.busy}
                onClick={() =>
                  tx.send("Check Aave now", {
                    address,
                    abi: riskAdapterAbi,
                    functionName: "poke",
                  } as const)
                }
              >
                <Activity size={15} />
                Check Aave now
              </button>
            </OnChain>
          </div>
          {tx.view}
        </div>
      ) : (
        <p className="account-empty">
          The RiskAdapter is not connected to an Aave reserve, so scores are
          reported by its owner. Set <code>AAVE_POOL</code> and{" "}
          <code>AAVE_ASSET</code> when deploying to make it automatic.
        </p>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------- Vault */

const VAULT_EVENT_TEXT: Record<string, (a: Record<string, unknown>) => string> = {
  Deposited: (a) => `Deposit of ${eth(a.amount as bigint)} ETH`,
  Withdrawn: (a) => `Withdrawal of ${eth(a.amount as bigint)} ETH`,
  MarketProtectionApplied: (a) =>
    `Cascadra applied: ${ACTION_NAMES[Number(a.actionType)] ?? "action"}`,
  MarketRecovered: () => "Owner cleared all restrictions",
  ReceiverUpdated: () => "Protection receiver connected",
  OwnershipTransferred: () => "Vault created",
};

const ACTION_NAMES = [
  "Monitor",
  "Restrict borrowing",
  "Reduce collateral cap",
  "Restrict deposits",
  "Restrict affected operations",
  "Emergency pause",
];

export function VaultView() {
  const address = VAULT.address;
  const connection = useConnection();
  const [refresh, setRefresh] = useState(0);
  const [depositAmount, setDepositAmount] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const base = { address: address ?? zeroAddress, abi: guardianVaultAbi, chainId: BASE } as const;
  const reads = useReadContracts({
    contracts: [
      { ...base, functionName: "balance" },
      { ...base, functionName: "owner" },
      { ...base, functionName: "withdrawalsLocked" },
      { ...base, functionName: "depositsLocked" },
      { ...base, functionName: "paused" },
      { ...base, functionName: "exposureCapBps" },
      { ...base, functionName: "authorisedReceiver" },
    ],
    query: { enabled: !!address, refetchInterval: 15_000 },
  });
  const events = useRecentEvents(BASE, address, guardianVaultAbi as Abi, refresh);
  const tx = useTx(BASE, () => {
    reads.refetch();
    setRefresh((n) => n + 1);
    setDepositAmount("");
    setWithdrawAmount("");
  });

  if (!address)
    return (
      <div className="account-stack">
        <NotDeployed
          icon={ShieldCheck}
          title="Guardian Vault is not deployed yet"
          text="Your Tier 1 vault holds the funds Cascadra protects. Once it is deployed on Base Sepolia you can deposit, withdraw and watch its restrictions here."
        />
      </div>
    );

  const [balance, owner, wLocked, dLocked, paused, cap, receiver] =
    reads.data?.map((r) => r.result) ?? [];
  const failed = reads.data?.some((r) => r.status === "failure");
  const isOwner =
    !!connection.address &&
    typeof owner === "string" &&
    owner.toLowerCase() === connection.address.toLowerCase();
  const capBps = cap === undefined ? undefined : Number(cap);
  const withdrawable =
    typeof balance === "bigint" && capBps !== undefined
      ? (balance * BigInt(capBps)) / 10_000n
      : undefined;
  const restricted = !!(wLocked || dLocked || paused || (capBps ?? 10_000) < 10_000);
  const state = paused
    ? { tone: "danger", text: "Emergency: paused", icon: ShieldAlert }
    : restricted
      ? { tone: "warning", text: "Restricted by Cascadra", icon: LockKeyhole }
      : { tone: "success", text: "Protected · no restrictions", icon: ShieldCheck };

  const parse = (value: string) => {
    try {
      const wei = parseEther(value);
      return wei > 0n ? wei : undefined;
    } catch {
      return undefined;
    }
  };
  const depositWei = parse(depositAmount);
  const withdrawWei = parse(withdrawAmount);

  return (
    <div className="account-stack">
      <RiskSource />

      <section className="panel vault-card">
        {reads.isLoading ? (
          <div className="vault-summary">
            <Sk w={120} h={14} />
            <Sk w={200} h={36} />
            <Sk w={260} h={14} />
          </div>
        ) : failed ? (
          <div className="alert" role="alert">
            <TriangleAlert size={17} />
            <span>Could not read the vault on Base Sepolia. Check the RPC and address.</span>
          </div>
        ) : (
          <div className="vault-summary">
            <span className={`status ${state.tone}`}>{state.text}</span>
            <div className="vault-balance">
              <strong>{eth(balance as bigint)}</strong>
              <span>ETH in vault</span>
            </div>
            <p className="muted-note">
              <a
                href={`${explorer(BASE)}/address/${address}`}
                target="_blank"
                rel="noreferrer"
              >
                <code>{short(address, 8, 6)}</code> <ExternalLink size={12} />
              </a>{" "}
              · Owner{" "}
              {isOwner ? "is you" : <code>{short(String(owner ?? ""))}</code>}
              {receiver === zeroAddress && " · Not yet connected to Cascadra"}
            </p>
          </div>
        )}
        <dl className="restriction-grid">
          <div>
            <dt>Withdrawals</dt>
            <dd className={wLocked ? "locked" : ""}>
              {wLocked ? <LockKeyhole size={15} /> : <LockKeyholeOpen size={15} />}
              {wLocked ? "Locked" : "Open"}
            </dd>
          </div>
          <div>
            <dt>Deposits</dt>
            <dd className={dLocked ? "locked" : ""}>
              {dLocked ? <LockKeyhole size={15} /> : <LockKeyholeOpen size={15} />}
              {dLocked ? "Locked" : "Open"}
            </dd>
          </div>
          <div>
            <dt>Exposure cap</dt>
            <dd className={(capBps ?? 10_000) < 10_000 ? "locked" : ""}>
              {capBps === undefined ? "—" : `${capBps / 100}%`}
            </dd>
          </div>
          <div>
            <dt>Withdrawable now</dt>
            <dd>{wLocked || paused ? "0.0000" : eth(withdrawable)} ETH</dd>
          </div>
        </dl>
      </section>

      <div className="vault-actions">
        <section className="panel">
          <div className="section-title">
            <h2>Deposit</h2>
            <ArrowDownToLine size={16} className="section-icon" />
          </div>
          <form
            className="amount-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (depositWei)
                tx.send("Deposit", {
                  address,
                  abi: guardianVaultAbi,
                  functionName: "deposit",
                  value: depositWei,
                } as const);
            }}
          >
            <label>
              <span>Amount</span>
              <span className="amount-input">
                <input
                  inputMode="decimal"
                  placeholder="0.0"
                  aria-label="Deposit amount in ETH"
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value.trim())}
                />
                <em>ETH</em>
              </span>
            </label>
            <OnChain chainId={BASE}>
              <button
                className="button primary"
                disabled={!depositWei || tx.busy || !!dLocked || !!paused}
              >
                Deposit
              </button>
            </OnChain>
            <small>
              {dLocked || paused
                ? "Deposits are locked while risk is elevated."
                : "Anyone can add funds. Only the owner can withdraw."}
            </small>
          </form>
        </section>

        <section className="panel">
          <div className="section-title">
            <h2>Withdraw</h2>
            <ArrowUpFromLine size={16} className="section-icon" />
          </div>
          <form
            className="amount-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (withdrawWei)
                tx.send(
                  "Withdraw",
                  {
                    address,
                    abi: guardianVaultAbi,
                    functionName: "withdraw",
                    args: [withdrawWei],
                  } as const,
                  "That is more than the exposure cap allows right now.",
                );
            }}
          >
            <label>
              <span>Amount</span>
              <span className="amount-input">
                <input
                  inputMode="decimal"
                  placeholder="0.0"
                  aria-label="Withdraw amount in ETH"
                  value={withdrawAmount}
                  disabled={!isOwner}
                  onChange={(e) => setWithdrawAmount(e.target.value.trim())}
                />
                <button
                  type="button"
                  className="max-button"
                  disabled={!isOwner || !withdrawable}
                  onClick={() =>
                    withdrawable && setWithdrawAmount(formatEther(withdrawable))
                  }
                >
                  Max
                </button>
              </span>
            </label>
            <OnChain chainId={BASE}>
              <button
                className="button primary"
                disabled={
                  !isOwner ||
                  !withdrawWei ||
                  tx.busy ||
                  !!wLocked ||
                  !!paused ||
                  (withdrawable !== undefined && withdrawWei > withdrawable)
                }
              >
                Withdraw
              </button>
            </OnChain>
            <small>
              {!isOwner
                ? "Only the vault owner can withdraw."
                : wLocked || paused
                  ? "Withdrawals are locked by Cascadra."
                  : withdrawWei && withdrawable !== undefined && withdrawWei > withdrawable
                    ? "More than the exposure cap allows."
                    : "Funds go to the owner's address."}
            </small>
          </form>
        </section>
      </div>

      {tx.view}

      {isOwner && restricted && (
        <section className="panel">
          <div className="setting-row">
            <div>
              <strong>Clear restrictions</strong>
              <span>
                When the incident is over, unlock withdrawals and deposits and
                restore the full exposure cap.
              </span>
            </div>
            <OnChain chainId={BASE}>
              <button
                className="button"
                disabled={tx.busy}
                onClick={() =>
                  tx.send("Recover vault", {
                    address,
                    abi: guardianVaultAbi,
                    functionName: "recover",
                  } as const)
                }
              >
                <RotateCcw size={15} />
                Recover vault
              </button>
            </OnChain>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="section-title">
          <h2>Vault activity</h2>
          <span className="count">Recent blocks</span>
        </div>
        {events.isLoading ? (
          <div className="risk-source-body">
            <Sk w="70%" h={14} />
            <Sk w="50%" h={14} />
          </div>
        ) : events.isError ? (
          <p className="account-empty">Could not load vault events from Base Sepolia.</p>
        ) : events.data?.length ? (
          <ul className="activity-list">
            {events.data.map((e) => (
              <li key={`${e.tx}-${e.name}`}>
                <a
                  className="activity-row"
                  href={`${explorer(BASE)}/tx/${e.tx}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span>{VAULT_EVENT_TEXT[e.name]?.(e.args) ?? e.name}</span>
                  <code>#{e.block.toString()}</code>
                  <ExternalLink size={13} />
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="account-empty">No vault activity in recent blocks.</p>
        )}
      </section>
    </div>
  );
}

/* --------------------------------------------------------------- Governance */

type Proposal = {
  incidentId: Hex;
  actionType: number;
  sequence: bigint;
  timelockExpiry: bigint;
  target: Address;
  payload: Hex;
  description: string;
  executed: boolean;
  vetoed: boolean;
};

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function countdown(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(sec).padStart(2, "0")}s`;
}

export function GovernanceView() {
  const address = GOV.address;
  const connection = useConnection();
  const now = useNow();
  const [editing, setEditing] = useState<number | null>(null);
  const [target, setTarget] = useState("");
  const [payload, setPayload] = useState("0x");
  const base = { address: address ?? zeroAddress, abi: governanceEscalatorAbi, chainId: UNICHAIN } as const;
  const head = useReadContracts({
    contracts: [
      { ...base, functionName: "proposalCount" },
      { ...base, functionName: "owner" },
    ],
    query: { enabled: !!address, refetchInterval: 20_000 },
  });
  const count = Number((head.data?.[0]?.result as bigint | undefined) ?? 0n);
  const owner = head.data?.[1]?.result as Address | undefined;
  const ids = Array.from({ length: Math.min(count, 20) }, (_, i) => count - i);
  const list = useReadContracts({
    contracts: ids.map((id) => ({
      ...base,
      functionName: "getProposal" as const,
      args: [BigInt(id)] as const,
    })),
    query: { enabled: !!address && ids.length > 0, refetchInterval: 20_000 },
  });
  const tx = useTx(UNICHAIN, () => {
    head.refetch();
    list.refetch();
    setEditing(null);
  });

  if (!address)
    return (
      <div className="account-stack">
        <NotDeployed
          icon={Landmark}
          title="Governance Escalator is not deployed yet"
          text="When risk reaches Tier 2, Cascadra files a proposal here instead of acting for the community. Proposals wait out a timelock (1 hour for emergencies, 24 hours otherwise) and the owner can veto them."
        />
      </div>
    );

  const isOwner =
    !!connection.address &&
    !!owner &&
    owner.toLowerCase() === connection.address.toLowerCase();
  const proposals = ids.map((id, i) => ({
    id,
    p: list.data?.[i]?.result as Proposal | undefined,
  }));
  const nowSec = now / 1000;
  const counts = proposals.reduce(
    (acc, { p }) => {
      if (!p) return acc;
      if (p.executed) acc.executed++;
      else if (p.vetoed) acc.vetoed++;
      else acc.open++;
      return acc;
    },
    { open: 0, executed: 0, vetoed: 0 },
  );

  return (
    <div className="account-stack">
      <section className="stat-grid" aria-label="Proposal summary">
        <div className="panel stat">
          <span>Proposals filed</span>
          <strong>{head.isLoading ? "—" : count}</strong>
        </div>
        <div className="panel stat">
          <span>Open</span>
          <strong>{counts.open}</strong>
        </div>
        <div className="panel stat">
          <span>Executed</span>
          <strong>{counts.executed}</strong>
        </div>
        <div className="panel stat">
          <span>Vetoed</span>
          <strong>{counts.vetoed}</strong>
        </div>
      </section>

      {tx.view}

      <section className="panel">
        <div className="section-title">
          <h2>Proposals</h2>
          <span className="count">
            {isOwner ? "You are the owner" : `Owner ${owner ? short(owner) : "—"}`}
          </span>
        </div>
        {head.isLoading || list.isLoading ? (
          <div className="risk-source-body">
            <Sk w="70%" h={14} />
            <Sk w="45%" h={14} />
          </div>
        ) : head.isError ? (
          <p className="account-empty">Could not read the escalator on Unichain Sepolia.</p>
        ) : !count ? (
          <p className="account-empty">
            No proposals yet. Cascadra files one here automatically when risk
            reaches Tier 2 (50% or more).
          </p>
        ) : (
          <ol className="proposal-list">
            {proposals.map(({ id, p }) => {
              if (!p)
                return (
                  <li key={id} className="proposal">
                    <Sk w="60%" h={14} />
                  </li>
                );
              const left = Number(p.timelockExpiry) - nowSec;
              const finalised = p.executed || p.vetoed;
              const hasTarget = p.target !== zeroAddress;
              const ready = !finalised && left <= 0 && hasTarget;
              const status = p.executed
                ? { tone: "success", text: "Executed" }
                : p.vetoed
                  ? { tone: "danger", text: "Vetoed" }
                  : left > 0
                    ? { tone: "warning", text: `Timelock · ${countdown(left)}` }
                    : hasTarget
                      ? { tone: "success", text: "Ready to execute" }
                      : { tone: "neutral", text: "Needs a target" };
              const emergency = p.actionType === 5;
              return (
                <li key={id} className="proposal">
                  <div className="proposal-head">
                    <span className="proposal-id">#{id}</span>
                    <strong>{p.description}</strong>
                    <span className={`status ${status.tone}`}>{status.text}</span>
                  </div>
                  <dl className="proposal-meta">
                    <div>
                      <dt>Severity</dt>
                      <dd>
                        {ACTION_NAMES[p.actionType]}
                        {emergency && " · 1 h timelock"}
                      </dd>
                    </div>
                    <div>
                      <dt>Incident</dt>
                      <dd>
                        <code>{short(p.incidentId, 10, 6)}</code>
                      </dd>
                    </div>
                    <div>
                      <dt>Executable</dt>
                      <dd>
                        {new Date(Number(p.timelockExpiry) * 1000).toLocaleString()}
                      </dd>
                    </div>
                    <div>
                      <dt>Target</dt>
                      <dd>
                        {hasTarget ? <code>{short(p.target)}</code> : "Not set by owner"}
                      </dd>
                    </div>
                  </dl>
                  {!finalised && (
                    <div className="proposal-actions">
                      <OnChain chainId={UNICHAIN}>
                        <button
                          className="button primary"
                          disabled={!ready || tx.busy}
                          title={
                            !hasTarget
                              ? "The owner must set a target first"
                              : left > 0
                                ? "Waiting for the timelock"
                                : undefined
                          }
                          onClick={() =>
                            tx.send(`Execute #${id}`, {
                              address,
                              abi: governanceEscalatorAbi,
                              functionName: "execute",
                              args: [BigInt(id)],
                            } as const)
                          }
                        >
                          <Gavel size={15} />
                          Execute
                        </button>
                        {isOwner && (
                          <>
                            <button
                              className="button"
                              disabled={tx.busy}
                              onClick={() => {
                                setEditing(editing === id ? null : id);
                                setTarget(hasTarget ? p.target : "");
                                setPayload(p.payload || "0x");
                              }}
                            >
                              {hasTarget ? "Change target" : "Set target"}
                            </button>
                            <button
                              className="button danger"
                              disabled={tx.busy}
                              onClick={() =>
                                tx.send(`Veto #${id}`, {
                                  address,
                                  abi: governanceEscalatorAbi,
                                  functionName: "veto",
                                  args: [BigInt(id)],
                                } as const)
                              }
                            >
                              Veto
                            </button>
                          </>
                        )}
                      </OnChain>
                    </div>
                  )}
                  {editing === id && isOwner && !finalised && (
                    <form
                      className="configure-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!isAddress(target) || !isHex(payload)) return;
                        tx.send(`Configure #${id}`, {
                          address,
                          abi: governanceEscalatorAbi,
                          functionName: "configureProposal",
                          args: [BigInt(id), target, payload],
                        } as const);
                      }}
                    >
                      <label>
                        <span>Target contract</span>
                        <input
                          value={target}
                          placeholder="0x…"
                          aria-label="Target contract address"
                          onChange={(e) => setTarget(e.target.value.trim())}
                        />
                      </label>
                      <label>
                        <span>Calldata</span>
                        <input
                          value={payload}
                          placeholder="0x"
                          aria-label="Calldata"
                          onChange={(e) => setPayload(e.target.value.trim())}
                        />
                      </label>
                      <small>
                        {target && !isAddress(target)
                          ? "Enter a valid contract address."
                          : !isHex(payload)
                            ? "Calldata must be hex, starting with 0x."
                            : "The community can review this before the timelock ends."}
                      </small>
                      <div className="account-actions">
                        <button
                          className="button primary"
                          disabled={!isAddress(target) || !isHex(payload) || tx.busy}
                        >
                          Save target
                        </button>
                        <button
                          type="button"
                          className="button"
                          onClick={() => setEditing(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------- on-chain incidents */

export function OnchainIncidents() {
  const query = useQuery({
    queryKey: ["onchain-incidents"],
    queryFn: () => readOnchainIncidents(),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const data = query.data;
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>On-chain incidents</h2>
          <p>Recorded by CascadraReactive on Reactive Lasna, with verified receipts.</p>
        </div>
        <button
          className="button"
          disabled={query.isFetching || data?.configured === false}
          onClick={() => query.refetch()}
        >
          <RotateCcw size={15} className={query.isFetching ? "spin" : ""} />
          Refresh
        </button>
      </div>
      {query.isLoading ? (
        <div className="risk-source-body">
          <Sk w="70%" h={14} />
          <Sk w="50%" h={14} />
        </div>
      ) : query.isError ? (
        <p className="account-empty">
          Could not read incidents from Reactive Lasna.{" "}
          {query.error instanceof Error ? query.error.message.split("\n")[0] : ""}
        </p>
      ) : !data?.configured ? (
        <p className="account-empty">
          Real incidents appear here once CascadraReactive is deployed. The
          incidents above are local simulations.
        </p>
      ) : !data.incidents.length ? (
        <p className="account-empty">
          No on-chain incidents
          {data.limitedHistory ? " in recent blocks" : " yet"}.
        </p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Incident</th>
                <th>Origin risk</th>
                <th>Status</th>
                <th>Receipts</th>
                <th>Pending</th>
                <th>Block</th>
              </tr>
            </thead>
            <tbody>
              {data.incidents.map((i) => {
                const status = INCIDENT_STATUS[i.status] ?? "Unknown";
                const tone =
                  status === "Contained"
                    ? "success"
                    : status === "Active"
                      ? "warning"
                      : status === "None"
                        ? "neutral"
                        : "danger";
                return (
                  <tr key={i.id}>
                    <td>
                      <a
                        href={`${explorer(5318007)}/tx/${i.tx}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <code>{short(i.id, 10, 6)}</code>
                      </a>
                    </td>
                    <td>{(i.risk * 100).toFixed(1)}%</td>
                    <td>
                      <span className={`status ${tone}`}>{status}</span>
                    </td>
                    <td>
                      {i.confirmed} verified
                      {i.rejected ? ` · ${i.rejected} failed` : ""}
                    </td>
                    <td>{i.pending}</td>
                    <td>
                      <code>{i.block.toString()}</code>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
