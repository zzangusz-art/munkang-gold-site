'use strict';
// SQLite 초기화 — DATA_DIR(Railway Volume) 아래 munkang.db
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const { now } = require('./lib/util');

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'reports'), { recursive: true });

const db = new Database(path.join(DATA_DIR, 'munkang.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login_id TEXT UNIQUE NOT NULL, pw_hash TEXT NOT NULL, name TEXT,
  created_at INTEGER NOT NULL, last_login INTEGER
);

-- 시세 (현재값) : 금·은·백금 순도별 매입가/판매가. 단위는 1돈(3.75g) 기준 원
CREATE TABLE IF NOT EXISTS quotes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,        -- au999 au750 au585 ag999 pt999 ...
  metal TEXT NOT NULL,              -- gold|silver|platinum
  name TEXT NOT NULL,               -- 순금(24K) / 18K / 14K / 은 / 백금
  purity TEXT,                      -- 999.9 / 750 / 585
  buy INTEGER,                      -- 매입가(고객→문강금은) 원/돈
  sell INTEGER,                     -- 판매가(문강금은→고객) 원/돈, 없으면 NULL
  prev_buy INTEGER, prev_sell INTEGER,
  sort INTEGER DEFAULT 0, note TEXT,
  updated_at INTEGER NOT NULL
);

-- 시세 이력 (일자별 스냅샷)
CREATE TABLE IF NOT EXISTS quote_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_id INTEGER NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
  date TEXT NOT NULL, buy INTEGER, sell INTEGER,
  UNIQUE(quote_id, date)
);

-- 국제 시세 이력 (XAU/XAG USD per oz · USDKRW)
CREATE TABLE IF NOT EXISTS spot_history (
  date TEXT PRIMARY KEY, xau REAL, xag REAL, xpt REAL, usdkrw REAL, source TEXT, created_at INTEGER NOT NULL
);

-- 시세 갱신 로그
CREATE TABLE IF NOT EXISTS quote_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,             -- manual|excel|spot
  filename TEXT, rows INTEGER, by_admin TEXT, detail TEXT, created_at INTEGER NOT NULL
);

-- 제품 (골드바·실버바·돌반지·순금 주얼리·기념품)
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  category TEXT NOT NULL,           -- goldbar|silverbar|baby|jewelry|gift|coin
  name TEXT NOT NULL,
  metal TEXT NOT NULL DEFAULT 'gold',
  purity TEXT DEFAULT '999.9',
  weight_g REAL,                    -- 순중량 g
  quote_code TEXT,                  -- quotes.code (시세 연동)
  labor INTEGER DEFAULT 0,          -- 공임(원)
  margin_pct REAL,                  -- 마진율(%) NULL이면 설정값
  price_fixed INTEGER,              -- 고정가(원) — 시세 연동 안 할 때
  summary TEXT, body_html TEXT, faq_json TEXT,
  image TEXT, badge TEXT,           -- badge: 오늘출발|BEST|NEW|선물추천
  featured INTEGER DEFAULT 0, sort INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'published',
  ai_generated INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);

-- 게시글: 블로그(콘텐츠)·공지
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'blog', -- blog|notice
  type TEXT,                          -- blog 유형: report|product|guide|trend
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT, meta_description TEXT,
  body_html TEXT NOT NULL,
  tags TEXT,
  author TEXT DEFAULT '문강금은 편집팀',
  status TEXT NOT NULL DEFAULT 'draft',
  source TEXT DEFAULT 'manual',       -- manual|ai|template
  model TEXT, gen_slot TEXT, source_urls TEXT,
  inblog_id TEXT, inblog_status TEXT, inblog_error TEXT, inblog_url TEXT,
  published_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_posts_kind ON posts(kind, status, published_at);

