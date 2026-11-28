'use strict';
// 씨드페이먼츠 결제 API — /api/pay/*  (server.js 에서 body parser 보다 먼저 연결: 결제 결과는 euc-kr 로 올 수도 있어 직접 읽는다)
const express = require('express');
const seed = require('../lib/seedpay');

const router = express.Router();
const raw = express.raw({ type: () => true, limit: '64kb' });
const noStore = (res) => res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });

// 주문서가 쓰는 결제 상태(켜짐·결제 수단)
router.get('/config', (req, res) => { noStore(res); res.json({ ready: seed.keySet(), enabled: seed.enabled(), methods: seed.keySet() ? seed.METHODS : {} }); });

// 결제창 값(주문은 /api/shop/checkout 이 서버 금액으로 저장한 뒤)
router.post('/ready', express.json({ limit: '8kb' }), async (req, res) => {
  noStore(res);
  try { res.json(await seed.ready(req, { orderNo: req.body && req.body.order_no, test: !!(req.body && req.body.test) })); }
  catch (e) { res.status(e.status || 500).json({ error: e instanceof seed.PayError ? e.message : '결제를 준비하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' }); if (!(e instanceof seed.PayError)) console.error('[pay] ready', e); }
});

// 결제창 인증 결과 → 승인 → 303
router.post('/return', raw, async (req, res) => {
  noStore(res);
  try {
    const data = seed.parseForm(Buffer.isBuffer(req.body) ? req.body : Buffer.from(''));
    const to = await seed.approve(data);
    res.redirect(303, to || '/pay/fail');
  } catch (e) { console.error('[pay] return', e); res.redirect(303, '/pay/fail?message=' + encodeURIComponent('결제 확인 중 오류가 발생했습니다. 고객센터로 문의해 주세요.')); }
});
// 휴대폰 결제창이 GET 으로 돌려보내는 경우 대비
router.get('/return', (req, res) => res.redirect(303, '/pay/fail?message=' + encodeURIComponent('결제가 완료되지 않았습니다.')));

// 결제창을 닫거나 실패: 결제 전(거래번호 없는) 주문만 취소로 정리 — 쿠폰·적립금 되돌림
router.post('/abandon', express.json({ limit: '4kb' }), (req, res) => {
  noStore(res);
  const o = require('../lib/cart').findOrder(req.body && req.body.order_no);
  if (o && o.status === 'pending' && seed.isPgMethod(o.pay_method) && !seed.pgInfo(o).tid && Date.now() / 1000 - o.created_at < 3 * 3600) require('../lib/cart').cancelUnpaid(o, '결제창 닫음');
  res.json({ ok: true });
});

// 결제통보(Webhook) — 씨드 서버 IP 만
router.post('/noti', raw, async (req, res) => {
  const ip = String(req.headers['cf-connecting-ip'] || req.ip || '').replace(/^::ffff:/, '');
  let d = null; try { d = JSON.parse((Buffer.isBuffer(req.body) ? req.body : Buffer.from('')).toString('utf8')); } catch (_) { d = null; }
  try { const code = await seed.noti(ip, d); res.status(code).type('text/plain').send(code === 200 ? 'OK' : 'FAIL'); }
  catch (e) { console.error('[pay] noti', e); res.status(500).type('text/plain').send('FAIL'); }
});

// 공개 상태 점검(비밀값 없음): 키 설정 여부·연결 판정 — 배포 뒤 확인용
router.get('/health', async (req, res) => {
  noStore(res);
  const s = seed.status();
  let p = null; try { p = await seed.probe(req.query.force === '1'); } catch (e) { p = { verdict: 'error', error: e.message }; }
  res.json({ keySet: s.keySet, mid: s.mid, test: s.test, enabled: s.enabled, relay: { on: s.relay.on, keyHash: s.relay.keyHash } /* 해시만: 중계 함수 비밀값 RELAY_KEY_SHA256 */, verdict: p.verdict, via: p.via, direct: p.direct && p.direct.status, relayOk: p.relay && p.relay.ok });
});

module.exports = { router };
