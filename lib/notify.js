'use strict';
// 주문·문의 알림(2026-12-24) — 텔레그램(휴대폰 푸시, 무료)과 메일(Gmail 등 SMTP) 두 가지. 설정된 쪽으로만 보낸다.
//   비밀값은 Railway 변수에만(코드·채팅에 쓰지 않는다)
//     NOTIFY_TELEGRAM_TOKEN   텔레그램 BotFather 가 준 봇 토큰
//     SMTP_USER / SMTP_PASS   보내는 메일 계정과 앱 비밀번호(Gmail은 2단계 인증 후 '앱 비밀번호' 16자리)
//     SMTP_HOST / SMTP_PORT   (선택) 기본 smtp.gmail.com / 465
//   관리자 설정(배너·쇼핑몰 설정 > 주문 알림)
//     notify_telegram_chat    알림 받을 텔레그램 대화방 ID(쉼표로 여러 개) — 「대화방 찾기」로 채운다
//     notify_email_to         알림 받을 메일 주소(쉼표로 여러 개, 비우면 사업자 이메일)
//     notify_events           보낼 알림 종류(쉼표): order,paid,check,inquiry,qna — 비우면 전부
//   알림 내용: 주문번호·상품·금액·결제 수단·관리자 링크. 전화번호·주소 같은 개인정보는 넣지 않는다(관리자 화면에서 확인).
//   주문 처리는 알림을 기다리지 않고, 실패는 로그만 남긴다.
const { getSetting } = require('../db');
const settings = require('./settings');