CREATE TABLE IF NOT EXISTS topic_pool (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL, topic TEXT NOT NULL, hint TEXT, weight INTEGER DEFAULT 1,
  active INTEGER DEFAULT 1, last_used INTEGER, use_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS gen_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_date TEXT NOT NULL, slot TEXT NOT NULL,
  status TEXT, post_id INTEGER, detail TEXT, created_at INTEGER NOT NULL,
  UNIQUE(run_date, slot)
);

-- 문의(매입 예약·구매·출장·상담)
CREATE TABLE IF NOT EXISTS inquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,      -- sell|buy|visit|consult
  category TEXT, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT,
  item TEXT, weight TEXT, message TEXT, agree INTEGER DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'new',
  memo TEXT, ip TEXT, ua TEXT, referrer TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);

-- 고객 후기
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT, rating INTEGER DEFAULT 5, kind TEXT, text TEXT NOT NULL,
  source TEXT, visible INTEGER DEFAULT 1, created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pageviews (
  date TEXT NOT NULL, path TEXT NOT NULL, agent TEXT NOT NULL,
  bot_name TEXT, ref_host TEXT, count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(date, path, agent, bot_name, ref_host)
);

CREATE TABLE IF NOT EXISTS plan_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week INTEGER NOT NULL, title TEXT NOT NULL, owner TEXT, auto_key TEXT,
  done INTEGER DEFAULT 0, done_at INTEGER, note TEXT, sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  week INTEGER NOT NULL, period_start TEXT NOT NULL, period_end TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'weekly',
  title TEXT, html TEXT, json TEXT, docx_path TEXT,
  created_at INTEGER NOT NULL, UNIQUE(kind, week)
);

