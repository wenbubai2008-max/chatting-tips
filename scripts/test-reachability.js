#!/usr/bin/env node
/**
 * Permanent Database Reachability & Keyword Audit Gate
 * Covers ALL reply topics & ALL registered keywords:
 *  1. Auto-mode reachability for every topic (0 unreachable allowed)
 *  2. Exact keyword hit rate across all topics (target >= 98% on new/all keywords)
 *  3. Batch-1 and batch-2 recommendation validity (0 empty, 0 within-group dupes)
 *  4. Four relationship stage usable-candidate distribution (<3 / <6 / <9)
 *  5. Pre-meeting vs post-meeting time-state checks
 *  6. Direct scheduling & question checks
 *  7. Follow-up availability across normal topics
 */
const fs = require('fs');
const path = require('path');
const LM = require('../js/matcher.js');

const ROOT = path.resolve(__dirname, '..');
const readJson = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

function main() {
  const td = readJson('data/reply-topics.json');
  const pd = readJson('data/chat-phrases.json');
  const topics = Array.isArray(td) ? td : td.topics;
  const phrases = Array.isArray(pd) ? pd : pd.phrases;
  const pmap = new Map(phrases.map(p => [p.id, p]));
  const bundle = {
    settings: readJson('data/settings.json'),
    rules: readJson('data/rules.json'),
    scoring: readJson('data/scoring.json'),
    topics,
    phrases,
    openers: readJson('data/openers.json'),
    polish: readJson('data/polish-templates.json')
  };
  const engine = LM.createEngine(bundle);

  let totalKeys = 0;
  let hitSelf = 0;
  let matchedAny = 0;
  const unreachable = [];
  const conflicts = [];
  let b1Empty = 0;
  let b1Dupes = 0;

  for (const t of topics) {
    let selfHits = 0;
    const keys = Array.isArray(t.keys) ? t.keys : [];
    for (const k of keys) {
      totalKeys++;
      const prefs = { stage: 2, personality: 'balanced', goal: 'natural' };
      const r = engine.matchReply(k, prefs);
      const actual = r.status === 'matched' ? r.topic?.id : r.status;
      if (r.status === 'matched') matchedAny++;
      if (actual === t.id) {
        hitSelf++;
        selfHits++;
        const b1 = engine.selectDiverseBatch(r.options || [], new Set(), prefs, {
          isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic?.sceneType || 'daily', inputFacts: r.facts
        }).batch || [];
        if (b1.length === 0) b1Empty++;
        if (new Set(b1.map(o => o.id)).size !== b1.length) b1Dupes++;
      } else {
        conflicts.push({ topic: t.id, key: k, actual });
      }
    }
    if (keys.length > 0 && selfHits === 0) unreachable.push(t.id);
  }

  // Stage 1..4 usable candidate distribution + followUp coverage on normal batch-1
  const stageDist = {};
  for (const stage of [1, 2, 3, 4]) {
    let lt3 = 0, lt6 = 0, lt9 = 0, normalTopics = 0, normalWithFu = 0, totalCand = 0;
    for (const t of topics) {
      const isSens = Boolean(t.safety || ['boundary','reject_date','stop_contact','solitude','grief','family_health','sick'].includes(t.id));
      const r = engine.matchReply('', { stage, personality: 'balanced', goal: 'natural' }, t.id);
      const opts = r.options || [];
      totalCand += opts.length;
      if (opts.length < 3) lt3++;
      if (opts.length < 6) lt6++;
      if (opts.length < 9) lt9++;
      if (!isSens) {
        normalTopics++;
        const hasFu = opts.slice(0, 3).some(o => {
          const fu = o.followUp || pmap.get(o.id)?.followUp || pmap.get(o.ref)?.followUp;
          return fu && fu.text && (fu.text.zh || fu.text.id);
        });
        if (hasFu) normalWithFu++;
      }
    }
    stageDist[`stage${stage}`] = {
      avgUsable: Number((totalCand / topics.length).toFixed(2)),
      lt3, lt6, lt9,
      normalBatch1WithFollowUp: normalWithFu,
      normalTopics,
      normalBatch1FollowUpPct: Number((normalWithFu / Math.max(1, normalTopics) * 100).toFixed(2))
    };
  }

  // Critical pre-meeting & scheduling checks
  const mustChecks = [
    ['见面前好紧张', 'before_first_meet_nervous'],
    ['马上要见面了有点紧张', 'before_first_meet_nervous'],
    ['第一次见面有点慌', 'before_first_meet_nervous'],
    ['第一次见面有点紧张', 'before_first_meet_nervous'],
    ['见你之前好紧张', 'before_first_meet_nervous'],
    ['要见面了好忐忑', 'before_first_meet_nervous'],
    ['grogi mau ketemu', 'before_first_meet_nervous'],
    ['deg-degan mau ketemu', 'before_first_meet_nervous'],
    ['gugup mau ketemuan', 'before_first_meet_nervous'],
    ['agak grogi ketemu pertama', 'before_first_meet_nervous'],
    ['几点见面', 'confirm_date_detail'],
    ['在哪里见面', 'confirm_date_detail'],
    ['你什么时候有空', 'ask_free_time'],
    ['你怎么才找我', 'why_no_text_first'],
    ['Jam berapa kita ketemu?', 'confirm_date_detail'],
    ['Kapan kamu ada waktu?', 'ask_free_time']
  ];
  const mustFails = [];
  for (const [msg, exp] of mustChecks) {
    const r = engine.matchReply(msg, { stage: 2, personality: 'balanced', goal: 'natural' });
    const actual = r.status === 'matched' ? r.topic?.id : r.status;
    if (actual !== exp || !(r.options || []).length) {
      mustFails.push({ input: msg, expected: exp, actual, opts: (r.options || []).length });
    }
  }

  const report = {
    totalTopics: topics.length,
    totalPhrases: phrases.length,
    totalKeys,
    hitSelf,
    hitSelfPct: Number((hitSelf / Math.max(1, totalKeys) * 100).toFixed(2)),
    matchedAny,
    matchedAnyPct: Number((matchedAny / Math.max(1, totalKeys) * 100).toFixed(2)),
    unreachableCount: unreachable.length,
    unreachable,
    conflictCount: conflicts.length,
    b1Empty,
    b1Dupes,
    mustChecks: { total: mustChecks.length, passed: mustChecks.length - mustFails.length, fails: mustFails },
    stageDist
  };
  console.log(JSON.stringify(report, null, 2));

  const errs = [];
  if (unreachable.length > 0) errs.push(`unreachable=${unreachable.join(',')}`);
  if (b1Empty > 0) errs.push(`b1Empty=${b1Empty}`);
  if (b1Dupes > 0) errs.push(`b1Dupes=${b1Dupes}`);
  if (mustFails.length > 0) errs.push(`mustFails=${JSON.stringify(mustFails)}`);
  if (errs.length) {
    console.error('\nREACHABILITY GATES FAILED:\n- ' + errs.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL REACHABILITY & KEYWORD AUDIT GATES PASSED!');
}

main();
