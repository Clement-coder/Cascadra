# Cascadra deployment guide

No testnet deployment has been performed by this build. The scripts below are provided for an operator with funded testnet accounts. Run a dry run first and retain every broadcast record and explorer link.

## 1. Environment

Use Node.js 24+, npm, Git, Foundry and Solidity 0.8.29. From the workspace root:

```bash
npm ci
bash scripts/install-contract-deps.sh
npm run test:contracts
npm run abi
cp .env.example .env
```

Fill `.env` with RPC endpoints, your deployment owner address and, as deployments proceed, the returned public addresses. Do not put private keys in this file. Import a signing account into Foundry's encrypted local keystore:

```bash
cast wallet import cascadra --interactive
```

Enter signing material only at the local prompt. The configured OWNER_ADDRESS must be the broadcaster for the sample scripts so owner-only configuration calls succeed.

Export the filled configuration to your shell, then enter the contract project:

```bash
set -a
source .env
set +a
cd contracts
```

## 2. Network identities

The official [Reactive origins/destinations list](https://dev.reactive.network/origins-and-destinations) provided the following configuration when checked on 2026-11-24. Recheck the official list and deployed bytecode before broadcasting.

| Network | Chain ID | Service provider / callback proxy |
| --- | --- | --- |
| Base Sepolia | 84532 | `0x476F44b11F5C942c58f4c8E3d0300E5710743585` |
| Unichain Sepolia | 1301 | `0x775c9B990ADe401060B78D0e98684eEf8d2466C1` |
| Reactive Lasna | 5318007 | `0x8888888888888888888888888888888888888888` |

RPC defaults are provided in `.env.example`. A provider requiring a secret browser-embedded API key should not be used as a NEXT_PUBLIC endpoint; supply an appropriately restricted public endpoint instead.

## 3. Deploy Lasna coordinator

Set REACTIVE_FUNDING_WEI to the chosen initial REACT funding amount, or explicitly fund reserves before generating any events. Run without `--broadcast` first; after inspecting the dry run, add it:

```bash
forge script script/CascadraDeployment.s.sol:DeployCoordinator \
  --rpc-url "$REACTIVE_LASNA_RPC" \
  --account cascadra --sender "$OWNER_ADDRESS" --broadcast
```

Record DependencyRegistry and CascadraReactive addresses as REGISTRY_ADDRESS and REACTIVE_ADDRESS in `.env`. Export them into the current shell again. The coordinator initially has no subscriptions; configuration occurs after destination receivers exist.

## 4. Deploy each market and receiver

Run DeployMarket once for A, B and E on Base Sepolia, and once for C, D and F on Unichain Sepolia. Use MARKET_A through MARKET_F as the labels. Each market gets its own receiver; each receiver is immutable to the selected Reactive contract and market. The script sets the market's authorised receiver.

For Market A on Base Sepolia:

```bash
export MARKET_LABEL=MARKET_A
export CALLBACK_PROXY=0x476F44b11F5C942c58f4c8E3d0300E5710743585
forge script script/CascadraDeployment.s.sol:DeployMarket \
  --rpc-url "$BASE_SEPOLIA_RPC" \
  --account cascadra --sender "$OWNER_ADDRESS" --broadcast
```

Repeat for B and E. For C, D and F, use their respective labels, the Unichain proxy from the table and `--rpc-url "$UNICHAIN_SEPOLIA_RPC"`. RECEIVER_FUNDING_WEI controls the payable constructor funding; zero is not an operational funding plan. Record the resulting MARKET_A_ADDRESS / RECEIVER_A_ADDRESS etc. Validate that every market's ID is `keccak256("MARKET_A")` etc., its receiver is correct, and the receiver's `_CALLBACK_SENDER` equals the coordinator.

## 5. Register and subscribe

With all six address pairs filled and exported:

```bash
forge script script/CascadraDeployment.s.sol:ConfigureGraph \
  --rpc-url "$REACTIVE_LASNA_RPC" \
  --account cascadra --sender "$OWNER_ADDRESS" --broadcast
```

The script registers the six markets, subscribes to exact risk/acknowledgement sources, and installs the four sample edges. Re-running accepts already matching markets and does not duplicate subscriptions. Registry edits are append-only historical revisions; existing incidents retain their original revision. If a market address/receiver changes, subscribe the updated exact source again. Existing subscriptions remain billed if old sources emit; this MVP has no administrative unsubscribe UI.

## 5b. Automatic risk score (optional, recommended)

Without this step the RiskAdapter only raises incidents when its owner reports a score. With it, the score follows a real Aave V3 reserve on Base Sepolia.

1. Take the Aave V3 Pool and reserve asset addresses for Base Sepolia from the official [Aave address book](https://github.com/bgd-labs/aave-address-book) and check them on the explorer. Set `AAVE_POOL` and `AAVE_ASSET` before running `DeployRiskAdapter`; the script then calls `configureAaveSource` and `setRiskModel(RISK_FLOOR, ALERT_THRESHOLD)`. For an adapter already deployed, call those two functions from the owner account.
2. Check the reading: `cast call "$RISK_ADAPTER_ADDRESS" 'observe()(uint256,uint256)' --rpc-url "$BASE_SEPOLIA_RPC"` returns utilization and score in 1e18 scale.
3. Deploy the watcher on Lasna (record `RISK_WATCHER_ADDRESS`):

```bash
forge script script/CascadraDeployment.s.sol:DeployRiskWatcher \
  --rpc-url "$REACTIVE_LASNA_RPC" --account cascadra --sender "$OWNER_ADDRESS" --broadcast
```

4. Deploy the poker on Base Sepolia (record `RISK_POKER_ADDRESS`) and fund it so it can pay for callbacks (`POKER_FUNDING_WEI`, or `depositTo` on the callback proxy):

```bash
forge script script/CascadraDeployment.s.sol:DeployRiskPoker \
  --rpc-url "$BASE_SEPOLIA_RPC" --account cascadra --sender "$OWNER_ADDRESS" --broadcast
```

5. Connect and subscribe on Lasna:

```bash
forge script script/CascadraDeployment.s.sol:ConnectRiskWatcher \
  --rpc-url "$REACTIVE_LASNA_RPC" --account cascadra --sender "$OWNER_ADDRESS" --broadcast
```

From then on every Aave supply, borrow, withdrawal, repayment or liquidation on that reserve can trigger a reading, at most once per `WATCHER_MIN_INTERVAL` (default 300 s). `poke()` raises an incident only when the score reaches the alert threshold and either enters a higher response tier or an hour has passed since the last alert. Anyone can also call `poke()` directly, or use **Check Aave now** on the dashboard's Vault page. Record the three addresses under `automation` in `deployments/testnet.json`.

## 6. Funding and gas preflight

Fund the coordinator in REACT and **each** destination receiver in that chain's native ETH. Read all three distinct values: contract native balance, service-provider reserves and provider debt. Any outstanding provider debt can halt delivery. Use the [Reactive economy documentation](https://dev.reactive.network/economy) for current fee coefficients and provider parameters. A failed callback can still incur charges.

Read a receiver's balances using its destination RPC:

```bash
cast balance "$RECEIVER_B_ADDRESS" --rpc-url "$BASE_SEPOLIA_RPC"
cast call "$CALLBACK_PROXY" 'debt(address)(uint256)' "$RECEIVER_B_ADDRESS" --rpc-url "$BASE_SEPOLIA_RPC"
cast call "$CALLBACK_PROXY" 'reserves(address)(uint256)' "$RECEIVER_B_ADDRESS" --rpc-url "$BASE_SEPOLIA_RPC"
```

Set CALLBACK_PROXY to the Base proxy before these reads. Repeat for all receivers and for the coordinator using the Lasna system address and RPC. `depositTo(address)` on the relevant provider pays debt first and credits reserves; direct contract funding does neither until `pay()` or `coverDebt()` settles the debt. Both payer contracts expose `coverDebt()`.

Reactive documents a 900,000-gas limit per reactive transaction. The supplied six-market test includes calls capped at 800,000 gas against an event-only system mock. This is a **local** regression guard, excludes real service billing and is not a live gas measurement. Test any larger graph, extra history, changed adapter or fan-out under the actual network limit before deployment. Structural 6-market / 4-edge bounds are not a guarantee that every permitted graph fits a network transaction. Callbacks request 1,000,000 gas; the proxy reserves accounting overhead before forwarding to the receiver.

## 7. Dashboard live configuration

At the workspace root, fill `deployments/testnet.json` with real public addresses and the coordinator's deployment block. Keep unverified entries null. Copy the public RPC settings to `web/.env.local`, then:

```bash
npm run abi
npm run build
npm run dev
```

Choose Testnet and Refresh live evidence. Verify bytecode, native balances and debt. The UI queries at most the latest 5,000 blocks in 1,000-block chunks and labels incomplete history. It never treats a balance alone as proof of sufficient reserves or debt clearance. Connect the Market A owner's browser wallet to submit the explicit testnet risk-event transaction. Simulation remains separate and requires no wallet.

## 8. Complete-loop evidence

Collect and link each transaction in order:

1. Origin RiskDetected on Base Sepolia.
2. Lasna IncidentCreated, ExposureAssessed and InterventionRequested; service CallbackRequest.
3. Destination ProtectionApplied and ActionAcknowledged from the approved receiver.
4. Lasna AcknowledgementVerified matching receiver, chain, incident, market, action and sequence.
5. Downstream callback to C only after B verifies; callback to F only after C verifies.
6. Terminal IncidentStatusChanged(Contained), and proof that E received no intervention in the observed incident.

Include one blocked branch: insufficient receiver funding or a reverting application must not unlock C. After funding/repair, expiry and owner-authorised retry should produce a new action ID. Check that a late receipt for the old attempt does not advance it. `expireAction(actionId)` is permissionless only after its 600-second deadline; `retryAction(actionId)` requires the coordinator owner. An incident expires after 3,600 seconds, with `expireIncident` called explicitly. `recover()` on each market requires its owner and is not automatically invoked.

Keep Lasna request/verification transactions separate from destination application transactions. Record both fee domains and actual block timestamps. `npm run measure` reads the deployed adapter and receivers and writes per-incident latency and gas cost to `reports/onchain-measurements.json`; it sends no transactions. Run repeated scenarios before calculating median/p95 latency, and disclose sample size, endpoint and model configuration. The local browser's elapsed times cannot be substituted.

## 9. Submission record

Complete [IMPLEMENTATION.md](IMPLEMENTATION.md) with addresses, source verification links, transaction hashes, trial configuration and actual observations. Leave everything without evidence pending. Confirm current buildathon track requirements from the official event page before submission. This local build does not publish a website or submit a competition entry.
