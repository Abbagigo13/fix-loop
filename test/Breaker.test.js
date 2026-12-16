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
  async function deployVault() {
    const { ethers, networkHelpers } = await network.getOrCreate();
    const [owner, beneficiary, other] = await ethers.getSigners();
    const vault = await ethers.deployContract("VulnerableVault", []);
    await vault.waitForDeployment();
    return { ethers, networkHelpers, owner, beneficiary, other, vault };
  }

  it("reentrancy via withdraw(uint256) cannot drain other users' funds", async function () {
    const { ethers, other, vault } = await deployVault();
    const vaultAddress = await vault.getAddress();

    // Honest user deposits 1 ETH
    await vault.connect(other).deposit({ value: ethers.parseEther("1") });
    expect(await vault.balanceOf(other.address)).to.equal(ethers.parseEther("1"));

    const attacker = await ethers.deployContract("BreakerAttacker", []);
    await attacker.waitForDeployment();
    const attackerAddress = await attacker.getAddress();

    const depositAmount = ethers.parseEther("1");

    // Step 1: attacker contract deposits so it has a balance in the vault
    await attacker.configure(
      vaultAddress,
      vault.interface.encodeFunctionData("deposit()"),
      0
    );
    await attacker.attack({ value: depositAmount });
    expect(await vault.balanceOf(attackerAddress)).to.equal(depositAmount);

    // Step 2 & 3: attacker withdraws and re-enters withdraw(uint256)
    await attacker.configure(
      vaultAddress,
      vault.interface.encodeFunctionData("withdraw(uint256)", [depositAmount]),
      5
    );
    await attacker.attack();

    // Invariants: other user's balance untouched, vault still holds their funds
    expect(await vault.balanceOf(other.address)).to.equal(ethers.parseEther("1"));
    expect(await vault.balanceOf(attackerAddress)).to.equal(0n);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      ethers.parseEther("1")
    );
  });

  it("reentrancy via withdraw() cannot drain other users' funds", async function () {
    const { ethers, other, vault } = await deployVault();
    const vaultAddress = await vault.getAddress();

    await vault.connect(other).deposit({ value: ethers.parseEther("2") });

    const attacker = await ethers.deployContract("BreakerAttacker", []);
    await attacker.waitForDeployment();
    const attackerAddress = await attacker.getAddress();

    const depositAmount = ethers.parseEther("1");

    await attacker.configure(
      vaultAddress,
      vault.interface.encodeFunctionData("deposit()"),
      0
    );
    await attacker.attack({ value: depositAmount });

    await attacker.configure(
      vaultAddress,
      vault.interface.encodeFunctionData("withdraw()"),
      5
    );
    await attacker.attack();

    expect(await vault.balanceOf(other.address)).to.equal(ethers.parseEther("2"));
    expect(await vault.balanceOf(attackerAddress)).to.equal(0n);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      ethers.parseEther("2")
    );
  });

  it("attacker cannot withdraw more than its own deposit via reentrancy", async function () {
    const { ethers, other, vault } = await deployVault();
    const vaultAddress = await vault.getAddress();

    await vault.connect(other).deposit({ value: ethers.parseEther("5") });

    const attacker = await ethers.deployContract("BreakerAttacker", []);
    await attacker.waitForDeployment();
    const attackerAddress = await attacker.getAddress();

    const depositAmount = ethers.parseEther("1");

    await attacker.configure(
      vaultAddress,
      vault.interface.encodeFunctionData("deposit()"),
      0
    );
    await attacker.attack({ value: depositAmount });

    await attacker.configure(
      vaultAddress,
      vault.interface.encodeFunctionData("withdraw(uint256)", [depositAmount]),
      10
    );
    await attacker.attack();

    // Attacker's balance must be zero and vault must retain the honest user's 5 ETH
    expect(await vault.balanceOf(attackerAddress)).to.equal(0n);
    expect(await vault.balanceOf(other.address)).to.equal(ethers.parseEther("5"));
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      ethers.parseEther("5")
    );
  });

  it("non-depositor cannot withdraw anything", async function () {
    const { ethers, other, vault } = await deployVault();
    const vaultAddress = await vault.getAddress();

    await vault.connect(other).deposit({ value: ethers.parseEther("1") });

    const attacker = await ethers.deployContract("BreakerAttacker", []);
    await attacker.waitForDeployment();

    await attacker.configure(
      vaultAddress,
      vault.interface.encodeFunctionData("withdraw(uint256)", [
        ethers.parseEther("1"),
      ]),
      0
    );
    await expectRevert(attacker.attack());

    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      ethers.parseEther("1")
    );
  });

  it("withdrawing more than own balance reverts", async function () {
    const { ethers, other, vault } = await deployVault();
    const vaultAddress = await vault.getAddress();

    await vault.connect(other).deposit({ value: ethers.parseEther("1") });

    await expectRevert(
      vault.connect(other)["withdraw(uint256)"](ethers.parseEther("2"))
    );

    expect(await vault.balanceOf(other.address)).to.equal(ethers.parseEther("1"));
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(
      ethers.parseEther("1")
    );
  });

  it("zero deposit and zero withdraw revert", async function () {
    const { ethers, other, vault } = await deployVault();

    await expectRevert(vault.connect(other).deposit({ value: 0n }));
    await expectRevert(vault.connect(other)["withdraw(uint256)"](0n));
    await expectRevert(vault.connect(other)["withdraw()"]());
  });

  it("withdrawing twice cannot exceed deposited amount", async function () {
    const { ethers, other, vault } = await deployVault();
    const vaultAddress = await vault.getAddress();

    await vault.connect(other).deposit({ value: ethers.parseEther("1") });
    await vault.connect(other)["withdraw(uint256)"](ethers.parseEther("1"));

    expect(await vault.balanceOf(other.address)).to.equal(0n);
    expect(await ethers.provider.getBalance(vaultAddress)).to.equal(0n);

    await expectRevert(
      vault.connect(other)["withdraw(uint256)"](ethers.parseEther("1"))
    );
  });

  it("withdraw() with no balance reverts", async function () {
    const { other, vault } = await deployVault();
    await expectRevert(vault.connect(other)["withdraw()"]());
  });
});
