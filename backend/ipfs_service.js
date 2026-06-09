const axios = require('axios');

// ==========================================
// 1. Pinata (IPFS) 환경 설정
//    실제 상용화 시 키값은 반드시 .env로 분리
// ==========================================
const PINATA_API_KEY = "YOUR_PINATA_API_KEY";
const PINATA_SECRET_KEY = "YOUR_PINATA_SECRET_KEY";

// 미리 IPFS에 올려둔 '사용 완료(흑백/스탬프)' 굿즈 이미지 주소
const USED_TICKET_IMAGE_URI = "ipfs://QmYourBlackAndWhiteImageHash";

const PINATA_GATEWAY = "https://gateway.pinata.cloud/ipfs/";
const PINATA_PIN_URL = "https://api.pinata.cloud/pinning/pinJSONToIPFS";

// ==========================================
// 2. 디지털 굿즈화 (메타데이터 변환)
//    입장 승인 시 호출 -> 이미지를 흑백으로 바꿔 IPFS에 재등록
// ==========================================
/**
 * @param {number|string} tokenId          티켓 번호
 * @param {string}        originalTokenURI 기존 메타데이터 URI (ipfs://...)
 * @returns {Promise<string>} 새 메타데이터 URI (ipfs://...)
 */
async function transformTicketToGoods(tokenId, originalTokenURI) {
  try {
    console.log(`[티켓 ${tokenId}] 메타데이터 분석 중: ${originalTokenURI}`);

    // 1. 기존 메타데이터(JSON) 다운로드
    const hash = originalTokenURI.replace("ipfs://", "");
    const response = await axios.get(`${PINATA_GATEWAY}${hash}`);

    // 응답이 JSON 객체인지 방어 (게이트웨이가 문자열 줄 수도 있음)
    let metadata = typeof response.data === "string"
      ? JSON.parse(response.data)
      : response.data;

    // 2. 메타데이터 덮어쓰기 (컬러 -> 흑백 굿즈)
    metadata.image = USED_TICKET_IMAGE_URI;
    metadata.description = "이 티켓은 게이트를 통과하여 '참석 증명용 디지털 굿즈'로 영구 변환되었습니다.";

    // attributes 필드가 없을 경우 방어 (없으면 빈 배열 생성)
    if (!Array.isArray(metadata.attributes)) {
      metadata.attributes = [];
    }
    metadata.attributes.push({ trait_type: "Status", value: "Used (Digital Goods)" });
    metadata.attributes.push({ trait_type: "Attended", value: new Date().toISOString().split("T")[0] });

    // 3. 수정된 메타데이터를 IPFS에 재업로드
    const pinResponse = await axios.post(PINATA_PIN_URL, metadata, {
      headers: {
        'pinata_api_key': PINATA_API_KEY,
        'pinata_secret_api_key': PINATA_SECRET_KEY
      }
    });

    const newTokenURI = `ipfs://${pinResponse.data.IpfsHash}`;
    console.log(`[티켓 ${tokenId}] 굿즈화 완료. 새 주소: ${newTokenURI}`);
    return newTokenURI;
  } catch (error) {
    console.error("IPFS 굿즈 변환 오류:", error.message);
    throw error;
  }
}

module.exports = { transformTicketToGoods };
