// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract BreakerAttacker {
    address public target;
    bytes public payload;
    uint256 public maxReenter;
    uint256 public reenterDepth;
    bool private reentering;

    function configure(address _target, bytes calldata _payload, uint256 _maxReenter) external {
        target = _target;
        payload = _payload;
        maxReenter = _maxReenter;
    }

    function attack() external payable {
        _callTarget(msg.value);
    }

    function _callTarget(uint256 value) internal {
        require(target != address(0), "not configured");
        (bool ok, bytes memory ret) = target.call{value: value}(payload);
        if (!ok) {
            assembly {
                revert(add(ret, 32), mload(ret))
            }
        }
    }

    receive() external payable {
        if (!reentering && reenterDepth < maxReenter) {
            reentering = true;
            reenterDepth += 1;
            (bool ok, ) = target.call(payload);
            ok;
            reentering = false;
        }
    }

    function sweep(address payable to) external {
        (bool ok, ) = to.call{value: address(this).balance}("");
        require(ok, "sweep failed");
    }
}
