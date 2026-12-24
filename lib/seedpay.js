'use strict';
// 홈페이지 결제: 씨드페이먼츠 결제창 연동(카드·카카오페이·네이버페이) — 2026-11-28
//   기준: 잠스쿨 tools/pay/seedpay.mjs(2026-11 운영 검증) · 'PG 연동 매뉴얼.txt'
//   규격(씨드 결제창 v1.0): 스크립트 {서버}/js/pgAsistant.js → SendPay(payInit, 'REAL'|'TEST')
//     요청 위변조 hashString = sha256(mid + ediDate + goodsAmt + 상점키)
//     인증 결과 signData   = sha256(tid + mid + ediDate + goodsAmt + ordNo + 상점키)
//     승인 /payment/v1/approval · 망취소 /payment/v1/netCancel · 취소 /payment/v1/cancel (hashString = sha256(mid + ediDate + tid + 상점키))
//   흐름: 주문서 → /api/shop/checkout(주문 저장, 금액은 서버 계산) → /api/pay/ready(결제창 값) → 결제창 → POST /api/pay/return
//         → 서명·금액·주문번호·상점 ID 확인 → 승인 → 결과 확인 → 결제 완료. 승인 응답을 못 받거나 확인이 틀리면 망취소.
//   환경 변수: SEEDPAY_MERCHANT_KEY(상점키, 필수·비밀) · SEEDPAY_MID(기본 Startz001m) · SEEDPAY_ENV(test=테스트 서버)
//             SEEDPAY_RELAY_URL(한국 중계) · SEEDPAY_RELAY_KEY(보통 비움 — 상점키에서 만든다) · SEEDPAY_NOTI_IPS
//   상점키는 저장소·로그·브라우저·처리 기록 어디에도 남기지 않는다.
const crypto = require('crypto');
const https = require('https');
const { db, getSetting } = require('../db');
const { now } = require('./util');

const MID = () => (process.env.SEEDPAY_MID || 'Startz001m').trim();
const KEY = () => (process.env.SEEDPAY_MERCHANT_KEY || '').trim();
const TEST = () => /^test$/i.test((process.env.SEEDPAY_ENV || '').trim());
const BASE = () => (process.env.NODE_ENV === 'test' && process.env.SEEDPAY_TEST_BASE) || (TEST() ? 'https://devpay.seedpayments.co.kr' : 'https://pay.seedpayments.co.kr');
const URLS = () => ({ script: `${BASE()}/js/pgAsistant.js`, approval: `${BASE()}/payment/v1/approval`, netCancel: `${BASE()}/payment/v1/netCancel`, cancel: `${BASE()}/payment/v1/cancel` });
const NOTI_IPS = () => (process.env.SEEDPAY_NOTI_IPS || '13.125.71.243,43.202.81.140').split(',').map((s) => s.trim()).filter(Boolean);
const TIMEOUT = 30000;

// 결제 수단: 모두 신용카드 결제창(method=CARD). 간편결제는 휴대폰에서만 간편결제사 화면을 바로 연다(PC 는 씨드 기본 창의 탭에서 고름)
const METHODS = { card: '신용·체크카드', kakaopay: '카카오페이', npay: '네이버페이' };
const DIRECT = {
  kakaopay: { directType: '1', directCardCode: '00', ezpAuthCd: '02', directCardQuota: '00', directCardPointFlag: '0' },
  npay: { directType: '1', directCardCode: '00', ezpAuthCd: '05', directCardQuota: '00', directCardPointFlag: '0' },
};
const EZP = { '02': '카카오페이', '05': '네이버페이' };
const isPgMethod = (m) => Object.prototype.hasOwnProperty.call(METHODS, m);
function isMobileUA(ua) {
  ua = String(ua || '').toLowerCase();
  const m = ['ipad', 'ipod', 'windows phone', 'iphone', 'kindle', 'silk', 'android', 'win', 'mac', 'linux', 'cros', 'playbook', 'bb', 'blackberry'].find((k) => ua.includes(k)) || '';
  return ['android', 'bb', 'blackberry', 'ipad', 'iphone', 'ipod', 'kindle', 'playbook', 'silk', 'windows phone'].includes(m);
}

