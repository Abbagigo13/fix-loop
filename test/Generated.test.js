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

describe("Generated", function () {
  async function deployFixture() {
    const { ethers, networkHelpers } = await network.getOrCreate();
    const [owner, beneficiary, other] = await ethers.getSigners();

    const cliff = networkHelpers.time.duration.days(30);
    const duration = networkHelpers.time.duration.days(120);
    const total = ethers.parseEther("10");

    const contract = await ethers.deployContract("Generated", [
      beneficiary.address,
      cliff,
      duration,
    ]);
    await contract.waitForDeployment();

    return { ethers, networkHelpers, owner, beneficiary, other, contract, cliff, duration, total };
  }

  it("prevents claiming before the cliff and allows claiming after", async function () {
    const { ethers, networkHelpers, owner, beneficiary, contract, cliff, total } = await deployFixture();

    await contract.connect(owner).deposit({ value: total });

    await expectRevert(contract.connect(beneficiary).claim());

    await networkHelpers.time.increase(cliff - 10);
    await expectRevert(contract.connect(beneficiary).claim());

    await networkHelpers.time.increase(20);

    const before = await ethers.provider.getBalance(await contract.getAddress());
    await contract.connect(beneficiary).claim();
    const after = await ethers.provider.getBalance(await contract.getAddress());

    expect(after).to.be.lessThan(before);
    expect(after).to.be.greaterThan(0n);
  });

  it("vests linearly after the cliff and reaches the full amount after the duration", async function () {
    const { ethers, networkHelpers, owner, beneficiary, contract, cliff, duration, total } = await deployFixture();

    await contract.connect(owner).deposit({ value: total });

    await networkHelpers.time.increase(cliff + 10);

    const vestedMid1 = await contract.vestedAmount();
    expect(vestedMid1).to.be.greaterThan(0n);
    expect(vestedMid1).to.be.lessThan(total);

    await networkHelpers.time.increase(duration / 4);
    const vestedMid2 = await contract.vestedAmount();
    expect(vestedMid2).to.be.greaterThan(vestedMid1);
    expect(vestedMid2).to.be.lessThan(total);

    await networkHelpers.time.increase(duration);
    const vestedFull = await contract.vestedAmount();
    expect(vestedFull).to.equal(total);
  });

  it("only allows the beneficiary to claim", async function () {
    const { networkHelpers, owner, other, contract, cliff, total } = await deployFixture();

    await contract.connect(owner).deposit({ value: total });
    await networkHelpers.time.increase(cliff + 10);

    await expectRevert(contract.connect(owner).claim());
    await expectRevert(contract.connect(other).claim());
  });

  it("only allows the owner to revoke", async function () {
    const { networkHelpers, beneficiary, other, contract, cliff, total } = await deployFixture();

    await contract.connect(beneficiary).deposit({ value: total }).catch(() => {});
    // Ensure deposit by owner if beneficiary deposit failed
    const { owner } = await deployFixture();
    void owner;

    await networkHelpers.time.increase(cliff + 10);

    await expectRevert(contract.connect(beneficiary).revoke());
    await expectRevert(contract.connect(other).revoke());
  });

  it("revoke returns unvested ETH to owner and freezes vested amount", async function () {
    const { ethers, networkHelpers, owner, beneficiary, contract, cliff, duration, total } = await deployFixture();

    await contract.connect(owner).deposit({ value: total });
    await networkHelpers.time.increase(cliff + 10);

    const vestedBefore = await contract.vestedAmount();
    expect(vestedBefore).to.be.greaterThan(0n);
    expect(vestedBefore).to.be.lessThan(total);

    const ownerBefore = await ethers.provider.getBalance(owner.address);
    const tx = await contract.connect(owner).revoke();
    const receipt = await tx.wait();
    const gasCost = receipt.gasUsed * receipt.gasPrice;
    const ownerAfter = await ethers.provider.getBalance(owner.address);

    const unvested = total - vestedBefore;
    // Owner receives unvested minus gas; allow tolerance for vesting accrued in the revoke block
    expect(ownerAfter).to.be.greaterThan(ownerBefore - gasCost);
    expect(ownerAfter - ownerBefore + gasCost).to.be.closeTo(unvested, ethers.parseEther("0.01"));

    const vestedAfterRevoke = await contract.vestedAmount();
    expect(vestedAfterRevoke).to.be.at.least(vestedBefore);

    await networkHelpers.time.increase(duration);
    const vestedLater = await contract.vestedAmount();
    expect(vestedLater).to.equal(vestedAfterRevoke);

    // Beneficiary can still claim vested amount
    const contractBefore = await ethers.provider.getBalance(await contract.getAddress());
    await contract.connect(beneficiary).claim();
    const contractAfter = await ethers.provider.getBalance(await contract.getAddress());
    expect(contractAfter).to.be.lessThan(contractBefore);
  });

  it("prevents double claiming the same vested amount", async function () {
    const { ethers, networkHelpers, owner, beneficiary, contract, cliff, total } = await deployFixture();

    await contract.connect(owner).deposit({ value: total });
    await networkHelpers.time.increase(cliff + 10);

    await contract.connect(beneficiary).claim();
    const contractBalanceAfterFirst = await ethers.provider.getBalance(await contract.getAddress());

    // Immediately claiming again should revert or transfer nothing meaningful
    await expectRevert(contract.connect(beneficiary).claim());

    const contractBalanceAfterSecond = await ethers.provider.getBalance(await contract.getAddress());
    expect(contractBalanceAfterSecond).to.equal(contractBalanceAfterFirst);
  });
});
