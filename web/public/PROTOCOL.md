# Cascadra v1 wire schema

Solidity 0.8.29. Events are declared once in `CascadraTypes` and emitted by the owning contract. Frontend ABIs are generated from actual compiler output using `npm run abi`.

## Events

```solidity
RiskDetected(bytes32 indexed incidentId, bytes32 indexed marketId,
             uint8 riskType, uint256 riskScore, uint256 timestamp)
InterventionRequested(bytes32 indexed incidentId, bytes32 indexed marketId,
                      bytes32 indexed actionId, uint8 actionType, uint256 sequence)
ProtectionApplied(bytes32 indexed incidentId, bytes32 indexed marketId,
                  bytes32 indexed actionId, uint8 actionType, uint256 sequence)
ActionAcknowledged(bytes32 indexed incidentId, bytes32 indexed marketId,
                   bytes32 indexed actionId, uint8 result, uint256 sequence)
```

`RiskDetected` has three topics including the signature and 96 bytes of data. `ActionAcknowledged` has four topics and 64 bytes of data. Results: 0 applied, 1 destination application failed. An invalid/fabricated receipt produces `AcknowledgementRejected`, never a confirmation. `AcknowledgementVerified(result=1)` means a verified failure report; it does not unlock descendants.

## Enums

| Enum | Values in order starting from zero |
| --- | --- |
| DependencyType | Collateral, Liquidity, Oracle, SecondaryMarket |
| ActionType | Monitor, RestrictBorrowing, ReduceCollateralCap, RestrictDeposits, RestrictAffectedOps, EmergencyPause |
| ActionStatus | None, Pending, Confirmed, Failed, Expired |
| IncidentStatus | None, Active, Contained, Blocked, Expired, Cancelled |

Capabilities are a 6-bit action mask, with the Monitor bit required. `63` permits every demonstration action; `1` permits only Monitor.

## Callback payload and identity

```solidity
applyProtection(address reactive, bytes32 incidentId, bytes32 marketId,
                uint8 actionType, uint256 sequence,
                uint256 destinationChain, uint256 deadline)
```

The requested payload passes `address(0)` first; the Reactive Omni callback proxy injects the requesting Reactive contract's address. The receiver authenticates this address and the actual caller, verifies `destinationChain == block.chainid`, checks its immutable market ID and the deadline, and executes the authorised market method.

```solidity
actionId = keccak256(abi.encode(
    incidentId, marketId, actionType, sequence,
    destinationChain, receiverAddress, deadline
));
```

This identifier deliberately includes the chain, receiver and deadline. It extends the document's illustrative schema to bind the full execution request. Retries use new sequence values. The new attempt is the node's current action; expired or failed old action IDs cannot unlock it. Receiver replay records preserve both success and failure; an explicit new attempt is required after failure.

## Deterministic policy

| Risk interval | Collateral | Liquidity | Oracle | Secondary |
| --- | --- | --- | --- | --- |
| [0, 0.25) | Monitor | Monitor | Monitor | Monitor |
| [0.25, 0.50) | Restrict borrowing | Restrict deposits | Restrict affected operations | Restrict borrowing |
| [0.50, 0.75) | Reduce collateral capacity | Restrict affected operations | Restrict affected operations | Restrict affected operations |
| [0.75, 1] | Emergency pause | Emergency pause | Emergency pause | Emergency pause |

Unsupported actions become Monitor. At convergence, the dependency with the largest individual contribution selects the dependency category; stable snapshot order breaks ties. The score aggregates every retained incoming dependency. Zero-score nodes complete locally without a destination call. Positive Monitor actions still require a destination acknowledgement.

## Bounds and omissions

Every incident records an immutable registry revision. The engine reconstructs its retained graph in memory from per-market and per-edge historical values, avoiding graph-copy storage costs during a reaction. New outgoing edges added after the recorded revision are ignored.

Registry limits: 6 markets, 4 outgoing edges per source. Depth-first incident discovery uses insertion order, excludes ancestor back-edges and omits discovery beyond three hops. Runtime assessment also checks maximum parent execution depth so a convergent cross-edge cannot circumvent the depth limit; beyond-limit destinations propagate zero and emit a skip. These are declared model exclusions, not proof that omitted real-world risk is zero. The six-market browser fixture has at most three hops; the contracts additionally test discovery cutoffs and cross-linked execution paths.

Deadlines use chain timestamps with finite tolerances, not wall-clock synchronisation guarantees. Late acknowledgements stay unconfirmed. `expireAction` records the timeout; `retryAction` requires the owner; `expireIncident` terminates the incident; `cancelIncident` requires the owner. A destination callback that was already queued can still apply before its deadline after incident cancellation. Cancellation does not revoke messages or undo protection.
