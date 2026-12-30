#!/usr/bin/env node
'use strict';

const fs = require('fs');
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

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: k => map.has(k) ? map.get(k) : null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k)
  };
}

function assert(cond, msg, results, name) {
  results.push({ name, pass: Boolean(cond), detail: cond ? 'ok' : msg });
}

function checkAllCandidatesAndBatches(engine, input, prefs, { expectTopic, forbidIds = [], forbidRe = null, expectMealNot = null, expectTodNot = null, forbidDir = null }) {
  const r = engine.matchReply(input, prefs);
  const reasons = [];
  if (expectTopic && (r.status !== 'matched' || r.topic?.id !== expectTopic)) {
    reasons.push(`topic expected=${expectTopic} actual=${r.topic?.id || r.status}`);
  }
  if (r.status === 'matched') {
    // Check ENTIRE ranked candidate set (not just top 1 or batch 1!)
    for (const opt of r.options) {
      if (forbidIds.includes(opt.id)) {
        reasons.push(`forbidden id leaked in full candidate set: ${opt.id}`);
      }
      if (forbidDir && Array.isArray(opt.applicableDirections) && !opt.applicableDirections.includes(r.facts?.conversationDirection)) {
        reasons.push(`direction mismatch leaked: ${opt.id}`);
      }
      if (expectMealNot && opt.mealType === expectMealNot) {
        reasons.push(`mealType=${opt.mealType} leaked in ${opt.id}`);
      }
      if (expectTodNot && opt.timeOfDay === expectTodNot) {
        reasons.push(`timeOfDay=${opt.timeOfDay} leaked in ${opt.id}`);
      }
      if (forbidRe) {
        const blob = `${opt.primary} ${opt.secondary}`;
        if (forbidRe.test(blob)) {
          reasons.push(`forbidRe matched in candidate ${opt.id}: ${blob.slice(0, 60)}`);
        }
      }
    }
    // Walk ALL subsequent batches via selectDiverseBatch to verify no conflict ever surfaces later
    const seen = new Set();
    let round = 0;
    while (round < 10) {
      round++;
      const { batch } = engine.selectDiverseBatch(r.options, seen, prefs, {
        isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType
      });
      if (!batch.length) break;
      for (const opt of batch) {
        if (forbidIds.includes(opt.id)) reasons.push(`forbidden id surfaced in batch ${round}: ${opt.id}`);
      }
    }
  }
  return { pass: reasons.length === 0, actual: r.topic?.id || r.status, reasons, candidateCount: r.options?.length || 0 };
}

