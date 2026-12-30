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

function extractMatchingInputs() {
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'test-v22.js'), 'utf8');
  const m1 = src.match(/function extractV21Suite\(\) \{[\s\S]*?\n\}/);
  const loadPackLocal = d => loadPack(d);
  const v21Fn = new Function('require', 'path', 'fs', 'ROOT', 'loadPack', m1[0] + '\nreturn extractV21Suite();');
  const v21Suite = v21Fn(require, path, fs, ROOT, loadPackLocal);
  const m2 = src.match(/const newV22Cases = \[[\s\S]*?\n  \];/);
  const newV22 = eval(m2[0].replace('const newV22Cases = ', ''));
  return [
    ...v21Suite.map(c => c.input),
    ...newV22.map(c => c[0])
  ];
}

// Explicit whitelist for known intentional single-language localization differences
const PARITY_WHITELIST = new Map([
  // e.g. ['input', 'reason']
]);

function run() {
  const mainBundle = loadPack(path.join(ROOT, 'data'));
  const idBundle = loadPack(path.join(ROOT, 'dist', 'id-ID', 'data'));
  const zhBundle = loadPack(path.join(ROOT, 'dist', 'zh-CN', 'data'));

  const idRuleDiff = diffRuleIds(mainBundle.rules, idBundle.rules, 'id-ID');
  const zhRuleDiff = diffRuleIds(mainBundle.rules, zhBundle.rules, 'zh-CN');

  const mainEng = M.createEngine(mainBundle);
  const idEng = M.createEngine(idBundle);
  const zhEng = M.createEngine(zhBundle);

  const allInputs = [...new Set(extractMatchingInputs())];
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
    const matched = inputs.length - mismatches.length - whitelisted.length;
    return {
      lang,
      total: inputs.length,
      identical: matched,
      whitelistedCount: whitelisted.length,
      mismatchCount: mismatches.length,
      parityPct: Number((((matched + whitelisted.length) / Math.max(1, inputs.length)) * 100).toFixed(2)),
      mismatches,
      whitelisted
    };
  }

  const idParity = checkParity(idInputs, idEng, 'id-ID');
  const zhParity = checkParity(zhInputs, zhEng, 'zh-CN');

  // Explicit check for the previously divergent case reported in V2.3 brief
  const missedCallMain = mainEng.matchReply('Maaf baru lihat ada missed call', prefs);
  const missedCallId = idEng.matchReply('Maaf baru lihat ada missed call', prefs);
  const missedCallParity = missedCallMain.topic?.id === 'missed_call' && missedCallId.topic?.id === 'missed_call';

  const report = {
    ruleDiff: { idID: idRuleDiff, zhCN: zhRuleDiff },
    missedCallParity: {
      main: missedCallMain.topic?.id || missedCallMain.status,
      idID: missedCallId.topic?.id || missedCallId.status,
      passed: missedCallParity
    },
    matchingParity: { idID: idParity, zhCN: zhParity }
  };

  console.log(JSON.stringify(report, null, 2));

  const errors = [];
  if (!idRuleDiff.passed) errors.push('id-ID shared logic rule diff failed');
  if (!zhRuleDiff.passed) errors.push('zh-CN shared logic rule diff failed');
  if (!missedCallParity) errors.push('Maaf baru lihat ada missed call parity failed between bilingual and id-ID');
  if (idParity.mismatchCount > 0) errors.push(`id-ID matching parity mismatches: ${idParity.mismatchCount}`);
  if (zhParity.mismatchCount > 0) errors.push(`zh-CN matching parity mismatches: ${zhParity.mismatchCount}`);

  if (errors.length) {
    console.error('\nPARITY CHECK FAILED:\n- ' + errors.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL RULE & MATCHING PARITY CHECKS PASSED (100%)!');
}

run();
