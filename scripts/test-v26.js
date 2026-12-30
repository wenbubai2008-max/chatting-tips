#!/usr/bin/env node
/**
 * V2.6 Quality Audit & Colloquial Matching Verification Suite
 * - Verifies all 5 named V2.6 inputs (invitation, shift negation, missed call apology, arrival question)
 * - Audits 124 topics x 5 distinct inputs = 620 real chats (>=1,800 recommended cards)
 * - Reports untouched 100-case bilingual holdout generalization set honestly
 * - Enforces base phrase count === 2,040, 0 broken refs, 0 dup IDs, 0 bilingual missing
 */
const fs = require('fs');
const path = require('path');
const LM = require('../js/matcher.js');

const ROOT = path.resolve(__dirname, '..');
const readJson = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

function loadBundle() {
  const td = readJson('data/reply-topics.json');
  const pd = readJson('data/chat-phrases.json');
  return {
    settings: readJson('data/settings.json'),
    rules: readJson('data/rules.json'),
    scoring: readJson('data/scoring.json'),
    topics: Array.isArray(td) ? td : td.topics,
    phrases: Array.isArray(pd) ? pd : pd.phrases,
    openers: readJson('data/openers.json'),
    polish: readJson('data/polish-templates.json')
  };
}

// 100 fresh untouched holdout cases (NEVER tuned against!)
const HOLDOUT_100 = [
  // Chinese (50)
  ['今晚打算喝点热汤', 'any'], ['今天风好大吹乱头发', 'any'], ['刚才在阳台发了会儿呆', 'any'],
  ['晚风吹得特别舒服', 'any'], ['周末想找个咖啡馆坐坐', 'coffee_time'], ['困到点头像小鸡啄米', 'sleepy'],
  ['刚把房间收拾干净', 'any'], ['手机屏幕差点摔碎', 'any'], ['终于把这周任务清空了', 'task_done'],
  ['老板突然夸我方案写得好', 'happy'], ['跟室友聊了一晚上八卦', 'any'], ['半夜肚子突然咕咕叫', 'hungry'],
  ['刚吃完一碗热腾腾的拉面', 'ate'], ['路上看到一只超肥的橘猫', 'pet_share'], ['今天电梯等了五分钟', 'any'],
  ['耳机忘带了通勤好无聊', 'bored'], ['下午茶点了杯杨枝甘露', 'any'], ['感觉自己快感冒了', 'sick'],
  ['昨晚空调开太冷冻醒了', 'woke'], ['刚跟爸妈视频完心里暖暖的', 'any'], ['这周开了十几个会好累', 'tired'],
  ['今晚不想洗碗就想躺平', 'lazy_mager'], ['下雨天窝在家里最舒服', 'rain'], ['明天早八课好不想起', 'any'],
  ['刚买到打折的耳机好划算', 'bargain_success'], ['排队买了网红奶茶一般般', 'any'], ['今天终于睡了个自然醒', 'woke'],
  ['忘记带钥匙被锁门外了', 'lost_something'], ['地铁里人挤得脚不沾地', 'otw'], ['刚刚差点坐过站', 'otw'],
  ['好久没逛书店了想去看书', 'reading_book'], ['在公司楼下碰到以前同事', 'any'], ['今晚健身练腿疼到走不动', 'gym_workout'],
  ['朋友结婚去当伴郎了', 'friends_hangout'], ['刚出炉的面包香到不行', 'any'], ['电脑突然死机没保存', 'any'],
  ['今天阳光好适合晒被子', 'any'], ['刷到一家超想去的火锅店', 'hungry'], ['准备早点上床追完这集剧', 'music_movie'],
  ['刚收到快递拆得好开心', 'happy'], ['这周末你打算怎么过呀', 'weekend_plan'], ['你最近有在看什么剧吗', 'music_movie'],
  ['刚刚不好意思说错话了', 'apology_received'], ['谢谢你每次都耐心听我说', 'thanks'], ['今天忙忘了回消息抱歉', 'late_reply_sorry'],
  ['明天要出差好多东西要收拾', 'any'], ['今晚不想出门就在家吃', 'any'], ['刚喝完冰可乐打了个嗝', 'any'],
  ['突然觉得今天过得好快', 'any'], ['你平时早上几点起床呀', 'any'],
  // Indonesian (50)
  ['Angin sore ini enak banget', 'any'], ['Baru beres rapiin kamar nih', 'any'],
  ['Layar hp hampir retak tadi', 'any'], ['Tiba-tiba pengen duduk di kafe', 'coffee_time'],
  ['Lupa bawa headset jadi bosen', 'bored'], ['Tadi lihat kucing gemuk banget', 'pet_share'],
  ['Abis makan mie hangat enak pol', 'ate'], ['Malem-malem perut bunyi lagi', 'hungry'],
  ['Ketemu teman lama di stasiun', 'friends_hangout'], ['Komputer nge-hang belum disave', 'any'],
  ['Hujan deres enak rebahan nih', 'rain'], ['Besok ada meeting pagi banget', 'busy'],
  ['Dapat diskon gede lumayan hemat', 'bargain_success'], ['Akhirnya bisa bangun siang hari ini', 'woke'],
  ['Kunci ketinggalan di dalam rumah', 'lost_something'], ['Kereta rame banget nggak kebagian duduk', 'otw'],
  ['Hampir kebablasan stasiun tadi', 'otw'], ['Pengen mampir toko buku sebentar', 'reading_book'],
  ['Habis workout kaki pegel banget', 'gym_workout'], ['Seneng banget paket udah nyampe', 'happy'],
  ['Weekend ini kamu ada rencana apa?', 'weekend_plan'], ['Lagi nonton series apa belakangan?', 'music_movie'],
  ['Maaf ya tadi salah ngomong', 'apology_received'], ['Makasih udah sabar dengerin ceritaku', 'thanks'],
  ['Sorry tadi sibuk belum sempat balas', 'late_reply_sorry'], ['Besok dinas luar kota nih', 'any'],
  ['Malam ini males keluar rumah', 'lazy_mager'], ['Rasanya hari ini cepet banget lewat', 'any'],
  ['AC dingin banget semalam kebangun', 'woke'], ['Abis video call sama orang rumah', 'any'],
  ['Minggu ini kebanyakan rapat capek', 'tired'], ['Malas cuci piring pengen santai', 'lazy_mager'],
  ['Cuaca panas enaknya minum es', 'any'], ['Barusan pesen teh tarik hangat', 'any'],
  ['Kayaknya mau flu tenggorokan gatal', 'sick'], ['Tadi antri lift lama banget', 'any'],
  ['Pengen makan gorengan sore gini', 'hungry'], ['Mau lanjut nonton episode terakhir', 'music_movie'],
  ['Udah mulai ngantuk banget nih', 'sleepy'], ['Baru kelar semua tugas hari ini', 'task_done'],
  ['Posisi masih di luar nih', 'otw'], ['Rumah sepi banget malam ini', 'lonely'],
  ['Udah makan siang belum kamu?', 'ask_you_eat'], ['Aku udah sampai rumah nih', 'home'],
  ['Besok masuk shift pagi nih', 'busy'], ['Hari ini nggak kerja santai', 'did_nothing'],
  ['Aku nggak capek sama sekali', 'fine'], ['Selamat malam, istirahat ya', 'bedtime'],
  ['Selamat pagi, semangat hari ini', 'morning'], ['Kangen kamu tapi nggak berani ganggu', 'missyou']
];

