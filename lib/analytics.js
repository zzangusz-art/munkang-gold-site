'use strict';
// 경량 자체 통계: 일자·경로·에이전트(사람/AI봇/검색봇)별 카운트.
// AI 답변엔진 크롤러 방문은 GEO 진행 지표라 별도 집계한다.
const { db } = require('../db');
const { kstDate } = require('./util');

const AI_BOTS = [
  ['GPTBot', 'GPTBot'], ['OAI-SearchBot', 'OAI-SearchBot'], ['ChatGPT-User', 'ChatGPT-User'],
  ['PerplexityBot', 'PerplexityBot'], ['Perplexity-User', 'Perplexity-User'],
  ['ClaudeBot', 'ClaudeBot'], ['Claude-User', 'Claude-User'], ['Claude-SearchBot', 'Claude-SearchBot'], ['anthropic-ai', 'anthropic-ai'],
  ['Google-Extended', 'Google-Extended'], ['GoogleOther', 'GoogleOther'], ['Amazonbot', 'Amazonbot'],
  ['Applebot-Extended', 'Applebot-Extended'], ['Bytespider', 'Bytespider'], ['CCBot', 'CCBot'], ['cohere-ai', 'cohere-ai'],
  ['meta-externalagent', 'Meta'], ['DuckAssistBot', 'DuckAssistBot'], ['YouBot', 'YouBot'], ['MistralAI-User', 'MistralAI'],
];
const SEARCH_BOTS = [
  ['Googlebot', 'Googlebot'], ['bingbot', 'Bingbot'], ['Yeti', 'Naver Yeti'], ['NaverBot', 'Naver'], ['Daum', 'Daum'], ['Applebot', 'Applebot'], ['DuckDuckBot', 'DuckDuckBot'], ['YandexBot', 'Yandex'],
];

function classify(ua = '') {
  for (const [k, name] of AI_BOTS) if (ua.includes(k)) return { agent: 'ai-bot', bot: name };
  for (const [k, name] of SEARCH_BOTS) if (ua.includes(k)) return { agent: 'search-bot', bot: name };
  if (/bot|crawl|spider|slurp|fetch|curl|wget|python-requests|axios|node-fetch|Go-http/i.test(ua)) return { agent: 'other-bot', bot: 'other' };
  return { agent: 'human', bot: '' };
}

const upsert = db.prepare(`INSERT INTO pageviews (date,path,agent,bot_name,ref_host,count) VALUES (?,?,?,?,?,1)
  ON CONFLICT(date,path,agent,bot_name,ref_host) DO UPDATE SET count=count+1`);

function refHost(ref) {
  try { if (!ref) return ''; const h = new URL(ref).hostname.replace(/^www\./, ''); return h.slice(0, 80); } catch (_) { return ''; }
}

