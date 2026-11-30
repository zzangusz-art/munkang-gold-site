'use strict';
// 관리자 — 홈(처리할 일)·결제 주문(기간·단계 보기, 주문 상세, 단계 처리, 송장, 엑셀) — 2026-11-19 잠스쿨 관리자 구조 참고
const express = require('express');
const { db } = require('../db');
const cart = require('../lib/cart');
const memberLib = require('../lib/member');
const settings = require('../lib/settings');
const { now, kstDate, addDays } = require('../lib/util');

const router = express.Router();
const COURIERS = ['CJ대한통운', '우체국택배', '한진택배', '롯데택배', '로젠택배', '경동택배', '퀵·직접 전달'];
const LABEL = { pending: '입금 대기', paid: '결제 완료', ready: '상품 준비 중', shipping: '배송 중', done: '배송 완료', cancel: '취소', refund: '환불' };
const dayStart = (d) => Math.floor(new Date(d + 'T00:00:00+09:00').getTime() / 1000);
const delayDays = () => Math.max(1, Number(settings.cfg('ship_delay_days')) || 10);

function log(orderId, admin, action, detail) {
  db.prepare('INSERT INTO order_logs (order_id, at, by_admin, action, detail) VALUES (?,?,?,?,?)')
    .run(orderId, now(), String((admin && (admin.name || admin.login_id)) || '시스템').slice(0, 40), action, String(detail || '').slice(0, 300));
}

// 기간 → [시작, 끝) 초
function periodRange(p, from, to) {
  const today = kstDate();
  if (p === 'today') return [dayStart(today), null];
  if (p === 'yesterday') return [dayStart(addDays(today, -1)), dayStart(today)];
  if (p === '7') return [dayStart(addDays(today, -6)), null];
  if (p === '30') return [dayStart(addDays(today, -29)), null];
  if (p === 'pick' && /^\d{4}-\d{2}-\d{2}$/.test(from || '')) return [dayStart(from), /^\d{4}-\d{2}-\d{2}$/.test(to || '') ? dayStart(addDays(to, 1)) : null];
  return [null, null];   // 전체 기간
}

// 단계 필터
const STAGES = {
  all: "NOT (pay_method IN ('card','kakaopay','npay') AND paid_at IS NULL AND status IN ('pending','cancel'))",   // 결제 시도만 하고 끝내지 않은 카드 주문 제외
  tried: "pay_method IN ('card','kakaopay','npay') AND paid_at IS NULL AND status IN ('pending','cancel')",
  todo: "status IN ('paid','ready')",
  pending: "status='pending'",
  paid: "status='paid'",
  ready: "status='ready'",
  shipping: "status='shipping'",
  done: "status='done'",
  claim: "status IN ('cancel','refund') AND NOT (pay_method IN ('card','kakaopay','npay') AND paid_at IS NULL)",
};
const delayedSql = () => `status IN ('paid','ready') AND IFNULL(paid_at, created_at) < ${now() - delayDays() * 86400}`;

function buildWhere(q) {
  const [s, e] = periodRange(String(q.period || '30'), q.from, q.to);
  const w = []; const a = [];
  if (s) { w.push('created_at>=?'); a.push(s); }
  if (e) { w.push('created_at<?'); a.push(e); }
  return { w, a };
}

