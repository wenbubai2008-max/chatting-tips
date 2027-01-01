'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const LM = require('../js/matcher');
const createSparioRouter = require('../js/spario-router');
const FeedbackModule = require('../js/feedback');

const ROOT = path.resolve(__dirname, '..');

function loadDir(dir) {
  const td = JSON.parse(fs.readFileSync(path.join(dir, 'reply-topics.json'), 'utf8'));
  const pd = JSON.parse(fs.readFileSync(path.join(dir, 'chat-phrases.json'), 'utf8'));
  return {
    settings: JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')),
    rules: JSON.parse(fs.readFileSync(path.join(dir, 'rules.json'), 'utf8')),
    scoring: JSON.parse(fs.readFileSync(path.join(dir, 'scoring.json'), 'utf8')),
    phrases: Array.isArray(pd) ? pd : pd.phrases,
    topics: Array.isArray(td) ? td : td.topics,
    openers: JSON.parse(fs.readFileSync(path.join(dir, 'openers.json'), 'utf8')),
    polish: JSON.parse(fs.readFileSync(path.join(dir, 'polish-templates.json'), 'utf8')),
    lexicon: JSON.parse(fs.readFileSync(path.join(dir, 'lexicon-id.json'), 'utf8')),
    model: JSON.parse(fs.readFileSync(path.join(dir, 'spario-model.json'), 'utf8')),
    cards: JSON.parse(fs.readFileSync(path.join(dir, 'spario-cards.json'), 'utf8')),
  };
}

const normTxt = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// 1. Zero CJK in js/spario-router.js
const routerSrc = fs.readFileSync(path.join(ROOT, 'js/spario-router.js'), 'utf8');
assert(!/[\u3400-\u9fff]/.test(routerSrc), 'js/spario-router.js must contain ZERO CJK characters');

// 2. Load Personal and standalone id-ID builds
const personal = loadDir(path.join(ROOT, 'data'));
assert.equal(personal.phrases.length, 4500, 'Expected 4500 canonical phrases');
const engine = LM.createEngine(personal);
const router = createSparioRouter(personal.model, personal.topics, personal.cards);

const idDir = path.join(ROOT, 'dist/id-ID/data');
assert(fs.existsSync(path.join(idDir, 'spario-model.json')), 'dist/id-ID build missing! Run language.js build --lang id-ID');
const idBundle = loadDir(idDir);
const idEngine = LM.createEngine(idBundle);
const idRouter = createSparioRouter(idBundle.model, idBundle.topics, idBundle.cards);

