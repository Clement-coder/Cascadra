import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_EDGES,
  SCALE,
  aggregate,
  evaluate,
  planGraph,
  retryAction,
  selectAction,
  startIncident,
  stepIncident,
} from "../web/lib/simulation.ts";

test("origin creates direct requests; callbacks and receipt verification are separate steps", () => {
  let incident = startIncident(90, DEFAULT_EDGES, "none", 1000);
  assert.deepEqual(
    incident.actions.map((a) => a.market),
    ["B", "D"],
  );
  assert.equal(incident.risks.B, "729000000000000000");
  assert.equal(incident.actions[0].type, 2);
  incident = stepIncident(incident, 2000);
  assert.equal(incident.actions[0].status, "awaiting acknowledgement");
  assert.equal(incident.actions.length, 2);
  incident = stepIncident(incident, 3000);
  assert.equal(incident.actions[0].status, "confirmed");
  assert.equal(incident.actions[2].market, "C");
  assert.equal(incident.risks.C, "524880000000000000");
});

test("successful full loop completes four destinations and leaves E untouched", () => {
  let incident = startIncident(90, DEFAULT_EDGES, "none", 0);
  for (let i = 1; i <= 8; i++) incident = stepIncident(incident, i * 1000);
  assert.equal(incident.status, "contained");
  assert.equal(
    incident.actions.filter((a) => a.status === "confirmed").length,
    4,
  );
  assert.equal(
    incident.actions.some((a) => a.market === "E"),
    false,
  );
  assert.equal(incident.risks.F, "293932800000000000");
  assert.equal(
    incident.events.filter((e) => e.type === "AcknowledgementVerified").length,
    4,
  );
});

test("destination failure blocks downstream while independent branch confirms", () => {
  let incident = startIncident(90, DEFAULT_EDGES, "revert", 0);
  for (let i = 1; i <= 4; i++) incident = stepIncident(incident, i * 1000);
  assert.equal(incident.status, "blocked");
  assert.equal(
    incident.actions.find((a) => a.market === "D")?.status,
    "confirmed",
  );
  assert.equal(
    incident.actions.some((a) => a.market === "C"),
    false,
  );
  const original = incident.actions[0].id;
  incident = retryAction(incident, "B", 5000);
  assert.notEqual(incident.actions.at(-1)?.id, original);
  incident = stepIncident(incident, 6000);
  assert.equal(incident.status, "active");
  for (let i = 7; i <= 12; i++) incident = stepIncident(incident, i * 1000);
  assert.equal(incident.status, "contained");
});

for (const failure of ["funding", "missing ack"] as const)
  test(`${failure} stays unconfirmed and expires without downstream progression`, () => {
    let incident = startIncident(90, DEFAULT_EDGES, failure, 0);
    for (let i = 1; i <= 17; i++) incident = stepIncident(incident, i * 1000);
    assert.equal(incident.status, "blocked");
    assert.equal(incident.actions[0].status, "expired");
    assert.equal(
      incident.actions.some((a) => a.market === "C"),
      false,
    );
    assert.equal(
      incident.actions.find((a) => a.market === "D")?.status,
      "confirmed",
    );
  });

test("convergent graph waits for every incoming acknowledgement before aggregation", () => {
  const edges = [
    ...DEFAULT_EDGES,
    {
      source: "D" as const,
      destination: "C" as const,
      kind: "Oracle" as const,
      weight: 80,
      sensitivity: 100,
      enabled: true,
    },
  ];
  let incident = startIncident(90, edges, "none", 0);
  incident = stepIncident(stepIncident(incident, 1000), 2000);
  assert.equal(
    incident.actions.some((a) => a.market === "C"),
    false,
  );
  incident = stepIncident(stepIncident(incident, 3000), 4000);
  assert.equal(incident.actions.at(-1)?.market, "C");
  assert.equal(
    incident.risks.C,
    (
      SCALE -
      ((SCALE - 524880000000000000n) * (SCALE - 230400000000000000n)) / SCALE
    ).toString(),
  );
});

test("cycles terminate, disabled edges are omitted, and incident configuration is snapshotted", () => {
  const edges = DEFAULT_EDGES.map((e) => ({ ...e }));
  const incident = startIncident(90, edges, "none", 0);
  edges[0].weight = 0;
  assert.equal(incident.edges[0].weight, 90);
  const cycle = planGraph([
    ...DEFAULT_EDGES,
    {
      source: "F",
      destination: "A",
      kind: "Secondary market",
      weight: 100,
      sensitivity: 100,
      enabled: true,
    },
  ]);
  assert.equal(cycle.planned.length, 5);
  assert.equal(cycle.edges.length, 4);
  assert.equal(
    planGraph(DEFAULT_EDGES.map((e) => ({ ...e, enabled: false }))).edges
      .length,
    0,
  );
});

test("fixed-point aggregation and action boundaries match Solidity policy", () => {
  assert.equal(
    aggregate([DEFAULT_EDGES[0]], { A: "900000000000000000" }).risk,
    729000000000000000n,
  );
  assert.equal(selectAction(SCALE / 4n - 1n, "Collateral"), 0);
  assert.equal(selectAction(SCALE / 4n, "Collateral"), 1);
  assert.equal(selectAction(SCALE / 2n, "Collateral"), 2);
  assert.equal(selectAction(SCALE / 4n, "Liquidity"), 3);
  assert.equal(selectAction(SCALE / 2n, "Oracle"), 4);
  assert.equal(selectAction((SCALE * 3n) / 4n, "Oracle"), 5);
  assert.equal(selectAction(SCALE, "Oracle", 1), 0);
});

test("comparison reports coverage beside selectivity without inventing chain metrics", () => {
  const [blanket, threshold, cascadra] = evaluate(90);
  assert.equal(blanket.interventions, 6);
  assert.equal(blanket.unnecessary, 1);
  assert.equal(threshold.interventions, 5);
  assert.equal(cascadra.interventions, 4);
  assert.ok(Math.abs(cascadra.coverage! - 1.8358128 / 2.7358128) < 1e-12);
  assert.equal(cascadra.efficiency, 1);
  assert.equal(evaluate(1)[2].coverage, null);
  assert.equal(evaluate(1)[2].efficiency, null);
  assert.equal("latency" in cascadra, false);
});

test("a cross-edge cannot bypass the three-hop execution bound", () => {
  const edges = [
    ...DEFAULT_EDGES,
    {
      source: "D" as const,
      destination: "B" as const,
      kind: "Oracle" as const,
      weight: 100,
      sensitivity: 100,
      enabled: true,
    },
  ];
  let incident = startIncident(90, edges, "none", 0);
  for (let i = 1; i < 12; i++) incident = stepIncident(incident, i * 1000);
  assert.equal(incident.status, "contained");
  assert.equal(incident.depths.C, 3);
  assert.equal(
    incident.actions.some((a) => a.market === "F"),
    false,
  );
  assert.equal(incident.risks.F, "0");
});

test("expired incidents and invalid configuration cannot progress", () => {
  assert.throws(() => startIncident(101));
  assert.throws(() => startIncident(90, [{ ...DEFAULT_EDGES[0], weight: -1 }]));
  let incident = startIncident(90, DEFAULT_EDGES, "none", 0);
  incident = stepIncident(incident, 60001);
  assert.equal(incident.status, "expired");
  assert.throws(() => retryAction(incident, "B", 61000));
});