router.get('/orders', (req, res) => {
  const { w, a } = buildWhere(req.query);
  const stage = String(req.query.stage || 'all');
  const base = w.length ? w.join(' AND ') : '1=1';
  const counts = {};
  for (const [k, sql] of Object.entries(STAGES)) counts[k] = db.prepare(`SELECT COUNT(*) c FROM orders WHERE ${base} AND (${sql})`).get(...a).c;
  counts.delayed = db.prepare(`SELECT COUNT(*) c FROM orders WHERE ${base} AND ${delayedSql()}`).get(...a).c;
  let where = `${base} AND (${stage === 'delayed' ? delayedSql() : (STAGES[stage] || STAGES.all)})`;
  const args = [...a];
  const qs = String(req.query.q || '').trim();
  if (qs) {
    where += ' AND (order_no LIKE ? OR buyer_name LIKE ? OR buyer_phone LIKE ? OR receiver_name LIKE ? OR receiver_phone LIKE ? OR tracking_no LIKE ? OR id IN (SELECT order_id FROM order_items WHERE name LIKE ?))';
    for (let i = 0; i < 7; i++) args.push(`%${qs}%`);
  }
  const rows = db.prepare(`SELECT * FROM orders WHERE ${where} ORDER BY created_at DESC LIMIT 500`).all(...args)
    .map((o) => ({ ...o, src_text: (() => { const sx = require('../lib/order-source').parse(o.src_json); return sx ? require('../lib/order-source').srcText(sx.last) : ''; })(), fail_msg: (require('../lib/seedpay').pgInfo(o).fail || {}).msg || '', items: cart.orderItems(o.id), delayed: ['paid', 'ready'].includes(o.status) && (o.paid_at || o.created_at) < now() - delayDays() * 86400 }));
  const paidSum = db.prepare(`SELECT COUNT(*) c, IFNULL(SUM(total),0) t FROM orders WHERE ${base} AND paid_at IS NOT NULL AND status NOT IN ('cancel','refund')`).get(...a);
  res.json({ rows, counts, paid: paidSum, delayDays: delayDays(), couriers: COURIERS, labels: LABEL });
});

