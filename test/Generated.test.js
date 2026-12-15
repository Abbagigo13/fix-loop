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
  async function deployEscrow() {
    const { ethers } = await network.getOrCreate();
    const [buyer, seller, other] = await ethers.getSigners();
    const escrow = await ethers.deployContract("Generated", [seller.address]);
    await escrow.waitForDeployment();
    return { ethers, buyer, seller, other, escrow };
  }

  it("accepts a deposit from the buyer and holds the ETH in the contract", async function () {
    const { ethers, buyer, escrow } = await deployEscrow();
    const amount = ethers.parseEther("1");

    await escrow.connect(buyer).deposit({ value: amount });

    const contractBalance = await ethers.provider.getBalance(await escrow.getAddress());
    expect(contractBalance).to.equal(amount);
  });

  it("prevents the seller from withdrawing before release", async function () {
    const { ethers, buyer, seller, escrow } = await deployEscrow();
    const amount = ethers.parseEther("1");

    await escrow.connect(buyer).deposit({ value: amount });

    await expectRevert(escrow.connect(seller).withdraw());

    const contractBalance = await ethers.provider.getBalance(await escrow.getAddress());
    expect(contractBalance).to.equal(amount);
  });

  it("prevents non-buyers from releasing funds", async function () {
    const { ethers, buyer, other, escrow } = await deployEscrow();
    const amount = ethers.parseEther("1");

    await escrow.connect(buyer).deposit({ value: amount });

    await expectRevert(escrow.connect(other).release());

    const contractBalance = await ethers.provider.getBalance(await escrow.getAddress());
    expect(contractBalance).to.equal(amount);
  });

  it("allows the buyer to release funds and the seller to withdraw them", async function () {
    const { ethers, buyer, seller, escrow } = await deployEscrow();
    const amount = ethers.parseEther("1");

    await escrow.connect(buyer).deposit({ value: amount });
    await escrow.connect(buyer).release();

    const sellerBefore = await ethers.provider.getBalance(seller.address);
    await escrow.connect(seller).withdraw();
    const sellerAfter = await ethers.provider.getBalance(seller.address);

    expect(sellerAfter).to.be.greaterThan(sellerBefore);

    const contractBalance = await ethers.provider.getBalance(await escrow.getAddress());
    expect(contractBalance).to.equal(0n);
  });

  it("prevents the seller from withdrawing twice", async function () {
    const { ethers, buyer, seller, escrow } = await deployEscrow();
    const amount = ethers.parseEther("1");

    await escrow.connect(buyer).deposit({ value: amount });
    await escrow.connect(buyer).release();
    await escrow.connect(seller).withdraw();

    await expectRevert(escrow.connect(seller).withdraw());
  });
});
