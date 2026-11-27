#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../contracts"
mkdir -p lib
install_dependency() {
  local dependency_name="$1" repository_url="$2" pinned_commit="$3"
  if [ -d "lib/$dependency_name" ]; then
    printf 'Keeping existing dependency: %s\n' "$dependency_name"
    return
  fi
  git init -q "lib/$dependency_name"
  git -C "lib/$dependency_name" remote add origin "$repository_url"
  git -C "lib/$dependency_name" fetch --depth 1 origin "$pinned_commit"
  git -C "lib/$dependency_name" checkout --detach FETCH_HEAD
}
install_dependency reactive-lib-omni https://github.com/Reactive-Network/reactive-lib-omni.git 3ade0dcf1d27e67e5783ef807e73a1b9e0c0cce8
install_dependency openzeppelin-contracts https://github.com/OpenZeppelin/openzeppelin-contracts.git cab19933c33c2ad1d4c7a84864a3601dddfd16f3
install_dependency forge-std https://github.com/foundry-rs/forge-std.git f3dae6e6ee381f25eb6a246f7da9b85c91a68219
