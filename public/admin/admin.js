/* 문강금은 관리자 SPA — 잠스쿨 관리자 구조 참고(2026-11-19): 묶음 메뉴 · 홈 '처리할 일' · 날짜별 결제 주문 · 주문 상세(단계·송장·환불·메모·기록) */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s); const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmt = (n) => (n === null || n === undefined || n === '') ? '-' : Number(n).toLocaleString('ko-KR');
  const num = (n) => (+n || 0).toLocaleString('ko-KR');
  const dt = (ts) => ts ? new Date(ts * 1000).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-';
  const d8 = (ts) => ts ? new Date(ts * 1000).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-';
  const hm = (ts) => new Date(ts * 1000).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
  const kday = (ts) => new Date(ts * 1000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const dayTitle = (d) => { const x = new Date(d + 'T12:00:00+09:00'); return `${x.getUTCMonth() + 1}월 ${x.getUTCDate()}일 (${'일월화수목금토'[x.getUTCDay()]})`; };
  const TL = { report: '금시세 리포트', product: '제품 소개', guide: '금 거래 가이드', trend: '금 시장 동향' };
  const CAT = { goldbar: '골드바', silverbar: '실버바', women: '순금 여성', men: '순금 남성', baby: '순금 아기', gift: '순금 기념품', jewelry: '주얼리(14K·18K)' };
  const IK = { sell: '금·은 팔기', buy: '구매', visit: '출장 매입', consult: '상담' };
  const OL = { pending: '입금 대기', paid: '결제 완료', ready: '상품 준비 중', shipping: '배송 중', done: '배송 완료', cancel: '취소', refund: '환불' };
  const PAYL = { bank: '무통장', card: '카드', kakaopay: '카카오페이', npay: '네이버페이' };
  const OTAG = { pending: 'warn', paid: 'gold', ready: 'gold', shipping: 'ok', done: '', cancel: 'bad', refund: 'bad' };

  let ME = null; let BADGE = {};
  async function api(p, opt = {}) {
    const isForm = opt.body instanceof FormData;
    const r = await fetch('/api/admin' + p, { ...opt, headers: opt.body && !isForm ? { 'Content-Type': 'application/json' } : {}, body: opt.body && !isForm ? JSON.stringify(opt.body) : opt.body });
    if (r.status === 401) { ME = null; loginView(); throw new Error('로그인이 필요합니다.'); }
    const ct = r.headers.get('content-type') || ''; const j = ct.includes('json') ? await r.json() : await r.text();
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  }
  let toastT; function toast(m, err) { const t = $('#toast'); t.textContent = m; t.className = err ? 'on err' : 'on'; clearTimeout(toastT); toastT = setTimeout(() => { t.className = ''; }, err ? 6000 : 3000); }
  function modal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }
  function closeModal() { $('#modal').hidden = true; }
  $('#modalClose').onclick = closeModal; $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  const busy = async (btn, fn) => { btn.disabled = true; const t = btn.textContent; btn.textContent = '처리 중…'; try { await fn(); } catch (e) { toast(e.message, true); } finally { btn.disabled = false; btn.textContent = t; } };
  const views = {};

  // ── 메뉴(글자만, 묶음별) ──
  const NAV = [
    ['현황', [['', '홈'], ['traffic', '방문·유입'], ['orders', '결제 주문', 'ship'], ['inquiries', '예약·문의', 'inq'], ['qna', '1:1 문의', 'qna'], ['members', '회원']]],
    ['시세·상품', [['quotes', '오늘 시세'], ['products', '상품 관리']]],
    ['사이트 꾸미기', [['shop', '배너·쇼핑몰 설정'], ['notice', '공지·후기·유튜브']]],
  ];
  const OWNER_NAV = [['posts', '블로그'], ['auto', '자동발행'], ['plan', '4주 실행계획'], ['reports', '리포트·스크린샷'], ['audit', '기술 감사'], ['settings', '사이트 설정']];
  const DEV_ONLY = OWNER_NAV.map(x => x[0]);
  const TITLES = {
    '': ['홈', ''], traffic: ['방문·유입', '사람 방문과 AI·검색 크롤러 기록입니다. 줄을 누르면 세부 내역이 열립니다.'],
    orders: ['결제 주문', ''], inquiries: ['예약·문의', '매장 방문·매입 예약과 상담 문의입니다. 연락한 뒤 상태를 바꿔 두세요.'],
    qna: ['1:1 문의', '회원이 남긴 문의입니다. 답을 저장하면 손님 마이페이지에 바로 보입니다.'], members: ['회원', ''],
    quotes: ['오늘 시세', ''], products: ['상품 관리', ''], shop: ['배너·쇼핑몰 설정', ''], notice: ['공지·후기·유튜브', ''],
    posts: ['블로그', ''], auto: ['자동발행', ''], plan: ['4주 실행계획', ''], reports: ['리포트·스크린샷', ''], audit: ['기술 감사', ''], settings: ['사이트 설정', ''],
    me: ['내 계정', '비밀번호를 바꿉니다. 처음 받은 비밀번호는 꼭 바꿔 주세요.'],
  };
  const route = () => location.hash.replace(/^#\/?/, '').split('/');
  const isOwner = () => ME && ME.role !== 'shop';

  function shell() {
    const link = ([k, t, b]) => `<a href="#/${k}" data-k="${k}">${t}${b ? `<span class="nb" data-b="${b}" hidden></span>` : ''}</a>`;
    $('#app').innerHTML = `<div class="shell"><aside class="side" id="side"><a class="brand" href="#/"><img src="/img/logo-dark.png" alt="문강금은"><span>관리자</span></a>
      <button class="navbtn" id="navbtn" type="button" aria-expanded="false" aria-controls="side-nav"><span>메뉴</span></button>
      <nav id="side-nav">${NAV.map(([g, list]) => `<p class="grp">${g}</p>${list.map(link).join('')}`).join('')}
        ${isOwner() ? `<p class="grp own">총괄 관리자 전용</p>${OWNER_NAV.map(link).join('')}` : ''}
        <div class="bottom">${link(['me', '내 계정'])}<a href="/" target="_blank" rel="noopener">사이트 보기 ↗</a><a href="#" id="logout">로그아웃</a></div></nav>
      <p class="who"><b>${esc(ME.name || ME.login_id)}</b>${ME.role === 'shop' ? '문강금은 관리자' : '총괄 관리자'} · ${esc(ME.login_id)}</p></aside>
      <main class="main"><div class="top" id="top"></div><div id="view"></div></main></div>`;
    $('#navbtn').onclick = () => { const open = $('#side').classList.toggle('open'); $('#navbtn').setAttribute('aria-expanded', open); $('#navbtn span').textContent = open ? '닫기' : '메뉴'; };
    $('#side-nav').addEventListener('click', e => { if (e.target.closest('a')) { $('#side').classList.remove('open'); $('#navbtn span').textContent = '메뉴'; } });
    $('#logout').onclick = async e => { e.preventDefault(); await api('/logout', { method: 'POST' }).catch(() => {}); ME = null; loginView(); };
  }
  function setTop(title, o = {}) {
    $('#top').innerHTML = `<div class="tt">${o.back ? `<a class="back" href="${o.back[0]}">← ${esc(o.back[1])}</a>` : ''}<h1>${esc(title)}</h1>${o.desc ? `<p>${o.desc}</p>` : ''}</div>${o.tool ? `<div class="tool">${o.tool}</div>` : ''}`;
  }
  function paintNav() {
    const cur = route()[0] || '';
    $$('#side-nav a[data-k]').forEach(a => a.classList.toggle('on', a.dataset.k === cur));
    $$('#side-nav [data-b]').forEach(s => { const n = BADGE[s.dataset.b] || 0; s.hidden = !n; s.textContent = n; });
  }
  async function refreshBadges() {
    try { const d = await api('/home-dash'); BADGE = { ship: d.todo.paid + d.todo.pending, inq: d.todo.inquiries, qna: d.todo.qna }; paintNav(); return d; } catch (_) { return null; }
  }
  async function go() {
    if (!ME) return;
    const r = route(); const v = r[0] || '';
    if (ME.role === 'shop' && DEV_ONLY.includes(v)) { location.hash = '#/'; return; }
    const fn = v === '' ? views.home : views[v];
    if (!fn || v === 'home') { location.hash = '#/'; return; }
    paintNav(); closeModal();
    const T = TITLES[v] || [v, '']; setTop(T[0], { desc: T[1] });
    $('#view').innerHTML = '<p class="help">불러오는 중…</p>'; window.scrollTo(0, 0);
    try {
      await fn(r.slice(1));
      const h = $('#view > h1:first-child');   // 기존 화면의 제목 옆 설명을 위 머리말로
      if (h && !T[1]) { const sp = h.querySelector('.muted, .small'); if (sp) setTop(T[0], { desc: esc(sp.textContent.trim()) }); }
    } catch (e) { $('#view').innerHTML = `<div class="box bad">${esc(e.message)}</div>`; }
  }
  window.addEventListener('hashchange', go);

  function loginView() {
    $('#app').innerHTML = `<div class="login-wrap"><div class="login-art" style="background-image:url(/img/store.jpg)"><b>문강금은</b><p>종로3가 금거래소 · 홈페이지 관리자</p></div>
      <form class="login" id="lf"><img src="/img/logo-dark.png" alt="문강금은"><h1>관리자 로그인</h1><p class="sub">받은 아이디와 비밀번호를 넣어 주세요.</p>
      <label for="lid">아이디</label><input type="text" id="lid" autocomplete="username" autocapitalize="off" required>
      <label for="lpw">비밀번호</label><input type="password" id="lpw" autocomplete="current-password" required>
      <div class="actions"><button class="btn pri block">로그인</button></div><p class="help" id="lerr" role="alert"></p></form></div>`;
    $('#lf').onsubmit = async e => {
      e.preventDefault();
      try { await api('/login', { method: 'POST', body: { id: $('#lid').value, pw: $('#lpw').value } }); await boot(); }
      catch (err) { $('#lerr').textContent = err.message; }
    };
    $('#lid').focus();
  }
  async function boot() {
    let me; try { me = await api('/me'); } catch (_) { return; }
    ME = me.admin || {}; shell(); await go(); refreshBadges();
  }

  // ── 그래프 도우미 ──
  const nice = (m) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, m))); return [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= m); };
  const short = (v) => v >= 100000000 ? `${Math.round(v / 10000000) / 10}억` : v >= 10000 ? `${Math.round(v / 1000) / 10}만` : num(v);
  function chart(days, key, o) {
    const W = 760, H = 210, L = 46, R = 8, T = 12, B = 26;
    const vals = days.map(d => d[key] || 0);
    const max = nice(Math.max(o.min || 4, ...vals));
    const bw = (W - L - R) / days.length, y = v => T + (H - T - B) * (1 - v / max), cx = i => L + i * bw + bw / 2;
    const grid = [0, .5, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="#EFEBE3"/><text x="${L - 8}" y="${y(max * f) + 4}" text-anchor="end">${short(max * f)}</text>`).join('');
    const marks = o.type === 'line'
      ? `<polyline points="${vals.map((v, i) => `${cx(i)},${y(v)}`).join(' ')}" fill="none" stroke="${o.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>${vals.map((v, i) => `<circle cx="${cx(i)}" cy="${y(v)}" r="3.2" fill="#fff" stroke="${o.color}" stroke-width="2"/>`).join('')}`
      : vals.map((v, i) => { const w = Math.min(26, bw * .6); return `<rect x="${cx(i) - w / 2}" y="${y(v)}" width="${w}" height="${Math.max(0, H - B - y(v))}" rx="3" fill="${o.color}"/>`; }).join('');
    const labels = days.map((d, i) => (i % 2 === (days.length - 1) % 2) ? `<text x="${cx(i)}" y="${H - 8}" text-anchor="middle">${md(d.date)}</text>` : '').join('');
    const hits = days.map((d, i) => `<rect class="hit" x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" data-t="${esc(`${md(d.date)} · ${o.label} <b>${num(vals[i])}${o.unit}</b>${o.extra ? o.extra(d) : ''}`)}"/>`).join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)} 날짜별 그래프">${grid}${marks}${labels}${hits}</svg>`;
  }
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; document.body.appendChild(tip);
  document.addEventListener('mousemove', e => {
    const h = e.target.closest && e.target.closest('.hit');
    if (!h) { tip.hidden = true; return; }
    tip.innerHTML = h.dataset.t; tip.hidden = false;
    tip.style.left = Math.min(innerWidth - tip.offsetWidth - 10, e.clientX + 14) + 'px'; tip.style.top = (e.clientY - tip.offsetHeight - 10) + 'px';
  });
  const delta = (a, b, unit, word) => {
    if (!a && !b) return `<small>${word} 0${unit}</small>`;
    if (!b) return `<small><i class="dl up">▲ 새로</i>${word} 0${unit}</small>`;
    const p = Math.round((a - b) / b * 1000) / 10;
    return `<small><i class="dl ${p >= 0 ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p)}%</i>${word} ${num(b)}${unit}</small>`;
  };
  const PAGE_NAME = { '/': '첫 화면', '/products': '전체 상품', '/price': '오늘의 금시세', '/sell': '금·은 팔기', '/cart': '장바구니', '/checkout': '주문서', '/blog': '금 정보(블로그)', '/about': '문강금은 소개', '/faq': '자주 묻는 질문', '/cs': '고객센터', '/login': '로그인', '/signup': '회원가입', '/mypage': '마이페이지', '/order-lookup': '주문 조회' };
  const pageName = (p) => `${esc(PAGE_NAME[p] || (p.startsWith('/products/') ? '상품 · ' + p.slice(10) : p.startsWith('/blog/') ? '글 · ' + p.slice(6) : p))}${PAGE_NAME[p] ? ` <span class="sub">${esc(p)}</span>` : ''}`;
  function bars(rows, total, type, name = (k) => esc(k)) {
    if (!rows.length) return '<p class="empty">아직 기록이 없습니다.</p>';
    const max = Math.max(1, ...rows.map(r => r.count));
    return `<table class="list"><tbody>${rows.map(r => `<tr ${type ? `class="drill" data-drill="${type}" data-key="${esc(r.key)}"` : ''}><td>${name(r.key)}</td><td class="bar-td"><div class="bar"><span><i style="width:${Math.max(2, r.count / max * 100)}%"></i></span><em>${num(r.count)}</em></div></td><td class="r sub">${total ? Math.round(r.count / total * 1000) / 10 + '%' : ''}</td></tr>`).join('')}</tbody></table>`;
  }

  // ── 홈: 처리할 일 ──
  let OF = { period: '30', stage: 'all', q: '', from: '', to: '' };
  views.home = async () => {
    const [d, sd] = await Promise.all([api('/home-dash'), api('/shop-dash')]);   // sd: 기존 대시보드(시세 전체·주문 단계·회원 현황)
    BADGE = { ship: d.todo.paid + d.todo.pending, inq: d.todo.inquiries, qna: d.todo.qna }; paintNav();
    setTop(`${ME.name || '문강금은'}님, 안녕하세요`, { desc: '오늘 방문과 결제, 처리할 일을 한눈에 봅니다. 숫자 아래 ▲▼는 어제(또는 직전 7일)와 비교한 증감입니다.' });
    const k = d.kpi, t = d.todo;
    const todo = [['pending', '입금 확인 대기', t.pending, '#/orders'], ['paid', '발주 확인 전', t.paid, '#/orders'], ['ready', '송장 입력 전', t.ready, '#/orders'],
      ['delayed', '출고 지연', t.delayed, '#/orders', true], ['', '1:1 문의 답변 대기', t.qna, '#/qna', true], ['', '새 예약·문의', t.inquiries, '#/inquiries', true]];
    if (t.quoteAge >= 2) todo.unshift(['', `시세 입력 ${t.quoteAge >= 999 ? '없음' : t.quoteAge + '일 지남'}`, 1, '#/quotes', true]);
    $('#view').innerHTML = `
<div class="kpis">
  <div class="kpi"><span>오늘 방문</span><b>${num(k.visitsToday)}회</b>${delta(k.visitsToday, k.visitsYesterday, '회', '어제')}</div>
  <div class="kpi"><span>최근 7일 방문</span><b>${num(k.visits7)}회</b>${delta(k.visits7, k.visitsPrev7, '회', '직전 7일')}</div>
  <div class="kpi"><span>오늘 결제</span><b>${num(k.paidToday.c)}건</b>${delta(k.paidToday.t, k.paidYesterday.t, '원', '어제')}<br><small>${num(k.paidToday.t)}원</small></div>
  <div class="kpi"><span>발송 전 주문</span><b>${num(k.toShip)}건</b><small><a href="#/orders" data-stage="todo">보낼 주문 보기 →</a></small></div>
</div>
<div class="card"><h2>처리할 일</h2><p class="h-sub">숫자가 있는 칸을 누르면 해당 목록으로 갑니다. 빨간 칸은 먼저 처리해 주세요.</p>
  <div class="todo-list">${todo.map(([st, label, n, href, red]) => `<a href="${href}" ${st ? `data-stage="${st}"` : ''} class="${!n ? 'zero' : red ? 'warn' : ''}"><span>${label}</span><b>${num(n)}건</b></a>`).join('')}</div></div>
<div class="cols">
  <div class="card"><div class="ch"><div><h2>방문</h2><p class="h-sub">최근 14일 · 사람 방문(페이지 조회) 수 · 그래프에 마우스를 올리면 그날 숫자</p></div><a class="btn sm" href="#/traffic">자세히</a></div>
    ${chart(d.series, 'visits', { type: 'line', color: '#1A1712', label: '방문', unit: '회' })}</div>
  <div class="card"><div class="ch"><div><h2>결제 금액</h2><p class="h-sub">최근 14일 결제 완료(취소·환불 제외) · 합계 ${num(d.series.reduce((a, x) => a + x.paid, 0))}원</p></div><a class="btn sm" href="#/orders">자세히</a></div>
    ${chart(d.series, 'paid', { type: 'bar', color: '#B08A2E', label: '결제', unit: '원', min: 100000, extra: (x) => ` · ${x.orders}건` })}</div>
</div>
<div class="cols">
  <div class="card"><div class="ch"><div><h2>최근 결제 주문</h2><p class="h-sub">최근 14일 중 5건</p></div><a class="btn sm" href="#/orders">결제 주문</a></div>
    ${d.recent.length ? `<table class="list rtbl"><thead><tr><th>결제 시각</th><th>상품</th><th class="r">금액</th><th>단계</th></tr></thead><tbody>${d.recent.map(o => `<tr><td class="nw">${dt(o.paid_at)}</td><td><a href="#/orders/${o.id}">${esc(o.items[0] || '')}${o.items.length > 1 ? ` 외 ${o.items.length - 1}` : ''}</a><br><span class="sub">${esc(o.buyer_name)}</span></td><td class="r nw">${num(o.total)}원</td><td><span class="tag ${OTAG[o.status] || ''}">${OL[o.status] || o.status}</span></td></tr>`).join('')}</tbody></table>` : '<p class="empty">최근 14일 결제 주문이 없습니다.</p>'}</div>
  <div class="card"><div class="ch"><div><h2>어디서 왔나</h2><p class="h-sub">최근 7일 유입 경로 상위 5개</p></div><a class="btn sm" href="#/traffic">방문·유입</a></div>
    ${bars(d.channels, d.channelTotal, '')}</div>
</div>
<div class="cols">
  <div class="card"><div class="ch"><div><h2>오늘 시세</h2><p class="h-sub">원/돈(3.75g) · ${esc(sd.quotes.updatedText || '')} 기준 · ${sd.quotes.source === 'manual' ? '직접 입력' : '자동 수집'} · 저장하면 홈·상품 가격에 바로 반영</p></div><a class="btn sm pri" href="#/quotes">시세 입력</a></div>
    <table class="list"><thead><tr><th>종목</th><th class="r">매입가</th><th class="r">판매가</th><th class="r">전일 대비</th></tr></thead><tbody>
    ${sd.quotes.rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td class="r">${fmt(r.buy)}</td><td class="r">${r.sell ? fmt(r.sell) : '-'}</td><td class="r ${r.diff > 0 ? 'up' : r.diff < 0 ? 'down' : ''}">${r.diff ? (r.diff > 0 ? '▲' : '▼') + fmt(Math.abs(r.diff)) : '-'}</td></tr>`).join('')}</tbody></table></div>
  <div class="card"><div class="ch"><div><h2>주문 현황</h2><p class="h-sub">최근 7일 ${num(sd.orders.week)}건 · 결제 ${num(sd.orders.weekSum)}원 · 단계별 전체 건수</p></div><a class="btn sm" href="#/orders">결제 주문</a></div>
    <div class="todo-list">${Object.entries(OL).map(([k, v]) => `<a href="#/orders" data-stage="${k === 'cancel' || k === 'refund' ? 'claim' : k}" class="${sd.orders.byStatus[k] ? '' : 'zero'}"><span>${v}</span><b>${num(sd.orders.byStatus[k] || 0)}건</b></a>`).join('')}</div></div>
