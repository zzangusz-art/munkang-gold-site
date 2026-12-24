/* 문강금은 관리자 — 상품 관리(2026-11-30)
   · 목록에서 바로 고치기(상품명·분류·중량·공임·고정가·뱃지·진열·정렬·BEST·오늘 출발·공개) → 한 번에 저장
   · 상품 편집 화면(#/product/ID): 기본 정보 · 가격 미리 계산 · 사진 여러 장 · 옵션 · 상세 이미지 · 상세 설명 에디터 · 자주 묻는 질문
   admin.js 가 window.MKA_PRODUCTS(ctx) 를 불러 views.products / views.product 를 채운다. */
window.MKA_PRODUCTS = function (ctx) {
  'use strict';
  const { api, toast, esc, fmt, $, $$, busy, CAT, views } = ctx;
  const SECTIONS = [['', '노출 안 함'], ['best', 'BEST 탭'], ['gift', 'GIFT 탭'], ['diamond', 'DIAMOND 탭'], ['collection', 'GOLD COLLECTION'], ['weekly', 'WEEKLY SPECIAL(특가)']];
  const OPT_KINDS = [['karat', '순도(14K·18K)'], ['size', '호수·사이즈'], ['design', '디자인·색상'], ['stone', '스톤'], ['etc', '기타']];
  const QUOTE_CODES = [['au999', '순금(24K)'], ['au585', '14K'], ['au750', '18K'], ['ag999', '순은']];
  const BADGES = ['BEST', 'NEW', '선물추천', '특가', '한정'];
  const jparse = (s, d) => { try { const v = JSON.parse(s || ''); return v == null ? d : v; } catch (_) { return d; } };
  const money = (n) => n == null || n === '' ? '-' : fmt(n) + '원';

  // ── 나가기 전 확인(저장 안 한 변경) ──
  let DIRTY = null;   // 확인 문구
  window.addEventListener('beforeunload', (e) => { if (DIRTY) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#/"]'); if (!a || !DIRTY) return;
    if (!confirm(DIRTY + '\n저장하지 않고 나갈까요?')) { e.preventDefault(); e.stopPropagation(); } else DIRTY = null;
  }, true);
  window.addEventListener('hashchange', () => { if (!/^#\/(products?|pages)(\/|$)/.test(location.hash)) DIRTY = null; });

  // ── 이미지 줄이기(브라우저에서) → 올리기 ──
  async function shrink(file, maxW) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;   // GIF 등은 그대로
    let bmp; try { bmp = await createImageBitmap(file); } catch (_) { return file; }
    const w = bmp.width, h = bmp.height;
    if (w <= maxW && file.size < 900 * 1024) { bmp.close && bmp.close(); return file; }
    const s = Math.min(1, maxW / w), cw = Math.round(w * s), ch = Math.round(h * s);
    const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const g = cv.getContext('2d');
    if (file.type !== 'image/png') { g.fillStyle = '#fff'; g.fillRect(0, 0, cw, ch); }
    g.drawImage(bmp, 0, 0, cw, ch); bmp.close && bmp.close();
    const type = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise((r) => cv.toBlob(r, type, 0.88));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, type === 'image/webp' ? '.webp' : '.jpg'), { type: blob.type });
  }
  async function uploadImages(files, maxW, onEach) {
    const out = [];
    for (const f of [...files].filter((x) => /^image\//.test(x.type))) {
      if (f.size > 25 * 1024 * 1024) { toast(`${f.name}: 25MB 이하만 올릴 수 있습니다.`, true); continue; }
      const small = await shrink(f, maxW);
      if (small.size > 10 * 1024 * 1024) { toast(`${f.name}: 줄여도 10MB가 넘습니다.`, true); continue; }
      const fd = new FormData(); fd.append('file', small);
      const r = await api('/products/upload-image', { method: 'POST', body: fd });
      out.push(r.url); if (onEach) onEach(r.url);
    }
    return out;
  }

  // ── 사진 목록 관리(상품 사진·상세 이미지 공용) ──
  function imageList(box, list, { maxW, mainLabel, tall, onChange }) {
    const paint = () => {
      box.innerHTML = `<div class="imgs${tall ? ' tall' : ''}">${list.map((u, i) => `<figure draggable="true" data-i="${i}"><img src="${esc(u)}" alt="" loading="lazy">${mainLabel && i === 0 ? `<span class="imgs-main">${mainLabel}</span>` : ''}
<figcaption><button type="button" data-mv="-1" title="앞으로" ${i === 0 ? 'disabled' : ''}>‹</button>${mainLabel && i ? '<button type="button" data-first title="대표로">대표로</button>' : ''}<button type="button" data-mv="1" title="뒤로" ${i === list.length - 1 ? 'disabled' : ''}>›</button><button type="button" data-rm title="빼기" class="rm">×</button></figcaption></figure>`).join('')}
<label class="imgs-add"><input type="file" accept="image/*" multiple hidden><b>+</b><span>사진 추가<br><small>끌어다 놓아도 됩니다</small></span></label></div>`;
      $$('figure', box).forEach((fg) => {
        const i = +fg.dataset.i;
        fg.querySelector('[data-rm]').onclick = () => { list.splice(i, 1); paint(); onChange(); };
        $$('[data-mv]', fg).forEach((b) => b.onclick = () => { const j = i + +b.dataset.mv; [list[i], list[j]] = [list[j], list[i]]; paint(); onChange(); });
        const f1 = fg.querySelector('[data-first]'); if (f1) f1.onclick = () => { list.unshift(list.splice(i, 1)[0]); paint(); onChange(); };
        fg.ondragstart = (e) => { e.dataTransfer.setData('text/x-idx', String(i)); fg.classList.add('drag'); };
        fg.ondragend = () => fg.classList.remove('drag');
        fg.ondragover = (e) => { if ([...e.dataTransfer.types].includes('text/x-idx')) e.preventDefault(); };
        fg.ondrop = (e) => { const from = e.dataTransfer.getData('text/x-idx'); if (from === '') return; e.preventDefault(); e.stopPropagation(); const it = list.splice(+from, 1)[0]; list.splice(i, 0, it); paint(); onChange(); };
      });
      const inp = box.querySelector('.imgs-add input');
      inp.onchange = () => add(inp.files);
    };
    const add = async (files) => {
      if (!files || !files.length) return; box.classList.add('busy');
      try { await uploadImages(files, maxW, (u) => { list.push(u); paint(); }); onChange(); toast('사진을 올렸습니다.'); } catch (e) { toast(e.message, true); } finally { box.classList.remove('busy'); }
    };
    box.ondragover = (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); box.classList.add('over'); } };
    box.ondragleave = () => box.classList.remove('over');
    box.ondrop = (e) => { box.classList.remove('over'); if (e.dataTransfer.files.length) { e.preventDefault(); add(e.dataTransfer.files); } };
    paint();
  }

  // ── 상세 설명 에디터(보이는 그대로 편집 + HTML 보기) ──
  const ALLOWED = { P: [], H2: [], H3: [], H4: [], B: [], STRONG: [], I: [], EM: [], U: [], S: [], BR: [], UL: [], OL: [], LI: [], BLOCKQUOTE: [], HR: [], A: ['href', 'target', 'rel'], IMG: ['src', 'alt', 'width'], TABLE: [], THEAD: [], TBODY: [], TR: [], TH: ['colspan', 'rowspan'], TD: ['colspan', 'rowspan'], SPAN: [], DIV: [], FIGURE: [], FIGCAPTION: [], SMALL: [], MARK: [] };
  const KEEP_STYLE = /^(text-align|color|width|max-width|background-color)$/;
  function cleanHtml(html) {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html'); const root = doc.body.firstChild;
    const walk = (el) => {
      for (const n of [...el.childNodes]) {
        if (n.nodeType === 8) { n.remove(); continue; }
        if (n.nodeType !== 1) continue;
        const tag = n.tagName;
        if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|META|LINK|TITLE|svg)$/i.test(tag)) { n.remove(); continue; }
        walk(n);
        if (!ALLOWED[tag]) { if (/^(H1)$/.test(tag)) { const h = doc.createElement('h2'); h.append(...n.childNodes); n.replaceWith(h); } else n.replaceWith(...n.childNodes); continue; }
        for (const a of [...n.attributes]) {
          if (a.name === 'style') { const keep = a.value.split(';').map((x) => x.trim()).filter((x) => KEEP_STYLE.test(x.split(':')[0].trim()) && !/url\(|expression/i.test(x)); if (keep.length) n.setAttribute('style', keep.join('; ')); else n.removeAttribute('style'); continue; }
          if (!ALLOWED[tag].includes(a.name)) n.removeAttribute(a.name);
        }
        if (tag === 'A') { const h = n.getAttribute('href') || ''; if (/^\s*javascript:/i.test(h)) n.removeAttribute('href'); if (/^https?:/i.test(h) && !/munkanggold\.co\.kr/.test(h)) { n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener'); } }
        if (tag === 'IMG' && !/^(\/|https:)/.test(n.getAttribute('src') || '')) n.remove();
        if ((tag === 'SPAN' || tag === 'DIV') && !n.getAttribute('style')) n.replaceWith(...(tag === 'DIV' ? [doc.createElement('p')].map((p) => { p.append(...n.childNodes); return p; }) : n.childNodes));
      }
    };
    walk(root);
    return root.innerHTML.replace(/<p>(\s|&nbsp;|<br>)*<\/p>/g, '').trim();
  }

  function editor(host, initial, onChange) {
    const TB = [
      ['fmt'], ['|'], ['bold', '<b>B</b>', '굵게 (Ctrl+B)'], ['italic', '<i>I</i>', '기울임 (Ctrl+I)'], ['underline', '<u>U</u>', '밑줄 (Ctrl+U)'], ['color'], ['|'],
      ['justifyLeft', '<svg viewBox="0 0 16 16"><path d="M2 3h12M2 6.5h8M2 10h12M2 13.5h8"/></svg>', '왼쪽 정렬'], ['justifyCenter', '<svg viewBox="0 0 16 16"><path d="M2 3h12M4 6.5h8M2 10h12M4 13.5h8"/></svg>', '가운데 정렬'], ['justifyRight', '<svg viewBox="0 0 16 16"><path d="M2 3h12M6 6.5h8M2 10h12M6 13.5h8"/></svg>', '오른쪽 정렬'], ['|'],
      ['insertUnorderedList', '<svg viewBox="0 0 16 16"><circle cx="3" cy="4" r="1.2"/><circle cx="3" cy="8" r="1.2"/><circle cx="3" cy="12" r="1.2"/><path d="M6 4h8M6 8h8M6 12h8"/></svg>', '글머리 목록'], ['insertOrderedList', '<svg viewBox="0 0 16 16"><path d="M6 4h8M6 8h8M6 12h8"/><text x="1" y="6" font-size="5">1</text><text x="1" y="10" font-size="5">2</text><text x="1" y="14" font-size="5">3</text></svg>', '번호 목록'], ['quote', '<svg viewBox="0 0 16 16"><path d="M3 4v8M6 5h8M6 8h8M6 11h6"/></svg>', '인용(강조 박스)'], ['insertHorizontalRule', '<svg viewBox="0 0 16 16"><path d="M1 8h14"/></svg>', '구분선'], ['|'],
      ['link', '<svg viewBox="0 0 16 16"><path d="M7 9a3 3 0 0 0 4 0l2-2a3 3 0 0 0-4-4l-1 1M9 7a3 3 0 0 0-4 0L3 9a3 3 0 0 0 4 4l1-1"/></svg>', '링크'], ['image', '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><circle cx="5.5" cy="6.5" r="1.3"/><path d="M2 12l4-4 3 3 2-2 3 3"/></svg><span>사진</span>', '사진 넣기(여러 장 가능)'], ['table', '<svg viewBox="0 0 16 16"><rect x="1.5" y="2.5" width="13" height="11"/><path d="M1.5 6.5h13M1.5 10h13M6 2.5v11M10.5 2.5v11"/></svg>', '표 넣기'], ['|'],
      ['undo', '↶', '되돌리기 (Ctrl+Z)'], ['redo', '↷', '다시 하기 (Ctrl+Y)'], ['removeFormat', '<svg viewBox="0 0 16 16"><path d="M4 3h9M8.5 3l-3 10M2 14l12-12"/></svg>', '서식 지우기'], ['sp'], ['html', '&lt;/&gt; HTML', 'HTML 직접 고치기'],
    ];
    host.innerHTML = `<div class="ed"><div class="ed-tb">${TB.map(([c, l, t]) => c === '|' ? '<i class="ed-sep"></i>' : c === 'sp' ? '<span class="sp"></span>'
      : c === 'fmt' ? '<select data-ed="fmt" title="문단 모양"><option value="p">본문</option><option value="h2">큰 제목</option><option value="h3">소제목</option><option value="h4">작은 제목</option></select>'
        : c === 'color' ? '<select data-ed="color" title="글자색"><option value="">글자색</option><option value="#1f1f1f">검정</option><option value="#9a7420">금색</option><option value="#c0392b">빨강</option><option value="#1f5fbf">파랑</option><option value="#8a8a8a">회색</option></select>'
          : `<button type="button" data-ed="${c}" title="${t}">${l}</button>`).join('')}</div>
<div class="ed-body pd-body" contenteditable="true" spellcheck="false"></div><textarea class="ed-src" hidden spellcheck="false"></textarea>
<input type="file" accept="image/*" multiple hidden class="ed-file"><div class="ed-imgbar" hidden><span>사진 크기</span><button type="button" data-w="100%">꽉 차게</button><button type="button" data-w="75%">75%</button><button type="button" data-w="50%">50%</button><button type="button" data-al="center">가운데</button><button type="button" data-alt>설명 글</button><button type="button" data-del class="rm">삭제</button></div>
<p class="ed-hint">글을 쓰고 위 단추로 꾸미세요. 사진은 「사진」 단추, 끌어다 놓기, 붙여넣기 모두 됩니다. 다른 곳에서 복사한 글은 모양을 정리해서 붙습니다.</p></div>`;
    const body = $('.ed-body', host), src = $('.ed-src', host), file = $('.ed-file', host), bar = $('.ed-imgbar', host);
    body.innerHTML = cleanHtml(initial || '') || '<p><br></p>';
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (_) { /* 무시 */ }
    let range = null, srcMode = false, selImg = null;
    const save = () => { const s = getSelection(); if (s.rangeCount && body.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange(); };
    const restore = () => { body.focus(); if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); } };
    const changed = () => onChange();
    const cmd = (c, v) => { restore(); document.execCommand('styleWithCSS', false, c === 'foreColor'); document.execCommand(c, false, v); save(); changed(); };
    body.addEventListener('keyup', save); body.addEventListener('mouseup', save); body.addEventListener('input', () => { save(); changed(); });
    body.addEventListener('blur', save);
    const insertHtml = (html) => { restore(); document.execCommand('insertHTML', false, html); save(); changed(); };
    const addImages = async (files) => {
      host.classList.add('busy'); save();
      try { const urls = await uploadImages(files, 1200); if (urls.length) insertHtml(urls.map((u) => `<p style="text-align: center"><img src="${esc(u)}" alt=""></p>`).join('')); } catch (e) { toast(e.message, true); } finally { host.classList.remove('busy'); }
    };
    $$('[data-ed]', host).forEach((b) => {
      const c = b.dataset.ed;
      if (b.tagName === 'SELECT') { b.onmousedown = save; b.onchange = () => { if (c === 'fmt') cmd('formatBlock', '<' + b.value + '>'); if (c === 'color' && b.value) cmd('foreColor', b.value); b.selectedIndex = 0; }; return; }
      b.onmousedown = (e) => { if (c !== 'html') { e.preventDefault(); save(); } };
      b.onclick = () => {
        if (c === 'html') return toggleSrc();
        if (srcMode) return toast('HTML 보기에서는 위 단추를 쓸 수 없습니다. 「HTML」을 다시 눌러 돌아가세요.', true);
        if (c === 'image') return file.click();
        if (c === 'link') { const u = prompt('연결할 주소(https://… 또는 /products/…)', 'https://'); if (u && u !== 'https://') cmd('createLink', u.trim()); return; }
        if (c === 'table') { const r = Math.max(1, Math.min(20, +prompt('줄 수', '3') || 0)), k = Math.max(1, Math.min(6, +prompt('칸 수', '2') || 0)); if (!r || !k) return; insertHtml(`<table><tbody>${Array.from({ length: r }, (_, i) => `<tr>${Array.from({ length: k }, () => i === 0 ? '<th>항목</th>' : '<td>내용</td>').join('')}</tr>`).join('')}</tbody></table><p><br></p>`); return; }
        if (c === 'quote') return cmd('formatBlock', '<blockquote>');
        cmd(c);
      };
    });
    file.onchange = () => { if (file.files.length) addImages(file.files); file.value = ''; };
    body.addEventListener('paste', (e) => {
      const fs = [...(e.clipboardData.files || [])].filter((f) => /^image\//.test(f.type));
      if (fs.length) { e.preventDefault(); addImages(fs); return; }
      const h = e.clipboardData.getData('text/html');
      if (h) { e.preventDefault(); insertHtml(cleanHtml(h.replace(/^[\s\S]*<!--StartFragment-->|<!--EndFragment-->[\s\S]*$/g, ''))); }
    });
    body.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    body.addEventListener('drop', (e) => {
      if (!e.dataTransfer.files.length) return; e.preventDefault();
      const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null; if (r) range = r;
      addImages(e.dataTransfer.files);
    });
    // 사진 누르면 크기·정렬·설명·삭제
    const hideBar = () => { bar.hidden = true; if (selImg) selImg.classList.remove('ed-sel'); selImg = null; };
    body.addEventListener('click', (e) => {
      const img = e.target.closest('img'); if (!img) return hideBar();
      if (selImg) selImg.classList.remove('ed-sel'); selImg = img; img.classList.add('ed-sel');
      const hb = host.getBoundingClientRect(), ib = img.getBoundingClientRect();
      bar.style.top = Math.max(44, ib.top - hb.top - 40) + 'px'; bar.style.left = Math.max(8, ib.left - hb.left) + 'px'; bar.hidden = false;
    });
    bar.onclick = (e) => {
      const b = e.target.closest('button'); if (!b || !selImg) return;
      if (b.dataset.w) { selImg.style.width = b.dataset.w; selImg.removeAttribute('width'); }
      if (b.dataset.al) { const p = selImg.closest('p,figure,div') ; if (p && body.contains(p)) p.style.textAlign = 'center'; }
      if (b.hasAttribute('data-alt')) { const t = prompt('사진 설명(검색·화면 읽기 프로그램용)', selImg.alt || ''); if (t != null) selImg.alt = t.trim(); }
      if (b.hasAttribute('data-del')) { const p = selImg.parentElement; selImg.remove(); if (p && p !== body && !p.textContent.trim() && !p.querySelector('img')) p.remove(); hideBar(); }
      changed();
    };
    document.addEventListener('scroll', hideBar, { passive: true });
    function toggleSrc() {
      srcMode = !srcMode; hideBar();
      if (srcMode) { src.value = pretty(cleanHtml(body.innerHTML)); src.hidden = false; body.hidden = true; src.style.height = Math.max(320, body.offsetHeight) + 'px'; }
      else { body.innerHTML = cleanHtml(src.value) || '<p><br></p>'; src.hidden = true; body.hidden = false; changed(); }
      $('[data-ed="html"]', host).classList.toggle('on', srcMode); host.querySelector('.ed').classList.toggle('src', srcMode);
    }
    src.addEventListener('input', changed);
    const pretty = (h) => h.replace(/(<\/(p|h2|h3|h4|ul|ol|li|table|tr|blockquote|figure)>|<hr>|<br>)/g, '$1\n').replace(/\n{2,}/g, '\n');
    return { html: () => cleanHtml(srcMode ? src.value : body.innerHTML) };
  }

  // ── 줄 단위 입력표(옵션·스톤·자주 묻는 질문) ──
  function rows(box, items, cols, blank) {
    const line = (o) => `<tr>${cols.map((c) => `<td>${c.opts ? `<select data-k="${c.k}">${c.opts.map(([v, l]) => `<option value="${v}"${String(o[c.k] ?? '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`
      : c.area ? `<textarea data-k="${c.k}" rows="2" placeholder="${esc(c.ph || '')}">${esc(o[c.k] ?? '')}</textarea>` : `<input data-k="${c.k}" ${c.type ? `type="${c.type}"` : ''} ${c.step ? `step="${c.step}"` : ''} value="${esc(o[c.k] ?? '')}" placeholder="${esc(c.ph || '')}"${c.w ? ` style="width:${c.w}"` : ''}>`}</td>`).join('')}<td class="r"><button type="button" class="btn sm" data-up title="위로">↑</button> <button type="button" class="btn sm danger" data-rm>삭제</button></td></tr>`;
    box.innerHTML = `<div class="tbl"><table class="rows"><thead><tr>${cols.map((c) => `<th>${c.t}</th>`).join('')}<th></th></tr></thead><tbody>${items.map(line).join('')}</tbody></table></div><button type="button" class="btn sm" data-add>+ 줄 추가</button>`;
    const tb = $('tbody', box);
    box.onclick = (e) => {
      if (e.target.closest('[data-add]')) { tb.insertAdjacentHTML('beforeend', line(blank)); box.dispatchEvent(new Event('input', { bubbles: true })); }
      const tr = e.target.closest('tr'); if (!tr) return;
      if (e.target.closest('[data-rm]')) { tr.remove(); box.dispatchEvent(new Event('input', { bubbles: true })); }
      if (e.target.closest('[data-up]') && tr.previousElementSibling) { tr.parentNode.insertBefore(tr, tr.previousElementSibling); box.dispatchEvent(new Event('input', { bubbles: true })); }
    };
    return () => $$('tr', tb).map((tr) => Object.fromEntries($$('[data-k]', tr).map((el) => [el.dataset.k, el.value.trim()])));
  }

  // ════════ 안내 페이지 ════════
  views.pages = async (args = []) => {
    const list = await api('/pages'); const cur = list.find((x) => x.key === args[0]) || list[0];
    $('#view').innerHTML = `<div class="toolbar">${list.map((x) => `<a class="btn sm${x.key === cur.key ? ' primary' : ''}" href="#/pages/${x.key}">${esc(x.title)}${x.custom ? ' · 수정됨' : ''}</a>`).join('')}<span class="sp"></span><a class="btn sm" href="${esc(cur.path)}" target="_blank" rel="noopener">홈페이지에서 보기 ↗</a></div>
<form id="pgf" class="form card"><h2>${esc(cur.title)}</h2><p class="h-sub">${cur.custom ? '직접 고친 내용이 홈페이지에 보이고 있습니다.' : '지금은 기본 문구가 보이고 있습니다. 고쳐서 저장하면 그 내용으로 바뀝니다.'} 배송비·사업자 정보 같은 값은 기본 문구에서는 설정에 맞춰 자동으로 바뀌지만, 직접 고친 뒤에는 적은 그대로 보입니다.</p>
<label><span>제목 아래 안내 문장</span><input name="lead" value="${esc(cur.lead)}" maxlength="500"></label>
<div id="pged" style="margin-top:10px"></div></form>
<div class="savebar on"><span id="pgstate" class="muted">고친 내용이 없습니다</span><span class="sp"></span>${cur.custom ? '<button type="button" class="btn" id="pgReset">기본 문구로 되돌리기</button>' : ''}<button type="button" class="btn primary" id="pgSave">저장</button></div>`;
    let dirty = false; const touch = () => { if (!dirty) { dirty = true; $('#pgstate').textContent = '저장하지 않은 변경이 있습니다'; $('#pgstate').className = 'warn-t'; } DIRTY = '안내 페이지를 고쳤는데 저장하지 않았습니다.'; };
    const ed = editor($('#pged'), cur.html, touch);
    $('#pgf').addEventListener('input', touch);
    $('#pgSave').onclick = (e) => busy(e.target, async () => { await api('/pages/' + cur.key, { method: 'POST', body: { lead: $('#pgf').lead.value, html: ed.html() } }); DIRTY = null; toast('저장했습니다. 홈페이지에 바로 반영됩니다.'); views.pages([cur.key]); });
    const rs = $('#pgReset'); if (rs) rs.onclick = (e) => busy(e.target, async () => { if (!confirm('직접 고친 내용을 지우고 기본 문구로 되돌릴까요?')) return; await api('/pages/' + cur.key, { method: 'POST', body: { reset: true } }); DIRTY = null; toast('기본 문구로 되돌렸습니다.'); views.pages([cur.key]); });
  };

  // ════════ 상품 목록 ════════
  const LIST_F = ['name', 'category', 'weight_g', 'labor', 'price_fixed', 'badge', 'section_tag', 'sort', 'featured', 'ready_today', 'bank_only', 'status'];
  views.products = async () => {
    const all = await api('/products'); const byId = Object.fromEntries(all.map((p) => [p.id, p]));
    const changes = {};   // id → {필드: 값}
    const cats = Object.keys(CAT).filter((k) => all.some((p) => p.category === k));
    const val = (el) => el.type === 'checkbox' ? (el.dataset.f === 'status' ? (el.checked ? 'published' : 'draft') : el.checked) : el.value;
    const orig = (p, f) => f === 'featured' || f === 'ready_today' || f === 'bank_only' ? !!p[f] : f === 'status' ? (p.status === 'draft' ? 'draft' : 'published') : String(p[f] ?? '');
    const row = (p) => `<tr data-id="${p.id}" data-n="${esc(p.name.toLowerCase())}" data-c="${p.category}" data-s="${p.status === 'draft' ? 'draft' : 'published'}">
<td><input type="checkbox" data-sel aria-label="선택"></td>
<td><a class="pthumb" href="#/product/${p.id}" title="편집">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : `<span>${p.metal === 'silver' ? 'Ag' : 'Au'}</span>`}</a></td>
<td class="pname"><input data-f="name" value="${esc(p.name)}"><div class="sub"><a href="/products/${esc(p.slug)}" target="_blank" rel="noopener">상품 페이지 ↗</a>${p.opt_count ? ` · 옵션 ${p.opt_count}` : ''}${p.has_body ? ' · 상세 설명 있음' : ' · <span class="warn-t">상세 설명 없음</span>'}</div></td>
<td><select data-f="category">${Object.entries(CAT).map(([k, v]) => `<option value="${k}"${p.category === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
<td><input data-f="weight_g" type="number" step="0.001" min="0" value="${p.weight_g ?? ''}" class="w-n"></td>
<td><input data-f="labor" type="number" step="1000" min="0" value="${p.labor ?? 0}" class="w-m"></td>
<td><input data-f="price_fixed" type="number" step="100" min="0" value="${p.price_fixed ?? ''}" placeholder="시세 연동" class="w-m"></td>
<td class="num"><b>${money(p.price)}</b></td>
<td><input data-f="badge" list="mkBadges" value="${esc(p.badge || '')}" class="w-s"></td>
<td><select data-f="section_tag">${SECTIONS.map(([k, v]) => `<option value="${k}"${(p.section_tag || '') === k ? ' selected' : ''}>${v}</option>`).join('')}</select></td>
<td><input data-f="sort" type="number" value="${p.sort ?? 0}" class="w-xs"></td>
<td class="c"><input type="checkbox" data-f="featured"${p.featured ? ' checked' : ''} aria-label="BEST"></td>
<td class="c"><input type="checkbox" data-f="ready_today"${p.ready_today ? ' checked' : ''} aria-label="오늘 출발"></td>
<td class="c"><input type="checkbox" data-f="bank_only"${p.bank_only ? ' checked' : ''} aria-label="계좌이체만" title="체크하면 카드·간편결제 불가(분류 설정으로 막힌 상품은 체크와 상관없이 이체만)"></td>
<td class="c"><label class="sw"><input type="checkbox" data-f="status"${p.status !== 'draft' ? ' checked' : ''}><i></i></label></td>
<td class="acts"><a class="btn sm" href="#/product/${p.id}">편집</a><button type="button" class="btn sm" data-dup="${p.id}">복제</button><button type="button" class="btn sm danger" data-del="${p.id}">삭제</button></td></tr>`;
    $('#view').innerHTML = `<h1>상품 관리 <span class="muted small">${all.length}개 · 공개 ${all.filter((p) => p.status !== 'draft').length}개</span></h1>
<p class="help">표에서 바로 고치고 아래 「변경 저장」을 누르면 한 번에 반영됩니다. 사진·옵션·상세페이지는 「편집」에서 고칩니다. 가격 = (판매 시세/g × 순중량 + 공임) × (1+마진), 고정가를 넣으면 시세와 상관없이 그 값으로 팝니다.</p>
<div class="toolbar ptools"><input id="pq" type="search" placeholder="상품명 검색" style="max-width:220px"><select id="pc"><option value="">전체 분류</option>${cats.map((k) => `<option value="${k}">${CAT[k]}</option>`).join('')}</select><select id="ps"><option value="">공개·비공개</option><option value="published">공개만</option><option value="draft">비공개만</option></select><span class="sp"></span><a class="btn gold" href="#/product/new">+ 상품 추가</a></div>
<div class="bulkbar" id="bulk" hidden><b id="bulkN"></b><button type="button" class="btn sm" data-b="pub">공개</button><button type="button" class="btn sm" data-b="draft">비공개</button><select id="bulkCat"><option value="">분류 바꾸기</option>${Object.entries(CAT).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><button type="button" class="btn sm danger" data-b="del">선택 삭제</button></div>
<div class="tbl ptbl"><table><thead><tr><th><input type="checkbox" id="selAll" aria-label="모두 선택"></th><th>사진</th><th>상품명</th><th>분류</th><th>순중량(g)</th><th>공임(원)</th><th>고정가(원)</th><th class="num">지금 가격</th><th>뱃지</th><th>메인 진열</th><th>정렬</th><th>BEST</th><th>오늘 출발</th><th>이체만</th><th>공개</th><th></th></tr></thead><tbody>${all.map(row).join('') || '<tr><td colspan="15" class="muted">상품이 없습니다.</td></tr>'}</tbody></table></div>
<datalist id="mkBadges">${BADGES.map((b) => `<option value="${b}">`).join('')}</datalist>
<div class="savebar" id="savebar" hidden><span id="saveN"></span><span class="sp"></span><button type="button" class="btn" id="undoAll">되돌리기</button><button type="button" class="btn primary" id="saveAll">변경 저장</button></div>`;
    const paintSave = () => { const n = Object.keys(changes).length; $('#savebar').hidden = !n; $('#saveN').textContent = `바뀐 상품 ${n}개 — 아직 저장 안 됨`; DIRTY = n ? `상품 ${n}개를 고쳤는데 저장하지 않았습니다.` : null; };
    $('#view tbody').addEventListener('input', (e) => onEdit(e.target)); $('#view tbody').addEventListener('change', (e) => onEdit(e.target));
    function onEdit(el) {
      if (!el.dataset.f) return paintSel();
      const tr = el.closest('tr'), id = tr.dataset.id, p = byId[id], f = el.dataset.f, v = val(el);
      const same = typeof v === 'boolean' ? v === orig(p, f) : String(v) === orig(p, f);
      const c = changes[id] || (changes[id] = {}); if (same) delete c[f]; else c[f] = v; if (!Object.keys(c).length) delete changes[id];
      (el.closest('td')).classList.toggle('chg', !same); tr.classList.toggle('chg', !!changes[id]); paintSave();
    }
    $('#undoAll').onclick = () => { Object.keys(changes).forEach((k) => delete changes[k]); DIRTY = null; views.products(); };
    $('#saveAll').onclick = (e) => busy(e.target, async () => {
      const items = Object.entries(changes).map(([id, c]) => ({ id: +id, ...c }));
      const bad = items.find((x) => 'name' in x && !String(x.name).trim()); if (bad) throw new Error('상품명은 비울 수 없습니다.');
      const r = await api('/products/bulk', { method: 'POST', body: { items } }); DIRTY = null; toast(`${r.updated}개 저장했습니다.`); views.products();
    });
    // 찾기
    const filter = () => { const q = $('#pq').value.trim().toLowerCase(), c = $('#pc').value, s = $('#ps').value; $$('#view tbody tr[data-id]').forEach((tr) => { tr.hidden = (q && !tr.dataset.n.includes(q)) || (c && tr.dataset.c !== c) || (s && tr.dataset.s !== s); }); };
    ['pq', 'pc', 'ps'].forEach((id) => $('#' + id).addEventListener('input', filter));
    // 선택·일괄
    const sel = () => $$('#view tbody tr[data-id]').filter((tr) => !tr.hidden && $('[data-sel]', tr).checked).map((tr) => +tr.dataset.id);
    function paintSel() { const n = sel().length; $('#bulk').hidden = !n; $('#bulkN').textContent = `${n}개 선택`; }
    $('#selAll').onchange = (e) => { $$('#view tbody tr[data-id]').forEach((tr) => { if (!tr.hidden) $('[data-sel]', tr).checked = e.target.checked; }); paintSel(); };
    const bulkSave = async (patch) => { if (Object.keys(changes).length && !confirm('표에서 고친 내용이 아직 저장되지 않았습니다. 그 내용은 버리고 진행할까요?')) return; const ids = sel(); await api('/products/bulk', { method: 'POST', body: { items: ids.map((id) => ({ id, ...patch })) } }); DIRTY = null; toast(`${ids.length}개 바꿨습니다.`); views.products(); };
    $$('#bulk [data-b]').forEach((b) => b.onclick = () => busy(b, async () => {
      if (b.dataset.b === 'pub') return bulkSave({ status: 'published' });
      if (b.dataset.b === 'draft') return bulkSave({ status: 'draft' });
      const ids = sel(); if (!confirm(`선택한 상품 ${ids.length}개를 삭제할까요? 되돌릴 수 없습니다.\n(잠시 숨기려면 「비공개」를 쓰세요)`)) return;
      await api('/products/bulk-delete', { method: 'POST', body: { ids } }); DIRTY = null; toast('삭제했습니다.'); views.products();
    }));
    $('#bulkCat').onchange = (e) => { const v = e.target.value; e.target.value = ''; if (v && confirm(`선택한 상품을 「${CAT[v]}」로 옮길까요?`)) bulkSave({ category: v }).catch((err) => toast(err.message, true)); };
    $$('[data-dup]').forEach((b) => b.onclick = () => busy(b, async () => { const r = await api(`/products/${b.dataset.dup}/duplicate`, { method: 'POST', body: {} }); DIRTY = null; toast('복사본을 비공개로 만들었습니다.'); location.hash = '#/product/' + r.id; }));
    $$('[data-del]').forEach((b) => b.onclick = async () => { const p = byId[b.dataset.del]; if (!confirm(`「${p.name}」을 삭제할까요? 되돌릴 수 없습니다.\n(잠시 숨기려면 공개 스위치를 끄세요)`)) return; await api('/products/' + p.id, { method: 'DELETE' }); toast('삭제했습니다.'); views.products(); });
  };

  // ════════ 상품 편집 ════════
  views.product = async (args = []) => {
    const id = args[0] && args[0] !== 'new' ? +args[0] : null;
    const p = id ? await api('/products/' + id) : { category: 'jewelry', metal: 'gold', purity: '585', quote_code: 'au585', labor: 0, status: 'draft', sort: 0 };
    const opts = id ? await api(`/products/${id}/options`) : [];
    const imgs = jparse(p.images_json, []); if (p.image && !imgs.includes(p.image)) imgs.unshift(p.image);
    const details = jparse(p.detail_images, []);
    const faq = jparse(p.faq_json, []);
    const isDev = ctx.me && ctx.me() && ctx.me().role !== 'shop';
    const sel = (name, list, cur) => `<select name="${name}">${list.map(([v, l]) => `<option value="${v}"${String(cur ?? '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    $('#view').innerHTML = `<div class="ped-head"><a href="#/products" class="back">← 상품 목록</a><h1>${id ? esc(p.name) : '새 상품'}</h1>${id ? `<a class="btn sm" href="/products/${esc(p.slug)}" target="_blank" rel="noopener">상품 페이지 보기 ↗</a>` : ''}</div>
<form id="ped" class="form ped" autocomplete="off">
<div class="card"><h2>기본 정보</h2>
  <label>상품명 <input name="name" value="${esc(p.name || '')}" required maxlength="120" placeholder="예: 14K 5부 라운드 다이아 귀걸이"></label>
  <div class="row3"><label>분류 ${sel('category', Object.entries(CAT), p.category)}</label><label>뱃지 <input name="badge" list="mkBadges2" value="${esc(p.badge || '')}" placeholder="BEST / NEW / 선물추천"></label><label>메인 화면 진열 ${sel('section_tag', SECTIONS, p.section_tag || '')}</label></div>
  <label><span>한 줄 소개 <small class="muted">상품 목록·검색 결과에 보입니다</small></span><input name="summary" value="${esc(p.summary || '')}" maxlength="200"></label>
  <div class="row3"><label>공개 여부 ${sel('status', [['published', '공개(판매 중)'], ['draft', '비공개(숨김)']], p.status === 'draft' ? 'draft' : 'published')}</label><label><span>정렬 <small class="muted">작을수록 앞</small></span><input name="sort" type="number" value="${p.sort ?? 0}"></label><label><span>상품 주소 <small class="muted">비우면 자동</small></span><input name="slug" value="${esc(p.slug || '')}" placeholder="14k-diamond-earrings"></label></div>
  <div class="checks"><label class="check"><input type="checkbox" name="featured"${p.featured ? ' checked' : ''}> BEST(홈 추천)</label><label class="check"><input type="checkbox" name="ready_today"${p.ready_today ? ' checked' : ''}> 오늘 출발</label><label class="check"><input type="checkbox" name="bank_only"${p.bank_only ? ' checked' : ''}> 계좌이체만 받기(카드·간편결제 불가)</label></div>
  <datalist id="mkBadges2">${BADGES.map((b) => `<option value="${b}">`).join('')}</datalist>
</div>
<div class="card"><h2>가격·재고</h2><p class="h-sub">고정가를 비우면 시세에 맞춰 가격이 자동으로 바뀝니다.</p>
  <div class="row3"><label>금속 ${sel('metal', [['gold', '금'], ['silver', '은']], p.metal === 'silver' ? 'silver' : 'gold')}</label><label>시세 기준 ${sel('quote_code', QUOTE_CODES.concat(QUOTE_CODES.some(([v]) => v === p.quote_code) || !p.quote_code ? [] : [[p.quote_code, p.quote_code]]), p.quote_code || 'au999')}</label><label>순도 표기 <input name="purity" value="${esc(p.purity || '')}" placeholder="999.9 / 585 / 750"></label></div>
  <div class="row3"><label>순중량(g) <input name="weight_g" type="number" step="0.001" min="0" value="${p.weight_g ?? ''}"></label><label>공임(원) <input name="labor" type="number" step="1000" min="0" value="${p.labor ?? 0}"></label><label><span>마진(%) <small class="muted">비우면 기본값</small></span><input name="margin_pct" type="number" step="0.1" value="${p.margin_pct ?? ''}"></label></div>
  <div class="row3"><label><span>고정가(원) <small class="muted">비우면 시세 연동</small></span><input name="price_fixed" type="number" step="100" min="0" value="${p.price_fixed ?? ''}"></label><label><span>배송비(원) <small class="muted">비우면 기본 배송비</small></span><input name="shipping_fee" type="number" step="500" min="0" value="${p.shipping_fee ?? ''}"></label><label><span>재고 <small class="muted">비우면 관리 안 함</small></span><input name="stock" type="number" min="0" value="${p.stock ?? ''}"></label></div>
  <div class="pprev" id="pprev">가격 계산 중…</div>
</div>
<div class="card"><h2>상품 사진</h2><p class="h-sub">첫 장이 대표 사진(목록·검색에 보임)입니다. 끌어서 순서를 바꾸거나 「대표로」를 누르세요. 정사각형(1:1) 사진이 가장 잘 맞습니다.</p><div id="gal"></div></div>
<div class="card"><h2>옵션</h2>
  <p class="h-sub">상품 페이지에서 손님이 고르는 칸입니다. 순도(14K·18K)는 「18K」가 들어간 줄을 고르면 중량 ×1.2로 다시 계산하고, 스톤·기타 줄은 추가금액을 더합니다.</p>
  <div class="toolbar" style="margin:0 0 8px"><button type="button" class="btn sm" id="presetKarat">14K·18K 넣기</button><button type="button" class="btn sm" id="presetStone">모이사나이트·랩다이아 넣기</button><button type="button" class="btn sm" id="presetSize">반지 호수 9~17호 넣기</button></div>
  <div id="opts"></div>
</div>
<div class="card"><h2>상세페이지</h2><p class="h-sub">상품 페이지 아래쪽에 상세 이미지가 먼저, 그다음 상세 설명이 나옵니다.</p>
  <h3>상세 이미지 <small class="muted">미리 만든 긴 상세 이미지를 순서대로 올리세요(가로 1200px로 맞춰 줄임)</small></h3><div id="det"></div>
  <h3>상세 설명</h3><div id="ed"></div>
</div>
<div class="card"><h2>자주 묻는 질문</h2><p class="h-sub">상품 페이지와 검색엔진(구조화 데이터)에 함께 쓰입니다.</p><div id="faq"></div></div>
<div class="savebar on"><span id="pstate" class="muted">${id ? '고친 내용이 없습니다' : '새 상품 — 다 넣고 저장하세요'}</span><span class="sp"></span>${id ? `${isDev ? '<button type="button" class="btn" id="genPost" title="이 상품을 소개하는 블로그 글을 AI로 만듭니다">소개 블로그 글 만들기</button>' : ''}<button type="button" class="btn" id="dupP">복제</button><button type="button" class="btn danger" id="delP">삭제</button>` : ''}<button type="submit" class="btn" id="saveStay">저장</button><button type="button" class="btn primary" id="saveView">저장하고 상품 페이지 보기</button></div>
</form>`;
    const f = $('#ped'); let dirty = false;
    const touch = () => { if (!dirty) { dirty = true; $('#pstate').textContent = '저장하지 않은 변경이 있습니다'; $('#pstate').className = 'warn-t'; } DIRTY = '상품 편집 내용을 저장하지 않았습니다.'; };
    f.addEventListener('input', touch); f.addEventListener('change', touch);
    imageList($('#gal'), imgs, { maxW: 1600, mainLabel: '대표', onChange: touch });
    imageList($('#det'), details, { maxW: 1200, tall: true, onChange: touch });
    const ed = editor($('#ed'), p.body_html || '', touch);
    const getOpts = rows($('#opts'), opts.map((o) => ({ kind: o.kind, label: o.label, add_price: o.add_price || 0, weight_mult: o.weight_mult || '' })), [{ k: 'kind', t: '구분', opts: OPT_KINDS }, { k: 'label', t: '옵션 이름', ph: '예: 12호 / 로즈골드' }, { k: 'add_price', t: '추가금액(원)', type: 'number', w: '120px' }, { k: 'weight_mult', t: '중량 배수', type: 'number', step: '0.01', ph: '18K=1.2', w: '100px' }], { kind: 'size', label: '', add_price: 0, weight_mult: '' });
    const addOpt = (o) => { $('#opts [data-add]').click(); const tr = $$('#opts tbody tr').pop(); Object.entries(o).forEach(([k, v]) => { const el = tr.querySelector(`[data-k="${k}"]`); if (el) el.value = v; }); };
    const hasOpt = (kind, label) => getOpts().some((o) => o.kind === kind && o.label === label);
    const dropBlank = () => $$('#opts tbody tr').forEach((tr) => { if (!tr.querySelector('[data-k=label]').value.trim()) tr.remove(); });
    $('#presetKarat').onclick = () => { dropBlank(); [['14K', ''], ['18K', '1.2']].forEach(([l, m]) => { if (!hasOpt('karat', l)) addOpt({ kind: 'karat', label: l, add_price: 0, weight_mult: m }); }); touch(); price(); };
    $('#presetStone').onclick = () => { dropBlank(); [['모이사나이트', 0], ['랩다이아', 300000]].forEach(([l, a]) => { if (!hasOpt('stone', l)) addOpt({ kind: 'stone', label: l, add_price: a, weight_mult: '' }); }); touch(); };
    $('#presetSize').onclick = () => { dropBlank(); for (let n = 9; n <= 17; n++) if (!hasOpt('size', n + '호')) addOpt({ kind: 'size', label: n + '호', add_price: 0, weight_mult: '' }); touch(); };
    const getFaq = rows($('#faq'), faq, [{ k: 'q', t: '질문', area: true, ph: '예: 사이즈 교환이 되나요?' }, { k: 'a', t: '답변', area: true, ph: '답변을 적어 주세요' }], { q: '', a: '' });
    // 가격 미리 계산
    let pt; const price = () => { clearTimeout(pt); pt = setTimeout(async () => {
      const b = Object.fromEntries(new FormData(f)); b.karat_option = getOpts().some((o) => o.kind === 'karat' && /18/.test(o.label));
      try { const r = await api('/products/price-preview', { method: 'POST', body: b });
        $('#pprev').innerHTML = r.price ? `지금 판매가 <b>${money(r.price)}</b>${r.fixed ? ' <span class="pill">고정가</span>' : `<span class="muted"> · ${r.weight_g}g${r.conv ? ` · 순금 환산 ${r.pure_don}돈` : ''}${r.basis ? ' · 시세 ' + esc(r.basis) : ''}</span>`}${getOpts().some((o) => o.kind === 'karat' && /18/.test(o.label)) ? '<br><span class="muted small">18K를 고르면 중량 ×1.2로 다시 계산합니다. 스톤 추가금은 따로 더해집니다.</span>' : ''}`
          : '<span class="warn-t">가격을 계산할 수 없습니다. 순중량을 넣거나 고정가를 넣어 주세요.</span>';
      } catch (e) { $('#pprev').textContent = e.message; } }, 300); };
    ['metal', 'quote_code', 'purity', 'weight_g', 'labor', 'margin_pct', 'price_fixed', 'category'].forEach((n) => f[n].addEventListener('input', price)); $('#opts').addEventListener('input', price); price();
    // 저장
    const collect = () => {
      const b = Object.fromEntries(new FormData(f)); if (id) b.id = id;
      ['featured', 'ready_today', 'bank_only'].forEach((k) => { b[k] = f[k].checked; });
      const ol = getOpts().filter((o) => o.label); b.karat_option = ol.some((o) => o.kind === 'karat' && /18/.test(o.label));
      b.images_json = JSON.stringify(imgs); b.image = imgs[0] || ''; b.detail_images = JSON.stringify(details); b.body_html = ed.html();
      b.stone_json = JSON.stringify(ol.filter((o) => o.kind === 'stone').map((o) => ({ name: o.label, add: Number(o.add_price) || 0 })));
      b.faq_json = JSON.stringify(getFaq().filter((x) => x.q && x.a));
      if (!b.name.trim()) throw new Error('상품명을 넣어 주세요.');
      return b;
    };
    const save = async (view) => {
      const b = collect(); const r = await api('/products', { method: 'POST', body: b });
      const optRows = getOpts().filter((o) => o.label).map((o, i) => ({ ...o, sort: i }));
      if (id || optRows.length) await api(`/products/${r.id}/options`, { method: 'POST', body: { rows: optRows } });
      dirty = false; DIRTY = null; toast('저장했습니다.');
      if (view) { if (b.status === 'draft') toast('비공개 상품이라 상품 페이지가 열리지 않습니다. 공개로 바꾸면 보입니다.', true); else window.open('/products/' + encodeURIComponent(r.slug), '_blank', 'noopener'); }
      if (!id || String(r.id) !== String(id)) location.hash = '#/product/' + r.id; else views.product([String(id)]);
    };
    f.onsubmit = (e) => { e.preventDefault(); busy($('#saveStay'), () => save(false)); };
    $('#saveView').onclick = (e) => busy(e.target, () => save(true));
    f.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); busy($('#saveStay'), () => save(false)); } });
    if (id) {
      $('#delP').onclick = async () => { if (!confirm(`「${p.name}」을 삭제할까요? 되돌릴 수 없습니다.\n(잠시 숨기려면 공개 여부를 비공개로 바꾸세요)`)) return; await api('/products/' + id, { method: 'DELETE' }); DIRTY = null; toast('삭제했습니다.'); location.hash = '#/products'; };
      $('#dupP').onclick = (e) => busy(e.target, async () => { if (dirty && !confirm('저장하지 않은 변경은 복사본에 들어가지 않습니다. 계속할까요?')) return; const r = await api(`/products/${id}/duplicate`, { method: 'POST', body: {} }); DIRTY = null; toast('복사본을 비공개로 만들었습니다.'); location.hash = '#/product/' + r.id; });
      const gp = $('#genPost'); if (gp) gp.onclick = (e) => busy(e.target, async () => { const r = await api(`/products/${id}/generate`, { method: 'POST', body: {} }); toast('블로그 글을 만들었습니다: ' + r.post.title); });
    }
  };
};
