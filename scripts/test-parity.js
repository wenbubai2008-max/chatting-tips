#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const M = require('../js/matcher.js');
const { diffRuleIds } = require('./localization/rule-sync');

const ROOT = path.resolve(__dirname, '..');
const CJK_RE = /[\u4e00-\u9fff]/;

function loadPack(dir) {
  const r = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  return {
    settings: r('settings.json'),
    rules: r('rules.json'),
    scoring: r('scoring.json'),
    phrases: r('chat-phrases.json').phrases || [],
    topics: r('reply-topics.json'),
    openers: r('openers.json'),
    polish: r('polish-templates.json')
  };
}

/**
 * Dynamically extracts ALL matching test inputs from V2.1, V2.2, V2.3, AND V2.3.1!
 * Never falls back to stale V2.2-only lists.
 */
function extractAllMatchingInputs() {
  const inputs = [];

  // V2.1 + V2.2
  const v22Src = fs.readFileSync(path.join(ROOT, 'scripts', 'test-v22.js'), 'utf8');
  const m1 = v22Src.match(/function extractV21Suite\(\) \{[\s\S]*?\n\}/);
  const v21Fn = new Function('require', 'path', 'fs', 'ROOT', 'loadPack', m1[0] + '\nreturn extractV21Suite();');
  const v21Suite = v21Fn(require, path, fs, ROOT, loadPack);
  v21Suite.forEach(c => inputs.push(c.input));

  const m2 = v22Src.match(/const newV22Cases = \[[\s\S]*?\n  \];/);
  const newV22 = eval(m2[0].replace('const newV22Cases = ', ''));
  newV22.forEach(c => inputs.push(c[0]));

  // V2.3 (direction + negTime + extra50)
  const v23Src = fs.readFileSync(path.join(ROOT, 'scripts', 'test-v23.js'), 'utf8');
  const md = v23Src.match(/const directionCases = \[[\s\S]*?\n  \];/);
  if (md) eval(md[0].replace('const directionCases = ', '')).forEach(c => inputs.push(c[0]));
  const mn = v23Src.match(/const negTimeCases = \[[\s\S]*?\n  \];/);
  if (mn) eval(mn[0].replace('const negTimeCases = ', '')).forEach(c => inputs.push(c[0]));
  const me = v23Src.match(/const v23Extra50 = \[[\s\S]*?\n  \];/);
  if (me) eval(me[0].replace('const v23Extra50 = ', '')).forEach(c => inputs.push(c[0]));

  // V2.3.1 (subject + timeMeal + neg + variant)
  const v231Src = fs.readFileSync(path.join(ROOT, 'scripts', 'test-v231.js'), 'utf8');
  const ms = v231Src.match(/const subjectCases = \[[\s\S]*?\n  \];/);
  if (ms) eval(ms[0].replace('const subjectCases = ', '')).forEach(c => inputs.push(c.input));
  const mt = v231Src.match(/const timeMealCases = \[[\s\S]*?\n  \];/);
  if (mt) eval(mt[0].replace('const timeMealCases = ', '')).forEach(c => inputs.push(c.input));
  const mng = v231Src.match(/const negCases = \[[\s\S]*?\n  \];/);
  if (mng) eval(mng[0].replace('const negCases = ', '')).forEach(c => inputs.push(c.input));
  const mv = v231Src.match(/const variantCases = \[[\s\S]*?\n  \];/);
  if (mv) eval(mv[0].replace('const variantCases = ', '')).forEach(c => inputs.push(c[0]));

  return [...new Set(inputs.map(s => String(s || '').trim()).filter(Boolean))];
}

const PARITY_WHITELIST = new Map();

function run() {
  const mainBundle = loadPack(path.join(ROOT, 'data'));
  const idBundle = loadPack(path.join(ROOT, 'dist', 'id-ID', 'data'));
  const zhBundle = loadPack(path.join(ROOT, 'dist', 'zh-CN', 'data'));

  const idRuleDiff = diffRuleIds(mainBundle.rules, idBundle.rules, 'id-ID');
  const zhRuleDiff = diffRuleIds(mainBundle.rules, zhBundle.rules, 'zh-CN');

  const mainEng = M.createEngine(mainBundle);
  const idEng = M.createEngine(idBundle);
  const zhEng = M.createEngine(zhBundle);

  const allInputs = extractAllMatchingInputs();
  const idInputs = allInputs.filter(s => !CJK_RE.test(s));
  const zhInputs = allInputs.filter(s => CJK_RE.test(s));
  const prefs = { stage: 2, personality: 'unknown', goal: 'auto' };

  function checkParity(inputs, targetEng, lang) {
    const mismatches = [];
    const whitelisted = [];
    for (const inp of inputs) {
      const rMain = mainEng.matchReply(inp, prefs);
      const rTgt = targetEng.matchReply(inp, prefs);
      const tMain = rMain.status === 'matched' ? rMain.topic.id : rMain.status;
      const tTgt = rTgt.status === 'matched' ? rTgt.topic.id : rTgt.status;
      if (tMain !== tTgt) {
        if (PARITY_WHITELIST.has(inp)) {
          whitelisted.push({ input: inp, main: tMain, target: tTgt, reason: PARITY_WHITELIST.get(inp) });
        } else {
          mismatches.push({ input: inp, main: tMain, target: tTgt });
        }
      }
    }
    const identical = inputs.length - mismatches.length - whitelisted.length;
    return {
      lang,
      total: inputs.length,
      identical,
      whitelistedCount: whitelisted.length,
      mismatchCount: mismatches.length,
      parityPct: Number((((identical + whitelisted.length) / Math.max(1, inputs.length)) * 100).toFixed(2)),
      mismatches,
      whitelisted
    };
  }

  const idParity = checkParity(idInputs, idEng, 'id-ID');
  const zhParity = checkParity(zhInputs, zhEng, 'zh-CN');

  const report = {
    sourceSuitesLoaded: ['v2.1', 'v2.2', 'v2.3', 'v2.3.1'],
    totalUniqueInputsLoaded: allInputs.length,
    ruleDiff: { idID: idRuleDiff, zhCN: zhRuleDiff },
    matchingParity: { idID: idParity, zhCN: zhParity }
  };

  console.log(JSON.stringify(report, null, 2));

  const errors = [];
  if (!idRuleDiff.passed) errors.push('id-ID shared logic rule diff failed');
  if (!zhRuleDiff.passed) errors.push('zh-CN shared logic rule diff failed');
  if (idParity.mismatchCount > 0) errors.push(`id-ID matching parity mismatches: ${idParity.mismatchCount}`);
  if (zhParity.mismatchCount > 0) errors.push(`zh-CN matching parity mismatches: ${zhParity.mismatchCount}`);

  if (errors.length) {
    console.error('\nPARITY CHECK FAILED:\n- ' + errors.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL RULE & MATCHING PARITY CHECKS PASSED (100%)!');
}

run();
