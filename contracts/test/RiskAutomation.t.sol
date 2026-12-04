// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {RiskAdapter} from "../src/RiskAdapter.sol";
import {RiskWatcher} from "../src/RiskWatcher.sol";
import {RiskPoker} from "../src/RiskPoker.sol";
import {IAaveV3Pool} from "../src/IAaveV3Pool.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {MockSystem, MockProxy} from "./CascadraV2.t.sol";

contract MockToken {
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;

    function setSupply(uint256 amount) external {
        totalSupply = amount;
    }

    function setBalance(address who, uint256 amount) external {
        balanceOf[who] = amount;
    }
}

contract RevertingToken {
    function totalSupply() external pure returns (uint256) {
        revert("deprecated");
    }
}

/// @dev Aave V3 pool stand-in with one listed reserve.
contract MockAavePool {
    address public asset;
    address public aToken;
    address public variableDebt;
    address public stableDebt;

    event ReserveDataUpdated(
        address indexed reserve,
        uint256 liquidityRate,
        uint256 stableBorrowRate,
        uint256 variableBorrowRate,
        uint256 liquidityIndex,
        uint256 variableBorrowIndex
    );

    constructor(address asset_, address aToken_, address variableDebt_, address stableDebt_) {
        asset = asset_;
        aToken = aToken_;
        variableDebt = variableDebt_;
        stableDebt = stableDebt_;
    }

    function getReserveData(address a) external view returns (IAaveV3Pool.ReserveData memory r) {
        if (a != asset) return r; // unlisted: zero addresses
        r.aTokenAddress = aToken;
        r.variableDebtTokenAddress = variableDebt;
        r.stableDebtTokenAddress = stableDebt;
    }

    function touch() external {
        emit ReserveDataUpdated(asset, 0, 0, 0, 0, 0);
    }
}

