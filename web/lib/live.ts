import {
  createPublicClient,
  defineChain,
  http,
  keccak256,
  stringToHex,
  formatEther,
  isAddress,
  parseAbi,
  type Address,
  type Hex,
} from "viem";
import { baseSepolia, unichainSepolia } from "viem/chains";
import manifest from "../../deployments/testnet.json";
import { cascadraReactiveAbi } from "./abi";

// Static, public deployment addresses only. Private keys must never enter this file or NEXT_PUBLIC_*.
export type MarketKey = "ADAPTER" | "GUARDIAN_VAULT" | "GOVERNANCE_ESCALATOR";
export const deployments = manifest as unknown as {
  status: string;
  reactive: {
    chainId: number;
    address: Address | null;
    registry: Address | null;
    deploymentBlock: number | null;
  };
  markets: Record<
    MarketKey,
    { role: string; description: string; chainId: number; address: Address | null; receiver: Address | null }
  >;
  automation?: {
    watcher: Address | null;
    poker: Address | null;
    aavePool: Address | null;
    aaveAsset: Address | null;
  };
};
export const lasna = defineChain({
  id: 5318007,
  name: "Reactive Lasna",
  nativeCurrency: { name: "REACT", symbol: "REACT", decimals: 18 },
  rpcUrls: { default: { http: ["https://lasna-rpc.rnk.dev/"] } },
});
const clients = {
  84532: createPublicClient({
    chain: baseSepolia,
    transport: http(process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC),
  }),
  1301: createPublicClient({
    chain: unichainSepolia,
    transport: http(process.env.NEXT_PUBLIC_UNICHAIN_SEPOLIA_RPC),
  }),
  5318007: createPublicClient({
    chain: lasna,
    transport: http(process.env.NEXT_PUBLIC_REACTIVE_RPC),
  }),
};
export const marketKey = (id: MarketKey) =>
  keccak256(stringToHex(`MARKET_${id}`));
export const explorer = (chainId: number) =>
  chainId === 84532
    ? "https://sepolia.basescan.org"
    : chainId === 1301
      ? "https://sepolia.uniscan.xyz"
      : "https://lasna.reactscan.net";
