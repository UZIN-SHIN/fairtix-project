require("@nomiclabs/hardhat-ethers");
require("hardhat-gas-reporter");
require("@nomicfoundation/hardhat-chai-matchers");

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.19",
    settings: {
      optimizer: { enabled: true, runs: 200 } // 가스 최적화 (배포 비용 절감)
    }
  },
  networks: {
    // HW3에서 구축한 Geth 사설망 (ChainID 1004)
    privateNet: {
      url: "http://127.0.0.1:8545",
      chainId: 1004,
      accounts: ["0xb580ae36d9370dc96172a99d06b374b76b8b2d03c7f3be6b3766fe2d86364b7d"]
    },
    // 로컬 테스트용 hardhat 내장 네트워크
    hardhat: {}
  },
  // 가스 리포트 (테스트 실행 시 함수별 가스 사용량 출력 → 발표 어필용)
  gasReporter: {
    enabled: true,
    currency: "USD",
    showTimeSpent: true
  }
};
