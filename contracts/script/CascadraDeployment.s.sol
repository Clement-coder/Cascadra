// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Script} from "forge-std/Script.sol";
import {CascadraReactive} from "../src/CascadraReactive.sol";
import {DependencyRegistry} from "../src/DependencyRegistry.sol";
import {ProtectionReceiver} from "../src/ProtectionReceiver.sol";
import {GuardianVault} from "../src/GuardianVault.sol";
import {GovernanceEscalator} from "../src/GovernanceEscalator.sol";
import {RiskAdapter} from "../src/RiskAdapter.sol";
import {CascadraTypes as T} from "../src/CascadraTypes.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";

// ─────────────────────────────────────────────────────────────────────────────
// Phase 1 — Lasna: deploy registry and reactive coordinator
// ─────────────────────────────────────────────────────────────────────────────

/// @dev Run on Lasna (chainId 5318007).
///      Records REGISTRY_ADDRESS and REACTIVE_ADDRESS in .env after broadcast.
contract DeployCoordinator is Script {
    function run() external returns (DependencyRegistry registry, CascadraReactive reactive) {
        require(block.chainid == 5318007, "Reactive Lasna only");
        address owner   = vm.envAddress("OWNER_ADDRESS");
        uint256 funding = vm.envOr("REACTIVE_FUNDING_WEI", uint256(0));
        vm.startBroadcast();
        registry = new DependencyRegistry(owner);
        reactive = new CascadraReactive{value: funding}(registry, owner);
        vm.stopBroadcast();
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 2 — Base Sepolia: deploy RiskAdapter (origin trigger)
// ─────────────────────────────────────────────────────────────────────────────

/// @dev Run on Base Sepolia (chainId 84532).
///      The RiskAdapter is the origin event source. It emits RiskDetected in the
///      Cascadra wire format when the owner reports a risk score or anyone reports
///      a utilization value. No protocol permissions required.
///
///      After broadcast, record RISK_ADAPTER_ADDRESS in .env.
contract DeployRiskAdapter is Script {
    function run() external returns (RiskAdapter adapter) {
        require(block.chainid == 84532, "Base Sepolia only");
        address owner = vm.envAddress("OWNER_ADDRESS");
        // MARKET_ADAPTER_ID defaults to keccak256("MARKET_ADAPTER") if not set.
        bytes32 id = bytes32(vm.envOr(
            "RISK_ADAPTER_ID",
            uint256(keccak256("MARKET_ADAPTER"))
        ));
        // riskType: 0 = Collateral (default). Override with RISK_ADAPTER_TYPE=1,2,3.
        uint8 riskType = uint8(vm.envOr("RISK_ADAPTER_TYPE", uint256(0)));
        vm.startBroadcast();
        adapter = new RiskAdapter(id, riskType, owner);
        vm.stopBroadcast();
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 3a — Base Sepolia: deploy GuardianVault + receiver (Tier 1)
// ─────────────────────────────────────────────────────────────────────────────

/// @dev Run on Base Sepolia (chainId 84532).
///      GuardianVault is the Tier 1 personal protection destination. The owner
///      deposits ETH; Cascadra applies calibrated restrictions via the receiver.
///
///      After broadcast, record GUARDIAN_VAULT_ADDRESS and VAULT_RECEIVER_ADDRESS.
contract DeployGuardianVault is Script {
    function run() external returns (GuardianVault vault, ProtectionReceiver receiver) {
        require(block.chainid == 84532, "Base Sepolia only");
        address owner    = vm.envAddress("OWNER_ADDRESS");
        address reactive = vm.envAddress("REACTIVE_ADDRESS");
        address proxy    = vm.envAddress("BASE_CALLBACK_PROXY");
        require(proxy.code.length > 0, "Base callback proxy has no code");

        bytes32 id      = bytes32(vm.envOr("VAULT_ID", uint256(keccak256("MARKET_GUARDIAN"))));
        uint256 vaultFunding    = vm.envOr("VAULT_FUNDING_WEI",    uint256(0));
        uint256 receiverFunding = vm.envOr("RECEIVER_FUNDING_WEI", uint256(0));

        vm.startBroadcast();
        vault    = new GuardianVault{value: vaultFunding}(id, owner);
        receiver = new ProtectionReceiver{value: receiverFunding}(
            IPayable(payable(proxy)), reactive, vault
        );
        vault.setAuthorisedReceiver(address(receiver));
        vm.stopBroadcast();
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 3b — Unichain Sepolia: deploy GovernanceEscalator + receiver (Tier 2)
// ─────────────────────────────────────────────────────────────────────────────

/// @dev Run on Unichain Sepolia (chainId 1301).
///      GovernanceEscalator is the Tier 2 community escalation destination. High
///      severity risk auto-queues a governance proposal with a timelock.
///
///      After broadcast, record GOVERNANCE_ESCALATOR_ADDRESS and GOV_RECEIVER_ADDRESS.
contract DeployGovernanceEscalator is Script {
    function run() external returns (GovernanceEscalator escalator, ProtectionReceiver receiver) {
        require(block.chainid == 1301, "Unichain Sepolia only");
        address owner    = vm.envAddress("OWNER_ADDRESS");
        address reactive = vm.envAddress("REACTIVE_ADDRESS");
        address proxy    = vm.envAddress("UNI_CALLBACK_PROXY");
        require(proxy.code.length > 0, "Unichain callback proxy has no code");

        bytes32 id      = bytes32(vm.envOr("GOV_ID", uint256(keccak256("MARKET_GOV"))));
        uint256 receiverFunding = vm.envOr("RECEIVER_FUNDING_WEI", uint256(0));

        vm.startBroadcast();
        escalator = new GovernanceEscalator(id, owner);
        receiver  = new ProtectionReceiver{value: receiverFunding}(
            IPayable(payable(proxy)), reactive, escalator
        );
        escalator.setAuthorisedReceiver(address(receiver));
        vm.stopBroadcast();
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Phase 4 — Lasna: register markets, subscribe, wire dependency graph
// ─────────────────────────────────────────────────────────────────────────────

/// @dev Run on Lasna after all three destination contracts are deployed and their
///      addresses recorded in .env.
///
///      Graph wired:
///        ADAPTER (Base Sepolia origin)
///          → GUARDIAN_VAULT (Base Sepolia, Collateral, weight 0.90, sensitivity 0.90)
///          → GOVERNANCE_ESCALATOR (Unichain Sepolia, Oracle, weight 0.80, sensitivity 0.90)
///
///      At 90% origin severity:
///        Guardian Vault score  = 0.90 * 0.90 * 0.90 = 0.729  → ReduceCollateralCap
///        Governance Escalator  = 0.90 * 0.80 * 0.90 = 0.648  → RestrictAffectedOps + queued proposal
///      At 100% origin severity:
///        Guardian Vault score  = 0.81  → EmergencyPause (vault balance withdrawn to owner)
///        Governance Escalator  = 0.72  → RestrictAffectedOps
contract ConfigureGraph is Script {
    function run() external {
        require(block.chainid == 5318007, "Reactive Lasna only");

        DependencyRegistry registry = DependencyRegistry(vm.envAddress("REGISTRY_ADDRESS"));
        CascadraReactive   reactive = CascadraReactive(payable(vm.envAddress("REACTIVE_ADDRESS")));

        // Market IDs — must match deployed contract marketId() values.
        bytes32 adapterId  = bytes32(vm.envOr("RISK_ADAPTER_ID",  uint256(keccak256("MARKET_ADAPTER"))));
        bytes32 vaultId    = bytes32(vm.envOr("VAULT_ID",         uint256(keccak256("MARKET_GUARDIAN"))));
        bytes32 govId      = bytes32(vm.envOr("GOV_ID",           uint256(keccak256("MARKET_GOV"))));

        // Deployed addresses.
        address adapterAddr   = vm.envAddress("RISK_ADAPTER_ADDRESS");
        address vaultAddr     = vm.envAddress("GUARDIAN_VAULT_ADDRESS");
        address vaultReceiver = vm.envAddress("VAULT_RECEIVER_ADDRESS");
        address govAddr       = vm.envAddress("GOVERNANCE_ESCALATOR_ADDRESS");
        address govReceiver   = vm.envAddress("GOV_RECEIVER_ADDRESS");

        vm.startBroadcast();

        // Register ADAPTER (origin — no receiver callback, use owner as placeholder).
        // The registry requires a non-zero receiver; we pass the owner as the placeholder
        // since the adapter is never a callback target.
        address owner = vm.envAddress("OWNER_ADDRESS");
        _registerIfNew(registry, adapterId, adapterAddr, owner, 84532, 63);

        // Register GUARDIAN_VAULT (Tier 1, Base Sepolia).
        _registerIfNew(registry, vaultId, vaultAddr, vaultReceiver, 84532, 63);

        // Register GOVERNANCE_ESCALATOR (Tier 2, Unichain Sepolia).
        _registerIfNew(registry, govId, govAddr, govReceiver, 1301, 63);

        // Subscribe to origin risk events and destination acknowledgements.
        reactive.subscribeMarket(adapterId);
        reactive.subscribeMarket(vaultId);
        reactive.subscribeMarket(govId);

        // Wire the dependency graph.
        // ADAPTER → GUARDIAN_VAULT: Collateral dependency, 0.90/0.90
        registry.setDependency(adapterId, vaultId, T.DependencyType.Collateral, 0.9e18, 0.9e18, true);
        // ADAPTER → GOVERNANCE_ESCALATOR: Oracle dependency, 0.80/0.90
        registry.setDependency(adapterId, govId, T.DependencyType.Oracle, 0.8e18, 0.9e18, true);

        vm.stopBroadcast();
    }

    function _registerIfNew(
        DependencyRegistry registry,
        bytes32 id,
        address market,
        address receiver,
        uint256 chainId,
        uint8 supported
    ) internal {
        if (!registry.getMarket(id).registered) {
            registry.registerMarket(id, market, receiver, chainId, supported);
        } else {
            DependencyRegistry.Market memory existing = registry.getMarket(id);
            require(
                existing.marketAddress == market &&
                existing.receiver      == receiver &&
                existing.chainId       == chainId &&
                existing.supportedActions == supported,
                "ConfigureGraph: existing market config differs"
            );
        }
    }
}
