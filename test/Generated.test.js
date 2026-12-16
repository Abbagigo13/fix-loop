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

describe("VulnerableVault", function () {
  let ethers;
  let networkHelpers;
  let vault;
  let owner;
  let alice;
  let bob;

  beforeEach(async function () {
    ({ ethers, networkHelpers } = await network.getOrCreate());
    [owner, alice, bob] = await ethers.getSigners();
    vault = await ethers.deployContract("VulnerableVault");
    await vault.waitForDeployment();
  });

  it("allows a user to deposit and withdraw their own balance", async function () {
    const vaultAddress = await vault.getAddress();
    const depositAmount = ethers.parseEther("1");

    await vault.connect(alice).deposit({ value: depositAmount });

    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(depositAmount);

    const aliceBalanceBefore = await ethers.provider.getBalance(alice.address);
    const tx = await vault.connect(alice)["withdraw(uint256)"](depositAmount);
    const receipt = await tx.wait();
    const gasCost = receipt.gasUsed * receipt.gasPrice;
    const aliceBalanceAfter = await ethers.provider.getBalance(alice.address);

    expect(aliceBalanceAfter).to.equal(aliceBalanceBefore - gasCost + depositAmount);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(0n);
  });

  it("prevents a user from withdrawing more than they deposited", async function () {
    const depositAmount = ethers.parseEther("1");

    await vault.connect(alice).deposit({ value: depositAmount });

    await expectRevert(vault.connect(alice)["withdraw(uint256)"](ethers.parseEther("2")));
    await expectRevert(vault.connect(alice)["withdraw(uint256)"](depositAmount + 1n));

    expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(depositAmount);
  });

  it("prevents a user from withdrawing another user's funds", async function () {
    const aliceDeposit = ethers.parseEther("1");
    const bobDeposit = ethers.parseEther("2");

    await vault.connect(alice).deposit({ value: aliceDeposit });
    await vault.connect(bob).deposit({ value: bobDeposit });

    await expectRevert(vault.connect(alice)["withdraw(uint256)"](bobDeposit));
    await expectRevert(vault.connect(alice)["withdraw(uint256)"](aliceDeposit + 1n));

    expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(
      aliceDeposit + bobDeposit
    );
  });

  it("prevents withdrawing from an empty balance", async function () {
    await expectRevert(vault.connect(alice)["withdraw(uint256)"](ethers.parseEther("1")));
    await expectRevert(vault.connect(alice)["withdraw(uint256)"](0n));
  });

  it("keeps balances isolated across multiple users", async function () {
    const vaultAddress = await vault.getAddress();
    const aliceDeposit = ethers.parseEther("1");
    const bobDeposit = ethers.parseEther("3");

    await vault.connect(alice).deposit({ value: aliceDeposit });
    await vault.connect(bob).deposit({ value: bobDeposit });

    await vault.connect(alice)["withdraw(uint256)"](aliceDeposit);

    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(bobDeposit);

    await expectRevert(vault.connect(alice)["withdraw(uint256)"](1n));

    await vault.connect(bob)["withdraw(uint256)"](bobDeposit);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(0n);
  });
});