CREATE TABLE IF NOT EXISTS audits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL, score INTEGER, json TEXT, created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  youtube_id TEXT UNIQUE NOT NULL, title TEXT NOT NULL, description TEXT,
  published TEXT, sort INTEGER DEFAULT 0, created_at INTEGER NOT NULL
);
`);

require('./lib/shop-schema')(db);   // 온라인몰 테이블(회원·장바구니·주문·쿠폰·배너 등)

// ── 마이그레이션(기존 DB에도 안전하게 적용) ──
const tableCols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
function addColumn(table, name, decl) { if (!tableCols(table).includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${decl}`); }
addColumn('admins', 'role', "TEXT NOT NULL DEFAULT 'dev'");   // dev=전체 · shop=업체 운영자
// 주문 처리 단계 시각·관리자 메모·처리 기록(2026-11-19)
for (const c of ['ready_at', 'shipped_at', 'done_at', 'canceled_at']) addColumn('orders', c, 'INTEGER');
addColumn('orders', 'admin_memo', 'TEXT');
addColumn('orders', 'pg_info', 'TEXT');    // 씨드페이먼츠 거래(tid·승인번호·카드사·실패 사유·취소) JSON(2026-11-28)
addColumn('orders', 'src_json', 'TEXT');   // 결제로 이어진 유입 경로 JSON
addColumn('inquiries', 'src_json', 'TEXT');
addColumn('inquiries', 'deleted_at', 'INTEGER');   // 삭제는 휴지통으로(2026-11-30) — 실수로 지워도 되살림
addColumn('inquiries', 'deleted_by', 'TEXT');   // 예약·문의로 이어진 유입 경로 JSON(2026-11-30)
// 방문 세부 집계(방문자·기기·유입 묶음·AI 답변·직접 방문 세부·첫 페이지·검색어) — 날짜별 숫자만, 개인정보 없음(2026-11-28)
db.exec('CREATE TABLE IF NOT EXISTS traffic_dim (date TEXT NOT NULL, dim TEXT NOT NULL, key TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(date, dim, key))');
db.exec(`CREATE TABLE IF NOT EXISTS order_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  at INTEGER NOT NULL, by_admin TEXT, action TEXT NOT NULL, detail TEXT);
CREATE INDEX IF NOT EXISTS idx_order_logs ON order_logs(order_id, at);`);
addColumn('products', 'ready_today', 'INTEGER DEFAULT 0');   // 오늘 출발(즉시 수령) 표시
addColumn('products', 'karat_option', 'INTEGER DEFAULT 0');  // 주얼리: 14K 기준 등록 + 18K 선택(중량 ×1.2)
addColumn('products', 'stone_json', 'TEXT');
addColumn('products', 'images_json', 'TEXT');
addColumn('products', 'bank_only', 'INTEGER DEFAULT 0');     // 상품별 계좌이체 전용(카드·간편결제 불가) — 2026-12-23 돌반지                // 상품 사진 여러 장 [url] — 첫 장이 대표(image)와 같음(2026-11-30)                 // 스톤 옵션 [{name,add}] 모이사나이트·랩다이아 등
db.exec("UPDATE products SET category='gift' WHERE category IN ('baby','coin')");  // 카테고리 6종 개편(2026-09-16)
db.exec("UPDATE products SET ready_today=1 WHERE ready_today=0 AND badge='오늘출발'");
db.exec("DELETE FROM quote_history WHERE quote_id IN (SELECT id FROM quotes WHERE code='au916')");
db.exec("DELETE FROM quotes WHERE code='au916'");
// 돌반지·돌팔찌는 '순금 아기' 카테고리로(2026-10-06)
if (!db.prepare("SELECT value FROM settings WHERE key='cat_baby_20261006'").get()) {
  db.exec("UPDATE products SET category='baby' WHERE name LIKE '%돌반지%' OR name LIKE '%돌팔찌%' OR name LIKE '%아기%'");
  db.prepare("INSERT INTO settings (key,value) VALUES ('cat_baby_20261006',?)").run(String(Math.floor(Date.now() / 1000)));
}
// 시세는 관리자 수기 입력이 기본(2026-09-18)
if (!db.prepare("SELECT value FROM settings WHERE key='manual_quotes_20260918'").get()) {
  db.prepare("INSERT INTO settings (key,value) VALUES ('quote_source','manual') ON CONFLICT(key) DO UPDATE SET value='manual'").run();
  db.prepare("INSERT INTO settings (key,value) VALUES ('manual_quotes_20260918',?)").run(String(Math.floor(Date.now() / 1000)));
}
// 쇼핑몰형 카테고리 개편(2026-09-18) — 슬러그·제품명으로 한 번만 재분류
if (!db.prepare("SELECT value FROM settings WHERE key='cat_shop_20260918'").get()) {
  db.exec("UPDATE products SET category='baby' WHERE category IN ('gift','jewelry') AND (slug LIKE 'baby-%' OR name LIKE '%돌반지%' OR name LIKE '%돌팔찌%' OR name LIKE '%아기%')");
  db.exec("UPDATE products SET category='women' WHERE category='jewelry' AND metal='gold' AND purity LIKE '999%'");
  db.exec("UPDATE products SET category='gift' WHERE category='jewelry' AND (name LIKE '%열쇠%' OR name LIKE '%금수저%' OR name LIKE '%코인%' OR name LIKE '%기념%')");
  db.prepare("INSERT INTO settings (key,value) VALUES ('cat_shop_20260918',?)").run(String(Math.floor(Date.now() / 1000)));
}            // 22K는 표시하지 않음

