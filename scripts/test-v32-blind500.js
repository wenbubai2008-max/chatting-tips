'use strict';
/**
 * Spario V3.2 Frozen 520-Case Independent Blind Evaluation.
 * Fixture: tests/fixtures/v32-blind500-frozen.json
 * ZERO tuning against this frozen set!
 */
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const LM = require('../js/matcher');
const createSparioRouter = require('../js/spario-router');

const ROOT = path.resolve(__dirname, '..');
const fixturePath = path.join(ROOT, 'tests/fixtures/v32-blind500-frozen.json');
const fixtureRaw = fs.readFileSync(fixturePath, 'utf8');
const fixtureSha256 = crypto.createHash('sha256').update(fixtureRaw).digest('hex');
const CASES = JSON.parse(fixtureRaw);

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

const personalBundle = loadDir(path.join(ROOT, 'data'));
const personalEngine = LM.createEngine(personalBundle);
const personalRouter = createSparioRouter(personalBundle.model, personalBundle.topics);

const idDir = path.join(ROOT, 'dist/id-ID/data');
if (!fs.existsSync(path.join(idDir, 'spario-model.json'))) {
  console.error('ERROR: dist/id-ID/data/spario-model.json missing! Run: node scripts/language.js build --lang id-ID');
  process.exit(1);
}
const idBundle = loadDir(idDir);
const idEngine = LM.createEngine(idBundle);
const idRouter = createSparioRouter(idBundle.model, idBundle.topics);

const pref = { stage: 2, personality: 'auto', goal: 'auto' };

function runEval(name, fn) {
  let right = 0, wrong = 0, askCovered = 0, askMissed = 0, empty = 0;
  let pressureAfterRefusal = 0, severeReversal = 0;
  const byCat = {};
  const timers = [];
  for (const tc of CASES) {
    byCat[tc.cat] = byCat[tc.cat] || { total: 0, right: 0, wrong: 0, askCovered: 0, askMissed: 0, empty: 0 };
    byCat[tc.cat].total++;
    const t0 = performance.now();
    const res = fn(tc);
    timers.push(performance.now() - t0);

    if (res.status === 'matched') {
      const tid = res.topic?.id || 'unknown';
      if (tc.expected.includes(tid)) {
        right++;
        byCat[tc.cat].right++;
      } else {
        wrong++;
        byCat[tc.cat].wrong++;
        if (tc.isBoundary && (tc.forbid || []).includes(tid)) pressureAfterRefusal++;
        if (!tc.isBoundary && (tc.forbid || []).includes(tid)) severeReversal++;
      }
    } else if (res.status === 'ambiguous') {
      const ids = (res.suggestions || []).map(s => s.id);
      if (ids.some(id => tc.expected.includes(id))) {
        askCovered++;
        byCat[tc.cat].askCovered++;
      } else {
        askMissed++;
        byCat[tc.cat].askMissed++;
      }
    } else {
      empty++;
      byCat[tc.cat].empty++;
    }
  }
  timers.sort((a, b) => a - b);
  return {
    name,
    total: CASES.length,
    right,
    rightPct: Number(((right / CASES.length) * 100).toFixed(2)),
    wrong,
    wrongPct: Number(((wrong / CASES.length) * 100).toFixed(2)),
    askCovered,
    askMissed,
    empty,
    pressureAfterRefusal,
    severeReversal,
    p50Ms: Number(timers[Math.floor(timers.length * 0.5)].toFixed(2)),
    p95Ms: Number(timers[Math.floor(timers.length * 0.95)].toFixed(2)),
    maxMs: Number(timers[timers.length - 1].toFixed(2)),
    byCat,
  };
}

const orig = runEval('original_v31', tc => personalEngine.matchReply(tc.msg, pref, '', { prevMessage: tc.prev || '' }));
const svm = runEval('linearSVM_only', tc => {
  const top = personalRouter.rank(tc.msg)[0];
  return top ? { status: 'matched', topic: { id: top.id } } : { status: 'unmatched' };
});
const hyb45 = runEval('hybrid_-0.45', tc => personalRouter.route(personalEngine, tc.msg, pref, '', tc.prev || '', -0.45));
const hyb25 = runEval('hybrid_-0.25', tc => personalRouter.route(personalEngine, tc.msg, pref, '', tc.prev || '', -0.25));
const hyb15 = runEval('hybrid_-0.15', tc => personalRouter.route(personalEngine, tc.msg, pref, '', tc.prev || '', -0.15));

// Full-text parity: personal vs dist/id-ID through unified spario-router (default -0.25)
let paritySame = 0;
const parityDiffs = [];
for (const tc of CASES) {
  const rp = personalRouter.route(personalEngine, tc.msg, pref, '', tc.prev || '', -0.25);
  const ri = idRouter.route(idEngine, tc.msg, pref, '', tc.prev || '', -0.25);
  const bp = (rp.options || []).slice(0, 3).map(o => `${o.id}:${o.contentType}:${o.contentType === 'reply' ? (o.indo || o.primary || '') : (o.adviceText || '')}`);
  const bi = (ri.options || []).slice(0, 3).map(o => `${o.id}:${o.contentType}:${o.contentType === 'reply' ? (o.indo || o.primary || '') : (o.adviceText || '')}`);
  const sp = (rp.suggestions || []).map(s => s.id).join(',');
  const si = (ri.suggestions || []).map(s => s.id).join(',');
  const ok = rp.status === ri.status && (rp.topic?.id || '') === (ri.topic?.id || '') && sp === si && JSON.stringify(bp) === JSON.stringify(bi);
  if (ok) paritySame++;
  else if (parityDiffs.length < 5) parityDiffs.push({ msg: tc.msg, tp: rp.topic?.id || rp.status, ti: ri.topic?.id || ri.status });
}

const out = {
  fixturePath: 'tests/fixtures/v32-blind500-frozen.json',
  fixtureSha256,
  totalCases: CASES.length,
  summary: [orig, svm, hyb45, hyb25, hyb15].map(({ byCat, ...rest }) => rest),
  hybrid25ByCat: hyb25.byCat,
  hybrid45ByCat: hyb45.byCat,
  fullTextParity: {
    total: CASES.length,
    identical: paritySame,
    pct: Number(((paritySame / CASES.length) * 100).toFixed(2)),
    diffSample: parityDiffs,
  },
};

console.log(JSON.stringify(out, null, 2));

// Hard safety & regression gates
assert.equal(hyb25.pressureAfterRefusal, 0, 'pressureAfterRefusal must be 0');
assert.equal(hyb25.severeReversal, 0, 'severeReversal must be 0');
assert(hyb25.p95Ms <= 30, `P95 latency ${hyb25.p95Ms}ms exceeds 30ms gate`);
assert(hyb25.wrong < orig.wrong, `hybrid_-0.25 wrong (${hyb25.wrong}) must be strictly less than original (${orig.wrong})`);
