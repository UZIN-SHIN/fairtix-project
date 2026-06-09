# 🎫 FairTix — 블록체인 기반 공정 콘서트 티켓팅

> **"팬은 보호하고, 암표상은 차단한다."**
> 양도 자유와 암표 차단의 균형점을 스마트 컨트랙트로 강제하는 NFT 티켓팅 시스템

---

## 1. 프로젝트 개요

한국의 콘서트 암표 시장은 연간 수천억 원 규모로 추정되며, 정가 11만 원 티켓이 100만 원 이상에 거래되는 사례가 빈번하다. FairTix는 이 문제를 **스마트 컨트랙트의 불변성**으로 해결한다. 운영자조차 규칙을 변경할 수 없는 구조로, 양도는 허용하되 폭리는 코드 차원에서 원천 차단한다.

## 2. 핵심 메커니즘 (4대 코어 룰)

| 기능 | 설명 |
|------|------|
| **폭리 차단 (Price Cap)** | 양도가를 정가의 110% 이내로 스마트 컨트랙트가 강제 제한 |
| **차익 자동 징수 (Paymaster)** | 양도 차익은 주최측 금고로 자동 귀속 → 가스비 대납 재원으로 활용 |
| **본인 인증 입장** | ECDSA 서명 기반 동적 QR(5분 유효) + 온체인 소유권 검증 |
| **디지털 굿즈화 (Soulbound)** | 입장 즉시 재사용·재판매 영구 차단, NFT가 참석 증명서로 진화 |

## 3. 기술 스택

- **스마트 컨트랙트**: Solidity 0.8.19, OpenZeppelin (ERC721URIStorage, ReentrancyGuard, Ownable)
- **개발 환경**: Hardhat, hardhat-gas-reporter
- **블록체인**: Geth 사설망 (ChainID 1004, PoW)
- **백엔드**: Node.js, Express, ethers.js (ECDSA 서명/검증, 가스비 대납 Relayer)
- **분산 저장**: IPFS (Pinata) — NFT 메타데이터 동적 변환
- **프론트엔드**: HTML + web3.js (PWA 지향 모바일 우선 설계)

## 4. 아키텍처 및 데이터 흐름

```
[ UserApp (팬) ]          [ ScannerApp (가드) ]
       |                          |
       |  web3.js                 |  fetch
       v                          v
[ 스마트 컨트랙트 FairTix.sol ] <--> [ 백엔드 server.js ]
       |                          |  (ECDSA 서명 / useTicket 대납)
       v                          v
[ Geth 사설망 (1004) ]      [ IPFS (굿즈화) ]
```

**[양도 흐름]** 팬이 13만 원 양도 시도 → 컨트랙트가 `ExceedsMaxPrice`로 차단 → 12만 원 재시도 → 통과 → 매물 등록 → 구매 시 정가는 판매자, 차익은 주최측 자동 분배

**[입장 흐름]** 팬이 QR 생성(서버 서명) → 가드 스캔 → 4단계 검증(시간/서명/소유권/중복) → `useTicket` 대납 호출 → `isUsed=true` 박제 → IPFS 흑백 굿즈화

## 5. 가스비 최적화 기법

- **Custom Error**: `require` 문자열 대신 4바이트 에러 코드 사용
- **Storage Packing**: `uint128 price` + `bool` 2개를 단일 256bit 슬롯에 패킹
- **Optimizer**: solc optimizer (runs: 200) 적용

## 6. 보안 설계

- **ReentrancyGuard + CEI 패턴**: 차익 분배 시 재진입 공격 방지
- **권한 분리**: `useTicket`은 `gateServer`만 호출 가능
- **동적 QR**: 5분 만료 + ECDSA 서명으로 캡처본/위조 차단
- **Soulbound**: `_beforeTokenTransfer` 오버라이드로 사용된 티켓 전송 차단

## 7. 파일 구조

```
fairtix/
├── FairTix.sol          # 스마트 컨트랙트 (코어)
├── FairTix.test.js      # 자동 테스트 + 가스 리포트
├── server.js            # 백엔드 (QR 서명/검증, 가스비 대납)
├── ipfs_service.js      # IPFS 굿즈화 모듈
├── UserApp.html         # 팬용 화면 (예매/양도/QR)
├── ScannerApp.html      # 가드용 화면 (QR 스캔/입장)
├── deploy.js            # 배포 스크립트
├── hardhat.config.js    # 컴파일/네트워크/가스 설정
└── README.md
```

## 8. 실행 방법

```bash
# 0. 의존성 설치 (OpenZeppelin은 반드시 v4!)
npm install --save-dev hardhat @nomiclabs/hardhat-ethers @nomiclabs/hardhat-waffle \
  ethereum-waffle chai ethers@5 hardhat-gas-reporter
npm install @openzeppelin/contracts@4.9.6
npm install express cors axios   # 백엔드용

# 1. 컴파일 & 테스트 (가스 리포트 자동 출력)
npx hardhat compile
npx hardhat test

# 2. Geth 사설망 실행 (별도 터미널, HW3 환경)
geth --datadir ./data --networkid 1004 --http --http.corsdomain "*" \
  --http.api "eth,net,web3,personal,miner" --allow-insecure-unlock console

# 3. 컨트랙트 배포
npx hardhat run deploy.js --network privateNet
#   → 출력된 컨트랙트 주소를 UserApp.html / server.js에 입력

# 4. 백엔드 서버 실행
node server.js

# 5. 프론트엔드 실행 (브라우저에서 열기)
#   UserApp.html (팬), ScannerApp.html (가드)
```

## 9. 시연 시나리오

1. 정가 예매 → NFT 발행
2. 폭리 양도 시도(0.15 ETH) → **컨트랙트 차단**
3. 정가 양도(0.121 ETH) → 통과 → 구매 시 차익 자동 분배
4. 위조 QR 입장 시도 → **서명 검증 실패로 거부**
5. 정상 입장 → `isUsed` 박제 → 참석 증명 NFT로 진화

## 10. 한계 및 향후 확장

- 현재 PoC는 Geth 사설망 기준. 상용화 시 L2(Polygon/Arbitrum)로 가스비 절감
- 본인 인증을 ZK(영지식) 증명으로 고도화하여 개인정보 노출 최소화 가능
- 지갑 분실 대비 소셜 복구(Social Recovery) 도입 가능