contract RiskAutomationTest is Test {
    address constant OWNER = address(0xBEEF);
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    uint256 constant BASE = 84532;
    bytes32 constant MID = keccak256("MARKET_ADAPTER");

    MockToken asset;
    MockToken aToken;
    MockToken debt;
    MockAavePool pool;
    RiskAdapter adapter;

    event RiskDetected(
        bytes32 indexed incidentId, bytes32 indexed marketId, uint8 riskType, uint256 riskScore, uint256 timestamp
    );

    function setUp() public {
        vm.warp(1_800_000_000);
        asset = new MockToken();
        aToken = new MockToken();
        debt = new MockToken();
        pool = new MockAavePool(address(asset), address(aToken), address(debt), address(0));
        adapter = new RiskAdapter(MID, 0, OWNER);
        vm.prank(OWNER);
        adapter.configureAaveSource(IAaveV3Pool(address(pool)), address(asset));
    }

    /// @dev Sets Aave state so that utilization = borrowed / (borrowed + available).
    function _setUtilization(uint256 borrowed, uint256 available) internal {
        debt.setSupply(borrowed);
        asset.setBalance(address(aToken), available);
    }

    function _incidents() internal returns (uint256 count) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics[0] == RiskDetected.selector) ++count;
        }
    }

    // ── Reading Aave ──────────────────────────────────────────────────────────

    function test_observeReadsUtilizationFromAave() public {
        _setUtilization(70 ether, 30 ether);
        (uint256 utilization, uint256 score) = adapter.observe();
        assertEq(utilization, 0.7e18);
        assertEq(score, 0.7e18); // floor 0: score equals utilization
    }

    function test_stableDebtIsIncludedAndUnreadableStableDebtIgnored() public {
        MockToken stable = new MockToken();
        stable.setSupply(10 ether);
        MockAavePool withStable = new MockAavePool(address(asset), address(aToken), address(debt), address(stable));
        vm.prank(OWNER);
        adapter.configureAaveSource(IAaveV3Pool(address(withStable)), address(asset));
        _setUtilization(60 ether, 30 ether);
        (uint256 utilization,) = adapter.observe();
        assertEq(utilization, 0.7e18); // (60 + 10) / 100

        RevertingToken broken = new RevertingToken();
        MockAavePool withBroken = new MockAavePool(address(asset), address(aToken), address(debt), address(broken));
        vm.prank(OWNER);
        adapter.configureAaveSource(IAaveV3Pool(address(withBroken)), address(asset));
        (utilization,) = adapter.observe();
        assertEq(utilization, uint256(60 ether) * 1e18 / 90 ether);
    }

    function test_emptyReserveScoresZero() public {
        _setUtilization(0, 0);
        (uint256 utilization, uint256 score) = adapter.observe();
        assertEq(utilization, 0);
        assertEq(score, 0);
    }

    function test_unconfiguredSourceReverts() public {
        RiskAdapter fresh = new RiskAdapter(MID, 0, OWNER);
        vm.expectRevert(RiskAdapter.SourceNotConfigured.selector);
        fresh.poke();
    }

    function test_configureRejectsUnlistedAssetAndNonContracts() public {
        vm.startPrank(OWNER);
        vm.expectRevert(RiskAdapter.InvalidSource.selector);
        adapter.configureAaveSource(IAaveV3Pool(address(pool)), address(0x1234));
        vm.expectRevert(RiskAdapter.InvalidSource.selector);
        adapter.configureAaveSource(IAaveV3Pool(address(0xABCD)), address(asset));
        vm.stopPrank();
    }

    function test_onlyOwnerConfigures() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        adapter.configureAaveSource(IAaveV3Pool(address(pool)), address(asset));
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        adapter.setRiskModel(0.8e18, 0.25e18);
    }

    // ── Risk model ────────────────────────────────────────────────────────────

    function test_riskFloorTreatsNormalUtilizationAsSafe() public {
        vm.prank(OWNER);
        adapter.setRiskModel(0.8e18, 0.25e18);
        _setUtilization(80 ether, 20 ether); // at Aave's typical optimum
        (, uint256 score) = adapter.observe();
        assertEq(score, 0);
        _setUtilization(90 ether, 10 ether); // halfway from floor to full
        (, score) = adapter.observe();
        assertEq(score, 0.5e18);
        _setUtilization(100 ether, 0); // nothing left to withdraw
        (, score) = adapter.observe();
        assertEq(score, 1e18);
    }

    function test_riskModelValidation() public {
        vm.startPrank(OWNER);
        vm.expectRevert(RiskAdapter.InvalidRiskModel.selector);
        adapter.setRiskModel(1e18, 0.25e18);
        vm.expectRevert(RiskAdapter.InvalidRiskModel.selector);
        adapter.setRiskModel(0.8e18, 0);
        vm.expectRevert(RiskAdapter.InvalidRiskModel.selector);
        adapter.setRiskModel(0.8e18, 1e18 + 1);
        vm.stopPrank();
    }

    function testFuzz_scoreAlwaysInRange(uint128 borrowed, uint128 available, uint64 floor) public {
        uint256 f = bound(floor, 0, 0.99e18);
        vm.prank(OWNER);
        adapter.setRiskModel(f, 0.25e18);
        _setUtilization(borrowed, available);
        (uint256 utilization, uint256 score) = adapter.observe();
        assertLe(utilization, 1e18);
        assertLe(score, 1e18);
        if (utilization <= f) assertEq(score, 0);
    }

    // ── poke(): when incidents are raised ─────────────────────────────────────

    function test_pokeBelowThresholdRecordsButRaisesNothing() public {
        _setUtilization(20 ether, 80 ether);
        vm.recordLogs();
        (uint256 score, bool raised) = adapter.poke();
        assertEq(score, 0.2e18);
        assertFalse(raised);
        assertEq(_incidents(), 0);
        assertEq(adapter.currentRisk(), 0.2e18);
        assertEq(adapter.lastUtilization(), 0.2e18);
        assertEq(adapter.lastObservedAt(), block.timestamp);
    }

    function test_pokeRaisesOncePerTierThenOnEscalation() public {
        _setUtilization(30 ether, 70 ether); // tier 1
        vm.recordLogs();
        (, bool raised) = adapter.poke();
        assertTrue(raised);
        assertEq(_incidents(), 1);
        assertEq(adapter.lastAlertTier(), 1);

        // Same tier, later: no repeat alert within the re-emit interval.
        vm.warp(block.timestamp + 10 minutes);
        _setUtilization(40 ether, 60 ether);
        (, raised) = adapter.poke();
        assertFalse(raised);

        // Escalation to tier 3 raises immediately (after the 30 s cooldown).
        vm.warp(block.timestamp + 1 minutes);
        _setUtilization(95 ether, 5 ether);
        (, raised) = adapter.poke();
        assertTrue(raised);
        assertEq(adapter.lastAlertTier(), 3);
    }

    function test_pokeReraisesPersistentRiskAfterInterval() public {
        _setUtilization(60 ether, 40 ether);
        adapter.poke();
        vm.warp(block.timestamp + adapter.REEMIT_INTERVAL());
        (, bool raised) = adapter.poke();
        assertTrue(raised);
        assertEq(adapter.incidentNonce(), 2);
    }

    function test_pokeNeverRevertsDuringCooldown() public {
        _setUtilization(30 ether, 70 ether);
        adapter.poke();
        _setUtilization(99 ether, 1 ether); // escalation, but inside the cooldown
        (uint256 score, bool raised) = adapter.poke();
        assertEq(score, 0.99e18);
        assertFalse(raised);
        vm.warp(block.timestamp + adapter.EMIT_COOLDOWN());
        (, raised) = adapter.poke();
        assertTrue(raised);
    }

    function test_recoveryResetsTierSoNextStressAlertsAgain() public {
        _setUtilization(60 ether, 40 ether);
        adapter.poke();
        vm.warp(block.timestamp + 1 minutes);
        _setUtilization(10 ether, 90 ether);
        adapter.poke();
        assertEq(adapter.lastAlertTier(), 0);
        vm.warp(block.timestamp + 1 minutes);
        _setUtilization(60 ether, 40 ether);
        (, bool raised) = adapter.poke();
        assertTrue(raised);
    }

    function test_anyoneCanPokeButNoOneCanChooseTheNumbers() public {
        _setUtilization(10 ether, 90 ether);
        vm.prank(address(0xDEAD));
        (uint256 score, bool raised) = adapter.poke();
        assertEq(score, 0.1e18);
        assertFalse(raised);
    }
}

