# Cascadra local validation — 2026-11-24

The following checks were executed against the implementation in this workspace. They validate local behavior; no remote blockchain deployment or transaction execution is claimed.

| Check | Observed result |
| --- | --- |
| `forge test --summary` | 23 passed, 0 failed; includes 256 fuzz cases for fixed-point risk bounds |
| Fresh contract dependencies from pinned commits | All 23 tests also passed in an isolated `/tmp/cascadra-clean-check` copy |
| `npm test` | 11 deterministic simulator/model tests passed |
| `npm run typecheck` | Passed |
| `npm run build` | Passed; Next.js static export created in `web/out` |
| `npm run test:e2e` against production static output | 8 passed: four flows on desktop and mobile |
| Production browser inspection | No runtime/hydration errors observed; no document-level overflow at 390px |
| `forge fmt --check` | Passed |
| `bash -n scripts/install-contract-deps.sh` | Passed |
| `npm run benchmark` | Four model scenarios executed; output in `reports/model-comparison.json` |

## Contract test scope

The integration test invokes the production `react()` method under its actual `onlySystem` modifier, captures the emitted market risk log, uses the actual encoded callback payload with proxy-style sender injection, applies protection to the actual demonstration market, relays the receiver's actual acknowledgement log, and continues through B → C → F. It does not duplicate production handler logic in a test harness. E remains unmodified.

Adversarial checks cover wrong origin/chain, stale/future/malformed risk logs, receiver/proxy/sender/market/chain authentication, unknown incident/action/market/sequence, malformed acknowledgement results, duplicate notifications, destination application reverts, mock provider debt, inadequate callback gas, deadline expiry, authorised fresh-action retries, registry history, convergence, cycle termination, three-hop discovery/execution bounds, six-market/four-edge limits, distinct restrictions, owner-only recovery and concurrent incidents that cannot downgrade prior restrictions.

## Local reaction gas regression

`reports/local-gas-profile.txt` records production `react()` calls capped at 800,000 gas against an event-only mock system, within the documented 900,000 reactive-transaction ceiling. The supplied six-market scenario passed. The observed local call measurements were:

| Reaction | Local gas used |
| --- | ---: |
| Origin event | 577,047 |
| B acknowledgement / C request | 222,124 |
| D acknowledgement | 52,120 |
| C acknowledgement / F request | 222,108 |
| F acknowledgement / completion | 53,385 |

These numbers include the local test call context and mock event emission. They exclude real provider processing, billing and chain transaction overhead; they are neither on-chain fee estimates nor measured testnet performance. Additional graph/history configurations require profiling before deployment.

## Model comparison scope

All three strategies use the same six markets, graph, severity and illustrative action-effectiveness coefficients. The origin A is included in every coverage and residual-risk denominator. Cascadra's downstream coordinator does not apply origin protection, so origin exposure stays unaddressed in that strategy. This is visible in the output rather than hidden by counting only downstream markets.

Coefficients are uncalibrated assumptions. The report has zero on-chain trials and null chain latency/cost fields. The 90% scenario calculates 6 blanket interventions, 5 threshold interventions and 4 Cascadra interventions. Whole-network Cascadra coverage is approximately 67.1% under the declared criterion, while its downstream actions all confirm in the local simulation. Neither figure establishes real financial protection.

## Browser evidence

Screenshots saved locally:

- `artifacts/cascadra-desktop.png` — initial production dashboard.
- `artifacts/cascadra-contained.png` — completed simulated acknowledgement flow.
- `artifacts/cascadra-mobile.png` — responsive mobile view.

The browser tests also verified failure/retry behavior, no premature C callback after a B failure, incident persistence after reload, dependency editing, comparison export, corrupted-history recovery, dialog keyboard dismissal and disabled live operations with null deployment addresses.

## Pending external evidence

All Base Sepolia, Unichain Sepolia and Lasna deployment addresses remain null. Actual subscriptions, provider billing, on-chain callbacks, public hosting, repeated latency/cost trials, source verification and competition submission remain unverified. Follow `docs/DEPLOYMENT.md` and record evidence before changing those statuses.

## Operations interface revision — 2026-11-25

The frontend was revised to a compact operations layout with neutral charcoal surfaces, a bounded-height dependency topology, a market inspector prioritising the selected action, a searchable market registry with network filtering, incident selection/status filtering, and a full expandable execution log with receipt/failure filtering. Network setup now lists configured contracts and explicit missing addresses in tables. Failed paths use a separate state from pending receipts. Promotional headings and the large containment checklist were removed.

Validation executed for this revision: TypeScript check passed; Next.js production export passed; all 10 desktop/mobile browser tests passed against the production export. Browser inspection recorded no runtime or hydration errors and no document overflow at 390px. Existing simulation completion, failure/retry, history persistence and JSON export workflows passed alongside the new filters. Contract sources and risk-model calculations were unchanged in this interface revision.

Screenshots: `artifacts/cascadra-operations-desktop.png`, `artifacts/cascadra-operations-contained.png`, `artifacts/cascadra-operations-deployments.png`, and `artifacts/cascadra-operations-mobile.png`.

## Protection features and automatic risk — 2026-12-04

| Check | Observed result |
| --- | --- |
| `forge test` | 107 passed, 0 failed (80 existing + 27 for `RiskAdapter.poke`, `RiskWatcher`, `RiskPoker` and the owner-only `reportUtilization`) |
| `npm run gas` | `reports/gas-report.txt`. Max observed: `RiskAdapter.poke` 192,498; `RiskWatcher.react` 187,520 (under the 900,000 reactive ceiling); `GuardianVault.deposit` 25,064, `withdraw` 41,754; `GovernanceEscalator.execute` 59,377, `veto` 49,440 |
| Local two-chain run (Anvil as Base Sepolia and Unichain Sepolia, MetaMask stand-in) | Deposit, withdraw, Cascadra restriction blocking withdrawal, owner recovery, automatic Aave reading raising an incident, proposal listing with countdown, set target, veto, unsupported-network banner and switch: all passed with no page errors, desktop and 390 px mobile |
| `npm run measure` against the local chains | One complete trial recorded with latency and gas per receipt; the script is ready for testnet data |

Security fix: `RiskAdapter.reportUtilization` was permissionless and accepted caller-supplied totals, so anyone could fake a 100% reading and trigger an emergency. It is now owner-only; the permissionless path, `poke()`, reads the numbers from Aave itself.

Still pending: testnet deployment, real automation runs (watcher subscription and callbacks on Lasna), and calibration of edge weights and sensitivities against historical data.
