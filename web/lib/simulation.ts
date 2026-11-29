/** Deterministic browser demonstration of Cascadra v2. Never submits transactions. */
export const SCALE = 10n ** 18n;
export const ACTIONS = [
  "Monitor",
  "Restrict borrowing",
  "Reduce collateral capacity",
  "Restrict deposits",
  "Restrict affected operations",
  "Emergency pause",
] as const;
export type MarketId = "A" | "B" | "C" | "D" | "E" | "F";
export type DependencyKind =
  "Collateral" | "Liquidity" | "Oracle" | "Secondary market";
export type Market = {
  id: MarketId;
  name: string;
  asset: string;
  chain: "Base Sepolia" | "Unichain Sepolia";
  role: string;
  supported: number;
};
export type Edge = {
  source: MarketId;
  destination: MarketId;
  kind: DependencyKind;
  weight: number;
  sensitivity: number;
  enabled: boolean;
};
export const MARKETS: Market[] = [
  {
    id: "A",
    name: "RiskAdapter",
    asset: "Aave utilization",
    chain: "Base Sepolia",
    role: "Origin trigger",
    supported: 63,
  },
  {
    id: "B",
    name: "Guardian Vault",
    asset: "ETH (personal vault)",
    chain: "Base Sepolia",
    role: "Tier 1 — personal protection",
    supported: 63,
  },
  {
    id: "C",
    name: "Governance Escalator",
    asset: "Community timelock",
    chain: "Unichain Sepolia",
    role: "Tier 2 — community escalation",
    supported: 63,
  },
  {
    id: "D",
    name: "Secondary vault",
    asset: "USDC",
    chain: "Unichain Sepolia",
    role: "Oracle dependency",
    supported: 63,
  },
  {
    id: "E",
    name: "Unrelated market",
    asset: "USDC",
    chain: "Base Sepolia",
    role: "Unrelated control",
    supported: 63,
  },
  {
    id: "F",
    name: "Downstream escalator",
    asset: "Community timelock",
    chain: "Unichain Sepolia",
    role: "Secondary escalation",
    supported: 63,
  },
];
export const DEFAULT_EDGES: Edge[] = [
  {
    source: "A",
    destination: "B",
    kind: "Collateral",
    weight: 90,
    sensitivity: 90,
    enabled: true,
  },
  {
    source: "B",
    destination: "C",
    kind: "Liquidity",
    weight: 80,
    sensitivity: 90,
    enabled: true,
  },
  {
    source: "A",
    destination: "D",
    kind: "Oracle",
    weight: 40,
    sensitivity: 80,
    enabled: true,
  },
  {
    source: "C",
    destination: "F",
    kind: "Secondary market",
    weight: 70,
    sensitivity: 80,
    enabled: true,
  },
];
export type ActionStatus =
  "pending" | "awaiting acknowledgement" | "confirmed" | "failed" | "expired";
export type SimAction = {
  id: string;
  market: MarketId;
  type: number;
  sequence: number;
  deadline: number;
  status: ActionStatus;
};
export type SimEvent = {
  id: number;
  at: number;
  type: string;
  market: MarketId;
  detail: string;
  tone: "info" | "success" | "warning" | "danger";
};
export type SimIncident = {
  id: string;
  startedAt: number;
  finishedAt?: number;
  severity: number;
  status: "active" | "contained" | "blocked" | "expired";
  edges: Edge[];
  planned: MarketId[];
  risks: Partial<Record<MarketId, string>>;
  depths: Partial<Record<MarketId, number>>;
  completed: MarketId[];
  actions: SimAction[];
  events: SimEvent[];
  failure: "none" | "revert" | "funding" | "missing ack";
};
export const riskNumber = (value?: string) =>
  value ? Number(value) / Number(SCALE) : 0;
export const percent = (value?: string) =>
  value === undefined ? "—" : `${(riskNumber(value) * 100).toFixed(1)}%`;
export function selectAction(
  risk: bigint,
  kind: DependencyKind,
  supported = 63,
): number {
  let action = 0;
  if (risk >= (SCALE * 3n) / 4n) action = 5;
  else if (risk >= SCALE / 2n) action = kind === "Collateral" ? 2 : 4;
  else if (risk >= SCALE / 4n)
    action = kind === "Liquidity" ? 3 : kind === "Oracle" ? 4 : 1;
  return supported & (1 << action) ? action : 0;
}

export function planGraph(edges: Edge[], origin: MarketId = "A") {
  const planned: MarketId[] = [],
    retained: Edge[] = [],
    path = new Set<MarketId>();
  function visit(source: MarketId, depth: number) {
    planned.push(source);
    path.add(source);
    for (const edge of edges.filter(
      (e) =>
        e.source === source && e.enabled && e.weight > 0 && e.sensitivity > 0,
    )) {
      if (depth >= 3 || path.has(edge.destination)) continue;
      retained.push({ ...edge });
      if (!planned.includes(edge.destination))
        visit(edge.destination, depth + 1);
    }
    path.delete(source);
  }
  visit(origin, 0);
  return { planned, edges: retained };
}

