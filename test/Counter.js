import { expect } from "chai";
import { network } from "hardhat";

describe("Counter", function () {
  it("increments the count", async function () {
    const { ethers } = await network.getOrCreate();
    const counter = await ethers.deployContract("Counter");

    await counter.increment();

    expect(await counter.count()).to.equal(1n);
  });
});
