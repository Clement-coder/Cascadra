// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @notice Lasna reactive contract that makes the origin risk score automatic.
///         It subscribes to Aave V3's ReserveDataUpdated event for one reserve, which
///         the pool emits on every supply, borrow, withdrawal, repayment and liquidation.
///         On each change it asks RiskPoker (on the origin chain) to call
///         RiskAdapter.poke(), which reads utilization from Aave directly.
///
///         Callbacks are rate limited by `minInterval` so a busy reserve does not
///         spend REACT on every transaction. No bots, no off-chain keeper.
contract RiskWatcher is AbstractReactive, Ownable {
    /// @dev Aave V3 Pool: ReserveDataUpdated(address indexed reserve, uint256 liquidityRate,
    ///      uint256 stableBorrowRate, uint256 variableBorrowRate, uint256 liquidityIndex,
    ///      uint256 variableBorrowIndex)
    uint256 public constant RESERVE_UPDATED_TOPIC =
        uint256(keccak256("ReserveDataUpdated(address,uint256,uint256,uint256,uint256,uint256)"));
    uint64 public constant CALLBACK_GAS_LIMIT = 400_000;
    uint256 public constant MIN_INTERVAL_FLOOR = 30 seconds;

    uint256 public immutable originChainId;
    address public immutable pool;
    address public immutable asset;

    address public poker;
    uint256 public minInterval;
    uint256 public lastRequestAt;
    bool public subscribed;

    event PokerUpdated(address indexed poker);
    event MinIntervalUpdated(uint256 minInterval);
    event PokeRequested(uint256 indexed originBlock, uint256 indexed originTx);
    event PokeSkipped(uint256 indexed originBlock, string reason);

    error InvalidConfiguration();

    constructor(uint256 originChainId_, address pool_, address asset_, uint256 minInterval_, address owner_)
        payable
        Ownable(owner_)
    {
        if (originChainId_ == 0 || pool_ == address(0) || asset_ == address(0) || minInterval_ < MIN_INTERVAL_FLOOR) {
            revert InvalidConfiguration();
        }
        originChainId = originChainId_;
        pool = pool_;
        asset = asset_;
        minInterval = minInterval_;
    }

    /// @notice Set the RiskPoker on the origin chain. Separate from the constructor because
    ///         the poker is deployed after this contract (it needs this address).
    function setPoker(address poker_) external onlyOwner {
        if (poker_ == address(0)) revert InvalidConfiguration();
        poker = poker_;
        emit PokerUpdated(poker_);
    }

    function setMinInterval(uint256 minInterval_) external onlyOwner {
        if (minInterval_ < MIN_INTERVAL_FLOOR) revert InvalidConfiguration();
        minInterval = minInterval_;
        emit MinIntervalUpdated(minInterval_);
    }

    /// @notice Subscribe to the watched reserve's updates. Topic 1 filters by reserve.
    function subscribe() external onlyOwner {
        if (subscribed) return;
        subscribed = true;
        SYSTEM.subscribe(
            originChainId, pool, RESERVE_UPDATED_TOPIC, uint256(uint160(asset)), REACTIVE_IGNORE, REACTIVE_IGNORE
        );
    }

    function react(LogRecord calldata log_) external onlySystem {
        if (
            log_.chainId != originChainId || log_.contractAddress != pool || log_.topic0 != RESERVE_UPDATED_TOPIC
                || log_.topic1 != uint256(uint160(asset))
        ) {
            emit PokeSkipped(log_.blockNumber, "source");
            return;
        }
        if (poker == address(0)) {
            emit PokeSkipped(log_.blockNumber, "no poker");
            return;
        }
        if (lastRequestAt != 0 && block.timestamp < lastRequestAt + minInterval) {
            emit PokeSkipped(log_.blockNumber, "rate limited");
            return;
        }
        lastRequestAt = block.timestamp;
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: originChainId,
                recipient: poker,
                gasLimit: CALLBACK_GAS_LIMIT,
                // The callback proxy overwrites the first argument with this contract's address.
                payload: abi.encodeWithSignature("poke(address)", address(0))
            })
        );
        emit PokeRequested(log_.blockNumber, log_.txHash);
    }
}
