'use strict';
// 씨드페이먼츠 결제 자동 시험(가짜 PG 서버) — 실제 카드·상점키 없이 승인·위조·망취소·취소·결제통보 흐름을 확인한다
//   실행: node scripts/test-pay.js   (임시 DATA_DIR 에 새 DB 를 만들어 쓴다 — 운영 DB 와 무관)
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-pay-'));
process.env.DATA_DIR = TMP; process.env.NODE_ENV = 'test'; process.env.DISABLE_SCHEDULER = '1';
process.env.SEEDPAY_MERCHANT_KEY = 'TESTKEY_' + crypto.randomBytes(8).toString('hex');
process.env.SEEDPAY_MID = 'Startz001m';

let mode = {};   // 가짜 PG 응답 방식
const calls = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    const q = Object.fromEntries(new URLSearchParams(b)); const op = req.url.split('/').pop(); calls.push({ op, q });
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (op === 'approval') {
      if (mode.approval === 'http500') return send(500, {});
      if (mode.approval === 'reject') return send(200, { resultCd: '9999', resultMsg: '미지정 오류' });
      return send(200, { resultCd: '0000', resultMsg: '승인', tid: q.tid, mid: q.mid, ordNo: q.mbsReserved, goodsAmt: mode.approval === 'amount' ? String(Number(q.goodsAmt) + 1) : q.goodsAmt, appNo: '12345678', fnNm: '우리카드', cardNo: '5365****1234', quotaMon: '00', trDt: '20261128', trTm: '120000' });
    }
    if (op === 'netCancel') return mode.netCancel === 'fail' ? send(500, {}) : send(200, { resultCd: '0000', resultMsg: '망취소' });
    if (op === 'cancel') return send(200, { resultCd: '0000', resultMsg: '취소', tid: 'C' + Date.now(), otid: q.tid, ccAmt: q.ccAmt || '' });
    send(404, {});
  });
});

let pass = 0, fail = 0;
const ok = (c, name) => { if (c) { pass++; console.log('✔', name); } else { fail++; console.log('✘', name); } };

