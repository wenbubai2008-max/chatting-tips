'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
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

// 1. Zero CJK check on js/spario-router.js
const routerSrc = fs.readFileSync(path.join(ROOT, 'js/spario-router.js'), 'utf8');
assert(!/[\u3400-\u9fff]/.test(routerSrc), 'js/spario-router.js must contain ZERO CJK characters!');

const personal = loadDir(path.join(ROOT, 'data'));
assert(personal.cards, 'data/spario-cards.json must exist');
assert.equal(Object.keys(personal.cards).length, 33, 'Expected 33 sub-scenes in spario-cards.json');

const engine = LM.createEngine(personal);
const router = createSparioRouter(personal.model, personal.topics, personal.cards);
const pref = { stage: 2, personality: 'auto', goal: 'auto' };

// 2. Critical semantic & negation distinctions required by START-HERE.md
const critical = [
  { msg: 'Tolong berhenti hubungi aku mulai hari ini', prev: '', expectTopic: 'stop_contact', onlyNoReply: true },
  { msg: 'Jangan chat aku hari ini saja ya, lagi sibuk', prev: '', expectTopic: 'space' },
  { msg: 'Jangan lupa chat aku pas udah nyampe ya', prev: '', expectStatus: 'ambiguous' },
  { msg: 'Jangan berhenti cerita dong, seru banget', prev: '', expectStatus: 'ambiguous' },
  { msg: 'Gak mau nonton, mending ngopi aja yuk', prev: '', expectLayer: 'v33-altcoffee' },
  { msg: 'Gak mau nonton dan gak mau ngopi', prev: '', expectStatus: 'ambiguous' },
  { msg: 'Gak mau makan, mending ngopi aja', prev: '', expectLayer: 'v33-altcoffee' },
  { msg: 'Iya', prev: 'Kamu capek banget ya hari ini?', expectLayer: 'v33-exhausted' },
  { msg: 'Iya', prev: 'Kamu kangen aku nggak?', expectTopic: 'missyou' },
  { msg: 'Boleh', prev: 'Besok sore kita ngopi yuk?', expectLayer: 'v33-accept' },
  { msg: 'Belum sempat', prev: 'Udah makan siang belum?', expectLayer: 'v33-meal' },
  { msg: 'Belum keluar', prev: 'Hasil periksa bapak udah ada?', expectLayer: 'v33-wait' },
];

for (const tc of critical) {
  const r = router.route(engine, tc.msg, pref, '', tc.prev);
  if (tc.expectStatus) assert.equal(r.status, tc.expectStatus, `Expected status=${tc.expectStatus} for "${tc.msg}", got ${r.status}/${r.topic?.id}`);
  if (tc.expectTopic) assert.equal(r.topic?.id, tc.expectTopic, `Expected topic=${tc.expectTopic} for "${tc.msg}", got ${r.topic?.id || r.status}`);
  if (tc.expectLayer) assert.equal(r.matchLayer, tc.expectLayer, `Expected layer=${tc.expectLayer} for "${tc.msg}", got ${r.matchLayer}`);
  if (tc.onlyNoReply) {
    assert(r.options.length > 0 && r.options.every(o => o.contentType === 'noReply'), `stop_contact must emit ONLY noReply for "${tc.msg}"`);
  }
}
console.log(`Critical boundary & negation distinctions: ${critical.length}/${critical.length} PASS`);

// 3. Verify 520 dev regression gates from START-HERE.md: hit>=267, wrong<=32, context>=54/60
const v32 = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v32-blind500-frozen.json'), 'utf8'));
let hit = 0, wrong = 0, choice = 0, miss = 0, ctxHit = 0, ctxTotal = 0, pressure = 0;
const byCat = {};
for (const tc of v32) {
  byCat[tc.cat] = byCat[tc.cat] || { n: 0, hit: 0, wrong: 0, choice: 0, miss: 0 };
  byCat[tc.cat].n++;
  if (tc.cat === 'context') ctxTotal++;
  const r = router.route(engine, tc.msg, pref, '', tc.prev || '');
  if (r.status === 'matched') {
    const tid = r.topic?.id || '';
    if (tc.expected.includes(tid)) {
      hit++; byCat[tc.cat].hit++;
      if (tc.cat === 'context') ctxHit++;
    } else {
      wrong++; byCat[tc.cat].wrong++;
      if (tc.isBoundary && (tc.forbid || []).includes(tid)) pressure++;
    }
  } else {
    const ids = (r.suggestions || []).map(s => s.id);
    if (ids.some(id => tc.expected.includes(id))) { choice++; byCat[tc.cat].choice++; }
    else { miss++; byCat[tc.cat].miss++; }
  }
}
console.log('520 dev set result:', JSON.stringify({ hit, wrong, choice, miss, ctxHit, ctxTotal, pressure }));
console.table(byCat);

assert(hit >= 267, `hit ${hit} < required 267`);
assert(wrong <= 32, `wrong ${wrong} > allowed 32`);
assert(ctxHit >= 54, `context hit ${ctxHit}/${ctxTotal} < required 54`);
assert.equal(pressure, 0, `pressureAfterRefusal must be 0, got ${pressure}`);

// 4. Verify stage boundary enforcement on all 33 card sub-scenes at stage=0
let stageLeaks = 0;
for (const [k, entry] of Object.entries(personal.cards)) {
  for (const l of entry.lines) {
    const p = personal.phrases.find(x => x.id === l.id);
    assert(p, `Missing canonical phrase ${l.id} for card ${k}`);
    assert(!/^sp33-/.test(l.id), `Temporary ID forbidden: ${l.id}`);
    if (l.stageMin >= 2 && p.stageMin < 2) stageLeaks++;
  }
}
assert.equal(stageLeaks, 0, 'Stage boundary mismatch between spario-cards.json and chat-phrases.json');

// 5. Verify dist/id-ID parity if built
const idDir = path.join(ROOT, 'dist/id-ID/data');
if (fs.existsSync(path.join(idDir, 'spario-cards.json'))) {
  const idBundle = loadDir(idDir);
  const idEngine = LM.createEngine(idBundle);
  const idRouter = createSparioRouter(idBundle.model, idBundle.topics, idBundle.cards);
  for (const tc of critical) {
    const rp = router.route(engine, tc.msg, pref, '', tc.prev);
    const ri = idRouter.route(idEngine, tc.msg, pref, '', tc.prev);
    assert.equal(rp.status, ri.status, `Parity status diff on "${tc.msg}"`);
    assert.equal(rp.topic?.id || '', ri.topic?.id || '', `Parity topic diff on "${tc.msg}"`);
    assert.equal(rp.matchLayer || '', ri.matchLayer || '', `Parity layer diff on "${tc.msg}"`);
  }
  console.log('dist/id-ID critical parity: PASS');
}

console.log('test-v33-research PASS');