// ── 한국 중계(씨드 승인 서버가 해외 IP 를 막을 때): 승인·망취소·취소만 서울에서 대신 보낸다
const RELAY = () => (process.env.SEEDPAY_RELAY_URL || '').trim().replace(/\/+$/, '');
const RELAY_KEY = () => { const v = (process.env.SEEDPAY_RELAY_KEY || '').trim(); if (v) return v; const mk = KEY(); return mk ? crypto.createHmac('sha256', mk).update('munkang-seed-relay/v1').digest('hex') : ''; };
const relayKeyHash = () => { const k = RELAY_KEY(); return k ? crypto.createHash('sha256').update(k, 'utf8').digest('hex') : ''; };
const relayOn = () => !!(RELAY() && RELAY_KEY());
function relayCall(method, pathname, body, timeout = TIMEOUT) {
  return new Promise((resolve, reject) => {
    let u; try { const b = new URL(RELAY()); u = new URL(b.origin + b.pathname.replace(/\/+$/, '') + pathname + b.search); } catch (_) { reject(Object.assign(new Error('중계 주소 형식 오류'), { kind: 'network' })); return; }
    const headers = { 'X-Relay-Key': RELAY_KEY(), 'User-Agent': 'munkang-pay' };
    const region = u.searchParams.get('forceFunctionRegion'); if (region) headers['x-region'] = region;
    if (body != null) Object.assign(headers, { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
    const rq = https.request(u, { method, headers, timeout }, (res) => {
      const chunks = []; res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, upstream: res.headers['x-upstream-status'] ? +res.headers['x-upstream-status'] : null, text: Buffer.concat(chunks).toString('utf8') }));
    });
    rq.on('timeout', () => rq.destroy(Object.assign(new Error('응답 시간 초과'), { name: 'TimeoutError' })));
    rq.on('error', (e) => reject(Object.assign(new Error(`중계 서버 통신 실패: ${e.name === 'TimeoutError' ? '응답 시간 초과' : e.code || e.message}`), { kind: 'network' })));
    if (body != null) rq.write(body);
    rq.end();
  });
}
let relayHealthCache = { at: 0, ok: false, data: null };
async function relayHealth(force) {
  if (!relayOn()) return { on: false };
  const c = relayHealthCache;
  if (!force && c.data && Date.now() - c.at < (c.ok ? 60e3 : 20e3)) return c.data;
  let data;
  try {
    const r = await relayCall('GET', '/health', null, 8000);
    let j = {}; try { j = JSON.parse(r.text); } catch (_) { /* 아래 */ }
    data = { on: true, ok: r.status === 200 && !!j.ok, status: r.status, seed: j.seed || null, db: j.db || null, region: j.region || '', error: r.status === 403 ? '중계 키가 맞지 않음(중계 쪽 RELAY_KEY_SHA256 확인)' : r.status !== 200 ? `HTTP ${r.status}` : !j.ok ? `씨드 응답 ${j.seed && (j.seed.status || j.seed.error)}` : '' };
  } catch (e) { data = { on: true, ok: false, error: e.message }; }
  relayHealthCache = { at: Date.now(), ok: data.ok, data };
  return data;
}
// 중계 상태 6시간마다 확인(무료 Supabase 일주일 무사용 정지 방지)
{ const tick = () => { if (relayOn()) relayHealth(true).then((d) => { if (!d.ok) console.warn('[pay] 중계 상태 이상', d.error || ''); }).catch(() => {}); };
  const t1 = setTimeout(tick, 60e3), t2 = setInterval(tick, 6 * 3600e3); t1.unref && t1.unref(); t2.unref && t2.unref(); }

