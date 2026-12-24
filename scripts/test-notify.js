'use strict';
// 주문 알림 시험(가짜 텔레그램 서버) — 실제 봇·메일 없이 무통장 주문·결제 완료·확인 필요·예약 문의 알림 흐름을 확인
//   실행: node scripts/test-notify.js   (임시 DATA_DIR — 운영 DB 와 무관)
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mk-notify-')); process.env.NODE_ENV = 'test'; process.env.DISABLE_SCHEDULER = '1';
process.env.NOTIFY_TELEGRAM_TOKEN = 'TEST:TOKEN';
const got = [];
const srv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
  const m = req.url.split('/').pop(); const j = b ? JSON.parse(b) : {}; got.push({ m, j });
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(m === 'getUpdates' ? { ok: true, result: [{ message: { chat: { id: 123456789, type: 'private', first_name: '사장님' } } }] } : { ok: true, result: {} }));
}); });
let pass = 0, fail = 0; const ok = (c, n) => { if (c) { pass++; console.log('✔', n); } else { fail++; console.log('✘', n); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  process.env.NOTIFY_TELEGRAM_API = `http://127.0.0.1:${srv.address().port}`;
  const { db, setSetting } = require('../db');
  const N = require('../lib/notify');
  ok(N.status().telegram.token && N.status().telegram.chats === 0, '토큰만 있고 대화방 없음 → 대화방 필요');
  N.orderPlaced({ id: 1, order_no: 'X', pay_method: 'bank', total: 1000 }); await wait(200);
  ok(!got.some((g) => g.m === 'sendMessage'), '대화방이 없으면 보내지 않음');
  const f = await N.findChats(); ok(f.ok && f.chats[0].id === '123456789', '대화방 찾기(getUpdates)');
  setSetting('notify_telegram_chat', '123456789');
  const now = Math.floor(Date.now() / 1000);
  const oid = db.prepare("INSERT INTO orders (order_no,buyer_name,buyer_phone,receive_method,pay_method,items_total,total,status,created_at,updated_at) VALUES ('261224-0001','홍길동','010-1234-5678','delivery','bank',198800,202800,'pending',?,?)").run(now, now).lastInsertRowid;
  db.prepare("INSERT INTO order_items (order_id,name,option_text,unit_price,qty) VALUES (?,?,?,?,1)").run(oid, '순금 골드바 1g', '', 198800);
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(oid);
  N.orderPlaced(o); await wait(300);
  const m1 = got.filter((g) => g.m === 'sendMessage').pop();
  ok(m1 && /새 주문 · 입금 대기/.test(m1.j.text) && /261224-0001/.test(m1.j.text) && /순금 골드바 1g/.test(m1.j.text) && /202,800원/.test(m1.j.text), '무통장 주문 알림: 주문번호·상품·금액');
  ok(m1 && !/010-1234-5678|홍길동/.test(m1.j.text), '알림에 이름·전화번호 없음');
  ok(m1 && /admin\/#\/orders\//.test(m1.j.text), '관리자 주문 링크');
  N.orderPaid({ ...o, pay_method: 'card' }); await wait(300);
  ok(/새 결제 주문/.test(got.filter((g) => g.m === 'sendMessage').pop().j.text), '카드 결제 완료 알림');
  N.orderCheck(o, '승인 응답 없음'); await wait(300);
  ok(/결제 확인 필요/.test(got.filter((g) => g.m === 'sendMessage').pop().j.text), '결제 확인 필요 알림');
  N.inquiry({ kind: 'sell', item: '14k 반지', weight: '약 6푼', message: '방문 예정' }); await wait(300);
  ok(/새 예약·문의 · 금·은 팔기/.test(got.filter((g) => g.m === 'sendMessage').pop().j.text), '예약·문의 알림');
  setSetting('notify_events', 'paid'); const before = got.length;
  N.inquiry({ kind: 'buy' }); await wait(300);
  ok(got.length === before, '알림 종류에서 끈 것은 보내지 않음');
  N.orderPlaced({ ...o, pay_method: 'card' }); await wait(200);
  ok(got.length === before, '카드 주문 접수 시점에는 보내지 않음(승인 후 결제 완료 알림)');
  const t = await N.test('시험'); ok(t.ok && /보냄/.test(t.telegram), '시험 알림 보내기');
  console.log(`\n${fail ? `실패 ${fail}건` : '알림 시험 전부 통과'} (${pass}건)`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
