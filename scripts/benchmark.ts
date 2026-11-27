import { mkdirSync, writeFileSync } from "node:fs";
import {
  DEFAULT_EDGES,
  evaluate,
  startIncident,
  stepIncident,
} from "../web/lib/simulation.ts";
const scenarios = [30, 60, 90, 100].map((severity) => {
  let incident = startIncident(severity, DEFAULT_EDGES, "none", 0);
  for (let tick = 1; incident.status === "active" && tick < 30; tick++)
    incident = stepIncident(incident, tick * 1000);
  if (incident.status !== "contained")
    throw new Error(`Scenario ${severity} did not complete.`);
  return {
    severity,
    results: evaluate(severity),
    verifiedDestinations: incident.completed.filter((m) => m !== "A"),
    eventCount: incident.events.length,
  };
});
const report = {
  generatedAt: new Date().toISOString(),
  source: "Executed local deterministic model",
  comparisonUniverse:
    "All six registered markets, including the unprotected origin in Cascadra",
  scale: "1e18",
  graph: DEFAULT_EDGES,
  assumptions: {
    exposureThreshold: 0.25,
    effectivenessByAction: [0, 0.35, 0.65, 0.35, 0.6, 0.9],
    calibrated: false,
  },
  onChainMeasurements: {
    trials: 0,
    medianLatencyMs: null,
    p95LatencyMs: null,
    reactiveCost: null,
    destinationCost: null,
  },
  scenarios,
};
mkdirSync("reports", { recursive: true });
writeFileSync(
  "reports/model-comparison.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  `Executed ${scenarios.length} model scenarios. Results: reports/model-comparison.json. No on-chain measurements claimed.`,
);
