const { ethers } = require("hardhat");
async function main() {
  const [deployer] = await ethers.getSigners();
  const addr = "0xF3E76B1172093231B075ad4B27987acc82A5c1e1";
  const FairTix = await ethers.getContractFactory("FairTix");
  const c = FairTix.attach(addr);
  // 배포자(계정0)를 게이트 서버로 등록
  const tx = await c.setGateServer(deployer.address);
  await tx.wait();
  console.log("게이트 서버 등록 완료:", deployer.address);
}
main().catch(e => { console.error(e); process.exitCode = 1; });
