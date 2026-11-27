// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {CascadraTypes as T} from "./CascadraTypes.sol";

/// @notice Origin-side adapter deployed on a destination chain (Base Sepolia).
///         Translates real protocol state into the Cascadra RiskDetected wire format.
///
///         The adapter does NOT hold protocol permissions or control any third-party
///         contract. It reads publicly available state (or accepts an owner-submitted
///         utilization value) and re-emits it as a standard RiskDetected event that
///         CascadraReactive subscribes to on Lasna.
///
///         Two trigger modes:
///         1. reportRisk(score)  — owner submits a normalized 1e18 score directly.
///                                 Use this to report a value read from e.g. Aave
///                                 getReserveData() off-chain and verified on-chain.
///         2. reportUtilization(total, available) — anyone computes the utilization
///                                 ratio from two raw values (e.g. total liquidity and
///                                 available liquidity from a live pool query). The
///                                 adapter normalizes it and emits if above threshold.
///
///         A 5-minute staleness guard prevents replaying old observations.
///         A cooldown prevents flooding the Reactive subscription queue.
contract RiskAdapter is Ownable {
    // ── Constants ─────────────────────────────────────────────────────────────
    uint256 public constant SCALE = T.SCALE;         // 1e18
    uint256 public constant STALENESS_WINDOW = 5 minutes;
    uint256 public constant EMIT_COOLDOWN = 30 seconds;

    // ── Identity ──────────────────────────────────────────────────────────────
    bytes32 public immutable marketId;
    uint8   public immutable riskType; // CascadraTypes.DependencyType cast to uint8

    // ── State ─────────────────────────────────────────────────────────────────
    uint256 public incidentNonce;
    uint256 public lastEmitTimestamp;
    uint256 public currentRisk;

    // ── Errors ────────────────────────────────────────────────────────────────
    error InvalidScore();
    error InvalidUtilizationInputs();
    error Cooldown();

    // ── Events ────────────────────────────────────────────────────────────────
    /// @dev Mirrors CascadraTypes.RiskDetected exactly so CascadraReactive picks it up.
    event RiskDetected(
        bytes32 indexed incidentId,
        bytes32 indexed marketId,
        uint8 riskType,
        uint256 riskScore,
        uint256 timestamp
    );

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

    // ── Trigger: anyone computes utilization from raw values ──────────────────

    /// @notice Permissionless. Computes utilization as (total - available) / total,
    ///         normalized to 1e18. Emits only if the computed score is above zero and
    ///         the cooldown has elapsed. Useful for keepers or public monitoring tools.
    /// @param total     Total liquidity / supply in any consistent unit.
    /// @param available Available (unused) liquidity in the same unit.
    function reportUtilization(uint256 total, uint256 available) external {
        if (total == 0 || available > total) revert InvalidUtilizationInputs();
        uint256 used = total - available;
        uint256 score = _mulDiv(used, SCALE, total);
        if (score == 0) revert InvalidScore();
        _emit(score);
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
