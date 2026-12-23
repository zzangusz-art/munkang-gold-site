'use strict';
// 판매 모드 — gold(금 시세 온라인몰 전체) / jewelry(14K·18K 주얼리몰)
// 상품·배너 데이터는 지우지 않고 화면에서만 거른다. 관리자 > 쇼핑몰 설정 '판매 모드'로 즉시 전환(2026-10-19).
const settings = require('./settings');

const isJewelry = () => settings.cfg('shop_mode') === 'jewelry';
// 금 몰 모드에서 판매하지 않는 분류(쉼표 구분) — 2026-11-19: 순금·골드바·실버바 판매 중지
const hiddenCats = () => new Set(String(settings.cfg('hidden_categories') || '').split(',').map((x) => x.trim()).filter(Boolean));
const isHiddenCat = (k) => hiddenCats().has(k);
// 링크(href)의 category가 숨김 분류인지
const hrefHidden = (href) => { const m = /category=([a-z]+)/.exec(String(href || '')); return !!(m && isHiddenCat(m[1])); };
// 판매 상품을 제한 중인가(주얼리몰 모드이거나 숨김 분류가 있을 때)
const restricted = () => isJewelry() || hiddenCats().size > 0;

// 실제로 보이는 분류(2026-12-21) — 화면(메뉴·바로가기·탭·제목·키워드)은 이것을 기준으로 만든다.
//   예전에는 숨김 분류가 하나라도 있으면 주얼리몰 화면으로 바뀌어, 주얼리를 숨기면 오히려 반지·목걸이 메뉴만 남는 문제가 있었다
const ALL_CATS = ['goldbar', 'silverbar', 'women', 'men', 'baby', 'gift', 'jewelry'];
const CAT_WORD = { goldbar: '골드바', silverbar: '실버바', women: '순금 주얼리', men: '순금 주얼리', baby: '돌선물', gift: '순금 기념품', jewelry: '14K·18K 주얼리' };
const hiddenList = () => (isJewelry() ? ALL_CATS.filter((k) => k !== 'jewelry') : ALL_CATS.filter(isHiddenCat));
const visibleCats = () => { const h = hiddenList(); return ALL_CATS.filter((k) => !h.includes(k)); };
// 상품이 하나도 없는 분류는 메뉴에서 뺀다(30초 캐시)
let _cnt = { at: 0, m: {} };
const catCount = (k) => { if (Date.now() - _cnt.at > 30000) { const m = {}; for (const r of require('../db').db.prepare("SELECT category, COUNT(*) c FROM products WHERE status='published' GROUP BY category").all()) m[r.category] = r.c; _cnt = { at: Date.now(), m }; } return _cnt.m[k] || 0; };
const isVisibleCat = (k) => visibleCats().includes(k) && catCount(k) > 0;
// 주얼리(14K·18K)만 파는 상태 → 반지·목걸이·팔찌 같은 종류별 메뉴를 쓴다
const jewelryOnly = () => { const v = visibleCats(); return v.length === 1 && v[0] === 'jewelry'; };
// 보이는 분류 이름(제목·설명용) — 순금 여성·남성은 '순금 주얼리' 하나로
const visibleWords = () => { const v = visibleCats().filter((k) => catCount(k) > 0); return [...new Set((v.length ? v : visibleCats()).map((k) => CAT_WORD[k]))]; };
// 목록 제목용 — 거의 다 보이면 대표 이름으로
const shopLabel = () => { const w = visibleWords(); return w.length >= 5 ? '주얼리·골드바·실버바·순금 기념품' : w.join('·'); };
// 숨긴 분류와 관련된 검색어·키워드는 메뉴·푸터·인기 키워드에서 뺀다
const KW_OF = { goldbar: /골드바|콩알금/, silverbar: /실버바/, women: /순금\s?(반지|목걸이|팔찌|귀걸이)|여성/, men: /남성/, baby: /돌반지|돌선물|아기/, gift: /기념품|열쇠|오브제|순금\s?카드/, jewelry: /14K|18K|주얼리|쥬얼리|다이아|모이사|볼반지|뺑돌이|체인|테니스/ };
const kwAllowed = (w) => !hiddenList().some((k) => KW_OF[k] && KW_OF[k].test(String(w || '')));

// 주얼리몰 카테고리(상품명·스톤 옵션으로 분류)
const JEWELRY_CATS = [
  { k: 'best', label: 'BEST', href: '/products?category=best' },
  { k: 'new', label: 'NEW', href: '/products?category=new' },
  { k: 'ring', label: '반지', href: '/products?category=jewelry&t=ring' },
  { k: 'necklace', label: '목걸이', href: '/products?category=jewelry&t=necklace' },
  { k: 'bracelet', label: '팔찌', href: '/products?category=jewelry&t=bracelet' },
  { k: 'earring', label: '귀걸이', href: '/products?category=jewelry&t=earring' },
  { k: 'diamond', label: '다이아', href: '/products?category=jewelry&t=diamond' },
];
const TYPE_WORD = { necklace: '목걸이', earring: '귀걸이', bracelet: '팔찌', ring: '반지' };

