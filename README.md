# Cascadra

**Cross-Chain Position Guardian with Community Escalation**

Cascadra watches real DeFi protocol events across chains for risk signals. When risk is moderate it automatically protects your own positions. When risk is severe it automatically escalates to on-chain governance — queuing a community timelock proposal for fast-track ratification or veto.

No bots. No protocol permissions needed. No manual monitoring. Everything runs in one Reactive block cycle.

This repository contains Solidity contracts, Foundry tests, deployment scripts, a Next.js dashboard, a deterministic simulation and testnet deployment tooling.

## How it works

A `RiskAdapter` deployed on Base Sepolia acts as the origin trigger. The owner calls `reportRisk()` with a normalised score read from a real protocol (e.g. Aave utilisation from `getReserveData()`), or anyone calls `reportUtilization(total, available)` permissionlessly. This emits a `RiskDetected` event in the Cascadra wire format.

`CascadraReactive` on Lasna subscribes to that event, computes propagated risk scores, selects protective actions, and fires cross-chain callbacks via `SYSTEM.requestCallbackV_1_0`.

Two destination contracts receive callbacks, proportional to severity:

**Tier 1 — GuardianVault (Base Sepolia)**
A personal vault the owner controls. At moderate severity, Cascadra restricts withdrawals, reduces the exposure cap, or freezes deposits. At high severity it triggers an emergency withdrawal of the entire balance to the owner address automatically.

**Tier 2 — GovernanceEscalator (Unichain Sepolia)**
A community timelock. Cascadra auto-queues a governance proposal describing the risk event and the recommended action. The community can configure the execution target and calldata, then ratify after the timelock (24 hours standard, 1 hour for emergency actions). The owner can veto within the window.

Both destinations use the standard `ProtectionReceiver` authentication pipeline — the acknowledgement-gated model from `CascadraReactive` is completely unchanged.

```mermaid
flowchart LR
  P[Real protocol event\nAave/Uniswap on Base Sepolia] --> A
  A[RiskAdapter\nBase Sepolia] -->|RiskDetected| R[CascadraReactive\nLasna]
  G[DependencyRegistry] --> R
  R -->|Tier 1: moderate risk\nrequestCallbackV_1_0| V[GuardianVault\nBase Sepolia]
  R -->|Tier 2: high risk\nrequestCallbackV_1_0| E[GovernanceEscalator\nUnichain Sepolia]
  V -->|ActionAcknowledged| R
  E -->|ActionAcknowledged| R
```

## Severity thresholds

Risk scores use `1e18` fixed point. Propagated exposure formula: `Rj = 1 - prod(1 - Ri * wij * sij)`.

| Score range | Action selected | Effect |
| --- | --- | --- |
| [0, 0.25) | Monitor | Acknowledged; no vault change |
| [0.25, 0.50) | RestrictBorrowing | Lock vault withdrawals |
| [0.50, 0.75) | ReduceCollateralCap / RestrictAffectedOps | Halve exposure cap; lock both |
| [0.75, 1.0] | EmergencyPause | Drain vault to owner; emergency proposal queued |

At 90% origin severity: Guardian Vault score = 0.729 (ReduceCollateralCap), Governance Escalator = 0.648 (RestrictAffectedOps + queued proposal).
At 100% origin severity: Guardian Vault score = 0.81 (EmergencyPause — vault drained), Governance Escalator = 0.72 (RestrictAffectedOps).

## Contracts

| Contract | Chain | Responsibility |
| --- | --- | --- |
| `RiskAdapter.sol` | Base Sepolia | Reads utilization from an Aave V3 reserve (`poke()`, permissionless; nobody can supply the numbers) and emits `RiskDetected` wire events. Owner-only manual reports remain as an override. No protocol permissions needed. |
| `RiskWatcher.sol` | Lasna | Subscribes to Aave's `ReserveDataUpdated` for the watched reserve and requests a rate-limited callback, so the risk score updates automatically with no bots. |
| `RiskPoker.sol` | Base Sepolia | Authenticated callback target for `RiskWatcher`; calls `RiskAdapter.poke()` and records, rather than reverts on, a failed read. |
| `GuardianVault.sol` | Base Sepolia | Personal ETH vault. Applies six calibrated protective actions via authorised receiver. Owner controls recovery. |
| `GovernanceEscalator.sol` | Unichain Sepolia | Community timelock. Auto-queues proposals on risk detection. Owner can veto; anyone can execute after timelock. |
| `ProtectionReceiver.sol` | Base/Unichain | Authenticates proxy and Reactive sender; idempotent execution and result acknowledgement. |
| `CascadraReactive.sol` | Lasna | Subscribes to events, propagates risk scores, selects actions, gates callbacks on verified acknowledgements. |
| `DependencyRegistry.sol` | Lasna | Versioned dependency graph. Incidents snapshot configuration at creation time. |
| `CascadraTypes.sol` | — | Shared enums, events, constants, action identifier construction. |