// ── 공통
class PayError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');
const same = (a, b) => { const x = Buffer.from(String(a || '').trim().toLowerCase()), y = Buffer.from(String(b || '').toLowerCase()); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };
const kstStamp = () => new Date(Date.now() + 9 * 3600e3).toISOString().replace(/\D/g, '').slice(0, 14);
const toInt = (v) => { const s = String(v ?? '').replace(/,/g, '').trim(); if (!/^\d+$/.test(s)) return -1; const n = Number(s); return Number.isSafeInteger(n) ? n : -1; };
const str = (v) => String(v ?? '').trim();
const clean = (s) => String(s ?? '').normalize('NFC').replace(/[^가-힣ㄱ-ㆎ\w .,·()/×\-]/g, ' ').replace(/\s+/g, ' ').trim();
const log = (...a) => console.log('[pay]', ...a);
// 씨드 응답 요약(처리 기록용): 카드 번호·암호화 값·서명은 뺀다
const SEED_ECHO = new Set(['goodsNm', 'ordNm', 'ordNo', 'mbsReserved', 'mid', 'tid', 'ediDate', 'settleId']);
const seedReply = (r) => Object.entries(r || {}).filter(([k, v]) => !/card(No|Num)|payData|nonce|sign|hash|key/i.test(k) && !SEED_ECHO.has(k) && v != null && String(v) !== '').map(([k, v]) => `${k}=${String(v).slice(0, 60)}`).join(' · ').slice(0, 290);

// x-www-form-urlencoded — 값마다 utf-8(실패하면 euc-kr)로 읽는다
function parseForm(buf) {
  const out = {};
  const pct = (s) => { const b = []; for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === 0x2B) b.push(0x20); else if (c === 0x25 && i + 2 < s.length) { b.push(parseInt(String.fromCharCode(s[i + 1], s[i + 2]), 16)); i += 2; } else b.push(c); } return Uint8Array.from(b.map((x) => (Number.isNaN(x) ? 0x3F : x))); };
  const txt = (u8) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch (_) { return new TextDecoder('euc-kr').decode(u8); } };
  let start = 0;
  for (let i = 0; i <= buf.length; i++) {
    if (i < buf.length && buf[i] !== 0x26) continue;
    const part = buf.subarray(start, i); start = i + 1; if (!part.length) continue;
    const eq = part.indexOf(0x3D);
    const k = txt(pct(eq < 0 ? part : part.subarray(0, eq))), v = eq < 0 ? '' : txt(pct(part.subarray(eq + 1)));
    if (k && !(k in out)) out[k] = v;
  }
  return out;
}

// ── 주문(SQLite orders) 도우미
const logOrder = (orderId, action, detail, by = '결제') => db.prepare('INSERT INTO order_logs (order_id, at, by_admin, action, detail) VALUES (?,?,?,?,?)').run(orderId, now(), by, action, String(detail || '').slice(0, 300));
const getOrder = (no) => db.prepare('SELECT * FROM orders WHERE order_no=?').get(String(no || '').trim());
const pgInfo = (o) => { try { return JSON.parse(o.pg_info || '{}') || {}; } catch (_) { return {}; } };
const setPg = (o, patch) => { const cur = db.prepare('SELECT pg_info FROM orders WHERE id=?').get(o.id) || {}; const v = { ...pgInfo(cur), ...patch }; /* 항상 DB 의 최신 값에 합친다 */ db.prepare('UPDATE orders SET pg_info=?, updated_at=? WHERE id=?').run(JSON.stringify(v), now(), o.id); return v; };

// ── 결제 켜짐 여부: 키가 있고 관리자가 켰을 때. 꺼져 있어도 주문서 ?pg=test 로 시험 결제 가능
const keySet = () => !!KEY();
const enabled = () => keySet() && getSetting('seedpay_enabled', '0') === '1';