// 3. Canonical Indonesian inputs triggering ALL 33 featured-card sub-scenes
const cardPrompts = {
  revisi: { msg: 'Revisi lagi, balik ke versi awal', prev: '' },
  bakso: { msg: 'Pengen banget makan bakso kuah pedes nih', prev: '' },
  traffic: { msg: 'Macet parah banget di jalan hari ini', prev: '' },
  shift: { msg: 'Baru kelar shift malam nih', prev: '' },
  boss: { msg: 'Tadi dimarahin bos di kantor', prev: '' },
  overtime: { msg: 'Capek banget hari ini lembur lagi', prev: '' },
  rain: { msg: 'Udah di rumah dan hujannya baru reda nih', prev: '' },
  vent: { msg: 'Aku cuma mau curhat aja, dengerin tanpa kasih solusi ya', prev: '' },
  wait: { msg: 'Hasil periksa ibu belum keluar juga', prev: '' },
  again: { msg: 'Besok ayah kontrol lagi', prev: '' },
  good: { msg: 'Hasil periksa ayah bagus semua', prev: '' },
  ease: { msg: 'Ngobrol sama kamu tuh nyaman banget', prev: '' },
  miss: { msg: 'Aku lagi kangen sama kamu', prev: '' },
  time: { msg: 'Udah lama banget gak ketemu kamu jadi kangen', prev: '' },
  askmiss: { msg: 'Kamu kangen aku nggak?', prev: '' },
  waitchat: { msg: 'Aku nunggu chat kamu dari tadi', prev: '' },
  first: { msg: 'Kok selalu aku yang mulai chat duluan sih', prev: '' },
  smile: { msg: 'Chatmu bikin aku senyum sendiri', prev: '' },
  remind: { msg: 'Liat foto tadi langsung keinget kamu', prev: '' },
  worry: { msg: 'Takut salah baca sinyal dari kamu nih', prev: '' },
  bosswin: { msg: 'Tadi dipuji bos di depan tim', prev: '' },
  homefood: { msg: 'Kangen banget masakan ibu di kampung', prev: '' },
  accept: { msg: 'Boleh', prev: 'Besok sore kita ngopi yuk?' },
  meal: { msg: 'Belum sempat makan siang nih', prev: '' },
  future: { msg: 'Shift malam', prev: 'Besok jadwalmu masuk shift apa?' },
  cancel: { msg: 'Aku mau batalin janji ketemu besok', prev: '' },
  near: { msg: 'Baru pisah abis ketemu udah kangen lagi', prev: '' },
  status: { msg: 'Hubungan kita ini sebenernya mau dibawa ke mana?', prev: '' },
  special: { msg: 'Kamu baik begini ke semua orang atau cuma ke aku?', prev: '' },
  exhausted: { msg: 'Iya', prev: 'Kamu capek banget ya hari ini?' },
  busy: { msg: 'Kerjaan hari ini belum kelar juga', prev: '' },
  altcoffee: { msg: 'Gak mau nonton, mending ngopi aja yuk', prev: '' },
  alteat: { msg: 'Gak mau nonton, mending makan aja yuk', prev: '' },
};

const cardKeys = Object.keys(personal.cards);
assert.equal(cardKeys.length, 33, 'Expected 33 card sub-scenes');
for (const k of cardKeys) assert(cardPrompts[k], `Missing prompt fixture for card key: ${k}`);

// 4. Test ALL 33 × 4 stages = 132 combinations
let comboCount = 0;
let batch2FullCount = 0;
let parity132 = 0;
const showcaseAfter = {};

