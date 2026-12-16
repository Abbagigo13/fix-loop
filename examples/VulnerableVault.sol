// SPDX-License-Identifier: MIT
// Intentionally vulnerable reentrancy demo. For demonstration only. NEVER deploy this contract.
pragma solidity ^0.8.28;

contract VulnerableVault {
    mapping(address => uint256) public balances;

    function deposit() external payable {
        require(msg.value > 0, "zero deposit");
        balances[msg.sender] += msg.value;
    }

    function balanceOf(address user) external view returns (uint256) {
        return balances[user];
    }

    function withdraw() external {
        _withdraw(balances[msg.sender]);
    }

    function withdraw(uint256 amount) external {
        _withdraw(amount);
    }

    function _withdraw(uint256 amount) internal {
        require(amount > 0, "zero withdraw");
        require(balances[msg.sender] >= amount, "insufficient balance");
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        require(ok, "transfer failed");
        balances[msg.sender] -= amount;
    }
}