contract RiskWatcherTest is Test {
    address constant OWNER = address(0xBEEF);
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    uint256 constant BASE = 84532;
    address constant POOL = address(0xA0A0);
    address constant ASSET = address(0xA55E7);
    address constant POKER = address(0x9015E);

    MockSystem system;
    RiskWatcher watcher;

    function setUp() public {
        vm.warp(1_800_000_000);
        MockSystem mock = new MockSystem();
        vm.etch(SYSTEM, address(mock).code);
        system = MockSystem(payable(SYSTEM));
        watcher = new RiskWatcher(BASE, POOL, ASSET, 5 minutes, OWNER);
        vm.startPrank(OWNER);
        watcher.setPoker(POKER);
        watcher.subscribe();
        vm.stopPrank();
    }

    function _log(address source, address reserve) internal view returns (IReactive.LogRecord memory log_) {
        log_.chainId = BASE;
        log_.contractAddress = source;
        log_.topic0 = watcher.RESERVE_UPDATED_TOPIC();
        log_.topic1 = uint256(uint160(reserve));
        log_.blockNumber = 100;
        log_.opCode = 2;
    }

    function _react(IReactive.LogRecord memory log_) internal {
        vm.prank(SYSTEM);
        watcher.react(log_);
    }

    function test_subscribesOnceToTheWatchedReserve() public {
        assertEq(system.subscriptionCount(), 1);
        vm.prank(OWNER);
        watcher.subscribe();
        assertEq(system.subscriptionCount(), 1);
    }

    function test_reserveUpdateRequestsPokeCallback() public {
        _react(_log(POOL, ASSET));
        assertEq(system.count(), 1);
        MockSystem.Request memory r = system.get(0);
        assertEq(r.sender, address(watcher));
        assertEq(r.config.chainId, BASE);
        assertEq(r.config.recipient, POKER);
        assertEq(r.config.payload, abi.encodeWithSignature("poke(address)", address(0)));
    }

    function test_rateLimitsCallbacks() public {
        _react(_log(POOL, ASSET));
        vm.warp(block.timestamp + 1 minutes);
        _react(_log(POOL, ASSET));
        assertEq(system.count(), 1);
        vm.warp(block.timestamp + 5 minutes);
        _react(_log(POOL, ASSET));
        assertEq(system.count(), 2);
    }

    function test_ignoresOtherPoolsReservesAndChains() public {
        _react(_log(address(0xBAD), ASSET));
        _react(_log(POOL, address(0xBAD)));
        IReactive.LogRecord memory other = _log(POOL, ASSET);
        other.chainId = 1;
        _react(other);
        assertEq(system.count(), 0);
    }

    function test_onlySystemCanReact() public {
        IReactive.LogRecord memory log_ = _log(POOL, ASSET);
        vm.expectRevert();
        watcher.react(log_);
    }

    function test_noPokerMeansNoCallback() public {
        RiskWatcher fresh = new RiskWatcher(BASE, POOL, ASSET, 5 minutes, OWNER);
        IReactive.LogRecord memory log_ = _log(POOL, ASSET);
        vm.prank(SYSTEM);
        fresh.react(log_);
        assertEq(system.count(), 0);
    }

    function test_configurationGuards() public {
        vm.expectRevert(RiskWatcher.InvalidConfiguration.selector);
        new RiskWatcher(BASE, POOL, ASSET, 10 seconds, OWNER);
        vm.prank(OWNER);
        vm.expectRevert(RiskWatcher.InvalidConfiguration.selector);
        watcher.setMinInterval(1);
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        watcher.setPoker(address(1));
    }
}