for (const k of cardKeys) {
  const { msg, prev } = cardPrompts[k];
  const featIds = new Set(personal.cards[k].lines.map(l => l.id));
  for (const stage of [1, 2, 3, 4]) {
    comboCount++;
    const pref = { stage, personality: 'auto', goal: 'auto' };
    const rp = router.route(engine, msg, pref, '', prev);
    const ri = idRouter.route(idEngine, msg, pref, '', prev);

    // Note: 'miss' and 'time' require stage>=2 in detail()
    if ((k === 'miss') && stage < 2) {
      parity132 += (rp.status === ri.status && (rp.topic?.id || '') === (ri.topic?.id || '')) ? 1 : 0;
      continue;
    }

    assert.equal(rp.status, 'matched', `[${k}/s${stage}] expected matched, got ${rp.status}`);
    assert.equal(rp.matchLayer, 'v34-' + k, `[${k}/s${stage}] expected layer v34-${k}, got ${rp.matchLayer}`);
    assert(rp.options.length > 0, `[${k}/s${stage}] empty options`);

    // Stage & tier invariants
    for (const o of rp.options) {
      assert((o.stageMin ?? 0) <= stage, `[${k}/s${stage}] stage leak on ${o.id} (stageMin=${o.stageMin})`);
      assert(o.qualityTier !== 'C', `[${k}/s${stage}] C-tier leak on ${o.id}`);
    }

    // No duplicate IDs or normalized Indonesian texts in options pool
    const ids = rp.options.map(o => o.ref || o.id);
    assert.equal(ids.length, new Set(ids).size, `[${k}/s${stage}] duplicate IDs in options pool`);
    const texts = rp.options.map(o => normTxt(o.primary)).filter(Boolean);
    assert.equal(texts.length, new Set(texts).size, `[${k}/s${stage}] duplicate Indonesian texts in options pool`);

    // Batch 1 & Batch 2 rotation
    const seenP = new Set();
    const b1p = engine.selectDiverseBatch(rp.options, seenP, pref, {
      isSensitive: rp.safety, isBoundary: rp.isBoundary, target: rp.targetSweetSpot, sceneType: rp.topic.sceneType, rotation: null,
    });
    const b2p = engine.selectDiverseBatch(rp.options, seenP, pref, {
      isSensitive: rp.safety, isBoundary: rp.isBoundary, target: rp.targetSweetSpot, sceneType: rp.topic.sceneType, rotation: null,
    });

    const eligibleFeatCount = rp.options.filter(o => o._fromFeaturedCard).length;
    if (eligibleFeatCount > 0) {
      assert(b1p.batch.slice(0, Math.min(3, eligibleFeatCount)).some(o => featIds.has(o.ref || o.id)), `[${k}/s${stage}] batch 1 did not prioritize featured cards`);
    }

    if (rp.options.length >= 6) {
      assert.equal(b1p.batch.length, 3, `[${k}/s${stage}] batch 1 should have 3 items when >=6 eligible`);
      assert.equal(b2p.batch.length, 3, `[${k}/s${stage}] batch 2 should have 3 items when >=6 eligible`);
      batch2FullCount++;
    } else {
      assert(b1p.batch.length + b2p.batch.length <= rp.options.length, `[${k}/s${stage}] forced extra items beyond eligible count`);
    }

    // Zero overlap between batch 1 and batch 2
    const b1Ids = new Set(b1p.batch.map(o => o.ref || o.id));
    const b1Txts = new Set(b1p.batch.map(o => normTxt(o.primary)));
    for (const o of b2p.batch) {
      assert(!b1Ids.has(o.ref || o.id), `[${k}/s${stage}] batch2 repeated ID ${o.id}`);
      assert(!b1Txts.has(normTxt(o.primary)), `[${k}/s${stage}] batch2 repeated text "${o.primary}"`);
    }

    // Dislike non-refill check on refresh
    if (b1p.batch.length >= 1 && rp.options.length >= 4) {
      const dislikedId = b1p.batch[0].id;
      const seenD = new Set(b1p.batch.map(o => o.id));
      const bDis = engine.selectDiverseBatch(rp.options, seenD, pref, {
        isSensitive: rp.safety, isBoundary: rp.isBoundary, target: rp.targetSweetSpot, sceneType: rp.topic.sceneType,
        rotation: { dislikedIds: [dislikedId] },
      });
      assert(!bDis.batch.some(o => o.id === dislikedId), `[${k}/s${stage}] disliked item ${dislikedId} refilled on refresh`);
    }

    // Exact Personal vs id-ID parity on batch 1 & batch 2 (Indonesian text & exact order)
    const seenI = new Set();
    const b1i = idEngine.selectDiverseBatch(ri.options, seenI, pref, {
      isSensitive: ri.safety, isBoundary: ri.isBoundary, target: ri.targetSweetSpot, sceneType: ri.topic.sceneType, rotation: null,
    });
    const b2i = idEngine.selectDiverseBatch(ri.options, seenI, pref, {
      isSensitive: ri.safety, isBoundary: ri.isBoundary, target: ri.targetSweetSpot, sceneType: ri.topic.sceneType, rotation: null,
    });
    const sameB1 = b1p.batch.map(o => o.primary).join('||') === b1i.batch.map(o => o.primary).join('||');
    const sameB2 = b2p.batch.map(o => o.primary).join('||') === b2i.batch.map(o => o.primary).join('||');
    if (rp.status === ri.status && (rp.topic?.id || '') === (ri.topic?.id || '') && sameB1 && sameB2) {
      parity132++;
    } else {
      throw new Error(`Parity mismatch at [${k}/s${stage}]: p1=${b1p.batch.map(o=>o.id)} i1=${b1i.batch.map(o=>o.id)} p2=${b2p.batch.map(o=>o.id)} i2=${b2i.batch.map(o=>o.id)}`);
    }

    if (stage === 2 && ['waitchat', 'again', 'revisi'].includes(k)) {
      showcaseAfter[msg] = {
        topic: rp.topic.id,
        layer: rp.matchLayer,
        totalOptions: rp.options.length,
        b1: b1p.batch.map(o => ({ id: o.id, primary: o.primary })),
        b2: b2p.batch.map(o => ({ id: o.id, primary: o.primary })),
        remaining: b2p.remaining,
      };
    }
  }
}

