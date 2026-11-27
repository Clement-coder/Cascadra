// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {DependencyRegistry} from "./DependencyRegistry.sol";
import {CascadraTypes as T} from "./CascadraTypes.sol";

/// @notice Acknowledgement-gated containment on Reactive Omni, using immutable registry revisions.
/// @dev Reconstruct a bounded incident plan in memory instead of duplicating graph storage per event.
contract CascadraReactive is AbstractReactive, Ownable {
    uint256 public constant MAX_DEPTH = 3;
    uint256 public constant MAX_EVENT_AGE = 300;
    uint256 public constant ACK_WINDOW = 600;
    uint256 public constant INCIDENT_TTL = 3600;
    uint64 public constant CALLBACK_GAS_LIMIT = 1_000_000;
    uint256 public constant RISK_TOPIC = uint256(keccak256("RiskDetected(bytes32,bytes32,uint8,uint256,uint256)"));
    uint256 public constant ACK_TOPIC = uint256(keccak256("ActionAcknowledged(bytes32,bytes32,bytes32,uint8,uint256)"));

    struct Incident {
        bytes32 origin;
        uint128 originRisk;
        uint64 startedAt;
        uint64 expiresAt;
        uint64 configurationVersion;
        uint32 sequence;
        uint8 remainingMarkets;
        uint8 pendingActions;
        uint8 failures;
        T.IncidentStatus status;
        uint32 completedMask;
        uint32 requestedMask;
    }

    struct NodeState {
        uint128 risk;
        uint8 depth;
        bytes32 currentAction;
    }

    struct Node {
        address receiver;
        uint256 chainId;
        uint8 supportedActions;
        uint8 depth;
        uint256 risk;
        uint256 requiredParents;
        uint256 confirmedParents;
        bytes32 currentAction;
        bool discovered;
        bool completed;
    }

    struct ActionRecord {
        bytes32 incidentId;
        bytes32 marketId;
        address receiver;
        uint64 chainId;
        uint8 actionType;
        uint32 sequence;
        uint64 deadline;
        T.ActionStatus status;
    }

    struct PlanEdge {
        uint8 source;
        uint8 destination;
        T.DependencyType kind;
        uint256 weight;
        uint256 sensitivity;
    }

    struct Plan {
        bytes32[6] ids;
        uint32[6] parents;
        PlanEdge[24] edges;
        uint8 length;
        uint16 edgeCount;
    }
    DependencyRegistry public immutable registry;
    mapping(bytes32 => Incident) private incidents;
    mapping(bytes32 => mapping(bytes32 => NodeState)) private nodeStates;
    mapping(bytes32 => ActionRecord) private actions;
    mapping(bytes32 => bool) private subscriptions;

    event IncidentCreated(
        bytes32 indexed incidentId, bytes32 indexed originMarket, uint256 riskScore, uint256 configurationVersion
    );
    event IncidentStatusChanged(bytes32 indexed incidentId, T.IncidentStatus status);
    event ExposureAssessed(bytes32 indexed incidentId, bytes32 indexed marketId, uint256 riskScore, uint8 actionType);
    event AcknowledgementVerified(
        bytes32 indexed incidentId, bytes32 indexed marketId, bytes32 indexed actionId, uint8 result
    );
    event AcknowledgementRejected(bytes32 indexed incidentId, bytes32 indexed actionId, string reason);
    event RiskRejected(bytes32 indexed incidentId, string reason);
    event DependencySkipped(
        bytes32 indexed incidentId, bytes32 indexed source, bytes32 indexed destination, string reason
    );
    event ActionExpired(bytes32 indexed actionId);
    error InvalidOperation();

    constructor(DependencyRegistry registry_, address owner_) payable Ownable(owner_) {
        if (address(registry_).code.length == 0) revert InvalidOperation();
        registry = registry_;
    }

    function subscribeMarket(bytes32 marketId) external onlyOwner {
        DependencyRegistry.Market memory m = registry.getMarket(marketId);
        if (!m.registered) revert InvalidOperation();
        _subscribe(m.chainId, m.marketAddress, RISK_TOPIC);
        _subscribe(m.chainId, m.receiver, ACK_TOPIC);
    }

    function _subscribe(uint256 chainId, address target, uint256 topic) private {
        bytes32 key = keccak256(abi.encode(chainId, target, topic));
        if (subscriptions[key]) return;
        subscriptions[key] = true;
        SYSTEM.subscribe(chainId, target, topic, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function react(LogRecord calldata log_) external onlySystem {
        if (log_.topic0 == RISK_TOPIC) _risk(log_);
        else if (log_.topic0 == ACK_TOPIC) _ack(log_);
    }

    function _risk(LogRecord calldata log_) private {
        bytes32 id = bytes32(log_.topic1);
        bytes32 origin = bytes32(log_.topic2);
        DependencyRegistry.Market memory m = registry.getMarket(origin);
        if (!m.registered || log_.chainId != m.chainId || log_.contractAddress != m.marketAddress) {
            emit RiskRejected(id, "source");
            return;
        }
        if (log_.opCode != 3 || log_.data.length != 96 || id == bytes32(0)) {
            emit RiskRejected(id, "schema");
            return;
        }
        if (incidents[id].status != T.IncidentStatus.None) return;
        (uint256 kind, uint256 score, uint256 timestamp) = abi.decode(log_.data, (uint256, uint256, uint256));
        if (
            kind > 3 || score == 0 || score > T.SCALE || timestamp > block.timestamp
                || block.timestamp - timestamp > MAX_EVENT_AGE
        ) {
            emit RiskRejected(id, "bounds or stale");
            return;
        }
        uint256 version = registry.version();
        if (version > type(uint64).max) revert InvalidOperation();
        Plan memory plan = _plan(origin, version);
        Incident storage incident = incidents[id];
        incident.origin = origin;
        incident.originRisk = uint128(score);
        incident.startedAt = uint64(block.timestamp);
        incident.expiresAt = uint64(block.timestamp + INCIDENT_TTL);
        incident.configurationVersion = uint64(version);
        incident.status = T.IncidentStatus.Active;
        incident.remainingMarkets = plan.length - 1;
        incident.completedMask = 1;
        incident.requestedMask = 1;
        nodeStates[id][origin].risk = uint128(score);
        emit IncidentCreated(id, origin, score, version);
        _advance(id, plan);
        _finish(id);
    }

    function _plan(bytes32 origin, uint256 version) private view returns (Plan memory plan) {
        plan.ids[0] = origin;
        plan.length = 1;
        _walk(plan, 0, 0, 0, version);
    }

    function _walk(Plan memory plan, uint8 source, uint8 depth, uint32 path, uint256 version) private view {
        path |= uint32(1) << source;
        if (depth >= MAX_DEPTH) return;
        bytes32[] memory destinations = registry.getOutgoingEdges(plan.ids[source]);
        for (uint256 i; i < destinations.length; ++i) {
            DependencyRegistry.Dependency memory edge =
                registry.getDependencyAt(plan.ids[source], destinations[i], version);
            if (!edge.enabled || edge.weight == 0 || edge.sensitivity == 0) continue;
            uint8 destination = _index(plan, destinations[i]);
            if (destination < plan.length && path & (uint32(1) << destination) != 0) continue;
            bool fresh = destination == plan.length;
            if (fresh) {
                plan.ids[destination] = destinations[i];
                ++plan.length;
            }
            plan.parents[destination] |= uint32(1) << source;
            plan.edges[plan.edgeCount++] = PlanEdge(source, destination, edge.kind, edge.weight, edge.sensitivity);
            if (fresh) _walk(plan, destination, depth + 1, path, version);
        }
    }

    function _index(Plan memory plan, bytes32 market) private pure returns (uint8 i) {
        for (; i < plan.length; ++i) {
            if (plan.ids[i] == market) return i;
        }
    }

    function _advance(bytes32 id, Plan memory plan) private {
        Incident storage incident = incidents[id];
        bool progressed = true;
        while (progressed) {
            progressed = false;
            for (uint8 i = 1; i < plan.length; ++i) {
                uint32 bit = uint32(1) << i;
                if (incident.requestedMask & bit != 0 || plan.parents[i] & incident.completedMask != plan.parents[i]) {
                    continue;
                }
                incident.requestedMask |= bit;
                _assess(id, plan, i);
                if (incident.completedMask & bit != 0) progressed = true;
            }
        }
    }

    function _assess(bytes32 id, Plan memory plan, uint8 target) private {
        uint256 residual = T.SCALE;
        uint256 strongest;
        uint8 depth;
        T.DependencyType kind;
        for (uint256 i; i < plan.edgeCount; ++i) {
            PlanEdge memory edge = plan.edges[i];
            if (edge.destination != target) continue;
            NodeState storage parent = nodeStates[id][plan.ids[edge.source]];
            if (parent.depth + 1 > depth) depth = parent.depth + 1;
            uint256 contribution = uint256(parent.risk) * edge.weight / T.SCALE * edge.sensitivity / T.SCALE;
            residual = residual * (T.SCALE - contribution) / T.SCALE;
            if (contribution > strongest) {
                strongest = contribution;
                kind = edge.kind;
            }
        }
        bytes32 marketId = plan.ids[target];
        NodeState storage node = nodeStates[id][marketId];
        node.depth = depth;
        if (depth > MAX_DEPTH) {
            node.risk = 0;
            emit DependencySkipped(id, bytes32(0), marketId, "execution depth");
        } else {
            node.risk = uint128(T.SCALE - residual);
        }
        DependencyRegistry.Market memory m = registry.getMarketAt(marketId, incidents[id].configurationVersion);
        uint8 action = selectAction(node.risk, kind, m.supportedActions);
        emit ExposureAssessed(id, marketId, node.risk, action);
        if (node.risk == 0) {
            incidents[id].completedMask |= uint32(1) << target;
            --incidents[id].remainingMarkets;
        } else {
            _request(id, marketId, action, m);
        }
    }

    function selectAction(uint256 risk, T.DependencyType kind, uint8 supported) public pure returns (uint8 action) {
        if (risk < 0.25e18) return 0;
        if (risk >= 0.75e18) {
            action = 5;
        } else if (risk < 0.5e18) {
            action = kind == T.DependencyType.Liquidity ? 3 : kind == T.DependencyType.Oracle ? 4 : 1;
        } else {
            action = kind == T.DependencyType.Collateral ? 2 : 4;
        }
        if (supported & (uint8(1) << action) == 0) return 0;
    }

    function _request(bytes32 id, bytes32 marketId, uint8 action, DependencyRegistry.Market memory m) private {
        Incident storage incident = incidents[id];
        if (m.chainId > type(uint64).max) revert InvalidOperation();
        uint32 sequence = ++incident.sequence;
        uint64 deadline = uint64(block.timestamp + ACK_WINDOW);
        if (deadline > incident.expiresAt) deadline = incident.expiresAt;
        bytes32 actionId = T.actionId(id, marketId, action, sequence, m.chainId, m.receiver, deadline);
        actions[actionId] = ActionRecord(
            id, marketId, m.receiver, uint64(m.chainId), action, sequence, deadline, T.ActionStatus.Pending
        );
        nodeStates[id][marketId].currentAction = actionId;
        ++incident.pendingActions;
        emit T.InterventionRequested(id, marketId, actionId, action, sequence);
        _send(actions[actionId]);
    }

    function _send(ActionRecord storage a) private {
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: a.chainId,
                recipient: a.receiver,
                gasLimit: CALLBACK_GAS_LIMIT,
                payload: abi.encodeWithSignature(
                    "applyProtection(address,bytes32,bytes32,uint8,uint256,uint256,uint256)",
                    address(0),
                    a.incidentId,
                    a.marketId,
                    a.actionType,
                    a.sequence,
                    a.chainId,
                    a.deadline
                )
            })
        );
    }

    function _ack(LogRecord calldata log_) private {
        bytes32 id = bytes32(log_.topic1);
        bytes32 actionId = bytes32(log_.topic3);
        ActionRecord storage a = actions[actionId];
        Incident storage incident = incidents[id];
        if (log_.opCode != 4 || log_.data.length != 64) {
            emit AcknowledgementRejected(id, actionId, "schema");
            return;
        }
        (uint256 result, uint256 sequence) = abi.decode(log_.data, (uint256, uint256));
        if (
            a.status != T.ActionStatus.Pending || a.incidentId != id || a.marketId != bytes32(log_.topic2)
                || a.sequence != sequence || result > 1
        ) {
            emit AcknowledgementRejected(id, actionId, "identity or status");
            return;
        }
        if (a.chainId != log_.chainId || a.receiver != log_.contractAddress) {
            emit AcknowledgementRejected(id, actionId, "source");
            return;
        }
        if (!_live(incident) || block.timestamp > a.deadline || block.timestamp > incident.expiresAt) {
            emit AcknowledgementRejected(id, actionId, "expired or closed");
            return;
        }
        --incident.pendingActions;
        if (result == 0) {
            Plan memory plan = _plan(incident.origin, incident.configurationVersion);
            uint8 index = _index(plan, a.marketId);
            if (index == plan.length) revert InvalidOperation();
            a.status = T.ActionStatus.Confirmed;
            incident.completedMask |= uint32(1) << index;
            --incident.remainingMarkets;
            emit AcknowledgementVerified(id, a.marketId, actionId, 0);
            _advance(id, plan);
        } else {
            a.status = T.ActionStatus.Failed;
            ++incident.failures;
            emit AcknowledgementVerified(id, a.marketId, actionId, 1);
        }
        _finish(id);
    }

    function _live(Incident storage incident) private view returns (bool) {
        return incident.status == T.IncidentStatus.Active || incident.status == T.IncidentStatus.Blocked;
    }

    function _finish(bytes32 id) private {
        Incident storage incident = incidents[id];
        T.IncidentStatus next = incident.remainingMarkets == 0
            ? T.IncidentStatus.Contained
            : incident.failures > 0 ? T.IncidentStatus.Blocked : T.IncidentStatus.Active;
        if (next != incident.status) {
            incident.status = next;
            emit IncidentStatusChanged(id, next);
        }
    }

    function expireAction(bytes32 actionId) external {
        ActionRecord storage a = actions[actionId];
        Incident storage incident = incidents[a.incidentId];
        if (a.status != T.ActionStatus.Pending || block.timestamp <= a.deadline || !_live(incident)) {
            revert InvalidOperation();
        }
        a.status = T.ActionStatus.Expired;
        --incident.pendingActions;
        ++incident.failures;
        emit ActionExpired(actionId);
        _finish(a.incidentId);
    }

    function retryAction(bytes32 actionId) external onlyOwner {
        ActionRecord storage a = actions[actionId];
        Incident storage incident = incidents[a.incidentId];
        if (
            (a.status != T.ActionStatus.Failed && a.status != T.ActionStatus.Expired) || !_live(incident)
                || block.timestamp >= incident.expiresAt
                || nodeStates[a.incidentId][a.marketId].currentAction != actionId
        ) revert InvalidOperation();
        --incident.failures;
        _request(
            a.incidentId, a.marketId, a.actionType, registry.getMarketAt(a.marketId, incident.configurationVersion)
        );
        _finish(a.incidentId);
    }

    function expireIncident(bytes32 id) external {
        Incident storage incident = incidents[id];
        if (!_live(incident) || block.timestamp <= incident.expiresAt) revert InvalidOperation();
        incident.status = T.IncidentStatus.Expired;
        emit IncidentStatusChanged(id, T.IncidentStatus.Expired);
    }

    function cancelIncident(bytes32 id) external onlyOwner {
        if (!_live(incidents[id])) revert InvalidOperation();
        incidents[id].status = T.IncidentStatus.Cancelled;
        emit IncidentStatusChanged(id, T.IncidentStatus.Cancelled);
    }

    function getIncident(bytes32 id) external view returns (Incident memory) {
        return incidents[id];
    }

    function getIncidentMarkets(bytes32 id) external view returns (bytes32[] memory ids) {
        if (incidents[id].status == T.IncidentStatus.None) return new bytes32[](0);
        Plan memory plan = _plan(incidents[id].origin, incidents[id].configurationVersion);
        ids = new bytes32[](plan.length);
        for (uint256 i; i < plan.length; ++i) {
            ids[i] = plan.ids[i];
        }
    }

    function getNode(bytes32 id, bytes32 market) external view returns (Node memory node) {
        Incident storage incident = incidents[id];
        if (incident.status == T.IncidentStatus.None) return node;
        Plan memory plan = _plan(incident.origin, incident.configurationVersion);
        uint8 index = _index(plan, market);
        if (index == plan.length) return node;
        DependencyRegistry.Market memory m = registry.getMarketAt(market, incident.configurationVersion);
        NodeState storage state = nodeStates[id][market];
        node.receiver = m.receiver;
        node.chainId = m.chainId;
        node.supportedActions = m.supportedActions;
        node.depth = state.depth;
        node.risk = state.risk;
        node.currentAction = state.currentAction;
        node.discovered = true;
        node.completed = incident.completedMask & (uint32(1) << index) != 0;
        for (uint8 i; i < plan.length; ++i) {
            if (plan.parents[index] & (uint32(1) << i) != 0) {
                ++node.requiredParents;
                if (incident.completedMask & (uint32(1) << i) != 0) ++node.confirmedParents;
            }
        }
    }

    function getAction(bytes32 id) external view returns (ActionRecord memory) {
        return actions[id];
    }

    function coverDebt() external {
        _coverDebt();
    }
}
