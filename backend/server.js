const express = require('express');
const { ethers } = require('ethers');
const cors = require('cors');
const { transformTicketToGoods } = require('./ipfs_service');

const app = express();
app.use(express.json());
app.use(cors());

// ==========================================
// 1. 환경 설정
//    실제 상용화 시 키값은 반드시 .env로 분리
// ==========================================
const RPC_URL = "http://127.0.0.1:8545";                         // Geth 사설망 (ChainID 1004)
const SERVER_PRIVATE_KEY = "0xb580ae36d9370dc96172a99d06b374b76b8b2d03c7f3be6b3766fe2d86364b7d";     // 게이트 서버 지갑 키 (컨트랙트의 gateServer와 동일해야 함)
const CONTRACT_ADDRESS = "0x5ecC8732017efB2f7Fa594953A1c24D753EC76F7";     // 배포된 FairTix 주소

// 컨트랙트와 통신하기 위한 최소 ABI (필요한 함수/이벤트만)
const CONTRACT_ABI = [
  "function useTicket(uint256 tokenId) external",
  "function evolveToGoods(uint256 tokenId, string newURI) external",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function tokenURI(uint256 tokenId) view returns (string)",
  "function tickets(uint256) view returns (uint128 price, bool isUsed, bool isForSale)"
];

const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
const serverWallet = new ethers.Wallet(SERVER_PRIVATE_KEY, provider);
const contract = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, serverWallet);

const QR_VALIDITY_PERIOD = 5 * 60 * 1000; // QR 유효기간 5분

// ==========================================
// 2. 동적 QR 생성 API (팬용)
//    서버 지갑이 [티켓ID + 사용자주소 + 시간]에 서명 -> 위조 불가 QR
// ==========================================
app.post('/api/generate-qr', async (req, res) => {
  try {
    const { tokenId, userAddress } = req.body;
    if (tokenId === undefined || !userAddress) {
      return res.status(400).json({ error: "티켓 ID와 지갑 주소가 필요합니다." });
    }

    const timestamp = Date.now();

    // [티켓ID, 사용자주소, 타임스탬프]를 해시
    const messageHash = ethers.utils.solidityKeccak256(
      ["uint256", "address", "uint256"],
      [tokenId, userAddress, timestamp]
    );

    // 서버 개인키로 서명
    const signature = await serverWallet.signMessage(ethers.utils.arrayify(messageHash));

    res.json({
      success: true,
      qrData: { tokenId, userAddress, timestamp, signature }
    });
  } catch (error) {
    console.error("QR 생성 오류:", error);
    res.status(500).json({ error: "QR 생성 중 오류가 발생했습니다." });
  }
});

// ==========================================
// 3. 게이트 스캐너 검증 API (가드용)
//    4단계 검증: 시간 -> 서명 -> 소유권 -> 중복(온체인)
//    통과 시 useTicket() 트랜잭션을 서버가 대납 호출
// ==========================================
app.post('/api/verify-qr', async (req, res) => {
  try {
    const { tokenId, userAddress, timestamp, signature } = req.body.qrData;

    // [검증 1] 시간 초과 (캡처본 방어)
    if (Date.now() - timestamp > QR_VALIDITY_PERIOD) {
      return res.status(403).json({ success: false, message: "입장 거부: QR 유효시간(5분) 만료" });
    }

    // [검증 2] 서명 위조 검사 (서버가 만든 진짜 QR인지)
    const messageHash = ethers.utils.solidityKeccak256(
      ["uint256", "address", "uint256"],
      [tokenId, userAddress, timestamp]
    );
    const recovered = ethers.utils.verifyMessage(ethers.utils.arrayify(messageHash), signature);
    if (recovered.toLowerCase() !== serverWallet.address.toLowerCase()) {
      return res.status(403).json({ success: false, message: "입장 거부: 위조된 QR 서명" });
    }

    // [검증 3] 온체인 소유권 확인 (타인 티켓 방어)
    const onChainOwner = await contract.ownerOf(tokenId);
    if (onChainOwner.toLowerCase() !== userAddress.toLowerCase()) {
      return res.status(403).json({ success: false, message: "입장 거부: 티켓 소유자 불일치" });
    }

    // [검증 4] 온체인 중복 사용 확인
    const ticket = await contract.tickets(tokenId);
    if (ticket.isUsed) {
      return res.status(403).json({ success: false, message: "입장 거부: 이미 사용된 티켓" });
    }

    // [상태 변경] 입장 처리 트랜잭션 (서버가 가스비 대납)
    const useTx = await contract.useTicket(tokenId);
    await useTx.wait();

    // [굿즈화] 입장 성공 -> IPFS 이미지 흑백 변환 후 컨트랙트 URI 갱신
    let evolved = false;
    try {
      const originalURI = await contract.tokenURI(tokenId);
      const newURI = await transformTicketToGoods(tokenId, originalURI);
      const evolveTx = await contract.evolveToGoods(tokenId, newURI);
      await evolveTx.wait();
      evolved = true;
    } catch (ipfsErr) {
      // IPFS 실패해도 입장 자체는 성공 처리 (굿즈화는 부가 기능)
      console.warn("굿즈화(IPFS) 실패, 입장은 정상 처리됨:", ipfsErr.message);
    }

    res.json({
      success: true,
      message: evolved
        ? "입장 통과 및 디지털 굿즈화 완료"
        : "입장 통과 (굿즈화는 보류)",
      txHash: useTx.hash
    });
  } catch (error) {
    console.error("QR 검증 오류:", error);
    res.status(500).json({ error: "QR 검증 중 서버 오류가 발생했습니다." });
  }
});

const PORT = 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`FairTix 백엔드 서버 실행 중: 포트 ${PORT}`);
  console.log(`게이트 서버 지갑: ${serverWallet.address}`);
});