const getStmt = db.prepare('SELECT value FROM settings WHERE key=?');
const setStmt = db.prepare('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
function getSetting(key, def = '') { const r = getStmt.get(key); return r ? r.value : def; }
function setSetting(key, val) { setStmt.run(key, val == null ? '' : String(val)); }
function allSettings() { const o = {}; for (const r of db.prepare('SELECT key,value FROM settings').all()) o[r.key] = r.value; return o; }

if (!db.prepare('SELECT 1 FROM admins WHERE login_id=?').get(process.env.ADMIN_ID || 'admin')) {
  const id = process.env.ADMIN_ID || 'admin';
  const pw = process.env.ADMIN_PW || 'munkang1234!';
  db.prepare('INSERT INTO admins (login_id,pw_hash,name,created_at) VALUES (?,?,?,?)').run(id, bcrypt.hashSync(pw, 10), '관리자', now());
  console.log(`[db] 최초 관리자 생성: ${id} (비밀번호는 로그인 후 변경하세요)`);
}

// 업체 운영자 계정(매장 운영 메뉴만) — 최초 1회 생성, 비밀번호는 첫 로그인 후 변경
if (!db.prepare("SELECT 1 FROM admins WHERE login_id=?").get(process.env.SHOP_ADMIN_ID || 'munkang')) {
  db.prepare('INSERT INTO admins (login_id,pw_hash,name,role,created_at) VALUES (?,?,?,?,?)')
    .run(process.env.SHOP_ADMIN_ID || 'munkang', bcrypt.hashSync(process.env.SHOP_ADMIN_PW || 'munkang-shop2026!', 10), '문강금은 운영자', 'shop', now());
  console.log('[db] 업체 운영자 계정 생성: ' + (process.env.SHOP_ADMIN_ID || 'munkang'));
}


// 14K·18K 주얼리몰로 1회 전환(2026-10-19) — 데이터는 그대로, 관리자 '판매 모드'로 되돌릴 수 있다
if (!getSetting('mode_jewelry_20261019')) { setSetting('shop_mode', 'jewelry'); setSetting('mode_jewelry_20261019', String(now())); }
// 금 시세 온라인몰로 복귀하되 순금(여성·남성·아기·기념품)·골드바·실버바는 판매 중지 — 1회(2026-11-19)
if (!getSetting('restore_gold_hide_pure_20261119')) {
  setSetting('shop_mode', 'gold');
  setSetting('hidden_categories', 'women,men,baby,gift,goldbar,silverbar');
  setSetting('restore_gold_hide_pure_20261119', String(now()));
}
// 모든 분류 판매 재개 + 골드바·실버바는 계좌이체 전용 — 1회(2026-12-22, 재현 지시)
if (!getSetting('sell_all_bankonly_20261222')) {
  setSetting('shop_mode', 'gold');
  setSetting('hidden_categories', '');
  setSetting('bank_only_categories', 'goldbar,silverbar');
  setSetting('sell_all_bankonly_20261222', String(now()));
}
// 주얼리몰 BEST 기본 지정(카탈로그 14K 대표 상품) — 1회
if (!getSetting('best_jewelry_20261019')) {
  db.prepare("UPDATE products SET featured=1 WHERE slug IN ('14k-ball-ring-2-5mm','14k-twist-ring-4-5mm','14k-bubble-necklace-42cm','14k-moissanite-tennis-bracelet-3mm','14k-diamond-5bu-stud-earrings')").run();
  setSetting('best_jewelry_20261019', String(now()));
}

// 사업자등록증 기준 사업자 정보·입금 계좌 1회 반영(2026-10-19, 전자결제 심사용)
if (!getSetting('bizinfo_20261019')) {
  const put = (k, v, onlyIfEmpty = true) => { if (!onlyIfEmpty || !getSetting(k)) setSetting(k, v); };
  put('ceo', '강형탁');
  put('biz_no', '794-54-00660');
  put('email', 'hyungtak0106@gmail.com');
  put('privacy_officer', '강형탁');
  put('bank_info', '국민은행 408801-01-359605' + String.fromCharCode(10) + '예금주 강형탁(문강금은)');
  const addr = getSetting('address');
  if (!addr || addr === '서울 종로구 돈화문로5가길 1 311호') setSetting('address', '서울특별시 종로구 돈화문로5가길 1, 311호(돈의동, 피카디리플러스)');
  setSetting('bizinfo_20261019', String(now()));
}

module.exports = { db, DATA_DIR, getSetting, setSetting, allSettings };
