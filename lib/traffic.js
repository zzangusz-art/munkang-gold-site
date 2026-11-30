'use strict';
// 방문 유입 분석 — 채널·페이지·봇별 집계와 드릴다운 (2026-10-08)
const { db } = require('../db');
const { kstDate } = require('./util');

// 유입 채널 분류 (referrer 호스트 → 채널)
const CHANNELS = [
  ['AI 답변엔진', /chatgpt\.com$|chat\.openai\.com$|perplexity\.ai$|claude\.ai$|gemini\.google\.com$|copilot\.microsoft\.com$/i],
  ['네이버', /(^|\.)naver\.(com|me)$|^search\.naver|naver\.com$/i],
  ['구글', /(^|\.)google\.|^google\./i],
  ['다음·카카오', /(^|\.)daum\.net$|(^|\.)kakao\.com$|kakaocdn/i],
  ['인스타그램', /instagram\.com$/i],
  ['유튜브', /youtube\.com$|youtu\.be$/i],
  ['페이스북', /facebook\.com$|fb\.me$/i],
  ['빙·기타 검색', /bing\.com$|duckduckgo\.com$|yandex\./i],
  ['문자·메신저', /^t\.co$|band\.us$|line\.me$/i],
];
function channelOf(refHost) {
  if (!refHost) return '직접 유입';
  for (const [name, re] of CHANNELS) if (re.test(refHost)) return name;
  return '기타 사이트';
}

const range = (days) => {
  const to = kstDate();
  const from = require('./util').addDays(to, -(days - 1));   // 오늘 포함 days일
  return { from, to };
};

// 기간 요약 — 사람/AI봇/검색봇, 채널별, 페이지별, 일자별
function summary(days = 7) {
  const { from, to } = range(days);
  const rows = db.prepare('SELECT agent, bot_name, ref_host, path, date, SUM(count) c FROM pageviews WHERE date>=? AND date<=? GROUP BY agent, bot_name, ref_host, path, date').all(from, to);
  const byAgent = { human: 0, 'ai-bot': 0, 'search-bot': 0, 'other-bot': 0 };
  const channels = {}; const pages = {}; const aiBots = {}; const searchBots = {}; const daily = {};
  for (const r of rows) {
    byAgent[r.agent] = (byAgent[r.agent] || 0) + r.c;
    daily[r.date] = daily[r.date] || { date: r.date, human: 0, ai: 0, search: 0 };
    if (r.agent === 'human') {
      daily[r.date].human += r.c;
      const ch = channelOf(r.ref_host);
      channels[ch] = (channels[ch] || 0) + r.c;
      pages[r.path] = (pages[r.path] || 0) + r.c;
    } else if (r.agent === 'ai-bot') { daily[r.date].ai += r.c; aiBots[r.bot_name || '기타'] = (aiBots[r.bot_name || '기타'] || 0) + r.c; }
    else if (r.agent === 'search-bot') { daily[r.date].search += r.c; searchBots[r.bot_name || '기타'] = (searchBots[r.bot_name || '기타'] || 0) + r.c; }
  }
  const sort = (o) => Object.entries(o).map(([k, c]) => ({ key: k, count: c })).sort((a, b) => b.count - a.count);
  return {
    from, to, days, byAgent,
    channels: sort(channels), pages: sort(pages).slice(0, 15),
    aiBots: sort(aiBots), searchBots: sort(searchBots),
    daily: Object.values(daily).sort((a, b) => a.date.localeCompare(b.date)),
    total: byAgent.human,
  };
}

