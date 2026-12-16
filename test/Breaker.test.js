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

describe("Breaker: VulnerableVault attack tests", function () {
  let ethers;
  let networkHelpers;
  let owner;
  let beneficiary;
  let other;
  let vault;
  let vaultAddress;

  beforeEach(async function () {
    const connection = await network.getOrCreate();
    ethers = connection.ethers;
    networkHelpers = connection.networkHelpers;

    [owner, beneficiary, other] = await ethers.getSigners();

    vault = await ethers.deployContract("VulnerableVault", []);
    await vault.waitForDeployment();
    vaultAddress = await vault.getAddress();
  });

  it("rejects zero-value deposits", async function () {
    await expectRevert(vault.connect(owner).deposit({ value: 0n }));
    expect(await vault.balanceOf(owner.address)).to.equal(0n);
  });

  it("rejects withdrawals with zero balance", async function () {
    await expectRevert(vault.connect(other).withdraw());
    await expectRevert(vault.connect(other)["withdraw(uint256)"](1n));
  });

  it("rejects withdrawing more than the caller deposited", async function () {
    await vault.connect(owner).deposit({ value: ethers.parseEther("1") });

    await expectRevert(
      vault.connect(owner)["withdraw(uint256)"](ethers.parseEther("1") + 1n)
    );

    expect(await vault.balanceOf(owner.address)).to.equal(
      ethers.parseEther("1")
    );
  });

  it("prevents a non-depositor from withdrawing another user's funds", async function () {
    await vault.connect(owner).deposit({ value: ethers.parseEther("2") });

    await expectRevert(vault.connect(other).withdraw());
    await expectRevert(
      vault.connect(other)["withdraw(uint256)"](ethers.parseEther("1"))
    );

    expect(await vault.balanceOf(owner.address)).to.equal(
      ethers.parseEther("2")
    );
    expect(await vault.balanceOf(other.address)).to.equal(0n);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      ethers.parseEther("2")
    );
  });

  it("prevents double withdrawal beyond deposited balance", async function () {
    const depositAmount = ethers.parseEther("1");
    await vault.connect(owner).deposit({ value: depositAmount });

    await vault.connect(owner).withdraw();

    await expectRevert(vault.connect(owner).withdraw());
    await expectRevert(vault.connect(owner)["withdraw(uint256)"](1n));

    expect(await vault.balanceOf(owner.address)).to.equal(0n);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(0n);
  });

  it("blocks reentrancy from draining other users' funds", async function () {
    const victimDeposit = ethers.parseEther("5");
    const attackerDeposit = ethers.parseEther("1");

    await vault.connect(beneficiary).deposit({ value: victimDeposit });

    const attacker = await ethers.deployContract("BreakerAttacker", []);
    await attacker.waitForDeployment();
    const attackerAddress = await attacker.getAddress();

    const depositPayload = vault.interface.encodeFunctionData("deposit", []);
    await attacker.configure(vaultAddress, depositPayload, 0);
    await attacker.attack({ value: attackerDeposit });

    expect(await vault.balanceOf(attackerAddress)).to.equal(attackerDeposit);

    const withdrawPayload = vault.interface.encodeFunctionData(
      "withdraw(uint256)",
      [attackerDeposit]
    );
    await attacker.configure(vaultAddress, withdrawPayload, 5);

    // The reentrant call may revert (e.g. arithmetic underflow) while the
    // outer withdraw still succeeds. Either way, funds must not be drained.
    try {
      await attacker.attack();
    } catch {
      // acceptable: reentrant call reverted
    }

    expect(await vault.balanceOf(beneficiary.address)).to.equal(victimDeposit);
    expect(await vault.balanceOf(attackerAddress)).to.equal(0n);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      victimDeposit
    );
  });

  it("blocks reentrancy via withdraw() overload from draining the vault", async function () {
    const victimDeposit = ethers.parseEther("3");
    const attackerDeposit = ethers.parseEther("1");

    await vault.connect(other).deposit({ value: victimDeposit });

    const attacker = await ethers.deployContract("BreakerAttacker", []);
    await attacker.waitForDeployment();
    const attackerAddress = await attacker.getAddress();

    const depositPayload = vault.interface.encodeFunctionData("deposit", []);
    await attacker.configure(vaultAddress, depositPayload, 0);
    await attacker.attack({ value: attackerDeposit });

    const withdrawPayload = vault.interface.encodeFunctionData(
      "withdraw()",
      []
    );
    await attacker.configure(vaultAddress, withdrawPayload, 5);

    try {
      await attacker.attack();
    } catch {
      // acceptable: reentrant call reverted
    }

    expect(await vault.balanceOf(other.address)).to.equal(victimDeposit);
    expect(await vault.balanceOf(attackerAddress)).to.equal(0n);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      victimDeposit
    );
  });

  it("keeps accounting consistent across multiple depositors", async function () {
    const ownerDeposit = ethers.parseEther("2");
    const beneficiaryDeposit = ethers.parseEther("3");

    await vault.connect(owner).deposit({ value: ownerDeposit });
    await vault.connect(beneficiary).deposit({ value: beneficiaryDeposit });

    await vault.connect(owner)["withdraw(uint256)"](ethers.parseEther("1"));

    expect(await vault.balanceOf(owner.address)).to.equal(
      ethers.parseEther("1")
    );
    expect(await vault.balanceOf(beneficiary.address)).to.equal(
      beneficiaryDeposit
    );
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      ethers.parseEther("4")
    );
  });
});
