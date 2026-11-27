# Cascadra implementation and evidence record

This record distinguishes implemented local behavior from external deployments and measurements. See the test sources and validation report for exact scope.

| Deliverable | Evidence state | Location / required next evidence |
| --- | --- | --- |
| Market contracts | Implemented locally | `contracts/src/CascadraMarket.sol`; distinct action and recovery tests |
| Versioned dependency registry | Implemented locally | `contracts/src/DependencyRegistry.sol`; historical configuration tests |
| Reactive Omni orchestration | Implemented; local mocks | `contracts/src/CascadraReactive.sol`; real `react()` entry-point tests |
| Receiver authentication and receipts | Implemented locally | `contracts/src/ProtectionReceiver.sol`; proxy/sender/chain/identity/deadline tests |
| Complete multi-hop loop | Tested locally with mock infrastructure | Origin logs → production react → actual callback payload → actual receiver acknowledgement logs → next callback |
| Failures, timeouts and retry | Tested locally | Mock provider debt, application revert, missing/late receipt, new action ID, replay rejection |
| Frontend dashboard | Implemented locally | `web/app`; desktop/mobile tests and static production build |
| Comparative evaluation | Executed deterministic model only | `reports/model-comparison.json`; four severity scenarios and explicit coefficients |
| Base Sepolia deployments | Pending | Real market/receiver addresses, funding, receipts and verification links |
| Unichain Sepolia deployments | Pending | Real market/receiver addresses, funding, receipts and verification links |
| Reactive Lasna deployment | Pending | Registry/coordinator addresses, subscriptions, funding and full-loop receipts |
| Actual execution cost and latency | Unmeasured | Repeated testnet trials; costs per network, sample size, median/p95 where supported |
| Public demo / competition submission | Pending | Hosted URL, video, repository and submission confirmation |

## Reproducible local checks

```bash
npm test
npm run test:contracts
npm run typecheck
npm run build
npm run test:e2e
npm run benchmark
```

The dependency installer pins upstream contract commits. Funding/gas tests emulate system/proxy behavior; they are not network-billing validation. The local gas-cap test excludes real provider execution and billing. No audit, production financial safety guarantee or prevention of real-world losses is claimed.
