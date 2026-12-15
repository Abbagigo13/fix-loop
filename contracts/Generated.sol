// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract Generated {
    address public owner;
    address public beneficiary;
    uint256 public cliff;
    uint256 public duration;
    uint256 public start;
    uint256 public totalDeposited;
    uint256 public claimed;
    bool public revoked;
    uint256 public revokedVested;
    uint256 public lastClaim;

    constructor(address _beneficiary, uint256 _cliff, uint256 _duration) {
        owner = msg.sender;
        beneficiary = _beneficiary;
        cliff = _cliff;
        duration = _duration;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "not owner");
        _;
    }

    modifier onlyBeneficiary() {
        require(msg.sender == beneficiary, "not beneficiary");
        _;
    }

    function deposit() external payable onlyOwner {
        require(totalDeposited == 0, "already deposited");
        require(msg.value > 0, "no value");
        require(duration > cliff, "bad schedule");
        start = block.timestamp;
        totalDeposited = msg.value;
    }

    function vestedAmount() public view returns (uint256) {
        if (totalDeposited == 0) {
            return 0;
        }
        if (revoked) {
            return revokedVested;
        }
        if (block.timestamp < start + cliff) {
            return 0;
        }
        uint256 elapsed = block.timestamp - start;
        if (elapsed >= duration) {
            return totalDeposited;
        }
        return (totalDeposited * elapsed) / duration;
    }

    function claim() external onlyBeneficiary {
        require(totalDeposited > 0, "no deposit");
        require(block.timestamp >= lastClaim + 60, "too soon after last claim");
        uint256 vested = vestedAmount();
        uint256 claimable = vested - claimed;
        require(claimable > 0, "nothing to claim");
        claimed = vested;
        lastClaim = block.timestamp;
        (bool ok, ) = payable(beneficiary).call{value: claimable}("");
        require(ok, "transfer failed");
    }

    function revoke() external onlyOwner {
        require(!revoked, "already revoked");
        require(totalDeposited > 0, "no deposit");
        uint256 vested = vestedAmount();
        revoked = true;
        revokedVested = vested;
        uint256 unvested = totalDeposited - vested;
        if (unvested > 0) {
            (bool ok, ) = payable(owner).call{value: unvested}("");
            require(ok, "transfer failed");
        }
    }
}
