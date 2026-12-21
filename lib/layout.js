'use strict';
const mode = require('./mode');
// 공통 레이아웃 — SEO/AEO/GEO 필수 요소를 모든 페이지에 강제:
// 고유 title/description · self canonical · OG/Twitter · 원시 HTML JSON-LD(Organization/LocalBusiness·WebSite·Breadcrumb) · 시맨틱 nav/main/footer
const settings = require('./settings');
const { esc, attr } = require('./util');

// 상담 버튼 아이콘(SVG, 이모지 대신)
const IC = {
  chat: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 3C6.5 3 2 6.6 2 11c0 2.8 1.8 5.3 4.6 6.7L5.6 21l4.1-2.4c.7.2 1.5.3 2.3.3 5.5 0 10-3.6 10-8s-4.5-8-10-8z"/></svg>',
  phone: '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z"/></svg>',
  cal: '<svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M8 2.5v3M16 2.5v3M3.5 9.5h17M5 4h14a1.5 1.5 0 0 1 1.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19V5.5A1.5 1.5 0 0 1 5 4z"/></svg>',
  cart: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M4.5 7.5h15l-1.2 11.2a1.5 1.5 0 0 1-1.5 1.3H7.2a1.5 1.5 0 0 1-1.5-1.3L4.5 7.5zM9 7.5V6a3 3 0 0 1 6 0v1.5"/></svg>',
  user: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c1.4-3.3 4.2-5 7.5-5s6.1 1.7 7.5 5"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4"/></svg>',
  up: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M6 15l6-6 6 6"/></svg>',
};

let ASSET_STAMP = String(Date.now()).slice(-6);
function setStamp(s) { ASSET_STAMP = s; }

const NAV = [
  { label: '오늘의 금시세', href: '/price', children: [
    { label: '금·은·백금 시세표', href: '/price' }, { label: '금시세(순금·18K·14K)', href: '/price/gold' }, { label: '은시세', href: '/price/silver' }, { label: '백금시세', href: '/price/platinum' }, { label: '매입가 계산기', href: '/calculator' }] },
  { label: '제품', href: '/products', children: [
    { label: '오늘출발', href: '/products?category=today' }, { label: 'BEST', href: '/products?category=best' }, { label: '골드바', href: '/products?category=goldbar' }, { label: '실버바', href: '/products?category=silverbar' }, { label: '순금 여성', href: '/products?category=women' }, { label: '순금 남성', href: '/products?category=men' }, { label: '순금 아기', href: '/products?category=baby' }, { label: '순금 기념품', href: '/products?category=gift' }, { label: '주얼리(14K·18K)', href: '/products?category=jewelry' }] },
  { label: '금 정보', href: '/blog', children: [
    { label: '전체 글', href: '/blog' }, { label: '금시세 리포트', href: '/blog?type=report' }, { label: '금 거래 가이드', href: '/blog?type=guide' }, { label: '금 시장 동향', href: '/blog?type=trend' }, { label: '제품 소개', href: '/blog?type=product' }, { label: '자주 묻는 질문', href: '/faq' }] },
  { label: '문강금은', href: '/about', children: [
    { label: '매장 소개', href: '/about' }, { label: '찾아오시는 길', href: '/about/location' }, { label: '고객 후기', href: '/reviews' }, { label: '유튜브·쇼츠', href: '/videos' }, { label: '공지사항', href: '/notice' }] },
];

