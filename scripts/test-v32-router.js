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
  };
};

// 1. Ensure js/spario-router.js has zero CJK characters
const routerSrc = fs.readFileSync(path.join(ROOT, 'js/spario-router.js'), 'utf8');
assert(!/[\u3400-\u9fff]/.test(routerSrc), 'js/spario-router.js must contain ZERO CJK characters!');

const personal = loadDir(path.join(ROOT, 'data'));
assert(personal.model, 'data/spario-model.json must exist');
const engine = LM.createEngine(personal);
const router = createSparioRouter(personal.model, personal.topics);
const pref = { stage: 2, personality: 'auto', goal: 'auto' };

// 2. Verify all 12 core end-to-end checks + negation-of-refusal regression
const checks = [
  ['Iya', 'Kamu kangen aku nggak?', 'missyou'],
  ['Iya', 'Kamu capek?', 'tired'],
  ['Belum', 'Udah makan?', 'hungry'],
  ['Boleh', 'Besok sore kita ketemu yuk?', 'invite_accepted_happy'],
  ['Kerjaan masih numpuk belum beres', '', 'busy'],
  ['Hasil pemeriksaan bapak belum keluar juga', '', 'family_checkup_pending'],
  ['Jangan chat aku dulu', '', 'space'],
  ['Stop hubungi aku lagi', '', 'stop_contact'],
  ['Aku gak mau telpon, chat aja', '', 'decline_call_now'],
  ['Jangan ajak aku lagi ya', '', 'reject_date'],
  ['Aku belum sempat makan', '', 'not_had_time_to_eat'],
  ['gaji blm cair', '', 'salary_wait_end_month'],
  ['Kecil kemungkinan aku bisa menolak ajakan mengobrol darimu', '', 'flirt_back'],
  ['Mendengar lagu romantis tadi langsung teringat tentangmu', '', 'saw_something_reminded'],
  ['Melihat pasangan lain jalan santai jadi membayangkan kita berdua', '', 'dream_about_future_us'],
  ['Pilih liburan ke pulau tenang atau mendaki gunung sejuk?', '', 'would_you_rather'],
];

for (const [msg, prev, expectedId] of checks) {
  const r = router.route(engine, msg, pref, '', prev);
  assert.equal(r.topic?.id, expectedId, `Expected ${expectedId} for "${msg}" (prev="${prev}"), got ${r.topic?.id || r.status}`);
  const { batch } = engine.selectDiverseBatch(r.options, new Set(), pref, {
    isSensitive: r.safety,
    isBoundary: r.isBoundary,
    target: r.targetSweetSpot,
    sceneType: r.topic.sceneType,
  });
  assert(batch.length > 0, `Empty batch for "${msg}"`);
  if (expectedId === 'stop_contact') {
    assert(batch.every(t => t.contentType === 'noReply'), 'stop_contact must emit ONLY noReply items');
  }
}
console.log(`Core end-to-end checks: ${checks.length}/${checks.length} PASS`);

// 3. Verify 4 relationship stages on key scenes
for (const stage of [0, 1, 2, 3]) {
  const p = { ...pref, stage };
  for (const [msg, prev] of [['Iya', 'Kamu capek?'], ['Jangan ajak aku lagi ya', ''], ['Stop hubungi aku lagi', '']]) {
    const r = router.route(engine, msg, p, '', prev);
    assert(r.status === 'matched' && r.options.length > 0, `Stage ${stage} failed for "${msg}"`);
    const { batch } = engine.selectDiverseBatch(r.options, new Set(), p, {
      isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType,
    });
    assert(batch.length > 0, `Stage ${stage} empty batch for "${msg}"`);
  }
}
console.log('4-stage batch verification: PASS');

// 4. Verify V3.1 dev regression threshold sweep
const v31 = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v31-eval500-frozen.json'), 'utf8'));
const table = {};
for (const thresh of [-0.45, -0.25, -0.15, 0]) {
  let right = 0, wrong = 0, askCovered = 0, askMissed = 0, empty = 0, romRight = 0, romWrong = 0;
  for (const tc of v31) {
    const r = router.route(engine, tc.msg, pref, '', tc.prev || '', thresh);
    if (r.status === 'matched') {
      if (tc.expected.includes(r.topic?.id)) { right++; if (tc.cat === 'romance') romRight++; }
      else { wrong++; if (tc.cat === 'romance') romWrong++; }
    } else if (r.status === 'ambiguous') {
      const ids = (r.suggestions || []).map(s => s.id);
      if (ids.some(id => tc.expected.includes(id))) askCovered++;
      else askMissed++;
    } else {
      empty++;
    }
  }
  table['hybrid_' + thresh] = { right, wrong, askCovered, askMissed, empty, romRight, romWrong };
}
console.log('V3.1 dev regression threshold sweep:');
console.table(table);
console.log('test-v32-router PASS');
