import { anyValue } from "@nomicfoundation/hardhat-ethers-chai-matchers/withArgs";
import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();
const id = ethers.id("URFU-2026-001");
const title = "Основы технологии блокчейн";
const digest = ethers.sha256(ethers.toUtf8Bytes("test certificate"));

async function fixture() {
  const [issuer, recipient, visitor] = await ethers.getSigners();
  const registry = await ethers.deployContract("CertiChain");
  return { registry, issuer, recipient, visitor };
}

async function issuedFixture() {
  const contract = await fixture();
  await (await contract.registry.issue(id, contract.recipient.address, title, digest)).wait();
  return contract;
}

describe("CertiChain", function () {
  it("issues a valid certificate and exposes its data and event", async function () {
    const { registry, issuer, recipient, visitor } = await networkHelpers.loadFixture(fixture);
    await expect(registry.issue(id, recipient.address, title, digest))
      .to.emit(registry, "CertificateIssued")
      .withArgs(id, recipient.address, issuer.address, anyValue);
    const reader = await ethers.getContractAt("CertiChain", await registry.getAddress(), visitor);
    expect(await reader.verify(id)).to.deep.equal([true, true]);
    const certificate = await reader.getCertificate(id);
    expect(certificate.recipient).to.equal(recipient.address);
    expect(certificate.issuer).to.equal(issuer.address);
    expect(certificate.title).to.equal(title);
    expect(certificate.documentHash).to.equal(digest);
    expect(certificate.issuedAt).to.be.greaterThan(0n);
    expect(certificate.revokedAt).to.equal(0n);
  });

  it("distinguishes unknown IDs from revoked IDs", async function () {
    const { registry, issuer } = await networkHelpers.loadFixture(issuedFixture);
    expect(await registry.verify(ethers.id("UNKNOWN"))).to.deep.equal([false, false]);
    await expect(registry.getCertificate(ethers.id("UNKNOWN"))).to.be.revertedWithCustomError(
      registry,
      "UnknownCertificate",
    );
    await expect(registry.revoke(id)).to.emit(registry, "CertificateRevoked").withArgs(id, issuer.address, anyValue);
    expect(await registry.verify(id)).to.deep.equal([true, false]);
    const certificate = await registry.getCertificate(id);
    expect(certificate.revokedAt).to.be.greaterThanOrEqual(certificate.issuedAt);
    expect(certificate.documentHash).to.equal(digest);
  });

  it("rejects writes from an unauthorized address", async function () {
    const { registry, recipient, visitor } = await networkHelpers.loadFixture(issuedFixture);
    const visitorRegistry = await ethers.getContractAt("CertiChain", await registry.getAddress(), visitor);
    const recipientRegistry = await ethers.getContractAt("CertiChain", await registry.getAddress(), recipient);
    await expect(
      visitorRegistry.issue(ethers.id("OTHER"), recipient.address, title, digest),
    ).to.be.revertedWithCustomError(registry, "Unauthorized");
    await expect(recipientRegistry.revoke(id)).to.be.revertedWithCustomError(registry, "Unauthorized");
    expect(await registry.verify(id)).to.deep.equal([true, true]);
  });

  it("rejects a duplicate ID before and after revocation", async function () {
    const { registry, recipient } = await networkHelpers.loadFixture(issuedFixture);
    await expect(registry.issue(id, recipient.address, title, digest)).to.be.revertedWithCustomError(
      registry,
      "DuplicateCertificate",
    );
    await registry.revoke(id);
    await expect(registry.issue(id, recipient.address, title, digest)).to.be.revertedWithCustomError(
      registry,
      "DuplicateCertificate",
    );
  });

  it("validates ID, recipient, title and document hash", async function () {
    const { registry, recipient } = await networkHelpers.loadFixture(fixture);
    for (const args of [
      [ethers.ZeroHash, recipient.address, title, digest],
      [id, ethers.ZeroAddress, title, digest],
      [id, recipient.address, "", digest],
      [id, recipient.address, "я".repeat(81), digest],
      [id, recipient.address, title, ethers.ZeroHash],
    ] as const) {
      await expect(registry.issue(...args)).to.be.revertedWithCustomError(registry, "InvalidCertificate");
    }
    expect(await registry.verify(id)).to.deep.equal([false, false]);
  });

  it("rejects revocation of a missing or previously revoked ID", async function () {
    const { registry } = await networkHelpers.loadFixture(issuedFixture);
    await expect(registry.revoke(ethers.id("UNKNOWN"))).to.be.revertedWithCustomError(registry, "UnknownCertificate");
    await registry.revoke(id);
    await expect(registry.revoke(id)).to.be.revertedWithCustomError(registry, "AlreadyRevoked");
  });
});
