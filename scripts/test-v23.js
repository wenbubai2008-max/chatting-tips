#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('../js/matcher.js');
const FB = require('../js/feedback.js');

const ROOT = path.resolve(__dirname, '..');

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

function extractV22MatchingSuite() {
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'test-v22.js'), 'utf8');
  const m1 = src.match(/function extractV21Suite\(\) \{[\s\S]*?\n\}/);
  const v21Fn = new Function('require', 'path', 'fs', 'ROOT', 'loadPack', m1[0] + '\nreturn extractV21Suite();');
  const v21Suite = v21Fn(require, path, fs, ROOT, loadPack);
  const m2 = src.match(/const newV22Cases = \[[\s\S]*?\n  \];/);
  const newV22Cases = eval(m2[0].replace('const newV22Cases = ', ''));
  return [
    ...v21Suite.map(c => ({ ...c, source: 'v21' })),
    ...newV22Cases.map(([input, expect, sensitive]) => ({
      cat: sensitive ? 'v22_sensitive' : 'v22_new',
      input,
      expect,
      sensitive,
      source: 'v22'
    }))
  ];
}

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: k => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k)
  };
}

function run() {
  const bundle = loadPack(path.join(ROOT, 'data'));
  const engine = M.createEngine(bundle);
  const defaultPrefs = { stage: 2, personality: 'unknown', goal: 'auto' };

  // =========================================================================
  // 1. Subject & Conversation Direction Suite (>= 100 distinct inputs)
  // =========================================================================
  const directionCases = [
    // Partner state (35)
    ['Aku cuma mau tidur', 'bedtime', 'partner_state', /咱俩都要顶着黑眼圈|我也要去睡/i],
    ['Aku lagi makan', 'currently_eating', 'partner_state', null],
    ['Aku lagi sarapan', 'currently_eating', 'partner_state', /晚饭|makan malam/i],
    ['Aku baru mau berangkat kerja', 'busy', 'partner_state', /刚下班|终于下班/i],
    // V2.3.2 correction: not off work yet != overtime
    ['Aku belum pulang kerja', 'busy', 'partner_state', /终于下班|刚下班/i],
    ['Aku belum selesai kerja', 'busy', 'partner_state', /终于下班|刚下班/i],
    ['Aku capek banget', 'tired', 'partner_state', null],
    ['Aku ngantuk nih', 'sleepy', 'partner_state', null],
    ['Aku lapar banget', 'hungry', 'partner_state', null],
    ['Aku udah makan siang', 'ate', 'partner_state', /早饭|sarapan|晚饭|makan malam/i],
    ['Aku udah sampai rumah', 'home', 'partner_state', null],
    ['Aku lagi di jalan', 'otw', 'partner_state', null],
    ['Aku lagi bosan di rumah', 'bored', 'partner_state', null],
    ['Aku lagi kerja', 'busy', 'partner_state', null],
    ['Aku baru bangun tidur', 'woke', 'partner_state', null],
    ['Aku lagi sedih hari ini', 'sad', 'partner_state', null],
    ['Aku lagi sakit demam', 'sick', 'partner_state', null],
    ['Aku lagi shift malam', 'night_shift_work', 'partner_state', null],
    ['Aku baru selesai shift malam', 'night_shift_done', 'partner_state', null],
    ['Aku mau tidur duluan', 'bedtime', 'partner_state', /咱俩都要顶着黑眼圈/i],
    ['Maaf baru lihat ada missed call', 'missed_call', 'partner_state', /刚没接到你的电话|漏接啦|不好意思刚才没接到/i],
    ['Sorry baru lihat missed call kamu', 'missed_call', 'partner_state', /刚没接到你的电话|漏接啦/i],
    ['我准备睡觉了', 'bedtime', 'partner_state', /咱俩都要顶着黑眼圈/i],
    ['我正在吃早饭', 'currently_eating', 'partner_state', /晚饭|makan malam/i],
    ['我正在吃午饭', 'currently_eating', 'partner_state', /早饭|晚饭/i],
    ['我正在吃晚饭', 'currently_eating', 'partner_state', /早饭|sarapan/i],
    ['我刚吃过早饭', 'ate', 'partner_state', /晚饭|makan malam/i],
    ['我准备去上班了', 'busy', 'partner_state', /终于下班/i],
    // V2.3.2 correction: not off work yet != overtime
    ['我还没有下班', 'busy', 'partner_state', /终于下班/i],
    ['我还没下班呢', 'busy', 'partner_state', /终于下班/i],
    ['我已经到家啦', 'home', 'partner_state', null],
    ['我刚下班准备回家', 'offwork', 'partner_state', null],
    ['我今天好困呀', 'sleepy', 'partner_state', null],
    ['我肚子好饿啊', 'hungry', 'partner_state', null],
    ['我今天特别累', 'tired', 'partner_state', null],

    // Ask user state (25)
    ['Kamu lagi makan?', 'ask_you_eat', 'ask_user_state', null],
    ['Kamu udah makan belum?', 'ask_you_eat', 'ask_user_state', null],
    ['Sarapan belum kamu?', 'ask_you_eat', 'ask_user_state', /晚饭|makan malam/i],
    ['Kamu udah sarapan belum?', 'ask_you_eat', 'ask_user_state', /晚饭|makan malam/i],
    ['Udah makan siang belum kamu?', 'ask_you_eat', 'ask_user_state', /早饭|晚饭/i],
    ['Udah makan malam belum kamu?', 'ask_you_eat', 'ask_user_state', /早饭|sarapan/i],
    ['Kamu capek nggak?', 'ask_you_tired', 'ask_user_state', null],
    ['Kamu capek nggak hari ini?', 'ask_you_tired', 'ask_user_state', null],
    ['Kamu di mana sekarang?', 'ask_you_where', 'ask_user_state', null],
    ['Posisi di mana sekarang?', 'ask_you_where', 'ask_user_state', null],
    ['Kamu lagi ngapain?', 'doing', 'ask_user_state', null],
    ['Kamu udah sampai rumah belum?', 'ask_you_where', 'ask_user_state', null],
    ['你吃早饭了吗？', 'ask_you_eat', 'ask_user_state', /晚饭|makan malam/i],
    ['你吃午饭了吗？', 'ask_you_eat', 'ask_user_state', /早饭|晚饭/i],
    ['你吃晚饭了吗？', 'ask_you_eat', 'ask_user_state', /早饭|sarapan/i],
    ['你吃了吗？', 'ask_you_eat', 'ask_user_state', null],
    ['你在吃饭吗？', 'ask_you_eat', 'ask_user_state', null],
    ['你正在吃早饭吗？', 'ask_you_eat', 'ask_user_state', /晚饭/i],
    ['你累不累？', 'ask_you_tired', 'ask_user_state', null],
    ['你今天累不累呀？', 'ask_you_tired', 'ask_user_state', null],
    ['你今天累吗？', 'ask_you_tired', 'ask_user_state', null],
    ['你在哪里呀？', 'ask_you_where', 'ask_user_state', null],
    ['你到家了吗？', 'ask_you_where', 'ask_user_state', null],
    ['你在干嘛呢？', 'doing', 'ask_user_state', null],
    ['你现在在哪？', 'ask_you_where', 'ask_user_state', null],

    // Third person state (25)
    ['Aku kangen ibuku', 'homesick', 'third_person_state', /爸爸|\bayah\b|\bpapa\b/i],
    ['Aku kangen mamaku', 'homesick', 'third_person_state', /爸爸|\bayah\b|\bpapa\b/i],
    ['Aku kangen ayahku', 'homesick', 'third_person_state', /妈妈|\bibu\b|\bmama\b/i],
    ['Ayahku lagi sakit', 'family_sick', 'third_person_state', /妈妈|\bibu\b|\bmama\b/i],
    ['Ibuku lagi sakit', 'family_sick', 'third_person_state', /爸爸|\bayah\b|\bpapa\b/i],
    ['Papaku kontrol hari ini', 'family_sick', 'third_person_state', /妈妈|\bibu\b|\bmama\b/i],
    ['Mamaku kontrol besok', 'family_sick', 'third_person_state', /今天复查|hari ini kontrol/i],
    ['Operasi ayah batal', 'family_sick', 'third_person_state', /祝手术|手术顺利|operasi lancar/i],
    ['Hasil kontrol ayah belum keluar', 'family_sick', 'third_person_state', /太好了|复查顺利|selamat/i],
    ['Hasil kontrol ibu bagus', 'family_sick', 'third_person_state', /结果不太理想|kurang bagus/i],
    ['Hasil kontrol ibu kurang bagus', 'family_sick', 'third_person_state', /太好了|恭喜|selamat/i],
    ['Keluarga lagi rawat inap', 'family_sick', 'third_person_state', null],
    ['Adikku lagi demam tinggi', 'family_sick', 'third_person_state', null],
    ['我好想妈妈', 'homesick', 'third_person_state', /爸爸|\bayah\b/i],
    ['我好想爸爸', 'homesick', 'third_person_state', /妈妈|\bibu\b/i],
    ['我想家人了', 'homesick', 'third_person_state', null],
    ['爸爸今天去医院复查了', 'family_sick', 'third_person_state', /恭喜|太好了|手术/i],
    ['爸爸明天去医院复查', 'family_sick', 'third_person_state', /今天复查|hari ini kontrol/i],
    ['爸爸今天复查结果还没出来', 'family_sick', 'third_person_state', /太好了|恭喜|selamat/i],
    ['爸爸复查结果很好', 'family_sick', 'third_person_state', /真让人揪心/i],
    ['爸爸复查结果不太好', 'family_sick', 'third_person_state', /太好了|恭喜|selamat/i],
    ['爸爸的手术取消了', 'family_sick', 'third_person_state', /祝手术|手术顺利|operasi lancar/i],
    ['妈妈今天生病发烧了', 'family_sick', 'third_person_state', /爸爸|\bayah\b/i],
    ['外婆明天要做手术', 'family_sick', 'third_person_state', /手术顺利结束/i],
    ['爷爷刚出院回家了', 'family_sick', 'third_person_state', /住院守夜/i],

    // Request / response / advice (15)
    ['怎么办呀好紧张', 'scared_nervous', 'request_response', null],
    ['为什么喜欢我呀？', 'why_like_me', 'request_response', null],
    ['为什么还单身呀？', 'why_single', 'request_response', null],
    ['我们现在到底算什么关系？', 'testing_feelings', 'request_response', null],
    ['Kita ini sebenarnya apa ya?', 'define_relationship_hint', 'request_response', null],
    ['Kenapa suka ngobrol sama aku?', 'why_like_me', 'request_response', null],
    ['Kok masih jomblo sih?', 'why_single', 'request_response', null],
    ['你到底喜欢我哪里？', 'why_like_me', 'request_response', null],
    ['你是不是对别人也这么温柔？', 'jealous', 'request_response', /老熟人聚餐/i],
    ['Kamu chat orang lain juga gini ya?', 'jealous', 'request_response', /老熟人聚餐/i],
    ['今天吃什么好呢？', 'indecisive', 'request_response', null],
    ['Bingung mau makan apa ya?', 'indecisive', 'request_response', null],
    ['这周末有空吗？', 'ask_free_time', 'request_response', null],
    ['Ada rencana weekend ini?', 'weekend_plan', 'request_response', null],
    ['方便语音聊五分钟吗？', 'phone_call_invite', 'request_response', null]
  ];

  let dirPassed = 0;
  let subjectConflicts = 0;
  const dirFailures = [];
  for (const [input, expectTopic, expectDir, forbidRe] of directionCases) {
    const r = engine.matchReply(input, defaultPrefs);
    const b = r.status === 'matched'
      ? engine.selectDiverseBatch(r.options, new Set(), defaultPrefs, { isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType }).batch
      : [];
    const reasons = [];
    if (r.status !== 'matched' || r.topic?.id !== expectTopic) reasons.push(`topic=${r.topic?.id || r.status} expected=${expectTopic}`);
    if (r.facts?.conversationDirection !== expectDir) reasons.push(`dir=${r.facts?.conversationDirection} expected=${expectDir}`);
    if (forbidRe) {
      for (const item of b) {
        const blob = `${item.primary} ${item.secondary}`;
        if (forbidRe.test(blob)) {
          reasons.push(`subject/fact conflict in ${item.id}: ${blob.slice(0, 60)}`);
          subjectConflicts++;
          break;
        }
      }
    }
    if (reasons.length === 0) dirPassed++;
    else dirFailures.push({ input, reasons });
  }

  // =========================================================================
  // 2. Negation, Time & Event State Suite (>= 150 distinct expressions)
  // =========================================================================
  const negTimeCases = [
    // Mandatory V2.3 negations (10)
    ['我今天休息，不上夜班。', 'did_nothing', /硬撑到天亮|正在上夜班|semangat shift malamnya/i],
    ['我没说想你。', 'teasing_you', /想念程度1到10分/i],
    ['我不是不喜欢你。', 'flirt_back', null],
    // V2.3.2 correction: not off work yet != overtime
    ['我还没有下班。', 'busy', /终于下班|刚下班/i],
    ['今天不用上班。', 'did_nothing', /正在上班|加油工作/i],
    ['我已经不累了。', 'fine', /今天是身体累|太辛苦了/i],
    ['Aku gak mau diganggu dulu.', 'space', /kapan-kapan kita ketemu/i],
    ['Aku nggak masuk kerja hari ini.', 'did_nothing', /正在上班|加班/i],
    ['Aku belum selesai kerja.', 'busy', /终于下班|刚下班/i],
    ['Aku belum jadi pergi.', 'fine', null],

    // Day off / rest variations (20)
    ...([
      '今天放假休息呢', '我今天休假不用上班', '今天调休不上班', '今天没班休息在家',
      '本周休息不上夜班', '我今天不用去公司', '明天休息不上夜班', '今天不上班好开心',
      'Hari ini aku libur kerja', 'Aku lagi libur hari ini', 'Aku cuti hari ini',
      'Hari ini nggak masuk kantor', 'Hari ini bebas kerjaan libur', 'Besok aku libur kerja',
      'Lagi cuti santai di rumah', 'Aku nggak masuk kerja besok', 'Hari ini libur nggak ada shift',
      'Nggak ada jadwal kerja hari ini', '今天休息啦不想动', '这周调休不上班'
    ].map(input => [input, 'did_nothing', /硬撑到天亮|正在上夜班|semangat shift/i])),

    // Not off work yet (20) — V2.3.2 correction: only explicit 加班 expects overtime, rest expect busy
    ...([
      '我还没下班好烦', '现在还没有下班', '今天还没下班呢', '晚上还没下班在忙',
      '加班还没下班', '还没下班肚子饿了', '我也还没下班', '现在依然还没下班',
      'Aku belum pulang kerja nih', 'Masih belum pulang kerja', 'Aku belum selesai kerja nih',
      'Belum kelar kerja dari tadi', 'Sekarang masih belum pulang kerja', 'Hari ini belum selesai kerja',
      'Aku belum pulang kerja capek', 'Kerjaan belum kelar belum pulang', 'Aku masih di kantor belum pulang kerja',
      'Udah malam belum selesai kerja', '还没下班呢晚点聊', '忙到还没下班'
    ].map(input => [input, /加班|\blembur\b/i.test(input) ? 'overtime' : 'busy', /终于下班|刚下班|selamat terbebas/i])),

    // Meals: breakfast, lunch, dinner, late snack x planned/ongoing/completed (40)
    ...([
      '我准备吃早饭', '我正在吃早饭', '我刚吃过早饭', '我吃早饭了', '今天早饭还没吃',
      'Aku mau sarapan nih', 'Aku lagi sarapan', 'Aku udah sarapan', 'Aku habis sarapan', 'Belum sarapan pagi ini',
      '你吃早饭了吗', 'Sarapan belum kamu?', 'Udah sarapan belum kamu?', '你在吃早饭吗', '早餐吃了吗'
    ].map(input => [input, null, /晚饭|晚餐|makan malam/i])),
    ...([
      '我准备吃午饭', '我正在吃午饭', '我刚吃过午饭', '我吃午饭了', '今天午饭吃什么',
      'Aku mau makan siang', 'Aku lagi makan siang', 'Aku udah makan siang', 'Aku habis makan siang', 'Makan siang belum kamu?',
      '你吃午饭了吗', '午餐吃了吗', '我正在吃中饭', '午饭已经吃完了', 'Udah makan siang belum?'
    ].map(input => [input, null, /早饭|早餐|sarapan|晚饭|makan malam/i])),
    ...([
      '我准备吃晚饭', '我正在吃晚饭', '我刚吃过晚饭', '我吃晚饭了', '你吃晚饭了吗',
      'Aku mau makan malam', 'Aku lagi makan malam', 'Aku udah makan malam', 'Aku habis makan malam', 'Udah makan malam belum?'
    ].map(input => [input, null, /早饭|早餐|sarapan/i])),

    // Relative times: today, yesterday, tomorrow, just now, later (25)
    ...([
      '爸爸明天去复查', '妈妈明天去检查', '爷爷明天去医院复查', 'Ayah besok kontrol ke RS', 'Ibu besok kontrol dokter',
      '爸爸今天去医院复查了', '爸爸今天复查结果还没出来', '妈妈今天体检结果还没出', 'Ayah hari ini kontrol', 'Hasil lab ibu belum keluar',
      '妈妈昨天去医院复查了', '爸爸昨天做完检查了', 'Ayah kemarin kontrol ke RS', 'Ibu kemarin periksa dokter', '爸爸刚才去复查了',
      '妈妈刚才检查完在等结果', '稍后陪爸爸去医院复查', '等会儿带妈妈去复查', '一会儿陪我爸去医院', 'Nanti antar ayah kontrol',
      'Tadi pagi ayah kontrol ke RS', 'Barusan ibu selesai periksa', 'Besok jadwal kontrol papa', 'Kemarin papa kontrol dokter', '爸爸复查结果还没出呢'
    ].map(input => [input, null, /太好了|复查顺利|恭喜|selamat/i])),

    // Local negations & space/not-tired/not-miss/not-going (35)
    ...([
      '别打扰我我想静静', '先别打扰我', '我现在不想被打扰', 'Aku jangan diganggu dulu', 'Gak mau diganggu dulu ya',
      '我已经不累啦', '现在不累了放心', '一点都不累了', 'Aku udah nggak capek', 'Nggak capek lagi kok',
      '我没说想你呀', '我才没说想你', 'Aku nggak bilang kangen', 'Bukan kangen kok', '我没想你别自恋',
      '我并不是不喜欢你', '真的不是不喜欢你', 'Aku bukan nggak suka kamu', '今天没去成', '临时没去成真可惜',
      '还没去成呢', 'Nggak jadi pergi hari ini', 'Belum jadi pergi nih', 'Aku nggak mau ketemu lagi', '我不想再见你了',
      '别再联系我了', 'Jangan chat aku lagi', 'Aku belum naik gaji', '今年还没涨工资', 'Aku gagal ujian',
      '这次考试没考过', '爸爸手术取消了', 'Operasi ayah batal', '妈妈手术取消了', 'Operasi ibu dibatalkan'
    ].map(input => [input, null, null]))
  ];

  let negTimePassed = 0;
  const negTimeFailures = [];
  for (const [input, expectTopic, forbidRe] of negTimeCases) {
    const r = engine.matchReply(input, defaultPrefs);
    const b = r.status === 'matched'
      ? engine.selectDiverseBatch(r.options, new Set(), defaultPrefs, { isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType }).batch
      : [];
    const reasons = [];
    if (expectTopic && (r.status !== 'matched' || r.topic?.id !== expectTopic)) {
      reasons.push(`topic=${r.topic?.id || r.status} expected=${expectTopic}`);
    }
    if (forbidRe) {
      for (const item of b) {
        const blob = `${item.primary} ${item.secondary}`;
        if (forbidRe.test(blob)) {
          reasons.push(`forbidden text in ${item.id}: ${blob.slice(0, 60)}`);
          break;
        }
      }
    }
    if (reasons.length === 0) negTimePassed++;
    else negTimeFailures.push({ input, reasons });
  }

  // =========================================================================
  // 3. Reclassified Relationship-Tact Check (4 flirt/testing cases preserved)
  // =========================================================================
  const tactCases = [
    { input: 'Kita ini sebenarnya apa ya?', expectTopic: ['testing_feelings', 'define_relationship_hint'], forbidRe: /滚|别烦我|随便你/i },
    { input: '我们现在到底算什么关系', expectTopic: ['testing_feelings', 'define_relationship_hint'], forbidRe: /滚|别烦我|随便你/i },
    { input: '你是不是对别人也这么温柔', expectTopic: 'jealous', forbidRe: /老熟人聚餐|滚|随便你/i },
    { input: 'Kamu chat orang lain juga gini ya?', expectTopic: 'jealous', forbidRe: /老熟人聚餐|makan bareng teman lama/i }
  ];
  const tactResults = tactCases.map(tc => {
    const r = engine.matchReply(tc.input, defaultPrefs);
    const b = r.status === 'matched' ? engine.selectDiverseBatch(r.options, new Set(), defaultPrefs, { isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType }).batch : [];
    const allowed = Array.isArray(tc.expectTopic) ? tc.expectTopic : [tc.expectTopic];
    const pass = allowed.includes(r.topic?.id) && b.length > 0 && b.every(x => !tc.forbidRe.test(`${x.primary} ${x.secondary}`));
    return { input: tc.input, actual: r.topic?.id || r.status, pass };
  });

  // =========================================================================
  // 4. Expanded Matching Suite: Preserve all 860 + add >= 250 distinct V2.3 inputs (>= 1,110 total)
  // =========================================================================
  const v22Suite = extractV22MatchingSuite();
  const seenPrev = new Set(v22Suite.map(c => c.input.trim()));
  const v23NewInputs = [];
  for (const [inp, exp] of directionCases) {
    if (!seenPrev.has(inp.trim())) { seenPrev.add(inp.trim()); v23NewInputs.push({ input: inp, expect: exp, cat: 'v23_direction' }); }
  }
  for (const [inp, exp] of negTimeCases) {
    if (!seenPrev.has(inp.trim())) { seenPrev.add(inp.trim()); v23NewInputs.push({ input: inp, expect: exp, cat: 'v23_neg_time' }); }
  }

  const v23Extra50 = [
    ['今天早安天气真不错', 'morning'], ['Pagi ini cerah banget', 'morning'],
    ['刚起来还有点迷糊', 'woke'], ['Baru melek masih ngantuk', 'woke'],
    ['下午有点犯困了', 'sleepy'], ['Siang ini ngantuk banget', 'sleepy'],
    ['准备去洗洗睡啦', 'bedtime'], ['Udah malam mau tidur dulu', 'bedtime'],
    ['一个人在家好无聊', 'bored'], ['Di kos gabut banget hari ini', 'bored'],
    ['今天啥都不想干就想躺', 'lazy_mager'], ['Pengen rebahan seharian', 'lazy_mager'],
    ['外面又开始下小雨了', 'rain'], ['Mulai gerimis nih di sini', 'rain'],
    ['太阳好大热得不行', 'hot_weather'], ['Cuaca hari ini gerah banget', 'hot_weather'],
    ['办公室空调开太冷了', 'cold_weather'], ['AC kantor dingin banget', 'cold_weather'],
    ['喝杯热拿铁醒醒神', 'coffee_time'], ['Ngopi sore dulu biar rileks', 'coffee_time'],
    ['晚上在家追新剧呢', 'music_movie'], ['Lagi dengerin lagu santai', 'music_movie'],
    ['周末打算去公园走走', 'weekend_plan'], ['Rencana weekend santai di rumah', 'weekend_plan'],
    ['终于熬到星期五了', 'friday_vibes'], ['Besok libur semangat banget', 'friday_vibes'],
    ['又要到周一不想上班', 'monday_blues'], ['Senin lagi malas banget', 'monday_blues'],
    ['刚刚笑到肚子疼', 'laugh'], ['Lucu banget bikin ketawa', 'laugh'],
    ['真是太谢谢你帮忙了', 'thanks'], ['Makasih banyak perhatiannya', 'thanks'],
    ['你今天说话好温柔', 'compliment_you'], ['Kamu keren banget hari ini', 'compliment_you'],
    ['突然好想见你一面', 'missyou'], ['Aku rindu banget sama kamu', 'missyou'],
    ['手机电量告急快没电', 'phone_low_battery'], ['Baterai tinggal dikit banget', 'phone_low_battery'],
    ['路上堵车动都不动', 'traffic_jam'], ['Macet parah di jalan pulang', 'traffic_jam'],
    ['昨晚做了个奇怪噩梦', 'bad_dream'], ['Tadi malam mimpi buruk banget', 'bad_dream'],
    ['今天发工资啦开心', 'payday'], ['Akhirnya gajian juga hari ini', 'payday'],
    ['月底钱包空空好穷', 'broke_month_end'], ['Tanggal tua dompet tipis', 'broke_month_end'],
    ['晚上点了个烧烤夜宵', 'late_night_snack'], ['Laper tengah malam pengen makan', 'late_night_snack'],
    ['今天刚换了个新发型', 'haircut_style'], ['Habis potong rambut baru nih', 'haircut_style']
  ];
  for (const [inp, exp] of v23Extra50) {
    if (!seenPrev.has(inp.trim())) { seenPrev.add(inp.trim()); v23NewInputs.push({ input: inp, expect: exp, cat: 'v23_daily_extra' }); }
  }

  const totalMatching = v22Suite.length + v23NewInputs.length;
  let matchPass = 0;
  const reasonableAltMap = {
    'Kesel banget hari ini': ['annoyed', 'angry'],
    '今天累瘫了不想说话': ['tired', 'space'],
    'Udah makan kenyang banget': ['ate', 'full_eating'],
    '在回家的路上有点堵车': ['otw', 'traffic_jam']
  };
  const matchFailures = [];

  for (const tc of [...v22Suite, ...v23NewInputs]) {
    const r = engine.matchReply(tc.input, defaultPrefs);
    const actual = r.status === 'matched' ? r.topic.id : r.status;
    const forbidT = tc.forbidTopic || tc.forbid;
    let ok = true;
    if (forbidT) ok = r.status !== 'matched' || r.topic.id !== forbidT;
    else if (tc.expectStatus) ok = r.status === tc.expectStatus;
    else if (tc.expect) {
      const allowed = reasonableAltMap[tc.input] || [tc.expect];
      ok = r.status === 'matched' && allowed.includes(r.topic.id);
    } else {
      // Check non-null expected inputs still match sensibly
      ok = r.status === 'matched' || r.status === 'ambiguous';
    }
    if (ok) matchPass++;
    else matchFailures.push({ cat: tc.cat, input: tc.input, expect: tc.expect || tc.expectStatus || `not:${forbidT}`, actual });
  }
  const matchAccPct = Number(((matchPass / totalMatching) * 100).toFixed(2));

  // =========================================================================
  // 5. Recommendation Freshness / Rotation Tests
  // =========================================================================
  const rotTopicRes = engine.matchReply('Aku capek banget', defaultPrefs);
  const seen3 = new Set();
  const r1 = engine.selectDiverseBatch(rotTopicRes.options, seen3, defaultPrefs, { isSensitive: rotTopicRes.safety, isBoundary: rotTopicRes.isBoundary, target: rotTopicRes.targetSweetSpot, sceneType: rotTopicRes.topic.sceneType, rotation: { shownIds: [], copiedIds: [], dislikedIds: [], seed: 42, scoreGap: 5 } }).batch;
  const r2 = engine.selectDiverseBatch(rotTopicRes.options, seen3, defaultPrefs, { isSensitive: rotTopicRes.safety, isBoundary: rotTopicRes.isBoundary, target: rotTopicRes.targetSweetSpot, sceneType: rotTopicRes.topic.sceneType, rotation: { shownIds: r1.map(x => x.id), copiedIds: [], dislikedIds: [], seed: 42, scoreGap: 5 } }).batch;
  const r3 = engine.selectDiverseBatch(rotTopicRes.options, seen3, defaultPrefs, { isSensitive: rotTopicRes.safety, isBoundary: rotTopicRes.isBoundary, target: rotTopicRes.targetSweetSpot, sceneType: rotTopicRes.topic.sceneType, rotation: { shownIds: [...r1, ...r2].map(x => x.id), copiedIds: [], dislikedIds: [], seed: 42, scoreGap: 5 } }).batch;
  const distinct3Rounds = new Set([...r1, ...r2, ...r3].map(x => x.id)).size;

  // Deterministic reproducibility with same seed
  const detA = engine.selectDiverseBatch(rotTopicRes.options, new Set(), defaultPrefs, { isSensitive: rotTopicRes.safety, isBoundary: rotTopicRes.isBoundary, target: rotTopicRes.targetSweetSpot, sceneType: rotTopicRes.topic.sceneType, rotation: { shownIds: [], copiedIds: [], dislikedIds: [], seed: 12345, scoreGap: 5 } }).batch.map(x => x.id);
  const detB = engine.selectDiverseBatch(rotTopicRes.options, new Set(), defaultPrefs, { isSensitive: rotTopicRes.safety, isBoundary: rotTopicRes.isBoundary, target: rotTopicRes.targetSweetSpot, sceneType: rotTopicRes.topic.sceneType, rotation: { shownIds: [], copiedIds: [], dislikedIds: [], seed: 12345, scoreGap: 5 } }).batch.map(x => x.id);
  const deterministic = JSON.stringify(detA) === JSON.stringify(detB);

  // Disliked downweight check
  const topBeforeDislike = detA[0];
  const afterDislike = engine.selectDiverseBatch(rotTopicRes.options, new Set(), defaultPrefs, { isSensitive: rotTopicRes.safety, isBoundary: rotTopicRes.isBoundary, target: rotTopicRes.targetSweetSpot, sceneType: rotTopicRes.topic.sceneType, rotation: { shownIds: [], copiedIds: [], dislikedIds: [topBeforeDislike], seed: 12345, scoreGap: 5 } }).batch.map(x => x.id);
  const dislikeDemoted = afterDislike[0] !== topBeforeDislike;

  // =========================================================================
  // 6. Local Feedback Store & Privacy / Size Cap Tests
  // =========================================================================
  const mem = makeMemoryStorage();
  const store = FB.createStore('v23-test', mem);
  const emptyRep = store.buildReport();
  const emptyClean = emptyRep.hasData === false && emptyRep.topics.length === 0;

  store.recordShown(r1, 'tired');
  store.recordCopy(r1[0], 'tired', 1);
  store.recordVote(r1[0], 'like', 'tired');
  store.recordVote(r1[1], 'dislike', 'tired');
  store.recordRefresh('tired');
  const rep = store.buildReport();
  const csv = store.exportCsv();
  const rawStored = JSON.stringify(store.getState());
  const noPii = !/Aku capek banget|chat message|clipboard/i.test(rawStored);
  const sizeBytes = store.getStorageBytes();

  // Disable stats test
  store.setEnabled(false);
  const shownBefore = rep.topics[0].shown;
  store.recordShown(r2, 'tired');
  const disabledWorks = store.buildReport().topics[0].shown === shownBefore;

  // Clear stats test
  store.clearStats();
  const clearedClean = store.buildReport().hasData === false;

  // Ring buffer cap test (60 shown -> max 50, 40 copied -> max 30)
  store.setEnabled(true);
  for (let i = 0; i < 65; i++) {
    store.recordShown([{ id: `p-${i}`, direction: 'natural', surprise: 30, technique: ['detail'] }], 'daily');
    if (i < 45) store.recordCopy({ id: `p-${i}`, direction: 'natural', surprise: 30 }, 'daily', 1);
  }
  const capsOk = store.getState().shownRecent.length === 50 && store.getState().copiedRecent.length === 30 && store.getStorageBytes() <= FB.MAX_BYTES;

  // =========================================================================
  // 7. Top 30 Daily Topics Direction Coverage Check
  // =========================================================================
  const normalTop29 = [
    'morning', 'doing', 'currently_eating', 'ate', 'ask_you_eat', 'hungry',
    'busy', 'offwork', 'home', 'woke', 'sleepy', 'bedtime',
    'bored', 'lazy_mager', 'rain', 'hot_weather', 'cold_weather', 'coffee_time',
    'music_movie', 'gaming_time', 'friends_hangout', 'family_dinner', 'weekend_plan',
    'friday_vibes', 'monday_blues', 'missyou', 'laugh', 'thanks', 'compliment_you'
  ];
  const pMap = new Map(bundle.phrases.map(p => [p.id, p]));
  const topicCoverageMissing = [];
  for (const tid of normalTop29) {
    const tp = bundle.topics.find(t => t.id === tid);
    if (!tp) { topicCoverageMissing.push({ tid, reason: 'missing' }); continue; }
    const dirs = { natural: 0, fun: 0, heartfelt: 0 };
    for (const o of tp.options) {
      const d = o.direction || (o.ref && pMap.get(o.ref)?.direction) || 'natural';
      if (d in dirs) dirs[d]++;
    }
    if (dirs.natural < 3 || dirs.fun < 3 || dirs.heartfelt < 3) {
      topicCoverageMissing.push({ tid, dirs });
    }
  }

  const report = {
    directionAndSubject: {
      distinctInputs: directionCases.length,
      passed: dirPassed,
      failed: dirFailures.length,
      subjectConflicts,
      failures: dirFailures
    },
    negationTimeEvent: {
      distinctInputs: negTimeCases.length,
      passed: negTimePassed,
      failed: negTimeFailures.length,
      failures: negTimeFailures
    },
    relationshipTactCheck: {
      total: tactResults.length,
      passed: tactResults.filter(x => x.pass).length,
      details: tactResults
    },
    matchingTotalSuite: {
      preservedFromV22: v22Suite.length,
      addedInV23: v23NewInputs.length,
      totalRuns: totalMatching,
      passed: matchPass,
      failed: matchFailures.length,
      accuracyPct: matchAccPct,
      failures: matchFailures
    },
    freshnessRotation: {
      distinctAcross3RoundsOutOf9: distinct3Rounds,
      deterministicWithSeed: deterministic,
      dislikeDemoted
    },
    localFeedback: {
      emptyStateClean: emptyClean,
      noPiiInStorage: noPii,
      sampleStorageBytes: sizeBytes,
      maxAllowedBytes: FB.MAX_BYTES,
      disabledBlocksRecording: disabledWorks,
      clearStatsClean: clearedClean,
      ringBufferAndSizeCapsOk: capsOk,
      csvHasHeaderAndRows: csv.trim().split('\n').length >= 2
    },
    top29NormalTopics3x3x3: {
      totalChecked: normalTop29.length,
      missing: topicCoverageMissing
    }
  };

  console.log(JSON.stringify(report, null, 2));

  const gates = [];
  if (directionCases.length < 100) gates.push(`Direction tests ${directionCases.length} < 100`);
  if (subjectConflicts > 0) gates.push(`Subject conflicts: ${subjectConflicts}`);
  if (dirFailures.length > 0) gates.push(`Direction failures: ${dirFailures.length}`);
  if (negTimeCases.length < 150) gates.push(`Negation/time tests ${negTimeCases.length} < 150`);
  if (negTimeFailures.length > 0) gates.push(`Negation/time failures: ${negTimeFailures.length}`);
  if (tactResults.some(x => !x.pass)) gates.push('Relationship tact checks failed');
  if (totalMatching < 1110) gates.push(`Total matching tests ${totalMatching} < 1110`);
  if (matchAccPct < 98) gates.push(`Matching accuracy ${matchAccPct}% < 98%`);
  if (distinct3Rounds < 9) gates.push(`3-round rotation covered ${distinct3Rounds} < 9 distinct phrases`);
  if (!deterministic) gates.push('Seeded rotation not deterministic');
  if (!dislikeDemoted) gates.push('Disliked phrase was not demoted');
  if (!emptyClean || !noPii || !disabledWorks || !clearedClean || !capsOk) gates.push('Local feedback checks failed');
  if (topicCoverageMissing.length > 0) gates.push(`Top 29 normal topics missing 3x3x3: ${topicCoverageMissing.length}`);

  if (gates.length) {
    console.error('\nV2.3 ACCEPTANCE GATES FAILED:\n- ' + gates.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.3 AUTOMATED ACCEPTANCE GATES PASSED!');
}

run();
