// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

interface ICascadraMarket {
    function marketId() external view returns (bytes32);
    function currentRisk() external view returns (uint256);
    function applyProtection(bytes32 incidentId, uint8 actionType, uint256 sequence) external;
}
