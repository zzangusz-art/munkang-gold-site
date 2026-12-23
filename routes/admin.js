'use strict';
// 관리자 API — 로그인 · 대시보드 · 시세(수동/엑셀/국제시세) · 제품 · 콘텐츠 · 자동발행 · 문의 · 후기·영상 · 리포트 · 계획 · 스크린샷 · 설정
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { db, DATA_DIR, getSetting, setSetting } = require('../db');
const auth = require('../lib/auth');
const quotes = require('../lib/quotes');
const spot = require('../lib/spot');
const { now, kstDate, slugify, sanitizeHtml, truncate, stripHtml } = require('../lib/util');
const crypto = require('crypto');
const settings = require('../lib/settings');
const providers = require('../lib/providers');
const inblog = require('../lib/inblog');
const { generateOne, pushToInblog, TYPE_LABEL } = require('../lib/content/generate');
const templates = require('../lib/content/templates');
const scheduler = require('../lib/scheduler');
const report = require('../lib/report');
const audit = require('../lib/audit');
const analytics = require('../lib/analytics');
const shot = require('../lib/screenshot');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
let auditRunner = null; function setAuditRunner(fn) { auditRunner = fn; }

// ── 인증 ──
router.post('/login', (req, res) => {
  const token = auth.login(req.body?.id, req.body?.pw);
  if (!token) return res.status(401).json({ error: '아이디 또는 비밀번호가 올바르지 않습니다.' });
  res.cookie(auth.COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure || req.headers['x-forwarded-proto'] === 'https', maxAge: 12 * 3600 * 1000 });
  res.json({ ok: true });
});
router.post('/logout', (req, res) => { res.clearCookie(auth.COOKIE); res.json({ ok: true }); });
router.use(auth.requireAdmin);
router.use(require('./admin-orders').router); // 홈·결제 주문(상세·단계·송장·엑셀)
router.use(require('./admin-shop').router);  // 주문·회원·쿠폰·배너·옵션·1:1 문의
router.get('/me', (req, res) => res.json({ admin: req.admin }));
router.post('/password', (req, res) => {
  const pw = String(req.body?.pw || '');
  if (pw.length < 8) return res.status(400).json({ error: '새 비밀번호는 8자 이상으로 넣어 주세요.' });
  const me = require('../db').db.prepare('SELECT * FROM admins WHERE id=?').get(req.admin.id);
  if (!me || !require('bcryptjs').compareSync(String(req.body?.cur || ''), me.pw_hash)) return res.status(400).json({ error: '지금 비밀번호가 맞지 않습니다.' });
  auth.changePw(req.admin.id, pw); res.json({ ok: true });
});

// ── 대시보드 ──
router.get('/dashboard', (req, res) => {
  const q = (sql, ...a) => db.prepare(sql).get(...a);
  const today = kstDate(); const wk = report.currentWeek(); const t0 = Math.floor(new Date(today + 'T00:00:00+09:00') / 1000);
  const st = quotes.stats();
  res.json({
    today, week: wk, kickoff: report.kickoff(), range: report.weekRange(wk),
    inquiries: { new: q("SELECT COUNT(*) c FROM inquiries WHERE deleted_at IS NULL AND status='new'").c, total: q('SELECT COUNT(*) c FROM inquiries WHERE deleted_at IS NULL').c, today: q('SELECT COUNT(*) c FROM inquiries WHERE deleted_at IS NULL AND created_at>=?', t0).c },
    posts: { published: q("SELECT COUNT(*) c FROM posts WHERE kind='blog' AND status='published'").c, drafts: q("SELECT COUNT(*) c FROM posts WHERE kind='blog' AND status='draft'").c, inblog: q("SELECT COUNT(*) c FROM posts WHERE inblog_status='published'").c, inblogErr: q("SELECT COUNT(*) c FROM posts WHERE inblog_status='error'").c, today: q("SELECT COUNT(*) c FROM posts WHERE kind='blog' AND created_at>=?", t0).c },
    products: { total: q('SELECT COUNT(*) c FROM products').c, withBody: q("SELECT COUNT(*) c FROM products WHERE body_html IS NOT NULL AND body_html<>''").c },
    quotes: { gold: st.gold, silver: st.silver, lastUpdated: st.lastUpdated, updatedText: st.updatedText, updates: q("SELECT COUNT(*) c FROM quote_updates WHERE source<>'seed'").c, spot: quotes.spot(), autoSpot: getSetting('auto_quote_from_spot', '0') === '1' },
    scheduler: scheduler.status(), llm: { available: providers.llmAvailable(), ...providers.getLlmConfig(), apiKey: undefined }, inblog: { enabled: inblog.enabled(), push: getSetting('inblog_push', '1') === '1', url: settings.cfg('inblog_url') },
    audit: audit.latest() ? { score: audit.latest().score, date: audit.latest().date } : null,
    traffic: analytics.summary(report.weekRange(wk).start, today),
    plan: db.prepare('SELECT week, COUNT(*) n, SUM(done) d FROM plan_tasks GROUP BY week ORDER BY week').all(),
    reports: db.prepare('SELECT id, week, kind, title, created_at FROM reports ORDER BY created_at DESC LIMIT 5').all(),
  });
});

