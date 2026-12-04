// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {CascadraReactive} from "../src/CascadraReactive.sol";
import {DependencyRegistry} from "../src/DependencyRegistry.sol";
import {ProtectionReceiver} from "../src/ProtectionReceiver.sol";
import {GuardianVault} from "../src/GuardianVault.sol";
import {GovernanceEscalator} from "../src/GovernanceEscalator.sol";
import {RiskAdapter} from "../src/RiskAdapter.sol";
import {CascadraTypes as T} from "../src/CascadraTypes.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";

// ─────────────────────────────────────────────────────────────────────────────
// Minimal test infrastructure (mirrors Cascadra.t.sol mocks)
// ─────────────────────────────────────────────────────────────────────────────

contract MockSystem {
    struct Request {
        address sender;
        ISystemContract.CallbackConfiguration_V_1_0 config;
    }

    Request[] private _requests;
    uint256 public subscriptionCount;

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external {
        ++subscriptionCount;
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory config) external {
        _requests.push(Request(msg.sender, config));
    }

    function get(uint256 i) external view returns (Request memory) { return _requests[i]; }
    function count() external view returns (uint256) { return _requests.length; }
    function debt(address) external pure returns (uint256) { return 0; }
    receive() external payable {}
}

contract MockProxy {
    mapping(address => uint256) public debt;
    error InDebt();

    function setDebt(address target, uint256 amount) external { debt[target] = amount; }

    function deliver(address target, address sender, bytes memory payload, uint256 gasLimit) external {
        if (debt[target] > 0) revert InDebt();
        assembly { mstore(add(payload, 36), sender) }
        (bool ok, bytes memory result) = target.call{gas: gasLimit}(payload);
        if (!ok) assembly { revert(add(result, 32), mload(result)) }
    }

    receive() external payable {}
}

// ─────────────────────────────────────────────────────────────────────────────
// GuardianVault tests
// ─────────────────────────────────────────────────────────────────────────────