// 드릴다운 — 채널/페이지/봇 하나를 눌렀을 때 세부 내역
function drill(type, key, days = 7) {
  const { from, to } = range(days);
  if (type === 'channel') {
    const rows = db.prepare("SELECT ref_host, path, date, SUM(count) c FROM pageviews WHERE date>=? AND date<=? AND agent='human' GROUP BY ref_host, path, date").all(from, to)
      .filter((r) => channelOf(r.ref_host) === key);
    const by = (f) => { const o = {}; for (const r of rows) o[f(r)] = (o[f(r)] || 0) + r.c; return Object.entries(o).map(([k, c]) => ({ key: k, count: c })).sort((a, b) => b.count - a.count); };
    return { title: key.endsWith('유입') ? key : `${key} 유입`, total: rows.reduce((a, r) => a + r.c, 0), groups: [
      { label: '들어온 페이지', rows: by((r) => r.path).slice(0, 20) },
      { label: '출처 사이트', rows: by((r) => r.ref_host || '(직접 입력·북마크)').slice(0, 20) },
      { label: '날짜별', rows: by((r) => r.date) },
    ] };
  }
  if (type === 'page') {
    const rows = db.prepare("SELECT ref_host, date, agent, SUM(count) c FROM pageviews WHERE date>=? AND date<=? AND path=? GROUP BY ref_host, date, agent").all(from, to, key);
    const human = rows.filter((r) => r.agent === 'human');
    const by = (list, f) => { const o = {}; for (const r of list) o[f(r)] = (o[f(r)] || 0) + r.c; return Object.entries(o).map(([k, c]) => ({ key: k, count: c })).sort((a, b) => b.count - a.count); };
    return { title: `${key} 페이지`, total: human.reduce((a, r) => a + r.c, 0), groups: [
      { label: '유입 채널', rows: by(human, (r) => channelOf(r.ref_host)) },
      { label: '출처 사이트', rows: by(human, (r) => r.ref_host || '(직접 입력·북마크)').slice(0, 20) },
      { label: '날짜별', rows: by(human, (r) => r.date) },
      { label: '방문 종류', rows: by(rows, (r) => ({ human: '사람', 'ai-bot': 'AI 크롤러', 'search-bot': '검색 크롤러', 'other-bot': '기타 봇' }[r.agent] || r.agent)) },
    ] };
  }
  if (type === 'bot') {
    const rows = db.prepare('SELECT path, date, SUM(count) c FROM pageviews WHERE date>=? AND date<=? AND bot_name=? GROUP BY path, date').all(from, to, key);
    const by = (f) => { const o = {}; for (const r of rows) o[f(r)] = (o[f(r)] || 0) + r.c; return Object.entries(o).map(([k, c]) => ({ key: k, count: c })).sort((a, b) => b.count - a.count); };
    return { title: `${key} 크롤러`, total: rows.reduce((a, r) => a + r.c, 0), groups: [
      { label: '수집한 페이지', rows: by((r) => r.path).slice(0, 20) },
      { label: '날짜별', rows: by((r) => r.date) },
    ] };
  }
  return { title: '', total: 0, groups: [] };
}

// 방문 세부(잠스쿨 '방문·유입' 기준): 방문자 수·기기·유입 묶음·AI 답변·직접 방문 세부·첫 페이지·검색어·요일·결제로 이어진 유입
function dims(days = 7) {
  const { from, to } = range(days);
  const rows = db.prepare('SELECT date, dim, key, SUM(count) c FROM traffic_dim WHERE date>=? AND date<=? GROUP BY date, dim, key').all(from, to);
  const agg = {}; const uvDaily = {};
  for (const r of rows) {
    (agg[r.dim] = agg[r.dim] || {})[r.key] = ((agg[r.dim] || {})[r.key] || 0) + r.c;
    if (r.dim === 'uv') uvDaily[r.date] = (uvDaily[r.date] || 0) + r.c;
  }
  const sort = (o, n = 15) => Object.entries(o || {}).map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count).slice(0, n);
  const WD = ['일', '월', '화', '수', '목', '금', '토']; const week = WD.map((w) => ({ key: w, count: 0 }));
  for (const [date, c] of Object.entries(uvDaily)) week[new Date(date + 'T12:00:00+09:00').getUTCDay()].count += c;
  // 결제로 이어진 유입(기간 안 결제 완료 주문의 마지막 유입)
  const t0 = Math.floor(new Date(from + 'T00:00:00+09:00') / 1000);
  const ord = db.prepare("SELECT src_json, total FROM orders WHERE paid_at IS NOT NULL AND paid_at>=? AND status NOT IN ('cancel','refund')").all(t0);
  const os = {}; for (const o of ord) { let g = '기록 없음'; try { const s = JSON.parse(o.src_json || 'null'); if (s && s.last) g = s.last.group; } catch (_) { /* 없음 */ } os[g] = os[g] || { key: g, count: 0, sum: 0 }; os[g].count++; os[g].sum += o.total; }
  // 예약·문의로 이어진 유입(기간 안 접수 건의 마지막 유입)
  const is = {}; for (const r of db.prepare('SELECT kind, src_json FROM inquiries WHERE deleted_at IS NULL AND created_at>=?').all(t0)) { let g = '기록 없음'; try { const s = JSON.parse(r.src_json || 'null'); if (s && s.last) g = s.last.group; } catch (_) { /* 없음 */ } is[g] = is[g] || { key: g, count: 0, sell: 0, buy: 0, consult: 0 }; is[g].count++; if (is[g][r.kind] !== undefined) is[g][r.kind]++; }
  return {
    from, to, uv: Object.values(uvDaily).reduce((a, b) => a + b, 0), uvDaily,
    device: sort(agg.device), entry: sort(agg.entry), entryHost: sort(agg.entry_host, 30), ai: sort(agg.ai), how: sort(agg.how), land: sort(agg.land), kw: sort(agg.kw, 20),
    entries: Object.values(agg.entry || {}).reduce((a, b) => a + b, 0), week, orderSrc: Object.values(os).sort((a, b) => b.sum - a.sum), inqSrc: Object.values(is).sort((a, b) => b.count - a.count),
  };
}

module.exports = { summary, drill, channelOf, dims };