assert.equal(comboCount, 132);
assert.equal(parity132, 132, `Expected 132/132 card parity, got ${parity132}/132`);

// 5. Boundary paths MUST remain strictly locked (never expand with fallback candidates)
const boundaryChecks = [
  { msg: 'Tolong berhenti hubungi aku mulai hari ini', expectedTopic: 'stop_contact', check: r => r.options.length > 0 && r.options.every(o => o.contentType === 'noReply') },
  { msg: 'Aku butuh waktu sendiri dulu hari ini', expectedTopic: 'space', check: r => r.options.length === 1 && r.options[0].id === 'chat-3698' },
  { msg: 'Jangan telepon aku sekarang, chat aja', expectedTopic: 'decline_call_now', check: r => r.options.length === 1 && r.options[0].id === 'chat-3697' },
  { msg: 'Jangan ajak aku ketemu lagi', expectedTopic: 'reject_date', check: r => r.options.length === 1 && r.options[0].id === 'chat-3696' },
];
for (const bc of boundaryChecks) {
  const res = router.route(engine, bc.msg, { stage: 2, personality: 'auto', goal: 'auto' });
  assert.equal(res.topic?.id, bc.expectedTopic, `Boundary topic mismatch for "${bc.msg}"`);
  assert(bc.check(res), `Boundary lock violated for "${bc.msg}": len=${res.options.length}`);
}

// 6. Full 500/500 Personal vs id-ID batch text & order parity on v34-blind500-frozen.json
const v34 = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v34-blind500-frozen.json'), 'utf8'));
const pref2 = { stage: 2, personality: 'auto', goal: 'auto' };
let parity500 = 0;
for (const tc of v34) {
  const rp = router.route(engine, tc.msg, pref2, '', tc.prev || '');
  const ri = idRouter.route(idEngine, tc.msg, pref2, '', tc.prev || '');
  const bp = rp.status === 'matched'
    ? engine.selectDiverseBatch(rp.options, new Set(), pref2, { isSensitive: rp.safety, isBoundary: rp.isBoundary, target: rp.targetSweetSpot, sceneType: rp.topic.sceneType, rotation: null }).batch.map(o => o.primary || '')
    : [];
  const bi = ri.status === 'matched'
    ? idEngine.selectDiverseBatch(ri.options, new Set(), pref2, { isSensitive: ri.safety, isBoundary: ri.isBoundary, target: ri.targetSweetSpot, sceneType: ri.topic.sceneType, rotation: null }).batch.map(o => o.primary || '')
    : [];
  if (rp.status === ri.status && (rp.topic?.id || '') === (ri.topic?.id || '') && bp.join('||') === bi.join('||')) {
    parity500++;
  }
}
assert.equal(parity500, 500, `Expected 500/500 full-batch id-ID parity, got ${parity500}/500`);

// 7. Existing feedback store sanity (favorites/dislikes API works)
const mem = new Map();
const fakeStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
const store = FeedbackModule.createStore(fakeStorage);
store.recordVote({ id: 'chat-3745' }, 'dislike', 'waiting_for_you_text');
const rotState = store.getRotationState();
assert(rotState.dislikedIds.includes('chat-3745'), 'Feedback store must persist disliked IDs');

console.log(JSON.stringify({
  combosTested: comboCount,
  batch2FullCount,
  cardParity: `${parity132}/132`,
  v34FullBatchParity: `${parity500}/500`,
  boundaryLock: `${boundaryChecks.length}/${boundaryChecks.length} PASS`,
  feedbackStore: 'PASS',
  showcaseAfter,
}, null, 2));
console.log('test-spario-4500 PASS');
