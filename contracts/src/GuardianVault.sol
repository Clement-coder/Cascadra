// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ICascadraMarket} from "./ICascadraMarket.sol";
import {CascadraTypes as T} from "./CascadraTypes.sol";

/// @notice Tier 1 personal protection vault. The owner deposits ETH; Cascadra applies
///         calibrated restrictions via the authorised receiver. No third-party protocol
///         permissions required — the owner controls only their own vault.
///
///         Action mapping (matches CascadraTypes.ActionType):
///         0 Monitor              — no-op, still acknowledged
///         1 RestrictBorrowing    — lock withdrawals
///         2 ReduceCollateralCap  — halve the exposure cap (10 000 → 5 000 bps)
///         3 RestrictDeposits     — freeze incoming deposits
///         4 RestrictAffectedOps  — lock both withdrawals and deposits
///         5 EmergencyPause       — withdraw entire balance to owner immediately
contract GuardianVault is Ownable, ReentrancyGuard, ICascadraMarket {
    // ── Identity ──────────────────────────────────────────────────────────────
    bytes32 public immutable override marketId;
    uint8 public constant SUPPORTED_ACTIONS = 63; // all six actions

    // ── State ─────────────────────────────────────────────────────────────────
    uint256 public override currentRisk;
    address public authorisedReceiver;

    bool public withdrawalsLocked;
    bool public depositsLocked;
    bool public paused;
    uint256 public exposureCapBps = 10_000; // 100 % initially

    // ── Errors ────────────────────────────────────────────────────────────────
    error NotAuthorisedReceiver();
    error InvalidInput();
    error WithdrawalsLocked();
    error DepositsLocked();
    error Paused();
    error TransferFailed();

    // ── Events ────────────────────────────────────────────────────────────────
    event ReceiverUpdated(address indexed receiver);
    event MarketProtectionApplied(
        bytes32 indexed incidentId, bytes32 indexed marketId, uint8 actionType, uint256 sequence
    );
    event MarketRecovered(address indexed operator);
    event Deposited(address indexed sender, uint256 amount);
    event Withdrawn(address indexed recipient, uint256 amount);

    // ── Constructor ───────────────────────────────────────────────────────────
    constructor(bytes32 id, address owner_) payable Ownable(owner_) {
        if (id == bytes32(0)) revert InvalidInput();
        marketId = id;
    }

    // ── ICascadraMarket ───────────────────────────────────────────────────────

    /// @notice Called by the authorised ProtectionReceiver only. Applies the
    ///         Cascadra-selected protective action to this vault.
    function applyProtection(bytes32 incident, uint8 action, uint256 sequence) external nonReentrant {
        if (msg.sender != authorisedReceiver) revert NotAuthorisedReceiver();
        if (incident == bytes32(0) || sequence == 0 || action > 5) revert InvalidInput();

        if (action == uint8(T.ActionType.Monitor)) {
            // Acknowledged but no state change.
        } else if (action == uint8(T.ActionType.RestrictBorrowing)) {
            withdrawalsLocked = true;
        } else if (action == uint8(T.ActionType.ReduceCollateralCap)) {
            if (exposureCapBps > 5_000) exposureCapBps = 5_000;
        } else if (action == uint8(T.ActionType.RestrictDeposits)) {
            depositsLocked = true;
        } else if (action == uint8(T.ActionType.RestrictAffectedOps)) {
            withdrawalsLocked = true;
            depositsLocked = true;
        } else if (action == uint8(T.ActionType.EmergencyPause)) {
            paused = true;
            withdrawalsLocked = true;
            depositsLocked = true;
            exposureCapBps = 0;
            _emergencyWithdraw();
        }

        emit MarketProtectionApplied(incident, marketId, action, sequence);
    }

    // ── Owner operations ──────────────────────────────────────────────────────

    function setAuthorisedReceiver(address receiver) external onlyOwner {
        if (receiver == address(0)) revert InvalidInput();
        authorisedReceiver = receiver;
        emit ReceiverUpdated(receiver);
    }

    /// @notice Update the tracked risk score (e.g. read from a real protocol and recorded here).
    function setCurrentRisk(uint256 score) external onlyOwner {
        if (score > T.SCALE) revert InvalidInput();
        currentRisk = score;
    }

    /// @notice Clear all restrictions after the incident resolves.
    function recover() external onlyOwner {
        withdrawalsLocked = false;
        depositsLocked = false;
        paused = false;
        exposureCapBps = 10_000;
        currentRisk = 0;
        emit MarketRecovered(msg.sender);
    }

    // ── User operations ───────────────────────────────────────────────────────

    /// @notice Deposit ETH into the vault.
    function deposit() external payable {
        if (paused || depositsLocked) revert DepositsLocked();
        emit Deposited(msg.sender, msg.value);
    }

    /// @notice Withdraw up to the exposure cap (in bps of total balance).
    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        if (paused) revert Paused();
        if (withdrawalsLocked) revert WithdrawalsLocked();
        uint256 cap = (address(this).balance * exposureCapBps) / 10_000;
        if (amount > cap) revert InvalidInput();
        _send(owner(), amount);
        emit Withdrawn(owner(), amount);
    }

    /// @notice Vault ETH balance.
    function balance() external view returns (uint256) {
        return address(this).balance;
    }

    // ── Internal ──────────────────────────────────────────────────────────────

    function _emergencyWithdraw() internal {
        uint256 bal = address(this).balance;
        if (bal > 0) _send(owner(), bal);
    }

    function _send(address to, uint256 amount) internal {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    receive() external payable {
        if (!paused && !depositsLocked) emit Deposited(msg.sender, msg.value);
    }
}