const dimUp = db.prepare('INSERT INTO traffic_dim (date,dim,key,count) VALUES (?,?,?,1) ON CONFLICT(date,dim,key) DO UPDATE SET count=count+1');
// 하루 방문자: (IP + 브라우저)를 그날만 쓰는 소금값으로 해시 — 메모리에만, 날이 바뀌면 버린다(쿠키 없음)
let uvDay = '', uvSalt = '', uvSeen = new Set();
function humanDims(req, p) {
  const src = require('./order-source');
  const d = kstDate(), ua = String(req.headers['user-agent'] || '');
  if (d !== uvDay) { uvDay = d; uvSalt = require('crypto').randomBytes(16).toString('hex'); uvSeen = new Set(); }
  const h = require('crypto').createHash('sha256').update(uvSalt + (req.headers['cf-connecting-ip'] || req.ip || '') + ua).digest('hex').slice(0, 20);
  if (!uvSeen.has(h)) { uvSeen.add(h); if (uvSeen.size > 200000) uvSeen.clear(); dimUp.run(d, 'uv', ''); dimUp.run(d, 'device', src.device(ua)); }
  // 유입: 바깥에서 들어온 페이지(이전 주소가 다른 사이트이거나 없음, 또는 utm·광고 표시)
  let q; try { q = new URL(req.originalUrl || req.url, 'http://x').searchParams; } catch (_) { q = new URLSearchParams(); }
  const ref = String(req.headers.referer || req.headers.referrer || ''), sf = String(req.headers['sec-fetch-site'] || '');
  const s = src.source(ref, (q.get('utm_source') || '').slice(0, 40));
  if (!s) return;   // 사이트 안 이동
  if (!ref && sf === 'same-origin') return;
  dimUp.run(d, 'entry', s.group);
  if (s.host) dimUp.run(d, 'entry_host', `${s.group}|${s.host}`.slice(0, 120));
  if (s.group === 'AI 답변') dimUp.run(d, 'ai', s.host || '기타 AI');
  if (s.group === '직접 방문') dimUp.run(d, 'how', src.howOf(q, p, ua, sf));
  dimUp.run(d, 'land', p.slice(0, 120));
  let kw = ''; try { const u = new URL(ref); kw = u.searchParams.get('query') || u.searchParams.get('q') || ''; } catch (_) { /* 없음 */ }
  kw = String(kw || q.get('utm_term') || q.get('n_query') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (kw) dimUp.run(d, 'kw', kw);
}

function middleware(req, res, next) {
  res.on('finish', () => {
    try {
      if (req.method !== 'GET') return;
      if (res.statusCode >= 400) return;
      const p = String(req.originalUrl || req.url || '').split('?')[0];   // 하위 라우터를 거친 뒤에도 원래 주소로(관리자 API 가 방문으로 잡히던 문제)
      if (/^\/(admin|api|healthz|css|js|img|fonts|favicon)/.test(p) || /\.(png|jpg|jpeg|gif|svg|ico|css|js|map|woff2?|xml|txt|json|webmanifest)$/.test(p)) return;
      const { agent, bot } = classify(req.headers['user-agent'] || '');
      upsert.run(kstDate(), p.slice(0, 160), agent, bot, refHost(req.headers.referer || req.headers.referrer));
      if (agent === 'human') humanDims(req, p);
    } catch (_) { /* 통계는 실패해도 서비스에 영향 없음 */ }
  });
  next();
}

function summary(from, to) {
  const rows = db.prepare('SELECT agent, bot_name, SUM(count) c FROM pageviews WHERE date>=? AND date<=? GROUP BY agent, bot_name ORDER BY c DESC').all(from, to);
  const byAgent = {}; const aiBots = {}; const searchBots = {};
  for (const r of rows) {
    byAgent[r.agent] = (byAgent[r.agent] || 0) + r.c;
    if (r.agent === 'ai-bot') aiBots[r.bot_name] = r.c;
    if (r.agent === 'search-bot') searchBots[r.bot_name] = r.c;
  }
  const topPages = db.prepare("SELECT path, SUM(count) c FROM pageviews WHERE date>=? AND date<=? AND agent='human' GROUP BY path ORDER BY c DESC LIMIT 10").all(from, to);
  const topRefs = db.prepare("SELECT ref_host, SUM(count) c FROM pageviews WHERE date>=? AND date<=? AND agent='human' AND ref_host<>'' GROUP BY ref_host ORDER BY c DESC LIMIT 10").all(from, to);
  const daily = db.prepare("SELECT date, SUM(CASE WHEN agent='human' THEN count ELSE 0 END) human, SUM(CASE WHEN agent='ai-bot' THEN count ELSE 0 END) ai, SUM(CASE WHEN agent='search-bot' THEN count ELSE 0 END) search FROM pageviews WHERE date>=? AND date<=? GROUP BY date ORDER BY date").all(from, to);
  return { byAgent, aiBots, searchBots, topPages, topRefs, daily };
}

module.exports = { middleware, classify, summary };
