const { ethers } = require("hardhat");
async function main() {
  const [deployer] = await ethers.getSigners();
  const c = await ethers.getContractAt("FairTix", "0x5ecC8732017efB2f7Fa594953A1c24D753EC76F7");
  const tx = await c.setGateServer(deployer.address);
  await tx.wait();
  console.log("게이트 서버 등록 완료:", deployer.address);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