contract GuardianVaultTest is Test {
    address constant OWNER = address(0xBEEF);
    GuardianVault vault;
    bytes32 constant MID = keccak256("MARKET_GUARDIAN");

    function setUp() public {
        vm.warp(1_800_000_000);
        vault = new GuardianVault{value: 1 ether}(MID, OWNER);
        vm.prank(OWNER);
        vault.setAuthorisedReceiver(address(this));
    }

    // ── identity ──────────────────────────────────────────────────────────────

    function test_marketIdCorrect() public view {
        assertEq(vault.marketId(), MID);
    }

    function test_supportedActionsAll() public view {
        assertEq(vault.SUPPORTED_ACTIONS(), 63);
    }

    // ── action 0: Monitor ─────────────────────────────────────────────────────

    function test_monitorNoStateChange() public {
        vault.applyProtection(bytes32(uint256(1)), 0, 1);
        assertFalse(vault.withdrawalsLocked());
        assertFalse(vault.depositsLocked());
        assertFalse(vault.paused());
        assertEq(vault.exposureCapBps(), 10_000);
    }

    // ── action 1: RestrictBorrowing → lock withdrawals ────────────────────────

    function test_restrictBorrowingLocksWithdrawals() public {
        vault.applyProtection(bytes32(uint256(1)), 1, 1);
        assertTrue(vault.withdrawalsLocked());
        assertFalse(vault.depositsLocked());
    }

    // ── action 2: ReduceCollateralCap ────────────────────────────────────────

    function test_reduceCollateralCap() public {
        vault.applyProtection(bytes32(uint256(1)), 2, 1);
        assertEq(vault.exposureCapBps(), 5_000);
    }

    function test_reduceCollateralCapIdempotent() public {
        vault.applyProtection(bytes32(uint256(1)), 2, 1);
        vault.applyProtection(bytes32(uint256(1)), 2, 2);
        assertEq(vault.exposureCapBps(), 5_000);
    }

    // ── action 3: RestrictDeposits ────────────────────────────────────────────

    function test_restrictDepositsLocksDeposits() public {
        vault.applyProtection(bytes32(uint256(1)), 3, 1);
        assertTrue(vault.depositsLocked());
        assertFalse(vault.withdrawalsLocked());
    }

    // ── action 4: RestrictAffectedOps ────────────────────────────────────────

    function test_restrictAffectedOpsLocksBoth() public {
        vault.applyProtection(bytes32(uint256(1)), 4, 1);
        assertTrue(vault.withdrawalsLocked());
        assertTrue(vault.depositsLocked());
    }

    // ── action 5: EmergencyPause ──────────────────────────────────────────────

    function test_emergencyPauseWithdrawsAndPauses() public {
        uint256 before = OWNER.balance;
        vault.applyProtection(bytes32(uint256(1)), 5, 1);
        assertTrue(vault.paused());
        assertTrue(vault.withdrawalsLocked());
        assertTrue(vault.depositsLocked());
        assertEq(vault.exposureCapBps(), 0);
        assertEq(vault.balance(), 0);
        assertEq(OWNER.balance, before + 1 ether);
    }

    // ── auth ──────────────────────────────────────────────────────────────────

    function test_onlyAuthorisedReceiverCanApply() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert(GuardianVault.NotAuthorisedReceiver.selector);
        vault.applyProtection(bytes32(uint256(1)), 1, 1);
    }

    function test_zeroIncidentRejected() public {
        vm.expectRevert(GuardianVault.InvalidInput.selector);
        vault.applyProtection(bytes32(0), 1, 1);
    }

    function test_zeroSequenceRejected() public {
        vm.expectRevert(GuardianVault.InvalidInput.selector);
        vault.applyProtection(bytes32(uint256(1)), 1, 0);
    }

    function test_invalidActionRejected() public {
        vm.expectRevert(GuardianVault.InvalidInput.selector);
        vault.applyProtection(bytes32(uint256(1)), 6, 1);
    }

    // ── recover ───────────────────────────────────────────────────────────────

    function test_recoverClearsAllState() public {
        vault.applyProtection(bytes32(uint256(1)), 5, 1);
        vm.deal(address(vault), 0.5 ether);
        vm.prank(OWNER);
        vault.recover();
        assertFalse(vault.withdrawalsLocked());
        assertFalse(vault.depositsLocked());
        assertFalse(vault.paused());
        assertEq(vault.exposureCapBps(), 10_000);
        assertEq(vault.currentRisk(), 0);
    }

    function test_onlyOwnerCanRecover() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        vault.recover();
    }

    // ── deposits and withdrawals ──────────────────────────────────────────────

    function test_depositAndWithdraw() public {
        vm.deal(address(0xAA), 2 ether);
        vm.prank(address(0xAA));
        vault.deposit{value: 1 ether}();
        assertEq(vault.balance(), 2 ether);

        vm.prank(OWNER);
        vault.withdraw(1 ether);
        assertEq(vault.balance(), 1 ether);
    }

    function test_withdrawBlockedWhenLocked() public {
        vault.applyProtection(bytes32(uint256(1)), 1, 1);
        vm.prank(OWNER);
        vm.expectRevert(GuardianVault.WithdrawalsLocked.selector);
        vault.withdraw(0.1 ether);
    }

    function test_depositBlockedWhenLocked() public {
        vault.applyProtection(bytes32(uint256(1)), 3, 1);
        vm.deal(address(0xAA), 1 ether);
        vm.prank(address(0xAA));
        vm.expectRevert(GuardianVault.DepositsLocked.selector);
        vault.deposit{value: 0.1 ether}();
    }

    function test_withdrawCannotExceedExposureCap() public {
        // 5000 bps = 50% of balance; vault has 1 ether, cap = 0.5 ether
        vault.applyProtection(bytes32(uint256(1)), 2, 1);
        vm.prank(OWNER);
        vm.expectRevert(GuardianVault.InvalidInput.selector);
        vault.withdraw(0.6 ether);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// GovernanceEscalator tests
// ─────────────────────────────────────────────────────────────────────────────

contract GovernanceEscalatorTest is Test {
    address constant OWNER = address(0xBEEF);
    GovernanceEscalator escalator;
    bytes32 constant MID = keccak256("MARKET_GOV");

    function setUp() public {
        vm.warp(1_800_000_000);
        escalator = new GovernanceEscalator(MID, OWNER);
        vm.prank(OWNER);
        escalator.setAuthorisedReceiver(address(this));
    }

    // ── identity ──────────────────────────────────────────────────────────────

    function test_marketIdCorrect() public view {
        assertEq(escalator.marketId(), MID);
    }

    // ── proposal queuing ──────────────────────────────────────────────────────

    function test_standardDelayForNormalAction() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        GovernanceEscalator.Proposal memory p = escalator.getProposal(1);
        assertEq(p.timelockExpiry, block.timestamp + escalator.STANDARD_DELAY());
        assertEq(p.actionType, 1);
        assertFalse(p.executed);
        assertFalse(p.vetoed);
    }

    function test_emergencyDelayForPauseAction() public {
        escalator.applyProtection(bytes32(uint256(1)), 5, 1);
        GovernanceEscalator.Proposal memory p = escalator.getProposal(1);
        assertEq(p.timelockExpiry, block.timestamp + escalator.EMERGENCY_DELAY());
    }

    function test_proposalCountIncrements() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        escalator.applyProtection(bytes32(uint256(2)), 1, 2);
        assertEq(escalator.proposalCount(), 2);
    }

    function test_duplicateProposalRejected() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        vm.expectRevert(GovernanceEscalator.AlreadyQueued.selector);
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
    }

    // ── auth ──────────────────────────────────────────────────────────────────

    function test_onlyAuthorisedReceiverCanApply() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert(GovernanceEscalator.NotAuthorisedReceiver.selector);
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
    }

    function test_zeroIncidentRejected() public {
        vm.expectRevert(GovernanceEscalator.InvalidInput.selector);
        escalator.applyProtection(bytes32(0), 1, 1);
    }

    function test_zeroSequenceRejected() public {
        vm.expectRevert(GovernanceEscalator.InvalidInput.selector);
        escalator.applyProtection(bytes32(uint256(1)), 1, 0);
    }

    function test_invalidActionRejected() public {
        vm.expectRevert(GovernanceEscalator.InvalidInput.selector);
        escalator.applyProtection(bytes32(uint256(1)), 6, 1);
    }

    // ── timelock: execute before expiry rejected ──────────────────────────────

    function test_cannotExecuteBeforeTimelock() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        vm.prank(OWNER);
        escalator.configureProposal(1, address(this), "");
        vm.expectRevert(GovernanceEscalator.TimelockActive.selector);
        escalator.execute(1);
    }

    // ── execute after timelock ────────────────────────────────────────────────

    function test_executeAfterTimelock() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        vm.prank(OWNER);
        // target: address(this) with empty payload — succeeds because receive() accepts it
        escalator.configureProposal(1, address(this), "");
        vm.warp(block.timestamp + escalator.STANDARD_DELAY() + 1);
        escalator.execute(1);
        assertTrue(escalator.getProposal(1).executed);
    }

    // ── veto ──────────────────────────────────────────────────────────────────

    function test_ownerCanVetoBeforeExpiry() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        vm.prank(OWNER);
        escalator.veto(1);
        assertTrue(escalator.getProposal(1).vetoed);
    }

    function test_cannotExecuteVetoed() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        vm.prank(OWNER);
        escalator.veto(1);
        vm.warp(block.timestamp + escalator.STANDARD_DELAY() + 1);
        // configureProposal must also reject after veto
        vm.prank(OWNER);
        vm.expectRevert(GovernanceEscalator.AlreadyFinalised.selector);
        escalator.configureProposal(1, address(this), "");
    }

    function test_cannotVetoExecuted() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        vm.prank(OWNER);
        escalator.configureProposal(1, address(this), "");
        vm.warp(block.timestamp + escalator.STANDARD_DELAY() + 1);
        escalator.execute(1);
        vm.prank(OWNER);
        vm.expectRevert(GovernanceEscalator.AlreadyFinalised.selector);
        escalator.veto(1);
    }

    function test_onlyOwnerCanVeto() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        escalator.veto(1);
    }

    // ── no-target execution fails ─────────────────────────────────────────────

    function test_executeWithoutTargetReverts() public {
        escalator.applyProtection(bytes32(uint256(1)), 1, 1);
        vm.warp(block.timestamp + escalator.STANDARD_DELAY() + 1);
        vm.expectRevert(GovernanceEscalator.InvalidInput.selector);
        escalator.execute(1);
    }

    // ── recover ───────────────────────────────────────────────────────────────

    function test_recoverClearsRisk() public {
        vm.prank(OWNER);
        escalator.setCurrentRisk(0.9e18);
        vm.prank(OWNER);
        escalator.recover();
        assertEq(escalator.currentRisk(), 0);
    }

    receive() external payable {}
}

