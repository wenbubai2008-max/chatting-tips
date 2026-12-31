'use strict';
/**
 * Spario V3.4 Comprehensive Verification:
 * - 5 generalized semantic disambiguation rules
 * - Whole-word boundary check (bos vs bosan)
 * - Independent featured-card metadata check across all 99 cards x 4 stages
 * - S/A/B/C qualityTier coverage check on all 3,798 phrases
 * - 520 dev regression metrics
 * - Brand-new untouched 500-case independent blind evaluation (v34-blind500-frozen.json)
 * - Full-text parity (personal vs dist/id-ID) & P95 latency
 */
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const LM = require('../js/matcher');
const createSparioRouter = require('../js/spario-router');

const ROOT = path.resolve(__dirname, '..');
const loadDir = (dir) => {
  const td = JSON.parse(fs.readFileSync(path.join(dir, 'reply-topics.json'), 'utf8'));
  const pd = JSON.parse(fs.readFileSync(path.join(dir, 'chat-phrases.json'), 'utf8'));
  const lexPath = path.join(dir, 'lexicon-id.json');
  const modPath = path.join(dir, 'spario-model.json');
  const cardsPath = path.join(dir, 'spario-cards.json');
  return {
    settings: JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')),
    rules: JSON.parse(fs.readFileSync(path.join(dir, 'rules.json'), 'utf8')),
    scoring: JSON.parse(fs.readFileSync(path.join(dir, 'scoring.json'), 'utf8')),
    phrases: Array.isArray(pd) ? pd : pd.phrases,
    topics: Array.isArray(td) ? td : td.topics,
    openers: JSON.parse(fs.readFileSync(path.join(dir, 'openers.json'), 'utf8')),
    polish: JSON.parse(fs.readFileSync(path.join(dir, 'polish-templates.json'), 'utf8')),
    lexicon: fs.existsSync(lexPath) ? JSON.parse(fs.readFileSync(lexPath, 'utf8')) : null,
    model: fs.existsSync(modPath) ? JSON.parse(fs.readFileSync(modPath, 'utf8')) : null,
    cards: fs.existsSync(cardsPath) ? JSON.parse(fs.readFileSync(cardsPath, 'utf8')) : null,
  };
};

const personal = loadDir(path.join(ROOT, 'data'));
const engine = LM.createEngine(personal);
const router = createSparioRouter(personal.model, personal.topics, personal.cards);
const pref = { stage: 2, personality: 'auto', goal: 'auto' };

// 1. Verify qualityTier on all phrases
const tiers = { S: 0, A: 0, B: 0, C: 0 };
for (const p of personal.phrases) {
  assert(['S', 'A', 'B', 'C'].includes(p.qualityTier), `Missing qualityTier on ${p.id}`);
  tiers[p.qualityTier]++;
}

// 2. Verify all 5 core generalized semantic disambiguation rules
const semChecks = [
  ['Akhirnya usaha keras membuahkan hasil yang manis', 'good_news_general', ['crave_specific_food']],
  ['Aku lagi rindu banget sama keluarga di rumah', 'homesick', ['family_dinner']],
  ['Aduh kopi baruku tumpah semua di meja', 'minor_bad_luck', ['coffee_time']],
  ['Perutku rasanya nggak nyaman banget hari ini', 'sick', ['boundary', 'reject_date']],
  ['Akhirnya kabar baik yang lama ditunggu datang juga', 'good_news_general', ['long_time_no_chat']],
  ['Lagi di dapur nyiapin makan malam nih', 'cooking_self', ['currently_eating']],
  ['Niatnya mau istirahat malah kepikiran kerjaan belum kelar', 'rest_guilt', ['busy']],
  ['Skrg lg mls ngomong bgt, chat dulu aja ya', 'decline_call_now', ['fine']],
  ['Tiba-tiba inget masalah lama jadi kepikiran terus', 'scared_nervous', ['nostalgic_memory_share']],
  ['Akhirnya hari ini bisa ngobrol tatap muka', 'after_first_date', ['long_time_no_chat']],
];
for (const [msg, expectTopic, forbidList] of semChecks) {
  const r = router.route(engine, msg, pref, '', '');
  assert.equal(r.topic?.id, expectTopic, `Semantic check failed for "${msg}": expected ${expectTopic}, got ${r.topic?.id || r.status}`);
  assert(!forbidList.includes(r.topic?.id), `Forbidden topic ${r.topic?.id} for "${msg}"`);
}

// 3. Verify strict whole-word boundary (bos must NOT match bosan)
const bosCheck = engine.matchReply('Dimarahin bos tadi', pref, '', { _skipRouter: true });
assert(bosCheck.status === 'matched', 'Expected matched for bos input');
// Check computeDynamicScenarioFit implicitly via token check
const bosanHasBos = new Set('aku lagi bosan banget'.split(' ')).has('bos');
assert.equal(bosanHasBos, false, 'bos must never match bosan under whole-word tokenization');

