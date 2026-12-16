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
  let owner, alice, bob, attacker;
  let vault;
  let vaultAddress;

  beforeEach(async function () {
    const connection = await network.getOrCreate();
    ethers = connection.ethers;

    [owner, alice, bob, attacker] = await ethers.getSigners();

    vault = await ethers.deployContract("VulnerableVault");
    await vault.waitForDeployment();
    vaultAddress = await vault.getAddress();
  });

  it("allows a user to deposit and withdraw their own balance", async function () {
    const depositAmount = ethers.parseEther("1");

    await vault.connect(alice).deposit({ value: depositAmount });

    const aliceBalance = await vault.balances(alice.address);
    expect(aliceBalance).to.equal(depositAmount);

    const contractBalance = await ethers.provider.getBalance(vaultAddress);
    expect(contractBalance).to.equal(depositAmount);

    const withdrawAmount = ethers.parseEther("0.4");
    const tx = await vault.connect(alice)["withdraw(uint256)"](withdrawAmount);
    const receipt = await tx.wait();

    const aliceBalanceAfter = await vault.balances(alice.address);
    expect(aliceBalanceAfter).to.equal(depositAmount - withdrawAmount);

    const contractBalanceAfter = await ethers.provider.getBalance(vaultAddress);
    expect(contractBalanceAfter).to.equal(depositAmount - withdrawAmount);

    expect(receipt.status).to.equal(1);
  });

  it("prevents a user from withdrawing more than they deposited", async function () {
    const depositAmount = ethers.parseEther("1");
    await vault.connect(alice).deposit({ value: depositAmount });

    await expectRevert(
      vault.connect(alice)["withdraw(uint256)"](ethers.parseEther("1.0001"))
    );

    const aliceBalance = await vault.balances(alice.address);
    expect(aliceBalance).to.equal(depositAmount);
  });

  it("prevents a user from withdrawing when they have no balance", async function () {
    await expectRevert(
      vault.connect(bob)["withdraw(uint256)"](ethers.parseEther("0.1"))
    );

    const bobBalance = await vault.balances(bob.address);
    expect(bobBalance).to.equal(0n);
  });

  it("prevents one user from taking another user's funds", async function () {
    const aliceDeposit = ethers.parseEther("2");
    const bobDeposit = ethers.parseEther("1");

    await vault.connect(alice).deposit({ value: aliceDeposit });
    await vault.connect(bob).deposit({ value: bobDeposit });

    // Attacker has no balance and tries to withdraw Alice's funds.
    await expectRevert(
      vault.connect(attacker)["withdraw(uint256)"](ethers.parseEther("1"))
    );

    // Bob tries to withdraw more than his own balance (would dip into Alice's).
    await expectRevert(
      vault.connect(bob)["withdraw(uint256)"](ethers.parseEther("1.5"))
    );

    // Alice's balance must remain intact.
    const aliceBalance = await vault.balances(alice.address);
    expect(aliceBalance).to.equal(aliceDeposit);

    const bobBalance = await vault.balances(bob.address);
    expect(bobBalance).to.equal(bobDeposit);

    const contractBalance = await ethers.provider.getBalance(vaultAddress);
    expect(contractBalance).to.equal(aliceDeposit + bobDeposit);
  });

  it("tracks balances independently per user", async function () {
    const aliceDeposit = ethers.parseEther("1");
    const bobDeposit = ethers.parseEther("3");

    await vault.connect(alice).deposit({ value: aliceDeposit });
    await vault.connect(bob).deposit({ value: bobDeposit });

    expect(await vault.balances(alice.address)).to.equal(aliceDeposit);
    expect(await vault.balances(bob.address)).to.equal(bobDeposit);

    // Alice withdraws her full balance.
    await vault.connect(alice)["withdraw(uint256)"](aliceDeposit);

    expect(await vault.balances(alice.address)).to.equal(0n);
    expect(await vault.balances(bob.address)).to.equal(bobDeposit);

    const contractBalance = await ethers.provider.getBalance(vaultAddress);
    expect(contractBalance).to.equal(bobDeposit);

    // Bob can still withdraw his full balance.
    await vault.connect(bob)["withdraw(uint256)"](bobDeposit);
    expect(await vault.balances(bob.address)).to.equal(0n);

    const contractBalanceAfter = await ethers.provider.getBalance(vaultAddress);
    expect(contractBalanceAfter).to.equal(0n);
  });

  it("rejects zero-value withdrawals", async function () {
    await vault.connect(alice).deposit({ value: ethers.parseEther("1") });

    await expectRevert(vault.connect(alice)["withdraw(uint256)"](0n));

    const aliceBalance = await vault.balances(alice.address);
    expect(aliceBalance).to.equal(ethers.parseEther("1"));
  });
});