router.get('/orders/export.csv', (req, res) => {
  const ids = String(req.query.ids || '').split(',').map(Number).filter(Boolean);
  let rows;
  if (ids.length) rows = db.prepare(`SELECT * FROM orders WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at`).all(...ids);
  else { const { w, a } = buildWhere(req.query); rows = db.prepare(`SELECT * FROM orders WHERE ${w.length ? w.join(' AND ') : '1=1'} AND status IN ('paid','ready') ORDER BY created_at`).all(...a); }
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['주문번호', '주문일시', '단계', '받는 분', '받는 분 연락처', '우편번호', '주소', '상세 주소', '배송 메모', '상품', '수량', '결제 금액', '주문하신 분', '주문자 연락처', '수령 방법', '택배사', '송장번호', '결제 수단', '유입 경로'];
  const lines = rows.map((o) => {
    const items = cart.orderItems(o.id);
    const dt = new Date(o.created_at * 1000).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16);
    return [o.order_no, dt, LABEL[o.status] || o.status, o.receiver_name || o.buyer_name, o.receiver_phone || o.buyer_phone, o.zipcode, o.addr1, o.addr2, o.memo,
      items.map((i) => `${i.name}${i.option_text ? ' (' + i.option_text + ')' : ''}`).join(' / '), items.reduce((s, i) => s + i.qty, 0), o.total,
      o.buyer_name, o.buyer_phone, o.receive_method === 'pickup' ? '매장 수령' : '택배', o.courier, o.tracking_no, { bank: '무통장', card: '카드', kakaopay: '카카오페이', npay: '네이버페이' }[o.pay_method] || o.pay_method, (() => { const sx = require('../lib/order-source').parse(o.src_json); return sx ? require('../lib/order-source').srcText(sx.last) : ''; })()].map(cell).join(',');
  });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('문강금은_주문_' + kstDate() + '.csv')}`);
  res.send('﻿' + [head.map(cell).join(','), ...lines].join('\r\n'));
});

router.get('/orders/:id', (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!o) return res.status(404).json({ error: '주문을 찾을 수 없습니다.' });
  const member = o.member_id ? db.prepare('SELECT id,name,email,phone,points FROM members WHERE id=?').get(o.member_id) : null;
  const toss = require('../lib/toss');
  res.json({
    pg: (() => { const p = require('../lib/seedpay').pgInfo(o); return { pg: p.pg || '', tid: p.tid || '', authCode: p.authCode || '', cardName: p.cardName || '', cardNo: p.cardNo || '', quota: p.quota || '', device: p.device || '', env: p.env || '', fail: p.fail || null, refunded: p.refunded || 0 }; })(),
    src: require('../lib/order-source').parse(o.src_json),
    track: o.tracking_no ? require('../lib/courier').trackUrl(o.courier, o.tracking_no) : '',
    order: { ...o, delayed: ['paid', 'ready'].includes(o.status) && (o.paid_at || o.created_at) < now() - delayDays() * 86400 },
    items: cart.orderItems(o.id), member,
    logs: db.prepare('SELECT * FROM order_logs WHERE order_id=? ORDER BY at DESC, id DESC').all(o.id),
    couriers: COURIERS, labels: LABEL, tossLive: toss.enabled() && !toss.isTest(),
  });
});

// 단계 처리 — act: confirm(입금 확인) · prepare(발주 확인) · ship(송장 저장·발송) · tracking(송장 고치기) · done(배송 완료) · back(한 단계 되돌리기) · cancel(취소) · refund(환불) · memo
async function act(o, b, admin) {
  const t = now();
  const set = (sql, ...v) => db.prepare(`UPDATE orders SET ${sql}, updated_at=? WHERE id=?`).run(...v, t, o.id);
  const a = String(b.act || '');
  if (a === 'memo') { set('admin_memo=?', String(b.admin_memo || '').slice(0, 1000)); log(o.id, admin, '관리자 메모', '메모 저장'); return; }
  if (a === 'confirm') {
    if (o.status !== 'pending') throw new Error('입금 대기 주문만 입금 확인할 수 있습니다.');
    cart.markPaid(o, {}); log(o.id, admin, '입금 확인', `${(o.total || 0).toLocaleString('ko-KR')}원`); return;
  }
  if (a === 'prepare') {
    if (o.status !== 'paid') throw new Error('결제 완료 주문만 발주 확인할 수 있습니다.');
    set("status='ready', ready_at=?", t); log(o.id, admin, '발주 확인', '상품 준비 중으로'); return;
  }
  if (a === 'ship' || a === 'tracking') {
    const courier = String(b.courier || '').slice(0, 30), no = String(b.tracking_no || '').replace(/[^\dA-Za-z-]/g, '').slice(0, 40);
    if (a === 'ship') {
      if (!['paid', 'ready'].includes(o.status)) throw new Error('결제 완료·상품 준비 중 주문만 발송 처리할 수 있습니다.');
      if (o.receive_method !== 'pickup' && (!courier || (!no && courier !== '퀵·직접 전달'))) throw new Error('택배사와 송장번호를 넣어 주세요.');
      set("status='shipping', courier=?, tracking_no=?, shipped_at=?, ready_at=IFNULL(ready_at, ?)", courier, no, t, t);
      log(o.id, admin, o.receive_method === 'pickup' ? '수령 준비 완료' : '발송 처리', [courier, no].filter(Boolean).join(' ')); return;
    }
    set('courier=?, tracking_no=?', courier, no); log(o.id, admin, '송장 고치기', [courier, no].filter(Boolean).join(' ')); return;
  }
  if (a === 'done') {
    if (o.status !== 'shipping') throw new Error('배송 중 주문만 완료 처리할 수 있습니다.');
    set("status='done', done_at=?", t); log(o.id, admin, o.receive_method === 'pickup' ? '수령 완료' : '배송 완료', ''); return;
  }
  if (a === 'back') {
    const prev = { ready: ['paid', 'ready_at=NULL'], shipping: ['ready', 'shipped_at=NULL'], done: ['shipping', 'done_at=NULL'] }[o.status];
    if (!prev) throw new Error('이 단계에서는 되돌릴 수 없습니다.');
    set(`status='${prev[0]}', ${prev[1]}`); log(o.id, admin, '한 단계 되돌리기', `${LABEL[o.status]} → ${LABEL[prev[0]]}`); return;
  }
  if (a === 'cancel') {
    if (o.status !== 'pending') throw new Error('결제 전(입금 대기) 주문만 취소할 수 있습니다. 결제된 주문은 환불을 쓰세요.');
    cart.cancelUnpaid(o, String(b.reason || '관리자 취소'));
    db.prepare('UPDATE orders SET canceled_at=? WHERE id=?').run(t, o.id);
    log(o.id, admin, '주문 취소', b.reason || ''); return;
  }
  if (a === 'refund') {
    if (!['paid', 'ready', 'shipping', 'done'].includes(o.status)) throw new Error('결제된 주문만 환불할 수 있습니다.');
    const reason = String(b.reason || '').trim().slice(0, 100);
    if (!reason) throw new Error('환불 사유를 적어 주세요.');
    let how = '계좌 환불(직접 송금)';
    const seedInfo = require('../lib/seedpay').pgInfo(o);
    if (seedInfo.pg === 'seed' && seedInfo.tid) {
      await require('../lib/seedpay').cancel(o, { reason, by: (admin && (admin.name || admin.login_id)) || '관리자' });
      how = `${{ card: '카드', kakaopay: '카카오페이', npay: '네이버페이' }[o.pay_method] || '카드'} 결제 취소(씨드페이먼츠)`;
    } else if (o.pay_method === 'card' && o.pay_key) {
      const toss = require('../lib/toss');
      if (!toss.enabled()) throw new Error('토스페이먼츠 키가 없어 카드 결제를 취소할 수 없습니다.');
      await toss.cancel(o.pay_key, reason);
      how = '카드 결제 취소(토스페이먼츠)';
    }
    set("status='refund', canceled_at=?", t);
    if (o.coupon_code) db.prepare('UPDATE coupons SET used_count=MAX(0, used_count-1) WHERE code=?').run(o.coupon_code);
    if (o.member_id && o.point_used) memberLib.addPoints(o.member_id, o.point_used, '환불 적립금 환원', o.order_no);
    if (o.member_id && o.point_earned && o.paid_at) memberLib.addPoints(o.member_id, -o.point_earned, '환불 적립 회수', o.order_no);
    log(o.id, admin, '환불', `${how} · ${reason}`); return;
  }
  throw new Error('알 수 없는 처리입니다.');
}

router.post('/orders/:id/act', async (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!o) return res.status(404).json({ error: '주문을 찾을 수 없습니다.' });
  try { await act(o, req.body || {}, req.admin); res.json({ ok: true }); }
  catch (e) { res.status(400).json({ error: e.message }); }
});

// 여러 주문 한 번에 — 발주 확인·배송 완료
router.post('/orders-bulk', async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter(Boolean).slice(0, 300);
  const a = req.body.act === 'done' ? 'done' : 'prepare';
  let ok = 0; const errors = [];
  for (const id of ids) {
    const o = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
    try { await act(o, { act: a }, req.admin); ok++; } catch (e) { errors.push(`${o ? o.order_no : id}: ${e.message}`); }
  }
  res.json({ ok, errors });
});

// 송장 일괄 입력 — 한 줄에 "주문번호 송장번호" 또는 "주문번호,택배사,송장번호"
router.post('/orders-tracking', async (req, res) => {
  const lines = String(req.body.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 500);
  const def = String(req.body.courier || COURIERS[0]);
  let ok = 0; const errors = [];
  for (const line of lines) {
    const p = line.split(/[\t,]+|\s+/).filter(Boolean);
    const o = db.prepare('SELECT * FROM orders WHERE order_no=?').get(p[0]);
    if (!o) { errors.push(`${p[0]}: 주문번호 없음`); continue; }
    const courier = p.length >= 3 ? p[1] : def, no = p.length >= 3 ? p[2] : p[1];
    try { await act(o, { act: ['paid', 'ready'].includes(o.status) ? 'ship' : 'tracking', courier, tracking_no: no }, req.admin); ok++; } catch (e) { errors.push(`${p[0]}: ${e.message}`); }
  }
  res.json({ ok, errors });
});

// ── 홈: 처리할 일·오늘 숫자·14일 흐름 ──
router.get('/home-dash', (req, res) => {
  const traffic = require('../lib/traffic');
  const quotes = require('../lib/quotes');
  const today = kstDate(), y = addDays(today, -1);
  const t0 = dayStart(today), ty = dayStart(y);
  const g = (sql, ...a) => db.prepare(sql).get(...a);
  const human = (from, to) => g("SELECT IFNULL(SUM(count),0) c FROM pageviews WHERE agent='human' AND date>=? AND date<=?", from, to).c;
  const paidIn = (s, e) => g("SELECT COUNT(*) c, IFNULL(SUM(total),0) t FROM orders WHERE paid_at>=? AND paid_at<? AND status NOT IN ('cancel','refund')", s, e);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  const series = days.map((d) => {
    const s = dayStart(d), e = s + 86400;
    const p = paidIn(s, e);
    return { date: d, visits: human(d, d), paid: p.t, orders: p.c };
  });
  const st = quotes.stats();
  const tr7 = traffic.summary(7);
  res.json({
    today, name: (req.admin && req.admin.name) || '',
    kpi: {
      visitsToday: human(today, today), visitsYesterday: human(y, y),
      visits7: human(addDays(today, -6), today), visitsPrev7: human(addDays(today, -13), addDays(today, -7)),
      paidToday: paidIn(t0, t0 + 86400), paidYesterday: paidIn(ty, t0),
      toShip: g("SELECT COUNT(*) c FROM orders WHERE status IN ('paid','ready')").c,
    },
    todo: {
      pending: g("SELECT COUNT(*) c FROM orders WHERE status='pending' AND pay_method='bank'").c,
      paid: g("SELECT COUNT(*) c FROM orders WHERE status='paid'").c,
      ready: g("SELECT COUNT(*) c FROM orders WHERE status='ready'").c,
      delayed: g(`SELECT COUNT(*) c FROM orders WHERE ${delayedSql()}`).c,
      qna: g("SELECT COUNT(*) c FROM qna WHERE answer IS NULL OR answer=''").c,
      inquiries: g("SELECT COUNT(*) c FROM inquiries WHERE deleted_at IS NULL AND status='new'").c,
      quoteAge: require('../lib/content/generate').quotesAgeDays(),
    },
    series,
    recent: db.prepare("SELECT id, order_no, buyer_name, total, status, paid_at, created_at FROM orders WHERE paid_at IS NOT NULL AND paid_at>=? ORDER BY paid_at DESC LIMIT 5").all(t0 - 13 * 86400)
      .map((o) => ({ ...o, items: cart.orderItems(o.id).map((i) => i.name) })),
    channels: tr7.channels.slice(0, 5), channelTotal: tr7.total,
    gold: (() => { const r = st.rows.find((x) => x.code === 'au999') || {}; return { buy: r.buy, sell: r.sell, diff: r.diff, updated: st.updatedText, source: settings.cfg('quote_source') }; })(),
    members: { total: g('SELECT COUNT(*) c FROM members').c, today: g('SELECT COUNT(*) c FROM members WHERE created_at>=?', t0).c },
  });
});

// ── 결제(씨드페이먼츠) 설정 — 총괄 관리자만(roles: 업체 계정 목록에 없음)
router.get('/pay/status', (req, res) => res.json(require('../lib/seedpay').status()));
router.post('/pay/probe', async (req, res) => { try { res.json(await require('../lib/seedpay').probe(true)); } catch (e) { res.status(500).json({ error: e.message }); } });
router.post('/pay/enable', async (req, res) => {
  const seed = require('../lib/seedpay');
  const on = !!(req.body && req.body.on);
  if (on) { if (!seed.keySet()) return res.status(400).json({ error: '상점키(SEEDPAY_MERCHANT_KEY)가 없습니다.' }); const p = await seed.probe(true); if (p.verdict !== 'ok') return res.status(400).json({ error: '결제 서버 연결 점검이 통과하지 않아 켤 수 없습니다(' + p.verdict + ').' }); }
  require('../db').setSetting('seedpay_enabled', on ? '1' : '0');
  res.json(seed.status());
});

module.exports = { router, LABEL };
