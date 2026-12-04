// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

/// @notice The subset of Aave V3 the RiskAdapter reads. `getReserveData` keeps this
///         layout in every V3 release (V3.3+ returns it as `ReserveDataLegacy`).
interface IAaveV3Pool {
    struct ReserveData {
        uint256 configuration;
        uint128 liquidityIndex;
        uint128 currentLiquidityRate;
        uint128 variableBorrowIndex;
        uint128 currentVariableBorrowRate;
        uint128 currentStableBorrowRate;
        uint40 lastUpdateTimestamp;
        uint16 id;
        address aTokenAddress;
        address stableDebtTokenAddress;
        address variableDebtTokenAddress;
        address interestRateStrategyAddress;
        uint128 accruedToTreasury;
        uint128 unbacked;
        uint128 isolationModeTotalDebt;
    }

    function getReserveData(address asset) external view returns (ReserveData memory);
}

interface IERC20Supply {
    function totalSupply() external view returns (uint256);
    function balanceOf(address account) external view returns (uint256);
}
