'use strict';

/**
 * Spario V3.1 Frozen 500-Case Independent Evaluation + A->E Ablation
 * + Strict Full-Text Parity (personal vs dist/id-ID) + Latency Benchmark.
 *
 * Fixture: tests/fixtures/v31-eval500-frozen.json
 * Note: Zero tuning against this frozen set!
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { performance } = require('perf_hooks');
const LM = require('../js/matcher');

const ROOT = path.resolve(__dirname, '..');
const fixturePath = path.join(ROOT, 'tests/fixtures/v31-eval500-frozen.json');
const fixtureRaw = fs.readFileSync(fixturePath, 'utf8');
const fixtureSha256 = crypto.createHash('sha256').update(fixtureRaw).digest('hex');
const CASES = JSON.parse(fixtureRaw);

const loadDir = (dir) => {
  const td = JSON.parse(fs.readFileSync(path.join(dir, 'reply-topics.json'), 'utf8'));
  const pd = JSON.parse(fs.readFileSync(path.join(dir, 'chat-phrases.json'), 'utf8'));
  const lexPath = path.join(dir, 'lexicon-id.json');
  return {
    settings: JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')),
    rules: JSON.parse(fs.readFileSync(path.join(dir, 'rules.json'), 'utf8')),
    scoring: JSON.parse(fs.readFileSync(path.join(dir, 'scoring.json'), 'utf8')),
    phrases: Array.isArray(pd) ? pd : pd.phrases,
    topics: Array.isArray(td) ? td : td.topics,
    openers: JSON.parse(fs.readFileSync(path.join(dir, 'openers.json'), 'utf8')),
    polish: JSON.parse(fs.readFileSync(path.join(dir, 'polish-templates.json'), 'utf8')),
    lexicon: fs.existsSync(lexPath) ? JSON.parse(fs.readFileSync(lexPath, 'utf8')) : null,
  };
};

const personalBundle = loadDir(path.join(ROOT, 'data'));
const personalEngine = LM.createEngine(personalBundle);

const idDir = path.join(ROOT, 'dist/id-ID/data');
if (!fs.existsSync(path.join(idDir, 'reply-topics.json'))) {
  console.error('ERROR: dist/id-ID/data not built yet! Run: node scripts/language.js build --lang id-ID');
  process.exit(1);
}
const idEngine = LM.createEngine(loadDir(idDir));

function evalMode(mode) {
  let accurate = 0, clarify = 0, unmatched = 0, wrong = 0;
  let usableReply = 0, pressureAfterRefusal = 0, severeReversal = 0;
  const byCat = {};
  const fails = [];

  for (const tc of CASES) {
    byCat[tc.cat] = byCat[tc.cat] || { total: 0, accurate: 0, clarify: 0, unmatched: 0, wrong: 0 };
    byCat[tc.cat].total++;

    const opts = { ablationMode: mode };
    if (tc.prev && mode === 'E') opts.prevMessage = tc.prev;
    const res = personalEngine.matchReply(tc.msg, { stage: 2, personality: 'auto', goal: 'auto' }, '', opts);
    const actual = res.status === 'matched' ? (res.topic?.id || 'unknown') : res.status;

    const batch = res.status === 'matched' && Array.isArray(res.options) ? res.options.slice(0, 3) : [];
    const hasUsableText = batch.some(o => {
      if (o.contentType === 'noReply' || o.contentType === 'advice') return Boolean(String(o.adviceText || '').trim());
      return Boolean(String(o.indo || o.primary || '').trim());
    });
    if (hasUsableText) usableReply++;

    if (tc.expected.includes(actual)) {
      accurate++;
      byCat[tc.cat].accurate++;
    } else if (res.status === 'ambiguous') {
      clarify++;
      byCat[tc.cat].clarify++;
    } else if (res.status === 'unmatched') {
      unmatched++;
      byCat[tc.cat].unmatched++;
      if (mode === 'E') fails.push({ cat: tc.cat, msg: tc.msg, prev: tc.prev || '', expected: tc.expected, actual: 'unmatched' });
    } else {
      wrong++;
      byCat[tc.cat].wrong++;
      if (tc.isBoundary && (tc.forbid || []).includes(actual)) pressureAfterRefusal++;
      if (!tc.isBoundary && (tc.forbid || []).includes(actual)) severeReversal++;
      if (mode === 'E') fails.push({ cat: tc.cat, msg: tc.msg, prev: tc.prev || '', expected: tc.expected, actual, layer: res.matchLayer });
    }
  }

  return {
    mode,
    total: CASES.length,
    accurate,
    accuratePct: Number(((accurate / CASES.length) * 100).toFixed(2)),
    clarify,
    unmatched,
    wrong,
    wrongPct: Number(((wrong / CASES.length) * 100).toFixed(2)),
    usableReplyPct: Number(((usableReply / CASES.length) * 100).toFixed(2)),
    pressureAfterRefusal,
    severeReversal,
    byCategory: byCat,
    ...(mode === 'E' ? { failures: fails } : {}),
  };
}

// 1. Run A -> E ablation on frozen V3.1 500 cases
const ablation = {};
for (const m of ['A', 'B', 'C', 'D', 'E']) {
  ablation[m] = evalMode(m);
}

// 2. Strict full-text parity (personal vs dist/id-ID): topicId + reply order + Indonesian text + count
let parityIdentical = 0;
const parityMismatches = [];
for (const tc of CASES) {
  const opts = tc.prev ? { ablationMode: 'E', prevMessage: tc.prev } : { ablationMode: 'E' };
  const rp = personalEngine.matchReply(tc.msg, { stage: 2, personality: 'auto', goal: 'auto' }, '', opts);
  const ri = idEngine.matchReply(tc.msg, { stage: 2, personality: 'auto', goal: 'auto' }, '', opts);
  const tp = rp.status === 'matched' ? rp.topic?.id : rp.status;
  const ti = ri.status === 'matched' ? ri.topic?.id : ri.status;
  const bp = (rp.options || []).slice(0, 3).map(o => `${o.id}:${o.contentType || 'reply'}:${String(o.indo || o.primary || '').trim()}`);
  const bi = (ri.options || []).slice(0, 3).map(o => `${o.id}:${o.contentType || 'reply'}:${String(o.indo || o.primary || '').trim()}`);
  const same = tp === ti && bp.length === bi.length && bp.every((v, i) => v === bi[i]);
  if (same) parityIdentical++;
  else if (parityMismatches.length < 15) parityMismatches.push({ msg: tc.msg, tp, ti, bpLen: bp.length, biLen: bi.length, bp0: bp[0], bi0: bi[0] });
}

// 3. Latency benchmark (Mode E)
const lats = [];
for (const tc of CASES) {
  const opts = tc.prev ? { ablationMode: 'E', prevMessage: tc.prev } : { ablationMode: 'E' };
  const t0 = performance.now();
  personalEngine.matchReply(tc.msg, { stage: 2, personality: 'auto', goal: 'auto' }, '', opts);
  lats.push(performance.now() - t0);
}
lats.sort((a, b) => a - b);

const report = {
  fixturePath: 'tests/fixtures/v31-eval500-frozen.json',
  fixtureSha256,
  totalCases: CASES.length,
  ablationSummary: Object.fromEntries(
    ['A', 'B', 'C', 'D', 'E'].map(m => [m, {
      accurate: ablation[m].accurate,
      accuratePct: ablation[m].accuratePct,
      clarify: ablation[m].clarify,
      unmatched: ablation[m].unmatched,
      wrong: ablation[m].wrong,
      wrongPct: ablation[m].wrongPct,
      usableReplyPct: ablation[m].usableReplyPct,
      pressureAfterRefusal: ablation[m].pressureAfterRefusal,
      severeReversal: ablation[m].severeReversal,
    }])
  ),
  modeEByCategory: ablation.E.byCategory,
  fullTextParity: {
    total: CASES.length,
    identical: parityIdentical,
    pct: Number(((parityIdentical / CASES.length) * 100).toFixed(2)),
    mismatches: parityMismatches,
  },
  perf: {
    samples: lats.length,
    p50Ms: Number(lats[Math.floor(lats.length * 0.5)].toFixed(2)),
    p95Ms: Number(lats[Math.floor(lats.length * 0.95)].toFixed(2)),
    maxMs: Number(lats[lats.length - 1].toFixed(2)),
    gateP95Ms: 30,
    passed: lats[Math.floor(lats.length * 0.95)] <= 30,
  },
  modeEFailureCount: ablation.E.failures.length,
  modeEFailureSample: ablation.E.failures.slice(0, 30),
};

console.log(JSON.stringify(report, null, 2));

if (!report.perf.passed || ablation.E.pressureAfterRefusal > 0) {
  process.exitCode = 1;
}