export type LiveContract = {
  name: string;
  chainId: number;
  address: Address;
  balance: string;
  hasCode: boolean;
  debt: string | null;
  reserves: string | null;
};
export type LiveEvent = {
  chainId: number;
  type: string;
  tx: Hex;
  block: string;
  incident: Hex | null;
};
export type LiveIncident = {
  id: Hex;
  status: number;
  pending: number;
  remaining: number;
  failures: number;
};
export async function readLiveSnapshot(): Promise<{
  contracts: LiveContract[];
  events: LiveEvent[];
  incidents: LiveIncident[];
  limitedHistory: boolean;
}> {
  const targets: { name: string; chainId: number; address: Address }[] = [];
  if (deployments.reactive.address)
    targets.push({
      name: "CascadraReactive",
      chainId: 5318007,
      address: deployments.reactive.address,
    });
  if (deployments.reactive.registry)
    targets.push({
      name: "DependencyRegistry",
      chainId: 5318007,
      address: deployments.reactive.registry,
    });
  for (const [id, market] of Object.entries(deployments.markets)) {
    if (market.address)
      targets.push({
        name: `Market ${id}`,
        chainId: market.chainId,
        address: market.address,
      });
    if (market.receiver)
      targets.push({
        name: `Receiver ${id}`,
        chainId: market.chainId,
        address: market.receiver,
      });
  }
  if (targets.length === 0)
    throw new Error(
      "No deployment addresses configured. Follow the deployment guide and update deployments/testnet.json.",
    );
  for (const chainId of new Set(targets.map((t) => t.chainId))) {
    const client = clients[chainId as keyof typeof clients];
    if (!client || (await client.getChainId()) !== chainId)
      throw new Error(`RPC chain does not match configured chain ${chainId}.`);
  }
  const contracts = await Promise.all(
    targets.map(async (target) => {
      if (!isAddress(target.address))
        throw new Error(`Invalid address for ${target.name}.`);
      const client = clients[target.chainId as keyof typeof clients];
      if (!client) throw new Error(`Unsupported chain ${target.chainId}.`);
      const [balance, code] = await Promise.all([
        client.getBalance({ address: target.address }),
        client.getBytecode({ address: target.address }),
      ]);
      let debt: string | null = null;
      let reserves: string | null = null;
      // Provider debt is a separate balance from native funds. Do not infer it from account balance.
      if (
        code &&
        code !== "0x" &&
        (target.name.startsWith("Receiver") ||
          target.name === "CascadraReactive")
      ) {
        const provider = await client.readContract({
          address: target.address,
          abi: [
            {
              type: "function",
              name: "_SERVICE_PROVIDER",
              stateMutability: "view",
              inputs: [],
              outputs: [{ type: "address" }],
            },
          ],
          functionName: "_SERVICE_PROVIDER",
        });
        const amount = await client.readContract({
          address: provider,
          abi: [
            {
              type: "function",
              name: "debt",
              stateMutability: "view",
              inputs: [{ type: "address" }],
              outputs: [{ type: "uint256" }],
            },
          ],
          functionName: "debt",
          args: [target.address],
        });
        debt = formatEther(amount);
        const credit = await client.readContract({
          address: provider,
          abi: [
            {
              type: "function",
              name: "reserves",
              stateMutability: "view",
              inputs: [{ type: "address" }],
              outputs: [{ type: "uint256" }],
            },
          ],
          functionName: "reserves",
          args: [target.address],
        });
        reserves = formatEther(credit);
      }
      return {
        ...target,
        balance: formatEther(balance),
        hasCode: !!code && code !== "0x",
        debt,
        reserves,
      };
    }),
  );
  const events: LiveEvent[] = [],
    incidents: LiveIncident[] = [];
  let limitedHistory = false;
  if (deployments.reactive.address) {
    const client = clients[5318007],
      toBlock = await client.getBlockNumber();
    const declaredStart =
      deployments.reactive.deploymentBlock === null
        ? toBlock > 999n
          ? toBlock - 999n
          : 0n
        : BigInt(deployments.reactive.deploymentBlock);
    const lower = toBlock > 4999n ? toBlock - 4999n : 0n;
    const fromBlock = declaredStart < lower ? lower : declaredStart;
    limitedHistory =
      declaredStart < lower || deployments.reactive.deploymentBlock === null;
    for (let start = fromBlock; start <= toBlock; start += 1000n) {
      const end = start + 999n < toBlock ? start + 999n : toBlock;
      const logs = await client.getContractEvents({
        address: deployments.reactive.address,
        abi: cascadraReactiveAbi,
        fromBlock: start,
        toBlock: end,
      });
      for (const log of logs)
        if (log.transactionHash) {
          const args = log.args as { incidentId?: Hex };
          events.push({
            chainId: 5318007,
            type: log.eventName ?? "Event",
            tx: log.transactionHash,
            block: log.blockNumber?.toString() ?? "",
            incident: args.incidentId ?? null,
          });
        }
    }
    const ids = [
      ...new Set(events.map((e) => e.incident).filter((id): id is Hex => !!id)),
    ].slice(-20);
    for (const id of ids) {
      const incident = await client.readContract({
        address: deployments.reactive.address,
        abi: cascadraReactiveAbi,
        functionName: "getIncident",
        args: [id],
      });
      incidents.push({
        id,
        status: incident.status,
        pending: Number(incident.pendingActions),
        remaining: Number(incident.remainingMarkets),
        failures: Number(incident.failures),
      });
    }
  }
  const destinationEvents = parseAbi([
    "event RiskDetected(bytes32 indexed incidentId, bytes32 indexed marketId, uint8 riskType, uint256 riskScore, uint256 timestamp)",
    "event ProtectionApplied(bytes32 indexed incidentId, bytes32 indexed marketId, bytes32 indexed actionId, uint8 actionType, uint256 sequence)",
    "event ActionAcknowledged(bytes32 indexed incidentId, bytes32 indexed marketId, bytes32 indexed actionId, uint8 result, uint256 sequence)",
  ]);
  // Separate destination block windows and explorer links preserve the actual chain of each receipt.
  for (const chainId of [84532, 1301] as const) {
    const addresses = targets
      .filter((t) => t.chainId === chainId)
      .map((t) => t.address);
    if (!addresses.length) continue;
    const client = clients[chainId];
    const end = await client.getBlockNumber();
    const logs = await client.getLogs({
      address: addresses,
      events: destinationEvents,
      fromBlock: end > 999n ? end - 999n : 0n,
      toBlock: end,
    });
    limitedHistory = true;
    for (const log of logs)
      if (log.transactionHash) {
        const args = log.args as { incidentId?: Hex; result?: number };
        events.push({
          chainId,
          type:
            log.eventName === "ActionAcknowledged"
              ? `${log.eventName} · ${args.result === 0 ? "applied" : "failed"}`
              : (log.eventName ?? "Event"),
          tx: log.transactionHash,
          block: log.blockNumber?.toString() ?? "",
          incident: args.incidentId ?? null,
        });
      }
  }
  return {
    contracts,
    events: [5318007, 84532, 1301].flatMap((id) =>
      events
        .filter((e) => e.chainId === id)
        .reverse()
        .slice(0, 20),
    ),
    incidents,
    limitedHistory,
  };
}

