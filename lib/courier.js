'use strict';
// 택배사 배송 조회 주소(잠스쿨 fulfil.mjs 와 같은 공식 조회 페이지) — 이름으로 찾는다
const COURIERS = [
  ['CJ대한통운', 'https://trace.cjlogistics.com/next/tracking.html?wblNo={no}'],
  ['우체국택배', 'https://service.epost.go.kr/trace.RetrieveDomRigiTraceList.comm?sid1={no}'],
  ['한진택배', 'https://www.hanjin.com/kor/CMS/DeliveryMgr/WaybillResult.do?mCode=MN038&schLang=KR&wblnumText2={no}'],
  ['롯데택배', 'https://www.lotteglogis.com/home/reservation/tracking/linkView?InvNo={no}'],
  ['로젠택배', 'https://www.ilogen.com/web/personal/trace/{no}'],
  ['경동택배', 'https://kdexp.com/service/delivery/etc/delivery.do?barcode={no}'],
];
function trackUrl(courier, no) {
  const n = String(no || '').replace(/[^0-9A-Za-z-]/g, ''); if (!n) return '';
  const c = COURIERS.find(([name]) => name === String(courier || '').trim());
  return c ? c[1].replace('{no}', encodeURIComponent(n)) : `https://search.naver.com/search.naver?query=${encodeURIComponent(String(courier || '') + ' ' + n)}`;
}
module.exports = { trackUrl, COURIERS };