// ── 씨드 서버 요청(UTF-8 form, 응답 JSON)
async function postPg(url, params) {
  if (relayOn()) {
    const op = (String(url).match(/\/payment\/v1\/(approval|netCancel|cancel)$/) || [])[1];
    if (!op) throw Object.assign(new Error('알 수 없는 결제 요청'), { kind: 'http' });
    const r = await relayCall('POST', `/seed/${TEST() ? 'test/' : ''}${op}`, new URLSearchParams(params).toString());
    if (r.status === 502) throw Object.assign(new Error('중계 서버 → 씨드 통신 실패'), { kind: 'network' });
    if (r.upstream == null) throw Object.assign(new Error(`중계 서버 HTTP ${r.status}`), { kind: r.status === 403 ? 'http' : 'network' });
    if (r.status !== 200) throw Object.assign(new Error(`HTTP ${r.status}(중계)`), { kind: 'http' });
    try { const j = JSON.parse(r.text.trim()); if (j && typeof j === 'object') return j; } catch (_) { /* 아래 */ }
    throw Object.assign(new Error('응답 형식 오류'), { kind: 'parse' });
  }
  let r;
  try {
    r = await fetch(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT), headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' }, body: new URLSearchParams(params).toString() });
  } catch (e) { throw Object.assign(new Error(`통신 실패: ${e.name === 'TimeoutError' ? '응답 시간 초과' : e.message}`), { kind: 'network' }); }
  const raw = (await r.text().catch(() => '')).trim();
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { kind: 'http' });
  try { const j = JSON.parse(raw); if (j && typeof j === 'object') return j; } catch (_) { /* 아래 */ }
  throw Object.assign(new Error('응답 형식 오류'), { kind: 'parse' });
}
const knownUrl = (u, want) => { const v = str(u); return !v || v === want; };
async function netCancel(o, tid, why) {
  const edi = kstStamp();
  try {
    const r = await postPg(URLS().netCancel, { tid, mid: MID(), ordNo: o.order_no, ccMsg: why.slice(0, 40), ediDate: edi, hashString: sha256(MID() + edi + tid + KEY()) });
    return { ok: str(r.resultCd) === '0000', msg: `${str(r.resultCd)} ${str(r.resultMsg)}`.trim() };
  } catch (e) { return { ok: false, msg: e.message }; }
}

// ── 1) 결제창 값 만들기(주문은 /api/shop/checkout 에서 서버 금액으로 이미 저장됨)
const RATE = new Map();
function limited(ip) {
  const t = Date.now(), list = (RATE.get(ip) || []).filter((x) => t - x < 10 * 60e3);
  list.push(t); RATE.set(ip, list);
  if (RATE.size > 5000) RATE.clear();
  return list.length > 20;
}
function origin(req) {
  const site = String(require('./settings').siteUrl() || '').replace(/\/+$/, '');
  const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(h)) return `http://${h}`;
  return site || `https://${h}`;
}
async function ready(req, { orderNo, test } = {}) {
  if (!keySet()) throw new PayError(503, '카드 결제 설정이 아직 끝나지 않았습니다. 무통장 입금을 선택하시거나 고객센터로 문의해 주세요.');
  if (!enabled() && !test) throw new PayError(503, '지금은 카드·간편결제를 쓸 수 없습니다. 무통장 입금을 선택하시거나 고객센터로 문의해 주세요.');
  if (limited(req.ip || '')) throw new PayError(429, '잠시 뒤 다시 시도해 주세요.');
  if (relayOn() && !(await relayHealth()).ok) { log('ready', '중계 서버 이상 — 결제창 열지 않음'); throw new PayError(503, '지금은 카드·간편결제를 쓸 수 없습니다. 잠시 뒤 다시 시도하거나 무통장 입금을 선택해 주세요.'); }
  const o = getOrder(orderNo);
  if (!o || !isPgMethod(o.pay_method)) throw new PayError(404, '주문을 찾을 수 없습니다. 주문서를 다시 작성해 주세요.');
  if (o.status !== 'pending' || o.paid_at) throw new PayError(409, '이미 처리된 주문입니다.');
  if (db.prepare('SELECT p.* FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=?').all(o.id).some((p) => require('./mode').isBankOnly(p))) throw new PayError(400, require('./mode').BANK_ONLY_MSG);
  if (!(o.total >= 100 && o.total <= 99999999)) throw new PayError(400, '결제 금액을 확인해 주세요.');
  const items = db.prepare('SELECT name FROM order_items WHERE order_id=?').all(o.id);
  const more = items.length > 1 ? ` 외 ${items.length - 1}건` : '';
  const first = clean(items[0] ? items[0].name : '문강금은 주문');
  const edi = kstStamp(), amt = String(o.total), u = URLS(), ret = `${origin(req)}/api/pay/return`;
  const tel = String(o.buyer_phone || '').replace(/\D/g, '');
  setPg(o, { pg: 'seed', env: TEST() ? 'test' : 'real', device: isMobileUA(req.headers['user-agent']) ? '휴대폰' : 'PC', readyAt: now() });
  logOrder(o.id, '결제창 열기', `${METHODS[o.pay_method]} ${o.total.toLocaleString('ko-KR')}원${test ? ' · 시험' : ''}`);
  log('ready', o.order_no, amt, o.pay_method, TEST() ? 'test' : '');
  return {
    orderNo: o.order_no, script: u.script, mode: TEST() ? 'TEST' : 'REAL', base: BASE(), returnUrl: ret,
    fields: {
      method: 'CARD', mid: MID(), trxCd: '0', goodsNm: first.slice(0, 40 - more.length) + more, ordNo: o.order_no, goodsAmt: amt,
      ordNm: clean(o.buyer_name).slice(0, 30), ordTel: tel, ordEmail: String(o.buyer_email || '').slice(0, 60),
      ...(req.ip && req.ip.length <= 20 ? { ordIp: req.ip } : {}),
      mbsReserved: o.order_no, returnUrl: ret, ediDate: edi, hashString: sha256(MID() + edi + amt + KEY()),
      ...(isMobileUA(req.headers['user-agent']) ? DIRECT[o.pay_method] || {} : {}),
    },
  };
}

