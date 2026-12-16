import { expect } from "chai";
import { network } from "hardhat";

async function expectRevert(promise) {
  let reverted = false;
  try {
    await promise;
  } catch {
    reverted = true;
  }
  expect(reverted).to.equal(true);
}

describe("FixLoopRegistry", function () {
  async function deployRegistry() {
    const { ethers } = await network.getOrCreate();
    const [publisher, other] = await ethers.getSigners();
    const registry = await ethers.deployContract("FixLoopRegistry");
    await registry.waitForDeployment();
    return { ethers, registry, publisher, other };
  }

  it("publishes a receipt with publisher, timestamp and contract hash", async function () {
    const { ethers, registry, publisher } = await deployRegistry();
    const reportHash = ethers.id("report-1");
    const contractHash = ethers.id("contract-1");

    const tx = await registry.connect(publisher).publish(reportHash, contractHash);
    const receipt = await tx.wait();
    const block = await ethers.provider.getBlock(receipt.blockNumber);

    const stored = await registry.getReceipt(reportHash);
    expect(stored.exists).to.equal(true);
    expect(stored.publisher).to.equal(publisher.address);
    expect(stored.timestamp).to.equal(BigInt(block.timestamp));
    expect(stored.contractHash).to.equal(contractHash);
  });

  it("emits ReportPublished", async function () {
    const { ethers, registry, publisher } = await deployRegistry();
    const reportHash = ethers.id("report-event");
    const contractHash = ethers.id("contract-event");

    const tx = await registry.connect(publisher).publish(reportHash, contractHash);
    const receipt = await tx.wait();

    let parsed = null;
    for (const log of receipt.logs) {
      try {
        const event = registry.interface.parseLog(log);
        if (event && event.name === "ReportPublished") {
          parsed = event;
          break;
        }
      } catch {}
    }

    expect(parsed).to.not.equal(null);
    expect(parsed.args.reportHash).to.equal(reportHash);
    expect(parsed.args.publisher).to.equal(publisher.address);
    expect(parsed.args.contractHash).to.equal(contractHash);
    expect(parsed.args.timestamp).to.be.greaterThan(0n);
  });

  it("reverts when the same reportHash is published twice and preserves the first receipt", async function () {
    const { ethers, registry, publisher, other } = await deployRegistry();
    const reportHash = ethers.id("report-duplicate");
    const firstContractHash = ethers.id("contract-first");
    const secondContractHash = ethers.id("contract-second");

    await registry.connect(publisher).publish(reportHash, firstContractHash);
    await expectRevert(
      registry.connect(other).publish(reportHash, secondContractHash)
    );

    const stored = await registry.getReceipt(reportHash);
    expect(stored.publisher).to.equal(publisher.address);
    expect(stored.contractHash).to.equal(firstContractHash);
  });

  it("returns an empty receipt for an unknown reportHash", async function () {
    const { ethers, registry } = await deployRegistry();
    const unknown = ethers.id("unknown-report");

    const stored = await registry.getReceipt(unknown);
    expect(stored.exists).to.equal(false);
    expect(stored.publisher).to.equal(ethers.ZeroAddress);
    expect(stored.timestamp).to.equal(0n);
    expect(stored.contractHash).to.equal(ethers.ZeroHash);
  });

  it("rejects zero hashes", async function () {
    const { ethers, registry, publisher } = await deployRegistry();
    await expectRevert(
      registry.connect(publisher).publish(ethers.ZeroHash, ethers.id("contract-zero-report"))
    );
    await expectRevert(
      registry.connect(publisher).publish(ethers.id("report-zero-contract"), ethers.ZeroHash)
    );
  });
});
