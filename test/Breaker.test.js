import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.getOrCreate();

async function expectRevert(promise) {
  let reverted = false;
  try {
    await promise;
  } catch {
    reverted = true;
  }
  expect(reverted).to.equal(true);
}

describe("Breaker: Generated vesting attack tests", function () {
  const CLIFF = 60 * 60 * 24 * 30; // 30 days
  const DURATION = 60 * 60 * 24 * 365; // 365 days
  const DEPOSIT = ethers.parseEther("10");

  async function deployVesting() {
    const [owner, beneficiary, other] = await ethers.getSigners();
    const vesting = await ethers.deployContract("Generated", [
      beneficiary.address,
      CLIFF,
      DURATION,
    ]);
    await vesting.waitForDeployment();
    return { owner, beneficiary, other, vesting };
  }

  async function deployFundedVesting() {
    const ctx = await deployVesting();
    await ctx.vesting.connect(ctx.owner).deposit({ value: DEPOSIT });
    return ctx;
  }

  describe("Access control attacks", function () {
    it("non-owner cannot deposit ETH into the vesting contract", async function () {
      const { beneficiary, other, vesting } = await deployVesting();
      const addr = await vesting.getAddress();
      const before = await ethers.provider.getBalance(addr);

      await expectRevert(
        vesting.connect(beneficiary).deposit({ value: ethers.parseEther("1") })
      );
      await expectRevert(
        vesting.connect(other).deposit({ value: ethers.parseEther("1") })
      );

      const after = await ethers.provider.getBalance(addr);
      expect(after).to.equal(before);
      expect(await vesting.totalDeposited()).to.equal(0n);
    });

    it("non-beneficiary cannot claim vested funds", async function () {
      const { owner, other, vesting } = await deployFundedVesting();
      await networkHelpers.time.increase(DURATION + 10);
      const addr = await vesting.getAddress();
      const before = await ethers.provider.getBalance(addr);

      await expectRevert(vesting.connect(owner).claim());
      await expectRevert(vesting.connect(other).claim());

      const after = await ethers.provider.getBalance(addr);
      expect(after).to.equal(before);
      expect(await vesting.claimed()).to.equal(0n);
    });

    it("non-owner cannot revoke the vesting schedule", async function () {
      const { beneficiary, other, vesting } = await deployFundedVesting();
      await networkHelpers.time.increase(CLIFF + 100);
      const addr = await vesting.getAddress();
      const before = await ethers.provider.getBalance(addr);

      await expectRevert(vesting.connect(beneficiary).revoke());
      await expectRevert(vesting.connect(other).revoke());

      const after = await ethers.provider.getBalance(addr);
      expect(after).to.equal(before);
      expect(await vesting.revoked()).to.equal(false);
    });

    it("owner cannot claim beneficiary funds", async function () {
      const { owner, vesting } = await deployFundedVesting();
      await networkHelpers.time.increase(DURATION + 10);
      const addr = await vesting.getAddress();
      const before = await ethers.provider.getBalance(addr);

      await expectRevert(vesting.connect(owner).claim());

      const after = await ethers.provider.getBalance(addr);
      expect(after).to.equal(before);
    });
  });

  describe("Ordering and state attacks", function () {
    it("cannot claim before any deposit exists", async function () {
      const { beneficiary, vesting } = await deployVesting();
      await expectRevert(vesting.connect(beneficiary).claim());
      expect(await vesting.claimed()).to.equal(0n);
    });

    it("cannot revoke before any deposit exists", async function () {
      const { owner, vesting } = await deployVesting();
      await expectRevert(vesting.connect(owner).revoke());
      expect(await vesting.revoked()).to.equal(false);
    });

    it("cannot deposit twice to overwrite the schedule", async function () {
      const { owner, vesting } = await deployFundedVesting();
      const addr = await vesting.getAddress();
      const before = await ethers.provider.getBalance(addr);

      await expectRevert(
        vesting.connect(owner).deposit({ value: ethers.parseEther("1") })
      );

      const after = await ethers.provider.getBalance(addr);
      expect(after).to.equal(before);
      expect(await vesting.totalDeposited()).to.equal(DEPOSIT);
    });

    it("cannot revoke twice", async function () {
      const { owner, vesting } = await deployFundedVesting();
      await networkHelpers.time.increase(CLIFF + 100);
      await vesting.connect(owner).revoke();
      expect(await vesting.revoked()).to.equal(true);

      await expectRevert(vesting.connect(owner).revoke());
    });

    it("cannot claim twice within the cooldown window", async function () {
      const { beneficiary, vesting } = await deployFundedVesting();
      await networkHelpers.time.increase(CLIFF + 1000);
      await vesting.connect(beneficiary).claim();
      const claimedAfterFirst = await vesting.claimed();
      expect(claimedAfterFirst).to.be.greaterThan(0n);

      await expectRevert(vesting.connect(beneficiary).claim());
      expect(await vesting.claimed()).to.equal(claimedAfterFirst);
    });

    it("cannot claim again when nothing new has vested", async function () {
      const { beneficiary, vesting } = await deployFundedVesting();
      await networkHelpers.time.increase(DURATION + 100);
      await vesting.connect(beneficiary).claim();
      expect(await vesting.claimed()).to.equal(DEPOSIT);

      await networkHelpers.time.increase(120);
      await expectRevert(vesting.connect(beneficiary).claim());
      expect(await vesting.claimed()).to.equal(DEPOSIT);
    });
  });

  describe("Invalid parameter and boundary attacks", function () {
    it("cannot deposit zero value", async function () {
      const { owner, vesting } = await deployVesting();
      await expectRevert(vesting.connect(owner).deposit({ value: 0n }));
      expect(await vesting.totalDeposited()).to.equal(0n);
    });

    it("cannot deposit when duration is not greater than cliff", async function () {
      const [owner, beneficiary] = await ethers.getSigners();
      const bad = await ethers.deployContract("Generated", [
        beneficiary.address,
        DURATION,
        DURATION,
      ]);
      await bad.waitForDeployment();
      await expectRevert(bad.connect(owner).deposit({ value: DEPOSIT }));
      expect(await bad.totalDeposited()).to.equal(0n);
    });

    it("nothing is vested or claimable strictly before the cliff", async function () {
      const { beneficiary, vesting } = await deployFundedVesting();
      await networkHelpers.time.increase(CLIFF - 10);
      expect(await vesting.vestedAmount()).to.equal(0n);
      await expectRevert(vesting.connect(beneficiary).claim());
      expect(await vesting.claimed()).to.equal(0n);
    });

    it("vested amount is partial after the cliff and grows over time", async function () {
      const { vesting } = await deployFundedVesting();
      await networkHelpers.time.increase(CLIFF + 100);
      const v1 = await vesting.vestedAmount();
      expect(v1).to.be.greaterThan(0n);
      expect(v1).to.be.lessThan(DEPOSIT);

      await networkHelpers.time.increase(60 * 60 * 24 * 30);
      const v2 = await vesting.vestedAmount();
      expect(v2).to.be.greaterThan(v1);
      expect(v2).to.be.lessThan(DEPOSIT);
    });

    it("vested amount reaches the full deposit after the full duration", async function () {
      const { vesting } = await deployFundedVesting();
      await networkHelpers.time.increase(DURATION + 100);
      expect(await vesting.vestedAmount()).to.equal(DEPOSIT);
    });
  });

  describe("Revocation freeze and fund safety", function () {
    it("revoke before cliff returns all funds to owner and freezes vesting at zero", async function () {
      const { owner, beneficiary, vesting } = await deployFundedVesting();
      const addr = await vesting.getAddress();
      await networkHelpers.time.increase(CLIFF - 10);

      await vesting.connect(owner).revoke();
      expect(await vesting.revoked()).to.equal(true);
      expect(await ethers.provider.getBalance(addr)).to.equal(0n);
      expect(await vesting.vestedAmount()).to.equal(0n);

      await networkHelpers.time.increase(DURATION);
      expect(await vesting.vestedAmount()).to.equal(0n);
      await expectRevert(vesting.connect(beneficiary).claim());
    });

    it("revoke after cliff freezes vested amount and beneficiary can still claim it", async function () {
      const { owner, beneficiary, vesting } = await deployFundedVesting();
      const addr = await vesting.getAddress();
      await networkHelpers.time.increase(CLIFF + 1000);

      const vestedBefore = await vesting.vestedAmount();
      expect(vestedBefore).to.be.greaterThan(0n);
      expect(vestedBefore).to.be.lessThan(DEPOSIT);

      await vesting.connect(owner).revoke();
      const vestedAfterRevoke = await vesting.vestedAmount();
      expect(vestedAfterRevoke).to.be.greaterThanOrEqual(vestedBefore);

      await networkHelpers.time.increase(60 * 60 * 24 * 30);
      expect(await vesting.vestedAmount()).to.equal(vestedAfterRevoke);

      const contractBeforeClaim = await ethers.provider.getBalance(addr);
      expect(contractBeforeClaim).to.equal(vestedAfterRevoke);

      await vesting.connect(beneficiary).claim();
      expect(await vesting.claimed()).to.equal(vestedAfterRevoke);
      expect(await ethers.provider.getBalance(addr)).to.equal(0n);
    });

    it("revoke after full vesting leaves all funds for the beneficiary", async function () {
      const { owner, beneficiary, vesting } = await deployFundedVesting();
      const addr = await vesting.getAddress();
      await networkHelpers.time.increase(DURATION + 100);

      await vesting.connect(owner).revoke();
      expect(await vesting.revoked()).to.equal(true);
      expect(await ethers.provider.getBalance(addr)).to.equal(DEPOSIT);
      expect(await vesting.vestedAmount()).to.equal(DEPOSIT);

      await vesting.connect(beneficiary).claim();
      expect(await vesting.claimed()).to.equal(DEPOSIT);
      expect(await ethers.provider.getBalance(addr)).to.equal(0n);
    });

    it("revoke after a partial claim only returns the unvested remainder", async function () {
      const { owner, beneficiary, vesting } = await deployFundedVesting();
      const addr = await vesting.getAddress();
      await networkHelpers.time.increase(CLIFF + 1000);

      await vesting.connect(beneficiary).claim();
      const claimedAfterFirst = await vesting.claimed();
      expect(claimedAfterFirst).to.be.greaterThan(0n);

      await networkHelpers.time.increase(60 * 60 * 24 * 30);
      const vestedBeforeRevoke = await vesting.vestedAmount();
      expect(vestedBeforeRevoke).to.be.greaterThan(claimedAfterFirst);

      await vesting.connect(owner).revoke();
      const vestedAfterRevoke = await vesting.vestedAmount();
      expect(vestedAfterRevoke).to.be.greaterThanOrEqual(vestedBeforeRevoke);

      const remaining = await ethers.provider.getBalance(addr);
      expect(remaining).to.equal(vestedAfterRevoke - claimedAfterFirst);

      await networkHelpers.time.increase(60 * 60 * 24 * 30);
      expect(await vesting.vestedAmount()).to.equal(vestedAfterRevoke);

      await vesting.connect(beneficiary).claim();
      expect(await vesting.claimed()).to.equal(vestedAfterRevoke);
      expect(await ethers.provider.getBalance(addr)).to.equal(0n);
    });
  });

  describe("Reentrancy attacks", function () {
    it("beneficiary reentrancy during claim cannot drain extra funds", async function () {
      const { owner, beneficiary, other, vesting } = await deployFundedVesting();
      const addr = await vesting.getAddress();

      const attacker = await ethers.deployContract("BreakerAttacker", []);
      await attacker.waitForDeployment();
      const attackerAddr = await attacker.getAddress();

      // Deploy a fresh vesting where the attacker contract is the beneficiary.
      const target = await ethers.deployContract("Generated", [
        attackerAddr,
        CLIFF,
        DURATION,
      ]);
      await target.waitForDeployment();
      const targetAddr = await target.getAddress();
      await target.connect(owner).deposit({ value: DEPOSIT });

      await networkHelpers.time.increase(CLIFF + 1000);

      const payload = target.interface.encodeFunctionData("claim", []);
      await attacker.configure(targetAddr, payload, 5);

      const balanceBefore = await ethers.provider.getBalance(targetAddr);
      await attacker.connect(other).attack();
      const balanceAfter = await ethers.provider.getBalance(targetAddr);

      expect(balanceAfter).to.be.lessThan(balanceBefore);
      expect(await target.claimed()).to.be.lessThanOrEqual(DEPOSIT);
      expect(await ethers.provider.getBalance(attackerAddr)).to.be.lessThanOrEqual(
        DEPOSIT
      );

      // The attacker must not have extracted more than the vested amount.
      const vested = await target.vestedAmount();
      expect(await ethers.provider.getBalance(attackerAddr)).to.be.lessThanOrEqual(
        vested
      );

      // Original vesting contract is untouched by the attacker.
      expect(await ethers.provider.getBalance(addr)).to.equal(DEPOSIT);
      expect(await vesting.claimed()).to.equal(0n);
      expect(await vesting.beneficiary()).to.equal(beneficiary.address);
    });

    it("reentrant claim after full vesting cannot extract more than the deposit", async function () {
      const [owner, beneficiary, other] = await ethers.getSigners();

      const attacker = await ethers.deployContract("BreakerAttacker", []);
      await attacker.waitForDeployment();
      const attackerAddr = await attacker.getAddress();

      // Attacker contract is the beneficiary of this vesting contract.
      const target = await ethers.deployContract("Generated", [
        attackerAddr,
        CLIFF,
        DURATION,
      ]);
      await target.waitForDeployment();
      const targetAddr = await target.getAddress();
      await target.connect(owner).deposit({ value: DEPOSIT });

      // Fully vested: reentrant claims must fail with "nothing to claim"
      // after the first claim consumes the entire deposit.
      await networkHelpers.time.increase(DURATION + 100);

      const payload = target.interface.encodeFunctionData("claim", []);
      await attacker.configure(targetAddr, payload, 5);

      const balanceBefore = await ethers.provider.getBalance(targetAddr);
      await attacker.connect(other).attack();
      const balanceAfter = await ethers.provider.getBalance(targetAddr);

      expect(balanceAfter).to.be.lessThan(balanceBefore);
      expect(await target.claimed()).to.be.lessThanOrEqual(DEPOSIT);
      expect(await ethers.provider.getBalance(attackerAddr)).to.be.lessThanOrEqual(
        DEPOSIT
      );
      expect(await target.vestedAmount()).to.equal(DEPOSIT);

      // Owner can still revoke; nothing left to send back since fully vested.
      await target.connect(owner).revoke();
      expect(await target.revoked()).to.equal(true);
      expect(await ethers.provider.getBalance(targetAddr)).to.equal(0n);

      // Unrelated account state is unchanged.
      expect(await target.beneficiary()).to.equal(attackerAddr);
      expect(beneficiary.address).to.not.equal(attackerAddr);
    });
  });

  describe("Invariant checks", function () {
    it("unauthorized callers cannot change owner, beneficiary, or contract balance", async function () {
      const { owner, beneficiary, other, vesting } = await deployFundedVesting();
      const addr = await vesting.getAddress();
      const balanceBefore = await ethers.provider.getBalance(addr);

      await expectRevert(
        vesting.connect(other).deposit({ value: ethers.parseEther("1") })
      );
      await expectRevert(vesting.connect(other).claim());
      await expectRevert(vesting.connect(other).revoke());
      await expectRevert(vesting.connect(beneficiary).revoke());

      expect(await vesting.owner()).to.equal(owner.address);
      expect(await vesting.beneficiary()).to.equal(beneficiary.address);
      expect(await ethers.provider.getBalance(addr)).to.equal(balanceBefore);
      expect(await vesting.revoked()).to.equal(false);
    });

    it("claimed amount never exceeds vested amount and contract never overpays", async function () {
      const { beneficiary, vesting } = await deployFundedVesting();
      const addr = await vesting.getAddress();

      await networkHelpers.time.increase(CLIFF + 1000);
      await vesting.connect(beneficiary).claim();
      expect(await vesting.claimed()).to.be.lessThanOrEqual(
        await vesting.vestedAmount()
      );

      await networkHelpers.time.increase(60 * 60 * 24 * 30);
      await vesting.connect(beneficiary).claim();
      expect(await vesting.claimed()).to.be.lessThanOrEqual(
        await vesting.vestedAmount()
      );

      await networkHelpers.time.increase(DURATION);
      await vesting.connect(beneficiary).claim();
      expect(await vesting.claimed()).to.equal(DEPOSIT);
      expect(await ethers.provider.getBalance(addr)).to.equal(0n);
    });
  });
});
