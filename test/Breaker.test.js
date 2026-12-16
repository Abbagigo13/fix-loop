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

describe("VulnerableVault attack tests", function () {
  let ethers, networkHelpers, vault, owner, beneficiary, other;
  const ONE = ethers_amount => undefined; // placeholder removed below

  beforeEach(async function () {
    ({ ethers, networkHelpers } = await network.getOrCreate());
    [owner, beneficiary, other] = await ethers.getSigners();
    vault = await ethers.deployContract("VulnerableVault", []);
    await vault.waitForDeployment();
  });

  it("prevents withdrawing more than deposited", async function () {
    await vault.connect(other).deposit({ value: ethers.parseEther("1") });
    await expectRevert(
      vault.connect(other)["withdraw(uint256)"](ethers.parseEther("2"))
    );
    expect(await vault.balanceOf(other.address)).to.equal(ethers.parseEther("1"));
  });

  it("prevents withdrawing another user's funds", async function () {
    await vault.connect(other).deposit({ value: ethers.parseEther("1") });
    await expectRevert(
      vault.connect(beneficiary)["withdraw(uint256)"](ethers.parseEther("1"))
    );
    expect(await vault.balanceOf(other.address)).to.equal(ethers.parseEther("1"));
    expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(
      ethers.parseEther("1")
    );
  });

  it("rejects zero-value withdraw and zero deposit", async function () {
    await expectRevert(vault.connect(other)["withdraw(uint256)"](0));
    await expectRevert(vault.connect(other).deposit({ value: 0 }));
  });

  it("rejects withdraw before any deposit", async function () {
    await expectRevert(vault.connect(other)["withdraw()"]());
  });

  it("prevents double-withdraw of the same funds", async function () {
    await vault.connect(other).deposit({ value: ethers.parseEther("1") });
    await vault.connect(other)["withdraw()"]();
    await expectRevert(vault.connect(other)["withdraw()"]());
    expect(await vault.balanceOf(other.address)).to.equal(0);
  });

  it("blocks reentrancy drain via BreakerAttacker", async function () {
    const depositAmount = ethers.parseEther("1");
    await vault.connect(beneficiary).deposit({ value: ethers.parseEther("5") });

    const attacker = await ethers.deployContract("BreakerAttacker", []);
    await attacker.waitForDeployment();
    const vaultAddr = await vault.getAddress();

    // Step 1: attacker contract deposits so msg.sender has a vault balance
    const depositPayload = vault.interface.encodeFunctionData("deposit()");
    await attacker.configure(vaultAddr, depositPayload, 0);
    await attacker.attack({ value: depositAmount });
    expect(await vault.balanceOf(await attacker.getAddress())).to.equal(depositAmount);

    // Step 2: reconfigure to withdraw with reentrancy
    const withdrawPayload = vault.interface.encodeFunctionData("withdraw()");
    await attacker.configure(vaultAddr, withdrawPayload, 5);

    const vaultBalanceBefore = await ethers.provider.getBalance(vaultAddr);

    // Step 3: trigger attack with no value
    await attacker.attack();

    const vaultBalanceAfter = await ethers.provider.getBalance(vaultAddr);
    const beneficiaryBalance = await vault.balanceOf(beneficiary.address);

    // Invariants: beneficiary funds untouched, vault not drained beyond attacker deposit
    expect(beneficiaryBalance).to.equal(ethers.parseEther("5"));
    expect(vaultBalanceAfter).to.be.at.least(ethers.parseEther("5"));
    expect(vaultBalanceBefore - vaultBalanceAfter).to.be.at.most(depositAmount);
    expect(await vault.balanceOf(await attacker.getAddress())).to.equal(0);
  });

  it("attacker cannot withdraw more than its own deposit even with reentrancy", async function () {
    const depositAmount = ethers.parseEther("2");
    await vault.connect(beneficiary).deposit({ value: ethers.parseEther("10") });

    const attacker = await ethers.deployContract("BreakerAttacker", []);
    await attacker.waitForDeployment();
    const vaultAddr = await vault.getAddress();

    const depositPayload = vault.interface.encodeFunctionData("deposit()");
    await attacker.configure(vaultAddr, depositPayload, 0);
    await attacker.attack({ value: depositAmount });

    const withdrawPayload = vault.interface.encodeFunctionData("withdraw()");
    await attacker.configure(vaultAddr, withdrawPayload, 10);

    const vaultBalanceBefore = await ethers.provider.getBalance(vaultAddr);
    await attacker.attack();
    const vaultBalanceAfter = await ethers.provider.getBalance(vaultAddr);

    // The vault must never lose more than the attacker's own deposit
    expect(vaultBalanceBefore - vaultBalanceAfter).to.be.at.most(depositAmount);
    expect(await ethers.provider.getBalance(vaultAddr)).to.be.at.least(
      ethers.parseEther("10")
    );
    expect(await vault.balanceOf(beneficiary.address)).to.equal(ethers.parseEther("10"));
  });

  it("partial withdraw reduces balance correctly and cannot over-withdraw remainder", async function () {
    await vault.connect(other).deposit({ value: ethers.parseEther("3") });
    await vault.connect(other)["withdraw(uint256)"](ethers.parseEther("1"));
    expect(await vault.balanceOf(other.address)).to.equal(ethers.parseEther("2"));
    await expectRevert(
      vault.connect(other)["withdraw(uint256)"](ethers.parseEther("2.5"))
    );
    expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(
      ethers.parseEther("2")
    );
  });

  it("sweeping attacker contract cannot pull vault funds it never deposited", async function () {
    await vault.connect(beneficiary).deposit({ value: ethers.parseEther("1") });
    const attacker = await ethers.deployContract("BreakerAttacker", []);
    await attacker.waitForDeployment();
    // attacker never deposited; withdraw must fail
    await expectRevert(attacker.attack());
    expect(await ethers.provider.getBalance(await vault.getAddress())).to.equal(
      ethers.parseEther("1")
    );
  });
});
