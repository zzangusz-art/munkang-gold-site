'use strict';
// 관리자 — 온라인몰(주문·회원·쿠폰·적립금·배너·상품 옵션·1:1 문의)
const express = require('express');
const { db, setSetting } = require('../db');
const cart = require('../lib/cart');
const memberLib = require('../lib/member');
const { now } = require('../lib/util');

const router = express.Router();
const n = (v, d = 0) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? d : Number(v));
const STATUS = ['pending', 'paid', 'ready', 'shipping', 'done', 'cancel', 'refund'];

// ── 회원 ──
router.get('/members', (req, res) => {
  const q = String(req.query.q || '').trim();
  const rows = q
    ? db.prepare('SELECT * FROM members WHERE name LIKE ? OR email LIKE ? OR phone LIKE ? ORDER BY id DESC LIMIT 200').all(`%${q}%`, `%${q}%`, `%${q}%`)
    : db.prepare('SELECT * FROM members ORDER BY id DESC LIMIT 200').all();
  res.json({
    rows: rows.map((m) => ({ ...m, pw_hash: undefined, orders: db.prepare('SELECT COUNT(*) c, IFNULL(SUM(total),0) t FROM orders WHERE member_id=?').get(m.id) })),
    total: db.prepare('SELECT COUNT(*) c FROM members').get().c,
  });
});
router.post('/members/:id/points', (req, res) => {
  const amount = n(req.body.amount);
  if (!amount) return res.status(400).json({ error: '금액을 입력해 주세요.' });
  memberLib.addPoints(Number(req.params.id), amount, String(req.body.reason || '관리자 조정').slice(0, 60), '');
  res.json({ ok: true, points: db.prepare('SELECT points FROM members WHERE id=?').get(req.params.id).points });
});
router.post('/members/:id/memo', (req, res) => { db.prepare('UPDATE members SET memo=? WHERE id=?').run(String(req.body.memo || '').slice(0, 500), req.params.id); res.json({ ok: true }); });

