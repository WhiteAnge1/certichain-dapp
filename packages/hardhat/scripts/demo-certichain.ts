import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Contract, JsonRpcProvider, id, sha256 } from "ethers";

const provider = new JsonRpcProvider("http://127.0.0.1:18545");
const address = process.argv[2];
const action = process.argv[3];
assert(address && ["issue", "revoke"].includes(action), "Pass the local contract address and issue or revoke.");
assert.equal((await provider.getNetwork()).chainId, 31338n);
const issuer = await provider.getSigner(0);
const recipient = await provider.getSigner(1);
const abi = [
  "function issue(bytes32,address,string,bytes32)",
  "function revoke(bytes32)",
  "function verify(bytes32) view returns (bool,bool)",
  "function getCertificate(bytes32) view returns ((address,address,uint64,uint64,string,bytes32))",
  "event CertificateIssued(bytes32 indexed id,address indexed recipient,address indexed issuer,uint64 issuedAt)",
  "event CertificateRevoked(bytes32 indexed id,address indexed issuer,uint64 revokedAt)",
];
const certificateId = "URFU-2026-001";
const key = id(certificateId);
const registry = new Contract(address, abi, issuer);
const digest = sha256(await readFile(new URL("../../../examples/certificate.txt", import.meta.url)));
const transaction =
  action === "issue"
    ? await registry.issue(key, recipient.address, "Основы технологии блокчейн", digest)
    : await registry.revoke(key);
const receipt = await transaction.wait();
const eventName = action === "issue" ? "CertificateIssued" : "CertificateRevoked";
assert(
  receipt.logs.some((log: { topics: string[]; data: string }) => registry.interface.parseLog(log)?.name === eventName),
);
assert.deepEqual(Array.from(await registry.verify(key)), [true, action === "issue"]);
const certificate = await registry.getCertificate(key);
assert.equal(certificate[5], digest);
console.log(
  JSON.stringify({ action, certificateId, digest, event: eventName, block: receipt.blockNumber, tx: receipt.hash }),
);