function typeOf(p) {
  const n = String(p.name || '');
  if (/다이아|모이사|테니스/.test(n) || (p.stone_json && p.stone_json !== '[]')) return 'diamond';
  for (const [k, w] of Object.entries(TYPE_WORD)) if (n.includes(w)) return k;
  return '';
}
// t 필터(반지·목걸이·팔찌·귀걸이·다이아) — 다이아 상품도 원래 종류(반지 등)에 같이 보인다
function matchType(p, t) {
  if (!t) return true;
  if (t === 'diamond') return typeOf(p) === 'diamond';
  const w = TYPE_WORD[t];
  return w ? String(p.name || '').includes(w) || String(p.summary || '').includes(w) : true;
}

// 주얼리몰에서 보여줄 상품: 주얼리(14K·18K) 분류만
const allowedProduct = (p) => (isJewelry() ? p.category === 'jewelry' : !isHiddenCat(p.category));
// 배너: 링크가 주얼리 분류로 가는 것만
const allowedBanner = (b) => {
  const href = String(b.href || '');
  if (isJewelry()) return /category=jewelry/.test(href);
  if (hrefHidden(href)) return false;
  const m = /^\/products\/([^?#]+)/.exec(href);   // 상품 하나로 가는 배너는 그 상품이 판매 중일 때만
  if (m) { const p = require('../db').db.prepare('SELECT * FROM products WHERE slug=?').get(decodeURIComponent(m[1])); return !p || require('./quotes').sellable(p); }
  return true;
};

const JEWELRY_FAQ = [
  { q: '14K와 18K는 무엇이 다른가요?', a: '14K는 금 함량이 58.5%, 18K는 75%입니다. 18K가 색이 더 진하고 금 함량이 높아 가격이 더 높습니다. 대부분의 상품은 14K 기준으로 등록되어 있고, 상세 페이지에서 18K로 바꿔 주문할 수 있습니다.' },
  { q: '반지 호수나 목걸이 길이를 정해서 주문할 수 있나요?', a: '네. 상품마다 제작 가능한 호수·길이가 다르며, 요청 사항에 원하는 호수·길이를 적어 주시면 맞춰 제작합니다. 제작 상품은 평일 7~9일이 걸립니다.' },
  { q: '모이사나이트와 랩다이아는 어떻게 다른가요?', a: '모이사나이트는 다이아몬드와 비슷한 광채를 내는 다른 보석이고, 랩다이아는 연구소에서 만든 실제 다이아몬드입니다. 랩다이아가 더 비싸며, 상세 페이지에서 원하는 스톤을 고르실 수 있습니다.' },
  { q: '배송은 얼마나 걸리고 배송비는 얼마인가요?', a: '결제 확인 후 영업일 1~3일 안에 발송합니다(제작 상품은 평일 7~9일). 배송비는 3,000원이며 50만원 이상 주문은 무료입니다. 종로3가 매장 수령도 가능합니다.' },
  { q: '교환이나 반품이 되나요?', a: '상품을 받은 날부터 7일 이내에 신청할 수 있습니다. 착용 흔적이 있거나, 사전에 동의를 받은 주문 제작 상품은 교환·반품이 제한됩니다. 자세한 기준은 교환·환불·배송 안내를 확인해 주세요.' },
  { q: '구매 후 수리나 관리는 어떻게 하나요?', a: '구매하신 주얼리의 수리·사이즈 조정 등은 종로3가 매장으로 문의해 주세요. 상태를 확인한 뒤 가능 여부와 비용을 안내해 드립니다.' },
];

// 계좌이체만 받는 분류(골드바·실버바 등) — 카드·카카오페이·네이버페이 결제를 막는다(2026-12-22)
const bankOnlyCats = () => new Set(String(settings.cfg('bank_only_categories') || '').split(',').map((x) => x.trim()).filter((x) => x && x !== 'none'));
// 순금(24K)·순은 상품인가 — 14K·18K 주얼리는 해당 없음
const isPure = (p) => { const q = String(p.quote_code || ''), pu = String(p.purity || '').replace(/\s/g, ''); if (p.metal === 'silver') return q === 'ag999' || /^99/.test(pu); if (p.metal === 'gold' || !p.metal) return q === 'au999' || /^999/.test(pu) || /^(24K|순금)$/i.test(pu); return false; };
const isBankOnly = (p) => !!(p && (bankOnlyCats().has(p.category) || Number(p.bank_only) === 1 || (settings.cfg('bank_only_pure') !== '0' && isPure(p))));   // 분류·상품별 지정·순금/순은
const BANK_ONLY_MSG = '순금(24K)·순은 상품(골드바·실버바·돌반지 등)은 계좌이체(무통장 입금)로만 결제할 수 있습니다. 함께 담은 주문도 계좌이체로 진행됩니다.';

module.exports = { bankOnlyCats, isBankOnly, BANK_ONLY_MSG, ALL_CATS, shopLabel, visibleCats, isVisibleCat, jewelryOnly, visibleWords, kwAllowed, hiddenCats, isHiddenCat, hrefHidden, restricted, isJewelry, JEWELRY_CATS, typeOf, matchType, allowedProduct, allowedBanner, JEWELRY_FAQ };