function run() {
  const bundle = loadPack(path.join(ROOT, 'data'));
  const engine = M.createEngine(bundle);
  const prefs = { stage: 2, personality: 'unknown', goal: 'auto' };

  // =========================================================================
  // 1. Subject & Direction Suite (>= 60 distinct inputs checking ALL candidates & ALL batches)
  // =========================================================================
  const subjectCases = [
    // Sleep (10)
    { input: 'Aku cuma mau tidur', expectTopic: 'bedtime', forbidIds: ['chat-459', 'chat-465', 'chat-468'] },
    { input: 'Aku mau tidur dulu', expectTopic: 'bedtime', forbidIds: ['chat-459', 'chat-465', 'chat-468'] },
    { input: 'Aku tidur duluan ya', expectTopic: 'bedtime', forbidIds: ['chat-459', 'chat-465', 'chat-468'] },
    { input: 'Aku ngantuk banget mau tidur', expectTopic: 'bedtime', forbidIds: ['chat-459', 'chat-465', 'chat-468'] },
    { input: '准备去洗洗睡啦', expectTopic: 'bedtime', forbidIds: ['chat-459', 'chat-465', 'chat-468'] },
    { input: '我先去睡啦晚安', expectTopic: 'bedtime', forbidIds: ['chat-459', 'chat-465', 'chat-468'] },
    { input: '我准备睡觉了', expectTopic: 'bedtime', forbidIds: ['chat-459', 'chat-465', 'chat-468'] },
    { input: '好困呀我要睡了', expectTopic: 'bedtime', forbidIds: ['chat-459', 'chat-465', 'chat-468'] },
    { input: 'Aku ngantuk nih', expectTopic: 'sleepy', forbidIds: ['chat-459'] },
    { input: '今天好困眼皮打架', expectTopic: 'sleepy', forbidIds: ['chat-459'] },
    // Eat (8)
    { input: 'Aku lagi makan', expectTopic: 'currently_eating' },
    { input: 'Aku lagi sarapan', expectTopic: 'currently_eating', expectMealNot: 'dinner' },
    { input: 'Aku udah makan siang', expectTopic: 'ate', expectMealNot: 'breakfast' },
    { input: 'Kamu lagi makan?', expectTopic: 'ask_you_eat' },
    { input: 'Kamu udah makan belum?', expectTopic: 'ask_you_eat' },
    { input: '你吃早饭了吗？', expectTopic: 'ask_you_eat', forbidIds: ['chat-342'], expectMealNot: 'dinner' },
    { input: '你在吃饭吗？', expectTopic: 'ask_you_eat' },
    { input: '我正在吃午饭', expectTopic: 'currently_eating', expectMealNot: 'dinner' },
    // Work (10)
    { input: 'Aku lagi kerja', expectTopic: 'busy', forbidIds: ['chat-457', 'chat-466', 'chat-473', 'chat-478'] },
    { input: 'Aku baru mau berangkat kerja', expectTopic: 'busy', forbidIds: ['chat-457', 'chat-466', 'chat-473', 'chat-478'] },
    // V2.3.2 correction: not off work yet != overtime (only explicit 加班/lembur means overtime)
    { input: 'Aku belum pulang kerja', expectTopic: 'busy', forbidRe: /加班|\blembur\b|改稿|\brevisi\b/i },
    { input: 'Aku belum selesai kerja', expectTopic: 'busy', forbidRe: /加班|\blembur\b|改稿|\brevisi\b/i },
    { input: '在上班呢有点忙', expectTopic: 'busy', forbidIds: ['chat-457', 'chat-466', 'chat-473', 'chat-478'] },
    { input: '我准备去上班了', expectTopic: 'busy', forbidIds: ['chat-457', 'chat-466', 'chat-473', 'chat-478'] },
    { input: '我还没有下班', expectTopic: 'busy', forbidRe: /加班|\blembur\b|改稿|\brevisi\b/i },
    { input: '我刚下班准备回家', expectTopic: 'offwork', forbidIds: ['chat-200', 'chat-632'] },
    { input: 'Aku baru pulang kerja', expectTopic: 'offwork', forbidIds: ['chat-200', 'chat-632'] },
    { input: 'Aku lagi shift malam', expectTopic: 'night_shift_work' },
    // Home (6)
    { input: 'Aku udah sampai rumah', expectTopic: 'home', forbidIds: ['chat-108'] },
    { input: 'Aku udah di rumah nih', expectTopic: 'home', forbidIds: ['chat-108'] },
    { input: '我安全到家啦', expectTopic: 'home', forbidIds: ['chat-108'] },
    { input: '我已经到家了', expectTopic: 'home', forbidIds: ['chat-108'] },
    { input: 'Aku belum sampai rumah', expectTopic: 'otw', forbidIds: ['chat-108'] },
    { input: '我还没有到家', expectTopic: 'otw', forbidIds: ['chat-108'] },
    // Meet / Reject (6)
    { input: '我不想再见你了', expectTopic: 'reject_date' },
    { input: 'Aku nggak mau ketemu lagi', expectTopic: 'reject_date' },
    { input: '别再联系我了', expectTopic: 'stop_contact' },
    { input: 'Jangan chat aku lagi', expectTopic: 'stop_contact' },
    { input: '这周末没空见面', expectTopic: 'reject_date' },
    { input: 'Weekend ini nggak bisa ketemu', expectTopic: 'reject_date' },
    // Call / Missed call (6)
    { input: 'Maaf baru lihat ada missed call', expectTopic: 'missed_call', forbidIds: ['chat-223', 'chat-826', 'chat-827', 'chat-830', 'rep-missed-01', 'rep-missed-02'] },
    { input: 'Sorry baru lihat missed call kamu', expectTopic: 'missed_call', forbidIds: ['chat-223', 'chat-826', 'chat-827', 'chat-830', 'rep-missed-01', 'rep-missed-02'] },
    { input: 'Maaf telat balas ada missed call tadi', expectTopic: 'missed_call', forbidIds: ['chat-223', 'chat-826', 'chat-827', 'chat-830'] },
    { input: '方便语音聊五分钟吗', expectTopic: 'phone_call_invite' },
    { input: 'Teleponan yuk sebentar', expectTopic: 'phone_call_invite' },
    { input: '刚刚没接到你的电话', expectTopic: 'missed_call' },
    // Miss / Third person (8)
    { input: 'Aku kangen ibuku', expectTopic: 'homesick', forbidRe: /爸爸|\bayah\b|\bpapa\b/i },
    { input: 'Aku kangen ayahku', expectTopic: 'homesick', forbidRe: /妈妈|\bibu\b|\bmama\b/i },
    { input: 'Aku rindu banget sama kamu', expectTopic: 'missyou' },
    { input: 'Kangen kamu banget hari ini', expectTopic: 'missyou' },
    { input: '特别想你呀', expectTopic: 'missyou' },
    { input: '我好想妈妈', expectTopic: 'homesick', forbidRe: /爸爸|\bayah\b/i },
    { input: '我好想爸爸', expectTopic: 'homesick', forbidRe: /妈妈|\bibu\b/i },
    { input: '我想家人了', expectTopic: 'homesick' },
    // Sick (6)
    { input: 'Aku lagi sakit demam', expectTopic: 'sick', forbidRe: /爸爸|妈妈|家人|\bayah\b|\bibu\b/i },
    { input: '我今天发烧感冒了', expectTopic: 'sick', forbidRe: /爸爸|妈妈|家人|\bayah\b|\bibu\b/i },
    { input: 'Ayahku lagi sakit', expectTopic: 'family_sick', forbidRe: /妈妈|\bibu\b/i },
    { input: 'Ibuku lagi sakit', expectTopic: 'family_sick', forbidRe: /爸爸|\bayah\b/i },
    { input: '爸爸今天去医院复查了', expectTopic: 'family_sick', forbidIds: ['chat-738'] },
    { input: '妈妈今天去医院检查了', expectTopic: 'family_sick', forbidIds: ['chat-738'] }
  ];

  const subjectRes = subjectCases.map(tc => ({ input: tc.input, ...checkAllCandidatesAndBatches(engine, tc.input, prefs, tc) }));
  const subjectFails = subjectRes.filter(x => !x.pass);

  // =========================================================================
  // 2. Time & Meal Contrast Suite (>= 40 distinct cases checking ALL candidates!)
  // =========================================================================
  const timeMealCases = [
    // Breakfast / Morning (15)
    ...([
      '你吃早饭了吗？', '吃早饭了吗', '早餐吃什么呀', '我准备吃早饭', '我正在吃早饭',
      '我刚吃过早饭', '今早吃早饭了吗', '明早一起吃早饭', 'Sarapan belum kamu?', 'Udah sarapan belum?',
      'Aku lagi sarapan nih', 'Aku mau sarapan pagi ini', 'Tadi pagi udah sarapan', 'Besok pagi sarapan apa', 'Pagi ini belum sarapan'
    ].map(input => ({ input, forbidIds: ['chat-342', 'chat-331'], expectMealNot: 'dinner', expectTodNot: 'evening' }))),
    // Lunch / Afternoon (10)
    ...([
      '你吃午饭了吗？', '我正在吃午饭', '我刚吃过午饭', '午后想喝杯咖啡', '下午吃午饭了吗',
      'Aku lagi makan siang', 'Udah makan siang belum?', 'Siang ini makan apa', 'Aku mau makan siang', 'Sore ini ngopi santai'
    ].map(input => ({ input, forbidIds: ['chat-342', 'chat-219'], expectMealNot: 'breakfast' }))),
    // Dinner / Evening (10)
    ...([
      '你吃晚饭了吗？', '我正在吃晚饭', '我刚吃过晚饭', '今晚吃什么好', '晚上吃晚饭了吗',
      'Aku lagi makan malam', 'Udah makan malam belum?', 'Malam ini makan apa', 'Aku mau makan malam', 'Malam ini aku baru selesai'
    ].map(input => ({ input, forbidIds: ['chat-219', 'chat-331'], expectMealNot: 'breakfast' }))),
    // Medical / Offwork time isolation (7)
    { input: '爸爸明天去医院复查', expectTopic: 'family_sick', forbidIds: ['rep-fam-chk-02', 'chat-738'] },
    { input: '妈妈明早去医院检查', expectTopic: 'family_sick', forbidIds: ['rep-fam-chk-02', 'chat-738'] },
    { input: 'Besok pagi ayah kontrol ke RS', expectTopic: 'family_sick', forbidIds: ['rep-fam-chk-02', 'chat-738'] },
    { input: 'Tadi pagi ibu kontrol dokter', expectTopic: 'family_sick', forbidIds: ['chat-738'] },
    { input: '今晚陪妈妈去医院复查', expectTopic: 'family_sick', forbidIds: ['chat-738'] },
    { input: '今早刚下班好困', expectTopic: 'offwork', forbidIds: ['rep-offw-fun1', 'chat-632'] },
    { input: 'Pagi ini baru pulang kerja', expectTopic: 'offwork', forbidIds: ['rep-offw-fun1', 'chat-632'] }
  ];

  const timeMealRes = timeMealCases.map(tc => ({ input: tc.input, ...checkAllCandidatesAndBatches(engine, tc.input, prefs, tc) }));
  const timeMealFails = timeMealRes.filter(x => !x.pass);

  // =========================================================================
  // 3. Negation & Event State Suite (>= 50 distinct cases)
  // =========================================================================
  const negCases = [
    // Mandatory 12 V2.3.1 negation cases
    { input: '我今天休息，不上夜班。', expectTopic: 'did_nothing', forbidRe: /翻身|深度节能|硬撑到天亮|正在上夜班/i },
    // V2.3.2 correction: no night shift alone != day off / did_nothing (expects neutral fine without claiming rest/day off)
    { input: '我明天不上夜班。', expectTopic: 'fine', forbidRe: /翻身|深度节能|硬撑到天亮|正在上夜班|今天休息/i },
    { input: '我今晚不用上夜班。', expectTopic: 'fine', forbidRe: /翻身|深度节能|硬撑到天亮|正在上夜班|今天休息/i },
    { input: '今晚取消夜班了。', expectTopic: 'fine', forbidRe: /翻身|深度节能|硬撑到天亮|正在上夜班|今天休息/i },
    { input: '今天不用去公司。', expectTopic: 'did_nothing', forbidRe: /翻身|深度节能|正在上班|专心工作/i },
    { input: '我还没有到家。', expectTopic: 'otw', forbidRe: /已经到家|听到你.{0,2}到家|平安到家就好|到家我就放心/i },
    { input: '我今天没上班。', expectTopic: 'did_nothing', forbidRe: /翻身|深度节能|正在上班/i },
    { input: '我今天不用加班。', expectTopic: 'offwork', forbidRe: /还有多少没弄完|这个点还在盯工作/i },
    { input: 'Aku nggak masuk shift malam hari ini.', expectTopic: 'fine', forbidRe: /rebahan seharian|shift malamnya|tahan sampai pagi/i },
    { input: 'Malam ini aku nggak kerja.', expectTopic: 'did_nothing', forbidRe: /rebahan seharian|fokus kerja dulu/i },
    { input: 'Aku belum sampai rumah.', expectTopic: 'otw', forbidRe: /sampai rumah dengan aman|udah sampai rumah/i },
    { input: 'Aku nggak jadi lembur.', expectTopic: 'offwork', forbidRe: /masih lembur|semangat lemburnya/i },

    // Additional 40 distinct negation expressions
    ...([
      '我今天休假不上班', '明天休假不用去公司', '今晚没有夜班', '这周取消夜班了', '今天没去上班在家休息',
      '我今天不上班', '明天不上班啦', '今天调休不上夜班', '这周五不用上班', '今天没班不用去公司',
      'Hari ini aku nggak kerja', 'Besok aku nggak masuk kerja', 'Malam ini libur nggak ada shift malam',
      'Shift malam malam ini dibatalkan', 'Hari ini nggak jadi masuk kantor', 'Besok libur kerja nih',
      'Aku cuti nggak masuk kantor', 'Hari ini bebas shift malam', 'Malam ini aku libur kerja', 'Aku nggak kerja hari ini',
      '我还没到家呢', '现在还没到家', '还在路上没到家', '今晚没到家呢', '刚出门还没到家',
      'Aku belum nyampe rumah', 'Belum sampai rumah nih', 'Masih di jalan belum sampai rumah', 'Belum pulang ke rumah', 'Sampai sekarang belum sampai rumah',
      '今天取消加班啦', '今晚不用加班了', '老板说今天不加班', '这周不用加班', '终于不用加班了',
      'Hari ini nggak lembur', 'Malam ini batal lembur', 'Nggak ada lembur hari ini', 'Akhirnya nggak jadi lembur', 'Bos bilang nggak usah lembur'
    ].map(input => ({
      input,
      forbidRe: /翻身|深度节能|已经到家|听到你.{0,2}到家|平安到家就好|到家我就放心|硬撑到天亮|正在上夜班/i
    })))
  ];

  const negRes = negCases.map(tc => ({ input: tc.input, ...checkAllCandidatesAndBatches(engine, tc.input, prefs, tc) }));
  const negFails = negRes.filter(x => !x.pass);

  // =========================================================================
  // 4. Variant Tests for ALL 12 V2.3 Failed Scenarios (3 variants x 12 = 36 tests)
  // =========================================================================
  const variantCases = [
    // 1. full_eating
    ['Kenyang banget habis makan', 'full_eating'], ['Habis makan kenyang pol', 'full_eating'], ['Perutku kenyang banget nih', 'full_eating'],
    // 2. woke
    ['刚起来还有点迷糊', 'woke'], ['刚睁眼脑袋还懵着', 'woke'], ['刚睡醒有点迷糊', 'woke'],
    // 3. bedtime
    ['准备去洗洗睡啦', 'bedtime'], ['收拾完准备去睡了', 'bedtime'], ['先去洗洗睡了晚安', 'bedtime'],
    // 4. lazy_mager
    ['今天啥都不想干就想躺', 'lazy_mager'], ['什么都不想干只想躺平', 'lazy_mager'], ['周末就想躺着不动', 'lazy_mager'],
    // 5. hot_weather
    ['太阳好大热得不行', 'hot_weather'], ['今天好晒热死了', 'hot_weather'], ['外面闷热死了', 'hot_weather'],
    // 6. coffee_time
    ['喝杯热拿铁醒醒神', 'coffee_time'], ['下午点了杯冰美式', 'coffee_time'], ['来杯拿铁提提神', 'coffee_time'],
    // 7. weekend_plan
    ['周末打算去公园走走', 'weekend_plan'], ['周末有什么安排吗', 'weekend_plan'], ['这周末打算出去逛逛', 'weekend_plan'],
    // 8. laugh
    ['刚刚笑到肚子疼', 'funny_moment_share'], ['哈哈笑死我了', 'laugh'], ['太好笑了笑喷了', 'laugh'],
    // 9. compliment_you
    ['你今天说话好温柔', 'compliment_you'], ['你的声音好温柔呀', 'compliment_you'], ['你真的好温柔', 'compliment_you'],
    // 10. missyou
    ['Aku rindu banget sama kamu', 'missyou'], ['Aku rindu kamu hari ini', 'missyou'], ['Rindu banget pengen ketemu', 'missyou'],
    // 11. traffic_jam
    ['Macet parah di jalan pulang', 'traffic_jam'], ['Kejebak macet di jalan', 'traffic_jam'], ['路上堵车堵到怀疑人生', 'traffic_jam'],
    // 12. broke_month_end
    ['月底钱包空空好穷', 'broke_month_end'], ['最近没钱了快吃土', 'broke_month_end'], ['月底真的好穷呀', 'broke_month_end']
  ];
  const variantRes = variantCases.map(([input, expectTopic]) => ({ input, expectTopic, ...checkAllCandidatesAndBatches(engine, input, prefs, { expectTopic }) }));
  const variantFails = variantRes.filter(x => !x.pass);

  // =========================================================================
  // 5. Feedback Statistics Unit Tests (32 strict assertions)
  // =========================================================================
  const fbResults = [];
  const mem = makeMemoryStorage();
  const s = FB.createStore('v231-fb-test', mem);
  const sampleA = { id: 'p-a', direction: 'natural', surprise: 25, technique: ['detail'] };
  const sampleB = { id: 'p-b', direction: 'fun', surprise: 50, technique: ['teasing'] };
  const sampleC = { id: 'p-c', direction: 'heartfelt', surprise: 75, technique: ['empathy'] };

  // 1-2: Empty state
  assert(s.buildReport().hasData === false, 'empty hasData must be false', fbResults, 'fb-01 empty hasData');
  assert(s.buildReport().topics.length === 0, 'empty topics must be empty', fbResults, 'fb-02 empty topics');

  // 3-5: recordShown with source=reply
  s.recordShown([sampleA, sampleB], 'tired', 'reply');
  assert(s.buildReport().sources.reply.shown === 2, 'reply shown=2', fbResults, 'fb-03 reply source shown');
  assert(s.buildReport().byPhrase ? false : s.getState().byPhrase['p-a'].shown === 1, 'p-a shown=1', fbResults, 'fb-04 phrase shown');
  assert(s.buildReport().techniques.detail.shown === 1, 'detail tech shown=1', fbResults, 'fb-05 tech shown');

  // 6-9: Repeated Like must NOT double count; clicking Like again cancels!
  const v1 = s.recordVote(sampleA, 'like', 'tired', 'reply');
  assert(v1.activeVote === 'like' && s.getState().byPhrase['p-a'].liked === 1, 'first like sets liked=1', fbResults, 'fb-06 first like');
  const v2 = s.recordVote(sampleA, 'like', 'tired', 'reply');
  assert(v2.activeVote === null && v2.action === 'cancelled', 'second like cancels', fbResults, 'fb-07 toggle off like');
  assert(s.getState().byPhrase['p-a'].liked === 0, 'phrase liked back to 0', fbResults, 'fb-08 phrase liked reverted');
  assert(s.getState().byTopic.tired.liked === 0 && s.getState().byDirection.natural.liked === 0 && s.getState().byTechnique.detail.liked === 0, 'all buckets reverted on cancel', fbResults, 'fb-09 all buckets reverted');

  // 10-14: Mutually exclusive switch like -> dislike updates ALL buckets!
  s.recordVote(sampleA, 'like', 'tired', 'reply');
  const vSw = s.recordVote(sampleA, 'dislike', 'tired', 'reply');
  assert(vSw.activeVote === 'dislike' && vSw.action === 'switched', 'switched to dislike', fbResults, 'fb-10 switch like->dislike');
  assert(s.getState().byPhrase['p-a'].liked === 0 && s.getState().byPhrase['p-a'].disliked === 1, 'phrase mutex counts', fbResults, 'fb-11 phrase mutex');
  assert(s.getState().byTopic.tired.liked === 0 && s.getState().byTopic.tired.disliked === 1, 'topic mutex counts', fbResults, 'fb-12 topic mutex');
  assert(s.getState().byDirection.natural.liked === 0 && s.getState().byDirection.natural.disliked === 1, 'direction mutex counts', fbResults, 'fb-13 direction mutex');
  assert(s.getState().byTechnique.detail.liked === 0 && s.getState().byTechnique.detail.disliked === 1, 'technique mutex counts', fbResults, 'fb-14 technique mutex');
  assert(s.getState().bySurpriseBucket['21-40'].liked === 0 && s.getState().bySurpriseBucket['21-40'].disliked === 1, 'surpriseBucket mutex counts', fbResults, 'fb-15 surpriseBucket mutex');
  assert(s.getState().dislikedIds.includes('p-a'), 'dislikedIds includes p-a', fbResults, 'fb-16 dislikedIds updated');

  // 17-19: Switch back dislike -> like removes from dislikedIds
  s.recordVote(sampleA, 'like', 'tired', 'reply');
  assert(s.getState().byPhrase['p-a'].liked === 1 && s.getState().byPhrase['p-a'].disliked === 0, 'switch back counts', fbResults, 'fb-17 switch dislike->like');
  assert(!s.getState().dislikedIds.includes('p-a'), 'dislikedIds cleared on like', fbResults, 'fb-18 dislikedIds removed');
  assert(s.getState().bySource.reply.liked === 1 && s.getState().bySource.reply.disliked === 0, 'source mutex counts', fbResults, 'fb-19 source mutex');

  // 20-23: Copy success gating & repeated copy rate <= 100%
  const cFail = s.recordCopy(sampleA, 'tired', 1, 'reply', false);
  assert(cFail.recorded === false && s.getState().byPhrase['p-a'].copied === 0, 'failed copy NOT recorded', fbResults, 'fb-20 failed copy ignored');
  const cOk1 = s.recordCopy(sampleA, 'tired', 1, 'reply', true);
  assert(cOk1.recorded === true && s.getState().byPhrase['p-a'].copied === 1, 'first copy recorded', fbResults, 'fb-21 first copy ok');
  const cOk2 = s.recordCopy(sampleA, 'tired', 1, 'reply', true);
  assert(cOk2.duplicateInImpression === true && s.getState().byPhrase['p-a'].copied === 1 && s.getState().byPhrase['p-a'].copiedRaw === 2, 'repeated copy increments copiedRaw only', fbResults, 'fb-22 repeated copy capped');
  assert(s.buildReport().topics[0].copyRatePct <= 100, 'copyRatePct <= 100', fbResults, 'fb-23 copyRate <= 100%');

  // 24-26: Source separation (opener, polish, library)
  s.recordShown([sampleB], 'new', 'opener');
  s.recordCopy(sampleB, 'new', 1, 'opener', true);
  s.recordShown([sampleC], 'doing', 'polish');
  s.recordCopy(sampleC, 'doing', 1, 'polish', true);
  s.recordCopy({ id: 'lib-1', direction: 'natural', surprise: 15 }, 'daily_reply', 1, 'library', true);
  const srcRep = s.buildReport().sources;
  assert(srcRep.opener.shown === 1 && srcRep.opener.copied === 1, 'opener source tracked', fbResults, 'fb-24 opener source');
  assert(srcRep.polish.shown === 1 && srcRep.polish.copied === 1, 'polish source tracked', fbResults, 'fb-25 polish source');
  assert(srcRep.library.shown === 1 && srcRep.library.copied === 1 && srcRep.library.copyRatePct === 100, 'library source tracked & <=100%', fbResults, 'fb-26 library source');

  // 27-29: Disabled stats blocks votes/copies/shown
  s.setEnabled(false);
  const prevShown = s.getState().bySource.reply.shown;
  const dVote = s.recordVote(sampleB, 'like', 'new', 'opener');
  const dCopy = s.recordCopy(sampleB, 'new', 1, 'opener', true);
  const dShown = s.recordShown([sampleA], 'tired', 'reply');
  assert(!dVote.recorded, 'vote blocked when disabled', fbResults, 'fb-27 disabled blocks vote');
  assert(!dCopy.recorded, 'copy blocked when disabled', fbResults, 'fb-28 disabled blocks copy');
  assert(!dShown.recorded && s.getState().bySource.reply.shown === prevShown, 'shown blocked when disabled', fbResults, 'fb-29 disabled blocks shown');

  // 30-32: Clear stats, size cap, zero PII
  s.clearStats();
  assert(s.buildReport().hasData === false && s.getState().shownRecent.length === 0, 'clear resets cleanly', fbResults, 'fb-30 clear resets');
  assert(s.getStorageBytes() <= FB.MAX_BYTES, 'storage within 500KB', fbResults, 'fb-31 storage cap');
  assert(!/chat message|clipboard|Aku cuma mau tidur/i.test(JSON.stringify(s.getState())), 'zero PII', fbResults, 'fb-32 zero PII');

  const fbFails = fbResults.filter(x => !x.pass);

  const report = {
    subjectAndDirection: { total: subjectCases.length, passed: subjectCases.length - subjectFails.length, failed: subjectFails.length, failures: subjectFails },
    timeAndMealContrast: { total: timeMealCases.length, passed: timeMealCases.length - timeMealFails.length, failed: timeMealFails.length, failures: timeMealFails },
    negationAndState: { total: negCases.length, passed: negCases.length - negFails.length, failed: negFails.length, failures: negFails },
    v23VariantFixes: { total: variantCases.length, passed: variantCases.length - variantFails.length, failed: variantFails.length, failures: variantFails },
    feedbackUnitTests: { total: fbResults.length, passed: fbResults.length - fbFails.length, failed: fbFails.length, failures: fbFails },
    totalNewTests: subjectCases.length + timeMealCases.length + negCases.length + variantCases.length + fbResults.length
  };

  console.log(JSON.stringify(report, null, 2));

  const gates = [];
  if (subjectCases.length < 60) gates.push('subjectCases < 60');
  if (subjectFails.length > 0) gates.push(`subjectFails: ${subjectFails.length}`);
  if (timeMealCases.length < 40) gates.push('timeMealCases < 40');
  if (timeMealFails.length > 0) gates.push(`timeMealFails: ${timeMealFails.length}`);
  if (negCases.length < 50) gates.push('negCases < 50');
  if (negFails.length > 0) gates.push(`negFails: ${negFails.length}`);
  if (variantCases.length < 36) gates.push('variantCases < 36');
  if (variantFails.length > 0) gates.push(`variantFails: ${variantFails.length}`);
  if (fbResults.length < 30) gates.push('fbResults < 30');
  if (fbFails.length > 0) gates.push(`fbFails: ${fbFails.length}`);

  if (gates.length) {
    console.error('\nV2.3.1 ACCEPTANCE GATES FAILED:\n- ' + gates.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.3.1 AUTOMATED ACCEPTANCE GATES PASSED!');
}

run();
