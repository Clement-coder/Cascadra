// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {CascadraTypes as T} from "./CascadraTypes.sol";
import {IAaveV3Pool, IERC20Supply} from "./IAaveV3Pool.sol";

/// @notice Origin-side adapter deployed on Base Sepolia. Translates real protocol state
///         into the Cascadra RiskDetected wire format. It holds no protocol permissions.
///
///         Trigger modes:
///         1. poke()                — permissionless. Reads utilization directly from a
///                                    configured Aave V3 reserve, so callers cannot supply
///                                    the numbers. Called automatically by RiskPoker when
///                                    RiskWatcher (Lasna) sees the reserve change.
///         2. reportRisk(score)     — owner override with a normalized 1e18 score.
///         3. reportUtilization(..) — owner submits raw totals (e.g. for a protocol other
///                                    than Aave). Owner-only: if anyone could call it, a
///                                    fake 100% reading would trigger an emergency.
///
///         Risk model: utilization below `riskFloor` is normal operation (Aave targets
///         ~80-90%); above it, risk rises linearly to 100% at full utilization, where
///         depositors can no longer withdraw. poke() only raises an incident when the
///         score reaches `alertThreshold` and either enters a higher response tier or
///         REEMIT_INTERVAL has passed, so a persistently stressed reserve is not re-alerted
///         on every Aave transaction.
contract RiskAdapter is Ownable {
    // ── Constants ─────────────────────────────────────────────────────────────
    uint256 public constant SCALE = T.SCALE;         // 1e18
    uint256 public constant STALENESS_WINDOW = 5 minutes;
    uint256 public constant EMIT_COOLDOWN = 30 seconds;
    uint256 public constant REEMIT_INTERVAL = 1 hours;

    // ── Identity ──────────────────────────────────────────────────────────────
    bytes32 public immutable marketId;
    uint8   public immutable riskType; // CascadraTypes.DependencyType cast to uint8

    // ── State ─────────────────────────────────────────────────────────────────
    uint256 public incidentNonce;
    uint256 public lastEmitTimestamp;
    uint256 public currentRisk;

    // ── Automatic source (Aave V3) and risk model ─────────────────────────────
    IAaveV3Pool public aavePool;
    address public aaveAsset;
    uint256 public riskFloor;               // utilization where risk starts, 1e18
    uint256 public alertThreshold = 0.25e18; // lowest score that raises an incident
    uint8 public lastAlertTier;              // 0 none, 1 restrict, 2 escalate, 3 emergency
    uint256 public lastUtilization;
    uint256 public lastObservedAt;

    // ── Errors ────────────────────────────────────────────────────────────────
    error InvalidScore();
    error InvalidUtilizationInputs();
    error Cooldown();
    error SourceNotConfigured();
    error InvalidSource();
    error InvalidRiskModel();

    // ── Events ────────────────────────────────────────────────────────────────
    /// @dev Mirrors CascadraTypes.RiskDetected exactly so CascadraReactive picks it up.
    event RiskDetected(
        bytes32 indexed incidentId,
        bytes32 indexed marketId,
        uint8 riskType,
        uint256 riskScore,
        uint256 timestamp
    );

    event AaveSourceConfigured(address indexed pool, address indexed asset);
    event RiskModelUpdated(uint256 riskFloor, uint256 alertThreshold);
    /// @notice Every automatic reading, whether or not it raised an incident.
    event RiskObserved(uint256 utilization, uint256 riskScore, bool incidentRaised);

    // ── Constructor ───────────────────────────────────────────────────────────
    constructor(bytes32 id, uint8 type_, address owner_) Ownable(owner_) {
        require(id != bytes32(0), "RiskAdapter: zero id");
        require(type_ <= 3, "RiskAdapter: invalid risk type");
        marketId = id;
        riskType = type_;
    }

    // ── Trigger: owner submits a pre-computed normalized score ────────────────

    /// @notice Owner reports a risk score in 1e18 scale. Intended for use after reading
    ///         real protocol state off-chain (e.g. Aave getReserveData utilization) and
    ///         submitting it via the dashboard's "Report risk" action.
    /// @param score Risk score, 0 < score <= 1e18.
    function reportRisk(uint256 score) external onlyOwner {
        if (score == 0 || score > SCALE) revert InvalidScore();
        _emit(score);
    }

    // ── Trigger: owner submits raw utilization inputs ─────────────────────────

    /// @notice Owner only. Computes utilization as (total - available) / total and applies
    ///         the risk model. Use for sources poke() cannot read directly.
    function reportUtilization(uint256 total, uint256 available) external onlyOwner {
        if (total == 0 || available > total) revert InvalidUtilizationInputs();
        uint256 score = _score(_mulDiv(total - available, SCALE, total));
        if (score == 0) revert InvalidScore();
        _emit(score);
    }

    // ── Trigger: permissionless read of Aave V3 ──────────────────────────────

    /// @notice Read the configured Aave reserve and raise an incident if warranted.
    ///         Never reverts on cooldown or low risk, so automated callbacks succeed.
    function poke() external returns (uint256 score, bool raised) {
        uint256 utilization;
        (utilization, score) = observe();
        lastUtilization = utilization;
        lastObservedAt = block.timestamp;
        currentRisk = score;
        uint8 tier = _tier(score);
        if (score >= alertThreshold && score > 0) {
            bool escalated = tier > lastAlertTier;
            bool stale = block.timestamp >= lastEmitTimestamp + REEMIT_INTERVAL;
            if ((escalated || stale) && block.timestamp >= lastEmitTimestamp + EMIT_COOLDOWN) {
                _emit(score);
                lastAlertTier = tier;
                raised = true;
            }
        } else {
            lastAlertTier = 0;
        }
        emit RiskObserved(utilization, score, raised);
    }

    /// @notice Current Aave utilization and the score the model gives it (no state change).
    function observe() public view returns (uint256 utilization, uint256 score) {
        if (address(aavePool) == address(0)) revert SourceNotConfigured();
        (uint256 debt, uint256 available) = _readAave(aavePool, aaveAsset);
        uint256 total = debt + available;
        utilization = total == 0 ? 0 : _mulDiv(debt, SCALE, total);
        score = _score(utilization);
    }

    // ── Owner configuration ───────────────────────────────────────────────────

    function configureAaveSource(IAaveV3Pool pool, address asset) external onlyOwner {
        if (address(pool).code.length == 0 || asset == address(0)) revert InvalidSource();
        _readAave(pool, asset); // reverts if the asset is not an Aave reserve
        aavePool = pool;
        aaveAsset = asset;
        emit AaveSourceConfigured(address(pool), asset);
    }

    /// @param floor     Utilization (1e18) treated as normal; risk is 0 at or below it.
    /// @param threshold Lowest score (1e18) that raises an incident from poke().
    function setRiskModel(uint256 floor, uint256 threshold) external onlyOwner {
        if (floor >= SCALE || threshold == 0 || threshold > SCALE) revert InvalidRiskModel();
        riskFloor = floor;
        alertThreshold = threshold;
        emit RiskModelUpdated(floor, threshold);
    }

    // ── Model helpers ─────────────────────────────────────────────────────────

    function _readAave(IAaveV3Pool pool, address asset) internal view returns (uint256 debt, uint256 available) {
        IAaveV3Pool.ReserveData memory r = pool.getReserveData(asset);
        if (r.aTokenAddress == address(0) || r.variableDebtTokenAddress == address(0)) revert InvalidSource();
        available = IERC20Supply(asset).balanceOf(r.aTokenAddress);
        debt = IERC20Supply(r.variableDebtTokenAddress).totalSupply();
        if (r.stableDebtTokenAddress != address(0)) {
            // Stable debt is deprecated in recent Aave releases; treat an unreadable token as zero.
            try IERC20Supply(r.stableDebtTokenAddress).totalSupply() returns (uint256 stable) {
                debt += stable;
            } catch {}
        }
    }

    function _score(uint256 utilization) internal view returns (uint256) {
        if (utilization <= riskFloor) return 0;
        if (utilization >= SCALE) return SCALE;
        return _mulDiv(utilization - riskFloor, SCALE, SCALE - riskFloor);
    }

    function _tier(uint256 score) internal pure returns (uint8) {
        if (score >= 0.75e18) return 3;
        if (score >= 0.5e18) return 2;
        if (score >= 0.25e18) return 1;
        return 0;
    }

    /// @dev 512-bit mulDiv. Returns floor(a * b / denominator). Reverts on overflow or division by zero.
    function _mulDiv(uint256 a, uint256 b, uint256 denominator) internal pure returns (uint256 result) {
        uint256 prod0;
        uint256 prod1;
        assembly {
            let mm := mulmod(a, b, not(0))
            prod0 := mul(a, b)
            prod1 := sub(sub(mm, prod0), lt(mm, prod0))
        }
        if (prod1 == 0) return prod0 / denominator;
        require(denominator > prod1, "RiskAdapter: overflow");
        uint256 remainder;
        assembly {
            remainder := mulmod(a, b, denominator)
            prod1 := sub(prod1, gt(remainder, prod0))
            prod0 := sub(prod0, remainder)
            let twos := and(sub(0, denominator), denominator)
            denominator := div(denominator, twos)
            prod0 := div(prod0, twos)
            twos := add(div(sub(0, twos), twos), 1)
            prod0 := or(prod0, mul(prod1, twos))
            let inv := xor(mul(3, denominator), 2)
            inv := mul(inv, sub(2, mul(denominator, inv)))
            inv := mul(inv, sub(2, mul(denominator, inv)))
            inv := mul(inv, sub(2, mul(denominator, inv)))
            inv := mul(inv, sub(2, mul(denominator, inv)))
            inv := mul(inv, sub(2, mul(denominator, inv)))
            inv := mul(inv, sub(2, mul(denominator, inv)))
            result := mul(prod0, inv)
        }
    }

    // ── View ──────────────────────────────────────────────────────────────────

    /// @notice True if the cooldown has elapsed and a new event can be emitted.
    function canEmit() external view returns (bool) {
        return block.timestamp >= lastEmitTimestamp + EMIT_COOLDOWN;
    }

    // ── Internal ──────────────────────────────────────────────────────────────

    function _emit(uint256 score) internal {
        if (block.timestamp < lastEmitTimestamp + EMIT_COOLDOWN) revert Cooldown();
        lastEmitTimestamp = block.timestamp;
        currentRisk = score;
        bytes32 incidentId = keccak256(
            abi.encode(block.chainid, address(this), marketId, ++incidentNonce)
        );
        emit RiskDetected(incidentId, marketId, riskType, score, block.timestamp);
    }
}