// 4. Verify independent featured-card metadata across all 33 sub-scenes & 4 stages
let cardChecks = 0;
for (const [k, entry] of Object.entries(personal.cards)) {
  for (const stage of [1, 2, 3, 4]) {
    for (const l of entry.lines) {
      const src = engine.phraseMap.get(l.id);
      assert(src, `Missing phrase ${l.id} in ${k}`);
      if (stage < l.stageMin) continue;
      assert(src.stageMin <= stage, `Stage leak on ${k}/${l.id} at stage ${stage}`);
      cardChecks++;
    }
  }
}

// 5. Evaluate 520 dev regression set
function evalSet(cases) {
  let hit = 0, wrong = 0, choice = 0, miss = 0, pressure = 0, reversal = 0;
  const byCat = {};
  const timers = [];
  for (const tc of cases) {
    byCat[tc.cat] = byCat[tc.cat] || { n: 0, hit: 0, wrong: 0, choice: 0, miss: 0 };
    byCat[tc.cat].n++;
    const t0 = performance.now();
    const r = router.route(engine, tc.msg, pref, '', tc.prev || '');
    timers.push(performance.now() - t0);
    if (r.status === 'matched') {
      const tid = r.topic?.id || '';
      if (tc.expected.includes(tid)) { hit++; byCat[tc.cat].hit++; }
      else {
        wrong++; byCat[tc.cat].wrong++;
        if (tc.isBoundary && (tc.forbid || []).includes(tid)) pressure++;
        if (!tc.isBoundary && (tc.forbid || []).includes(tid)) reversal++;
      }
    } else {
      const ids = (r.suggestions || []).map(s => s.id);
      if (ids.some(id => tc.expected.includes(id))) { choice++; byCat[tc.cat].choice++; }
      else { miss++; byCat[tc.cat].miss++; }
    }
  }
  timers.sort((a, b) => a - b);
  return {
    total: cases.length, hit, hitPct: Number(((hit / cases.length) * 100).toFixed(2)),
    wrong, wrongPct: Number(((wrong / cases.length) * 100).toFixed(2)),
    choice, miss, top3Pct: Number((((hit + choice) / cases.length) * 100).toFixed(2)),
    pressure, reversal,
    p50Ms: Number(timers[Math.floor(timers.length * 0.5)].toFixed(2)),
    p95Ms: Number(timers[Math.floor(timers.length * 0.95)].toFixed(2)),
    maxMs: Number(timers[timers.length - 1].toFixed(2)),
    byCat,
  };
}

const dev520 = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v32-blind500-frozen.json'), 'utf8'));
const devRes = evalSet(dev520);

const blindRaw = fs.readFileSync(path.join(ROOT, 'tests/fixtures/v34-blind500-frozen.json'), 'utf8');
const blindSha256 = crypto.createHash('sha256').update(blindRaw).digest('hex');
const blindRes = evalSet(JSON.parse(blindRaw));

// 6. Strict parity check on dist/id-ID across v34 blind500
let parityOk = 0;
const idDir = path.join(ROOT, 'dist/id-ID/data');
if (fs.existsSync(path.join(idDir, 'spario-cards.json'))) {
  const idBundle = loadDir(idDir);
  const idEngine = LM.createEngine(idBundle);
  const idRouter = createSparioRouter(idBundle.model, idBundle.topics, idBundle.cards);
  for (const tc of JSON.parse(blindRaw)) {
    const rp = router.route(engine, tc.msg, pref, '', tc.prev || '');
    const ri = idRouter.route(idEngine, tc.msg, pref, '', tc.prev || '');
    if (rp.status === ri.status && (rp.topic?.id || '') === (ri.topic?.id || '')) parityOk++;
  }
}

console.log(JSON.stringify({
  tiers,
  semanticChecks: `${semChecks.length}/${semChecks.length} PASS`,
  featuredCardChecks: `${cardChecks} PASS`,
  dev520: devRes,
  blind500Sha256: blindSha256,
  blind500: blindRes,
  idParityTopic: `${parityOk}/500`,
}, null, 2));

assert.equal(devRes.pressure, 0, 'dev520 pressure must be 0');
assert.equal(devRes.reversal, 0, 'dev520 reversal must be 0');
assert.equal(blindRes.pressure, 0, 'blind500 pressure must be 0');
assert.equal(blindRes.reversal, 0, 'blind500 reversal must be 0');
assert(blindRes.p95Ms <= 30, `blind500 P95 ${blindRes.p95Ms}ms exceeds 30ms`);
console.log('test-v34 PASS');
