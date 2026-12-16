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
  let vaultAddress;

  beforeEach(async function () {
    ({ ethers, networkHelpers } = await network.getOrCreate());
    [owner, alice, bob] = await ethers.getSigners();
    vault = await ethers.deployContract("VulnerableVault");
    await vault.waitForDeployment();
    vaultAddress = await vault.getAddress();
  });

  it("allows a user to deposit and withdraw their own balance", async function () {
    const depositAmount = ethers.parseEther("1");

    await vault.connect(alice).deposit({ value: depositAmount });

    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(depositAmount);

    const aliceBalanceBefore = await ethers.provider.getBalance(alice.address);
    const tx = await vault.connect(alice)["withdraw(uint256)"](depositAmount);
    const receipt = await tx.wait();
    const gasCost = receipt.gasUsed * receipt.gasPrice;
    const aliceBalanceAfter = await ethers.provider.getBalance(alice.address);

    expect(aliceBalanceAfter).to.equal(aliceBalanceBefore + depositAmount - gasCost);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(0n);
  });

  it("prevents a user from withdrawing more than they deposited", async function () {
    const depositAmount = ethers.parseEther("1");

    await vault.connect(alice).deposit({ value: depositAmount });

    await expectRevert(
      vault.connect(alice)["withdraw(uint256)"](ethers.parseEther("2"))
    );

    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(depositAmount);
  });

  it("prevents a user from withdrawing another user's funds", async function () {
    const aliceDeposit = ethers.parseEther("1");
    const bobDeposit = ethers.parseEther("2");

    await vault.connect(alice).deposit({ value: aliceDeposit });
    await vault.connect(bob).deposit({ value: bobDeposit });

    // Bob tries to withdraw more than his own balance (would dip into Alice's funds)
    await expectRevert(
      vault.connect(bob)["withdraw(uint256)"](ethers.parseEther("3"))
    );

    // Alice tries to withdraw Bob's funds
    await expectRevert(
      vault.connect(alice)["withdraw(uint256)"](ethers.parseEther("2"))
    );

    // Contract still holds both deposits
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      aliceDeposit + bobDeposit
    );
  });

  it("prevents withdrawal when the user has no balance", async function () {
    await vault.connect(alice).deposit({ value: ethers.parseEther("1") });

    await expectRevert(
      vault.connect(bob)["withdraw(uint256)"](ethers.parseEther("1"))
    );

    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      ethers.parseEther("1")
    );
  });

  it("tracks balances independently per user", async function () {
    const aliceDeposit = ethers.parseEther("1");
    const bobDeposit = ethers.parseEther("2");

    await vault.connect(alice).deposit({ value: aliceDeposit });
    await vault.connect(bob).deposit({ value: bobDeposit });

    // Alice withdraws her full balance
    await vault.connect(alice)["withdraw(uint256)"](aliceDeposit);

    // Bob's balance remains intact
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(bobDeposit);

    // Bob can still withdraw his full balance
    await vault.connect(bob)["withdraw(uint256)"](bobDeposit);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(0n);
  });

  it("prevents double withdrawal of the same funds", async function () {
    const depositAmount = ethers.parseEther("1");

    await vault.connect(alice).deposit({ value: depositAmount });
    await vault.connect(alice)["withdraw(uint256)"](depositAmount);

    await expectRevert(
      vault.connect(alice)["withdraw(uint256)"](depositAmount)
    );

    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(0n);
  });
});