export type OnchainIncident = {
  id: Hex;
  origin: Hex;
  risk: number; // 0–1
  status: number;
  pending: number;
  remaining: number;
  failures: number;
  confirmed: number;
  rejected: number;
  block: bigint;
  tx: Hex;
};

export const INCIDENT_STATUS = [
  "None",
  "Active",
  "Contained",
  "Blocked",
  "Expired",
  "Cancelled",
] as const;

/**
 * Incidents recorded by CascadraReactive on Lasna, newest first. Returns
 * `configured: false` while the coordinator address is not in the manifest.
 */
export async function readOnchainIncidents(blocks = 20_000n): Promise<{
  configured: boolean;
  incidents: OnchainIncident[];
  fromBlock: bigint;
  limitedHistory: boolean;
}> {
  const address = deployments.reactive.address;
  if (!address)
    return { configured: false, incidents: [], fromBlock: 0n, limitedHistory: false };
  const client = clients[5318007];
  const head = await client.getBlockNumber();
  const window = head > blocks ? head - blocks : 0n;
  const declared =
    deployments.reactive.deploymentBlock === null
      ? window
      : BigInt(deployments.reactive.deploymentBlock);
  const fromBlock = declared > window ? declared : window;
  const created: { id: Hex; origin: Hex; risk: bigint; block: bigint; tx: Hex }[] = [];
  const verdicts = new Map<Hex, { confirmed: number; rejected: number }>();
  for (let start = fromBlock; start <= head; start += 1000n) {
    const end = start + 999n < head ? start + 999n : head;
    const logs = await client.getContractEvents({
      address,
      abi: cascadraReactiveAbi,
      fromBlock: start,
      toBlock: end,
    });
    for (const log of logs) {
      const args = log.args as {
        incidentId?: Hex;
        originMarket?: Hex;
        riskScore?: bigint;
        result?: number;
      };
      if (!args.incidentId) continue;
      if (log.eventName === "IncidentCreated" && log.transactionHash)
        created.push({
          id: args.incidentId,
          origin: args.originMarket ?? "0x",
          risk: args.riskScore ?? 0n,
          block: log.blockNumber ?? 0n,
          tx: log.transactionHash,
        });
      if (log.eventName === "AcknowledgementVerified") {
        const v = verdicts.get(args.incidentId) ?? { confirmed: 0, rejected: 0 };
        if (args.result === 0) v.confirmed++;
        else v.rejected++;
        verdicts.set(args.incidentId, v);
      }
    }
  }
  const latest = created.reverse().slice(0, 20);
  const incidents = await Promise.all(
    latest.map(async (c) => {
      const state = await client.readContract({
        address,
        abi: cascadraReactiveAbi,
        functionName: "getIncident",
        args: [c.id],
      });
      const v = verdicts.get(c.id) ?? { confirmed: 0, rejected: 0 };
      return {
        id: c.id,
        origin: c.origin,
        risk: Number(formatEther(c.risk)),
        status: Number(state.status),
        pending: Number(state.pendingActions),
        remaining: Number(state.remainingMarkets),
        failures: Number(state.failures),
        confirmed: v.confirmed,
        rejected: v.rejected,
        block: c.block,
        tx: c.tx,
      };
    }),
  );
  return {
    configured: true,
    incidents,
    fromBlock,
    limitedHistory: fromBlock > (deployments.reactive.deploymentBlock === null ? 0n : BigInt(deployments.reactive.deploymentBlock)),
  };
}
