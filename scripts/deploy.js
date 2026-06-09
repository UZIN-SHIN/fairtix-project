// 배포 스크립트: npx hardhat run deploy.js --network privateNet
const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("배포 계정:", deployer.address);
  console.log("계정 잔액:", ethers.utils.formatEther(await deployer.getBalance()), "ETH");

  const MAX_SUPPLY = 100; // 콘서트 총 티켓 수
  const BASE_URI = "ipfs://QmColorTicketImageHash"; // 컬러 티켓 메타데이터 (미리 IPFS 업로드)

  const FairTix = await ethers.getContractFactory("FairTix");
  const fairTix = await FairTix.deploy(MAX_SUPPLY, BASE_URI);
  await fairTix.deployed();

  console.log("==========================================");
  console.log("FairTix 배포 완료!");
  console.log("컨트랙트 주소:", fairTix.address);
  console.log("==========================================");
  console.log("다음 단계:");
  console.log("1. UserApp.html, server.js의 CONTRACT_ADDRESS를 위 주소로 교체");
  console.log("2. server.js의 SERVER_PRIVATE_KEY를 게이트 서버 지갑 키로 설정");
  console.log("3. setGateServer(서버주소) 호출로 게이트 서버 등록");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