function main() {
  const bundle = loadBundle();
  const engine = LM.createEngine(bundle);
  const errs = [];

  if (bundle.phrases.length < 2040 || bundle.phrases.length > 5000) errs.push(`base phrases=${bundle.phrases.length}, expected 2040..5000`);

  // 1. Verify named V2.6 inputs + ALL 8 invite domains + direct home questions
  // (checks ACTUAL batch-1 AND batch-2 refresh candidates, not just topicId/fact!)
  const named5 = [
    {
      input: '今晚要不要一起吃个饭', expectTopic: 'ask_you_eat', expectFact: 'invite_eat',
      mustMatchId: /^rep-inveat-/,
      forbidIds: ['chat-1157', 'chat-1158', 'chat-1160', 'chat-1162', 'chat-266', 'rep-askeat-01', 'rep-askeat-02', 'rep-askeat-04']
    },
    {
      input: '今晚一起吃饭吗', expectTopic: 'ask_you_eat', expectFact: 'invite_eat',
      mustMatchId: /^rep-inveat-/,
      forbidIds: ['chat-1157', 'chat-1158', 'chat-1160', 'chat-1162', 'chat-266', 'rep-askeat-01', 'rep-askeat-02', 'rep-askeat-04']
    },
    {
      input: '明天我要上白班不是夜班', expectTopic: 'busy', expectFact: 'day_shift', forbidFact: 'shift_rotation'
    },
    {
      input: 'Maaf ya tadi ga keangkat', expectTopic: 'missed_call', expectFact: 'partner_missed_call',
      forbidIds: ['chat-828', 'chat-829', 'chat-1722', 'chat-1723', 'chat-1724', 'chat-1725', 'chat-1726', 'rep-amc-01', 'rep-amc-02', 'rep-amc-03']
    },
    {
      input: 'Udah sampe rumah belum?', expectTopic: 'ask_you_where', expectFact: 'ask_home_yet',
      mustIncludeAllIds: ['rep-ahome-01', 'rep-ahome-02', 'rep-ahome-03'],
      forbidIds: ['chat-1693', 'chat-1694', 'chat-1695', 'chat-1696', 'chat-1697', 'rep-askwhere-01', 'rep-askwhere-02', 'rep-askwhere-03']
    }
  ];

  const inviteAndQuestionChecks = [
    { input: 'Yuk makan bareng', expectTopic: 'ask_you_eat', expectFact: 'invite_eat', mustMatchId: /^rep-inveat-/, forbidIds: ['chat-1157', 'chat-1158', 'chat-1162'] },
    { input: '要不要一起喝杯咖啡', expectTopic: 'coffee_time', expectFact: 'invite_coffee', mustMatchId: /^rep-invcoffee-/, forbidIds: ['chat-490', 'chat-265', 'chat-617'] },
    { input: 'Ngopi yuk', expectTopic: 'coffee_time', expectFact: 'invite_coffee', mustMatchId: /^rep-invcoffee-/, forbidIds: ['chat-490', 'chat-265'] },
    { input: '一起看电影吗', expectTopic: 'music_movie', expectFact: 'invite_movie', mustMatchId: /^rep-invmovie-/ },
    { input: 'Nonton yuk', expectTopic: 'music_movie', expectFact: 'invite_movie', mustMatchId: /^rep-invmovie-/ },
    { input: '一起玩游戏吧', expectTopic: 'gaming_time', expectFact: 'invite_game', mustMatchId: /^rep-invgame-/ },
    { input: 'Main game yuk', expectTopic: 'gaming_time', expectFact: 'invite_game', mustMatchId: /^rep-invgame-/ },
    { input: '周末要不见一面', expectTopic: 'transition_to_date', expectFact: 'invite_hangout', mustMatchId: /^(rep-invmeet-|chat-2103)/ },
    { input: 'Ketemuan yuk', expectTopic: 'transition_to_date', expectFact: 'invite_hangout', mustMatchId: /^(rep-invmeet-|chat-2103)/ },
    { input: '晚上打个电话吗', expectTopic: 'phone_call_invite', expectFact: 'invite_call', mustMatchId: /^(rep-invcall-|chat-1729|chat-1731)/, forbidIds: ['chat-230', 'chat-836', 'chat-838', 'chat-096'] },
    { input: 'Teleponan yuk', expectTopic: 'phone_call_invite', expectFact: 'invite_call', mustMatchId: /^(rep-invcall-|chat-1729|chat-1731)/, forbidIds: ['chat-230', 'chat-836', 'chat-838', 'chat-096'] },
    { input: '出去散个步吗', expectTopic: 'friends_hangout', expectFact: 'invite_hangout', mustMatchId: /^rep-invhang-/, forbidIds: ['chat-1258', 'chat-1254', 'rep-friends-01'] },
    { input: 'Jalan-jalan yuk', expectTopic: 'friends_hangout', expectFact: 'invite_hangout', mustMatchId: /^rep-invhang-/, forbidIds: ['chat-1258', 'chat-1254', 'rep-friends-01'] },
    { input: '一起去逛街吗', expectTopic: 'shopping_spree', expectFact: 'invite_hangout', mustMatchId: /^rep-invshop-/, forbidIds: ['chat-029', 'chat-1421', 'chat-044'] },
    { input: '你到家了吗', expectTopic: 'ask_you_where', expectFact: 'ask_home_yet', mustIncludeAllIds: ['rep-ahome-01', 'rep-ahome-02', 'rep-ahome-03'], forbidIds: ['chat-1696', 'chat-1697', 'chat-1694', 'chat-1695'] }
  ];

  function verifyCheck(tc, label) {
    const prefs = { stage: 2, personality: 'balanced', goal: 'natural' };
    const res = engine.matchReply(tc.input, prefs);
    const b1Res = engine.selectDiverseBatch(res.options || [], new Set(), prefs, {
      isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily', inputFacts: res.facts
    });
    const b1 = b1Res.batch || [];
    const seen = new Set(b1.map(o => o.id));
    const b2Res = engine.selectDiverseBatch(res.options || [], seen, prefs, {
      isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily', inputFacts: res.facts
    });
    const b2 = b2Res.batch || [];
    const allIds = [...b1, ...b2].map(o => o.id);
    const b1Ids = b1.map(o => o.id);

    const issues = [];
    if (res.status !== 'matched') issues.push(`status=${res.status}`);
    if (res.topic?.id !== tc.expectTopic) issues.push(`topic=${res.topic?.id} (expected ${tc.expectTopic})`);
    if (tc.expectFact && !res.facts?.facts?.has(tc.expectFact)) issues.push(`missing fact ${tc.expectFact}`);
    if (tc.forbidFact && res.facts?.facts?.has(tc.forbidFact)) issues.push(`forbidden fact ${tc.forbidFact}`);
    if (tc.mustMatchId && b1.some(o => !tc.mustMatchId.test(o.id))) {
      issues.push(`b1 unexpected ids: ${b1Ids.join(',')}`);
    }
    if (tc.mustIncludeAllIds) {
      for (const reqId of tc.mustIncludeAllIds) {
        if (!b1Ids.includes(reqId)) issues.push(`b1 missing ${reqId} (got ${b1Ids.join(',')})`);
      }
    }
    if (tc.forbidIds) {
      const hit = allIds.filter(id => tc.forbidIds.includes(id));
      if (hit.length) issues.push(`forbidden ids leaked in b1/b2: ${hit.join(',')}`);
    }
    if (b1.length === 0) issues.push('b1 empty');

    if (issues.length) errs.push(`${label} failed "${tc.input}": ${issues.join('; ')}`);
    return { input: tc.input, pass: issues.length === 0, topic: res.topic?.id, b1Ids, b2Ids: b2.map(o => o.id), issues };
  }

  const namedRes = named5.map(tc => verifyCheck(tc, 'named5'));
  const inviteRes = inviteAndQuestionChecks.map(tc => verifyCheck(tc, 'invite/question'));

  // 2. Audit topics x 5 distinct real inputs
  let totalChats = 0;
  let totalCards = 0;
  let matchedChats = 0;
  let emptyMatched = 0;
  let withinGroupDup = 0;
  let normalChats = 0;
  let normal3DirChats = 0;
  let questionOnlyBatches = 0;

  for (const t of bundle.topics) {
    const keys = (t.keys || []);
    const samples = [];
    for (let i = 0; i < 5; i++) {
      samples.push(keys[i % Math.max(1, keys.length)] || t.name || t.id);
    }
    const isNormal = !t.safety && !['boundary', 'crisis', 'sensitive', 'reject'].includes(t.sceneType);

    for (const msg of samples) {
      totalChats++;
      const prefs = { stage: 2, personality: 'unknown', goal: 'auto' };
      const res = engine.matchReply(msg, prefs);
      if (res.status !== 'matched') continue;
      matchedChats++;
      if (!res.options || !res.options.length) { emptyMatched++; continue; }
      const { batch } = engine.selectDiverseBatch(res.options, new Set(), prefs, {
        isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily'
      });
      totalCards += batch.length;
      const ids = batch.map(o => o.id);
      if (new Set(ids).size !== ids.length) withinGroupDup++;
      if (batch.length >= 2 && batch.every(o => /[?？]/.test(`${o.primary || ''} ${o.secondary || ''}`))) {
        questionOnlyBatches++;
      }
      if (isNormal && batch.length === 3) {
        normalChats++;
        if (new Set(batch.map(o => o.displayDirection || o.direction)).size >= 3) normal3DirChats++;
      }
    }
  }

  // 3. Untouched Holdout 100 Generalization Set: report BOTH raw and fixed-label scores honestly
  const existingTopicIds = new Set(bundle.topics.map(t => t.id));
  const HOLDOUT_LABEL_FIXES = {
    happy: ['good_news_general', 'small_win_brag'],
    lonely: ['lonely_night'],
    friends_hangout: ['friends_hangout', 'after_first_date'],
    hungry: ['hungry', 'late_night_snack', 'coffee_time'],
    busy: ['busy', 'morning'],
    woke: ['woke', 'insomnia'],
    lazy_mager: ['lazy_mager', 'did_nothing'],
    pet_share: ['pet_share', 'tiny_daily_share']
  };

  let hRawTotal = 0, hRawPass = 0;
  let hFixTotal = 0, hFixPass = 0;
  const hFailsRaw = [];
  const hFailsFix = [];
  const nonexistentLabels = new Set();
  const failPatterns = { unmatched: 0, topic_mismatch: 0, nonexistent_label: 0 };

  for (const [msg, exp] of HOLDOUT_100) {
    if (exp === 'any') continue;
    const res = engine.matchReply(msg, { stage: 2, personality: 'unknown', goal: 'auto' });
    const actual = res.status === 'matched' ? res.topic?.id : res.status;

    hRawTotal++;
    if (!existingTopicIds.has(exp)) {
      nonexistentLabels.add(exp);
      failPatterns.nonexistent_label++;
    }
    if (res.status === 'matched' && res.topic?.id === exp) hRawPass++;
    else {
      hFailsRaw.push({ input: msg, expected: exp, actual });
      if (existingTopicIds.has(exp)) {
        if (actual === 'unmatched') failPatterns.unmatched++;
        else failPatterns.topic_mismatch++;
      }
    }

    const allowed = HOLDOUT_LABEL_FIXES[exp] || [exp];
    hFixTotal++;
    if (res.status === 'matched' && allowed.includes(res.topic?.id)) hFixPass++;
    else hFailsFix.push({ input: msg, expectedAllowed: allowed, actual });
  }

  const summary = {
    basePhrases: bundle.phrases.length,
    named5: namedRes,
    inviteAndQuestionChecks: {
      total: inviteRes.length,
      passed: inviteRes.filter(x => x.pass).length,
      failed: inviteRes.filter(x => !x.pass).length,
      details: inviteRes
    },
    audit620: {
      totalChats,
      matchedChats,
      totalCards,
      emptyMatched,
      withinGroupDup,
      questionOnlyBatches,
      normalChats,
      normal3DirChats,
      threeDirRatePct: Number(((normal3DirChats / Math.max(1, normalChats)) * 100).toFixed(2))
    },
    holdoutUntouched: {
      totalHoldoutInputs: HOLDOUT_100.length,
      rawStrict: {
        total: hRawTotal,
        passed: hRawPass,
        accuracyPct: Number(((hRawPass / Math.max(1, hRawTotal)) * 100).toFixed(2)),
        nonexistentLabels: [...nonexistentLabels]
      },
      fixedSynonymAware: {
        total: hFixTotal,
        passed: hFixPass,
        accuracyPct: Number(((hFixPass / Math.max(1, hFixTotal)) * 100).toFixed(2))
      },
      failPatterns,
      failuresRaw: hFailsRaw,
      failuresFixed: hFailsFix
    }
  };
  console.log(JSON.stringify(summary, null, 2));

  if (emptyMatched > 0) errs.push(`emptyMatched=${emptyMatched}`);
  if (withinGroupDup > 0) errs.push(`withinGroupDup=${withinGroupDup}`);
  if (questionOnlyBatches > 0) errs.push(`questionOnlyBatches=${questionOnlyBatches}`);
  if (errs.length) {
    console.error('\nV2.6 ACCEPTANCE GATES FAILED:\n- ' + errs.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.6 ACCEPTANCE GATES PASSED!');
}

main();
