// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {CascadraReactive} from "../src/CascadraReactive.sol";
import {CascadraMarket} from "../src/CascadraMarket.sol";
import {DependencyRegistry} from "../src/DependencyRegistry.sol";
import {ProtectionReceiver} from "../src/ProtectionReceiver.sol";
import {CascadraTypes as T} from "../src/CascadraTypes.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";

contract MockSystem {
    struct Request {
        address sender;
        ISystemContract.CallbackConfiguration_V_1_0 config;
    }
    Request[] private requests;
    uint256 public subscriptionCount;

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external {
        ++subscriptionCount;
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory config) external {
        requests.push(Request(msg.sender, config));
    }

    function get(uint256 i) external view returns (Request memory) {
        return requests[i];
    }

    function count() external view returns (uint256) {
        return requests.length;
    }

    function debt(address) external pure returns (uint256) {
        return 0;
    }
    receive() external payable {}
}

contract MockProxy {
    mapping(address => uint256) public debt;
    error InDebt();

    function setDebt(address target, uint256 amount) external {
        debt[target] = amount;
    }

    function deliver(address target, address sender, bytes memory payload, uint256 gasLimit) external {
        if (debt[target] > 0) revert InDebt();
        // Match Reactive Omni: replace the first ABI argument with the requesting contract.
        assembly { mstore(add(payload, 36), sender) }
        (bool ok, bytes memory result) = target.call{gas: gasLimit}(payload);
        if (!ok) assembly { revert(add(result, 32), mload(result)) }
    }
    receive() external payable {}
}

/// @dev Event-only request path, without the integration mock's expensive callback queue storage.
contract EventOnlySystem {
    event CallbackRequest(
        uint256 indexed chainId, address indexed sender, address indexed recipient, uint8 version, bytes configuration
    );

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory config) external {
        emit CallbackRequest(config.chainId, msg.sender, config.recipient, 0, abi.encode(config));
    }
}