export function aggregate(
  parents: Edge[],
  risks: Partial<Record<MarketId, string>>,
) {
  let residual = SCALE,
    strongest = -1n;
  let kind: DependencyKind = "Collateral";
  for (const edge of parents) {
    const contribution =
      (((BigInt(risks[edge.source] ?? "0") * BigInt(edge.weight)) / 100n) *
        BigInt(edge.sensitivity)) /
      100n;
    residual = (residual * (SCALE - contribution)) / SCALE;
    if (contribution > strongest) {
      strongest = contribution;
      kind = edge.kind;
    }
  }
  return { risk: SCALE - residual, kind };
}

function event(
  incident: SimIncident,
  at: number,
  type: string,
  market: MarketId,
  detail: string,
  tone: SimEvent["tone"] = "info",
) {
  incident.events.push({
    id: incident.events.length + 1,
    at,
    type,
    market,
    detail,
    tone,
  });
}
function request(
  incident: SimIncident,
  market: MarketId,
  type: number,
  now: number,
) {
  const sequence = incident.actions.length + 1;
  incident.actions.push({
    id: `${incident.id}:${market}:${sequence}`,
    market,
    type,
    sequence,
    deadline: now + 15_000,
    status: "pending",
  });
  event(
    incident,
    now,
    "InterventionRequested",
    market,
    `${ACTIONS[type]}. Waiting for destination execution.`,
    "warning",
  );
}
function advance(incident: SimIncident, now: number) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const market of incident.planned.filter((id) => id !== "A")) {
      if (
        incident.completed.includes(market) ||
        incident.actions.some((a) => a.market === market)
      )
        continue;
      const parents = incident.edges.filter((e) => e.destination === market);
      if (!parents.every((p) => incident.completed.includes(p.source)))
        continue;
      const depth =
        Math.max(...parents.map((p) => incident.depths[p.source] ?? 0)) + 1;
      incident.depths[market] = depth;
      const assessment = aggregate(parents, incident.risks);
      const risk = depth > 3 ? 0n : assessment.risk;
      const kind = assessment.kind;
      if (depth > 3)
        event(
          incident,
          now,
          "DependencySkipped",
          market,
          "Execution exceeds the three-hop MVP bound.",
          "warning",
        );
      incident.risks[market] = risk.toString();
      const type = selectAction(risk, kind);
      if (risk === 0n) {
        incident.completed.push(market);
        changed = true;
      } else request(incident, market, type, now);
    }
  }
  if (incident.planned.every((m) => incident.completed.includes(m))) {
    incident.status = "contained";
    incident.finishedAt = now;
    if (incident.events.at(-1)?.type !== "IncidentContained")
      event(
        incident,
        now,
        "IncidentContained",
        "A",
        "Every required destination acknowledged its action.",
        "success",
      );
  } else
    incident.status = MARKETS.some((m) => {
      const latest = incident.actions.filter((a) => a.market === m.id).at(-1);
      return (
        latest && (latest.status === "failed" || latest.status === "expired")
      );
    })
      ? "blocked"
      : "active";
}

export function startIncident(
  severity = 90,
  edges = DEFAULT_EDGES,
  failure: SimIncident["failure"] = "none",
  now = Date.now(),
  id = `SIM-${now.toString(36).toUpperCase()}`,
): SimIncident {
  if (!Number.isInteger(severity) || severity < 1 || severity > 100)
    throw new Error("Severity must be an integer from 1 to 100.");
  for (const edge of edges)
    if (
      !Number.isInteger(edge.weight) ||
      !Number.isInteger(edge.sensitivity) ||
      edge.weight < 0 ||
      edge.weight > 100 ||
      edge.sensitivity < 0 ||
      edge.sensitivity > 100
    )
      throw new Error("Weights and sensitivities must be integer percentages.");
  const plan = planGraph(edges);
  const incident: SimIncident = {
    id,
    startedAt: now,
    severity,
    status: "active",
    ...plan,
    failure,
    risks: { A: ((BigInt(severity) * SCALE) / 100n).toString() },
    depths: { A: 0 },
    completed: ["A"],
    actions: [],
    events: [],
  };
  event(
    incident,
    now,
    "RiskDetected",
    "A",
    `RiskAdapter: protocol utilization at ${severity}% — risk signal emitted.`,
    "danger",
  );
  advance(incident, now);
  return incident;
}