// ── 2) 인증 결과 → 승인. 돌려줄 주소(303)를 반환
const BUSY = new Set();
async function approve(data, { onPaid, onFail } = {}) {
  const no = str(data.ordNo) || str(data.mbsReserved);
  let o = getOrder(no);
  if (!o || !isPgMethod(o.pay_method)) { log('return: 주문 없음', no || '-'); return '/pay/fail?code=notfound'; }
  const done = `/order/${encodeURIComponent(o.order_no)}?paid=1`;
  const failTo = `/pay/fail?orderId=${encodeURIComponent(o.order_no)}`;
  if (o.status !== 'pending' || BUSY.has(o.order_no)) return o.status === 'paid' ? done : failTo;   // 새로고침·두 번 전송
  BUSY.add(o.order_no);
  try {
    const fail = (stage, msg, check) => {
      setPg(o, { fail: { msg: String(msg || '').slice(0, 300), stage, at: now() } });
      logOrder(o.id, check ? '결제 확인 필요' : '결제 실패', msg);
      if (check) {
        // 돈이 빠져나갔을 수 있는 주문 — 취소로 정리하지 않고 관리자가 가맹점 관리자에서 확인하도록 남긴다
        db.prepare("UPDATE orders SET admin_memo=TRIM(IFNULL(admin_memo,'') || ' [결제 확인 필요: 씨드 가맹점 관리자에서 거래 확인]'), updated_at=? WHERE id=?").run(now(), o.id);
        require('./notify').orderCheck(o, msg);
      } else {
        require('./cart').cancelUnpaid(o, String(msg || '결제 실패').slice(0, 80));
      }
      log(check ? 'check' : 'failed', o.order_no, msg);
      if (onFail) try { onFail(o, msg, check); } catch (_) { /* 알림 실패는 무시 */ }
      return `${failTo}&message=${encodeURIComponent(String(msg || '').slice(0, 120))}`;
    };
    if (str(data.resultCd) !== '0000') { logOrder(o.id, '씨드 인증 응답', seedReply({ resultCd: data.resultCd, resultMsg: data.resultMsg, method: data.method })); return fail('auth', str(data.resultMsg) || '결제를 취소했거나 인증에 실패했습니다'); }
    const tid = str(data.tid), nonce = str(data.nonce), payData = str(data.payData), amt = str(data.goodsAmt), edi = str(data.ediDate), u = URLS();
    const bad = !tid || !nonce || !payData || !edi ? '인증 결과 값 누락'
      : str(data.mid) !== MID() ? 'MID 불일치'
      : str(data.ordNo) !== o.order_no ? '주문번호 불일치'
      : toInt(amt) !== o.total ? '금액 불일치'
      : data.method != null && str(data.method) !== '' && str(data.method) !== '01' ? '결제수단 불일치'
      : !same(data.signData, sha256(tid + MID() + edi + amt + o.order_no + KEY())) ? '인증 서명 불일치'
      : !knownUrl(data.approvalUrl, u.approval) || !knownUrl(data.netCancelUrl, u.netCancel) ? '승인·망취소 주소가 씨드페이먼츠 주소와 다름' : '';
    if (bad) return fail('auth', `결제 확인 실패(${bad})`);   // 승인 전이라 돈은 빠지지 않는다
    setPg(o, { tid, approvingAt: now() }); logOrder(o.id, '승인 요청', '');
    const e2 = kstStamp(), a = String(o.total);
    let r;
    try {
      r = await postPg(u.approval, { nonce, tid, ediDate: e2, mid: MID(), goodsAmt: a, mbsReserved: o.order_no, hashString: sha256(MID() + e2 + a + KEY()), payData });
    } catch (e) {
      const nc = await netCancel(o, tid, '승인 응답 없음');
      return fail('approval', `승인 응답을 받지 못해 ${nc.ok ? '결제를 취소했습니다' : '망취소도 실패 — 가맹점 관리자에서 거래 확인 필요'} (${e.message} / ${nc.msg})`, !nc.ok);
    }
    if (str(r.resultCd) !== '0000') {
      logOrder(o.id, '씨드 승인 응답', seedReply(r));
      return fail('approval', `${str(r.resultMsg) || '승인 거절'} (${str(r.resultCd) || '코드 없음'})${str(r.resultCd) === '9999' ? ' — 카드사 승인이 되지 않았습니다. 다른 카드나 네이버페이·카카오페이로 다시 시도해 주세요' : ''}`);
    }
    const rbad = str(r.tid) !== tid ? '거래번호' : r.mid != null && str(r.mid) !== MID() ? 'MID'
      : r.ordNo != null && str(r.ordNo) !== '' && str(r.ordNo) !== o.order_no ? '주문번호' : toInt(r.goodsAmt) !== o.total ? '금액' : '';
    if (rbad) {
      const nc = await netCancel(o, tid, '승인 응답 확인 실패');
      return fail('approval', `승인 응답 확인 실패(${rbad}) — ${nc.ok ? '결제를 취소했습니다' : '망취소 실패, 가맹점 관리자에서 거래 확인 필요'} (${nc.msg})`, !nc.ok);
    }
    const ezp = str(r.ezpAuthCd);
    try {
      setPg(o, { tid, authCode: str(r.appNo), authDate: `${str(r.trDt)}${str(r.trTm)}`, cardName: [EZP[ezp], str(r.fnNm)].filter(Boolean).join(' '), cardNo: str(r.cardNo), quota: str(r.quotaMon), ezp, fail: null });
      o = getOrder(o.order_no);
      require('./cart').markPaid(o, { payKey: tid });
      require('./notify').orderPaid(getOrder(o.order_no));   // 결제 완료 알림
      logOrder(o.id, '결제 완료', `${METHODS[o.pay_method]} ${o.total.toLocaleString('ko-KR')}원 승인 ${str(r.appNo)}`);
    } catch (e) {
      const nc = await netCancel(o, tid, '주문 저장 실패');
      log('저장 실패', o.order_no, e.message, nc.msg);
      return `${failTo}&message=${encodeURIComponent('결제 처리 중 오류가 발생해 결제를 취소했습니다.')}`;
    }
    log('paid', o.order_no, o.total, str(r.appNo));
    if (onPaid) try { onPaid(getOrder(o.order_no)); } catch (_) { /* 무시 */ }
    return done;
  } finally { BUSY.delete(o.order_no); }
}