// ── 시세 ──
router.get('/quotes', (req, res) => res.json({ rows: quotes.list(), base: quotes.BASE, spot: quotes.spot(), spotHistory: spot.history(30), updates: db.prepare('SELECT * FROM quote_updates ORDER BY id DESC LIMIT 30').all(), live: require('../lib/live').status(), settings: { quote_source: settings.cfg('quote_source'), live_interval_min: settings.cfg('live_interval_min'), live_buy_adj_pct: settings.cfg('live_buy_adj_pct'), live_sell_adj_pct: settings.cfg('live_sell_adj_pct'), auto_quote_from_spot: settings.cfg('auto_quote_from_spot'), spot_buy_spread_pct: settings.cfg('spot_buy_spread_pct'), spot_sell_spread_pct: settings.cfg('spot_sell_spread_pct'), spot_fetch: settings.cfg('spot_fetch'), margin_pct: settings.cfg('margin_pct'), quote_note: settings.cfg('quote_note'), k14_pure_factor: settings.cfg('k14_pure_factor'), k18_weight_factor: settings.cfg('k18_weight_factor'), k18_pure_factor: settings.cfg('k18_pure_factor') } }));
router.post('/quotes', (req, res) => {
  // body: { rows: [{code, buy, sell, note}] } 또는 단건 {code, name, metal, purity, buy, sell}
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [req.body || {}];
  const clean = rows.filter(r => r && r.code).map(r => ({ code: String(r.code).trim().toLowerCase().replace(/[^a-z0-9_-]/g, ''), name: r.name, metal: r.metal, purity: r.purity, buy: r.buy === '' || r.buy == null ? null : Number(r.buy), sell: r.sell === '' || r.sell == null ? null : Number(r.sell), note: r.note || '', sort: r.sort != null && r.sort !== '' ? Number(r.sort) : undefined }));
  if (!clean.length) return res.status(400).json({ error: '입력 확인' });
  const n = quotes.upsertRows(clean); quotes.logUpdate('manual', { rows: n, by: req.admin.login_id, detail: clean.map(c => `${c.code}:${c.buy ?? '-'}/${c.sell ?? '-'}`).join(', ').slice(0, 300) });
  res.json({ ok: true, rows: n });
});
router.delete('/quotes/:code', (req, res) => { db.prepare('DELETE FROM quotes WHERE code=?').run(req.params.code); res.json({ ok: true }); });
router.get('/quotes/template.xlsx', (req, res) => { res.setHeader('Content-Disposition', 'attachment; filename="munkang-quotes-template.xlsx"'); res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(quotes.buildTemplate()); });
router.post('/quotes/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: '파일이 없습니다.' });
  const { rows, errors } = quotes.parseWorkbook(req.file.buffer);
  if (!rows.length) return res.status(400).json({ error: '읽을 수 있는 시세 행이 없습니다. 양식(코드·매입가·판매가 열)을 확인하세요.', errors });
  if (req.body?.dry === '1') return res.json({ preview: rows, count: rows.length, errors });
  const n = quotes.upsertRows(rows);
  const fname = Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 120);
  quotes.logUpdate('excel', { filename: fname, rows: n, by: req.admin.login_id, detail: JSON.stringify(errors.slice(0, 10)) });
  try { fs.writeFileSync(path.join(DATA_DIR, 'uploads', `${kstDate()}-${Date.now()}-${fname.replace(/[^\w.가-힣-]/g, '_')}`), req.file.buffer); } catch (_) { /* no-op */ }
  res.json({ ok: true, rows: n, errors });
});
router.post('/quotes/live/refresh', async (req, res) => { const r = await require('../lib/live').refresh({ force: true, by: req.admin.login_id }); if (!r.ok) return res.status(502).json({ error: r.error || '시세 수집 실패' }); res.json({ ok: true, changed: r.changed, officialAt: r.officialAt, rows: quotes.list() }); });
router.post('/videos/sync', async (req, res) => { const r = await require('../lib/youtube').sync(); if (!r.ok) return res.status(502).json({ error: r.error || '동기화 실패' }); res.json(r); });
router.post('/quotes/spot/refresh', async (req, res) => { try { const r = await spot.refresh(); if (!r.ok && !r.skipped) return res.status(502).json({ error: r.error, partial: r.partial }); res.json({ ok: true, spot: quotes.spot(), fetched: r }); } catch (e) { res.status(500).json({ error: e.message }); } });
router.post('/quotes/spot/apply', (req, res) => { const n = quotes.applySpotToQuotes(req.admin.login_id); if (!n) return res.status(400).json({ error: '국제 시세가 없습니다. 먼저 조회하세요.' }); res.json({ ok: true, rows: n, quotes: quotes.list() }); });
router.post('/quotes/settings', (req, res) => { const b = req.body || {}; for (const k of ['quote_source', 'live_interval_min', 'live_buy_adj_pct', 'live_sell_adj_pct', 'auto_quote_from_spot', 'spot_buy_spread_pct', 'spot_sell_spread_pct', 'spot_fetch', 'margin_pct', 'labor_default', 'quote_note', 'k14_pure_factor', 'k18_weight_factor', 'k18_pure_factor']) if (k in b) setSetting(k, b[k]); res.json({ ok: true }); });