/** Advance one separate destination execution OR Reactive acknowledgement transaction. */
export function stepIncident(
  current: SimIncident,
  now = Date.now(),
): SimIncident {
  const incident = structuredClone(current);
  if (incident.status === "contained" || incident.status === "expired")
    return incident;
  if (now > incident.startedAt + 60_000) {
    incident.status = "expired";
    event(
      incident,
      now,
      "IncidentExpired",
      "A",
      "Simulation incident deadline elapsed.",
      "danger",
    );
    return incident;
  }
  for (const action of incident.actions) {
    if (
      (action.status === "pending" ||
        action.status === "awaiting acknowledgement") &&
      now > action.deadline
    ) {
      action.status = "expired";
      event(
        incident,
        now,
        "ActionExpired",
        action.market,
        "No valid acknowledgement before the deadline. Downstream remains gated.",
        "danger",
      );
    }
  }
  // Receipt validation and destination application are separate steps, mirroring separate transactions.
  const action = incident.actions.find(
    (a) =>
      (a.status === "pending" &&
        !(a.market === "B" && incident.failure === "funding")) ||
      (a.status === "awaiting acknowledgement" &&
        !(a.market === "B" && incident.failure === "missing ack")),
  );
  if (action) {
    if (action.status === "pending") {
      if (action.market === "B" && incident.failure === "revert") {
        action.status = "failed";
        event(
          incident,
          now,
          "ActionAcknowledged",
          action.market,
          "Destination application reverted (result 1). Branch blocked.",
          "danger",
        );
      } else {
        action.status = "awaiting acknowledgement";
        event(
          incident,
          now,
          "ProtectionApplied",
          action.market,
          `${ACTIONS[action.type]} applied. Receipt not yet verified.`,
          "info",
        );
      }
    } else {
      action.status = "confirmed";
      incident.completed.push(action.market);
      event(
        incident,
        now,
        "AcknowledgementVerified",
        action.market,
        "Receiver, chain, incident, action and sequence matched.",
        "success",
      );
    }
  }
  advance(incident, now);
  return incident;
}

export function retryAction(
  current: SimIncident,
  market: MarketId,
  now = Date.now(),
): SimIncident {
  const incident = structuredClone(current);
  const action = [...incident.actions]
    .reverse()
    .find((a) => a.market === market);
  if (
    !action ||
    !["failed", "expired"].includes(action.status) ||
    incident.status === "expired" ||
    now >= incident.startedAt + 60_000
  )
    throw new Error("This action cannot be retried.");
  incident.failure = "none";
  incident.status = "active";
  event(
    incident,
    now,
    "ActionRetried",
    market,
    "Operator retry with a fresh action ID and sequence.",
    "warning",
  );
  request(incident, market, action.type, now);
  return incident;
}

/** Declared, illustrative effectiveness coefficients, never measured loss prevention. */
export const EFFECTIVENESS = [0, 0.35, 0.65, 0.35, 0.6, 0.9];
export function evaluate(severity = 90, edges = DEFAULT_EDGES) {
  const plan = planGraph(edges);
  const risks: Partial<Record<MarketId, string>> = {
    A: ((BigInt(severity) * SCALE) / 100n).toString(),
  };
  const policies: Partial<Record<MarketId, number>> = {};
  const depths: Partial<Record<MarketId, number>> = { A: 0 };
  for (let pass = 0; pass < MARKETS.length; pass++)
    for (const market of plan.planned.filter((id) => id !== "A")) {
      if (risks[market] !== undefined) continue;
      const parents = plan.edges.filter((e) => e.destination === market);
      if (parents.every((p) => risks[p.source] !== undefined)) {
        const assessment = aggregate(parents, risks);
        depths[market] =
          Math.max(...parents.map((p) => depths[p.source] ?? 0)) + 1;
        const risk = depths[market]! > 3 ? 0n : assessment.risk;
        const kind = assessment.kind;
        risks[market] = risk.toString();
        policies[market] = selectAction(risk, kind);
      }
    }
  return ["Blanket", "Threshold", "Cascadra"].map((strategy) => {
    let interventions = 0,
      unnecessary = 0,
      before = 0,
      after = 0,
      exposed = 0,
      covered = 0;
    for (const market of MARKETS) {
      const risk = riskNumber(risks[market.id]);
      const action =
        strategy === "Blanket"
          ? 5
          : strategy === "Threshold"
            ? risk >= 0.25
              ? 1
              : 0
            : (policies[market.id] ?? 0);
      before += risk;
      after += risk * (1 - EFFECTIVENESS[action]);
      if (risk >= 0.25) {
        exposed += risk;
        if (action > 0) covered += risk;
      }
      if (action > 0) {
        interventions++;
        if (risk < 0.25) unnecessary++;
      }
    }
    return {
      strategy,
      interventions,
      unnecessary,
      coverage: exposed > 0 ? covered / exposed : null,
      efficiency: interventions ? 1 - unnecessary / interventions : null,
      weightedReduction: before > 0 ? 1 - after / before : null,
      residualRisk: after,
    };
  });
}
