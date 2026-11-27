// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ICascadraMarket} from "./ICascadraMarket.sol";
import {CascadraTypes as T} from "./CascadraTypes.sol";

/// @notice Demonstration market with distinct restrictions; not a controller for third-party protocols.
contract CascadraMarket is Ownable, ICascadraMarket {
    bytes32 public immutable marketId;
    uint8 public immutable supportedActions;
    uint256 public currentRisk;
    uint256 public incidentNonce;
    address public authorisedReceiver;
    bool public borrowingRestricted;
    bool public depositsRestricted;
    bool public operationsRestricted;
    bool public paused;
    uint256 public collateralCapacityBps = 10_000;
    error InvalidInput();
    error NotAuthorisedReceiver();
    event ReceiverUpdated(address indexed receiver);
    event MarketProtectionApplied(
        bytes32 indexed incidentId, bytes32 indexed marketId, uint8 actionType, uint256 sequence
    );
    event MarketRecovered(address indexed operator);

    constructor(bytes32 id, address owner_, uint8 supported) Ownable(owner_) {
        if (id == bytes32(0) || supported > 63 || supported & 1 == 0) revert InvalidInput();
        marketId = id;
        supportedActions = supported;
    }

    function setAuthorisedReceiver(address receiver) external onlyOwner {
        if (receiver == address(0)) revert InvalidInput();
        authorisedReceiver = receiver;
        emit ReceiverUpdated(receiver);
    }

    function triggerRiskEvent(uint8 kind, uint256 score) external onlyOwner returns (bytes32 incidentId) {
        if (kind > 3 || score > T.SCALE || score == 0) revert InvalidInput();
        incidentId = keccak256(abi.encode(block.chainid, address(this), marketId, ++incidentNonce));
        currentRisk = score;
        emit T.RiskDetected(incidentId, marketId, kind, score, block.timestamp);
    }

    function applyProtection(bytes32 incident, uint8 action, uint256 sequence) external {
        if (msg.sender != authorisedReceiver) revert NotAuthorisedReceiver();
        if (incident == bytes32(0) || sequence == 0 || action > 5 || supportedActions & (uint8(1) << action) == 0) {
            revert InvalidInput();
        }
        if (action == 1) {
            borrowingRestricted = true;
        } else if (action == 2) {
            collateralCapacityBps = 5_000;
        } else if (action == 3) {
            depositsRestricted = true;
        } else if (action == 4) {
            operationsRestricted = true;
        } else if (action == 5) {
            paused = true;
            borrowingRestricted = true;
            depositsRestricted = true;
            operationsRestricted = true;
        }
        emit MarketProtectionApplied(incident, marketId, action, sequence);
    }

    function restricted() external view returns (bool) {
        return
            paused || borrowingRestricted || depositsRestricted || operationsRestricted
                || collateralCapacityBps < 10_000;
    }

    function recover() external onlyOwner {
        borrowingRestricted = false;
        depositsRestricted = false;
        operationsRestricted = false;
        paused = false;
        collateralCapacityBps = 10_000;
        currentRisk = 0;
        emit MarketRecovered(msg.sender);
    }
}
