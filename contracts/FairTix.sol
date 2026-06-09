// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

// OpenZeppelin v4.9.x 기준 (반드시 v4로 설치: npm install @openzeppelin/contracts@4.9.6)
import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title FairTix
 * @notice 블록체인 기반 공정 콘서트 티켓팅 컨트랙트
 *         정가 양도(+10%) · 차익 자동 징수 · 입장 후 Soulbound · 디지털 굿즈화
 */
contract FairTix is ERC721URIStorage, ReentrancyGuard, Ownable {

    // ==========================================
    // 1. Custom Errors (가스비 최적화)
    //    require 문자열 대신 에러 코드로 가스 절감
    // ==========================================
    error ExceedsMaxPrice();   // 양도가가 정가의 110% 초과
    error TicketAlreadyUsed();  // 이미 입장 완료된 티켓
    error NotOwner();           // 소유자가 아님
    error NotForSale();         // 양도 매물로 등록되지 않음
    error IncorrectPayment();   // 지불 금액 불일치
    error SoldOut();            // 콘서트 매진
    error NotAuthorized();      // 입장 처리 권한 없음 (게이트 서버 전용)

    // ==========================================
    // 2. Storage Packing (가스비 최적화)
    //    한 슬롯(256bit)에 데이터를 압축해 저장 수수료 절감
    // ==========================================
    struct Ticket {
        uint128 price;     // 현재 가격 (128bit로 충분)
        bool isUsed;       // 입장(사용) 완료 여부
        bool isForSale;    // 양도 매물 등록 여부
        // 128 + 8 + 8 = 144bit → 1 슬롯에 패킹
    }

    // ==========================================
    // 3. 비즈니스 룰 상수
    // ==========================================
    uint256 public constant ORIGINAL_PRICE = 0.11 ether;   // 정가 (사설망 테스트 단위)
    uint256 public constant MAX_RESALE_PRICE = 0.121 ether; // 양도 상한 (정가 +10%)
    uint256 public immutable MAX_SUPPLY;                    // 콘서트 총 발행 매수

    uint256 private _nextTokenId;

    // 입장 처리(useTicket)를 호출할 수 있는 게이트 서버 주소
    address public gateServer;

    mapping(uint256 => Ticket) public tickets;

    // ==========================================
    // 4. Events (프론트엔드가 거래 상태를 추적)
    // ==========================================
    event TicketMinted(uint256 indexed tokenId, address indexed buyer);
    event TicketListed(uint256 indexed tokenId, uint128 price);
    event TicketSold(uint256 indexed tokenId, address indexed seller, address indexed buyer, uint256 profit);
    event TicketUsed(uint256 indexed tokenId, address indexed attendee);
    event TicketEvolved(uint256 indexed tokenId, string newURI);
    event ResaleCancelled(uint256 indexed tokenId);

    /**
     * @param maxSupply 발행할 총 티켓 수
     * @param baseURI   발행 시 부여할 기본 메타데이터 URI (컬러 티켓 이미지)
     */
    constructor(uint256 maxSupply, string memory baseURI)
        ERC721("FairTix", "FTX")
    {
        MAX_SUPPLY = maxSupply;
        _baseTicketURI = baseURI;
        gateServer = msg.sender; // 배포자를 초기 게이트 서버로 설정
    }

    string private _baseTicketURI;

    // ==========================================
    // 5. 게이트 서버 지정 (입장 처리 권한 관리)
    // ==========================================
    function setGateServer(address server) external onlyOwner {
        gateServer = server;
    }

    // ==========================================
    // 6. 티켓 예매 (Minting)
    // ==========================================
    function mintTicket(address to) external payable nonReentrant {
        if (msg.value != ORIGINAL_PRICE) revert IncorrectPayment();
        if (_nextTokenId >= MAX_SUPPLY) revert SoldOut();

        uint256 tokenId = _nextTokenId++;
        _safeMint(to, tokenId);
        _setTokenURI(tokenId, _baseTicketURI);

        tickets[tokenId] = Ticket({
            price: uint128(ORIGINAL_PRICE),
            isUsed: false,
            isForSale: false
        });

        emit TicketMinted(tokenId, to);
    }

    // ==========================================
    // 7. 양도 매물 등록 (폭리 원천 차단)
    // ==========================================
    function listForSale(uint256 tokenId, uint128 salePrice) external {
        if (ownerOf(tokenId) != msg.sender) revert NotOwner();
        if (tickets[tokenId].isUsed) revert TicketAlreadyUsed();
        if (salePrice > MAX_RESALE_PRICE) revert ExceedsMaxPrice();

        tickets[tokenId].isForSale = true;
        tickets[tokenId].price = salePrice;

        emit TicketListed(tokenId, salePrice);
    }

    // ==========================================
    // 8. 양도 등록 취소
    // ==========================================
    function cancelResale(uint256 tokenId) external {
        if (ownerOf(tokenId) != msg.sender) revert NotOwner();
        tickets[tokenId].isForSale = false;
        tickets[tokenId].price = uint128(ORIGINAL_PRICE);
        emit ResaleCancelled(tokenId);
    }

    // ==========================================
    // 9. 양도 티켓 구매 + 차익 자동 징수 (Paymaster 재원)
    //    CEI 패턴: 상태 변경 → 외부 송금 순서로 재진입 공격 방지
    // ==========================================
    function buyResaleTicket(uint256 tokenId) external payable nonReentrant {
        Ticket memory ticket = tickets[tokenId];
        if (!ticket.isForSale) revert NotForSale();
        if (ticket.isUsed) revert TicketAlreadyUsed();
        if (msg.value != ticket.price) revert IncorrectPayment();

        address seller = ownerOf(tokenId);

        // (Effects) 상태 먼저 변경
        tickets[tokenId].isForSale = false;
        tickets[tokenId].price = uint128(ORIGINAL_PRICE);

        // 소유권 이전
        _transfer(seller, msg.sender, tokenId);

        // (Interactions) 외부 송금
        uint256 profit = msg.value - ORIGINAL_PRICE;

        // 1) 원판매자에게 정가만 지급
        (bool okSeller, ) = payable(seller).call{value: ORIGINAL_PRICE}("");
        require(okSeller, "Seller transfer failed");

        // 2) 차익(최대 10%)은 주최측 금고로 → 가스비 대납 재원
        if (profit > 0) {
            (bool okOwner, ) = payable(owner()).call{value: profit}("");
            require(okOwner, "Fee transfer failed");
        }

        emit TicketSold(tokenId, seller, msg.sender, profit);
    }

    // ==========================================
    // 10. 입장 처리 (게이트 서버 전용)
    //     서버가 ECDSA 서명 검증 후 호출 → 가스비 대납
    // ==========================================
    function useTicket(uint256 tokenId) external {
        if (msg.sender != gateServer && msg.sender != owner()) revert NotAuthorized();
        if (tickets[tokenId].isUsed) revert TicketAlreadyUsed();

        tickets[tokenId].isUsed = true;
        tickets[tokenId].isForSale = false;

        emit TicketUsed(tokenId, ownerOf(tokenId));
    }

    // ==========================================
    // 11. 디지털 굿즈화 (IPFS 새 URI 반영)
    //     입장 후 흑백/스탬프 이미지로 메타데이터 갱신
    // ==========================================
    function evolveToGoods(uint256 tokenId, string calldata newURI) external {
        if (msg.sender != gateServer && msg.sender != owner()) revert NotAuthorized();
        if (!tickets[tokenId].isUsed) revert TicketAlreadyUsed(); // 사용된 티켓만 진화 가능

        _setTokenURI(tokenId, newURI);
        emit TicketEvolved(tokenId, newURI);
    }

    // ==========================================
    // 12. Soulbound (입장 후 양도/전송 차단)
    //     OZ v4: _beforeTokenTransfer 오버라이드
    // ==========================================
    function _beforeTokenTransfer(
        address from,
        address to,
        uint256 tokenId,
        uint256 batchSize
    ) internal override {
        super._beforeTokenTransfer(from, to, tokenId, batchSize);
        // 발행(from=0) 외의 전송 시, 사용된 티켓이면 차단
        if (from != address(0) && tickets[tokenId].isUsed) {
            revert TicketAlreadyUsed();
        }
    }

    // ==========================================
    // 13. 조회용 헬퍼
    // ==========================================
    function totalMinted() external view returns (uint256) {
        return _nextTokenId;
    }

    function remainingSupply() external view returns (uint256) {
        return MAX_SUPPLY - _nextTokenId;
    }

    // ERC721URIStorage 충돌 해결을 위한 오버라이드
    function tokenURI(uint256 tokenId)
        public
        view
        override(ERC721URIStorage)
        returns (string memory)
    {
        return super.tokenURI(tokenId);
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721URIStorage)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}