// ── 3) 결제통보(Webhook): 승인 응답을 놓친 거래·가맹점 관리자에서 한 취소를 주문에 맞춘다
async function noti(ip, d) {
  if (!NOTI_IPS().includes(ip)) { log('noti: 허용 안 된 IP', ip); return 403; }
  if (!d || typeof d !== 'object') return 400;
  if (str(d.mid) && str(d.mid) !== MID()) return 200;
  const o = getOrder(str(d.ordNo)) || getOrder(str(d.mbsReserved));
  if (!o) { log('noti: 주문 없음', str(d.ordNo) || '-'); return 200; }
  const tid = str(d.tid), otid = str(d.otid), st = str(d.trxStCd), ok = str(d.resultCd) === '0000';
  const info = pgInfo(o);
  const seen = info.notis || []; const sig = `${otid || ['1', '2', '9'].includes(st) ? 'cancel' : 'pay'}:${tid}:${str(d.ccSeq)}`;
  if (seen.includes(sig)) return 200;
  setPg(o, { notis: [...seen, sig].slice(-30) });
  if (!ok) { logOrder(o.id, '결제통보', `${str(d.resultCd)} ${str(d.resultMsg)}`); return 200; }
  if (otid || ['1', '2', '9'].includes(st)) {
    logOrder(o.id, '결제통보 · 취소', `${toInt(d.ccAmt) >= 0 ? toInt(d.ccAmt) + '원 ' : ''}${str(d.partCanFlg) === '1' ? '부분' : '전체'} 취소 · ${tid}`);
    if (o.status !== 'refund' && o.paid_at && otid === info.tid && str(d.partCanFlg) !== '1') {
      db.prepare("UPDATE orders SET status='refund', canceled_at=?, updated_at=? WHERE id=?").run(now(), now(), o.id);
      logOrder(o.id, '환불', '가맹점 관리자에서 전액 취소(결제통보)');
    }
    return 200;
  }
  if (o.status === 'pending' && info.tid === tid && toInt(d.goodsAmt) === o.total) {
    setPg(o, { authCode: str(d.appNo), cardName: str(d.fnNm), fail: null });
    require('./cart').markPaid(getOrder(o.order_no), { payKey: tid });
    require('./notify').orderPaid(getOrder(o.order_no));
    logOrder(o.id, '결제통보 · 결제 완료로 맞춤', `${o.total}원 승인 ${str(d.appNo)}`);
    return 200;
  }
  if (!o.paid_at && toInt(d.goodsAmt) === o.total) {
    logOrder(o.id, '결제통보 · 확인 필요', `씨드에는 승인된 거래(${tid}) — 가맹점 관리자에서 취소 또는 발송 결정 필요`);
    require('./notify').orderCheck(o, '씨드에는 승인된 거래가 있는데 주문은 결제 완료가 아님');
    db.prepare("UPDATE orders SET admin_memo=TRIM(IFNULL(admin_memo,'') || ' [결제 확인 필요: 씨드 승인 거래 있음]'), updated_at=? WHERE id=?").run(now(), o.id);
    return 200;
  }
  logOrder(o.id, '결제통보', `승인 ${tid}`);
  return 200;
}