</div>
<div class="card"><div class="ch"><div><h2>회원 현황</h2><p class="h-sub">전체 ${num(sd.members.total)}명 · 최근 7일 가입 ${num(sd.members.week)}명 · 오늘 가입 ${num(d.members.today)}명 · 구매 경험 ${num(sd.members.buyers)}명 · 적립금 잔액 ${num(sd.members.points)}원</p></div><a class="btn sm" href="#/members">회원</a></div>
  ${sd.members.recent.length ? `<table class="list"><thead><tr><th>이름</th><th>이메일</th><th>가입일</th><th class="r">적립금</th></tr></thead><tbody>${sd.members.recent.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.email)}</td><td class="nw">${d8(r.created_at)}</td><td class="r">${fmt(r.points)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">아직 가입한 회원이 없습니다.</p>'}</div>`;
    $$('#view [data-stage], #view a[href="#/orders"]').forEach(a => a.addEventListener('click', () => { OF = { ...OF, stage: a.dataset.stage || 'all', period: a.dataset.stage ? 'all' : '30' }; }));
  };

  // ── 방문·유입 ──
  let tvDays = 7;
  views.traffic = async () => {
    const t = await api('/traffic?days=' + tvDays);
    setTop('방문·유입', { desc: `${t.from} ~ ${t.to} · 사람 방문은 페이지를 연 횟수입니다. 줄을 누르면 어떤 페이지·날짜로 들어왔는지 열립니다.`, tool: `<div class="seg">${[[1, '오늘'], [7, '최근 7일'], [30, '최근 30일'], [90, '최근 90일']].map(([n, l]) => `<a data-tv="${n}" class="${tvDays === n ? 'on' : ''}">${l}</a>`).join('')}</div>` });
    $$('[data-tv]').forEach(a => a.onclick = () => { tvDays = Number(a.dataset.tv); views.traffic(); });
    const days = t.daily.map(d => ({ date: d.date, visits: d.human, ai: d.ai, search: d.search }));
    $('#view').innerHTML = `
<div class="kpis">
  <div class="kpi"><span>사람 방문</span><b>${num(t.byAgent.human || 0)}회</b><small>하루 평균 ${num(Math.round((t.byAgent.human || 0) / Math.max(1, t.days)))}회</small></div>
  <div class="kpi"><span>AI 답변엔진 크롤러</span><b>${num(t.byAgent['ai-bot'] || 0)}회</b><small>ChatGPT·Perplexity·Claude 등</small></div>
  <div class="kpi"><span>검색엔진 크롤러</span><b>${num(t.byAgent['search-bot'] || 0)}회</b><small>네이버·구글·빙 등</small></div>
  <div class="kpi"><span>방문자</span><b>${num((t.dims || {}).uv || 0)}명</b><small>하루 기준 중복 제외 · 바깥에서 들어온 방문 ${num((t.dims || {}).entries || 0)}회</small></div>
</div>
${days.length > 1 ? `<div class="card"><h2>날짜별 흐름</h2><p class="h-sub">사람 방문 수 · 마우스를 올리면 그날 AI·검색 크롤러 수도 보입니다.</p>${chart(days, 'visits', { type: 'line', color: '#1A1712', label: '사람', unit: '회', extra: (x) => ` · AI ${x.ai} · 검색 ${x.search}` })}</div>` : ''}
<div class="cols">
  <div class="card"><h2>유입 경로</h2><p class="h-sub">'직접 유입'은 주소를 바로 넣었거나 즐겨찾기로 들어온 방문입니다.</p>${bars(t.channels, t.total, 'channel')}</div>
  <div class="card"><h2>많이 본 페이지</h2><p class="h-sub">상위 15개</p>${bars(t.pages, t.total, 'page', pageName)}</div>
</div>
${t.dims ? `<div class="cols">
  <div class="card"><h2>어디서 들어왔나</h2><p class="h-sub">바깥(검색·SNS·AI 답변·다른 사이트·직접 입력)에서 들어온 방문을 묶음별로 셉니다.</p>${bars(t.dims.entry, t.dims.entries, '')}
    ${t.dims.entryHost.length ? `<details class="mini"><summary>사이트별 자세히</summary>${bars(t.dims.entryHost.map(r => ({ key: r.key.replace('|', ' · '), count: r.count })), t.dims.entries, '')}</details>` : ''}</div>
  <div class="card"><h2>결제로 이어진 유입</h2><p class="h-sub">이 기간 결제 완료 주문의 마지막 유입 경로 · 건수와 금액</p>${t.dims.orderSrc.length ? `<table class="list"><thead><tr><th>유입 경로</th><th class="r">주문</th><th class="r">결제 금액</th></tr></thead><tbody>${t.dims.orderSrc.map(r => `<tr><td>${esc(r.key)}</td><td class="r">${num(r.count)}건</td><td class="r">${num(r.sum)}원</td></tr>`).join('')}</tbody></table>` : '<p class="empty">이 기간 결제 주문이 없습니다.</p>'}</div>
  <div class="card"><h2>예약·문의로 이어진 유입</h2><p class="h-sub">이 기간 접수된 예약·문의의 마지막 유입 경로</p>${(t.dims.inqSrc || []).length ? `<table class="list"><thead><tr><th>유입 경로</th><th class="r">전체</th><th class="r">팔기</th><th class="r">구매</th><th class="r">상담</th></tr></thead><tbody>${t.dims.inqSrc.map(r => `<tr><td>${esc(r.key)}</td><td class="r">${num(r.count)}건</td><td class="r">${num(r.sell)}</td><td class="r">${num(r.buy)}</td><td class="r">${num(r.consult)}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">이 기간 예약·문의가 없습니다.</p>'}</div>
</div>
<div class="cols">
  <div class="card"><h2>AI 답변에서 들어온 방문</h2><p class="h-sub">ChatGPT·Perplexity·Gemini 등 답변 속 링크를 눌러 들어온 사람 방문입니다(크롤러 아님).</p>${bars(t.dims.ai, t.dims.entries, '')}</div>
  <div class="card"><h2>검색어</h2><p class="h-sub">이전 페이지 주소·광고 표시에 검색어가 남은 방문만 보입니다(네이버·구글은 대부분 숨김).</p>${bars(t.dims.kw, t.dims.entries, '')}</div>
</div>
<div class="cols">
  <div class="card"><h2>직접 방문 자세히</h2><p class="h-sub">이전 페이지 주소가 없는 방문을 앱 안 브라우저·주소 입력 등으로 다시 나눕니다.</p>${bars(t.dims.how, t.dims.entries, '')}</div>
  <div class="card"><h2>처음 들어온 페이지</h2><p class="h-sub">바깥에서 들어온 방문의 첫 페이지</p>${bars(t.dims.land, t.dims.entries, '', pageName)}</div>
</div>
<div class="cols">
  <div class="card"><h2>기기</h2><p class="h-sub">방문자 기준</p>${bars(t.dims.device, t.dims.uv, '')}</div>
  <div class="card"><h2>요일별 방문자</h2><p class="h-sub">이 기간 요일마다 합친 방문자 수</p>${bars(t.dims.week.slice(1).concat(t.dims.week.slice(0, 1)).map(r => ({ key: r.key + '요일', count: r.count })).sort(() => 0), t.dims.uv, '')}</div>
</div>` : ''}
<div class="cols">
  <div class="card"><h2>AI 답변엔진 크롤러</h2><p class="h-sub">AI 검색에 노출되기 전 단계 지표입니다.</p>${bars(t.aiBots, t.byAgent['ai-bot'], 'bot')}</div>
  <div class="card"><h2>검색엔진 크롤러</h2><p class="h-sub">검색 로봇이 수집해 간 기록입니다.</p>${bars(t.searchBots, t.byAgent['search-bot'], 'bot')}</div>
</div>`;
    $$('[data-drill]').forEach(row => row.onclick = async () => {
      const d = await api(`/traffic/drill?type=${row.dataset.drill}&key=${encodeURIComponent(row.dataset.key)}&days=${tvDays}`);
      modal(`<h2>${esc(d.title)}</h2><p class="help">${t.from} ~ ${t.to} · 방문 ${num(d.total)}회</p>
${d.groups.map(g2 => `<h3>${esc(g2.label)}</h3>${bars(g2.rows, d.total, '', g2.label.includes('페이지') ? pageName : undefined)}`).join('')}`);
    });
  };

  // ── 결제 주문 ──
  const PERIODS = [['today', '오늘'], ['yesterday', '어제'], ['7', '최근 7일'], ['30', '최근 30일'], ['all', '전체 기간'], ['pick', '날짜 고르기']];
  const STAGES = [['todo', '발송 전'], ['delayed', '출고 지연'], ['pending', '입금 대기'], ['paid', '결제 완료'], ['ready', '상품 준비 중'], ['shipping', '배송 중'], ['done', '배송 완료'], ['claim', '취소·환불'], ['all', '전체'], ['tried', '카드 결제 시도']];
  const itemsText = (o) => o.items.length ? `${esc(o.items[0].name)}${o.items[0].option_text ? ` <span class="sub">(${esc(o.items[0].option_text)})</span>` : ''} × ${o.items[0].qty}${o.items.length > 1 ? ` 외 ${o.items.length - 1}건` : ''}` : '(상품 없음)';
  const exportUrl = (ids) => `/api/admin/orders/export.csv?${ids ? 'ids=' + ids.join(',') : new URLSearchParams({ period: OF.period, from: OF.from, to: OF.to })}`;

  views.orders = async (args = []) => {
    if (args[0]) return orderDetail(args[0]);
    const d = await api('/orders?' + new URLSearchParams(OF));
    const c = d.counts;
    setTop('결제 주문', {
      desc: '입금 확인 → 발주 확인 → 송장 입력(발송) → 배송 완료 순서로 처리합니다. 취소·환불은 주문의 「자세히」에서 합니다.',
      tool: `<button class="btn sm" id="trkBulk" type="button">송장 일괄 입력</button><a class="btn sm" href="${exportUrl()}">발송 전 주문 엑셀</a>`,
    });
    const groups = {}; d.rows.forEach(o => { (groups[kday(o.created_at)] = groups[kday(o.created_at)] || []).push(o); });
    $('#view').innerHTML = `
<details class="flowbox"><summary>주문 처리 흐름 보기 — 결제·발송·취소·환불</summary><div class="flow">
  <div class="fl"><b>무통장 입금</b><span>입금 대기<small>주문 접수</small></span><i>→</i><span>결제 완료<small>통장 확인 뒤 「입금 확인」</small></span><i>→</i><span>상품 준비 중<small>「발주 확인」</small></span><i>→</i><span>배송 중<small>택배사·송장 넣고 발송</small></span><i>→</i><span>배송 완료</span></div>
  <div class="fl"><b>카드 결제</b><span>결제 완료<small>토스페이먼츠 승인 즉시</small></span><i>→</i><span>상품 준비 중</span><i>→</i><span>배송 중</span><i>→</i><span>배송 완료</span></div>
  <div class="fl"><b>매장 수령</b><span>결제 완료</span><i>→</i><span>상품 준비 중</span><i>→</i><span>수령 준비 완료<small>송장 없이 처리</small></span><i>→</i><span>수령 완료</span></div>
  <div class="fl"><b>취소·환불</b><span>입금 전 취소<small>입금 대기 주문만</small></span><span>환불<small>카드는 결제 취소까지 자동, 무통장은 직접 송금 후 기록</small></span></div>
</div></details>
<div class="card ofbar">
  <div class="seg wrap">${PERIODS.map(([k, l]) => `<a data-p="${k}" class="${OF.period === k ? 'on' : ''}">${l}</a>`).join('')}</div>
  ${OF.period === 'pick' ? `<div class="ofpick"><input type="date" id="ofFrom" value="${esc(OF.from)}"> ~ <input type="date" id="ofTo" value="${esc(OF.to)}"><button class="btn sm" id="ofGo" type="button">보기</button></div>` : ''}
  <div class="seg wrap">${STAGES.map(([k, l]) => `<a data-s="${k}" class="${OF.stage === k ? 'on' : ''}">${l} ${k === 'delayed' || k === 'pending' ? (c[k] ? `<b>${c[k]}</b>` : '0') : num(c[k])}</a>`).join('')}</div>
  <input type="search" class="o-q" id="oq" placeholder="주문번호·이름·전화·송장·상품 찾기" value="${esc(OF.q)}">
</div>
<div class="kpis">
  <div class="kpi"><span>결제 완료</span><b>${num(d.paid.c)}건</b><small>${num(d.paid.t)}원 · 취소·환불 제외</small></div>
  <div class="kpi"><span>발송 전</span><b>${num(c.todo)}건</b><small>${c.delayed ? `<i class="dl down">출고 지연 ${c.delayed}건</i>` : '출고 지연 없음'} · 결제 뒤 ${d.delayDays}일 기준</small></div>
  <div class="kpi"><span>배송 중</span><b>${num(c.shipping)}건</b><small>입금 대기 ${num(c.pending)}건</small></div>
  <div class="kpi"><span>취소·환불</span><b>${num(c.claim)}건</b><small>이 기간 기준</small></div>
</div>
<div class="obar"><label><input type="checkbox" id="oAll"> 전체 선택</label><span class="o-n" id="oN">0건 선택</span>
  <button class="btn sm" data-bulk="prepare" type="button">발주 확인</button><button class="btn sm" data-bulk="done" type="button">배송 완료</button><button class="btn sm" id="oXls" type="button">선택 엑셀</button></div>
${d.rows.length ? Object.entries(groups).map(([day, list]) => `<section class="oday"><h3>${dayTitle(day)} <small>${list.length}건 · ${num(list.filter(o => o.paid_at && !['cancel', 'refund'].includes(o.status)).reduce((a, o) => a + o.total, 0))}원</small></h3>
${list.map(o => `<div class="orow ${['cancel', 'refund', 'done'].includes(o.status) ? 'off' : ''}" data-id="${o.id}">
  <input type="checkbox" class="opick" value="${o.id}" aria-label="${esc(o.order_no)} 선택">
  <span class="o-time">${hm(o.created_at)}</span>
  <div class="o-main"><p class="o-items">${itemsText(o)}</p>
    <p class="o-to">${o.receive_method === 'pickup' ? `<b>매장 수령</b> · ${esc(o.buyer_name)} ${esc(o.buyer_phone)}` : `<b>${esc(o.receiver_name || o.buyer_name)}</b> ${esc(o.receiver_phone || o.buyer_phone)} · ${esc(o.addr1 || '')} ${esc(o.addr2 || '')}`}</p>
    ${o.memo ? `<p class="o-memo">배송 메모: ${esc(o.memo)}</p>` : ''}${o.admin_memo ? `<p class="o-admin">관리자 메모: ${esc(o.admin_memo)}</p>` : ''}
    ${o.fail_msg && !o.paid_at ? `<p class="o-memo">결제 실패: ${esc(o.fail_msg)}</p>` : ''}
    <p class="o-id">${esc(o.order_no)} · ${PAYL[o.pay_method] || o.pay_method} · ${o.member_id ? '회원' : '비회원'}${o.src_text ? ` · 유입 ${esc(o.src_text)}` : ''}</p></div>
  <div class="o-side"><b>${num(o.total)}원</b><span><span class="tag ${OTAG[o.status] || ''}">${o.paid_at || o.pay_method === 'bank' ? OL[o.status] : '결제 미완료'}</span>${o.delayed ? ' <span class="tag bad">출고 지연</span>' : ''}</span>
    ${o.tracking_no ? `<span class="o-inv">${esc(o.courier || '')} ${esc(o.tracking_no)}</span>` : ''}<a class="btn sm" href="#/orders/${o.id}">자세히</a></div>
</div>`).join('')}</section>`).join('') : '<div class="card"><p class="empty">이 조건에 맞는 주문이 없습니다.</p></div>'}`;
    const reload = () => views.orders();
    $$('[data-p]').forEach(a => a.onclick = () => { OF.period = a.dataset.p; if (OF.period !== 'pick') reload(); else views.orders(); });
    $$('[data-s]').forEach(a => a.onclick = () => { OF.stage = a.dataset.s; reload(); });
    if ($('#ofGo')) $('#ofGo').onclick = () => { OF.from = $('#ofFrom').value; OF.to = $('#ofTo').value; reload(); };
    $('#oq').onchange = () => { OF.q = $('#oq').value.trim(); reload(); };
    const picked = () => $$('.opick:checked').map(x => Number(x.value));
    const paint = () => { $('#oN').textContent = `${picked().length}건 선택`; $$('.orow').forEach(r => r.classList.toggle('picked', r.querySelector('.opick').checked)); };
    $$('.opick').forEach(x => x.onchange = paint);
    $('#oAll').onchange = (e) => { $$('.opick').forEach(x => { x.checked = e.target.checked; }); paint(); };
    $$('[data-bulk]').forEach(b => b.onclick = () => busy(b, async () => {
      const ids = picked(); if (!ids.length) throw new Error('주문을 먼저 골라 주세요.');
      if (!confirm(`${ids.length}건을 「${b.textContent}」 처리할까요?`)) return;
      const r = await api('/orders-bulk', { method: 'POST', body: { ids, act: b.dataset.bulk } });
      toast(`${r.ok}건 처리${r.errors.length ? ` · ${r.errors.length}건 건너뜀(${r.errors[0]})` : ''}`, !!r.errors.length && !r.ok); refreshBadges(); views.orders();
    }));
    $('#oXls').onclick = () => { const ids = picked(); if (!ids.length) return toast('주문을 먼저 골라 주세요.', true); location.href = exportUrl(ids); };
    $('#trkBulk').onclick = () => {
      modal(`<h2>송장 일괄 입력</h2><p class="help">한 줄에 주문 하나씩 <b>주문번호 송장번호</b>를 붙여 넣으세요. 택배사가 다르면 <b>주문번호,택배사,송장번호</b>로 적습니다. 결제 완료·상품 준비 중 주문은 바로 「배송 중」으로 바뀝니다.</p>
<label>기본 택배사</label><select id="tbC">${d.couriers.map(x => `<option>${esc(x)}</option>`).join('')}</select>
<label>주문번호 · 송장번호</label><textarea id="tbT" style="min-height:220px" placeholder="MK20261119-0001 123456789012&#10;MK20261119-0002,우체국택배,6012345678901"></textarea>
<div class="actions"><button class="btn pri" id="tbGo" type="button">송장 저장·발송 처리</button></div><div id="tbR"></div>`);
      $('#tbGo').onclick = (e) => busy(e.target, async () => {
        const r = await api('/orders-tracking', { method: 'POST', body: { courier: $('#tbC').value, text: $('#tbT').value } });
        $('#tbR').innerHTML = `<div class="box ${r.errors.length ? 'warn' : 'ok'}">${r.ok}건 처리${r.errors.length ? `<ul>${r.errors.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`;
        refreshBadges(); if (!r.errors.length) { closeModal(); views.orders(); }
      });
    };
  };

  async function orderDetail(id) {
    const d = await api('/orders/' + id);
    const o = d.order, pickup = o.receive_method === 'pickup', card = o.pay_method !== 'bank', pg = d.pg || {}, sx = d.src;
    setTop('결제 주문 상세', { back: ['#/orders', '결제 주문'], desc: `${esc(o.order_no)} · ${dt(o.created_at)} 주문 · ${card ? '카드 결제' : '무통장 입금'} · ${pickup ? '매장 수령' : '택배'}` });
    const stop = ['cancel', 'refund'].includes(o.status);
    const steps = [['주문 접수', o.created_at], [card ? '결제 완료' : '입금 확인', o.paid_at], ['상품 준비 중', o.ready_at], [pickup ? '수령 준비 완료' : '배송 중', o.shipped_at], [pickup ? '수령 완료' : '배송 완료', o.done_at]];
    const kv = (rows) => `<table class="list kv"><tbody>${rows.filter(Boolean).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</tbody></table>`;
    const naverTrack = d.track || '';
    const btn = (act, label, cls = '') => `<button class="btn ${cls}" data-act="${act}" type="button">${label}</button>`;
    const shipForm = (['paid', 'ready', 'shipping'].includes(o.status)) ? `
      <div class="fgrid"><div><label class="sm">택배사</label><select id="oc">${d.couriers.map(x => `<option ${o.courier === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
      <div><label class="sm">송장번호</label><input type="text" id="otn" value="${esc(o.tracking_no || '')}" placeholder="숫자만" inputmode="numeric"></div></div>
      <div class="actions">${o.status === 'shipping' ? btn('tracking', '송장 고치기') + btn('done', pickup ? '수령 완료' : '배송 완료', 'pri') : btn('ship', pickup ? '수령 준비 완료' : '송장 저장·발송 처리', 'pri')}</div>` : '';
    $('#view').innerHTML = `
<div class="stepbar ${stop ? 'stop' : ''}">${steps.map(([l, ts], i) => `<div class="st ${ts ? 'on' : ''}"><b>${i + 1}</b><span>${l}</span><small>${ts ? dt(ts) : '-'}</small></div>`).join('')}</div>
${stop ? `<div class="box bad"><b>${o.status === 'refund' ? '환불한 주문' : '취소된 주문'}</b>${o.canceled_at ? ` · ${dt(o.canceled_at)}` : ''}${!o.paid_at && card ? ' · 카드 결제를 끝내지 않은 주문' : ''}</div>` : ''}
${o.delayed ? `<div class="box warn">결제 뒤 오래 지났는데 아직 발송 전입니다. 손님께 진행 상황을 알려 주세요.</div>` : ''}
<div class="cols">
  <div class="card"><h2>결제</h2><p class="h-sub">주문번호 ${esc(o.order_no)}</p>${kv([
    ['단계', `<span class="tag ${OTAG[o.status] || ''}">${o.paid_at || !card ? OL[o.status] : '결제 미완료'}</span>`],
    ['결제 금액', `<b>${num(o.total)}원</b>`], ['결제 수단', !card ? '무통장 입금' : `${PAYL[o.pay_method]}${pg.pg === 'seed' ? ' (씨드페이먼츠)' : ''}${pg.env === 'test' ? ' · 테스트 서버' : ''}`],
    pg.cardName ? ['카드', `${esc(pg.cardName)} ${esc(pg.cardNo || '')}${pg.quota && pg.quota !== '00' ? ` · ${esc(pg.quota)}개월` : ' · 일시불'}`] : null,
    pg.authCode ? ['승인번호', esc(pg.authCode)] : null, pg.tid ? ['거래번호(TID)', `<span class="sub">${esc(pg.tid)}</span>`] : null,
    pg.refunded ? ['취소한 금액', `${num(pg.refunded)}원`] : null,
    pg.fail ? ['결제 실패', `<span class="up">${esc(pg.fail.msg || '')}</span>`] : null,
    ['상품 합계', `${num(o.items_total)}원`], ['배송비', `${num(o.shipping_fee)}원`],
    o.coupon_discount ? ['쿠폰', `-${num(o.coupon_discount)}원 <span class="sub">${esc(o.coupon_code || '')}</span>`] : null,
    o.point_used ? ['적립금 사용', `-${num(o.point_used)}원`] : null,
    o.point_earned ? ['적립 예정', `${num(o.point_earned)}원`] : null,
    ['결제 시각', dt(o.paid_at)], o.pay_key && !pg.tid ? ['결제 키', `<span class="sub">${esc(o.pay_key)}</span>`] : null,
  ])}</div>
  <div class="card"><h2>${pickup ? '매장 수령' : '배송'}</h2>${o.tracking_no ? `<p class="h-sub">${esc(o.courier || '')} ${esc(o.tracking_no)} · <a href="${naverTrack}" target="_blank" rel="noopener">배송 조회 ↗</a></p>` : '<p class="h-sub">아직 송장이 없습니다.</p>'}${kv([
    pickup ? null : ['받는 분', esc(o.receiver_name || o.buyer_name)], pickup ? null : ['연락처', esc(o.receiver_phone || o.buyer_phone)],
    pickup ? null : ['주소', `${o.zipcode ? `(${esc(o.zipcode)}) ` : ''}${esc(o.addr1 || '')} ${esc(o.addr2 || '')}`],
    o.memo ? ['요청 사항', esc(o.memo)] : null,
    ['주문하신 분', `${esc(o.buyer_name)} · ${esc(o.buyer_phone)}${o.buyer_email ? ` · ${esc(o.buyer_email)}` : ''}`],
    ['회원', d.member ? `${esc(d.member.name)} <span class="sub">${esc(d.member.email)} · 적립금 ${num(d.member.points)}원</span>` : '비회원'],
  ])}${shipForm}</div>
</div>
<div class="card"><h2>유입 경로</h2>${sx ? `<table class="list kv"><tbody><tr><th>결제로 이어진 유입</th><td><b>${esc(sx.last.group)}</b>${sx.last.kw ? ` · 검색어 '${esc(sx.last.kw)}'` : ''}${sx.last.host && !/검색$/.test(sx.last.group) ? ` · ${esc(sx.last.host)}` : ''}${sx.last.camp ? ` · ${esc(sx.last.camp)}` : ''}${sx.last.how ? ` · ${esc(sx.last.how)}` : ''}</td></tr><tr><th>처음 들어온 곳</th><td>${esc(sx.first.group)}${sx.first.kw ? ` · '${esc(sx.first.kw)}'` : ''} <span class="sub">${esc((sx.first.at || '').slice(0, 10))} · 첫 페이지 ${esc(sx.first.land || '/')}</span></td></tr><tr><th>방문 횟수·기기</th><td>${num(sx.visits)}번째 방문 · ${esc(sx.device || '')}${sx.app ? ` · ${esc(sx.app)}` : ''}</td></tr>${sx.last.ref ? `<tr><th>이전 페이지</th><td class="sub">${esc(sx.last.ref)}</td></tr>` : ''}</tbody></table>` : '<p class="empty">유입 기록이 없습니다(관리자 수동 주문이거나 브라우저가 기록을 막음).</p>'}</div>
<div class="card"><h2>상품</h2>${d.items.map(i => `<div class="oitem">${i.image ? `<img src="${esc(i.image)}" alt="">` : '<span class="ph"></span>'}<div><b>${esc(i.name)}</b>${i.option_text ? `<br><span class="sub">${esc(i.option_text)}</span>` : ''}</div><div class="r nw">${num(i.unit_price)}원 × ${i.qty}<br><b>${num(i.unit_price * i.qty)}원</b></div></div>`).join('')}</div>
<div class="cols">
  <div class="card"><h2>처리</h2><p class="h-sub">지금 단계: ${OL[o.status]}</p><div class="actions">
    ${o.status === 'pending' && !card ? btn('confirm', '입금 확인', 'pri') : ''}${o.status === 'paid' ? btn('prepare', '발주 확인', 'pri') : ''}
    ${['ready', 'shipping', 'done'].includes(o.status) ? btn('back', '한 단계 되돌리기') : ''}
    ${o.status === 'pending' ? btn('cancel', '주문 취소', 'danger') : ''}${['paid', 'ready', 'shipping', 'done'].includes(o.status) ? btn('refund', '환불', 'danger') : ''}
    ${stop ? '<span class="help">더 처리할 일이 없습니다.</span>' : ''}</div>
    <p class="help">${card ? '카드·간편결제 주문의 「환불」은 결제 취소(씨드페이먼츠)까지 바로 진행됩니다.' : '무통장 주문의 「환불」은 손님 계좌로 직접 보낸 뒤 기록만 남깁니다.'}</p></div>
  <div class="card"><h2>관리자 메모</h2><p class="h-sub">손님에게는 보이지 않습니다. 통화 내용·특이 사항을 남겨 두세요.</p>
    <textarea id="amemo" style="min-height:90px">${esc(o.admin_memo || '')}</textarea><div class="actions"><button class="btn" data-act="memo" type="button">메모 저장</button></div></div>
</div>
<div class="card"><h2>처리 기록</h2><p class="h-sub">누가 언제 단계를 바꾸고, 송장을 넣고, 환불했는지 남습니다.</p>
  ${d.logs.length ? `<table class="list"><thead><tr><th>시각</th><th>처리</th><th>내용</th><th>담당</th></tr></thead><tbody>${d.logs.map(l => `<tr><td class="nw">${dt(l.at)}</td><td><b>${esc(l.action)}</b></td><td>${esc(l.detail || '')}</td><td class="nw">${esc(l.by_admin || '')}</td></tr>`).join('')}</tbody></table>` : '<p class="empty">아직 기록이 없습니다.</p>'}</div>`;
    const run = async (body, msg) => { await api(`/orders/${o.id}/act`, { method: 'POST', body }); toast(msg); refreshBadges(); orderDetail(o.id); };
    $$('[data-act]').forEach(b => b.onclick = () => busy(b, async () => {
      const a = b.dataset.act;
      if (a === 'memo') return run({ act: 'memo', admin_memo: $('#amemo').value }, '메모를 저장했습니다.');
      if (a === 'ship' || a === 'tracking') return run({ act: a, courier: $('#oc').value, tracking_no: $('#otn').value }, a === 'ship' ? '발송 처리했습니다.' : '송장을 고쳤습니다.');
      if (a === 'refund' || a === 'cancel') {
        modal(`<h2>${a === 'refund' ? '환불' : '주문 취소'}</h2>
<div class="box ${a === 'refund' ? 'bad' : 'warn'}">${a === 'refund' ? (card ? `${PAYL[o.pay_method]} 결제 ${num(o.total)}원을 결제대행사에서 바로 취소합니다. 취소한 결제는 되돌릴 수 없습니다.` : `손님 계좌로 ${num(o.total)}원을 직접 보낸 뒤 눌러 주세요. 이 버튼은 기록과 적립금·쿠폰 정리만 합니다.`) : '입금 전 주문을 취소합니다. 사용한 쿠폰과 적립금은 되돌려집니다.'}</div>
<label>사유</label><input type="text" id="rsn" placeholder="예: 손님 요청 · 재고 없음 · 주소 오류">
<div class="actions"><button class="btn danger" id="rGo" type="button">${a === 'refund' ? '환불하기' : '취소하기'}</button><button class="btn" type="button" id="rNo">닫기</button></div>`);
        $('#rNo').onclick = closeModal;
        $('#rGo').onclick = (e) => busy(e.target, async () => { await run({ act: a, reason: $('#rsn').value }, a === 'refund' ? '환불했습니다.' : '주문을 취소했습니다.'); closeModal(); });
        return;
      }
      const label = { confirm: '입금을 확인', prepare: '발주를 확인', done: '완료', back: '한 단계 되돌리기' }[a];
      if (!confirm(`${label} 처리할까요?`)) return;
      await run({ act: a }, `${b.textContent} 처리했습니다.`);
    }));
  }

  // ── 결제(씨드페이먼츠) — 총괄 관리자: 상태·연결 점검·켜기/끄기 ──
  async function payPanel() {
    const st = await api('/pay/status').catch(() => null); if (!st) return;
    const box = document.createElement('div'); box.className = 'card'; box.id = 'payCard';
    const paint = (s, p) => {
      box.innerHTML = `<div class="ch"><div><h2>카드·간편결제(씨드페이먼츠)</h2><p class="h-sub">신용·체크카드·카카오페이·네이버페이 · 상점 ID ${esc(s.mid)}${s.test ? ' · 테스트 서버' : ''}</p></div>
        <span class="tag ${s.enabled ? 'ok' : 'warn'}">${s.enabled ? '홈페이지 결제 켜짐' : '꺼짐'}</span></div>
        <table class="list kv"><tbody>
        <tr><th>상점키</th><td>${s.keySet ? '<span class="tag ok">설정됨</span>' : '<span class="tag bad">없음 — Railway 변수 SEEDPAY_MERCHANT_KEY</span>'}</td></tr>
        <tr><th>한국 중계</th><td>${s.relay.on ? `켜짐 · ${esc(s.relay.url)}` : '꺼짐(Railway 변수 SEEDPAY_RELAY_URL)'}<br><span class="sub">중계 키 해시(Supabase 함수 비밀값 RELAY_KEY_SHA256): ${esc(s.relay.keyHash || '-')}</span></td></tr>
        <tr><th>결제통보 URL</th><td><span class="sub">${esc(s.notiUrl)}</span> — 가맹점 관리자 › 결제결과 통보관리에 등록</td></tr>
        <tr><th>연결 점검</th><td>${p ? `<span class="tag ${p.verdict === 'ok' ? 'ok' : 'bad'}">${p.verdict === 'ok' ? '통과' : p.verdict === 'blocked' ? '해외 IP 차단(한국 중계 필요)' : '오류'}</span> <span class="sub">${p.via === 'relay' ? '중계 경유' : '직접'} · 승인 주소 응답 ${p.direct.status}${p.relay && p.relay.error ? ' · ' + esc(p.relay.error) : ''}</span>` : '<span class="sub">아직 점검 안 함</span>'}</td></tr>
        </tbody></table>
        <div class="actions"><button class="btn" id="payProbe" type="button">결제 서버 연결 점검</button>
        <button class="btn ${s.enabled ? 'danger' : 'pri'}" id="payToggle" type="button">${s.enabled ? '홈페이지 결제 끄기' : '홈페이지 결제 켜기'}</button>
        <a class="btn" href="/checkout?pg=test" target="_blank" rel="noopener">시험 결제 주소(/checkout?pg=test)</a></div>
        <p class="help">결제를 꺼 둔 상태에서도 시험 결제 주소에서는 카드·간편결제를 쓸 수 있습니다. 켜기는 연결 점검이 통과해야 됩니다.</p>`;
      $('#payProbe').onclick = (e) => busy(e.target, async () => { const r = await api('/pay/probe', { method: 'POST' }); paint(s, r); });
      $('#payToggle').onclick = (e) => busy(e.target, async () => { if (!confirm(s.enabled ? '홈페이지 카드·간편결제를 끌까요?' : '홈페이지 카드·간편결제를 켤까요? 손님 주문서에 바로 보입니다.')) return; const r = await api('/pay/enable', { method: 'POST', body: { on: !s.enabled } }); toast(r.enabled ? '결제를 켰습니다' : '결제를 껐습니다'); paint(r, p); });
    };
    paint(st, null);
    $('#view').prepend(box);
  }

  // ── 1:1 문의 ──
  views.qna = async () => {
    const rows = await api('/qna');
    const open = rows.filter(q => !q.answer).length;
    setTop('1:1 문의', { desc: `답변 대기 ${open}건 · 답을 저장하면 손님 마이페이지에 바로 보입니다.` });
    $('#view').innerHTML = rows.length ? rows.map(q => `<div class="card"><div class="ch"><div><h2>${esc(q.title)}</h2><p class="h-sub">${dt(q.created_at)} · ${esc(q.kind || '')} · ${esc(q.name)} ${esc(q.phone || '')}</p></div>${q.answer ? '<span class="tag ok">답변 완료</span>' : '<span class="tag bad">답변 대기</span>'}</div>
<p style="white-space:pre-line;margin:0 0 10px">${esc(q.body)}</p><label class="sm">답변</label><textarea data-qa="${q.id}" style="min-height:90px">${esc(q.answer || '')}</textarea>
<div class="actions"><button class="btn pri sm" data-qsave="${q.id}" type="button">답변 저장</button><button class="btn danger sm" data-qdel="${q.id}" type="button">삭제</button></div></div>`).join('') : '<div class="card"><p class="empty">문의가 없습니다.</p></div>';
    $$('[data-qsave]').forEach(b => b.onclick = () => busy(b, async () => { await api('/qna/' + b.dataset.qsave, { method: 'POST', body: { answer: $(`[data-qa="${b.dataset.qsave}"]`).value } }); toast('답변을 저장했습니다.'); refreshBadges(); views.qna(); }));
    $$('[data-qdel]').forEach(b => b.onclick = async () => { if (confirm('문의를 삭제할까요?')) { await api('/qna/' + b.dataset.qdel, { method: 'DELETE' }); views.qna(); } });
  };

  // ── 내 계정 ──
  views.me = async () => {
    $('#view').innerHTML = `<div class="card" style="max-width:520px"><h2>${esc(ME.name || '')} <span class="sub">${esc(ME.login_id)} · ${ME.role === 'shop' ? '문강금은 관리자' : '총괄 관리자'}</span></h2>
<form id="pwf"><label for="pc">지금 비밀번호</label><input type="password" id="pc" autocomplete="current-password" required>
<label for="pn">새 비밀번호 <small>8자 이상</small></label><input type="password" id="pn" minlength="8" autocomplete="new-password" required>
<label for="pn2">새 비밀번호 한 번 더</label><input type="password" id="pn2" minlength="8" autocomplete="new-password" required>
<div class="actions"><button class="btn pri">비밀번호 바꾸기</button></div></form></div>`;
    $('#pwf').onsubmit = async (e) => {
      e.preventDefault();
      if ($('#pn').value !== $('#pn2').value) return toast('새 비밀번호 두 칸이 다릅니다.', true);
      try { await api('/password', { method: 'POST', body: { cur: $('#pc').value, pw: $('#pn').value } }); e.target.reset(); toast('비밀번호를 바꿨습니다. 다음 로그인부터 새 비밀번호를 쓰세요.'); }
      catch (err) { toast(err.message, true); }
    };
  };

  // ── 시세 ──
  views.quotes = async () => {
    const d = await api('/quotes'); const sp = d.spot; const st = d.settings;
    $('#view').innerHTML = `<h1>시세 관리 <span class="muted small">단위: 원/돈(3.75g) · 저장 즉시 홈·시세표·제품 가격·llms.txt 반영, 이력 자동 저장</span></h1>
<div class="card"><h3 style="margin-top:0">오늘 시세 입력</h3><p class="small muted">매입가 = 고객이 파실 때 드리는 금액, 판매가 = 골드바·실버바 판매 기준(부가세 포함). 비워 두면 기존 값 유지. 판매가가 없는 종목은 "문의"로 표시됩니다.</p>
<div class="tbl"><table><thead><tr><th>코드</th><th>종목</th><th>순도</th><th class="num">매입가(원/돈)</th><th class="num">판매가(원/돈)</th><th class="num">전일 매입</th><th class="num">등락</th><th>비고</th><th>갱신</th><th></th></tr></thead><tbody id="qRows">${d.rows.map(r => `<tr data-code="${esc(r.code)}"><td class="small">${esc(r.code)}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.purity || '')}</td><td class="num"><input name="buy" type="number" step="100" value="${r.buy ?? ''}"></td><td class="num"><input name="sell" type="number" step="100" value="${r.sell ?? ''}" placeholder="문의"></td><td class="num muted">${fmt(r.prev_buy)}</td><td class="num ${r.diff > 0 ? 'up' : r.diff < 0 ? 'down' : ''}">${r.diff > 0 ? '+' : ''}${fmt(r.diff)} (${r.pct}%)</td><td><input name="note" value="${esc(r.note || '')}" style="text-align:left"></td><td class="small muted">${dt(r.updated_at)}</td><td><button class="btn sm danger" data-del="${esc(r.code)}">삭제</button></td></tr>`).join('')}</tbody></table></div>
<div class="toolbar" style="margin-top:10px"><button class="btn primary" id="saveQ">시세 저장</button><button class="btn" id="addQ">+ 종목 추가</button><span class="sp"></span><a class="btn" href="/api/admin/quotes/template.xlsx">엑셀 양식(현재 값)</a><label class="btn" for="qFile">엑셀 업로드</label><input type="file" id="qFile" accept=".xlsx,.xls,.csv" hidden></div><div id="upResult"></div></div>
<div class="card"><h3 style="margin-top:0">14K·18K 주얼리 환산 기준</h3>
  <p class="small muted">14K 중량 ÷ 3.75 = 14K 돈 수 → 14K 돈 수 × 순금 환산 계수 = 순금 돈 수 → 순금 판매가 × 순금 돈 수 + 공임 = 판매가. 18K를 고르면 중량 = 14K 중량 × 18K 중량 배수.</p>
  <form id="karatForm" class="form"><div class="row3"><label>14K 순금 환산 계수 <input name="k14_pure_factor" type="number" step="0.0001" value="${esc(st.k14_pure_factor)}"></label><label>18K 중량 배수 <input name="k18_weight_factor" type="number" step="0.01" value="${esc(st.k18_weight_factor)}"></label><label>18K 순금 환산 계수 <input name="k18_pure_factor" type="number" step="0.0001" value="${esc(st.k18_pure_factor)}"></label></div>
  <p class="small" id="karatEx"></p><button class="btn primary">환산 기준 저장</button></form></div>
<div class="card"><h3 style="margin-top:0">실시간 시세 수집</h3>
  <p>${d.live.fetchedAt ? `마지막 수집 <b>${dt(d.live.fetchedAt)}</b> · 출처 <b>${esc(d.live.source || '-')}</b>${d.live.officialAt ? ' · 고시 ' + esc(d.live.officialAt) : ''}` : '<span class="pill warn">아직 수집 안 됨</span>'}${d.live.error ? ` <span class="pill warn">최근 오류: ${esc(d.live.error)}</span>` : ''}</p>
  <form id="liveForm" class="form"><div class="row3"><label>시세 반영 방식 <select name="quote_source">${[['manual', '직접 입력만(권장)'], ['live', '실시간 수집 자동 반영'], ['spot', '국제시세 환산(하루 2회)']].map(([v, l]) => `<option value="${v}"${st.quote_source === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label><label>수집 주기(분) <input name="live_interval_min" type="number" min="1" max="60" value="${esc(st.live_interval_min)}"></label><label>매입가 조정(%) <input name="live_buy_adj_pct" type="number" step="0.1" value="${esc(st.live_buy_adj_pct)}"></label></div>
  <div class="row3"><label>판매가 조정(%) <input name="live_sell_adj_pct" type="number" step="0.1" value="${esc(st.live_sell_adj_pct)}"></label></div>
  <div class="toolbar"><button class="btn primary">저장</button><button type="button" class="btn gold" id="liveNow">지금 수집</button></div></form>
  <p class="small muted">실시간 모드에서는 위 표에 직접 넣은 값이 다음 수집 때 덮어써집니다. 매장 가격을 따로 운영하려면 '직접 입력만'으로 바꾸세요. 조정 예: 매입가 -1 → 고시가보다 1% 낮게, 판매가 2 → 2% 높게 표시.</p></div>
<div class="grid g2">
  <div class="card"><h3 style="margin-top:0">국제 시세 환산(참고)</h3>
    <p>${sp.available ? `XAU <b>$${sp.xau}</b>/oz${sp.xag ? ` · XAG $${sp.xag}` : ''}${sp.xpt ? ` · XPT $${sp.xpt}` : ''} · USDKRW <b>${sp.usdkrw}</b> · 순금 환산 <b>${fmt(sp.gold_krw_g)}원/g · ${fmt(sp.gold_krw_don)}원/돈</b><br><span class="small muted">${esc(sp.updated_at)} · ${esc(sp.source)}</span>` : '<span class="pill warn">아직 조회 안 됨</span>'}</p>
    <form id="spotForm" class="form"><div class="row3"><label>매입 스프레드(%) <input name="spot_buy_spread_pct" type="number" step="0.1" value="${esc(st.spot_buy_spread_pct)}"></label><label>판매 스프레드(%) <input name="spot_sell_spread_pct" type="number" step="0.1" value="${esc(st.spot_sell_spread_pct)}"></label><label>제품 마진(%) <input name="margin_pct" type="number" step="0.1" value="${esc(st.margin_pct)}"></label></div>
    <label class="check"><input type="checkbox" name="spot_fetch" ${st.spot_fetch !== '0' ? 'checked' : ''}> 국제시세 자동 조회(참고 표시)</label>
    <label>시세 안내 문구 <textarea name="quote_note" style="min-height:60px">${esc(st.quote_note)}</textarea></label>
    <div class="toolbar"><button class="btn primary">설정 저장</button><button type="button" class="btn" id="spotRefresh">지금 조회</button><button type="button" class="btn gold" id="spotApply">환산값으로 시세 한 번 반영</button></div></form>
    <p class="small muted">환산: 달러/온스 ÷ 31.1035 × 환율 × 3.75. 매입가 = 환산가 × (1 − 매입 스프레드), 순금 판매가 = 환산가 × (1 + 판매 스프레드). 실제 매장 정책에 맞게 스프레드를 조정하세요.</p></div>
  <div class="card"><h3 style="margin-top:0">갱신 이력</h3><div class="tbl" style="max-height:340px"><table><thead><tr><th>일시</th><th>방식</th><th class="num">종목</th><th>담당</th><th>내용</th></tr></thead><tbody>${d.updates.map(u => `<tr><td class="small">${dt(u.created_at)}</td><td>${esc(u.source)}</td><td class="num">${u.rows}</td><td>${esc(u.by_admin)}</td><td class="small muted">${esc((u.filename || '') + ' ' + (u.detail || '')).slice(0, 80)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">없음</td></tr>'}</tbody></table></div>
  <h3>국제시세 30일</h3><div class="spark">${d.spotHistory.map(h => `<i title="${h.date} $${h.xau}" style="height:${Math.round(20 + (h.xau / Math.max(...d.spotHistory.map(x => x.xau)) * 16))}px"></i>`).join('') || '<span class="muted small">데이터 없음</span>'}</div></div>
</div>`;
    $('#saveQ').onclick = (e) => busy(e.target, async () => { const rows = $$('#qRows tr').map(tr => ({ code: tr.dataset.code, buy: tr.querySelector('[name=buy]').value, sell: tr.querySelector('[name=sell]').value, note: tr.querySelector('[name=note]').value })); const r = await api('/quotes', { method: 'POST', body: { rows } }); toast(`저장 — ${r.rows}종목 반영`); views.quotes(); });
    $('#addQ').onclick = () => { modal(`<h2>종목 추가</h2><form class="form" id="qf"><div class="row3"><label>코드(영문·숫자) <input name="code" required placeholder="예: au375"></label><label>종목명 <input name="name" required placeholder="예: 9K"></label><label>순도 <input name="purity" placeholder="예: 375"></label></div><div class="row3"><label>금속 <select name="metal"><option value="gold">금</option><option value="silver">은</option><option value="platinum">백금</option></select></label><label>매입가(원/돈) <input name="buy" type="number"></label><label>판매가(원/돈) <input name="sell" type="number"></label></div><label>정렬 <input name="sort" type="number" value="50"></label><button class="btn primary">추가</button></form>`); $('#qf').onsubmit = async (e) => { e.preventDefault(); try { await api('/quotes', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeModal(); toast('추가'); views.quotes(); } catch (err) { toast(err.message, true); } }; };
    $$('[data-del]').forEach(b => b.onclick = async () => { if (confirm(`${b.dataset.del} 종목을 삭제할까요? 이력도 삭제됩니다.`)) { await api('/quotes/' + b.dataset.del, { method: 'DELETE' }); views.quotes(); } });
    $('#qFile').onchange = async () => { const f = $('#qFile').files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); fd.append('dry', '1'); $('#upResult').innerHTML = '<p class="muted">파일 검사 중…</p>'; try { const pv = await api('/quotes/upload', { method: 'POST', body: fd }); $('#upResult').innerHTML = `<div class="card"><b>${pv.count}행 인식</b> ${pv.errors.length ? `<span class="up">(경고: ${esc(pv.errors.join('; '))})</span>` : ''}<table><thead><tr><th>코드</th><th class="num">매입</th><th class="num">판매</th></tr></thead><tbody>${pv.preview.map(r => `<tr><td>${esc(r.code)}</td><td class="num">${fmt(r.buy)}</td><td class="num">${fmt(r.sell)}</td></tr>`).join('')}</tbody></table><button class="btn primary" id="doUp">이대로 반영</button></div>`; $('#doUp').onclick = (e) => busy(e.target, async () => { const fd2 = new FormData(); fd2.append('file', f); const r = await api('/quotes/upload', { method: 'POST', body: fd2 }); toast(`반영 ${r.rows}종목`); views.quotes(); }); } catch (e) { $('#upResult').innerHTML = `<p class="up">${esc(e.message)}</p>`; } };
    $('#spotForm').onsubmit = async (e) => { e.preventDefault(); const f = e.target; await api('/quotes/settings', { method: 'POST', body: { spot_buy_spread_pct: f.spot_buy_spread_pct.value, spot_sell_spread_pct: f.spot_sell_spread_pct.value, margin_pct: f.margin_pct.value, spot_fetch: f.spot_fetch.checked ? '1' : '0', quote_note: f.quote_note.value } }); toast('설정 저장'); };
    $('#liveForm').onsubmit = async (e) => { e.preventDefault(); const f = e.target; await api('/quotes/settings', { method: 'POST', body: { quote_source: f.quote_source.value, live_interval_min: f.live_interval_min.value, live_buy_adj_pct: f.live_buy_adj_pct.value, live_sell_adj_pct: f.live_sell_adj_pct.value } }); toast('저장'); views.quotes(); };
    { const f = $('#karatForm'); const ex = () => { const k14 = Number(f.k14_pure_factor.value) || 0, w = Number(f.k18_weight_factor.value) || 0, k18 = Number(f.k18_pure_factor.value) || 0; const don = 3.75 / 3.75; $('#karatEx').innerHTML = `예) 14K 3.75g → 14K ${don}돈 → 순금 <b>${(don * k14).toFixed(4)}돈</b> · 18K ${(3.75 * w).toFixed(2)}g → 순금 <b>${(3.75 * w / 3.75 * k18).toFixed(4)}돈</b>`; }; f.oninput = ex; ex();
      f.onsubmit = async (e) => { e.preventDefault(); await api('/quotes/settings', { method: 'POST', body: { k14_pure_factor: f.k14_pure_factor.value, k18_weight_factor: f.k18_weight_factor.value, k18_pure_factor: f.k18_pure_factor.value } }); toast('환산 기준 저장 · 제품 가격에 바로 반영'); }; }
    $('#liveNow').onclick = (e) => busy(e.target, async () => { const r = await api('/quotes/live/refresh', { method: 'POST' }); toast(`수집 완료 · ${r.changed}종목 변경`); views.quotes(); });
    $('#spotRefresh').onclick = (e) => busy(e.target, async () => { const r = await api('/quotes/spot/refresh', { method: 'POST' }); toast(`조회 완료 XAU $${r.spot.xau} · USDKRW ${r.spot.usdkrw}`); views.quotes(); });
    $('#spotApply').onclick = (e) => busy(e.target, async () => { if (!confirm('국제시세 환산값으로 순금·22K·18K·14K·은·백금 시세를 덮어씁니다. 진행할까요?')) return; const r = await api('/quotes/spot/apply', { method: 'POST' }); toast(`${r.rows}종목 반영`); views.quotes(); });
  };

  // ── 제품 ──
  views.products = async () => {
    const rows = await api('/products');
    $('#view').innerHTML = `<h1>제품 관리 <span class="muted small">${rows.length}개 · 가격 = (판매 시세/g × 순중량 + 공임) × (1+마진) · 소개글 ${rows.filter(r => r.has_body).length}개</span></h1>
<p class="small muted">가격은 시세에 자동 연동됩니다. 고정가를 넣으면 시세와 무관하게 표시됩니다. 소개글은 자동발행이 매일 채우거나 「AI 생성」/「템플릿 생성」으로 바로 만들 수 있습니다.</p>
<div class="toolbar"><input id="pf" placeholder="검색" style="max-width:240px"><span class="sp"></span><button class="btn gold" id="addP">+ 제품 추가</button></div>
<div class="tbl"><table><thead><tr><th>제품</th><th>분류</th><th>순도</th><th class="num">순중량(g)</th><th class="num">공임</th><th class="num">현재 가격</th><th>뱃지</th><th>표시</th><th>소개글</th><th></th></tr></thead><tbody>${rows.map(r => `<tr data-n="${esc(r.name)}"><td><b>${esc(r.name)}</b><br><a class="small" href="/products/${esc(r.slug)}" target="_blank">보기 ↗</a></td><td>${CAT[r.category] || r.category}</td><td>${esc(r.purity)}</td><td class="num">${r.weight_g}</td><td class="num">${fmt(r.labor)}</td><td class="num"><b>${fmt(r.price)}</b>${r.price_fixed ? '<br><span class="pill muted">고정</span>' : ''}</td><td>${esc(r.badge || '')}</td><td class="small">${r.featured ? 'BEST ' : ''}${r.ready_today ? '오늘출발 ' : ''}${r.karat_option ? '14/18K' : ''}</td><td>${r.has_body ? `<span class="pill ok">${r.ai_generated ? 'AI' : '작성'}</span>` : '<span class="pill warn">없음</span>'}</td><td><button class="btn sm" data-edit="${r.id}">편집</button> <button class="btn sm" data-gen="${r.id}">AI 생성</button> <button class="btn sm" data-tpl="${r.id}">템플릿</button> <button class="btn sm" data-opts="${r.id}">옵션</button><button class="btn sm danger" data-del="${r.id}">삭제</button></td></tr>`).join('')}</tbody></table></div>`;
    $('#pf').oninput = (e) => { const v = e.target.value.trim(); $$('tbody tr').forEach(tr => tr.style.display = !v || tr.dataset.n.includes(v) ? '' : 'none'); };
    $$('[data-gen]').forEach(b => b.onclick = () => busy(b, async () => { const r = await api(`/products/${b.dataset.gen}/generate`, { method: 'POST', body: {} }); toast('생성: ' + r.post.title); views.products(); }));
    $$('[data-tpl]').forEach(b => b.onclick = () => busy(b, async () => { const r = await api(`/products/${b.dataset.tpl}/generate`, { method: 'POST', body: { template: true } }); toast('템플릿 생성: ' + r.post.title); views.products(); }));
    $$('[data-del]').forEach(b => b.onclick = async () => { if (confirm('삭제?')) { await api('/products/' + b.dataset.del, { method: 'DELETE' }); views.products(); } });
    const form = async (id) => { const p = id ? await api('/products/' + id) : {}; modal(`<h2>${id ? '제품 편집' : '제품 추가'}</h2><form class="form" id="pform"><input type="hidden" name="id" value="${id || ''}"><div class="row3"><label>이름 <input name="name" value="${esc(p.name || '')}" required></label><label>분류 <select name="category">${Object.entries(CAT).map(([k, v]) => `<option value="${k}" ${p.category === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label>slug(URL) <input name="slug" value="${esc(p.slug || '')}" placeholder="비우면 자동"></label></div><div class="row3"><label>금속 <select name="metal"><option value="gold" ${p.metal !== 'silver' ? 'selected' : ''}>금</option><option value="silver" ${p.metal === 'silver' ? 'selected' : ''}>은</option></select></label><label>순도 <input name="purity" value="${esc(p.purity || '999.9')}"></label><label>순중량(g) <input name="weight_g" type="number" step="0.001" value="${p.weight_g ?? ''}"></label></div><p class="small" id="convPrev" style="margin:-4px 0 8px;color:#8a6a1f"></p><div class="row3"><label>시세 코드 <input name="quote_code" value="${esc(p.quote_code || 'au999')}" placeholder="au999 / ag999"></label><label>공임(원) <input name="labor" type="number" value="${p.labor ?? 0}"></label><label>마진(%) 비우면 설정값 <input name="margin_pct" type="number" step="0.1" value="${p.margin_pct ?? ''}"></label></div><div class="row3"><label>고정가(원) 비우면 시세 연동 <input name="price_fixed" type="number" value="${p.price_fixed ?? ''}"></label><label>뱃지 <input name="badge" value="${esc(p.badge || '')}" placeholder="BEST / 선물추천 / NEW"></label><label>메인 진열 <select name="section_tag"><option value="">노출 안 함</option>${[['best', 'BEST 탭'], ['gift', 'GIFT 탭'], ['diamond', 'DIAMOND 탭'], ['collection', 'GOLD COLLECTION'], ['weekly', 'WEEKLY SPECIAL(특가)']].map(([k, v]) => `<option value="${k}" ${p.section_tag === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label>정렬 <input name="sort" type="number" value="${p.sort ?? 0}"></label></div><label>이미지 URL <input name="image" value="${esc(p.image || '')}" placeholder="/uploads/products/xxx.jpg"> <input type="file" id="pimg" accept="image/*"></label><label>한 줄 요약 <input name="summary" value="${esc(p.summary || '')}"></label><label>본문 HTML <textarea name="body_html" style="min-height:200px">${esc(p.body_html || '')}</textarea></label><label>FAQ JSON [{"q":"","a":""}] <textarea name="faq_json" style="min-height:70px">${esc(p.faq_json || '[]')}</textarea></label><div class="row3"><label class="check"><input type="checkbox" name="featured" ${p.featured ? 'checked' : ''}> BEST(홈 추천)</label><label class="check"><input type="checkbox" name="ready_today" ${p.ready_today ? 'checked' : ''}> 오늘 출발</label><label class="check"><input type="checkbox" name="karat_option" ${p.karat_option ? 'checked' : ''}> 14K 등록 + 18K 선택(중량 ×1.2)</label></div>
<label>스톤 옵션 — 한 줄에 하나, 이름=추가금액 <button type="button" class="btn sm" id="stonePreset">모이사나이트·랩다이아 넣기</button><textarea name="stone_text" style="min-height:64px" placeholder="모이사나이트=0&#10;랩다이아=300000">${(() => { try { return JSON.parse(p.stone_json || '[]').map(x => `${x.name}=${x.add || 0}`).join('\n'); } catch (e) { return ''; } })()}</textarea></label>
<div class="row"><label>상태 <select name="status"><option value="published" ${p.status !== 'draft' ? 'selected' : ''}>공개</option><option value="draft" ${p.status === 'draft' ? 'selected' : ''}>비공개</option></select></label></div><button class="btn primary">저장</button></form>`);
      { const kf = await api('/karat').catch(() => null); const f = $('#pform');
        const prev = () => { const is14 = f.quote_code.value === 'au585' || f.purity.value === '585'; const w = Number(f.weight_g.value) || 0; const el = $('#convPrev'); if (!is14 || !w || !kf) { el.textContent = ''; return; }
          const k = kf.factors, don14 = w / 3.75, pure14 = don14 * k.k14, w18 = w * k.k18w, pure18 = w18 / 3.75 * k.k18, lab = Number(f.labor.value) || 0, sell = kf.pureSell || 0;
          el.innerHTML = `14K ${w}g = ${don14.toFixed(4)}돈 → 순금 <b>${pure14.toFixed(4)}돈</b>${sell ? ` → 판매가 약 <b>${fmt(Math.round((sell * pure14 + lab) / 100) * 100)}원</b>` : ''} · 18K ${w18.toFixed(3)}g → 순금 ${pure18.toFixed(4)}돈${sell ? ` → 약 ${fmt(Math.round((sell * pure18 + lab) / 100) * 100)}원` : ''} <span class="muted">(공임 포함, 스톤 별도)</span>`; };
        ['weight_g', 'purity', 'quote_code', 'labor'].forEach(n => f[n].addEventListener('input', prev)); prev(); }
      $('#stonePreset').onclick = () => { const t = $('#pform').stone_text; if (!t.value.trim() || confirm('입력된 스톤 옵션을 바꿀까요?')) t.value = '모이사나이트=0\n랩다이아=300000'; $('#pform').karat_option.checked = true; };
      $('#pimg').onchange = async () => { const f = $('#pimg').files[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); try { const r = await api('/products/upload-image', { method: 'POST', body: fd }); $('#pform').image.value = r.url; toast('이미지 업로드'); } catch (e) { toast(e.message, true); } };
      $('#pform').onsubmit = async (e) => { e.preventDefault(); const o = Object.fromEntries(new FormData(e.target)); o.featured = e.target.featured.checked; o.ready_today = e.target.ready_today.checked; o.karat_option = e.target.karat_option.checked;
        o.stone_json = JSON.stringify(String(o.stone_text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => { const [n, a] = l.split('='); return { name: (n || '').trim(), add: Number(String(a || '').replace(/[^\d.-]/g, '')) || 0 }; }).filter(x => x.name)); delete o.stone_text; try { JSON.parse(o.faq_json || '[]'); await api('/products', { method: 'POST', body: o }); closeModal(); toast('저장'); views.products(); } catch (err) { toast(err.message, true); } }; };
    $$('[data-opts]').forEach(b => b.onclick = async () => {
      const pid = b.dataset.opts;
      const rows = await api(`/products/${pid}/options`);
      const KINDS = [['karat', '순도(14K·18K)'], ['size', '호수·사이즈'], ['design', '디자인·색상'], ['stone', '스톤'], ['etc', '기타']];
      const line = (o) => `<tr><td><select name="kind">${KINDS.map(([k, v]) => `<option value="${k}"${(o && o.kind) === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
<td><input name="label" value="${esc(o ? o.label : '')}" placeholder="예: 18K / 12호 / 랩다이아"></td>
<td><input name="add_price" type="number" value="${o ? o.add_price : 0}" style="width:110px"></td>
<td><input name="weight_mult" type="number" step="0.01" value="${o && o.weight_mult ? o.weight_mult : ''}" placeholder="18K=1.2" style="width:90px"></td>
<td><button type="button" class="btn sm danger" data-orm>삭제</button></td></tr>`;
      modal(`<h2>상품 옵션</h2><p class="small muted">옵션은 상세페이지에서 드롭다운으로 보입니다. 추가금액은 선택 시 더해지고, 중량 배수는 18K처럼 금 중량이 달라질 때만 넣습니다.</p>
<div class="tbl"><table><thead><tr><th>구분</th><th>옵션명</th><th class="num">추가금액(원)</th><th>중량 배수</th><th></th></tr></thead><tbody id="optRows">${(rows.length ? rows : [null]).map(line).join('')}</tbody></table></div>
<div class="toolbar"><button class="btn sm" id="optAdd">+ 줄 추가</button><span class="sp"></span><button class="btn primary" id="optSave">저장</button></div>`);
      const bind = () => $$('[data-orm]').forEach(x => x.onclick = () => { if ($$('#optRows tr').length > 1) x.closest('tr').remove(); });
      bind();
      $('#optAdd').onclick = () => { $('#optRows').insertAdjacentHTML('beforeend', line(null)); bind(); };
      $('#optSave').onclick = (e) => busy(e.target, async () => {
        const rows2 = $$('#optRows tr').map((tr, i) => ({
          kind: tr.querySelector('[name=kind]').value, label: tr.querySelector('[name=label]').value.trim(),
          add_price: tr.querySelector('[name=add_price]').value, weight_mult: tr.querySelector('[name=weight_mult]').value, sort: i,
        })).filter(r => r.label);
        const r = await api(`/products/${pid}/options`, { method: 'POST', body: { rows: rows2 } });
        toast(r.count + '개 옵션 저장'); closeModal();
      });
    });
    $('#addP').onclick = () => form(); $$('[data-edit]').forEach(b => b.onclick = () => form(b.dataset.edit));
  };

  // ── 콘텐츠 ──
  views.posts = async (status = '') => {
    const rows = await api('/posts?kind=blog' + (status ? '&status=' + status : ''));
    $('#view').innerHTML = `<h1>콘텐츠(블로그)</h1><div class="toolbar"><button class="btn ${!status ? 'primary' : ''}" data-s="">전체</button><button class="btn ${status === 'published' ? 'primary' : ''}" data-s="published">발행</button><button class="btn ${status === 'draft' ? 'primary' : ''}" data-s="draft">초안</button><span class="sp"></span><button class="btn" id="genNow">지금 1건 생성</button><button class="btn gold" id="newPost">+ 직접 작성</button></div>
<div class="tbl"><table><thead><tr><th>제목</th><th>유형</th><th>상태</th><th>생성</th><th>인블로그</th><th>발행</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(r.title)}</b><br><a class="small" href="/blog/${esc(r.slug)}" target="_blank">/blog/${esc(r.slug)}</a></td><td>${TL[r.type] || r.type || ''}</td><td><span class="pill ${r.status === 'published' ? 'ok' : 'warn'}">${r.status === 'published' ? '발행' : '초안'}</span></td><td class="small">${r.source === 'ai' ? 'AI ' + esc(r.model || '') : r.source === 'template' ? '템플릿' : '수동'}<br><span class="muted">${esc(r.gen_slot || '')}</span></td><td>${r.inblog_status === 'published' ? '<span class="pill ok">동기화</span>' : r.inblog_status === 'error' ? `<span class="pill err" title="${esc(r.inblog_error)}">오류</span>` : r.inblog_status === 'draft' ? '<span class="pill">초안</span>' : '<span class="pill muted">-</span>'}</td><td class="small">${dt(r.published_at)}</td><td><button class="btn sm" data-edit="${r.id}">편집</button> <button class="btn sm ${r.status === 'published' ? '' : 'primary'}" data-pub="${r.id}" data-to="${r.status === 'published' ? '0' : '1'}">${r.status === 'published' ? '내리기' : '발행'}</button> <button class="btn sm" data-ib="${r.id}">인블로그 전송</button> <button class="btn sm danger" data-del="${r.id}">삭제</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">없음</td></tr>'}</tbody></table></div>`;
    $$('[data-s]').forEach(b => b.onclick = () => views.posts(b.dataset.s));
    $('#genNow').onclick = (e) => busy(e.target, async () => { const r = await api('/automation/generate', { method: 'POST', body: {} }); toast(`생성: ${r.post.title}`); views.posts(status); });
    $$('[data-pub]').forEach(b => b.onclick = () => busy(b, async () => { await api(`/posts/${b.dataset.pub}/publish`, { method: 'POST', body: { publish: b.dataset.to === '1' } }); toast(b.dataset.to === '1' ? '발행' : '초안으로 내림'); views.posts(status); }));
    $$('[data-ib]').forEach(b => b.onclick = () => busy(b, async () => { const r = await api(`/posts/${b.dataset.ib}/inblog`, { method: 'POST' }); toast(r.ok ? '인블로그 전송 완료' : r.skipped ? '인블로그 미설정(설정에서 API 키 입력)' : '오류: ' + r.error, !r.ok && !r.skipped); views.posts(status); }));
    $$('[data-del]').forEach(b => b.onclick = async () => { if (confirm('삭제?')) { await api('/posts/' + b.dataset.del, { method: 'DELETE' }); views.posts(status); } });
    const form = async (id, kind = 'blog') => { const p = id ? await api('/posts/' + id) : { kind }; modal(`<h2>${id ? '글 편집' : '새 글'}</h2><form class="form" id="postForm"><input type="hidden" name="id" value="${id || ''}"><input type="hidden" name="kind" value="${esc(p.kind || kind)}"><div class="row3"><label>제목 <input name="title" value="${esc(p.title || '')}" required></label>${(p.kind || kind) === 'blog' ? `<label>유형 <select name="type">${Object.entries(TL).map(([k, v]) => `<option value="${k}" ${p.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : '<span></span>'}<label>slug <input name="slug" value="${esc(p.slug || '')}" placeholder="비우면 자동"></label></div><label>요약(excerpt) <input name="excerpt" value="${esc(p.excerpt || '')}"></label><label>meta description <input name="meta_description" value="${esc(p.meta_description || '')}"></label><label>태그(쉼표) <input name="tags" value="${esc(p.tags || '')}"></label><label>본문 HTML <textarea name="body_html" style="min-height:320px">${esc(p.body_html || '')}</textarea></label><div class="row"><label>상태 <select name="status"><option value="draft" ${p.status !== 'published' ? 'selected' : ''}>초안</option><option value="published" ${p.status === 'published' ? 'selected' : ''}>발행</option></select></label></div><button class="btn primary">저장</button></form>`);
      $('#postForm').onsubmit = async (e) => { e.preventDefault(); try { await api('/posts', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeModal(); toast('저장'); views[(p.kind || kind) === 'blog' ? 'posts' : 'notice'](); } catch (err) { toast(err.message, true); } }; };
    $('#newPost').onclick = () => form(); $$('[data-edit]').forEach(b => b.onclick = () => form(b.dataset.edit));
    views._postForm = form;
  };

  // ── 자동발행 ──
  views.auto = async () => {
    const d = await api('/automation'); const s = await api('/settings');
    $('#view').innerHTML = `<h1>자동발행 <span class="muted small">매일 첫 슬롯 = 오늘의 금시세 리포트(월요일은 주간), 둘째 슬롯 = 가이드·제품·동향 로테이션</span></h1>
<div class="grid g2">
<div class="card"><h3 style="margin-top:0">스케줄·발행 방식</h3><form id="af" class="form"><label>슬롯(KST, 쉼표) <input name="gen_times" value="${esc(s.gen_times)}"></label><label class="check"><input type="checkbox" name="auto_generate" ${s.auto_generate !== '0' ? 'checked' : ''}> 자동 생성 ON</label><label class="check"><input type="checkbox" name="auto_publish" ${s.auto_publish !== '0' ? 'checked' : ''}> 생성 즉시 발행 (OFF면 초안으로 저장 후 검토)</label><label class="check"><input type="checkbox" name="inblog_push" ${s.inblog_push !== '0' ? 'checked' : ''}> 발행 시 인블로그로 전송</label><button class="btn primary">저장</button></form>
<h3>LLM</h3><form id="lf" class="form"><label>Provider <select name="llm_provider">${Object.entries(d.providers).map(([k, v]) => `<option value="${k}" ${s.llm_provider === k ? 'selected' : ''}>${v.label} ${v.key_set ? '(키 있음)' : '(키 없음)'}${v.supports_search ? ' · 웹검색' : ''}</option>`).join('')}</select></label>${Object.entries(d.providers).map(([k, v]) => `<div class="row"><label>${v.label} API 키 <input name="${k === 'openai-compatible' ? 'oai_compat_api_key' : k + '_api_key'}" value="${esc(s[k === 'openai-compatible' ? 'oai_compat_api_key' : k + '_api_key'] || '')}" placeholder="${v.key_source === 'env' ? '환경변수로 설정됨' : 'sk-…'}"></label><label>모델 <input name="model_${k}" value="${esc(s['model_' + k] || v.model || '')}"></label></div>`).join('')}<label>OpenAI 호환 Base URL <input name="oai_compat_base_url" value="${esc(s.oai_compat_base_url || '')}"></label><button class="btn primary">저장</button></form>
<p class="small muted">현재: <span class="pill ${d.llm.available ? 'ok' : 'warn'}">${d.llm.available ? d.llm.label + ' / ' + d.llm.model : '키 없음 — 시세 리포트·제품 소개(템플릿)만 발행'}</span></p>
<h3>인블로그</h3><form id="if" class="form"><div class="row"><label>API 키 <input name="inblog_api_key" value="${esc(s.inblog_api_key || '')}" placeholder="${s._env.inblog ? '환경변수로 설정됨' : 'inblog 대시보드 → 설정 → API 키'}"></label><label>블로그 주소 <input name="inblog_url" value="${esc(s.inblog_url || '')}" placeholder="https://blog.도메인"></label></div><div class="toolbar"><button class="btn primary">저장</button><button type="button" class="btn" id="ibTest">연결 테스트</button></div></form></div>
<div class="card"><h3 style="margin-top:0">최근 실행</h3><table><thead><tr><th>날짜</th><th>슬롯</th><th>상태</th><th>내용</th></tr></thead><tbody>${d.recent.map(r => `<tr><td>${r.run_date}</td><td>${r.slot}</td><td><span class="pill ${r.status === 'ok' ? 'ok' : r.status === 'failed' ? 'err' : ''}">${r.status}</span></td><td class="small">${esc(r.detail || '')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">없음</td></tr>'}</tbody></table>
<div class="toolbar" style="margin-top:10px">${Object.entries(TL).map(([k, v]) => `<button class="btn sm" data-gen="${k}">${v} 1건 생성</button>`).join('')}</div>
<h3>주제 풀 <span class="muted small">(가이드·동향은 LLM 필요)</span></h3><div class="toolbar"><button class="btn sm gold" id="addTopic">+ 주제 추가</button></div><div class="tbl" style="max-height:360px"><table><thead><tr><th>유형</th><th>주제</th><th>사용</th><th>활성</th><th></th></tr></thead><tbody>${d.topics.map(t => `<tr><td>${TL[t.type] || t.type}</td><td>${esc(t.topic)}<br><span class="small muted">${esc(t.hint || '')}</span></td><td class="num">${t.use_count}</td><td>${t.active ? '✓' : '-'}</td><td><button class="btn sm" data-tgen="${t.id}" data-type="${t.type}">생성</button> <button class="btn sm danger" data-tdel="${t.id}">삭제</button></td></tr>`).join('')}</tbody></table></div></div></div>`;
    $('#af').onsubmit = async (e) => { e.preventDefault(); const f = e.target; await api('/settings', { method: 'POST', body: { gen_times: f.gen_times.value, auto_generate: f.auto_generate.checked ? '1' : '0', auto_publish: f.auto_publish.checked ? '1' : '0', inblog_push: f.inblog_push.checked ? '1' : '0' } }); toast('저장'); };
    $('#lf').onsubmit = async (e) => { e.preventDefault(); await api('/settings', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('LLM 설정 저장'); views.auto(); };
    $('#if').onsubmit = async (e) => { e.preventDefault(); await api('/settings', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('인블로그 설정 저장'); views.auto(); };
    $('#ibTest').onclick = (e) => busy(e.target, async () => { const r = await api('/automation/inblog-test'); toast(`연결 성공: ${r.blog?.name || r.blog?.subdomain || 'OK'}`); });
    $$('[data-gen]').forEach(b => b.onclick = () => busy(b, async () => { const r = await api('/automation/generate', { method: 'POST', body: { type: b.dataset.gen } }); toast('생성: ' + r.post.title); views.auto(); }));
    $$('[data-tgen]').forEach(b => b.onclick = () => busy(b, async () => { const r = await api('/automation/generate', { method: 'POST', body: { type: b.dataset.type, topicId: Number(b.dataset.tgen) } }); toast('생성: ' + r.post.title); views.auto(); }));
    $$('[data-tdel]').forEach(b => b.onclick = async () => { if (confirm('삭제?')) { await api('/automation/topics/' + b.dataset.tdel, { method: 'DELETE' }); views.auto(); } });
    $('#addTopic').onclick = () => { modal(`<h2>주제 추가</h2><form class="form" id="tf"><label>유형 <select name="type"><option value="guide">금 거래 가이드</option><option value="trend">금 시장 동향</option></select></label><label>주제 <input name="topic" required></label><label>힌트(구성·주의) <textarea name="hint" style="min-height:60px"></textarea></label><button class="btn primary">추가</button></form>`); $('#tf').onsubmit = async (e) => { e.preventDefault(); await api('/automation/topics', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeModal(); views.auto(); }; };
  };

  // ── 문의 ──
  views.inquiries = async () => {
    const rows = await api('/inquiries');
    const grp = {}; rows.forEach(r => { grp[r.src_group] = (grp[r.src_group] || 0) + 1; });
    const srcCell = (r) => r.src ? `<b>${esc(r.src.last.group)}</b>${r.src.last.kw ? `<br>검색어 '${esc(r.src.last.kw)}'` : ''}${r.src.last.host && !/검색$/.test(r.src.last.group) ? `<br>${esc(r.src.last.host)}` : ''}${r.src.last.camp ? `<br>${esc(r.src.last.camp)}` : ''}${r.src.last.how ? `<br>${esc(r.src.last.how)}` : ''}<br><span class="muted">${num(r.src.visits)}번째 방문 · ${esc(r.src.device || '')}${r.src.app ? ' · ' + esc(r.src.app) : ''}${r.src.first && r.src.first.group !== r.src.last.group ? `<br>처음: ${esc(r.src.first.group)}${r.src.first.kw ? ` '${esc(r.src.first.kw)}'` : ''}` : ''}</span>` : '<span class="muted">기록 없음</span>';
    $('#view').innerHTML = `<h1>예약·문의 <span class="muted small">${rows.length}건</span></h1>${rows.length ? `<div class="card"><h2>어디서 와서 예약·문의했나</h2><p class="h-sub">최근 ${rows.length}건의 마지막 유입 경로 · 기간별은 방문·유입 화면</p><div class="chips">${Object.entries(grp).sort((a, b) => b[1] - a[1]).map(([k, c]) => `<span class="chip">${esc(k)} <b>${num(c)}</b></span>`).join(' ')}</div></div>` : ''}<div class="tbl"><table><thead><tr><th>접수</th><th>구분</th><th>성함·연락처</th><th>품목·중량</th><th>내용</th><th>유입 경로</th><th>상태</th><th>메모</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td class="small">${dt(r.created_at)}</td><td>${IK[r.kind] || r.kind}</td><td><b>${esc(r.name)}</b><br><a href="tel:${esc(r.phone)}">${esc(r.phone)}</a></td><td class="small">${esc(r.item || '')} ${esc(r.weight || '')}</td><td class="small" style="max-width:280px">${esc(r.message || '')}</td><td class="small" style="min-width:150px">${srcCell(r)}</td><td><select data-st="${r.id}"><option value="new" ${r.status === 'new' ? 'selected' : ''}>신규</option><option value="contacted" ${r.status === 'contacted' ? 'selected' : ''}>연락함</option><option value="done" ${r.status === 'done' ? 'selected' : ''}>완료</option></select></td><td><input data-memo="${r.id}" value="${esc(r.memo || '')}" placeholder="메모" style="text-align:left"></td><td><button class="btn sm" data-save="${r.id}">저장</button> <button class="btn sm danger" data-del="${r.id}">삭제</button></td></tr>`).join('') || '<tr><td colspan="9" class="muted">없음</td></tr>'}</tbody></table></div>`;
    $$('[data-save]').forEach(b => b.onclick = async () => { const id = b.dataset.save; await api('/inquiries/' + id, { method: 'POST', body: { status: $(`[data-st="${id}"]`).value, memo: $(`[data-memo="${id}"]`).value } }); toast('저장'); views.inquiries(); });
    $$('[data-del]').forEach(b => b.onclick = async () => { if (confirm('삭제?')) { await api('/inquiries/' + b.dataset.del, { method: 'DELETE' }); views.inquiries(); } });
  };

  // ── 공지·후기·유튜브 ──
  views.notice = async () => {
    const [notices, reviews, videos] = await Promise.all([api('/posts?kind=notice'), api('/reviews'), api('/videos')]);
    $('#view').innerHTML = `<h1>공지 · 고객 후기 · 유튜브</h1>
<div class="card"><div class="toolbar"><h3 style="margin:0">공지사항</h3><span class="sp"></span><button class="btn sm gold" id="newNotice">+ 공지 작성</button></div><table><thead><tr><th>제목</th><th>상태</th><th>발행</th><th></th></tr></thead><tbody>${notices.map(r => `<tr><td><b>${esc(r.title)}</b></td><td><span class="pill ${r.status === 'published' ? 'ok' : 'warn'}">${r.status === 'published' ? '발행' : '초안'}</span></td><td class="small">${dt(r.published_at)}</td><td><button class="btn sm" data-nedit="${r.id}">편집</button> <button class="btn sm danger" data-ndel="${r.id}">삭제</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">없음</td></tr>'}</tbody></table></div>
<div class="card"><div class="toolbar"><h3 style="margin:0">고객 후기 <span class="muted small">(게재 동의 받은 후기만)</span></h3><span class="sp"></span><button class="btn sm" id="bulkReview">후기 일괄 등록</button><button class="btn sm gold" id="newReview">+ 후기 추가</button></div><table><thead><tr><th>고객</th><th>별점</th><th>구분</th><th>내용</th><th>표시</th><th></th></tr></thead><tbody>${reviews.map(r => `<tr><td>${esc(r.name)}</td><td>${'★'.repeat(r.rating)}</td><td>${esc(r.kind || '')}</td><td class="small">${esc(r.text)}</td><td>${r.visible ? '✓' : '-'}</td><td><button class="btn sm danger" data-rdel="${r.id}">삭제</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">없음</td></tr>'}</tbody></table></div>
<div class="card"><h3 style="margin-top:0">유튜브·쇼츠 <span class="muted small">URL과 제목만 넣으면 홈·유튜브 페이지에 VideoObject로 노출</span></h3><form id="vf" class="form"><div class="row3"><label>유튜브 URL <input name="url" required placeholder="https://www.youtube.com/shorts/…"></label><label>제목 <input name="title" required></label><label>게시일 <input name="published" type="date"></label></div><button class="btn primary">추가</button></form><table><thead><tr><th>썸네일</th><th>제목</th><th>ID</th><th></th></tr></thead><tbody>${videos.map(v => `<tr><td><img src="https://i.ytimg.com/vi/${esc(v.youtube_id)}/default.jpg" width="80"></td><td>${esc(v.title)}</td><td class="small">${esc(v.youtube_id)}</td><td><button class="btn sm danger" data-vdel="${v.id}">삭제</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">없음</td></tr>'}</tbody></table></div>`;
    const postForm = async (id) => { if (!views._postForm) await views.posts(); $('#view').innerHTML = ''; await views.notice(); views._postForm(id, 'notice'); };
    $('#newNotice').onclick = () => views._postForm ? views._postForm(null, 'notice') : postForm(null); $$('[data-nedit]').forEach(b => b.onclick = () => views._postForm ? views._postForm(b.dataset.nedit, 'notice') : postForm(b.dataset.nedit));
    $$('[data-ndel]').forEach(b => b.onclick = async () => { if (confirm('삭제?')) { await api('/posts/' + b.dataset.ndel, { method: 'DELETE' }); views.notice(); } });
    $('#newReview').onclick = () => { modal(`<h2>후기 추가</h2><form class="form" id="rf"><div class="row3"><label>고객 표기 <input name="name" placeholder="김OO" required></label><label>별점 <select name="rating"><option>5</option><option>4</option><option>3</option></select></label><label>구분 <input name="kind" placeholder="금 매입 / 골드바 구매 / 출장"></label></div><label>내용 <textarea name="text" required style="min-height:90px;font-family:inherit"></textarea></label><div class="row"><label>출처 <input name="source" placeholder="매장 / 네이버 / 카카오톡"></label><label>사진 URL(선택) <input name="photo" placeholder="/uploads/products/xxx.jpg"></label></div><button class="btn primary">추가</button></form>`); $('#rf').onsubmit = async (e) => { e.preventDefault(); await api('/reviews', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeModal(); views.notice(); }; };
    $('#bulkReview').onclick = () => { modal(`<h2>후기 일괄 등록</h2><p class="small muted">게재 동의를 받은 실제 후기만 넣어 주세요. 한 줄에 하나씩, <b>이름 | 별점 | 구분 | 내용</b> 형식입니다. 내용만 넣으면 '고객 · 별점 5'로 저장됩니다.</p><form class="form" id="rbf"><label>후기 <textarea name="text" required style="min-height:260px;font-family:inherit" placeholder="김OO | 5 | 금 매입 | 시세 그대로 쳐주셔서 믿음이 갔어요"></textarea></label><label>출처 <input name="source" placeholder="네이버 플레이스 / 매장 / 카카오톡"></label><button class="btn primary">등록</button></form>`); $('#rbf').onsubmit = async (e) => { e.preventDefault(); const r = await api('/reviews/bulk', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast(r.added + '건 등록'); closeModal(); views.notice(); }; };
    $$('[data-rdel]').forEach(b => b.onclick = async () => { if (confirm('삭제?')) { await api('/reviews/' + b.dataset.rdel, { method: 'DELETE' }); views.notice(); } });
    $('#vf').onsubmit = async (e) => { e.preventDefault(); try { await api('/videos', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('추가'); views.notice(); } catch (err) { toast(err.message, true); } };
    $$('[data-vdel]').forEach(b => b.onclick = async () => { await api('/videos/' + b.dataset.vdel, { method: 'DELETE' }); views.notice(); });
  };

  // ── 계획 ──
  views.plan = async () => {
    const d = await api('/plan');
    $('#view').innerHTML = `<h1>4주 실행계획 <span class="muted small">착수 ${d.kickoff} · 현재 ${d.currentWeek}주차 · 자동 판정 항목은 시스템이 체크, 나머지는 수동</span></h1>${d.weeks.map(w => `<div class="week ${w.week === d.currentWeek ? 'cur' : ''}"><h2 style="margin-top:0">${w.week}주차 <span class="muted small">${w.start} ~ ${w.end}</span></h2>${w.tasks.map(t => `<div class="task"><input type="checkbox" data-t="${t.id}" ${t.done || t.auto === true ? 'checked' : ''} ${t.auto === true ? 'disabled' : ''}><div class="t">${esc(t.title)} <span class="pill ${t.auto === true ? 'ok' : t.auto === false ? 'warn' : 'muted'}">${t.auto === true ? '자동 완료' : t.auto === false ? '자동 미완' : '수동'}</span><small>${esc(t.owner || '')} ${t.note ? '· ' + esc(t.note) : ''}</small></div><input data-note="${t.id}" value="${esc(t.note || '')}" placeholder="비고" style="max-width:260px;text-align:left"></div>`).join('')}</div>`).join('')}`;
    $$('[data-t]').forEach(c => c.onchange = async () => { await api('/plan/' + c.dataset.t, { method: 'POST', body: { done: c.checked, note: $(`[data-note="${c.dataset.t}"]`).value } }); toast('저장'); });
    $$('[data-note]').forEach(i => i.onchange = async () => { const c = $(`[data-t="${i.dataset.note}"]`); await api('/plan/' + i.dataset.note, { method: 'POST', body: { done: c.checked, note: i.value } }); toast('비고 저장'); });
  };

  // ── 리포트·스크린샷 ──
  views.reports = async () => {
    const [rows, sh] = await Promise.all([api('/reports'), api('/screenshots')]);
    $('#view').innerHTML = `<h1>리포트 · 전후 스크린샷</h1>
<div class="card"><div class="toolbar"><button class="btn primary" data-gen="weekly">이번 주 주간 리포트 생성</button><button class="btn" data-gen="baseline">베이스라인 리포트</button><button class="btn" data-gen="monthly">월간 종합 리포트</button><span class="sp"></span><span class="small muted">매주 킥오프 요일 08:30 자동 생성(감사·스크린샷 포함). HTML은 브라우저에서 인쇄→PDF, DOCX는 클라이언트 전달용.</span></div>
<table><thead><tr><th>리포트</th><th>기간</th><th>생성</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(r.title)}</b></td><td>${r.period_start} ~ ${r.period_end}</td><td class="small">${dt(r.created_at)}</td><td><a class="btn sm" href="/api/admin/reports/${r.id}/html" target="_blank">HTML 열기</a> ${r.docx_path ? `<a class="btn sm" href="/api/admin/reports/${r.id}/docx">DOCX</a>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">없음</td></tr>'}</tbody></table></div>
<div class="card"><h3 style="margin-top:0">전후 스크린샷 <span class="muted small">이전 = 착수 전 기존 채널(당근·Threads), 이후 = 신규 홈페이지 최신 캡처 · 리포트에 자동 첨부</span></h3>
<div class="toolbar"><button class="btn primary" id="capNow" ${sh.available ? '' : 'disabled'}>지금 캡처${sh.available ? '' : ' (서버에 크롬 없음)'}</button><label class="btn" for="shotFiles">이미지 업로드</label><input type="file" id="shotFiles" accept="image/*" multiple hidden><span class="small muted">기준(이전) ${sh.baseline ? '있음' : '없음'} · 최신(이후) ${sh.latest || '없음'} · 크롬 ${esc(sh.chrome || '-')}</span></div>
<div class="shots">${sh.pairs.map(p => `<figure><img src="/api/admin/screenshots/file?path=${encodeURIComponent(p.before || '')}" alt=""><figcaption>이전 — ${esc(p.label)}</figcaption></figure><figure><img src="/api/admin/screenshots/file?path=${encodeURIComponent(p.after || '')}" alt=""><figcaption>이후 — ${esc(p.label)}</figcaption></figure>`).join('')}</div>
${sh.admin.length ? `<h3>관리자 화면</h3><div class="shots">${sh.admin.map(a => `<figure><img src="/api/admin/screenshots/file?path=${encodeURIComponent(a.file)}" alt=""><figcaption>${esc(a.label)}</figcaption></figure>`).join('')}</div>` : ''}
<p class="small muted">캡처 폴더: ${sh.dirs.map(d => `${d.date}(${d.files.length})`).join(' · ') || '없음'}</p></div>`;
    $$('[data-gen]').forEach(b => b.onclick = () => busy(b, async () => { const r = await api('/reports/generate', { method: 'POST', body: { kind: b.dataset.gen } }); toast('생성: ' + r.report.title); views.reports(); }));
    $('#capNow').onclick = (e) => busy(e.target, async () => { const r = await api('/screenshots/capture', { method: 'POST' }); toast(`${r.count}장 캡처${r.errors.length ? ' · 오류 ' + r.errors.length : ''}`); views.reports(); });
    $('#shotFiles').onchange = async () => { const fd = new FormData(); for (const f of $('#shotFiles').files) fd.append('files', f); const r = await api('/screenshots/upload', { method: 'POST', body: fd }); toast(`${r.saved}장 저장`); views.reports(); };
  };

  // ── 감사·방문 ──
  views.audit = async () => {
    const [a, t] = await Promise.all([api('/audit'), api('/traffic')]);
    const L = a.latest;
    $('#view').innerHTML = `<h1>기술 감사 · 방문 통계</h1><div class="grid g2"><div class="card"><div class="toolbar"><h3 style="margin:0">SEO·AEO·GEO 자체 감사 <span class="pill ${L && L.score >= 80 ? 'ok' : 'warn'}">${L ? L.score + '점 · ' + L.date : '미실행'}</span></h3><span class="sp"></span><button class="btn primary sm" id="runAudit">지금 감사</button></div><p class="small muted">추이: ${a.history.map(h => `${h.date.slice(5)} ${h.score}`).join(' → ') || '-'}</p><table><thead><tr><th>항목</th><th>판정</th><th>근거</th></tr></thead><tbody>${(L ? L.items : []).map(i => `<tr><td>${esc(i.label)}</td><td><span class="pill ${i.ok ? 'ok' : 'err'}">${i.ok ? '통과' : '미충족'}</span></td><td class="small muted">${esc(i.detail || '')}</td></tr>`).join('')}</tbody></table></div>
<div class="card"><h3 style="margin-top:0">방문 (${t.from} ~ ${t.to})</h3><p>사람 <b>${fmt(t.byAgent.human || 0)}</b> · AI 크롤러 <b>${fmt(t.byAgent['ai-bot'] || 0)}</b> · 검색봇 <b>${fmt(t.byAgent['search-bot'] || 0)}</b> · 기타 봇 ${fmt(t.byAgent['other-bot'] || 0)}</p><h3>AI 크롤러</h3><table><tbody>${Object.entries(t.aiBots).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('') || '<tr><td class="muted">아직 없음</td></tr>'}</tbody></table><h3>검색 봇</h3><table><tbody>${Object.entries(t.searchBots).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${v}</td></tr>`).join('') || '<tr><td class="muted">아직 없음</td></tr>'}</tbody></table><h3>인기 페이지</h3><table><tbody>${t.topPages.map(p => `<tr><td>${esc(p.path)}</td><td class="num">${p.c}</td></tr>`).join('') || '<tr><td class="muted">없음</td></tr>'}</tbody></table><h3>유입 경로</h3><table><tbody>${t.topRefs.map(p => `<tr><td>${esc(p.ref_host)}</td><td class="num">${p.c}</td></tr>`).join('') || '<tr><td class="muted">없음</td></tr>'}</tbody></table></div></div>`;
    $('#runAudit').onclick = (e) => busy(e.target, async () => { const r = await api('/audit/run', { method: 'POST' }); toast(`감사 ${r.score}점`); views.audit(); });
  };

  // ── 설정 ──
  views.settings = async () => {
    const s = await api('/settings');
    const F = (k, label, ph = '') => `<label>${label} <input name="${k}" value="${esc(s[k] || '')}" placeholder="${esc(ph)}"></label>`;
    $('#view').innerHTML = `<h1>설정</h1><form id="sf" class="form card">
<h3 style="margin-top:0">사이트</h3><div class="row3">${F('site_url', '사이트 URL(canonical·sitemap)', 'https://www.도메인')}${F('site_name', '사이트명')}${F('legal_name', '상호(법적)')}</div><div class="row">${F('en_name', '영문명')}${F('slogan', '슬로건')}</div>
<label>노출 키워드(쉼표, meta keywords·키워드 허브 페이지) <input name="keywords" value="${esc(s.keywords)}"></label>
<h3>매장 정보 <span class="muted small">(비워 두면 화면·스키마에서 생략)</span></h3><div class="row3">${F('phone', '상담 연락처(우측 버튼·전화)')}${F('phone2', '매장 문의전화')}${F('kakao_id', '카카오톡 ID')}</div><div class="row3">${F('address', '주소')}${F('address_detail', '상세 주소(건물·층·호)', '예: 한국주얼리랜드 2층')}${F('email', '이메일')}</div><div class="row3">${F('ceo', '대표자')}${F('biz_no', '사업자등록번호')}${F('privacy_officer', '개인정보보호책임자')}</div><div class="row3">${F('hours', '영업시간 문구')}${F('hours_open', '오픈(HH:MM)')}${F('hours_close', '마감(HH:MM)')}</div>
<h3>채널 (sameAs·푸터·llms.txt)</h3><div class="row3">${F('kakao_channel', '카카오 오픈채팅 링크')}${F('naver_place', '네이버 플레이스')}${F('naver_blog', '네이버 블로그')}</div><div class="row3">${F('instagram', '인스타그램')}${F('youtube', '유튜브')}${F('threads', 'Threads')}</div><div class="row3">${F('daangn', '당근 업체 프로필')}${F('inblog_url', '인블로그 주소')}${F('old_site_url', '기존 홈페이지(전후 비교용)')}</div>
<h3>검색엔진·분석</h3><div class="row3">${F('naver_verification', '네이버 서치어드바이저 소유확인')}${F('google_verification', '구글 서치콘솔 소유확인')}${F('ga_id', 'GA4 측정 ID', 'G-XXXX')}</div><div class="row3">${F('gtm_id', '구글 태그 관리자(GTM) ID', 'GTM-XXXX')}${F('naver_analytics_id', '네이버 애널리틱스 ID')}<span></span></div>
<h3>프로젝트</h3><div class="row">${F('kickoff_date', '착수일(주차 계산 기준)')}<span></span></div>
<button class="btn primary">저장</button></form>
`;
    $('#sf').onsubmit = async (e) => { e.preventDefault(); await api('/settings', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); toast('저장'); };
  };


  // ===== 회원·쇼핑몰 설정 =====
  views.members = async () => {
    const d = await api('/members');
    $('#view').innerHTML = `<h1>회원 <span class="muted small">총 ${fmt(d.total)}명</span></h1>
<div class="toolbar"><input id="mq" placeholder="이름·이메일·연락처 검색" style="min-width:240px"></div>
<div class="tbl"><table><thead><tr><th>회원</th><th>연락처</th><th>가입일</th><th class="num">주문</th><th class="num">적립금</th><th>메모</th><th></th></tr></thead><tbody>
${d.rows.map(m => `<tr>
  <td><b>${esc(m.name)}</b><br><small class="muted">${esc(m.email)}</small></td>
  <td class="small">${esc(m.phone || '-')}<br><small class="muted">${esc(m.addr1 || '')}</small></td>
  <td class="small">${d8(m.created_at)}</td>
  <td class="num">${m.orders.c}건<br><small class="muted">${fmt(m.orders.t)}원</small></td>
  <td class="num">${fmt(m.points)}</td>
  <td><input data-memo="${m.id}" value="${esc(m.memo || '')}" placeholder="메모" style="width:150px"></td>
  <td><button class="btn sm" data-pt="${m.id}">적립금 조정</button><button class="btn sm" data-msave="${m.id}">메모 저장</button></td>
</tr>`).join('') || '<tr><td colspan="7" class="muted">회원이 없습니다.</td></tr>'}
</tbody></table></div>`;
    $('#mq').onchange = async () => { const r = await api('/members?q=' + encodeURIComponent($('#mq').value.trim())); d.rows = r.rows; views.members(); };
    $$('[data-pt]').forEach(b => b.onclick = async () => {
      const v = prompt('적립금 조정 금액 (지급 +, 차감 -)', '1000'); if (v === null) return;
      const why = prompt('사유', '관리자 지급') || '관리자 지급';
      const r = await api(`/members/${b.dataset.pt}/points`, { method: 'POST', body: { amount: Number(v), reason: why } });
      toast('적립금 ' + fmt(r.points) + '원'); views.members();
    });
    $$('[data-msave]').forEach(b => b.onclick = () => busy(b, async () => { await api(`/members/${b.dataset.msave}/memo`, { method: 'POST', body: { memo: $(`[data-memo="${b.dataset.msave}"]`).value } }); toast('메모 저장'); }));
  };

  views.shop = async () => {
    const [coupons, banners, st] = await Promise.all([api('/coupons'), api('/banners'), api('/shop-settings')]);
    const s = st.settings || st;
    $('#view').innerHTML = `<h1>배너·쇼핑몰 설정 <span class="muted small">판매 분류·배송·적립·계좌·결제·배너·쿠폰·메인 FAQ를 관리합니다.</span></h1>
<div class="card"><h3 style="margin-top:0">기본 설정</h3>
  <form id="shopForm" class="form">
    <label>판매 모드 <select name="shop_mode"><option value="jewelry"${s.shop_mode === 'jewelry' ? ' selected' : ''}>14K·18K 주얼리몰 (순금·골드바·실버바·기념품 숨김)</option><option value="gold"${s.shop_mode !== 'jewelry' ? ' selected' : ''}>금 시세 온라인몰 전체</option></select></label>
    <p class="small muted">상품·배너는 지워지지 않습니다. 모드를 바꾸면 홈페이지 메뉴·배너·진열·시세 영역이 바로 바뀝니다.</p>
    <div class="form-row"><span class="small">판매하지 않을 분류 (금 시세 온라인몰 모드에서 숨김)</span>
      <div class="chk-row">${Object.entries(CAT).map(([k, v]) => `<label class="check"><input type="checkbox" class="hidecat" value="${k}" ${String(s.hidden_categories || '').split(',').includes(k) ? 'checked' : ''}> ${v}</label>`).join('')}</div>
      <input type="hidden" name="hidden_categories" value="${esc(s.hidden_categories || '')}"></div>
    <div class="row3">
    <label>기본 배송비(원) <input name="shipping_fee" type="number" value="${esc(s.shipping_fee)}"></label>
    <label>무료배송 기준(원) <input name="free_ship_over" type="number" value="${esc(s.free_ship_over)}"></label>
    <label>적립률(%) <input name="point_rate_pct" type="number" step="0.1" value="${esc(s.point_rate_pct)}"></label></div>
    <label>출고 지연 기준(일) — 결제 뒤 이 날짜가 지나도 발송 전이면 홈 '처리할 일'에 빨갛게 표시 <input name="ship_delay_days" type="number" min="1" value="${esc(s.ship_delay_days)}"></label>
    <label>입금 계좌 안내 <textarea name="bank_info" style="min-height:70px" placeholder="예: 국민은행 123456-78-901234 (예금주 문강금은)">${esc(s.bank_info)}</textarea></label>
    <label>메인 인기 키워드 (쉼표로 구분) <input name="popular_keywords" value="${esc(s.popular_keywords)}"></label>
    <div class="row3"><label>토스페이먼츠 클라이언트 키 <input name="pg_client_key" value="${esc(s.pg_client_key)}" placeholder="live_gck_… / test_gck_…"></label>
      <label>시크릿 키 <input name="pg_secret_key" value="${esc(s.pg_secret_key)}" type="password" placeholder="live_gsk_… / test_gsk_…"></label>
      <label>카드 1회 한도(원) <input name="card_max_amount" type="number" value="${esc(s.card_max_amount)}"></label></div>
    <label>상품 숨김 기준(원) — 현재 가격이 이 금액 이상인 상품은 홈페이지에서 숨깁니다. 0이면 모두 보입니다. <input name="max_product_price" type="number" value="${esc(s.max_product_price)}"></label>
    <p class="small muted">두 키를 모두 넣으면 주문서에 카드 결제가 열립니다. test_로 시작하는 키는 테스트 모드라 실제 결제가 되지 않고 주문도 완료되지 않습니다. 시크릿 키는 서버에만 저장되며 홈페이지에 노출되지 않습니다.</p>
    <button class="btn primary">저장</button></form></div>

<div class="card"><div class="toolbar"><h3 style="margin:0">메인 배너</h3><span class="sp"></span><button class="btn sm gold" id="addBanner">+ 배너 추가</button></div>
<div class="tbl"><table><thead><tr><th>이미지</th><th>구역</th><th>문구</th><th>링크</th><th>글자색</th><th>순서</th><th>표시</th><th></th></tr></thead><tbody>
${banners.map(b => `<tr><td><img src="${esc(b.image)}" style="width:120px;border-radius:6px"></td><td>${b.slot === 'main' ? '메인 슬라이드' : b.slot === 'limited' ? '한정 상품' : '컬렉션'}</td>
<td class="small"><b>${esc(b.title || '')}</b><br>${esc(b.subtitle || '')}</td><td class="small">${esc(b.btn_text || '')}<br>${esc(b.href || '')}</td>
<td class="small">${b.theme === 'light' ? '흰 글자' : '검정 글자'}</td><td class="num">${b.sort}</td><td>${b.active ? '✓' : '-'}</td>
<td><button class="btn sm" data-bedit="${b.id}">편집</button><button class="btn sm danger" data-bdel="${b.id}">삭제</button></td></tr>`).join('') || '<tr><td colspan="8" class="muted">배너가 없습니다.</td></tr>'}
</tbody></table></div></div>

<div class="card"><div class="toolbar"><h3 style="margin:0">쿠폰</h3><span class="sp"></span><button class="btn sm gold" id="addCoupon">+ 쿠폰 추가</button></div>
<div class="tbl"><table><thead><tr><th>번호</th><th>이름</th><th>할인</th><th class="num">최소금액</th><th class="num">사용</th><th>상태</th><th></th></tr></thead><tbody>
${coupons.map(c => `<tr><td><b>${esc(c.code)}</b></td><td>${esc(c.name)}</td><td>${c.kind === 'percent' ? c.value + '%' : fmt(c.value) + '원'}</td><td class="num">${fmt(c.min_total)}</td>
<td class="num">${c.used_count}${c.usage_limit ? '/' + c.usage_limit : ''}</td><td>${c.active ? '사용' : '중지'}</td>
<td><button class="btn sm danger" data-cdel="${c.id}">삭제</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">쿠폰이 없습니다.</td></tr>'}
</tbody></table></div></div>

<div class="card"><div class="toolbar"><h3 style="margin:0">메인 FAQ</h3><span class="sp"></span><button class="btn sm" id="faqAdd">+ 질문 추가</button><button class="btn primary" id="faqSave">저장</button></div>
<div id="faqRows"></div><p class="small muted">메인 하단과 /faq 상단에 노출됩니다. 비워 두면 기본 FAQ가 보입니다.</p></div>

`;

    { const faqs = await api('/home-faq');
      const frow = (f) => `<div class="faq-row" style="display:grid;gap:6px;margin-bottom:10px;border-bottom:1px solid #eee;padding-bottom:10px">
<input name="q" value="${esc(f ? f.q : '')}" placeholder="질문"><textarea name="a" style="min-height:60px" placeholder="답변">${esc(f ? f.a : '')}</textarea>
<div><button type="button" class="btn sm danger" data-frm>삭제</button></div></div>`;
      const paint = (list) => { $('#faqRows').innerHTML = list.map(frow).join(''); $$('[data-frm]').forEach(b => b.onclick = () => b.closest('.faq-row').remove()); };
      paint(faqs);
      $('#faqAdd').onclick = () => { $('#faqRows').insertAdjacentHTML('beforeend', frow(null)); $$('[data-frm]').forEach(b => b.onclick = () => b.closest('.faq-row').remove()); };
      $('#faqSave').onclick = (e) => busy(e.target, async () => {
        const rows = $$('#faqRows .faq-row').map(d => ({ q: d.querySelector('[name=q]').value.trim(), a: d.querySelector('[name=a]').value.trim() })).filter(r => r.q && r.a);
        const r = await api('/home-faq', { method: 'POST', body: { rows } }); toast(r.count + '개 FAQ 저장');
      });
    }
    if (isOwner()) payPanel();
    $('#shopForm').onsubmit = async (e) => {
      e.preventDefault();
      e.target.hidden_categories.value = $$('.hidecat').filter(c => c.checked).map(c => c.value).join(',');
      const o = Object.fromEntries(new FormData(e.target));
      await api('/shop-settings', { method: 'POST', body: o }); toast('저장했습니다');
    };
    const bannerForm = (b) => {
      b = b || {};
      modal(`<h2>${b.id ? '배너 편집' : '배너 추가'}</h2><form class="form" id="bf"><input type="hidden" name="id" value="${b.id || ''}">
<div class="row3"><label>구역 <select name="slot"><option value="main"${b.slot === 'main' ? ' selected' : ''}>메인 슬라이드</option><option value="collection"${b.slot === 'collection' ? ' selected' : ''}>컬렉션(GOLD COLLECTION)</option><option value="limited"${b.slot === 'limited' ? ' selected' : ''}>한정 상품</option></select></label>
<label>글자색 <select name="theme"><option value="dark"${b.theme !== 'light' ? ' selected' : ''}>검정</option><option value="light"${b.theme === 'light' ? ' selected' : ''}>흰색</option></select></label>
<label>순서 <input name="sort" type="number" value="${b.sort || 0}"></label></div>
<label>PC 이미지 URL (1920×800 권장) <input name="image" value="${esc(b.image || '')}" required> <input type="file" id="bimg" accept="image/*"></label>
<label>모바일 이미지 URL (선택) <input name="image_m" value="${esc(b.image_m || '')}"> <input type="file" id="bimgm" accept="image/*"></label>
<label>제목 ( / 는 줄바꿈) <input name="title" value="${esc(b.title || '')}"></label>
<label>보조 문구 ( / 는 줄바꿈) <input name="subtitle" value="${esc(b.subtitle || '')}"></label>
<div class="row"><label>버튼 문구 <input name="btn_text" value="${esc(b.btn_text || '')}"></label><label>이동 링크 <input name="href" value="${esc(b.href || '')}" placeholder="/products?category=goldbar"></label></div>
<label class="check"><input type="checkbox" name="active" ${b.active === 0 ? '' : 'checked'}> 표시</label>
<button class="btn primary">저장</button></form>`);
      const up = async (fileInput, target) => {
        const f = fileInput.files[0]; if (!f) return;
        const fd = new FormData(); fd.append('file', f);
        const r = await api('/products/upload-image', { method: 'POST', body: fd });
        $('#bf')[target].value = r.url; toast('업로드 완료');
      };
      $('#bimg').onchange = () => up($('#bimg'), 'image');
      $('#bimgm').onchange = () => up($('#bimgm'), 'image_m');
      $('#bf').onsubmit = async (e) => {
        e.preventDefault();
        const o = Object.fromEntries(new FormData(e.target)); o.active = e.target.active.checked;
        await api('/banners', { method: 'POST', body: o }); closeModal(); views.shop();
      };
    };
    $('#addBanner').onclick = () => bannerForm();
    $$('[data-bedit]').forEach(b => b.onclick = () => bannerForm(banners.find(x => String(x.id) === b.dataset.bedit)));
    $$('[data-bdel]').forEach(b => b.onclick = async () => { if (confirm('배너를 삭제할까요?')) { await api('/banners/' + b.dataset.bdel, { method: 'DELETE' }); views.shop(); } });
    $('#addCoupon').onclick = () => {
      modal(`<h2>쿠폰 추가</h2><form class="form" id="cf"><div class="row3">
<label>쿠폰 번호 <input name="code" required placeholder="WELCOME10"></label><label>이름 <input name="name" required placeholder="신규 가입 할인"></label>
<label>종류 <select name="kind"><option value="amount">정액(원)</option><option value="percent">정률(%)</option></select></label></div>
<div class="row3"><label>할인 값 <input name="value" type="number" required></label><label>최소 주문금액 <input name="min_total" type="number" value="0"></label><label>사용 제한(횟수) <input name="usage_limit" type="number" placeholder="비우면 무제한"></label></div>
<div class="row"><label>시작일 <input name="starts_at" type="date"></label><label>종료일 <input name="ends_at" type="date"></label></div>
<button class="btn primary">저장</button></form>`);
      $('#cf').onsubmit = async (e) => { e.preventDefault(); await api('/coupons', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); closeModal(); views.shop(); };
    };
    $$('[data-cdel]').forEach(b => b.onclick = async () => { if (confirm('쿠폰을 삭제할까요?')) { await api('/coupons/' + b.dataset.cdel, { method: 'DELETE' }); views.shop(); } });
  };

  boot();
})();