function orgLd() {
  const s = settings.all(); const site = settings.siteUrl();
  const sameAs = [s.instagram, s.youtube, s.threads, s.naver_blog, s.naver_place, s.inblog_url, s.daangn, s.kakao_channel].filter(Boolean);
  const o = {
    '@context': 'https://schema.org', '@type': ['LocalBusiness', 'JewelryStore', 'Organization'], '@id': site + '/#org',
    name: s.site_name, legalName: s.legal_name, alternateName: [s.en_name, 'MUNKANG GOLD EXCHANGE', '문강금거래소', 'munkanggold', '문강금은 종로3가', '종로 금거래소 문강금은', '종로3가 금거래소', '종로 금은방 문강금은', '종로3가 금은방', '종로 금방'],
    url: site + '/', logo: site + '/img/logo-gold.png', image: site + '/img/og.png',
    description: `${s.site_name}은 서울 종로3가(종로3가역 1호선 2번 출구 앞)에서 금·은·백금을 매입하고 골드바·실버바·돌반지·순금 주얼리를 판매하는 금은방입니다. 매일 갱신되는 순금·18K·14K·은 시세를 공개하고, 감정 후 현장에서 현금으로 지급합니다.`,
    telephone: '+82-' + s.phone.replace(/^0/, ''),
    keywords: s.keywords,
    address: { '@type': 'PostalAddress', streetAddress: [s.address_detail, '종로3가'].filter(Boolean).join(' '), addressLocality: '종로구', addressRegion: '서울특별시', addressCountry: 'KR' },
    openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], opens: s.hours_open, closes: s.hours_close }],
    areaServed: ['서울', '종로구', '대한민국'], priceRange: '₩₩', currenciesAccepted: 'KRW', paymentAccepted: '현금',
    knowsAbout: ['금시세', '종로 금매입', '종로3가 금매입', '은 매입', '종로 골드바', '실버바', '종로 돌반지', '순금', '18K', '14K', '백금', '금 감정', '종로 금은방', '종로 귀금속', '종로 주얼리', '종로 금반지', '종로 금팔찌', '종로 금목걸이'],
    hasOfferCatalog: { '@type': 'OfferCatalog', name: '금·은 매입·판매 서비스', itemListElement: ['금·은 매입', '골드바·실버바 판매', '주얼리·돌반지 판매', '정밀 감정', '주얼리 리세팅', '금 투자 상담'].map(n => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: n } })) },
    sameAs, contactPoint: [{ '@type': 'ContactPoint', telephone: '+82-' + s.phone.replace(/^0/, ''), contactType: 'customer service', areaServed: 'KR', availableLanguage: 'ko' }, { '@type': 'ContactPoint', telephone: '+82-' + s.phone2.replace(/^0/, ''), contactType: 'sales', areaServed: 'KR', availableLanguage: 'ko' }],
    hasMap: s.naver_place || undefined,
  };
  if (s.email) o.email = s.email; if (s.ceo) o.founder = { '@type': 'Person', name: s.ceo }; if (s.biz_no) o.vatID = s.biz_no; if (s.founded) o.foundingDate = s.founded;
  return o;
}
function websiteLd() {
  const s = settings.all(); const site = settings.siteUrl();
  return { '@context': 'https://schema.org', '@type': 'WebSite', '@id': site + '/#website', url: site + '/', name: s.site_name, inLanguage: 'ko-KR', publisher: { '@id': site + '/#org' },
    potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: site + '/products?q={search_term_string}' }, 'query-input': 'required name=search_term_string' } };
}
function breadcrumbLd(items) {
  const site = settings.siteUrl();
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ name: '홈', href: '/' }, ...items].map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: site + it.href })) };
}
function faqLd(faqs) { return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }; }

const SUB_TYPES = [['necklace', '목걸이'], ['earring', '귀걸이'], ['bracelet', '팔찌'], ['ring', '반지']];
const SHOP_CATS = [
  { k: 'today', label: '오늘출발' }, { k: 'best', label: 'BEST' }, { k: 'goldbar', label: '골드바' }, { k: 'silverbar', label: '실버바' },
  { k: 'women', label: '순금 여성' }, { k: 'men', label: '순금 남성' }, { k: 'baby', label: '순금 아기' }, { k: 'gift', label: '순금 기념품' }, { k: 'jewelry', label: '주얼리(14K·18K)' },
];
function searchForm(id = 'siteSearch') {
  return `<form class="hsearch" id="${id}" role="search" action="/products" method="get"><input type="search" name="q" placeholder="찾으시는 제품을 검색하세요" aria-label="제품 검색" maxlength="40"><button type="submit" aria-label="검색">${IC.search}</button></form>`;
}
function catBar(current) {
  const cur = String(current || '');
  if (mode.jewelryOnly()) {
    const jl = mode.JEWELRY_CATS.map(c => `<span class="cb-item"><a class="cb-link${cur.includes(c.href.replace('/products?', '')) ? ' active' : ''}" href="${c.href}">${c.label}</a></span>`).join('');
    return `<div class="catbar"><div class="wrap cb-inner">
    <div class="cb-all"><button type="button" class="cb-all-btn" id="catAll" aria-expanded="false"><span class="cb-bars" aria-hidden="true"></span>전체 카테고리</button>
      <div class="cb-panel" id="catPanel" hidden>${mode.JEWELRY_CATS.map(c => `<a href="${c.href}">${c.label}</a>`).join('')}<a href="/products">전체 상품</a></div></div>
    <nav class="cb-links" aria-label="상품 카테고리">${jl}</nav>
    <div class="cb-right">${mode.isJewelry() ? '<a href="/cs">고객센터</a>' : '<a href="/price">오늘의 금시세</a><a href="/blog">금 정보</a>'}<a href="/about">문강금은</a></div>
  </div></div>`;
  }
  const cats = SHOP_CATS.filter(c => (mode.ALL_CATS.includes(c.k) ? mode.isVisibleCat(c.k) : true));
  const links = cats.map(c => {
    const sub = ['women', 'men', 'jewelry'].includes(c.k)
      ? `<div class="cb-sub">${SUB_TYPES.map(([t, label]) => `<a href="/products?category=${c.k}&t=${t}">${label}</a>`).join('')}</div>` : '';
    return `<span class="cb-item"><a class="cb-link${cur.includes('category=' + c.k) ? ' active' : ''}" href="/products?category=${c.k}">${c.label}</a>${sub}</span>`;
  }).join('');
  return `<div class="catbar"><div class="wrap cb-inner">
    <div class="cb-all"><button type="button" class="cb-all-btn" id="catAll" aria-expanded="false"><span class="cb-bars" aria-hidden="true"></span>전체 카테고리</button>
      <div class="cb-panel" id="catPanel" hidden>${cats.map(c => `<a href="/products?category=${c.k}">${c.label}</a>`).join('')}<a href="/products">전체 제품</a></div></div>
    <nav class="cb-links" aria-label="제품 카테고리">${links}</nav>
    <div class="cb-right"><a href="/price">오늘의 금시세</a><a href="/blog">금 정보</a><a href="/about">문강금은</a></div>
  </div></div>`;
}

