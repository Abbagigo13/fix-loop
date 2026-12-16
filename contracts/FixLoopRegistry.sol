// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract FixLoopRegistry {
    struct Receipt {
        address publisher;
        uint64 timestamp;
        bytes32 contractHash;
        bool exists;
    }

    mapping(bytes32 => Receipt) private _receipts;

    event ReportPublished(
        bytes32 indexed reportHash,
        address indexed publisher,
        bytes32 contractHash,
        uint64 timestamp
    );

    error AlreadyPublished(bytes32 reportHash);
    error ZeroHash();

    function publish(bytes32 reportHash, bytes32 contractHash) external {
        if (reportHash == bytes32(0) || contractHash == bytes32(0)) {
            revert ZeroHash();
        }
        if (_receipts[reportHash].exists) {
            revert AlreadyPublished(reportHash);
        }

        uint64 timestamp = uint64(block.timestamp);
        _receipts[reportHash] = Receipt({
            publisher: msg.sender,
            timestamp: timestamp,
            contractHash: contractHash,
            exists: true
        });

        emit ReportPublished(reportHash, msg.sender, contractHash, timestamp);
    }

    function getReceipt(bytes32 reportHash) external view returns (Receipt memory) {
        return _receipts[reportHash];
    }
}
