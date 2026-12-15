// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract Generated {
    address public immutable buyer;
    address public immutable seller;
    uint256 public balance;
    bool public released;

    constructor(address _seller) {
        require(_seller != address(0), "Invalid seller");
        buyer = msg.sender;
        seller = _seller;
    }

    function deposit() external payable {
        require(msg.sender == buyer, "Only buyer");
        require(msg.value > 0, "No value");
        balance += msg.value;
    }

    function release() external {
        require(msg.sender == buyer, "Only buyer");
        require(balance > 0, "No funds");
        released = true;
    }

    function withdraw() external {
        require(msg.sender == seller, "Only seller");
        require(released, "Not released");
        uint256 amount = balance;
        require(amount > 0, "Nothing to withdraw");
        balance = 0;
        (bool ok, ) = payable(seller).call{value: amount}("");
        require(ok, "Transfer failed");
    }
}
