// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {CascadraTypes as T} from "./CascadraTypes.sol";

/// @notice Owner-configured graph. A -> B means B depends on A. Incidents snapshot this configuration.
contract DependencyRegistry is Ownable {
    uint256 public constant MAX_MARKETS = 6;
    uint256 public constant MAX_OUTGOING_EDGES = 4;
    uint256 public version;

    struct Market {
        bytes32 id;
        address marketAddress;
        address receiver;
        uint256 chainId;
        uint8 supportedActions;
        bool registered;
    }

    struct Dependency {
        bytes32 source;
        bytes32 destination;
        T.DependencyType kind;
        uint256 weight;
        uint256 sensitivity;
        bool enabled;
        bool exists;
    }
    mapping(bytes32 => Market) private markets;
    mapping(bytes32 => Dependency) private edges;
    mapping(bytes32 => bytes32[]) private outgoing;
    bytes32[] private ids;

    struct MarketRevision {
        uint256 version;
        Market value;
    }

    struct DependencyRevision {
        uint256 version;
        Dependency value;
    }
    mapping(bytes32 => MarketRevision[]) private marketHistory;
    mapping(bytes32 => DependencyRevision[]) private dependencyHistory;

    error InvalidConfiguration();
    error UnknownMarket();
    error DuplicateEntry();
    error GraphLimit();
    event MarketRegistered(
        bytes32 indexed marketId, uint256 chainId, address marketAddress, address receiver, uint8 supportedActions
    );
    event DependencyConfigured(
        bytes32 indexed source,
        bytes32 indexed destination,
        uint8 kind,
        uint256 weight,
        uint256 sensitivity,
        bool enabled
    );

    constructor(address owner_) Ownable(owner_) {}

    function registerMarket(bytes32 id, address market, address receiver, uint256 chainId, uint8 supportedActions)
        external
        onlyOwner
    {
        if (markets[id].registered) revert DuplicateEntry();
        if (ids.length == MAX_MARKETS) revert GraphLimit();
        _validate(id, market, receiver, chainId, supportedActions);
        markets[id] = Market(id, market, receiver, chainId, supportedActions, true);
        ids.push(id);
        ++version;
        marketHistory[id].push(MarketRevision(version, markets[id]));
        emit MarketRegistered(id, chainId, market, receiver, supportedActions);
    }

    function updateMarket(bytes32 id, address market, address receiver, uint256 chainId, uint8 supportedActions)
        external
        onlyOwner
    {
        if (!markets[id].registered) revert UnknownMarket();
        _validate(id, market, receiver, chainId, supportedActions);
        markets[id] = Market(id, market, receiver, chainId, supportedActions, true);
        ++version;
        marketHistory[id].push(MarketRevision(version, markets[id]));
        emit MarketRegistered(id, chainId, market, receiver, supportedActions);
    }

    function _validate(bytes32 id, address market, address receiver, uint256 chainId, uint8 supported) private pure {
        if (
            id == bytes32(0) || market == address(0) || receiver == address(0) || chainId == 0
                || chainId > type(uint64).max || supported > 63 || supported & 1 == 0
        ) revert InvalidConfiguration();
    }

    function setDependency(
        bytes32 source,
        bytes32 destination,
        T.DependencyType kind,
        uint256 weight,
        uint256 sensitivity,
        bool enabled
    ) external onlyOwner {
        if (!markets[source].registered || !markets[destination].registered) revert UnknownMarket();
        if (source == destination || weight > T.SCALE || sensitivity > T.SCALE) revert InvalidConfiguration();
        bytes32 key = keccak256(abi.encode(source, destination));
        if (!edges[key].exists) {
            if (outgoing[source].length == MAX_OUTGOING_EDGES) revert GraphLimit();
            outgoing[source].push(destination);
        }
        edges[key] = Dependency(source, destination, kind, weight, sensitivity, enabled, true);
        ++version;
        dependencyHistory[key].push(DependencyRevision(version, edges[key]));
        emit DependencyConfigured(source, destination, uint8(kind), weight, sensitivity, enabled);
    }

    function getMarket(bytes32 id) external view returns (Market memory) {
        return markets[id];
    }

    function getMarketIds() external view returns (bytes32[] memory) {
        return ids;
    }

    function getOutgoingEdges(bytes32 id) external view returns (bytes32[] memory) {
        return outgoing[id];
    }

    function getDependency(bytes32 source, bytes32 destination) external view returns (Dependency memory) {
        return edges[keccak256(abi.encode(source, destination))];
    }

    /// @notice Immutable configuration history lets an incident retain its snapshot without copying the graph.
    function getMarketAt(bytes32 id, uint256 atVersion) external view returns (Market memory value) {
        MarketRevision[] storage history = marketHistory[id];
        uint256 low;
        uint256 high = history.length;
        while (low < high) {
            uint256 middle = (low + high) / 2;
            if (history[middle].version <= atVersion) low = middle + 1;
            else high = middle;
        }
        if (low > 0) return history[low - 1].value;
    }

    function getDependencyAt(bytes32 source, bytes32 destination, uint256 atVersion)
        external
        view
        returns (Dependency memory value)
    {
        DependencyRevision[] storage history = dependencyHistory[keccak256(abi.encode(source, destination))];
        uint256 low;
        uint256 high = history.length;
        while (low < high) {
            uint256 middle = (low + high) / 2;
            if (history[middle].version <= atVersion) low = middle + 1;
            else high = middle;
        }
        if (low > 0) return history[low - 1].value;
    }
}
