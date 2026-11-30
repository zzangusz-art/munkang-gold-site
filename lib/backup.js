'use strict';
// DB 자동 백업(2026-11-30) — 실수로 지운 예약·문의·주문 등을 되살릴 수 있게 매일 한 번 운영 볼륨(/data/backups)에 사본을 둔다.
//   · 매일 첫 실행 때 munkang-YYYY-MM-DD.db 한 개(같은 날은 다시 만들지 않음), 최근 30개 보관
//   · 서버가 켜질 때도 오늘 사본이 없으면 만든다(배포 직전 상태 보존)
const fs = require('fs');
const path = require('path');
const { db, DATA_DIR } = require('../db');
const { kstDate } = require('./util');

const DIR = path.join(DATA_DIR, 'backups');
const KEEP = 30;
let running = null;

function list() {
  try { return fs.readdirSync(DIR).filter((f) => /^munkang-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().reverse().map((f) => { const st = fs.statSync(path.join(DIR, f)); return { file: f, size: st.size, at: Math.floor(st.mtimeMs / 1000) }; }); } catch (_) { return []; }
}
async function daily() {
  if (running) return running;
  const file = path.join(DIR, `munkang-${kstDate()}.db`);
  if (fs.existsSync(file)) return null;
  running = (async () => {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = file + '.part';
    await db.backup(tmp); fs.renameSync(tmp, file);
    for (const old of list().slice(KEEP)) { try { fs.unlinkSync(path.join(DIR, old.file)); } catch (_) { /* 무시 */ } }
    console.log('[backup] DB 사본', path.basename(file));
    return file;
  })().catch((e) => { console.error('[backup] 실패', e.message); return null; }).finally(() => { running = null; });
  return running;
}
module.exports = { daily, list, DIR };