contract RiskPokerTest is Test {
    address constant OWNER = address(0xBEEF);
    address constant WATCHER = address(0x3A7C);
    bytes32 constant MID = keccak256("MARKET_ADAPTER");

    MockProxy proxy;
    MockToken asset;
    MockToken aToken;
    MockToken debt;
    RiskAdapter adapter;
    RiskPoker poker;

    event RiskDetected(
        bytes32 indexed incidentId, bytes32 indexed marketId, uint8 riskType, uint256 riskScore, uint256 timestamp
    );

    function setUp() public {
        vm.warp(1_800_000_000);
        proxy = new MockProxy();
        asset = new MockToken();
        aToken = new MockToken();
        debt = new MockToken();
        MockAavePool pool = new MockAavePool(address(asset), address(aToken), address(debt), address(0));
        adapter = new RiskAdapter(MID, 0, OWNER);
        vm.prank(OWNER);
        adapter.configureAaveSource(IAaveV3Pool(address(pool)), address(asset));
        poker = new RiskPoker(IPayable(payable(address(proxy))), WATCHER, adapter);
    }

    function _payload() internal pure returns (bytes memory) {
        return abi.encodeWithSignature("poke(address)", address(0));
    }

    function test_watcherCallbackRaisesRealIncident() public {
        debt.setSupply(95 ether);
        asset.setBalance(address(aToken), 5 ether);
        vm.expectEmit(false, true, false, false, address(adapter));
        emit RiskDetected(bytes32(0), MID, 0, 0.95e18, block.timestamp);
        proxy.deliver(address(poker), WATCHER, _payload(), 400_000);
        assertEq(poker.pokes(), 1);
        assertEq(adapter.currentRisk(), 0.95e18);
    }

    function test_rejectsOtherSendersAndDirectCalls() public {
        vm.expectRevert();
        proxy.deliver(address(poker), address(0xBAD), _payload(), 400_000);
        vm.expectRevert();
        poker.poke(WATCHER);
    }

    function test_failedReadIsRecordedNotReverted() public {
        RiskAdapter unconfigured = new RiskAdapter(MID, 0, OWNER);
        RiskPoker p = new RiskPoker(IPayable(payable(address(proxy))), WATCHER, unconfigured);
        vm.recordLogs();
        proxy.deliver(address(p), WATCHER, _payload(), 400_000);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs[logs.length - 1].topics[0], RiskPoker.PokeFailed.selector);
    }

    function test_constructorGuards() public {
        vm.expectRevert(RiskPoker.InvalidConfiguration.selector);
        new RiskPoker(IPayable(payable(address(proxy))), address(0), adapter);
        vm.expectRevert(RiskPoker.InvalidConfiguration.selector);
        new RiskPoker(IPayable(payable(address(proxy))), WATCHER, RiskAdapter(address(0x1234)));
    }
}
