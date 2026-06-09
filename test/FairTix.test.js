const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("FairTix (공정 티켓팅 스마트 컨트랙트)", function () {
  let fairTix;
  let owner, seller, buyer, hacker, gateServer;

  const ORIGINAL_PRICE = ethers.utils.parseEther("0.11");    // 정가
  const MAX_RESALE_PRICE = ethers.utils.parseEther("0.121"); // 정가 +10%
  const OVER_PRICE = ethers.utils.parseEther("0.15");        // 폭리
  const MAX_SUPPLY = 100;
  const BASE_URI = "ipfs://QmColorTicketImageHash";
  const USED_URI = "ipfs://QmBlackAndWhiteGoodsHash";

  beforeEach(async function () {
    [owner, seller, buyer, hacker, gateServer] = await ethers.getSigners();
    const FairTix = await ethers.getContractFactory("FairTix");
    fairTix = await FairTix.deploy(MAX_SUPPLY, BASE_URI);
    await fairTix.deployed();
    // 게이트 서버 지정 (입장 처리 권한)
    await fairTix.connect(owner).setGateServer(gateServer.address);
  });

  // ============================================================
  describe("1. 예매 및 발행 (Minting)", function () {
    it("정가를 지불하면 NFT 티켓이 발행되고 TicketMinted 이벤트가 발생한다.", async function () {
      await expect(
        fairTix.connect(seller).mintTicket(seller.address, { value: ORIGINAL_PRICE })
      ).to.emit(fairTix, "TicketMinted").withArgs(0, seller.address);

      expect(await fairTix.ownerOf(0)).to.equal(seller.address);
    });

    it("발행된 티켓은 기본(컬러) URI를 가진다.", async function () {
      await fairTix.connect(seller).mintTicket(seller.address, { value: ORIGINAL_PRICE });
      expect(await fairTix.tokenURI(0)).to.equal(BASE_URI);
    });

    it("[엣지] 정가와 다른 금액을 지불하면 IncorrectPayment 에러로 차단된다.", async function () {
      await expect(
        fairTix.connect(seller).mintTicket(seller.address, { value: ethers.utils.parseEther("0.10") })
      ).to.be.revertedWithCustomError(fairTix, "IncorrectPayment");
    });

    it("[엣지] 총 발행량(MAX_SUPPLY)을 초과하면 SoldOut 에러로 차단된다.", async function () {
      const SmallFairTix = await ethers.getContractFactory("FairTix");
      const small = await SmallFairTix.deploy(1, BASE_URI); // 딱 1장만 발행 가능
      await small.deployed();

      await small.connect(buyer).mintTicket(buyer.address, { value: ORIGINAL_PRICE });
      await expect(
        small.connect(hacker).mintTicket(hacker.address, { value: ORIGINAL_PRICE })
      ).to.be.revertedWithCustomError(small, "SoldOut");
    });
  });

  // ============================================================
  describe("2. 폭리 차단 룰 (Price Cap)", function () {
    beforeEach(async function () {
      await fairTix.connect(seller).mintTicket(seller.address, { value: ORIGINAL_PRICE });
    });

    it("정가의 110% 이하로 양도 등록 시 정상 등록되고 TicketListed 이벤트가 발생한다.", async function () {
      await expect(
        fairTix.connect(seller).listForSale(0, MAX_RESALE_PRICE)
      ).to.emit(fairTix, "TicketListed").withArgs(0, MAX_RESALE_PRICE);

      const ticket = await fairTix.tickets(0);
      expect(ticket.isForSale).to.be.true;
    });

    it("🚨 [엣지] 110%를 초과하는 폭리로 등록 시 ExceedsMaxPrice 에러로 원천 차단된다.", async function () {
      await expect(
        fairTix.connect(seller).listForSale(0, OVER_PRICE)
      ).to.be.revertedWithCustomError(fairTix, "ExceedsMaxPrice");
    });

    it("[엣지] 소유자가 아닌 사람이 양도 등록을 시도하면 NotOwner 에러로 차단된다.", async function () {
      await expect(
        fairTix.connect(hacker).listForSale(0, MAX_RESALE_PRICE)
      ).to.be.revertedWithCustomError(fairTix, "NotOwner");
    });

    it("양도 등록을 취소하면 ResaleCancelled 이벤트가 발생하고 판매 상태가 해제된다.", async function () {
      await fairTix.connect(seller).listForSale(0, MAX_RESALE_PRICE);
      await expect(
        fairTix.connect(seller).cancelResale(0)
      ).to.emit(fairTix, "ResaleCancelled").withArgs(0);

      const ticket = await fairTix.tickets(0);
      expect(ticket.isForSale).to.be.false;
    });
  });

  // ============================================================
  describe("3. 차익 자동 징수 (Paymaster 재원)", function () {
    beforeEach(async function () {
      await fairTix.connect(seller).mintTicket(seller.address, { value: ORIGINAL_PRICE });
      await fairTix.connect(seller).listForSale(0, MAX_RESALE_PRICE);
    });

    it("양도 완료 시 원판매자는 정가만, 차익(10%)은 주최측(Owner)에게 자동 징수된다.", async function () {
      const ownerBefore = await ethers.provider.getBalance(owner.address);
      const sellerBefore = await ethers.provider.getBalance(seller.address);

      await fairTix.connect(buyer).buyResaleTicket(0, { value: MAX_RESALE_PRICE });

      const ownerAfter = await ethers.provider.getBalance(owner.address);
      const sellerAfter = await ethers.provider.getBalance(seller.address);

      const profit = MAX_RESALE_PRICE.sub(ORIGINAL_PRICE);

      // 주최측: 차익만큼 증가 (owner는 트랜잭션 안 보냈으므로 가스비 영향 없음)
      expect(ownerAfter.sub(ownerBefore)).to.equal(profit);
      // 판매자: 정가만큼 증가 (seller도 이 거래의 가스를 안 냄 → buyer가 냄)
      expect(sellerAfter.sub(sellerBefore)).to.equal(ORIGINAL_PRICE);
      // 소유권 이전 확인
      expect(await fairTix.ownerOf(0)).to.equal(buyer.address);
    });

    it("양도 완료 시 TicketSold 이벤트가 차익 정보와 함께 발생한다.", async function () {
      const profit = MAX_RESALE_PRICE.sub(ORIGINAL_PRICE);
      await expect(
        fairTix.connect(buyer).buyResaleTicket(0, { value: MAX_RESALE_PRICE })
      ).to.emit(fairTix, "TicketSold").withArgs(0, seller.address, buyer.address, profit);
    });

    it("[엣지] 매물로 등록되지 않은 티켓 구매 시 NotForSale 에러로 차단된다.", async function () {
      await fairTix.connect(buyer).mintTicket(buyer.address, { value: ORIGINAL_PRICE }); // tokenId 1, 미등록
      await expect(
        fairTix.connect(hacker).buyResaleTicket(1, { value: ORIGINAL_PRICE })
      ).to.be.revertedWithCustomError(fairTix, "NotForSale");
    });

    it("[엣지] 등록가와 다른 금액으로 구매 시 IncorrectPayment 에러로 차단된다.", async function () {
      await expect(
        fairTix.connect(buyer).buyResaleTicket(0, { value: ORIGINAL_PRICE })
      ).to.be.revertedWithCustomError(fairTix, "IncorrectPayment");
    });
  });

  // ============================================================
  describe("4. 입장 처리 권한 (Gate Server Only)", function () {
    beforeEach(async function () {
      await fairTix.connect(seller).mintTicket(seller.address, { value: ORIGINAL_PRICE });
    });

    it("게이트 서버가 입장 처리하면 isUsed가 true가 되고 TicketUsed 이벤트가 발생한다.", async function () {
      await expect(
        fairTix.connect(gateServer).useTicket(0)
      ).to.emit(fairTix, "TicketUsed").withArgs(0, seller.address);

      const ticket = await fairTix.tickets(0);
      expect(ticket.isUsed).to.be.true;
    });

    it("🚨 [엣지] 권한 없는 일반 사용자가 입장 처리를 시도하면 NotAuthorized 에러로 차단된다.", async function () {
      await expect(
        fairTix.connect(hacker).useTicket(0)
      ).to.be.revertedWithCustomError(fairTix, "NotAuthorized");
    });

    it("[엣지] 이미 사용된 티켓을 다시 입장 처리하면 TicketAlreadyUsed 에러로 차단된다.", async function () {
      await fairTix.connect(gateServer).useTicket(0);
      await expect(
        fairTix.connect(gateServer).useTicket(0)
      ).to.be.revertedWithCustomError(fairTix, "TicketAlreadyUsed");
    });
  });

  // ============================================================
  describe("5. 디지털 굿즈화 및 Soulbound", function () {
    beforeEach(async function () {
      await fairTix.connect(seller).mintTicket(seller.address, { value: ORIGINAL_PRICE });
    });

    it("입장 완료된 티켓을 굿즈화하면 URI가 흑백 이미지로 바뀌고 TicketEvolved 이벤트가 발생한다.", async function () {
      await fairTix.connect(gateServer).useTicket(0);
      await expect(
        fairTix.connect(gateServer).evolveToGoods(0, USED_URI)
      ).to.emit(fairTix, "TicketEvolved").withArgs(0, USED_URI);

      expect(await fairTix.tokenURI(0)).to.equal(USED_URI);
    });

    it("🚨 [엣지] 사용 완료된 티켓은 재판매·전송이 원천 차단(Soulbound)된다.", async function () {
      await fairTix.connect(gateServer).useTicket(0);
      await expect(
        fairTix.connect(seller).transferFrom(seller.address, hacker.address, 0)
      ).to.be.revertedWithCustomError(fairTix, "TicketAlreadyUsed");
    });

    it("[엣지] 사용되지 않은 티켓을 굿즈화하려 하면 차단된다.", async function () {
      await expect(
        fairTix.connect(gateServer).evolveToGoods(0, USED_URI)
      ).to.be.revertedWithCustomError(fairTix, "TicketAlreadyUsed");
    });
  });

  // ============================================================
  describe("6. 조회 헬퍼", function () {
    it("totalMinted와 remainingSupply가 정확히 계산된다.", async function () {
      expect(await fairTix.totalMinted()).to.equal(0);
      expect(await fairTix.remainingSupply()).to.equal(MAX_SUPPLY);

      await fairTix.connect(seller).mintTicket(seller.address, { value: ORIGINAL_PRICE });

      expect(await fairTix.totalMinted()).to.equal(1);
      expect(await fairTix.remainingSupply()).to.equal(MAX_SUPPLY - 1);
    });
  });
});