// ── 쿠폰 ──
router.get('/coupons', (req, res) => res.json(db.prepare('SELECT * FROM coupons ORDER BY id DESC').all()));
router.post('/coupons', (req, res) => {
  const b = req.body || {};
  const code = String(b.code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!code || !b.name) return res.status(400).json({ error: '쿠폰 번호와 이름을 입력해 주세요.' });
  const toTs = (d) => (d ? Math.floor(new Date(d + 'T00:00:00+09:00').getTime() / 1000) : null);
  if (b.id) {
    db.prepare('UPDATE coupons SET code=?,name=?,kind=?,value=?,min_total=?,starts_at=?,ends_at=?,usage_limit=?,active=? WHERE id=?')
      .run(code, b.name, b.kind === 'percent' ? 'percent' : 'amount', n(b.value), n(b.min_total), toTs(b.starts_at), toTs(b.ends_at), b.usage_limit ? n(b.usage_limit) : null, b.active ? 1 : 0, b.id);
  } else {
    db.prepare('INSERT INTO coupons (code,name,kind,value,min_total,starts_at,ends_at,usage_limit,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(code, b.name, b.kind === 'percent' ? 'percent' : 'amount', n(b.value), n(b.min_total), toTs(b.starts_at), toTs(b.ends_at), b.usage_limit ? n(b.usage_limit) : null, b.active === false ? 0 : 1, now());
  }
  res.json({ ok: true });
});
router.delete('/coupons/:id', (req, res) => { db.prepare('DELETE FROM coupons WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// ── 배너 ──
router.get('/banners', (req, res) => res.json(db.prepare('SELECT * FROM banners ORDER BY slot, sort, id').all()));
router.post('/banners', (req, res) => {
  const b = req.body || {};
  if (!b.image) return res.status(400).json({ error: '이미지를 올려 주세요.' });
  const vals = [b.slot || 'main', b.image, b.image_m || '', b.title || '', b.subtitle || '', b.btn_text || '', b.href || '', b.theme === 'light' ? 'light' : 'dark', n(b.sort), b.active === false ? 0 : 1];
  if (b.id) db.prepare('UPDATE banners SET slot=?,image=?,image_m=?,title=?,subtitle=?,btn_text=?,href=?,theme=?,sort=?,active=? WHERE id=?').run(...vals, b.id);
  else db.prepare('INSERT INTO banners (slot,image,image_m,title,subtitle,btn_text,href,theme,sort,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(...vals, now());
  res.json({ ok: true });
});
router.delete('/banners/:id', (req, res) => { db.prepare('DELETE FROM banners WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// ── 상품 옵션 ──
router.get('/products/:id/options', (req, res) => res.json(db.prepare('SELECT * FROM product_options WHERE product_id=? ORDER BY kind, sort, id').all(req.params.id)));
router.post('/products/:id/options', (req, res) => {
  const pid = Number(req.params.id);
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  db.prepare('DELETE FROM product_options WHERE product_id=?').run(pid);
  const ins = db.prepare('INSERT INTO product_options (product_id,kind,label,add_price,weight_mult,sort,active) VALUES (?,?,?,?,?,?,?)');
  rows.filter((r) => r && r.label).forEach((r, i) => ins.run(pid, String(r.kind || 'etc').slice(0, 20), String(r.label).slice(0, 60), n(r.add_price), r.weight_mult ? Number(r.weight_mult) : null, n(r.sort, i), r.active === false ? 0 : 1));
  res.json({ ok: true, count: rows.length });
});

// ── 1:1 문의 ──
router.get('/qna', (req, res) => res.json(db.prepare('SELECT * FROM qna ORDER BY id DESC LIMIT 200').all()));
router.post('/qna/:id', (req, res) => {
  db.prepare('UPDATE qna SET answer=?, answered_at=? WHERE id=?').run(String(req.body.answer || '').slice(0, 2000), now(), req.params.id);
  res.json({ ok: true });
});
router.delete('/qna/:id', (req, res) => { db.prepare('DELETE FROM qna WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// ── 매장 대시보드(시세·주문·회원) ──
router.get('/shop-dash', (req, res) => {
  const quotes = require('../lib/quotes');
  const { kstDate } = require('../lib/util');
  const traffic = require('../lib/traffic');
  const today = kstDate();
  const t0 = Math.floor(new Date(today + 'T00:00:00+09:00') / 1000);
  const d7 = t0 - 6 * 86400;
  const g = (sql, ...a2) => db.prepare(sql).get(...a2);
  const st = quotes.stats();
  res.json({
    today,
    quotes: { rows: st.rows.map((r) => ({ code: r.code, name: r.name, buy: r.buy, sell: r.sell, diff: r.diff, pct: r.pct })), updatedText: st.updatedText, source: require('../lib/settings').cfg('quote_source') },
    orders: {
      todayCount: g('SELECT COUNT(*) c FROM orders WHERE created_at>=?', t0).c,
      todaySum: g("SELECT IFNULL(SUM(total),0) t FROM orders WHERE created_at>=? AND status NOT IN ('cancel','refund')", t0).t,
      week: g('SELECT COUNT(*) c FROM orders WHERE created_at>=?', d7).c,
      weekSum: g("SELECT IFNULL(SUM(total),0) t FROM orders WHERE created_at>=? AND status NOT IN ('cancel','refund')", d7).t,
      byStatus: Object.fromEntries(db.prepare('SELECT status, COUNT(*) c FROM orders GROUP BY status').all().map((r) => [r.status, r.c])),
      recent: db.prepare('SELECT order_no,buyer_name,total,status,created_at,receive_method FROM orders ORDER BY id DESC LIMIT 6').all(),
    },
    members: {
      total: g('SELECT COUNT(*) c FROM members').c,
      week: g('SELECT COUNT(*) c FROM members WHERE created_at>=?', d7).c,
      points: g('SELECT IFNULL(SUM(points),0) t FROM members').t,
      buyers: g('SELECT COUNT(DISTINCT member_id) c FROM orders WHERE member_id IS NOT NULL').c,
      recent: db.prepare('SELECT name,email,created_at,points FROM members ORDER BY id DESC LIMIT 6').all(),
    },
    qna: { open: g("SELECT COUNT(*) c FROM qna WHERE answer IS NULL OR answer=''").c },
    inquiries: { new: g("SELECT COUNT(*) c FROM inquiries WHERE deleted_at IS NULL AND status='new'").c, today: g('SELECT COUNT(*) c FROM inquiries WHERE deleted_at IS NULL AND created_at>=?', t0).c },
    traffic: traffic.summary(7),
  });
});
router.get('/traffic', (req, res) => {
  const traffic = require('../lib/traffic');
  const days = Math.min(90, Math.max(1, Number(req.query.days) || 7));
  res.json({ ...traffic.summary(days), dims: traffic.dims(days) });
});
router.get('/traffic/drill', (req, res) => {
  const traffic = require('../lib/traffic');
  const days = Math.min(90, Math.max(1, Number(req.query.days) || 7));
  res.json(traffic.drill(String(req.query.type || ''), String(req.query.key || ''), days));
});

// ── 메인 FAQ(관리자 편집) ──
router.get('/home-faq', (req, res) => {
  const { getSetting } = require('../db');
  let rows = [];
  try { rows = JSON.parse(getSetting('home_faq_json') || '[]'); } catch (_) { rows = []; }
  if (!Array.isArray(rows) || !rows.length) {
    rows = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'seed', 'faq.json'), 'utf8')).slice(0, 6).map((f) => ({ q: f.q, a: f.a }));
  }
  res.json(rows);
});
router.post('/home-faq', (req, res) => {
  const rows = (Array.isArray(req.body.rows) ? req.body.rows : []).filter((r) => r && r.q && r.a)
    .map((r) => ({ q: String(r.q).slice(0, 200), a: String(r.a).slice(0, 2000) })).slice(0, 12);
  setSetting('home_faq_json', JSON.stringify(rows));
  res.json({ ok: true, count: rows.length });
});

// ── 쇼핑 설정 ──
const SHOP_KEYS = ['ship_delay_days', 'hidden_categories', 'bank_only_categories', 'bank_only_pure', 'shop_mode', 'max_product_price', 'card_max_amount', 'shipping_fee', 'free_ship_over', 'point_rate_pct', 'bank_info', 'popular_keywords', 'pg_client_key', 'pg_secret_key'];
router.get('/shop-settings', (req, res) => {
  const { getSetting } = require('../db');
  const settings = require('../lib/settings');
  const o = {};
  for (const k of SHOP_KEYS) o[k] = settings.cfg(k) ?? getSetting(k, '');
  res.json(o);
});
router.post('/shop-settings', (req, res) => {
  for (const k of SHOP_KEYS) if (k in (req.body || {})) setSetting(k, req.body[k]);
  res.json({ ok: true });
});

// ── 주문 알림(텔레그램·메일) ──
router.get('/notify', async (req, res) => { const { getSetting } = require('../db'); const N = require('../lib/notify'); res.json({ ...N.status(), bot: await N.bot(), chat: getSetting('notify_telegram_chat') || '', emailTo: getSetting('notify_email_to') || '', eventsRaw: getSetting('notify_events') || '' }); });
router.post('/notify', (req, res) => {
  const b = req.body || {};
  if ('chat' in b) setSetting('notify_telegram_chat', String(b.chat || '').split(',').map((s) => s.trim()).filter((s) => /^(-?\d{1,20}|@\w{5,32})$/.test(s)).join(','));
  if ('emailTo' in b) setSetting('notify_email_to', String(b.emailTo || '').split(',').map((s) => s.trim()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)).join(','));
  if ('events' in b) setSetting('notify_events', (Array.isArray(b.events) ? b.events : []).filter((k) => ['order', 'paid', 'check', 'inquiry', 'qna'].includes(k)).join(',') || 'none');
  res.json(require('../lib/notify').status());
});
router.post('/notify/test', async (req, res) => res.json(await require('../lib/notify').test(req.admin && (req.admin.name || req.admin.login_id))));
router.post('/notify/find-chats', async (req, res) => res.json(await require('../lib/notify').findChats()));

// ── 안내 페이지(교환·환불·배송 / 이용약관 / 개인정보처리방침) 직접 수정 ──
router.get('/pages', (req, res) => {
  const P = require('./pages-policy'); const { getSetting } = require('../db');
  res.json(Object.entries(P.PAGES).map(([key, [path, title]]) => { const d = P.defaults(key); const html = String(getSetting(`page_${key}_html`) || ''); const lead = String(getSetting(`page_${key}_lead`) || '');
    return { key, path, title, custom: !!(html.trim() || lead.trim()), html: html || d.inner, lead: lead || d.lead.replace(/&quot;/g, '"').replace(/&amp;/g, '&'), defHtml: d.inner, defLead: d.lead }; }));
});
router.post('/pages/:key', (req, res) => {
  const P = require('./pages-policy'); const key = req.params.key; if (!P.PAGES[key]) return res.status(404).json({ error: '없는 페이지입니다.' });
  const b = req.body || {};
  if (b.reset) { setSetting(`page_${key}_html`, ''); setSetting(`page_${key}_lead`, ''); return res.json({ ok: true, reset: true }); }
  const html = require('../lib/util').sanitizeHtml(String(b.html || '')).slice(0, 200000);
  if (!html.replace(/<[^>]+>/g, '').trim()) return res.status(400).json({ error: '본문이 비어 있습니다. 기본 문구로 되돌리려면 「기본 문구로 되돌리기」를 누르세요.' });
  setSetting(`page_${key}_html`, html); setSetting(`page_${key}_lead`, String(b.lead || '').slice(0, 500));
  res.json({ ok: true });
});

module.exports = { router };