// ── 4) 관리자 취소(전액·부분)
async function cancel(o, { amount, reason, by }) {
  const info = pgInfo(o);
  if (!info.tid) throw new PayError(400, '결제 거래번호가 없어 결제 취소를 할 수 없습니다.');
  if (!keySet()) throw new PayError(503, '상점키(SEEDPAY_MERCHANT_KEY)가 없습니다.');
  if (BUSY.has(o.order_no)) throw new PayError(409, '처리 중인 주문입니다. 잠시 뒤 다시 시도해 주세요.');
  const refunded = info.refunded || 0, remain = o.total - refunded, amt = amount == null ? remain : toInt(amount);
  if (!(amt >= 1 && amt <= remain)) throw new PayError(400, `취소 금액은 1원 ~ ${remain.toLocaleString('ko-KR')}원 사이여야 합니다.`);
  BUSY.add(o.order_no);
  try {
    const full = amt === o.total && !refunded, edi = kstStamp();
    let r;
    try {
      r = await postPg(URLS().cancel, { tid: info.tid, mid: MID(), ordNo: o.order_no, ccMsg: clean(reason).slice(0, 40) || '관리자 취소', ccNm: clean(by || '관리자').slice(0, 30),
        partCanFlg: full ? '0' : '1', ...(full ? {} : { ccAmt: String(amt) }), ediDate: edi, hashString: sha256(MID() + edi + info.tid + KEY()) });
    } catch (e) { throw new PayError(502, `취소 요청을 보내지 못했습니다(${e.message}). 가맹점 관리자에서 취소 여부를 확인해 주세요.`); }
    if (str(r.resultCd) !== '0000') { logOrder(o.id, '결제 취소 실패', `${amt}원 · ${str(r.resultCd)} ${str(r.resultMsg)}`, by); throw new PayError(400, `결제 취소가 되지 않았습니다: ${str(r.resultMsg) || str(r.resultCd)}`); }
    setPg(o, { refunded: refunded + amt, cancels: [...(info.cancels || []), { amt, tid: str(r.tid), at: now() }] });
    return { full: refunded + amt >= o.total, amount: amt };
  } finally { BUSY.delete(o.order_no); }
}