const TOKEN = () => String(process.env.NOTIFY_TELEGRAM_TOKEN || '').trim();
const CHATS = () => String(getSetting('notify_telegram_chat') || process.env.NOTIFY_TELEGRAM_CHAT_ID || '').split(',').map((s) => s.trim()).filter((s) => /^(-?\d{1,20}|@\w{5,32})$/.test(s));
const SMTP = () => ({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: Number(process.env.SMTP_PORT) || 465, user: String(process.env.SMTP_USER || '').trim(), pass: String(process.env.SMTP_PASS || '').replace(/\s/g, '') });
const MAIL_TO = () => String(getSetting('notify_email_to') || settings.cfg('email') || '').split(',').map((s) => s.trim()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
const EVENTS = () => { const v = String(getSetting('notify_events') || '').trim(); return v ? new Set(v.split(',').map((s) => s.trim())) : null; };
const want = (kind) => { const e = EVENTS(); return !e || e.has(kind); };
const log = (...a) => console.log('[notify]', ...a);
const hide = (s) => { let t = String(s ?? ''); for (const k of [TOKEN(), SMTP().pass]) if (k) t = t.split(k).join('***'); return t; };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const won = (n) => `${Math.round(Number(n) || 0).toLocaleString('ko-KR')}원`;
const site = () => settings.siteUrl();
const PAY = { bank: '무통장 입금', card: '신용·체크카드', kakaopay: '카카오페이', npay: '네이버페이' };

let mailer = null;
function transport() {
  const c = SMTP(); if (!c.user || !c.pass) return null;
  if (!mailer || mailer._key !== c.user + c.host) { mailer = require('nodemailer').createTransport({ host: c.host, port: c.port, secure: c.port === 465, auth: { user: c.user, pass: c.pass } }); mailer._key = c.user + c.host; }
  return mailer;
}
async function tg(method, body) {
  const r = await fetch(`${(process.env.NODE_ENV === 'test' && process.env.NOTIFY_TELEGRAM_API) || 'https://api.telegram.org'}/bot${TOKEN()}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(`텔레그램 ${r.status} ${j.description || ''}`.trim());
  return j.result;
}

// 보내기 — 제목·줄 목록·링크. 결과 { telegram, mail } (시험 화면용)
async function send(title, lines, link) {
  const out = { telegram: null, mail: null };
  const jobs = [];
  if (TOKEN() && CHATS().length) {
    const text = [`<b>${esc(title)}</b>`, ...lines.map(esc), link ? `<a href="${esc(link)}">관리자 화면에서 보기</a>` : ''].filter(Boolean).join('\n');
    jobs.push(Promise.allSettled(CHATS().map((chat_id) => tg('sendMessage', { chat_id, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } })))
      .then((rs) => { const bad = rs.filter((r) => r.status === 'rejected').map((r) => hide(r.reason && r.reason.message)); out.telegram = bad.length ? `실패: ${bad.join(' / ')}` : `보냄 ${rs.length}곳`; }));
  }
  const t = transport();
  if (t && MAIL_TO().length) {
    const html = `<div style="font-family:sans-serif;font-size:15px;line-height:1.6"><h2 style="font-size:17px;margin:0 0 10px">${esc(title)}</h2>${lines.map((l) => `<div>${esc(l)}</div>`).join('')}${link ? `<p style="margin-top:14px"><a href="${esc(link)}">관리자 화면에서 보기</a></p>` : ''}<p style="color:#888;font-size:12px;margin-top:18px">문강금은 홈페이지 자동 알림</p></div>`;
    jobs.push(t.sendMail({ from: `"문강금은 홈페이지" <${SMTP().user}>`, to: MAIL_TO().join(','), subject: title, text: [...lines, link || ''].join('\n'), html })
      .then(() => { out.mail = `보냄 ${MAIL_TO().join(', ')}`; }).catch((e) => { out.mail = `실패: ${hide(e && e.message)}`; }));
  }
  await Promise.all(jobs);
  return out;
}
// 이벤트 알림 — 절대 throw 하지 않고, 기다리지 않는다
function fire(kind, title, lines, link) {
  try {
    if (!want(kind)) return;
    if (!(TOKEN() && CHATS().length) && !(transport() && MAIL_TO().length)) return;
    send(title, lines, link).then((r) => log(kind, title, JSON.stringify(r))).catch((e) => log('실패', kind, hide(e && e.message)));
  } catch (e) { log('실패', kind, hide(e && e.message)); }
}

const itemsOf = (orderId) => { try { return require('../db').db.prepare('SELECT name, option_text, qty FROM order_items WHERE order_id=?').all(orderId); } catch (_) { return []; } };
const orderLines = (o) => [`주문번호 ${o.order_no}`, ...itemsOf(o.id).map((x) => `· ${x.name}${x.option_text ? ` (${x.option_text})` : ''} × ${x.qty}`), `금액 ${won(o.total)} · ${PAY[o.pay_method] || o.pay_method} · ${o.receive_method === 'pickup' ? '매장 수령' : '택배'}`];
const orderLink = (o) => `${site()}/admin/#/orders/${o.id}`;

// 봇 이름(@아이디) — 관리자 화면에 '봇 열기' 링크를 보여 주려고(10분 캐시)
let BOT = { at: 0, tok: '', v: null };
async function bot() {
  if (!TOKEN()) return null;
  if (BOT.v && BOT.tok === TOKEN() && Date.now() - BOT.at < 600000) return BOT.v;
  try { const me = await tg('getMe', {}); BOT = { at: Date.now(), tok: TOKEN(), v: { username: me.username, name: me.first_name } }; } catch (e) { BOT = { at: Date.now(), tok: TOKEN(), v: { error: hide(e && e.message) } }; }
  return BOT.v;
}

module.exports = {
  bot,
  // 무통장 주문 접수(입금 대기)
  orderPlaced(o) { if (o && o.pay_method === 'bank') fire('order', '[문강금은] 새 주문 · 입금 대기', [...orderLines(o), '입금 확인 후 관리자에서 「결제 완료」로 바꿔 주세요.'], orderLink(o)); },
  // 카드·간편결제 승인 완료
  orderPaid(o) { if (o) fire('paid', '[문강금은] 새 결제 주문', orderLines(o), orderLink(o)); },
  // 돈이 빠져나갔을 수 있는데 승인 처리가 안 된 주문
  orderCheck(o, reason) { if (o) fire('check', '[문강금은] 결제 확인 필요', [...orderLines(o), `사유 ${String(reason || '').slice(0, 200)}`, '씨드 가맹점 관리자에서 거래를 확인해 주세요.'], orderLink(o)); },
  // 예약·문의
  inquiry(r) { const K = { sell: '금·은 팔기', buy: '구매', visit: '방문', consult: '상담' }; fire('inquiry', `[문강금은] 새 예약·문의 · ${K[r.kind] || r.kind}`, [r.item ? `품목 ${r.item}${r.weight ? ' ' + r.weight : ''}` : '', r.message ? String(r.message).slice(0, 120) : ''].filter(Boolean), `${site()}/admin/#/inquiries`); },
  // 1:1 문의(회원)
  qna(q) { fire('qna', '[문강금은] 새 1:1 문의', [q.title ? String(q.title).slice(0, 80) : ''].filter(Boolean), `${site()}/admin/#/qna`); },
  // 관리자 화면
  status() { const c = SMTP(); return { telegram: { token: !!TOKEN(), chats: CHATS().length }, mail: { smtp: !!(c.user && c.pass), from: c.user ? c.user.replace(/^(.{2}).*(@.*)$/, '$1***$2') : '', to: MAIL_TO() }, events: EVENTS() ? [...EVENTS()] : ['order', 'paid', 'check', 'inquiry', 'qna'] }; },
  async test(who) {
    if (!(TOKEN() && CHATS().length) && !(transport() && MAIL_TO().length)) return { ok: false, msg: '보낼 곳이 없습니다. 텔레그램(토큰+대화방) 또는 메일(SMTP_USER·SMTP_PASS+받는 주소)을 먼저 설정해 주세요.' };
    const r = await send('[문강금은] 주문 알림 시험', ['이 알림이 보이면 연결된 것입니다.', '새 주문·결제 완료·결제 확인 필요·예약 문의가 들어오면 이곳으로 알려 드립니다.', `보낸 사람 ${who || '관리자'}`], `${site()}/admin/`);
    return { ok: !/실패/.test(`${r.telegram} ${r.mail}`), ...r };
  },
  // 봇에게 말을 건 대화방 찾기
  async findChats() {
    if (!TOKEN()) return { ok: false, msg: 'Railway 변수 NOTIFY_TELEGRAM_TOKEN 이 없습니다.' };
    try {
      const ups = await tg('getUpdates', { limit: 100 }); const seen = new Map();
      for (const u of ups || []) { const c = (u.message || u.edited_message || u.channel_post || u.my_chat_member || {}).chat; if (c && !seen.has(String(c.id))) seen.set(String(c.id), { id: String(c.id), type: c.type, name: c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.username || '' }); }
      const chats = [...seen.values()];
      const b = await bot(); const who = b && b.username ? `@${b.username}` : '새로 만든 봇';
      return { ok: chats.length > 0, chats, bot: b, msg: chats.length ? '대화방을 찾았습니다. 「저장」을 누른 뒤 「시험 알림 보내기」를 눌러 주세요.' : `찾은 대화방이 없습니다. BotFather가 아니라 ${who}에게 「시작(Start)」을 누르거나 아무 말이나 보낸 뒤 다시 눌러 주세요.` };
    } catch (e) { return { ok: false, msg: `텔레그램 요청 실패: ${hide(e && e.message)}` }; }
  },
};
