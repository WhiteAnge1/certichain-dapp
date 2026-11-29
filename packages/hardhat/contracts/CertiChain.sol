// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

contract CertiChain {
    struct Certificate {
        address recipient;
        address issuer;
        uint64 issuedAt;
        uint64 revokedAt;
        string title;
        bytes32 documentHash;
    }

    address private immutable issuer;
    mapping(bytes32 => Certificate) private certificates;

    error Unauthorized();
    error InvalidCertificate();
    error DuplicateCertificate();
    error UnknownCertificate();
    error AlreadyRevoked();

    event CertificateIssued(bytes32 indexed id, address indexed recipient, address indexed issuer, uint64 issuedAt);
    event CertificateRevoked(bytes32 indexed id, address indexed issuer, uint64 revokedAt);

    constructor() {
        issuer = msg.sender;
    }

    modifier onlyIssuer() {
        if (msg.sender != issuer) revert Unauthorized();
        _;
    }

    function issue(bytes32 id, address recipient, string calldata title, bytes32 documentHash) external onlyIssuer {
        if (id == bytes32(0) || recipient == address(0) || documentHash == bytes32(0)) revert InvalidCertificate();
        uint256 length = bytes(title).length;
        if (length == 0 || length > 160) revert InvalidCertificate();
        if (certificates[id].issuer != address(0)) revert DuplicateCertificate();

        uint64 issuedAt = uint64(block.timestamp);
        certificates[id] = Certificate(recipient, msg.sender, issuedAt, 0, title, documentHash);
        emit CertificateIssued(id, recipient, msg.sender, issuedAt);
    }

    function revoke(bytes32 id) external onlyIssuer {
        Certificate storage certificate = certificates[id];
        if (certificate.issuer == address(0)) revert UnknownCertificate();
        if (certificate.revokedAt != 0) revert AlreadyRevoked();

        certificate.revokedAt = uint64(block.timestamp);
        emit CertificateRevoked(id, msg.sender, certificate.revokedAt);
    }

    function verify(bytes32 id) external view returns (bool exists, bool valid) {
        Certificate storage certificate = certificates[id];
        exists = certificate.issuer != address(0);
        valid = exists && certificate.revokedAt == 0;
    }

    function getCertificate(bytes32 id) external view returns (Certificate memory) {
        Certificate storage certificate = certificates[id];
        if (certificate.issuer == address(0)) revert UnknownCertificate();
        return certificate;
    }
}
