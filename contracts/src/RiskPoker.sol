// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {AbstractCallback} from "@reactive/src/base/AbstractCallback.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {RiskAdapter} from "./RiskAdapter.sol";

/// @notice Origin-chain callback target for RiskWatcher. Accepts callbacks only from the
///         Reactive callback proxy on behalf of the configured watcher, then asks the
///         RiskAdapter to read Aave. A failed read is recorded, not reverted, so the
///         callback is still paid for and the watcher is not penalised.
contract RiskPoker is AbstractCallback {
    RiskAdapter public immutable adapter;
    uint256 public pokes;

    event Poked(uint256 riskScore, bool incidentRaised);
    event PokeFailed(bytes reason);

    error InvalidConfiguration();

    constructor(IPayable proxy, address watcher, RiskAdapter adapter_) payable AbstractCallback(proxy, watcher) {
        if (address(proxy) == address(0) || watcher == address(0) || address(adapter_).code.length == 0) {
            revert InvalidConfiguration();
        }
        adapter = adapter_;
    }

    function poke(address sender) external onlyServiceProvider onlyCallbackSender(sender) {
        ++pokes;
        try adapter.poke() returns (uint256 score, bool raised) {
            emit Poked(score, raised);
        } catch (bytes memory reason) {
            emit PokeFailed(reason);
        }
    }

    function coverDebt() external {
        _coverDebt();
    }
}
