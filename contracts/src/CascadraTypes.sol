// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

/// @notice Cascadra v1 wire values. Risk, weights and sensitivity use 1e18 fixed point.
library CascadraTypes {
    uint256 internal constant SCALE = 1e18;
    enum DependencyType {
        Collateral,
        Liquidity,
        Oracle,
        SecondaryMarket
    }
    enum ActionType {
        Monitor,
        RestrictBorrowing,
        ReduceCollateralCap,
        RestrictDeposits,
        RestrictAffectedOps,
        EmergencyPause
    }
    enum ActionStatus {
        None,
        Pending,
        Confirmed,
        Failed,
        Expired
    }
    enum IncidentStatus {
        None,
        Active,
        Contained,
        Blocked,
        Expired,
        Cancelled
    }

    event RiskDetected(
        bytes32 indexed incidentId, bytes32 indexed marketId, uint8 riskType, uint256 riskScore, uint256 timestamp
    );
    event InterventionRequested(
        bytes32 indexed incidentId,
        bytes32 indexed marketId,
        bytes32 indexed actionId,
        uint8 actionType,
        uint256 sequence
    );
    event ProtectionApplied(
        bytes32 indexed incidentId,
        bytes32 indexed marketId,
        bytes32 indexed actionId,
        uint8 actionType,
        uint256 sequence
    );
    /// @dev result: 0 = applied, 1 = application reverted. Never interpret a request as an acknowledgement.
    event ActionAcknowledged(
        bytes32 indexed incidentId, bytes32 indexed marketId, bytes32 indexed actionId, uint8 result, uint256 sequence
    );

    function actionId(
        bytes32 incident,
        bytes32 market,
        uint8 action,
        uint256 sequence,
        uint256 chainId,
        address receiver,
        uint256 deadline
    ) internal pure returns (bytes32) {
        return keccak256(abi.encode(incident, market, action, sequence, chainId, receiver, deadline));
    }
}