// ── 제품 ──
router.get('/karat', (req, res) => { const g = quotes.byCode('au999'); res.json({ factors: quotes.karatFactors(), pureSell: g ? (g.sell || g.buy) : null }); });
router.get('/products', (req, res) => res.json(db.prepare("SELECT id,slug,category,name,metal,purity,weight_g,quote_code,labor,margin_pct,price_fixed,badge,featured,ready_today,bank_only,karat_option,stone_json,section_tag,sort,status,ai_generated,updated_at,image,shipping_fee,stock,(SELECT COUNT(*) FROM product_options o WHERE o.product_id=products.id) opt_count,(body_html IS NOT NULL AND body_html<>'') has_body FROM products ORDER BY sort, id").all().map(p => ({ ...p, price: quotes.productPrice(p).price }))));
router.get('/products/:id', (req, res) => { const p = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id); if (!p) return res.status(404).json({ error: 'not found' }); res.json({ ...p, price: quotes.productPrice(p) }); });
// 상품 저장(편집 화면) — 사진 여러 장·상세 이미지·상품별 배송비·재고까지
const pnum = (v) => (v === '' || v == null) ? null : Number(v);
const urlList = (v) => { let a = v; if (typeof a === 'string') { try { a = JSON.parse(a || '[]'); } catch (_) { a = []; } } return (Array.isArray(a) ? a : []).map((u) => String(u || '').trim()).filter((u) => /^(\/uploads\/products\/|\/img\/|https:\/\/)/.test(u)).slice(0, 60); };
router.post('/products', (req, res) => {
  const b = req.body || {}; if (!b.name || !b.category) return res.status(400).json({ error: '상품명과 분류를 넣어 주세요.' }); const ts = now();
  let slug = String(b.slug || '').trim() || slugify(b.name, 'p-' + ts.toString(36));
  const dup = db.prepare('SELECT id FROM products WHERE slug=?').get(slug); if (dup && String(dup.id) !== String(b.id || '')) slug = slug + '-' + ts.toString(36).slice(-4);
  const imgs = urlList(b.images_json); const image = imgs[0] || String(b.image || '');
  if (image && !imgs.length) imgs.push(image);
  let faq = '[]'; try { faq = JSON.stringify((JSON.parse(b.faq_json || '[]') || []).filter((x) => x && x.q && x.a).map((x) => ({ q: String(x.q).slice(0, 300), a: String(x.a).slice(0, 2000) }))); } catch (_) { return res.status(400).json({ error: '자주 묻는 질문 형식이 맞지 않습니다.' }); }
  const vals = [slug, b.category, String(b.name).slice(0, 120), b.metal || 'gold', b.purity || '999.9', pnum(b.weight_g), b.quote_code || '', Number(b.labor) || 0, pnum(b.margin_pct), pnum(b.price_fixed), b.summary || '', sanitizeHtml(b.body_html || ''), faq, image, b.badge || '', b.featured ? 1 : 0, Number(b.sort) || 0, b.status === 'draft' ? 'draft' : 'published', b.ready_today ? 1 : 0, b.karat_option ? 1 : 0, b.stone_json || '[]', b.section_tag || null, pnum(b.shipping_fee), JSON.stringify(urlList(b.detail_images)), JSON.stringify(imgs), pnum(b.stock), b.bank_only ? 1 : 0, ts];
  const cols = 'slug=?,category=?,name=?,metal=?,purity=?,weight_g=?,quote_code=?,labor=?,margin_pct=?,price_fixed=?,summary=?,body_html=?,faq_json=?,image=?,badge=?,featured=?,sort=?,status=?,ready_today=?,karat_option=?,stone_json=?,section_tag=?,shipping_fee=?,detail_images=?,images_json=?,stock=?,bank_only=?,updated_at=?';
  if (b.id) { db.prepare(`UPDATE products SET ${cols} WHERE id=?`).run(...vals, b.id); return res.json({ ok: true, id: Number(b.id), slug }); }
  const names = cols.replace(/=\?/g, '');
  const info = db.prepare(`INSERT INTO products (${names},created_at) VALUES (${vals.map(() => '?').join(',')},?)`).run(...vals, ts);
  res.json({ ok: true, id: info.lastInsertRowid, slug });
});
// 목록에서 바로 고치기 — 바뀐 칸만 받아 한 번에 저장
const BULK_FIELDS = { name: (v) => String(v || '').trim().slice(0, 120), category: (v) => String(v || ''), weight_g: pnum, labor: (v) => Number(v) || 0, price_fixed: pnum, badge: (v) => String(v || '').slice(0, 20), section_tag: (v) => v || null, sort: (v) => Number(v) || 0, featured: (v) => v ? 1 : 0, ready_today: (v) => v ? 1 : 0, bank_only: (v) => v ? 1 : 0, status: (v) => v === 'draft' ? 'draft' : 'published', stock: pnum, shipping_fee: pnum };
router.post('/products/bulk', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 500) : []; let n = 0;
  const tx = db.transaction(() => { for (const it of items) { const id = Number(it && it.id); if (!id) continue; const sets = [], vals = []; for (const [k, f] of Object.entries(BULK_FIELDS)) if (Object.prototype.hasOwnProperty.call(it, k)) { if (k === 'name' && !String(it.name || '').trim()) continue; sets.push(k + '=?'); vals.push(f(it[k])); } if (!sets.length) continue; db.prepare(`UPDATE products SET ${sets.join(',')}, updated_at=? WHERE id=?`).run(...vals, now(), id); n++; } });
  tx(); res.json({ ok: true, updated: n });
});
router.post('/products/bulk-delete', (req, res) => { const ids = (req.body?.ids || []).map(Number).filter(Boolean); const tx = db.transaction(() => ids.forEach((id) => { db.prepare('DELETE FROM product_options WHERE product_id=?').run(id); db.prepare('DELETE FROM products WHERE id=?').run(id); })); tx(); res.json({ ok: true, deleted: ids.length }); });
// 상품 복제 — 비공개로 만들어 바로 편집
router.post('/products/:id/duplicate', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id); if (!p) return res.status(404).json({ error: '상품이 없습니다.' });
  const ts = now(); const copy = { ...p }; delete copy.id; copy.slug = p.slug + '-copy-' + ts.toString(36).slice(-4); copy.name = p.name + ' (복사본)'; copy.status = 'draft'; copy.created_at = ts; copy.updated_at = ts; copy.ai_generated = 0;
  const keys = Object.keys(copy); const info = db.prepare(`INSERT INTO products (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map((k) => copy[k]));
  const opts = db.prepare('SELECT kind,label,add_price,weight_mult,sort,active FROM product_options WHERE product_id=?').all(p.id);
  const ins = db.prepare('INSERT INTO product_options (product_id,kind,label,add_price,weight_mult,sort,active) VALUES (?,?,?,?,?,?,?)'); opts.forEach((o) => ins.run(info.lastInsertRowid, o.kind, o.label, o.add_price, o.weight_mult, o.sort, o.active));
  res.json({ ok: true, id: info.lastInsertRowid });
});
// 편집 중 가격 미리 계산(저장 전)
router.post('/products/price-preview', (req, res) => { const b = req.body || {}; const p = { metal: b.metal || 'gold', purity: b.purity || '', weight_g: pnum(b.weight_g), quote_code: b.quote_code || '', labor: Number(b.labor) || 0, margin_pct: pnum(b.margin_pct), price_fixed: pnum(b.price_fixed), category: b.category || '', karat_option: b.karat_option ? 1 : 0 }; try { res.json(quotes.productPrice(p)); } catch (e) { res.status(400).json({ error: e.message }); } });
router.post('/products/:id/generate', async (req, res) => { try { const r = await generateOne({ type: 'product', productId: Number(req.params.id), slot: 'manual', forceTemplate: !!req.body?.template }); res.json({ ok: true, post: r.post, inblog: r.inblog }); } catch (e) { res.status(500).json({ error: e.message }); } });
router.post('/products/upload-image', upload.single('file'), (req, res) => {
  const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' }[req.file && req.file.mimetype];
  if (!ext) return res.status(400).json({ error: 'JPG·PNG·WEBP·GIF 이미지만 올릴 수 있습니다.' });
  const dir = path.join(DATA_DIR, 'uploads', 'products'); fs.mkdirSync(dir, { recursive: true });
  const name = `${kstDate().replace(/-/g, '')}-${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}${ext}`; fs.writeFileSync(path.join(dir, name), req.file.buffer);
  res.json({ ok: true, url: '/uploads/products/' + name, size: req.file.size });
});
router.delete('/products/:id', (req, res) => { db.prepare('DELETE FROM product_options WHERE product_id=?').run(req.params.id); db.prepare('DELETE FROM products WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// ── 콘텐츠(블로그·공지) ──
router.get('/posts', (req, res) => {
  const kind = ['blog', 'notice'].includes(req.query.kind) ? req.query.kind : 'blog';
  const status = req.query.status ? ' AND status=?' : ''; const args = [kind]; if (req.query.status) args.push(req.query.status);
  res.json(db.prepare(`SELECT id,kind,type,slug,title,status,source,model,gen_slot,inblog_status,inblog_error,inblog_url,published_at,created_at,updated_at FROM posts WHERE kind=?${status} ORDER BY created_at DESC LIMIT 300`).all(...args));
});
router.get('/posts/:id', (req, res) => { const p = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id); if (!p) return res.status(404).json({ error: 'not found' }); res.json(p); });
router.post('/posts', (req, res) => {
  const b = req.body || {}; if (!b.title || !b.body_html) return res.status(400).json({ error: '제목·본문 필요' }); const ts = now();
  const kind = ['blog', 'notice'].includes(b.kind) ? b.kind : 'blog'; const status = b.status === 'published' ? 'published' : 'draft';
  if (b.id) {
    const old = db.prepare('SELECT * FROM posts WHERE id=?').get(b.id); if (!old) return res.status(404).json({ error: 'not found' });
    db.prepare('UPDATE posts SET kind=?,type=?,title=?,slug=?,excerpt=?,meta_description=?,body_html=?,tags=?,author=?,status=?,published_at=?,updated_at=? WHERE id=?')
      .run(kind, b.type || old.type, b.title, b.slug || old.slug, b.excerpt || '', b.meta_description || '', sanitizeHtml(b.body_html), b.tags || '', b.author || old.author, status, status === 'published' ? (old.published_at || ts) : old.published_at, ts, b.id);
    return res.json({ ok: true, id: b.id });
  }
  let slug = slugify(b.slug || b.title, `${kind}-${ts.toString(36)}`); let n = 1; const base = slug; while (db.prepare('SELECT 1 FROM posts WHERE slug=?').get(slug)) slug = `${base}-${++n}`;
  const info = db.prepare('INSERT INTO posts (kind,type,slug,title,excerpt,meta_description,body_html,tags,author,status,source,published_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(kind, b.type || (kind === 'blog' ? 'guide' : null), slug, b.title, b.excerpt || truncate(stripHtml(b.body_html), 160), b.meta_description || '', sanitizeHtml(b.body_html), b.tags || '', b.author || '문강금은 편집팀', status, 'manual', status === 'published' ? ts : null, ts, ts);
  res.json({ ok: true, id: info.lastInsertRowid });
});
router.post('/posts/:id/publish', async (req, res) => {
  const p = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id); if (!p) return res.status(404).json({ error: 'not found' });
  const pub = req.body?.publish !== false; const ts = now();
  db.prepare('UPDATE posts SET status=?, published_at=?, updated_at=? WHERE id=?').run(pub ? 'published' : 'draft', pub ? (p.published_at || ts) : p.published_at, ts, p.id);
  let ib = { skipped: true };
  if (p.kind === 'blog') { const full = db.prepare('SELECT * FROM posts WHERE id=?').get(p.id); ib = await pushToInblog(full); if (!pub && full.inblog_id && inblog.enabled()) { try { await inblog.unpublish(full.inblog_id); db.prepare("UPDATE posts SET inblog_status='draft' WHERE id=?").run(p.id); } catch (_) { /* no-op */ } } }
  res.json({ ok: true, inblog: ib });
});
router.post('/posts/:id/inblog', async (req, res) => { const p = db.prepare('SELECT * FROM posts WHERE id=?').get(req.params.id); if (!p) return res.status(404).json({ error: 'not found' }); res.json(await pushToInblog(p)); });
router.delete('/posts/:id', (req, res) => { db.prepare('DELETE FROM posts WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// ── 자동발행 ──
router.get('/automation', (req, res) => res.json({ ...scheduler.status(), topics: db.prepare('SELECT * FROM topic_pool ORDER BY type, id').all(), providers: providers.providerInfo(), llm: { ...providers.getLlmConfig(), apiKey: undefined, available: providers.llmAvailable() }, inblog: { enabled: inblog.enabled(), push: getSetting('inblog_push', '1') === '1' }, typeLabels: TYPE_LABEL }));
router.post('/automation/generate', async (req, res) => { try { const r = await generateOne({ slot: 'manual', type: req.body?.type || undefined, topicId: req.body?.topicId || undefined, forceTemplate: !!req.body?.template }); res.json({ ok: true, ...r }); } catch (e) { res.status(500).json({ error: e.message }); } });
router.post('/automation/run-now', async (req, res) => { try { await scheduler.tick(); res.json({ ok: true, status: scheduler.status() }); } catch (e) { res.status(500).json({ error: e.message }); } });
router.post('/automation/topics', (req, res) => { const b = req.body || {}; if (b.id) { db.prepare('UPDATE topic_pool SET type=?,topic=?,hint=?,weight=?,active=? WHERE id=?').run(b.type, b.topic, b.hint || '', Number(b.weight) || 1, b.active ? 1 : 0, b.id); } else { if (!b.topic || !TYPE_LABEL[b.type]) return res.status(400).json({ error: '유형·주제 필요' }); db.prepare('INSERT INTO topic_pool (type,topic,hint,weight,active) VALUES (?,?,?,?,1)').run(b.type, b.topic, b.hint || '', Number(b.weight) || 1); } res.json({ ok: true }); });
router.delete('/automation/topics/:id', (req, res) => { db.prepare('DELETE FROM topic_pool WHERE id=?').run(req.params.id); res.json({ ok: true }); });
router.get('/automation/inblog-test', async (req, res) => { try { res.json({ ok: true, blog: await inblog.me() }); } catch (e) { res.status(400).json({ error: e.message }); } });

// ── 문의 ──
router.get('/inquiries', (req, res) => { const OS = require('../lib/order-source'); const trash = req.query.trash === '1'; res.json(db.prepare(`SELECT * FROM inquiries WHERE deleted_at IS ${trash ? 'NOT ' : ''}NULL ORDER BY id DESC LIMIT 500`).all().map((r) => { const sx = OS.parse(r.src_json); return { ...r, src: sx, src_group: sx ? sx.last.group : '기록 없음', src_text: sx ? OS.srcText(sx.last) : '' }; })); });
router.post('/inquiries/:id', (req, res) => { db.prepare('UPDATE inquiries SET status=?, memo=?, updated_at=? WHERE id=?').run(req.body?.status || 'new', req.body?.memo || '', now(), req.params.id); res.json({ ok: true }); });
// 삭제 = 휴지통으로 옮김(되살리기 가능). 완전 삭제는 휴지통에서 총괄 계정만
const whoOf = (req) => String((req.admin && (req.admin.name || req.admin.login_id || req.admin.id)) || '관리자').slice(0, 40);
router.delete('/inquiries/:id', (req, res) => { db.prepare('UPDATE inquiries SET deleted_at=?, deleted_by=? WHERE id=? AND deleted_at IS NULL').run(now(), whoOf(req), req.params.id); res.json({ ok: true }); });
router.post('/inquiries/:id/restore', (req, res) => { db.prepare('UPDATE inquiries SET deleted_at=NULL, deleted_by=NULL, updated_at=? WHERE id=?').run(now(), req.params.id); res.json({ ok: true }); });
router.post('/inquiries/:id/purge', (req, res) => { if (req.admin && req.admin.role === 'shop') return res.status(403).json({ error: '완전 삭제는 총괄 계정만 할 수 있습니다.' }); db.prepare('DELETE FROM inquiries WHERE id=? AND deleted_at IS NOT NULL').run(req.params.id); res.json({ ok: true }); });
router.get('/backups', (req, res) => res.json(require('../lib/backup').list()));

// 지워진 예약·문의 되살리기(총괄 전용, 2026-11-30) — SQLite 는 지운 줄을 바로 덮어쓰지 않으므로 DB 파일·WAL 의 문의 표 페이지에서 남은 글자와 시각을 찾아 보여 준다
router.get('/recover/inquiries', (req, res) => {
  if (req.admin && req.admin.role === 'shop') return res.status(403).json({ error: '총괄 계정만' });
  const file = path.join(DATA_DIR, 'munkang.db');
  const root = db.prepare("SELECT rootpage FROM sqlite_master WHERE type='table' AND name='inquiries'").get().rootpage;
  const pages = new Set([root]);
  try { for (const r of db.prepare("SELECT pageno FROM dbstat WHERE name='inquiries'").all()) pages.add(r.pageno); } catch (_) { /* dbstat 없음 */ }
  const fd = fs.openSync(file, 'r'); const head = Buffer.alloc(100); fs.readSync(fd, head, 0, 100, 0);
  let ps = head.readUInt16BE(16); if (ps === 1) ps = 65536;
  const bufs = [];
  for (const pg of pages) { const b = Buffer.alloc(ps); fs.readSync(fd, b, 0, ps, (pg - 1) * ps); bufs.push({ src: 'db:' + pg, b }); }
  // 첫 페이지가 아닌 빈 페이지(free list)에도 남아 있을 수 있어 파일 전체에서 문의 흔적(전화번호 꼴)을 찾는다
  const total = Math.floor(fs.fstatSync(fd).size / ps);
  for (let pg = 1; pg <= total; pg++) { if (pages.has(pg)) continue; const b = Buffer.alloc(ps); fs.readSync(fd, b, 0, ps, (pg - 1) * ps); const t = b.toString('latin1'); if (/01[016789][- ]?\d{3,4}[- ]?\d{4}/.test(t) && /(sell|buy|visit|consult)/.test(t) && !/CREATE TABLE/.test(t)) bufs.push({ src: 'db:' + pg + '(free?)', b }); }
  fs.closeSync(fd);
  try { const w = fs.readFileSync(file + '-wal'); for (let off = 32; off + 24 + ps <= w.length; off += 24 + ps) { const pg = w.readUInt32BE(off); const b = w.subarray(off + 24, off + 24 + ps); if (pages.has(pg) || /01[016789][- ]?\d{3,4}[- ]?\d{4}/.test(b.toString('latin1'))) bufs.push({ src: 'wal:' + pg + '@' + off, b: Buffer.from(b) }); } } catch (_) { /* WAL 없음 */ }
  const out = bufs.map(({ src, b }) => {
    const strings = (b.toString('utf8').match(/[\p{L}\p{N}\p{P}\p{Zs}+@.\-:/]{2,}/gu) || []).filter((s) => s.trim().length >= 2).slice(0, 200);
    const ints = []; for (let i = 0; i + 4 <= b.length; i++) { const v = b.readUInt32BE(i); if (v > 1788000000 && v < 1797000000) ints.push({ off: i, v, kst: new Date((v + 9 * 3600) * 1000).toISOString().slice(0, 16) }); }
    return { src, strings, ints: ints.slice(0, 40) };
  });
  res.json({ pageSize: ps, root, live: db.prepare('SELECT COUNT(*) c FROM inquiries').get().c, seq: (db.prepare("SELECT seq FROM sqlite_sequence WHERE name='inquiries'").get() || {}).seq, pages: out });
});
router.post('/recover/inquiries', (req, res) => {
  if (req.admin && req.admin.role === 'shop') return res.status(403).json({ error: '총괄 계정만' });
  const b = req.body || {}; if (!b.name || !b.phone || !b.created_at) return res.status(400).json({ error: 'name·phone·created_at 필요' });
  const ts = Number(b.created_at);
  const info = db.prepare('INSERT INTO inquiries (kind,category,name,phone,email,item,weight,message,agree,status,memo,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?)')
    .run(['sell', 'buy', 'visit', 'consult'].includes(b.kind) ? b.kind : 'consult', b.category || '', String(b.name).slice(0, 40), String(b.phone).slice(0, 25), b.email || '', b.item || '', b.weight || '', String(b.message || '').slice(0, 1500), b.status || 'new', b.memo || '되살림(2026-11-30)', ts, now());
  res.json({ ok: true, id: info.lastInsertRowid });
});

// ── 후기·유튜브 ──
router.get('/reviews', (req, res) => res.json(db.prepare('SELECT * FROM reviews ORDER BY id DESC').all()));
router.post('/reviews', (req, res) => { const b = req.body || {}; if (!b.text) return res.status(400).json({ error: '내용 필요' }); if (b.id) db.prepare('UPDATE reviews SET name=?,rating=?,kind=?,text=?,source=?,visible=? WHERE id=?').run(b.name || '고객', Number(b.rating) || 5, b.kind || '', b.text, b.source || '', b.visible ? 1 : 0, b.id); else db.prepare('INSERT INTO reviews (name,rating,kind,text,source,visible,created_at,product_id,photos) VALUES (?,?,?,?,?,?,?,?,?)').run(b.name || '고객', Number(b.rating) || 5, b.kind || '', b.text, b.source || '', b.visible === false ? 0 : 1, now(), b.product_id ? Number(b.product_id) : null, JSON.stringify(String(b.photo || '').trim() ? [String(b.photo).trim()] : [])); res.json({ ok: true }); });
// 후기 일괄 등록 — 한 줄에 하나: "이름 | 별점 | 구분 | 내용" (내용만 있어도 됨)
router.post('/reviews/bulk', (req, res) => {
  const b = req.body || {}; const ins = db.prepare('INSERT INTO reviews (name,rating,kind,text,source,visible,created_at) VALUES (?,?,?,?,?,1,?)');
  let n = 0; const ts = now();
  for (const line of String(b.text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
    const parts = line.split('|').map(x => x.trim());
    const text = parts.length >= 4 ? parts.slice(3).join(' | ') : parts[parts.length - 1];
    if (!text) continue;
    const rating = Math.min(5, Math.max(1, Number(parts.length >= 4 ? parts[1] : 5) || 5));
    ins.run(parts.length >= 4 ? (parts[0] || '고객') : '고객', rating, parts.length >= 4 ? parts[2] : '', text.slice(0, 1000), String(b.source || '').slice(0, 40), ts + n); n++;
  }
  res.json({ ok: true, added: n });
});
router.delete('/reviews/:id', (req, res) => { db.prepare('DELETE FROM reviews WHERE id=?').run(req.params.id); res.json({ ok: true }); });
router.get('/videos', (req, res) => res.json(db.prepare('SELECT * FROM videos ORDER BY sort, id DESC').all()));
router.post('/videos', (req, res) => { const b = req.body || {}; const m = String(b.url || b.youtube_id || '').match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})|^([\w-]{11})$/); const id = m ? (m[1] || m[2]) : null; if (!id || !b.title) return res.status(400).json({ error: '유튜브 URL과 제목 필요' }); db.prepare('INSERT INTO videos (youtube_id,title,description,published,sort,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(youtube_id) DO UPDATE SET title=excluded.title, description=excluded.description, published=excluded.published, sort=excluded.sort').run(id, b.title, b.description || '', b.published || kstDate(), Number(b.sort) || 0, now()); res.json({ ok: true, id }); });
router.delete('/videos/:id', (req, res) => { db.prepare('DELETE FROM videos WHERE id=?').run(req.params.id); res.json({ ok: true }); });

// ── 실행계획·리포트 ──
router.get('/plan', (req, res) => { const wk = report.currentWeek(); const tasks = db.prepare('SELECT * FROM plan_tasks ORDER BY week, sort, id').all().map(t => ({ ...t, auto: t.auto_key ? report.autoStatus(t.auto_key, report.weekRange(t.week)) : null })); res.json({ currentWeek: wk, kickoff: report.kickoff(), weeks: [1, 2, 3, 4].map(w => ({ week: w, ...report.weekRange(w), tasks: tasks.filter(t => t.week === w) })) }); });
router.post('/plan/:id', (req, res) => { db.prepare('UPDATE plan_tasks SET done=?, done_at=?, note=? WHERE id=?').run(req.body?.done ? 1 : 0, req.body?.done ? now() : null, req.body?.note || '', req.params.id); res.json({ ok: true }); });
router.get('/reports', (req, res) => res.json(db.prepare('SELECT id, week, kind, title, period_start, period_end, docx_path, created_at FROM reports ORDER BY created_at DESC').all()));
router.get('/reports/:id/html', (req, res) => { const r = db.prepare('SELECT html FROM reports WHERE id=?').get(req.params.id); if (!r) return res.status(404).send('not found'); res.type('html').send(r.html); });
router.get('/reports/:id/docx', (req, res) => { const r = db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id); if (!r || !r.docx_path || !fs.existsSync(r.docx_path)) return res.status(404).json({ error: 'docx 없음' }); res.download(r.docx_path, `문강금은_${r.title}_${r.period_start}.docx`); });
router.post('/reports/generate', async (req, res) => { try { const kind = ['weekly', 'monthly', 'baseline'].includes(req.body?.kind) ? req.body.kind : 'weekly'; const week = Number(req.body?.week) || report.currentWeek(); if (auditRunner && req.body?.audit !== false) await auditRunner(); const r = await report.generate(week, kind); res.json({ ok: true, report: r }); } catch (e) { res.status(500).json({ error: e.message }); } });
router.get('/reports/preview/:week', (req, res) => res.type('html').send(report.renderHtml(report.collect(Number(req.params.week) || 1), 'weekly')));
router.post('/audit/run', async (req, res) => { try { res.json(await auditRunner()); } catch (e) { res.status(500).json({ error: e.message }); } });
router.get('/audit', (req, res) => res.json({ latest: audit.latest(), history: audit.history(30) }));
router.get('/traffic', (req, res) => { const to = kstDate(); const from = req.query.from || report.kickoff(); res.json({ from, to, ...analytics.summary(from, to) }); });

// ── 스크린샷(전후 비교) ──
router.get('/screenshots', (req, res) => { const p = shot.pairs(); res.json({ available: shot.available(), chrome: shot.findChrome(), dirs: shot.listDirs(), baseline: !!p.beforeDir, latest: p.afterDir ? path.basename(p.afterDir) : null, pairs: p.pairs, admin: p.admin }); });
router.post('/screenshots/capture', async (req, res) => { try { if (!shot.available()) return res.status(400).json({ error: '서버에 크롬/크로미움이 없습니다. 로컬에서 node scripts/capture.js after <배포URL> 로 캡처 후 업로드하세요.' }); const base = `http://127.0.0.1:${process.env.PORT || 3000}`; const r = await shot.weeklyCapture({ base, adminCookie: auth.signInternal() }); res.json({ ok: true, count: r.files.length, errors: r.errors }); } catch (e) { res.status(500).json({ error: e.message }); } });
router.get('/screenshots/file', (req, res) => { const f = path.resolve(String(req.query.path || '')); const ok = [shot.SHOT_DIR, shot.baselineDir()].filter(Boolean).some(d => f.startsWith(path.resolve(d))); if (!ok || !fs.existsSync(f)) return res.status(404).end(); res.sendFile(f); });
router.post('/screenshots/upload', upload.array('files', 40), (req, res) => { const dir = path.join(shot.SHOT_DIR, kstDate()); fs.mkdirSync(dir, { recursive: true }); let n = 0; for (const f of req.files || []) { const name = Buffer.from(f.originalname, 'latin1').toString('utf8').replace(/[^\w.가-힣-]/g, '_'); if (!/\.(png|jpe?g)$/i.test(name)) continue; fs.writeFileSync(path.join(dir, name), f.buffer); n++; } res.json({ ok: true, saved: n, dir }); });

// ── 설정 ──
const SETTING_KEYS = ['hidden_categories', 'bank_only_categories', 'bank_only_pure', 'shop_mode', 'max_product_price', 'card_max_amount', 'shipping_fee', 'free_ship_over', 'point_rate_pct', 'bank_info', 'popular_keywords', 'pg_client_key', 'pg_secret_key', 'site_url', 'site_name', 'legal_name', 'en_name', 'slogan', 'phone', 'phone2', 'email', 'address', 'address_detail', 'biz_no', 'ceo', 'privacy_officer', 'founded', 'hours', 'hours_open', 'hours_close', 'youtube', 'instagram', 'threads', 'kakao_channel', 'naver_blog', 'daangn', 'inblog_url', 'old_site_url', 'naver_verification', 'google_verification', 'ga_id', 'gtm_id', 'naver_analytics_id', 'gen_times', 'auto_generate', 'auto_publish', 'inblog_push', 'llm_provider', 'kickoff_date', 'inblog_api_key', 'quote_note', 'margin_pct', ...Object.values(providers.KEY_SETTING), ...Object.values(providers.BASEURL_SETTING), 'model_anthropic', 'model_openai', 'model_gemini', 'model_openai-compatible'];
router.get('/settings', (req, res) => { const o = settings.all(); for (const k of SETTING_KEYS) if (!(k in o)) o[k] = getSetting(k, ''); for (const k of Object.keys(o)) if (/api_key/.test(k)) o[k] = o[k] ? '••••' + String(o[k]).slice(-4) : ''; o._env = { anthropic: !!process.env.ANTHROPIC_API_KEY, openai: !!process.env.OPENAI_API_KEY, gemini: !!process.env.GEMINI_API_KEY, inblog: !!process.env.INBLOG_API_KEY }; res.json(o); });
router.post('/settings', (req, res) => { const b = req.body || {}; for (const k of SETTING_KEYS) if (k in b) { if (/api_key/.test(k) && String(b[k]).startsWith('••••')) continue; setSetting(k, b[k]); } res.json({ ok: true }); });

module.exports = { router, setAuditRunner };