// ── 5) 연결 점검(가짜 상점으로 승인 주소가 받아 주는지 — 403 이면 해외 IP 차단)
let probeCache = { at: 0, data: null };
async function probe(force) {
  if (!force && probeCache.data && Date.now() - probeCache.at < 10 * 60e3) return probeCache.data;
  const get = async (url, opt = {}) => {
    try { const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000), ...opt }); const t = await r.text().catch(() => ''); return { status: r.status, server: r.headers.get('server') || '', body: t.replace(/\s+/g, ' ').slice(0, 120) }; }
    catch (e) { return { status: 0, error: e.name === 'TimeoutError' ? '응답 시간 초과' : e.message }; }
  };
  const u = URLS();
  const body = new URLSearchParams({ nonce: 'probe', tid: 'demotest0m01012611180000000000', ediDate: kstStamp(), mid: 'demotest0m', goodsAmt: '1000', mbsReserved: '', hashString: '0'.repeat(64), payData: 'probe' }).toString();
  const approval = await get(u.approval, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' }, body });
  const script = await get(u.script);
  const relay = await relayHealth(true);
  const verdict = relay.on ? (relay.ok ? 'ok' : relay.seed && relay.seed.status === 403 ? 'blocked' : 'error') : approval.status === 200 ? 'ok' : approval.status === 403 ? 'blocked' : 'error';
  const data = { at: now(), via: relay.on ? 'relay' : 'direct', direct: { status: approval.status, server: approval.server || '', error: approval.error || '' }, script: { status: script.status }, relay: relay.on ? { ok: relay.ok, region: relay.region, error: relay.error || '' } : { on: false }, verdict };
  probeCache = { at: Date.now(), data };
  return data;
}
function status() {
  return { keySet: keySet(), mid: MID(), test: TEST(), enabled: enabled(), methods: METHODS, relay: { on: relayOn(), url: RELAY().replace(/^(https:\/\/[^/:?]+).*/, '$1'), keyHash: relayKeyHash() }, notiUrl: `${String(require('./settings').siteUrl() || '').replace(/\/+$/, '')}/api/pay/noti` };
}

module.exports = { METHODS, isPgMethod, keySet, enabled, ready, approve, noti, cancel, probe, status, parseForm, PayError, pgInfo, relayHealth, isMobileUA, _test: { sha256, MID, KEY, URLS } };