(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.SEEDPAY_TEST_BASE = `http://127.0.0.1:${srv.address().port}`;
  const { db, setSetting } = require('../db');
  const seed = require('../lib/seedpay');
  const { sha256, MID, KEY } = seed._test;
  const now = () => Math.floor(Date.now() / 1000);
  const mk = (method = 'card', total = 39000) => {
    const no = 'MK' + Date.now() + Math.floor(Math.random() * 1000);
    const id = db.prepare("INSERT INTO orders (order_no,buyer_name,buyer_phone,receive_method,pay_method,items_total,total,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,'pending',?,?)").run(no, '시험', '01000000000', 'delivery', method, total, total, now(), now()).lastInsertRowid;
    db.prepare('INSERT INTO order_items (order_id,name,unit_price,qty) VALUES (?,?,?,1)').run(id, '14K 시험 반지', total);
    return db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  };
  const auth = (o, over = {}) => { const tid = 'T' + crypto.randomBytes(8).toString('hex'), edi = '20261128120000', amt = String(o.total); return { resultCd: '0000', resultMsg: '인증', tid, mid: MID(), ordNo: o.order_no, mbsReserved: o.order_no, goodsAmt: amt, ediDate: edi, nonce: 'n1', payData: 'pd', method: '01', signData: sha256(tid + MID() + edi + amt + o.order_no + KEY()), ...over }; };
  const get = (o) => db.prepare('SELECT * FROM orders WHERE id=?').get(o.id);
  const fakeReq = (ua = 'Mozilla/5.0 (Windows NT 10.0)') => ({ headers: { host: 'localhost:3000', 'user-agent': ua }, ip: '127.0.0.1' });

  // 1) 결제창 값
  setSetting('seedpay_enabled', '0');
  let o = mk();
  let threw = null; try { await seed.ready(fakeReq(), { orderNo: o.order_no }); } catch (e) { threw = e; }
  ok(threw && threw.status === 503, '결제 꺼짐: 주문서 결제창 막음');
  const r1 = await seed.ready(fakeReq(), { orderNo: o.order_no, test: true });
  ok(r1.fields.goodsAmt === '39000' && r1.fields.hashString === sha256(MID() + r1.fields.ediDate + '39000' + KEY()) && !r1.fields.directType, '시험 주소(?pg=test): 결제창 값·hashString, PC 는 기본 창');
  const ok2 = mk('kakaopay'); const r2 = await seed.ready(fakeReq('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'), { orderNo: ok2.order_no, test: true });
  ok(r2.fields.ezpAuthCd === '02' && r2.fields.directType === '1', '휴대폰 카카오페이: 간편결제 바로 열기(02)');
  const on2 = mk('npay'); const r3 = await seed.ready(fakeReq('Mozilla/5.0 (Linux; Android 14)'), { orderNo: on2.order_no, test: true });
  ok(r3.fields.ezpAuthCd === '05', '휴대폰 네이버페이: 바로 열기(05)');
  ok(!JSON.stringify(r1).includes(KEY()), '상점키가 결제창 값에 들어가지 않음');

  // 2) 정상 승인 + 두 번 전송
  mode = {};
  let to = await seed.approve(auth(o));
  ok(get(o).status === 'paid' && /paid=1/.test(to) && seed.pgInfo(get(o)).authCode === '12345678', '정상 승인 → 결제 완료');
  const n1 = calls.filter((c) => c.op === 'approval').length;
  await seed.approve(auth(o));
  ok(calls.filter((c) => c.op === 'approval').length === n1, '두 번 전송: 다시 승인하지 않음');

  // 3) 위조·불일치 → 승인 요청 없이 실패
  for (const [name, over] of [['서명 위조', { signData: 'x'.repeat(64) }], ['금액 위조', { goodsAmt: '100' }], ['상점 ID 위조', { mid: 'other0000m' }], ['승인 주소 위조', { approvalUrl: 'https://evil.example/approval' }]]) {
    const x = mk(); const before = calls.length; const a = auth(x, over);
    if (over.goodsAmt) a.signData = sha256(a.tid + MID() + a.ediDate + over.goodsAmt + x.order_no + KEY());
    await seed.approve(a);
    ok(get(x).status === 'cancel' && calls.length === before, `${name}: 승인 요청 없이 실패 처리`);
  }
  // 4) 결제창 인증 실패
  { const x = mk(); await seed.approve({ resultCd: '3011', resultMsg: '카드 인증 실패', ordNo: x.order_no }); ok(get(x).status === 'cancel' && /인증 실패/.test(seed.pgInfo(get(x)).fail.msg), '결제창 인증 실패 → 실패·사유 기록'); }
  // 5) 승인 응답 이상 → 망취소
  { mode = { approval: 'http500' }; const x = mk(); await seed.approve(auth(x)); ok(get(x).status === 'cancel' && calls.some((c) => c.op === 'netCancel' && c.q.ordNo === x.order_no), '승인 응답 없음 → 망취소 후 실패'); }
  { mode = { approval: 'http500', netCancel: 'fail' }; const x = mk(); await seed.approve(auth(x)); ok(get(x).status === 'pending' && /확인 필요/.test(get(x).admin_memo || ''), '망취소도 실패 → 확인 필요로 남김'); }
  { mode = { approval: 'amount' }; const x = mk(); await seed.approve(auth(x)); ok(get(x).status === 'cancel' && calls.some((c) => c.op === 'netCancel' && c.q.ordNo === x.order_no), '승인 응답 금액 불일치 → 망취소'); }
  { mode = { approval: 'reject' }; const x = mk(); await seed.approve(auth(x)); ok(get(x).status === 'cancel' && /9999/.test(seed.pgInfo(get(x)).fail.msg), '승인 거절(9999) → 실패·안내 문구'); }

  // 6) 관리자 취소(부분 → 나머지 전액)
  mode = {};
  { const x = mk('card', 50000); await seed.approve(auth(x)); const p1 = await seed.cancel(get(x), { amount: 20000, reason: '부분 환불 시험', by: '시험' });
    const c1 = calls.filter((c) => c.op === 'cancel').pop();
    ok(!p1.full && c1.q.partCanFlg === '1' && c1.q.ccAmt === '20000' && c1.q.hashString === sha256(MID() + c1.q.ediDate + seed.pgInfo(get(x)).tid + KEY()), '부분 취소: partCanFlg 1 · ccAmt · hashString');
    const p2 = await seed.cancel(get(x), { reason: '나머지', by: '시험' });
    ok(p2.full && p2.amount === 30000, '나머지 금액 취소 → 전액 취소 완료');
    let t2 = null; try { await seed.cancel(get(x), { amount: 1, reason: 'x', by: '시험' }); } catch (e) { t2 = e; } ok(!!t2, '이미 전액 취소한 거래는 더 취소 안 됨'); }

  // 7) 결제통보
  { const x = mk(); ok(await seed.noti('1.2.3.4', { ordNo: x.order_no }) === 403, '결제통보: 허용 안 된 IP 거절');
    const a = auth(x); mode = { approval: 'http500', netCancel: 'fail' }; await seed.approve(a);   // 승인 응답을 놓친 주문
    const code = await seed.noti('13.125.71.243', { mid: MID(), ordNo: x.order_no, tid: a.tid, resultCd: '0000', goodsAmt: String(x.total), appNo: '777' });
    ok(code === 200 && get(x).status === 'paid', '결제통보: 놓친 승인을 결제 완료로 맞춤'); }

  console.log(`\n${fail ? `실패 ${fail}건` : '결제 시험 전부 통과'} (${pass}건)`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