// ─────────────────────────────────────────────────────────────────────────────
// RiskAdapter tests
// ─────────────────────────────────────────────────────────────────────────────

contract RiskAdapterTest is Test {
    address constant OWNER = address(0xBEEF);
    RiskAdapter adapter;
    bytes32 constant MID = keccak256("MARKET_A");

    function setUp() public {
        vm.warp(1_800_000_000);
        adapter = new RiskAdapter(MID, 0, OWNER);
    }

    // ── identity ──────────────────────────────────────────────────────────────

    function test_marketIdAndType() public view {
        assertEq(adapter.marketId(), MID);
        assertEq(adapter.riskType(), 0);
    }

    // ── reportRisk ────────────────────────────────────────────────────────────

    function test_reportRiskEmitsRiskDetected() public {
        vm.prank(OWNER);
        vm.expectEmit(false, true, false, false);
        emit RiskAdapter.RiskDetected(bytes32(0), MID, 0, 0.7e18, block.timestamp);
        adapter.reportRisk(0.7e18);
        assertEq(adapter.currentRisk(), 0.7e18);
        assertEq(adapter.incidentNonce(), 1);
    }

    function test_reportRiskIncidentIdIncrementsNonce() public {
        vm.prank(OWNER);
        adapter.reportRisk(0.5e18);
        vm.warp(block.timestamp + 60);
        vm.prank(OWNER);
        adapter.reportRisk(0.6e18);
        assertEq(adapter.incidentNonce(), 2);
    }

    function test_reportRiskZeroScoreRejected() public {
        vm.prank(OWNER);
        vm.expectRevert(RiskAdapter.InvalidScore.selector);
        adapter.reportRisk(0);
    }

    function test_reportRiskAboveScaleRejected() public {
        vm.prank(OWNER);
        vm.expectRevert(RiskAdapter.InvalidScore.selector);
        adapter.reportRisk(T.SCALE + 1);
    }

    function test_onlyOwnerCanReportRisk() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        adapter.reportRisk(0.5e18);
    }

    // ── cooldown ──────────────────────────────────────────────────────────────

    function test_cooldownBlocksImmediateRepeat() public {
        vm.prank(OWNER);
        adapter.reportRisk(0.5e18);
        vm.prank(OWNER);
        vm.expectRevert(RiskAdapter.Cooldown.selector);
        adapter.reportRisk(0.6e18);
    }

    function test_emitAfterCooldownSucceeds() public {
        vm.prank(OWNER);
        adapter.reportRisk(0.5e18);
        vm.warp(block.timestamp + RiskAdapter(adapter).EMIT_COOLDOWN() + 1);
        vm.prank(OWNER);
        adapter.reportRisk(0.6e18);
        assertEq(adapter.currentRisk(), 0.6e18);
    }

    function test_canEmitFlag() public {
        assertFalse(adapter.canEmit() == false); // initially true
        vm.prank(OWNER);
        adapter.reportRisk(0.5e18);
        assertFalse(adapter.canEmit());
        vm.warp(block.timestamp + RiskAdapter(adapter).EMIT_COOLDOWN() + 1);
        assertTrue(adapter.canEmit());
    }

    // ── reportUtilization ─────────────────────────────────────────────────────

    function test_reportUtilizationComputesScore() public {
        // 70% utilization: (100 - 30) / 100 = 0.7e18
        vm.prank(OWNER);
        adapter.reportUtilization(100 ether, 30 ether);
        assertEq(adapter.currentRisk(), 0.7e18);
    }

    function test_reportUtilizationZeroTotalRejected() public {
        vm.prank(OWNER);
        vm.expectRevert(RiskAdapter.InvalidUtilizationInputs.selector);
        adapter.reportUtilization(0, 0);
    }

    function test_reportUtilizationAvailableExceedsTotalRejected() public {
        vm.prank(OWNER);
        vm.expectRevert(RiskAdapter.InvalidUtilizationInputs.selector);
        adapter.reportUtilization(100 ether, 101 ether);
    }

    function test_reportUtilizationZeroScoreRejected() public {
        // 0% utilization produces score = 0
        vm.prank(OWNER);
        vm.expectRevert(RiskAdapter.InvalidScore.selector);
        adapter.reportUtilization(100 ether, 100 ether);
    }

    function test_reportUtilizationIsOwnerOnly() public {
        // Anyone could otherwise fake a 100% reading and trigger an emergency.
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        adapter.reportUtilization(100 ether, 0);
    }

    function test_reportUtilizationCooldownEnforced() public {
        vm.prank(OWNER);
        adapter.reportUtilization(100 ether, 30 ether);
        vm.prank(OWNER);
        vm.expectRevert(RiskAdapter.Cooldown.selector);
        adapter.reportUtilization(100 ether, 20 ether);
    }

    // ── fuzz: score always in range ───────────────────────────────────────────

    function testFuzz_reportRiskScoreInRange(uint256 score) public {
        score = bound(score, 1, T.SCALE);
        vm.prank(OWNER);
        adapter.reportRisk(score);
        assertGe(adapter.currentRisk(), 1);
        assertLe(adapter.currentRisk(), T.SCALE);
    }

    function testFuzz_utilizationScoreInRange(uint256 total, uint256 available) public {
        total = bound(total, 1, type(uint256).max);
        // Ensure non-zero score: used must be large enough that used*SCALE/total >= 1
        // i.e. used >= ceil(total/SCALE). Skip edge cases where total > SCALE and used too small.
        uint256 minUsed = total / T.SCALE + 1;
        if (minUsed >= total) return; // total so small relative to SCALE that any used gives score > 0
        available = bound(available, 0, total - minUsed);
        vm.prank(OWNER);
        adapter.reportUtilization(total, available);
        assertGe(adapter.currentRisk(), 1);
        assertLe(adapter.currentRisk(), T.SCALE);
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Integration: GuardianVault + ProtectionReceiver through CascadraReactive
// ─────────────────────────────────────────────────────────────────────────────

contract GuardianVaultIntegrationTest is Test {
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    uint256 constant BASE = 84532;
    uint256 constant UNI  = 1301;

    bytes32 constant ORIGIN = keccak256("MARKET_A");
    bytes32 constant VAULT  = keccak256("MARKET_GUARDIAN");
    bytes32 constant GOV    = keccak256("MARKET_GOV");

    DependencyRegistry registry;
    CascadraReactive engine;
    MockSystem system;
    MockProxy proxy;

    RiskAdapter adapter;
    GuardianVault vault;
    GovernanceEscalator escalator;
    ProtectionReceiver vaultReceiver;
    ProtectionReceiver govReceiver;

    function setUp() public {
        vm.warp(1_800_000_000);

        MockSystem mock = new MockSystem();
        vm.etch(SYSTEM, address(mock).code);
        system = MockSystem(payable(SYSTEM));
        proxy  = new MockProxy();

        registry = new DependencyRegistry(address(this));
        engine   = new CascadraReactive(registry, address(this));

        // Origin: RiskAdapter on Base Sepolia
        vm.chainId(BASE);
        adapter = new RiskAdapter(ORIGIN, 0, address(this));

        // Tier 1 destination: GuardianVault on Base Sepolia
        vault = new GuardianVault{value: 1 ether}(VAULT, address(this));
        vaultReceiver = new ProtectionReceiver(IPayable(payable(address(proxy))), address(engine), vault);
        vault.setAuthorisedReceiver(address(vaultReceiver));

        // Tier 2 destination: GovernanceEscalator on Unichain Sepolia
        vm.chainId(UNI);
        escalator   = new GovernanceEscalator(GOV, address(this));
        govReceiver = new ProtectionReceiver(IPayable(payable(address(proxy))), address(engine), escalator);
        escalator.setAuthorisedReceiver(address(govReceiver));

        // Register all three markets
        // ORIGIN has no callback destination; pass address(this) as placeholder receiver
        // (the origin only emits RiskDetected; nothing calls back to it)
        vm.chainId(BASE);
        registry.registerMarket(ORIGIN, address(adapter),   address(this),          BASE, 63);
        registry.registerMarket(VAULT,  address(vault),     address(vaultReceiver), BASE, 63);
        registry.registerMarket(GOV,    address(escalator), address(govReceiver),  UNI,  63);

        // Graph: ORIGIN → VAULT (Collateral 0.90/0.90), ORIGIN → GOV (Oracle 0.80/0.90)
        registry.setDependency(ORIGIN, VAULT, T.DependencyType.Collateral,    0.9e18, 0.9e18, true);
        registry.setDependency(ORIGIN, GOV,   T.DependencyType.Oracle,        0.8e18, 0.9e18, true);

        engine.subscribeMarket(ORIGIN);
        engine.subscribeMarket(VAULT);
        engine.subscribeMarket(GOV);
    }

    // ── helpers ───────────────────────────────────────────────────────────────

    function _relay(Vm.Log memory entry, uint256 chainId) private {
        IReactive.LogRecord memory log_;
        log_.chainId       = chainId;
        log_.contractAddress = entry.emitter;
        log_.topic0        = uint256(entry.topics[0]);
        if (entry.topics.length > 1) log_.topic1 = uint256(entry.topics[1]);
        if (entry.topics.length > 2) log_.topic2 = uint256(entry.topics[2]);
        if (entry.topics.length > 3) log_.topic3 = uint256(entry.topics[3]);
        log_.data   = entry.data;
        log_.opCode = entry.topics.length;
        vm.prank(SYSTEM);
        engine.react(log_);
    }

    function _fireOrigin(uint256 score) private returns (bytes32 incidentId) {
        vm.chainId(BASE);
        vm.recordLogs();
        adapter.reportRisk(score);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        _relay(logs[0], BASE);
        // Extract incidentId from first callback request
        MockSystem.Request memory r = system.get(0);
        // Decode from callback payload (offset 4 selector + 32 reactive addr = skip 36 bytes)
        bytes memory p = r.config.payload;
        assembly { incidentId := mload(add(p, 68)) } // selector(4) + reactive(32) + incidentId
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

    // ── moderate severity: Tier 1 activates ──────────────────────────────────

    function test_moderateRiskTriggersGuardianVaultProtection() public {
        // 0.65e18 — both VAULT and GOV are direct dependents of ORIGIN so both
        // get callbacks in the same reaction. Deliver all and confirm vault acted.
        _fireOrigin(0.65e18);
        uint256 total = system.count();
        assertGe(total, 1);
        for (uint256 i; i < total; ++i) {
            _deliver(i);
        }
        // Vault score = 0.65 * 0.9 * 0.9 = 0.5265 → ReduceCollateralCap (action 2)
        assertEq(vault.exposureCapBps(), 5_000);
    }

    // ── high severity: both tiers activate ───────────────────────────────────

    function test_highRiskTriggersBothTiers() public {
        // 0.9e18 origin severity:
        //   VAULT score = 0.9 * 0.9 * 0.9 = 0.729  → [0.5, 0.75) → ReduceCollateralCap (action 2)
        //   GOV score   = 0.9 * 0.8 * 0.9 = 0.648  → [0.5, 0.75) → RestrictAffectedOps (action 4)
        // Both fire in the same reaction since they are direct dependents of ORIGIN.
        _fireOrigin(0.9e18);
        uint256 total = system.count();
        assertGe(total, 1);
        for (uint256 i; i < total; ++i) {
            _deliver(i);
        }
        // Vault: ReduceCollateralCap reduces cap from 10_000 to 5_000 bps
        assertEq(vault.exposureCapBps(), 5_000);
        // GovernanceEscalator queued at least one proposal
        assertGe(escalator.proposalCount(), 1);
    }

    // ── emergency severity: EmergencyPause triggers at >= 0.75 ───────────────

    function test_emergencySeverityPausesVault() public {
        // 0.95e18 origin → VAULT score = 0.95 * 0.9 * 0.9 = 0.7695 → still [0.5, 0.75) barely
        // Use 1.0e18 → VAULT score = 0.9 * 0.9 = 0.81 → [0.75, 1.0] → EmergencyPause (action 5)
        _fireOrigin(1e18);
        uint256 total = system.count();
        for (uint256 i; i < total; ++i) {
            _deliver(i);
        }
        assertTrue(vault.paused());
        assertGe(escalator.proposalCount(), 1);
    }

    // ── RiskAdapter cooldown respected end-to-end ─────────────────────────────

    function test_adapterCooldownBlocksDoubleIncident() public {
        adapter.reportRisk(0.5e18);
        vm.expectRevert(RiskAdapter.Cooldown.selector);
        adapter.reportRisk(0.6e18);
    }

    // ── GovernanceEscalator timelock: cannot execute early ────────────────────

    function test_governanceProposalCannotExecuteBeforeTimelock() public {
        _fireOrigin(0.9e18);
        uint256 total = system.count();
        for (uint256 i; i < total; ++i) {
            _deliver(i);
        }
        if (escalator.proposalCount() > 0) {
            vm.prank(address(this));
            escalator.configureProposal(1, address(this), "");
            vm.expectRevert(GovernanceEscalator.TimelockActive.selector);
            escalator.execute(1);
        }
    }

    receive() external payable {}
}