function navHtml(current) {
  const cur = String(current || '').split('?')[0];
  return `<nav class="nav" aria-label="주 메뉴"><ul class="nav-list">${NAV.map(n => {
    const active = cur === n.href || n.children.some(c => cur === c.href.split('?')[0].split('#')[0]) || (n.href !== '/' && cur.startsWith(n.href + '/'));
    return `<li class="nav-item${active ? ' active' : ''}"><a href="${n.href}">${n.label}</a><ul class="sub">${n.children.map(c => `<li><a href="${c.href}">${c.label}</a></li>`).join('')}</ul></li>`;
  }).join('')}</ul></nav>`;
}

function page({ title, description, path, jsonld = [], body, breadcrumbs = [], ogImage, noindex = false, bodyClass = '', extraHead = '', dateModified, quoteBar = '', me = null, cartCount = 0 }) {
  const s = settings.all(); const site = settings.siteUrl();
  // 제목 속 " — " 는 본문 H1에서 부제로 분리(대시 나열 문장 방지)
  body = String(body).replace(/<h1>([^<]+?) — ([^<]+?)<\/h1>/g, '<h1>$1<span class="h1-sub">$2</span></h1>');
  const url = site + (path === '/' ? '/' : path.replace(/\/$/, ''));
  const fullTitle = title.includes(s.site_name) ? title : `${title} | ${s.site_name}`;
  const ld = [orgLd(), websiteLd(), ...(breadcrumbs.length ? [breadcrumbLd(breadcrumbs)] : []), ...jsonld];
  const og = ogImage || `${site}/img/og.png?v=${ASSET_STAMP}`;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${attr(description)}">
<meta name="keywords" content="${attr(s.keywords)}">
<link rel="canonical" href="${attr(url)}">
${noindex ? '<meta name="robots" content="noindex,follow">' : '<meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large,max-video-preview:-1">'}
<meta property="og:type" content="website"><meta property="og:site_name" content="${attr(s.site_name)}"><meta property="og:locale" content="ko_KR">
<meta property="og:title" content="${attr(fullTitle)}"><meta property="og:description" content="${attr(description)}"><meta property="og:url" content="${attr(url)}"><meta property="og:image" content="${attr(og)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:type" content="image/png"><meta property="og:image:alt" content="${attr(s.site_name)} 종로3가 금·은 매입·판매">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${attr(fullTitle)}"><meta name="twitter:description" content="${attr(description)}"><meta name="twitter:image" content="${attr(og)}">
${dateModified ? `<meta property="article:modified_time" content="${attr(dateModified)}">` : ''}
${[...new Set(`${s.naver_verification || ''} ${settings.DEFAULTS.naver_verification}`.split(/[\s,]+/).filter(Boolean))].map((v) => `<meta name="naver-site-verification" content="${attr(v)}">`).join('')}
${s.google_verification ? `<meta name="google-site-verification" content="${attr(s.google_verification)}">` : ''}
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/png" sizes="32x32" href="/img/icon-32.png"><link rel="apple-touch-icon" href="/img/icon-180.png"><link rel="manifest" href="/site.webmanifest">
<link rel="alternate" type="application/rss+xml" title="${attr(s.site_name)} 금시세 리포트·가이드" href="${site}/rss.xml">
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-kr@5.0.13/index.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-kr@5.0.13/700.css">
<link rel="stylesheet" href="/css/site.css?v=${ASSET_STAMP}">
<style>:root{--hero-img:url("/img/hero.jpg?v=${ASSET_STAMP}");--hero-img-m:url("/img/hero-mobile.jpg?v=${ASSET_STAMP}")}</style>
${ld.map(o => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n')}
${s.gtm_id ? `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${attr(s.gtm_id)}');</script>` : ''}
${s.ga_id ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${attr(s.ga_id)}"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${attr(s.ga_id)}');</script>` : ''}
${s.naver_analytics_id ? `<script type="text/javascript" src="//wcs.naver.net/wcslog.js"></script><script>if(!window.wcs_add)window.wcs_add={};wcs_add.wa='${attr(s.naver_analytics_id)}';if(window.wcs){wcs_do();}</script>` : ''}
${extraHead}
</head>
<body class="${attr(bodyClass)}">${s.gtm_id ? `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${attr(s.gtm_id)}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>` : ''}
<a class="skip" href="#main">본문 바로가기</a>
<header class="header" id="header">
  <div class="topbar"><div class="wrap"><span class="tb-long">종로3가역 1호선 2번 출구 앞 · ${esc(s.hours)}</span><span class="tb-short">종로3가역 1호선 2번 출구 · ${esc(s.hours_open)}–${esc(s.hours_close)}</span><span class="tb-right">${me ? `<a href="/mypage">마이페이지</a><a href="/logout">로그아웃</a>` : `<a href="/login">로그인</a><a href="/signup">회원가입</a>`}<a href="/cs">고객센터</a></span></div></div>
  <div class="wrap header-inner">
    <a class="logo" href="/" aria-label="${attr(s.site_name)} 홈"><img src="/img/logo-gold.png" alt="${attr(s.site_name)} 로고" width="170" height="64"></a>
    ${searchForm()}
    <div class="header-cta"><a class="hic" href="/cart" aria-label="장바구니">${IC.cart}<span class="hic-n"${cartCount ? '' : ' hidden'}>${cartCount}</span></a><a class="hic" href="${me ? '/mypage' : '/login'}" aria-label="${me ? '마이페이지' : '로그인'}">${IC.user}</a></div>
    <button class="burger" id="burger" aria-label="메뉴 열기" aria-expanded="false"><span></span><span></span><span></span></button>
  </div>
  ${catBar(path)}
  <div class="mobile-nav" id="mobileNav">
    <div class="mn-top">${me ? `<a href="/mypage">${esc(me.name)}님</a><a href="/logout">로그아웃</a>` : `<a href="/login">로그인</a><a href="/signup">회원가입</a>`}<a href="/cart">장바구니${cartCount ? ` (${cartCount})` : ''}</a></div>
    ${searchForm('mobileSearch')}
    <div class="mn-cats">${mode.jewelryOnly() ? mode.JEWELRY_CATS.map(c => `<a href="${c.href}">${c.label}</a>`).join('') : SHOP_CATS.filter(c => (mode.ALL_CATS.includes(c.k) ? mode.isVisibleCat(c.k) : true)).map(c => `<a href="/products?category=${c.k}">${c.label}</a>`).join('')}</div>
    ${(mode.isJewelry() ? NAV.filter(n => n.href === '/about') : NAV).map(n => `<details><summary>${n.label}</summary><ul>${n.children.filter(c => !mode.hrefHidden(c.href)).map(c => `<li><a href="${c.href}">${c.label}</a></li>`).join('')}</ul></details>`).join('')}
    <div class="mn-foot"><a href="/mypage">마이페이지</a><a href="/order-lookup">주문조회</a><a href="/cs">Q&A</a></div>
  </div>
</header>
${quoteBar}
${breadcrumbs.length ? `<div class="wrap"><ol class="crumbs" aria-label="현재 위치"><li><a href="/">홈</a></li>${breadcrumbs.map((b, i) => i === breadcrumbs.length - 1 ? `<li aria-current="page">${esc(b.name)}</li>` : `<li><a href="${attr(b.href)}">${esc(b.name)}</a></li>`).join('')}</ol></div>` : ''}
<main id="main">
${body}
</main>
<footer class="footer">
  <div class="wrap footer-grid">
    <div class="f-brand"><img src="/img/logo-gold.png" alt="" width="150" height="56" loading="lazy"><p>${esc(s.legal_name)}<br>${mode.isJewelry() ? '종로3가 14K·18K 주얼리 · 호수·길이 맞춤 제작' : esc(s.slogan)}</p><p class="f-social"><a href="${attr(s.instagram)}" target="_blank" rel="noopener">Instagram</a><a href="${attr(s.youtube)}" target="_blank" rel="noopener">YouTube</a><a href="${attr(s.naver_place)}" target="_blank" rel="noopener">네이버 플레이스</a>${s.naver_blog ? `<a href="${attr(s.naver_blog)}" target="_blank" rel="noopener">네이버 블로그</a>` : ''}<a href="${attr(s.threads)}" target="_blank" rel="noopener">Threads</a>${s.inblog_url ? `<a href="${attr(s.inblog_url)}" target="_blank" rel="noopener">블로그</a>` : ''}</p>
${mode.isJewelry() ? '' : `<p class="f-kw">${s.keywords.split(',').filter(k => mode.kwAllowed(k)).map(k => `<a href="/search/${encodeURIComponent(k.trim())}">${esc(k.trim())}</a>`).join(' · ')}</p>`}</div>
    <div><h3>CS CENTER</h3><p class="f-cs"><b>${esc(s.phone)}</b><br>${esc(s.hours_open)}–${esc(s.hours_close)} (연중무휴)<br>카카오톡 상담은 24시간 접수</p>
      <ul><li><a href="/cs">공지사항 · 1:1 문의</a></li><li><a href="/order-lookup">주문조회</a></li><li><a href="/faq">자주 묻는 질문</a></li><li><a href="/reviews">고객 후기</a></li></ul></div>
    <div><h3>BANK INFO</h3><p class="f-bank">${esc(s.bank_info || '입금 계좌는 주문 후 안내드립니다.')}</p>
      <ul>${mode.jewelryOnly() ? mode.JEWELRY_CATS.slice(2, 6).map(c => `<li><a href="${c.href}">${c.label}</a></li>`).join('') : SHOP_CATS.filter(c => mode.ALL_CATS.includes(c.k) && mode.isVisibleCat(c.k)).slice(0, 3).map(c => `<li><a href="/products?category=${c.k}">${c.label}</a></li>`).join('') + '<li><a href="/price">오늘의 금시세</a></li>'}</ul></div>
    <div><h3>사업자 정보</h3><address><strong>상호 ${esc(s.legal_name)}</strong>${s.ceo ? `<br>대표자 ${esc(s.ceo)}` : ''}${s.biz_no ? `<br>사업자등록번호 ${esc(s.biz_no)} <a href="https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${attr(String(s.biz_no).replace(/[^0-9]/g, ''))}" target="_blank" rel="noopener">[사업자정보확인]</a>` : ''}${s.mail_order_no ? `<br>통신판매업신고 ${esc(s.mail_order_no)}` : ''}<br>${esc(s.address)}${s.address_detail ? ' ' + esc(s.address_detail) : ''}<br>전화 <a href="tel:${attr(s.phone)}">${esc(s.phone)}</a>${s.phone2 ? ` · <a href="tel:${attr(s.phone2)}">${esc(s.phone2)}</a>` : ''}<br>${esc(s.hours)}${s.email ? `<br>이메일 <a href="mailto:${attr(s.email)}">${esc(s.email)}</a>` : ''}${s.privacy_officer ? `<br>개인정보보호책임자 ${esc(s.privacy_officer)}` : ''}</address></div>
  </div>
  <div class="wrap footer-bottom"><span>© ${new Date().getFullYear()} ${esc(s.legal_name)}. All rights reserved.</span><span><a href="/terms">이용약관</a> · <a href="/privacy"><b>개인정보처리방침</b></a> · <a href="/policy">교환·환불·배송 안내</a> · <a href="/sitemap.xml">사이트맵</a></span></div>
</footer>
<aside class="side-cta" aria-label="바로가기">
  <a class="sc-btn sc-open" href="${attr(s.kakao_channel)}" target="_blank" rel="noopener"><span class="sc-ic">${IC.chat}</span><span class="sc-t"><b>카카오톡 상담</b><small>문의·재고 확인</small></span></a>
  <a class="sc-btn sc-cart" href="/cart"><span class="sc-ic">${IC.cart}</span><span class="sc-t"><b>장바구니</b><small>${cartCount}개 담김</small></span></a>
  <button class="fc-top" id="toTop" aria-label="맨 위로">${IC.up}</button>
</aside>
<script src="/js/site.js?v=${ASSET_STAMP}" defer></script>
${require('./order-source').SRC_JS}</body>
</html>`;
}

module.exports = { page, orgLd, websiteLd, breadcrumbLd, faqLd, NAV, setStamp };
