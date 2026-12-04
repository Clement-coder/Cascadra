/**
 * Measures real end-to-end timing and cost from deployed contracts.
 *
 * For every RiskDetected event raised by the RiskAdapter (Base Sepolia), it finds
 * the matching ActionAcknowledged receipts on each destination receiver and records:
 *   - latency: destination receipt block time minus origin block time, in seconds
 *   - cost:    gasUsed × effectiveGasPrice of the origin and each receipt transaction
 *
 * Usage (after filling deployments/testnet.json):
 *   npm run measure
 * Optional environment: BASE_SEPOLIA_RPC, UNICHAIN_SEPOLIA_RPC (or the NEXT_PUBLIC_
 * variants), MEASURE_BLOCKS (how far back to scan, default 50000).
 * Writes reports/onchain-measurements.json. Read-only: sends no transactions.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  createPublicClient,
  formatEther,
  http,
  parseAbiItem,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { baseSepolia, unichainSepolia } from "viem/chains";

type Manifest = {
  markets: Record<
    string,
    { chainId: number; address: Address | null; receiver: Address | null }
  >;
};

const manifest: Manifest = JSON.parse(
  readFileSync("deployments/testnet.json", "utf8"),
);
const rpc = (name: string) =>
  process.env[name] || process.env[`NEXT_PUBLIC_${name}`] || undefined;
const clients: Record<number, PublicClient> = {
  84532: createPublicClient({ chain: baseSepolia, transport: http(rpc("BASE_SEPOLIA_RPC")) }) as PublicClient,
  1301: createPublicClient({ chain: unichainSepolia, transport: http(rpc("UNICHAIN_SEPOLIA_RPC")) }) as PublicClient,
};
const SCAN = BigInt(process.env.MEASURE_BLOCKS ?? 50_000);
const CHUNK = 2_000n;

const riskDetected = parseAbiItem(
  "event RiskDetected(bytes32 indexed incidentId, bytes32 indexed marketId, uint8 riskType, uint256 riskScore, uint256 timestamp)",
);
const acknowledged = parseAbiItem(
  "event ActionAcknowledged(bytes32 indexed incidentId, bytes32 indexed marketId, bytes32 indexed actionId, uint8 result, uint256 sequence)",
);

async function scan<T>(
  client: PublicClient,
  fetch: (from: bigint, to: bigint) => Promise<T[]>,
) {
  const head = await client.getBlockNumber();
  const floor = head > SCAN ? head - SCAN : 0n;
  const out: T[] = [];
  for (let from = floor; from <= head; from += CHUNK) {
    const to = from + CHUNK - 1n < head ? from + CHUNK - 1n : head;
    out.push(...(await fetch(from, to)));
  }
  return out;
}

const timeCache = new Map<string, number>();
async function blockTime(client: PublicClient, chainId: number, block: bigint) {
  const key = `${chainId}:${block}`;
  if (!timeCache.has(key))
    timeCache.set(key, Number((await client.getBlock({ blockNumber: block })).timestamp));
  return timeCache.get(key)!;
}

async function txCost(client: PublicClient, hash: Hex) {
  const r = await client.getTransactionReceipt({ hash });
  return { gasUsed: Number(r.gasUsed), costWei: (r.gasUsed * r.effectiveGasPrice).toString() };
}

const percentile = (values: number[], p: number) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};

function fetchAcks(chainId: number, receiver: Address) {
  const client = clients[chainId];
  return scan(client, (fromBlock, toBlock) =>
    client.getLogs({ address: receiver, event: acknowledged, fromBlock, toBlock }),
  );
}
type AckLog = Awaited<ReturnType<typeof fetchAcks>>[number];

async function main() {
  const adapter = manifest.markets.ADAPTER;
  if (!adapter?.address)
    throw new Error("ADAPTER address is not set in deployments/testnet.json.");
  const destinations = Object.entries(manifest.markets).filter(
    ([key, m]) => key !== "ADAPTER" && m.receiver,
  );
  if (!destinations.length)
    throw new Error("No destination receivers are set in deployments/testnet.json.");

  const origin = clients[adapter.chainId];
  const risks = await scan(origin, (fromBlock, toBlock) =>
    origin.getLogs({ address: adapter.address!, event: riskDetected, fromBlock, toBlock }),
  );
  console.log(`Found ${risks.length} RiskDetected event(s) on chain ${adapter.chainId}.`);

  const acks = new Map<string, { key: string; chainId: number; log: AckLog }[]>();
  for (const [key, m] of destinations) {
    for (const log of await fetchAcks(m.chainId, m.receiver!)) {
      const id = log.args.incidentId!;
      acks.set(id, [...(acks.get(id) ?? []), { key, chainId: m.chainId, log }]);
    }
  }

  const incidents = [];
  for (const risk of risks) {
    const id = risk.args.incidentId!;
    const originTime = await blockTime(origin, adapter.chainId, risk.blockNumber!);
    const originCost = await txCost(origin, risk.transactionHash!);
    const receipts = [];
    for (const { key, chainId, log } of acks.get(id) ?? []) {
      const client = clients[chainId];
      const time = await blockTime(client, chainId, log.blockNumber!);
      receipts.push({
        market: key,
        chainId,
        tx: log.transactionHash,
        result: log.args.result === 0 ? "applied" : "failed",
        latencySeconds: time - originTime,
        ...(await txCost(client, log.transactionHash!)),
      });
    }
    incidents.push({
      incidentId: id,
      riskScore: Number(formatEther(risk.args.riskScore!)),
      origin: { tx: risk.transactionHash, block: risk.blockNumber!.toString(), time: originTime, ...originCost },
      receipts,
    });
  }

  const latencies = incidents.flatMap((i) => i.receipts.map((r) => r.latencySeconds));
  const receiptGas = incidents.flatMap((i) => i.receipts.map((r) => r.gasUsed));
  const originGas = incidents.map((i) => i.origin.gasUsed);
  const report = {
    generatedAt: new Date().toISOString(),
    scannedBlocks: SCAN.toString(),
    trials: incidents.length,
    completeTrials: incidents.filter((i) => i.receipts.length === destinations.length).length,
    summary: {
      latencySeconds: { median: percentile(latencies, 50), p90: percentile(latencies, 90), max: percentile(latencies, 100) },
      originGas: { median: percentile(originGas, 50), max: percentile(originGas, 100) },
      receiptGas: { median: percentile(receiptGas, 50), max: percentile(receiptGas, 100) },
    },
    notes: [
      "Latency is measured between block timestamps on two chains, so it has whole-second resolution.",
      "Receipt transactions are submitted by the Reactive callback proxy; their cost is billed to the receiver.",
      "Reactive Network (Lasna) execution costs are not included; read them from the coordinator's provider debt on the Network setup page.",
    ],
    incidents,
  };
  writeFileSync("reports/onchain-measurements.json", JSON.stringify(report, null, 2) + "\n");
  console.log(
    `Wrote reports/onchain-measurements.json: ${report.trials} trial(s), ${report.completeTrials} complete, median latency ${report.summary.latencySeconds.median ?? "n/a"} s.`,
  );
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