The implementation uses the current Reactive Omni interfaces: `AbstractReactive`, `onlySystem`, `SYSTEM.requestCallbackV_1_0`. It does not use the legacy ReactVM architecture.

## Run the dashboard

Requirements: Node.js 24+, npm.

```bash
npm ci
npm run dev
```

Open **http://localhost:3000** and connect MetaMask. Choose **Simulate incident** to try the flow with local data. **Vault** (deposit, withdraw, restrictions, live Aave risk) and **Governance** (proposals, timelock countdowns, execute, veto, set target) work against the deployed contracts, and **Incidents** lists real on-chain incidents below the simulated ones. The dashboard asks you to switch when MetaMask is on an unsupported network. Try a successful run, a destination revert, missing receiver funding, and a missing acknowledgement. The dashboard shows both tiers, incident severity, proposal state, and a full execution log.

The Dependencies screen configures the graph for new simulations; existing incidents retain their snapshots. Simulation history is local to your browser with no server or credentials required.

## Test and build

Foundry and Solidity 0.8.29 required for contracts.

```bash
bash scripts/install-contract-deps.sh
npm run test:contracts   # 107 Foundry tests, including fuzz cases
npm run gas              # gas per function → reports/gas-report.txt
npm test                 # 11 simulator/model tests
npm run typecheck
npm run build
```

End-to-end browser tests (desktop and mobile):

```bash
npx playwright install chromium
npm run test:e2e
```

After contract changes, regenerate frontend ABIs:

```bash
npm run abi
```

## Deploy

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full deployment guide. The four-phase order is:

1. `DeployCoordinator` on Lasna — deploys `DependencyRegistry` and `CascadraReactive`
2. `DeployRiskAdapter` on Base Sepolia — deploys the origin trigger
3. `DeployGuardianVault` on Base Sepolia — deploys Tier 1 vault and receiver
4. `DeployGovernanceEscalator` on Unichain Sepolia — deploys Tier 2 escalator and receiver
5. `ConfigureGraph` on Lasna — registers markets, subscribes, wires edges
6. `DeployRiskWatcher` (Lasna), `DeployRiskPoker` (Base Sepolia), `ConnectRiskWatcher` (Lasna) — makes the risk score automatic

After live runs, `npm run measure` records real latency and cost per incident in `reports/onchain-measurements.json`.

Deployed addresses live in [deployments/testnet.json](deployments/testnet.json). Null entries are intentional until deployment completes.

## Risk and acknowledgement semantics

Exposure is `Rj = 1 − ∏(1 − Ri × wij × sij)` over retained incoming incident edges in stable order. Convergent nodes wait for all retained parents to confirm before dispatch.

An incident snapshots receiver addresses, chain IDs, capabilities and edges at creation. Later registry edits affect only future incidents. Traversal omits ancestor back-edges to terminate cycles; discovery and execution depth are bounded at three hops.

An acknowledgement must match the pending action's receiver, chain, incident, market, action ID, sequence and deadline exactly. Failed and timed-out actions block their branch; other branches continue. Retry requires the owner and creates a fresh sequence and action ID. Expiry is permissionless after the deadline. Pending actions never advance on a timer alone.

On-chain acknowledgement windows are 600 seconds; incident lifetimes are 3,600 seconds. The browser simulation accelerates these to 15 and 60 seconds respectively. The dashboard never labels browser elapsed time as blockchain latency.

## Repository layout

```text
contracts/       Solidity sources, Foundry tests, deployment scripts
web/             Next.js + TypeScript + Tailwind dashboard, simulator, generated ABIs
deployments/     Public testnet manifest (null until deployed)
tests/           Model tests and desktop/mobile browser checks
scripts/         Dependency installer, ABI export, comparison runner
reports/         Deterministic model output; chain measurements remain null until deployment
docs/            Deployment guide, protocol wire schema, submission evidence record
```

Executed validation checks and remaining external evidence are recorded in [docs/VALIDATION.md](docs/VALIDATION.md).

## Limits and trust assumptions

This is experimental software. The dependency graph is manually configured, propagation coefficients (edge weight and sensitivity) are uncalibrated, and the independence model does not capture real correlations.

The origin score is measured, not entered: with an Aave source configured, `RiskAdapter` computes utilization from the reserve's debt and available liquidity on-chain. Utilization up to `riskFloor` (default 80%, close to Aave's usual optimal usage) scores 0; above it the score rises linearly to 100% at full utilization, when depositors can no longer withdraw. The floor and alert threshold are owner-set and should be tuned per reserve. Automation depends on Reactive Network delivering callbacks and on `RiskWatcher` and `RiskPoker` being funded.

`GuardianVault` protects only assets the owner has deposited into it. `GovernanceEscalator` requires the owner to configure proposal execution targets before the timelock expires. Neither contract holds third-party protocol permissions.

The design trusts Reactive event delivery and callback authentication, the configured receiver implementations, and the configuration owner. It does not guarantee cross-chain atomicity, automatically restore protocols, or eliminate execution, funding or reorg risks. Never place private keys in the frontend or commit them to the repository.
