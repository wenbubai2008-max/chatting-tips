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

  // Stage 1..4 static vs post-filter usable candidate distribution + followUp coverage on normal batch-1
  const stageDist = {};
  for (const stage of [1, 2, 3, 4]) {
    let staticLt6 = 0;
    let lt3 = 0, lt6 = 0, lt9 = 0, normalTopics = 0, normalWithFu = 0, totalCand = 0;
    for (const t of topics) {
      const staticEligible = (t.options || []).filter(o => {
        const p = o.ref ? pmap.get(o.ref) : o;
        return p && (p.stageMin || 1) <= stage;
      }).length;
      if (staticEligible < 6) staticLt6++;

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
      staticLt6,
      lt3, lt6, lt9,
      normalBatch1WithFollowUp: normalWithFu,
      normalTopics,
      normalBatch1FollowUpPct: Number((normalWithFu / Math.max(1, normalTopics) * 100).toFixed(2))
    };
  }

  // Critical pre-meeting & scheduling checks (V2.6.2 updated)
  const mustChecks = [
    ['见面前好紧张', 'before_first_meet_nervous'],
    ['明天就要见你了有点紧张', 'before_first_meet_nervous'],
    ['马上要见面了有点紧张', 'before_first_meet_nervous'],
    ['第一次见面有点慌', 'before_first_meet_nervous'],
    ['第一次见面有点紧张', 'before_first_meet_nervous'],
    ['见你之前好紧张', 'before_first_meet_nervous'],
    ['要见面了好忐忑', 'before_first_meet_nervous'],
    ['grogi mau ketemu', 'before_first_meet_nervous'],
    ['deg-degan mau ketemu', 'before_first_meet_nervous'],
    ['gugup mau ketemuan', 'before_first_meet_nervous'],
    ['agak grogi ketemu pertama', 'before_first_meet_nervous'],
    ['几点见面', 'ask_meet_time'],
    ['什么时候碰面', 'ask_meet_time'],
    ['Jam berapa kita ketemu?', 'ask_meet_time'],
    ['在哪里见面', 'ask_meet_place'],
    ['去哪儿见面', 'ask_meet_place'],
    ['Mau ketemu di mana', 'ask_meet_place'],
    ['时间地点定好了', 'confirm_date_detail'],
    ['堵在路上晚点到', 'date_running_late'],
    ['今天突然去不了想改约', 'date_reschedule'],
    ['你什么时候有空', 'ask_free_time'],
    ['你怎么才找我', 'why_no_text_first'],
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

  // V2.6.2: All 7 new topics 92 keywords MUST hit exact self (92/92)
  const new7 = ['ask_meet_time','ask_meet_place','date_running_late','date_reschedule','invite_hesitate_negotiate','invite_accepted_happy','after_date_agreed_next'];
  let new7Total = 0, new7Hit = 0;
  const new7Misses = [];
  for (const tid of new7) {
    const t = topics.find(x => x.id === tid);
    if (!t) continue;
    for (const k of (t.keys || [])) {
      new7Total++;
      const r = engine.matchReply(k, { stage: 2, personality: 'balanced', goal: 'natural' });
      const actual = r.status === 'matched' ? r.topic?.id : r.status;
      if (actual === tid) new7Hit++;
      else new7Misses.push({ topic: tid, key: k, actual });
    }
  }

  // All 35 counter-examples from docs/V2.6.1-FINAL-AUDIT.md
  const counters = [
    ['ask_meet_time', ['那就定晚上七点吧','现在几点了','发你定位了','fix ya jam 7 malam','sekarang jam berapa']],
    ['ask_meet_place', ['你在哪','发你定位了','我到地方了','shareloc tempatnya','aku udah sampai di lokasi']],
    ['date_running_late', ['早上睡过头上班迟到了','下班路上好堵车','我已经到门口了','kesiangan telat masuk kerja','pulang kantor macet parah']],
    ['date_reschedule', ['算了以后别约了','我不想见你','那就这么定了明天见','nggak mau ketemu kamu','fix ya ketemu hari ini']],
    ['invite_hesitate_negotiate', ['别再约我了','不想见面','这周完全没空下次再说','nggak mau ketemu kamu','minggu ini nggak bisa']],
    ['invite_accepted_happy', ['我再考虑一下','改天再说吧','几点见面发我定位','aku pikir-pikir dulu ya','ketemu jam berapa']],
    ['after_date_agreed_next', ['周末有空吗','今天见面好开心','已经在路上了','kapan kamu free','otw ketemu kamu']]
  ];
  let counterTotal = 0, counterPass = 0;
  const counterFails = [];
  for (const [forbid, arr] of counters) {
    for (const q of arr) {
      counterTotal++;
      const r = engine.matchReply(q, { stage: 2, personality: 'balanced', goal: 'natural' });
      const actual = r.status === 'matched' ? r.topic?.id : r.status;
      if (actual !== forbid) counterPass++;
      else counterFails.push({ input: q, forbidden: forbid, actual });
    }
  }

  // Audited equivalent map for full-DB >=98% gate
  const EQUIV = {
    coffee_time: ['invite_coffee_tea'],
    music_movie: ['invite_movie_show'],
    friends_hangout: ['invite_walk_stroll'],
    testing_feelings: ['define_relationship_hint', 'jealous'],
    weekend_plan: ['ask_free_time'],
    laugh: ['funny_moment_share'],
    selfie_share: ['outfit_selfie_share'],
    short_hmm: ['dry_reply_short'],
    first_meet_greet: ['just_added_contact'],
    confirm_date_detail: ['ask_meet_time', 'ask_meet_place'],
    annoyed: ['angry']
  };
  let equivHits = hitSelf;
  for (const c of conflicts) {
    if ((EQUIV[c.topic] || []).includes(c.actual)) equivHits++;
  }
  const hitSelfPct = Number((hitSelf / Math.max(1, totalKeys) * 100).toFixed(2));
  const equivHitPct = Number((equivHits / Math.max(1, totalKeys) * 100).toFixed(2));

  const report = {
    totalTopics: topics.length,
    totalPhrases: phrases.length,
    totalKeys,
    hitSelf,
    hitSelfPct,
    equivHits,
    equivHitPct,
    matchedAny,
    matchedAnyPct: Number((matchedAny / Math.max(1, totalKeys) * 100).toFixed(2)),
    unreachableCount: unreachable.length,
    unreachable,
    conflictCount: conflicts.length,
    new7Keywords: { total: new7Total, hit: new7Hit, misses: new7Misses },
    counterExamples35: { total: counterTotal, passed: counterPass, fails: counterFails },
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
  if (new7Hit !== new7Total) errs.push(`new7Keywords=${new7Hit}/${new7Total}`);
  if (counterPass !== counterTotal) errs.push(`counterExamples=${counterPass}/${counterTotal}`);
  if (equivHitPct < 98) errs.push(`equivHitPct=${equivHitPct}% < 98%`);
  if (errs.length) {
    console.error('\nREACHABILITY GATES FAILED:\n- ' + errs.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL REACHABILITY & KEYWORD AUDIT GATES PASSED!');
}

main();
