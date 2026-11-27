// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ICascadraMarket} from "./ICascadraMarket.sol";
import {CascadraTypes as T} from "./CascadraTypes.sol";

/// @notice Tier 2 community escalation. When Cascadra detects high cross-chain risk it
///         calls applyProtection(), which queues a governance proposal in this timelock.
///         The community can fast-track execute or veto within the window.
///
///         The contract is owned by the deployer (DAO multisig or individual). No external
///         protocol permissions are required — the proposal target is any contract the
///         governance community wishes to call, ratified by the timelock delay.
///
///         Action mapping:
///         Any action ≥ Monitor queues a proposal. The severity of the triggering action
///         (passed as the action byte) is recorded in the proposal for community context.
///         EmergencyPause (5) uses a shorter EMERGENCY_DELAY; all others use STANDARD_DELAY.
contract GovernanceEscalator is Ownable, ReentrancyGuard, ICascadraMarket {
    // ── Timing ────────────────────────────────────────────────────────────────
    uint256 public constant STANDARD_DELAY = 24 hours;
    uint256 public constant EMERGENCY_DELAY = 1 hours;

    // ── Identity ──────────────────────────────────────────────────────────────
    bytes32 public immutable override marketId;
    uint8 public constant SUPPORTED_ACTIONS = 63;

    // ── State ─────────────────────────────────────────────────────────────────
    uint256 public override currentRisk;
    address public authorisedReceiver;
    uint256 public proposalCount;

    struct Proposal {
        bytes32 incidentId;
        uint8   actionType;    // severity that triggered this proposal
        uint256 sequence;
        uint256 timelockExpiry;
        address target;        // contract to call on execute
        bytes   payload;       // calldata to forward
        string  description;
        bool    executed;
        bool    vetoed;
    }

    mapping(uint256 => Proposal) public proposals;
    /// @dev Prevent duplicate proposals for the same incident+action+sequence triple.
    mapping(bytes32 => bool) public queued;

    // ── Errors ────────────────────────────────────────────────────────────────
    error NotAuthorisedReceiver();
    error InvalidInput();
    error AlreadyQueued();
    error TimelockActive();
    error AlreadyFinalised();
    error ExecutionFailed();

    // ── Events ────────────────────────────────────────────────────────────────
    event ReceiverUpdated(address indexed receiver);
    event ProposalQueued(
        uint256 indexed proposalId,
        bytes32 indexed incidentId,
        uint8   actionType,
        uint256 timelockExpiry,
        string  description
    );
    event ProposalExecuted(uint256 indexed proposalId);
    event ProposalVetoed(uint256 indexed proposalId, address indexed by);
    event MarketProtectionApplied(
        bytes32 indexed incidentId, bytes32 indexed marketId, uint8 actionType, uint256 sequence
    );
    event MarketRecovered(address indexed operator);

    // ── Constructor ───────────────────────────────────────────────────────────
    constructor(bytes32 id, address owner_) Ownable(owner_) {
        if (id == bytes32(0)) revert InvalidInput();
        marketId = id;
    }

    // ── ICascadraMarket ───────────────────────────────────────────────────────

    /// @notice Called by the authorised ProtectionReceiver. Queues a governance proposal
    ///         with a timelock proportional to severity. The ProtectionReceiver emits
    ///         ActionAcknowledged immediately so the Cascadra acknowledgement path proceeds;
    ///         actual governance execution is an independent community step.
    function applyProtection(bytes32 incident, uint8 action, uint256 sequence) external nonReentrant {
        if (msg.sender != authorisedReceiver) revert NotAuthorisedReceiver();
        if (incident == bytes32(0) || sequence == 0 || action > 5) revert InvalidInput();

        bytes32 key = keccak256(abi.encode(incident, action, sequence));
        if (queued[key]) revert AlreadyQueued();
        queued[key] = true;

        uint256 delay = action == uint8(T.ActionType.EmergencyPause) ? EMERGENCY_DELAY : STANDARD_DELAY;
        uint256 expiry = block.timestamp + delay;
        uint256 id = ++proposalCount;

        string memory desc = _description(action);

        proposals[id] = Proposal({
            incidentId:     incident,
            actionType:     action,
            sequence:       sequence,
            timelockExpiry: expiry,
            target:         address(0), // community fills via upgradeTarget() before execution
            payload:        "",
            description:    desc,
            executed:       false,
            vetoed:         false
        });

        emit ProposalQueued(id, incident, action, expiry, desc);
        emit MarketProtectionApplied(incident, marketId, action, sequence);
    }

    // ── Governance operations ─────────────────────────────────────────────────

    /// @notice Owner sets the execution target and calldata for a queued proposal.
    ///         Must be called before execute(). Allows the community to review the
    ///         exact calldata before the timelock expires.
    function configureProposal(uint256 proposalId, address target, bytes calldata payload) external onlyOwner {
        Proposal storage p = proposals[proposalId];
        if (p.incidentId == bytes32(0)) revert InvalidInput();
        if (p.executed || p.vetoed) revert AlreadyFinalised();
        p.target = target;
        p.payload = payload;
    }

    /// @notice Execute a proposal after its timelock. Anyone can call.
    function execute(uint256 proposalId) external nonReentrant {
        Proposal storage p = proposals[proposalId];
        if (p.incidentId == bytes32(0)) revert InvalidInput();
        if (p.executed || p.vetoed) revert AlreadyFinalised();
        if (block.timestamp < p.timelockExpiry) revert TimelockActive();
        if (p.target == address(0)) revert InvalidInput();

        p.executed = true;
        (bool ok,) = p.target.call(p.payload);
        if (!ok) revert ExecutionFailed();

        emit ProposalExecuted(proposalId);
    }

    /// @notice Veto a proposal before it executes. Owner only.
    function veto(uint256 proposalId) external onlyOwner {
        Proposal storage p = proposals[proposalId];
        if (p.incidentId == bytes32(0)) revert InvalidInput();
        if (p.executed || p.vetoed) revert AlreadyFinalised();
        p.vetoed = true;
        emit ProposalVetoed(proposalId, msg.sender);
    }

    // ── Owner operations ──────────────────────────────────────────────────────

    function setAuthorisedReceiver(address receiver) external onlyOwner {
        if (receiver == address(0)) revert InvalidInput();
        authorisedReceiver = receiver;
        emit ReceiverUpdated(receiver);
    }

    function setCurrentRisk(uint256 score) external onlyOwner {
        if (score > T.SCALE) revert InvalidInput();
        currentRisk = score;
    }

    function recover() external onlyOwner {
        currentRisk = 0;
        emit MarketRecovered(msg.sender);
    }

    // ── Views ─────────────────────────────────────────────────────────────────

    function getProposal(uint256 proposalId) external view returns (Proposal memory) {
        return proposals[proposalId];
    }

    // ── Internal ──────────────────────────────────────────────────────────────

    function _description(uint8 action) internal pure returns (string memory) {
        if (action == uint8(T.ActionType.Monitor))            return "Cascadra: monitor - no immediate execution required";
        if (action == uint8(T.ActionType.RestrictBorrowing))  return "Cascadra: restrict borrowing across dependent markets";
        if (action == uint8(T.ActionType.ReduceCollateralCap)) return "Cascadra: reduce collateral cap to 50%";
        if (action == uint8(T.ActionType.RestrictDeposits))   return "Cascadra: restrict deposits to affected markets";
        if (action == uint8(T.ActionType.RestrictAffectedOps)) return "Cascadra: restrict affected operations";
        if (action == uint8(T.ActionType.EmergencyPause))     return "Cascadra: EMERGENCY - pause affected markets immediately";
        return "Cascadra: unknown action";
    }
}