contract CascadraTest is Test {
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    uint256 constant BASE = 84532;
    uint256 constant UNI = 1301;
    bytes32 constant A = keccak256("MARKET_A");
    bytes32 constant B = keccak256("MARKET_B");
    bytes32 constant C = keccak256("MARKET_C");
    bytes32 constant D = keccak256("MARKET_D");
    bytes32 constant E = keccak256("MARKET_E");
    bytes32 constant F = keccak256("MARKET_F");
    DependencyRegistry registry;
    CascadraReactive engine;
    MockSystem system;
    MockProxy proxy;
    mapping(bytes32 => CascadraMarket) markets;
    mapping(bytes32 => ProtectionReceiver) receivers;

    function setUp() public {
        vm.warp(1_800_000_000);
        MockSystem mock = new MockSystem();
        vm.etch(SYSTEM, address(mock).code);
        system = MockSystem(payable(SYSTEM));
        proxy = new MockProxy();
        registry = new DependencyRegistry(address(this));
        engine = new CascadraReactive(registry, address(this));
        _market(A, BASE);
        _market(B, BASE);
        _market(C, UNI);
        _market(D, UNI);
        _market(E, BASE);
        _market(F, UNI);
        registry.setDependency(A, B, T.DependencyType.Collateral, 0.9e18, 0.9e18, true);
        registry.setDependency(B, C, T.DependencyType.Liquidity, 0.8e18, 0.9e18, true);
        registry.setDependency(A, D, T.DependencyType.Oracle, 0.4e18, 0.8e18, true);
        registry.setDependency(C, F, T.DependencyType.SecondaryMarket, 0.7e18, 0.8e18, true);
        vm.chainId(BASE);
    }

    function _market(bytes32 id, uint256 chainId) private {
        vm.chainId(chainId);
        markets[id] = new CascadraMarket(id, address(this), 63);
        receivers[id] = new ProtectionReceiver(IPayable(payable(address(proxy))), address(engine), markets[id]);
        markets[id].setAuthorisedReceiver(address(receivers[id]));
        registry.registerMarket(id, address(markets[id]), address(receivers[id]), chainId, 63);
        engine.subscribeMarket(id);
    }

    function _relay(Vm.Log memory entry, uint256 chainId) private {
        IReactive.LogRecord memory log_;
        log_.chainId = chainId;
        log_.contractAddress = entry.emitter;
        log_.topic0 = uint256(entry.topics[0]);
        if (entry.topics.length > 1) log_.topic1 = uint256(entry.topics[1]);
        if (entry.topics.length > 2) log_.topic2 = uint256(entry.topics[2]);
        if (entry.topics.length > 3) log_.topic3 = uint256(entry.topics[3]);
        log_.data = entry.data;
        log_.opCode = entry.topics.length;
        vm.prank(SYSTEM);
        engine.react(log_);
    }

    function _start() private returns (bytes32 id) {
        vm.chainId(BASE);
        vm.recordLogs();
        id = markets[A].triggerRiskEvent(0, 0.9e18);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _relay(logs[0], BASE);
    }

    function _action(bytes32 id, bytes32 market) private view returns (CascadraReactive.ActionRecord memory) {
        return engine.getAction(engine.getNode(id, market).currentAction);
    }

    function _ack(bytes32 id, bytes32 market, uint256 result) private view returns (IReactive.LogRecord memory log_) {
        CascadraReactive.Node memory n = engine.getNode(id, market);
        CascadraReactive.ActionRecord memory a = engine.getAction(n.currentAction);
        log_.chainId = a.chainId;
        log_.contractAddress = a.receiver;
        log_.topic0 = engine.ACK_TOPIC();
        log_.topic1 = uint256(id);
        log_.topic2 = uint256(market);
        log_.topic3 = uint256(n.currentAction);
        log_.opCode = 4;
        log_.data = abi.encode(result, a.sequence);
    }

    function _react(IReactive.LogRecord memory log_) private {
        vm.prank(SYSTEM);
        engine.react(log_);
    }

    function _deliver(uint256 index) private {
        MockSystem.Request memory r = system.get(index);
        vm.chainId(r.config.chainId);
        vm.recordLogs();
        proxy.deliver(r.config.recipient, r.sender, r.config.payload, r.config.gasLimit);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == bytes32(engine.ACK_TOPIC())) _relay(logs[i], r.config.chainId);
        }
    }

    function test_noEventNoIntervention() public view {
        assertEq(system.count(), 0);
    }

    function test_fullLoopUsesRealCallbackPayloadAndActualAcknowledgementLogs() public {
        bytes32 id = _start();
        assertEq(system.count(), 2);
        assertEq(_action(id, B).actionType, 2);
        assertEq(engine.getNode(id, B).risk, 0.729e18);
        assertEq(engine.getNode(id, C).currentAction, bytes32(0));
        _deliver(0); // B applies collateral restriction; actual receiver acknowledgement unlocks C.
        assertEq(markets[B].collateralCapacityBps(), 5_000);
        assertEq(system.count(), 3);
        assertEq(engine.getNode(id, C).risk, 0.52488e18);
        _deliver(1); // D oracle protection.
        assertTrue(markets[D].operationsRestricted());
        _deliver(2); // C then unlocks F.
        assertEq(system.count(), 4);
        _deliver(3);
        assertTrue(markets[F].borrowingRestricted());
        assertFalse(markets[E].restricted());
        assertFalse(engine.getNode(id, E).discovered);
        assertEq(uint8(engine.getIncident(id).status), uint8(T.IncidentStatus.Contained));
        assertEq(engine.getIncident(id).pendingActions, 0);
    }

    function test_onlySystemCanReact() public {
        IReactive.LogRecord memory log_;
        vm.expectRevert();
        engine.react(log_);
    }

    function test_duplicateRiskDoesNotDuplicateActions() public {
        bytes32 id = _start();
        IReactive.LogRecord memory log_;
        log_.chainId = BASE;
        log_.contractAddress = address(markets[A]);
        log_.topic0 = engine.RISK_TOPIC();
        log_.topic1 = uint256(id);
        log_.topic2 = uint256(A);
        log_.opCode = 3;
        log_.data = abi.encode(uint256(0), uint256(0.9e18), block.timestamp);
        _react(log_);
        assertEq(system.count(), 2);
    }

    function test_forgedRiskSourceChainStaleFutureAndMalformedRejected() public {
        IReactive.LogRecord memory log_;
        log_.chainId = BASE;
        log_.contractAddress = address(markets[E]);
        log_.topic0 = engine.RISK_TOPIC();
        log_.topic1 = 123;
        log_.topic2 = uint256(A);
        log_.opCode = 3;
        log_.data = abi.encode(uint256(0), uint256(0.9e18), block.timestamp);
        _react(log_);
        log_.contractAddress = address(markets[A]);
        log_.chainId = UNI;
        _react(log_);
        log_.chainId = BASE;
        log_.data = abi.encode(uint256(0), uint256(0.9e18), block.timestamp - 301);
        _react(log_);
        log_.data = abi.encode(uint256(0), uint256(0.9e18), block.timestamp + 1);
        _react(log_);
        log_.data = hex"00";
        _react(log_);
        log_.data = abi.encode(uint256(256), uint256(0.9e18), block.timestamp);
        _react(log_);
        assertEq(uint8(engine.getIncident(bytes32(uint256(123))).status), 0);
        assertEq(system.count(), 0);
    }

    function test_forgedAcknowledgementsCannotAdvanceBranch() public {
        bytes32 id = _start();
        IReactive.LogRecord memory valid = _ack(id, B, 0);
        IReactive.LogRecord memory bad = _ack(id, B, 0);
        bad.contractAddress = address(receivers[E]);
        _react(bad);
        bad = _ack(id, B, 0);
        bad.chainId = UNI;
        _react(bad);
        bad = _ack(id, B, 0);
        bad.topic2 = uint256(E);
        _react(bad);
        bad = _ack(id, B, 0);
        bad.topic1 = 999;
        _react(bad);
        bad = _ack(id, B, 0);
        bad.topic3 = 999;
        _react(bad);
        bad = _ack(id, B, 0);
        bad.data = abi.encode(uint256(0), uint256(999));
        _react(bad);
        bad = _ack(id, B, 2);
        _react(bad);
        bad = _ack(id, B, 0);
        bad.opCode = 3;
        _react(bad);
        bad = _ack(id, B, 0);
        bad.data = hex"00";
        _react(bad);
        assertEq(system.count(), 2);
        assertEq(uint8(_action(id, B).status), uint8(T.ActionStatus.Pending));
        _react(valid);
        assertEq(system.count(), 3);
        _react(valid);
        assertEq(system.count(), 3);
    }

    function test_destinationRevertBlocksOnlyItsBranchAndRetryUsesFreshId() public {
        bytes32 id = _start();
        bytes32 original = engine.getNode(id, B).currentAction;
        markets[B].setAuthorisedReceiver(address(0x123));
        _deliver(0);
        assertEq(uint8(_action(id, B).status), uint8(T.ActionStatus.Failed));
        assertEq(uint8(engine.getIncident(id).status), uint8(T.IncidentStatus.Blocked));
        assertEq(system.count(), 2);
        _deliver(1); // Independent oracle branch still progresses.
        markets[B].setAuthorisedReceiver(address(receivers[B]));
        vm.prank(address(0xBAD));
        vm.expectRevert();
        engine.retryAction(original);
        engine.retryAction(original);
        assertNotEq(engine.getNode(id, B).currentAction, original);
        _deliver(2);
        _deliver(3);
        _deliver(4);
        assertEq(uint8(engine.getIncident(id).status), uint8(T.IncidentStatus.Contained));
    }

    function test_missingCallbackFundingRemainsPendingThenExpires() public {
        bytes32 id = _start();
        proxy.setDebt(address(receivers[B]), 1 ether);
        MockSystem.Request memory r = system.get(0);
        vm.expectRevert(MockProxy.InDebt.selector);
        proxy.deliver(r.config.recipient, r.sender, r.config.payload, r.config.gasLimit);
        assertEq(system.count(), 2);
        assertEq(uint8(_action(id, B).status), uint8(T.ActionStatus.Pending));
        bytes32 actionId = engine.getNode(id, B).currentAction;
        vm.warp(_action(id, B).deadline + 1);
        _react(_ack(id, B, 0)); // Late receipt does not count.
        engine.expireAction(actionId);
        assertEq(uint8(engine.getAction(actionId).status), uint8(T.ActionStatus.Expired));
        assertEq(uint8(engine.getIncident(id).status), uint8(T.IncidentStatus.Blocked));
        assertEq(engine.getNode(id, C).currentAction, bytes32(0));
    }

    function test_receiverAuthenticationMarketBindingExpiryAndGas() public {
        bytes32 id = _start();
        CascadraReactive.ActionRecord memory a = _action(id, B);
        vm.expectRevert();
        receivers[B].applyProtection(address(engine), id, B, 2, a.sequence, BASE, a.deadline);
        vm.prank(address(proxy));
        vm.expectRevert();
        receivers[B].applyProtection(address(0xBAD), id, B, 2, a.sequence, BASE, a.deadline);
        vm.prank(address(proxy));
        vm.expectRevert();
        receivers[B].applyProtection(address(engine), id, E, 2, a.sequence, BASE, a.deadline);
        vm.prank(address(proxy));
        vm.expectRevert();
        receivers[B].applyProtection(address(engine), id, B, 2, a.sequence, UNI, a.deadline);
        MockSystem.Request memory r = system.get(0);
        vm.expectRevert();
        proxy.deliver(r.config.recipient, r.sender, r.config.payload, 1000);
        assertFalse(markets[B].restricted());
        vm.warp(a.deadline + 1);
        vm.expectRevert(ProtectionReceiver.RequestExpired.selector);
        proxy.deliver(r.config.recipient, r.sender, r.config.payload, r.config.gasLimit);
    }

    function test_receiverRedeliveryIsIdempotentAndReemitsReceipt() public {
        bytes32 id = _start();
        _deliver(0);
        uint256 count = system.count();
        _deliver(0);
        assertEq(system.count(), count);
        assertEq(uint8(_action(id, B).status), uint8(T.ActionStatus.Confirmed));
    }

    function test_configurationIsSnapshottedAcrossAcknowledgements() public {
        bytes32 id = _start();
        registry.updateMarket(C, address(markets[C]), address(0xBAD), BASE, 1);
        registry.setDependency(B, C, T.DependencyType.Liquidity, 0, 0, false);
        _deliver(0);
        assertEq(_action(id, C).receiver, address(receivers[C]));
        assertEq(_action(id, C).chainId, UNI);
        assertEq(engine.getNode(id, C).risk, 0.52488e18);
    }

    function test_convergingParentsWaitAndAggregateInStableOrder() public {
        registry.setDependency(D, C, T.DependencyType.Oracle, 0.8e18, 1e18, true);
        bytes32 id = _start();
        _deliver(0);
        assertEq(system.count(), 2);
        _deliver(1);
        assertEq(system.count(), 3);
        uint256 expected = 1e18 - uint256(1e18 - 0.52488e18) * (1e18 - 0.2304e18) / 1e18;
        assertEq(engine.getNode(id, C).risk, expected);
        assertEq(engine.getNode(id, C).confirmedParents, 2);
    }

    function test_cyclesTerminateWithoutReenteringOrigin() public {
        registry.setDependency(F, A, T.DependencyType.SecondaryMarket, 1e18, 1e18, true);
        bytes32 id = _start();
        _deliver(0);
        _deliver(1);
        _deliver(2);
        _deliver(3);
        assertEq(system.count(), 4);
        assertEq(uint8(engine.getIncident(id).status), uint8(T.IncidentStatus.Contained));
    }

    function test_expiredAndCancelledIncidentsDoNotAdvance() public {
        bytes32 id = _start();
        vm.warp(engine.getIncident(id).expiresAt + 1);
        engine.expireIncident(id);
        _react(_ack(id, B, 0));
        assertEq(system.count(), 2);
        bytes32 expiredAction = engine.getNode(id, B).currentAction;
        vm.expectRevert();
        engine.retryAction(expiredAction);
        bytes32 second = _start();
        engine.cancelIncident(second);
        _react(_ack(second, B, 0));
        assertEq(system.count(), 4);
    }

    function test_registryAndRecoveryAreOwnerOnlyAndZeroWeightEdgesCanBeUpdated() public {
        vm.prank(address(0xBAD));
        vm.expectRevert();
        registry.setDependency(A, E, T.DependencyType.Collateral, 1e18, 1e18, true);
        vm.prank(address(0xBAD));
        vm.expectRevert();
        markets[B].recover();
        vm.expectRevert();
        markets[B].applyProtection(bytes32(uint256(1)), 5, 1);
        vm.expectRevert();
        registry.setDependency(A, A, T.DependencyType.Collateral, 1e18, 1e18, true);
        vm.expectRevert();
        registry.setDependency(A, E, T.DependencyType.Collateral, 2e18, 1e18, true);
        registry.setDependency(A, E, T.DependencyType.Collateral, 0, 0, false);
        registry.setDependency(A, E, T.DependencyType.Collateral, 1e18, 1e18, true);
        assertEq(registry.getOutgoingEdges(A).length, 3);
    }

    function test_policyBoundariesAndCapabilities() public view {
        assertEq(engine.selectAction(0.249999e18, T.DependencyType.Collateral, 63), 0);
        assertEq(engine.selectAction(0.25e18, T.DependencyType.Collateral, 63), 1);
        assertEq(engine.selectAction(0.5e18, T.DependencyType.Collateral, 63), 2);
        assertEq(engine.selectAction(0.25e18, T.DependencyType.Liquidity, 63), 3);
        assertEq(engine.selectAction(0.5e18, T.DependencyType.Oracle, 63), 4);
        assertEq(engine.selectAction(0.75e18, T.DependencyType.Oracle, 63), 5);
        assertEq(engine.selectAction(0.9e18, T.DependencyType.Oracle, 1), 0);
    }

    function test_depthBoundStopsLongPaths() public {
        registry.setDependency(F, E, T.DependencyType.SecondaryMarket, 1e18, 1e18, true);
        bytes32 id = _start();
        for (uint256 i; i < system.count(); ++i) {
            _deliver(i);
        }
        assertFalse(engine.getNode(id, E).discovered);
        assertEq(system.count(), 4);
        assertEq(uint8(engine.getIncident(id).status), uint8(T.IncidentStatus.Contained));
    }

    function test_crossEdgeCannotBypassExecutionDepthBound() public {
        registry.setDependency(D, B, T.DependencyType.Oracle, 1e18, 1e18, true);
        bytes32 id = _start();
        for (uint256 i; i < system.count(); ++i) {
            _deliver(i);
        }
        assertEq(engine.getNode(id, B).depth, 2);
        assertEq(engine.getNode(id, C).depth, 3);
        assertEq(engine.getNode(id, F).currentAction, bytes32(0));
        assertEq(uint8(engine.getIncident(id).status), uint8(T.IncidentStatus.Contained));
    }

    function test_registryEnforcesSixMarketsAndFourOutgoingEdges() public {
        vm.expectRevert(DependencyRegistry.GraphLimit.selector);
        registry.registerMarket(keccak256("SEVENTH"), address(1), address(2), BASE, 63);
        registry.setDependency(A, E, T.DependencyType.Collateral, 1e18, 1e18, true);
        registry.setDependency(A, F, T.DependencyType.Collateral, 1e18, 1e18, true);
        vm.expectRevert(DependencyRegistry.GraphLimit.selector);
        registry.setDependency(A, C, T.DependencyType.Collateral, 1e18, 1e18, true);
    }

    function test_concurrentIncidentsDoNotDowngradeExistingRestrictions() public {
        bytes32 first = _start();
        vm.recordLogs();
        bytes32 second = markets[A].triggerRiskEvent(0, 0.99e18);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _relay(logs[0], BASE);
        _deliver(2); // Higher-severity second incident applies an emergency pause first.
        assertTrue(markets[B].paused());
        _deliver(0); // Earlier collateral restriction cannot undo that pause.
        assertTrue(markets[B].paused());
        assertTrue(markets[B].borrowingRestricted());
        assertNotEq(first, second);
    }

    function test_marketRestrictionsAreDistinctAndOwnerCanRecover() public {
        vm.prank(address(receivers[B]));
        markets[B].applyProtection(bytes32(uint256(1)), 2, 1);
        assertEq(markets[B].collateralCapacityBps(), 5_000);
        assertFalse(markets[B].borrowingRestricted());
        assertFalse(markets[B].depositsRestricted());
        assertFalse(markets[B].operationsRestricted());
        markets[B].recover();
        assertFalse(markets[B].restricted());
        assertEq(markets[B].collateralCapacityBps(), 10_000);
    }

    function test_sixMarketReactionsFitOmniGasBudget() public {
        EventOnlySystem emitter = new EventOnlySystem();
        vm.etch(SYSTEM, address(emitter).code);
        bytes32 id = keccak256("GAS_BUDGET");
        IReactive.LogRecord memory log_;
        log_.chainId = BASE;
        log_.contractAddress = address(markets[A]);
        log_.topic0 = engine.RISK_TOPIC();
        log_.topic1 = uint256(id);
        log_.topic2 = uint256(A);
        log_.opCode = 3;
        log_.data = abi.encode(uint256(0), uint256(0.9e18), block.timestamp);
        _limitedReaction(log_, "Origin reaction gas");
        assertEq(engine.getIncident(id).pendingActions, 2);
        _limitedReaction(_ack(id, B, 0), "B acknowledgement reaction gas");
        _limitedReaction(_ack(id, D, 0), "D acknowledgement reaction gas");
        _limitedReaction(_ack(id, C, 0), "C acknowledgement reaction gas");
        _limitedReaction(_ack(id, F, 0), "F acknowledgement reaction gas");
        assertEq(uint8(engine.getIncident(id).status), uint8(T.IncidentStatus.Contained));
    }

    function _limitedReaction(IReactive.LogRecord memory log_, string memory label) private {
        vm.prank(SYSTEM);
        uint256 beforeGas = gasleft();
        (bool ok,) = address(engine).call{gas: 800_000}(abi.encodeCall(engine.react, (log_)));
        uint256 used = beforeGas - gasleft();
        emit log_named_uint(label, used);
        assertTrue(ok, "Reaction exceeded local 800k budget or reverted");
    }

    function testFuzz_riskBounds(uint256 score, uint256 weight, uint256 sensitivity) public {
        score = bound(score, 1, 1e18);
        weight = bound(weight, 1, 1e18);
        sensitivity = bound(sensitivity, 1, 1e18);
        registry.setDependency(A, B, T.DependencyType.Collateral, weight, sensitivity, true);
        vm.chainId(BASE);
        vm.recordLogs();
        bytes32 id = markets[A].triggerRiskEvent(0, score);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _relay(logs[0], BASE);
        uint256 expected = score * weight / 1e18 * sensitivity / 1e18;
        assertEq(engine.getNode(id, B).risk, expected);
        assertLe(expected, score);
    }
}
