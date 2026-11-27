// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {AbstractCallback} from "@reactive/src/base/AbstractCallback.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ICascadraMarket} from "./ICascadraMarket.sol";
import {CascadraTypes as T} from "./CascadraTypes.sol";

/// @notice One receiver per market; authenticates proxy AND Reactive sender, then emits the actual result.
contract ProtectionReceiver is AbstractCallback, ReentrancyGuard {
    ICascadraMarket public immutable market;
    bytes32 public immutable marketId;
    /// @dev 0 = unseen, 1 = applied, 2 = application failed. Re-delivery re-emits the receipt without executing twice.
    mapping(bytes32 => uint8) public processed;
    mapping(bytes32 => uint256) public lastSequence;
    error InvalidRequest();
    error RequestExpired();

    constructor(IPayable proxy, address reactive, ICascadraMarket market_) payable AbstractCallback(proxy, reactive) {
        if (address(proxy) == address(0) || reactive == address(0) || address(market_).code.length == 0) {
            revert InvalidRequest();
        }
        market = market_;
        marketId = market_.marketId();
    }

    function applyProtection(
        address reactive,
        bytes32 incident,
        bytes32 targetMarket,
        uint8 action,
        uint256 sequence,
        uint256 destinationChain,
        uint256 deadline
    ) external onlyServiceProvider onlyCallbackSender(reactive) nonReentrant {
        if (
            destinationChain != block.chainid || targetMarket != marketId || incident == bytes32(0) || action > 5
                || sequence == 0
        ) revert InvalidRequest();
        bytes32 id = T.actionId(incident, targetMarket, action, sequence, block.chainid, address(this), deadline);
        uint8 previous = processed[id];
        if (previous != 0) {
            emit T.ActionAcknowledged(incident, targetMarket, id, previous - 1, sequence);
            return;
        }
        if (block.timestamp > deadline) revert RequestExpired();
        if (sequence <= lastSequence[incident]) revert InvalidRequest();
        lastSequence[incident] = sequence;
        uint8 result;
        try market.applyProtection(incident, action, sequence) {
            processed[id] = 1;
            emit T.ProtectionApplied(incident, targetMarket, id, action, sequence);
        } catch {
            processed[id] = 2;
            result = 1;
        }
        emit T.ActionAcknowledged(incident, targetMarket, id, result, sequence);
    }

    function coverDebt() external {
        _coverDebt();
    }
}
