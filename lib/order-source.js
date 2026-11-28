'use strict';
// 유입 경로 분류 — 방문 집계와 결제 주문 유입이 같은 묶음을 쓴다(잠스쿨 tools/admin/stats.mjs 기준, 2026-11-28)
//   사이트 스크립트(layout SRC_JS)가 손님 브라우저(localStorage mk_src)에 '들어온 곳'을 기억해 두고 주문서가 함께 보낸다.
//     last = 마지막으로 바깥(검색·SNS·광고·다른 사이트)에서 들어온 때(30일) · first = 처음(90일) · sess = 이번 방문 첫 페이지 · n = 방문 횟수
const SELF = 'munkanggold.co.kr';
const AI_HOSTS = [[/chatgpt\.com|chat\.openai\.com/, 'ChatGPT'], [/perplexity\.ai/, 'Perplexity'], [/gemini\.google\.com|bard\.google\.com/, 'Gemini'], [/copilot\.microsoft\.com|bing\.com\/chat/, 'Copilot'], [/claude\.ai/, 'Claude'], [/wrtn\.ai/, '뤼튼'], [/clova|cue\.search\.naver/, '네이버 AI'], [/you\.com|phind\.com|poe\.com|deepseek/, '기타 AI']];
const aiOfUtm = (utm) => (AI_HOSTS.find(([re]) => re.test(String(utm || '').toLowerCase())) || [])[1] || '';
const IN_APP = [[/KAKAOTALK/i, '카카오톡 안 브라우저'], [/NAVER\(inapp|NAVER\/\d/i, '네이버 앱 안 브라우저'], [/Instagram/i, '인스타그램 앱 안 브라우저'], [/FBAN|FBAV|FB_IAB|FBIOS/i, '페이스북 앱 안 브라우저'],
  [/BAND\//i, '밴드 앱 안 브라우저'], [/\bLine\//i, '라인 앱 안 브라우저'], [/DaumApps|DaumDevice/i, '다음 앱 안 브라우저'], [/; wv\)|WebView/i, '그 밖의 앱 안 브라우저']];
const device = (ua) => (/ipad|tablet/i.test(ua) ? '태블릿' : /mobi|iphone|android/i.test(ua) ? '휴대폰' : 'PC');

// 이전 페이지 주소(또는 utm_source) → 유입 묶음. 사이트 안 이동이면 null
function source(ref, utm, selfHost = SELF) {
  if (utm) { const ai = aiOfUtm(utm); return ai ? { group: 'AI 답변', host: ai } : { group: `캠페인(${String(utm).slice(0, 30)})`, host: '' }; }
  if (!ref) return { group: '직접 방문', host: '' };
  let u; try { u = new URL(ref); } catch (_) { return { group: '기타', host: '' }; }
  const h = u.hostname.replace(/^www\.|^m\./, '');
  if (!h || h === selfHost || h.endsWith('.' + selfHost) || /railway\.app$/.test(h)) return null;
  for (const [re, name] of AI_HOSTS) if (re.test(h + u.pathname)) return { group: 'AI 답변', host: name };
  if (/search\.naver\.com/.test(h)) return { group: '네이버 검색', host: h };
  if (/map\.naver\.com|place\.naver|naver\.me/.test(h)) return { group: '네이버 지도·플레이스', host: h };
  if (/naver\.com/.test(h)) return { group: '네이버(블로그·카페·쇼핑)', host: h };
  if (/^google\.|\.google\./.test(h) || h === 'google.com') return { group: '구글', host: h };
  if (/daum\.net|kakao\.com|kakaocdn/.test(h)) return { group: /kakao/.test(h) ? '카카오' : '다음', host: h };
  if (/bing\.com/.test(h)) return { group: 'Bing', host: h };
  if (/instagram\.com|facebook\.com|threads\.(net|com)|^t\.co$|twitter\.com|x\.com|youtube\.com|youtu\.be|tiktok\.com|band\.us/.test(h)) return { group: 'SNS·영상', host: h };
  if (/daangn\.com|karrot/.test(h)) return { group: '당근', host: h };
  if (/inblog\.ai|inblog\.io/.test(h)) return { group: '블로그(인블로그)', host: h };
  if (/seedpay|tosspayments|kakaopay|pay\.naver|nid\.naver|ansimclick|vpay|mpi\.|acs\./i.test(h)) return null;   // 결제창에서 돌아온 것
  return { group: '다른 사이트', host: h };
}
function howOf(q, p, ua, sf) {
  if (/^\/order\//.test(p)) return '주문 조회 링크';
  if (q.has('gclid') || q.has('gbraid') || q.has('wbraid')) return '구글 광고';
  if (q.has('fbclid')) return '인스타·페이스북 링크';
  if (q.has('NaPm') || q.has('n_media') || q.has('n_query')) return '네이버 광고·쇼핑 링크';
  if (q.has('ttclid')) return '틱톡 링크';
  const app = IN_APP.find(([re]) => re.test(ua)); if (app) return app[1];
  if (sf === 'none') return device(ua) === 'PC' ? 'PC 주소 입력·즐겨찾기' : '휴대폰 주소 입력·즐겨찾기·문자';
  if (sf === 'cross-site') return '출처를 숨긴 다른 사이트';
  if (sf === 'same-origin' || sf === 'same-site') return '사이트 안 이동(주소 없음)';
  if (sf === null) return device(ua) === 'PC' ? '주소 입력·즐겨찾기 등' : '주소 입력·즐겨찾기·문자 등';
  return '알 수 없음';
}
const AD_OF = (q) => (q.has('gclid') || q.has('gbraid') || q.has('wbraid') ? '구글 광고' : q.has('NaPm') || q.has('n_media') || q.has('n_query') ? '네이버 광고·쇼핑' : q.has('fbclid') ? '인스타·페이스북' : q.has('ttclid') ? '틱톡' : '');
function touchOf(t, ua) {
  if (!t || typeof t !== 'object') return null;
  const at = Number(t.at); if (!(at > 1.6e12 && at < Date.now() + 864e5)) return null;
  const ref = String(t.ref || '').slice(0, 500), qs = String(t.q || '').slice(0, 500);
  const land = String(t.land || '/').slice(0, 120).replace(/[^\w\-./가-힣%]/g, '') || '/';
  let q; try { q = new URLSearchParams(qs.replace(/^\?/, '')); } catch (_) { q = new URLSearchParams(); }
  const utm = (q.get('utm_source') || '').slice(0, 40);
  const s = source(ref, utm) || { group: '직접 방문', host: '' };
  let refHost = '', refPath = '', kw = '';
  try { const u = new URL(ref); refHost = u.hostname; refPath = u.pathname.slice(0, 80); kw = u.searchParams.get('query') || u.searchParams.get('q') || u.searchParams.get('wd') || ''; } catch (_) { /* 주소 없음 */ }
  kw = String(kw || q.get('utm_term') || q.get('n_query') || q.get('n_keyword') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const camp = [q.get('utm_campaign'), q.get('utm_medium')].filter(Boolean).join(' · ').slice(0, 60), ad = AD_OF(q);
  const group = s.group === '직접 방문' && ad ? (/인스타|틱톡/.test(ad) ? 'SNS·영상' : ad) : s.group;
  return { group, host: s.host || '', kw, camp, ad, how: group === '직접 방문' ? howOf(q, land, ua, null) : '', ref: refHost ? (refHost + refPath).slice(0, 120) : '', land, at: new Date(at).toISOString() };
}
function orderSource(src, ua = '') {
  if (!src || typeof src !== 'object' || Array.isArray(src)) return null;
  ua = String(ua || '');
  const last = touchOf(src.last, ua), first = touchOf(src.first, ua), sess = touchOf(src.sess, ua);
  if (!last && !first && !sess) return null;
  const n = Math.min(Math.max(Math.round(Number(src.n) || 1), 1), 9999), app = IN_APP.find(([re]) => re.test(ua));
  return { last: last || sess || first, first: first || last || sess, sess: sess || last || first, visits: n, app: app ? app[1] : '', device: device(ua) };
}
// 한 줄 설명: 네이버 검색 · 검색어 '종로 금시세' · 네이버 광고·쇼핑
const srcText = (t) => (!t ? '' : [t.group, t.kw ? `검색어 '${t.kw}'` : '', t.host && !/검색$/.test(t.group) ? t.host : '', t.camp, t.ad && !t.group.includes(t.ad) ? t.ad : '', t.how].filter(Boolean).join(' · '));
const parse = (json) => { try { return JSON.parse(json || 'null'); } catch (_) { return null; } };

// 브라우저에 유입을 기억하는 스크립트(모든 페이지 끝). 결제창·주문 페이지에서는 덮지 않는다
const SRC_JS = `<script>try{var P=location.pathname;if(!/checkout|\\/pay\\/|\\/order\\//.test(P)){var R=document.referrer||'',X=false,H=location.hostname.replace(/^www\\./,'');try{var RH=new URL(R).hostname;X=RH.replace(/^(www|m)\\./,'')!==H&&!/seedpay|tosspayments|kakaopay|pay\\.naver|nid\\.naver|payment|ansimclick|vpay|mpi\\.|acs\\./i.test(RH)}catch(x){}
var Q=location.search||'',T=/[?&](utm_|gclid|gbraid|wbraid|fbclid|NaPm|n_media|n_query|ttclid)/i.test(Q),N=!sessionStorage.getItem('mk_s');sessionStorage.setItem('mk_s','1');
if(N||X||T){var S={};try{S=JSON.parse(localStorage.getItem('mk_src')||'{}')||{}}catch(x){}var now=Date.now(),old=function(t,d){return!t||!(now-t.at<d*864e5)},E={ref:X?R.slice(0,300):'',q:Q.slice(0,300),land:P.slice(0,120),at:now};
if(old(S.first,90))S.first=E;if(X||T||old(S.last,30))S.last=E;S.sess=E;if(N)S.n=(S.n||0)+1;localStorage.setItem('mk_src',JSON.stringify(S))}}}catch(x){}</script>`;

module.exports = { source, howOf, orderSource, srcText, parse, device, IN_APP, AI_HOSTS, SRC_JS };
