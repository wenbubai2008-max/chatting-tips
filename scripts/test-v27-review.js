'use strict';

/**
 * V2.7 Independent Review Fix Verification:
 * 1. Final reply-content compatibility assertions (not just topicId)
 * 2. 100 frozen independent natural expression tests (50 ZH + 50 ID, NOT tuned against)
 * 3. Current 2,771-phrase DB P95 latency benchmark (gate <= 50ms)
 */

const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const LM = require('../js/matcher');

const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');

const td = JSON.parse(fs.readFileSync(path.join(dataDir, 'reply-topics.json'), 'utf8'));
const pd = JSON.parse(fs.readFileSync(path.join(dataDir, 'chat-phrases.json'), 'utf8'));
const bundle = {
  settings: JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8')),
  rules: JSON.parse(fs.readFileSync(path.join(dataDir, 'rules.json'), 'utf8')),
  scoring: JSON.parse(fs.readFileSync(path.join(dataDir, 'scoring.json'), 'utf8')),
  phrases: Array.isArray(pd) ? pd : pd.phrases,
  topics: Array.isArray(td) ? td : td.topics,
  openers: JSON.parse(fs.readFileSync(path.join(dataDir, 'openers.json'), 'utf8')),
  polish: JSON.parse(fs.readFileSync(path.join(dataDir, 'polish-templates.json'), 'utf8')),
};

const matcher = LM.createEngine(bundle);

function getTopReplies(msg, stage = 2) {
  const res = matcher.matchReply(msg, { stage, personality: 'auto', goal: 'auto', seed: 42 });
  const batch = res.status === 'matched' && Array.isArray(res.options)
    ? res.options.slice(0, 3)
    : [];
  return { res, batch };
}

// ---------------------------------------------------------------------------
// 1. Content-compatibility assertions (final reply text, not just topicId)
// ---------------------------------------------------------------------------
const CONTENT_CHECKS = [
  {
    name: 'No-appetite must not return dismissive "还行" (chat-395)',
    msgs: ['我不想吃饭', '早上不想吃早饭', '今天不太想吃晚饭'],
    assert: ({ batch }) => {
      for (const c of batch) {
        const id = c.id || c.optionId || '';
        const zh = c.text?.zh || '';
        if (id === 'chat-395' || /^还行[。！]?$/.test(zh.trim())) {
          return `Returned forbidden reply ${id}: "${zh}"`;
        }
      }
      return null;
    },
  },
  {
    name: 'Solo-dining negation must acknowledge companionship need',
    msgs: ['我不想一个人吃饭'],
    assert: ({ batch }) => {
      if (!batch.length) return 'No candidates returned';
      const hasCompanionship = batch.some(c => {
        const id = c.id || c.optionId || '';
        const zh = c.text?.zh || '';
        return id.startsWith('rep-soloeat-') || /陪|伴|一起吃|饭搭子/.test(zh);
      });
      return hasCompanionship ? null : `Top replies lack companionship: ${batch.map(c => c.text?.zh).join(' | ')}`;
    },
  },
  {
    name: 'Compound contrast "don\'t want movie, let\'s eat" must route to invite_eat, not reject_date',
    msgs: ['我不想看电影，我们一起吃饭吧'],
    assert: ({ res, batch }) => {
      if (res.topic?.id === 'reject_date' || res.topic?.id === 'stop_contact') {
        return `Wrongly routed to ${res.topic.id}`;
      }
      const hasEatInvite = batch.some(c => (c.id || c.optionId || '').startsWith('rep-inveat-') || /吃什么|吃饭|陪你吃/.test(c.text?.zh || ''));
      return hasEatInvite ? null : `Top replies do not address eating invite: ${batch.map(c => c.text?.zh).join(' | ')}`;
    },
  },
  {
    name: 'Refusing meet / cancelling must not fabricate illness, party, or strangers',
    msgs: ['我不想跟你见面', '今天先不去了，取消见面吧', '取消见面吧改天'],
    assert: ({ batch }) => {
      for (const c of batch) {
        const id = c.id || c.optionId || '';
        const zh = c.text?.zh || '';
        if (['chat-762', 'chat-764', 'chat-765', 'chat-766'].includes(id)) {
          return `Leaked fabricated-context reply ${id}: "${zh}"`;
        }
        if (/状态不好|不熟的人聚会|生病|发烧/.test(zh)) {
          return `Fabricated physical/party detail in "${zh}"`;
        }
      }
      return null;
    },
  },
  {
    name: 'Direct scheduling/location/arrival questions must lead with concrete answers',
    msgs: [
      { msg: '几点见面', expectIds: ['chat-2620', 'chat-2621'] },
      { msg: '在哪里见面', expectIds: ['chat-2631', 'chat-2632'] },
      { msg: '你到家了吗', expectIds: ['rep-ahome-01', 'rep-ahome-02'] },
    ],
    isObj: true,
    assert: ({ batch }, item) => {
      if (batch.length < 2) return `Fewer than 2 concrete replies returned (${batch.length})`;
      const top2Ids = batch.slice(0, 2).map(c => c.id || c.optionId || '');
      const hitCount = top2Ids.filter(id => item.expectIds.includes(id)).length;
      if (hitCount < 2) return `Top 2 (${top2Ids.join(', ')}) do not lead with concrete answers (${item.expectIds.join(', ')})`;
      return null;
    },
  },
];

let contentFailures = [];
let contentTotal = 0;
for (const chk of CONTENT_CHECKS) {
  for (const item of chk.msgs) {
    const msg = chk.isObj ? item.msg : item;
    for (const stage of [1, 2, 3, 4]) {
      contentTotal++;
      const out = getTopReplies(msg, stage);
      const err = chk.assert(out, item);
      if (err) contentFailures.push({ check: chk.name, msg, stage, error: err });
    }
  }
}

// ---------------------------------------------------------------------------
// 2. 100 FROZEN Independent Natural Expression Tests (50 ZH + 50 ID)
//    Written without consulting rules/keys; DO NOT tune against these!
// ---------------------------------------------------------------------------
const FROZEN_100 = [
  // --- 50 Chinese ---
  { lang: 'zh', msg: '刚吃完午饭有点犯困', expected: ['sleepy', 'ate', 'full_eating', 'afternoon_slump'] },
  { lang: 'zh', msg: '今晚加班到九点多才走', expected: ['overtime', 'offwork', 'tired'] },
  { lang: 'zh', msg: '我这周都不想出门了', expected: ['homebody', 'tired', 'did_nothing', 'lazy_mager', 'reject_date'] },
  { lang: 'zh', msg: '突然好想吃火锅', expected: ['hungry', 'ask_you_eat', 'invite_eat'] },
  { lang: 'zh', msg: '外面太阳好大根本不想动', expected: ['hot_weather', 'lazy_mager', 'did_nothing', 'tired'] },
  { lang: 'zh', msg: '谢谢你刚才听我吐槽', expected: ['thanks', 'apology_received', 'venting'] },
  { lang: 'zh', msg: '我妈刚打电话问我吃没吃', expected: ['family', 'homesick', 'ask_you_eat', 'ate'] },
  { lang: 'zh', msg: '这周末有安排吗', expected: ['weekend_plan', 'ask_free_time', 'transition_to_date'] },
  { lang: 'zh', msg: '我到楼下了你下来吧', expected: ['otw', 'on_way_to_meet', 'home', 'arrived'] },
  { lang: 'zh', msg: '刚才不小心把咖啡洒了', expected: ['tiny_daily_share', 'awkward_silence', 'coffee_time', 'clumsy'] },
  { lang: 'zh', msg: '明天不用早起太爽了', expected: ['day_off', 'weekend_plan', 'good_mood', 'offwork'] },
  { lang: 'zh', msg: '我好像有点着凉了', expected: ['sick', 'cold_weather', 'tired'] },
  { lang: 'zh', msg: '你平时放假都干嘛', expected: ['weekend_plan', 'hobby', 'getting_to_know'] },
  { lang: 'zh', msg: '今天被老板夸了一句', expected: ['good_mood', 'proud_win', 'work_vent', 'tiny_daily_share'] },
  { lang: 'zh', msg: '刚刚路上堵死了', expected: ['traffic', 'otw', 'date_running_late', 'work_vent'] },
  { lang: 'zh', msg: '别发了我们不合适', expected: ['stop_contact', 'reject_date', 'boundary'] },
  { lang: 'zh', msg: '晚点我忙完给你回电', expected: ['busy', 'phone_call_invite', 'late_reply_sorry'] },
  { lang: 'zh', msg: '昨晚没睡好今天头疼', expected: ['insomnia', 'sick', 'tired', 'sleepy'] },
  { lang: 'zh', msg: '要不要周末去看个展', expected: ['invite_walk_stroll', 'weekend_plan', 'friends_hangout', 'transition_to_date', 'invite_movie_show'] },
  { lang: 'zh', msg: '我已经吃过了你呢', expected: ['ate', 'ask_you_eat', 'full_eating'] },
  { lang: 'zh', msg: '好久没见有点想你了', expected: ['missyou', 'transition_to_date'] },
  { lang: 'zh', msg: '我还没洗澡等会儿聊', expected: ['busy', 'tiny_daily_share', 'bedtime', 'goodnight'] },
  { lang: 'zh', msg: '你今天心情看起来不错', expected: ['compliment_you', 'good_mood', 'fine'] },
  { lang: 'zh', msg: '手机快没电了先关机', expected: ['busy', 'low_battery', 'goodnight', 'bye'] },
  { lang: 'zh', msg: '雨下得好大我没带伞', expected: ['rain', 'otw', 'sick'] },
  { lang: 'zh', msg: '今天不想说话只想静静', expected: ['space', 'tired', 'sad', 'introvert_recharge'] },
  { lang: 'zh', msg: '刚刚看到一只超可爱的猫', expected: ['pet', 'tiny_daily_share', 'good_mood'] },
  { lang: 'zh', msg: '明早七点的闹钟好崩溃', expected: ['sleepy', 'bedtime', 'work_vent', 'morning'] },
  { lang: 'zh', msg: '发你定位了记得看', expected: ['confirm_date_detail', 'ask_meet_place', 'otw'] },
  { lang: 'zh', msg: '我们几点出发合适', expected: ['ask_meet_time', 'confirm_date_detail', 'otw'] },
  { lang: 'zh', msg: '我没生气就是有点累', expected: ['tired', 'fine', 'sad', 'space'] },
  { lang: 'zh', msg: '刚下飞机平安落地', expected: ['home', 'travel', 'arrived', 'tiny_daily_share'] },
  { lang: 'zh', msg: '今天工资到账啦', expected: ['payday', 'good_mood', 'proud_win'] },
  { lang: 'zh', msg: '别催我了我已经在路上', expected: ['otw', 'on_way_to_meet', 'date_running_late'] },
  { lang: 'zh', msg: '你刚刚干嘛去了这么久', expected: ['slow_reply', 'why_no_text_first', 'busy'] },
  { lang: 'zh', msg: '我不爱吃香菜', expected: ['food_pref', 'ask_you_eat', 'tiny_daily_share', 'hungry'] },
  { lang: 'zh', msg: '刚买的新鞋磨脚', expected: ['shopping_spree', 'tiny_daily_share', 'pain', 'sick'] },
  { lang: 'zh', msg: '今天天气凉快多了', expected: ['weather', 'cold_weather', 'good_mood', 'rain'] },
  { lang: 'zh', msg: '周末想在家睡到自然醒', expected: ['weekend_plan', 'sleepy', 'did_nothing', 'lazy_mager'] },
  { lang: 'zh', msg: '你觉得我换这个发型咋样', expected: ['compliment_you', 'selfie_photo', 'haircut', 'ask_opinion'] },
  { lang: 'zh', msg: '其实我有点怕黑', expected: ['vulnerable', 'tiny_daily_share', 'sad', 'bedtime'] },
  { lang: 'zh', msg: '今天考试终于结束了', expected: ['exam_done', 'proud_win', 'good_mood', 'offwork', 'school'] },
  { lang: 'zh', msg: '我打算开始跑步减肥', expected: ['gym_workout', 'fitness', 'plan', 'tiny_daily_share'] },
  { lang: 'zh', msg: '你今天忙完了没', expected: ['busy', 'offwork', 'ask_free_time', 'greeting'] },
  { lang: 'zh', msg: '不想吃外卖但又懒得做', expected: ['hungry', 'lazy_mager', 'did_nothing', 'ask_you_eat'] },
  { lang: 'zh', msg: '哈哈你这个人真好玩', expected: ['compliment_you', 'laughing', 'flirt_back', 'teasing_you'] },
  { lang: 'zh', msg: '快睡吧别熬夜了', expected: ['goodnight', 'bedtime', 'care_you'] },
  { lang: 'zh', msg: '今天在地铁上睡过站了', expected: ['traffic', 'sleepy', 'tiny_daily_share', 'late_reply_sorry'] },
  { lang: 'zh', msg: '刚才不小心叫错你名字了', expected: ['apology_received', 'awkward_silence', 'tiny_daily_share'] },
  { lang: 'zh', msg: '我们改天再约吧今天太累', expected: ['date_reschedule', 'reject_date', 'tired'] },

  // --- 50 Indonesian ---
  { lang: 'id', msg: 'Baru bangun tidur masih ngantuk banget', expected: ['morning', 'sleepy', 'woke_up', 'lazy_mager'] },
  { lang: 'id', msg: 'Lagi macet parah di jalan nih', expected: ['traffic', 'otw', 'date_running_late'] },
  { lang: 'id', msg: 'Nanti malam mau makan bareng nggak?', expected: ['ask_you_eat', 'invite_eat', 'transition_to_date'] },
  { lang: 'id', msg: 'Maaf ya tadi ketiduran', expected: ['late_reply_sorry', 'sleepy', 'apology_received'] },
  { lang: 'id', msg: 'Aku lagi nggak mood ngapa-ngapain', expected: ['sad', 'did_nothing', 'lazy_mager', 'tired', 'space'] },
  { lang: 'id', msg: 'Udah nyampe rumah nih aman', expected: ['home', 'arrived'] },
  { lang: 'id', msg: 'Besok libur akhirnya bisa istirahat', expected: ['day_off', 'weekend_plan', 'good_mood', 'offwork'] },
  { lang: 'id', msg: 'Kamu lagi sibuk nggak sekarang?', expected: ['busy', 'ask_free_time', 'greeting'] },
  { lang: 'id', msg: 'Pengen banget minum es kopi susu', expected: ['coffee_time', 'invite_coffee_tea', 'hungry'] },
  { lang: 'id', msg: 'Jangan hubungin aku lagi ya', expected: ['stop_contact', 'reject_date', 'boundary'] },
  { lang: 'id', msg: 'Tadi meeting-nya lama banget capek', expected: ['busy', 'tired', 'overtime', 'work_vent'] },
  { lang: 'id', msg: 'Hujannya deres banget nggak bisa keluar', expected: ['rain', 'home', 'date_reschedule'] },
  { lang: 'id', msg: 'Makasih ya udah mau dengerin', expected: ['thanks', 'venting', 'care_you'] },
  { lang: 'id', msg: 'Aku belum sempet makan siang nih', expected: ['hungry', 'ask_you_eat', 'busy'] },
  { lang: 'id', msg: 'Weekend ini kamu ada acara?', expected: ['weekend_plan', 'ask_free_time', 'transition_to_date'] },
  { lang: 'id', msg: 'Nanti aku kabarin lagi pas udah selesai', expected: ['busy', 'offwork', 'late_reply_sorry'] },
  { lang: 'id', msg: 'Badanku agak meriang nih hari ini', expected: ['sick', 'tired'] },
  { lang: 'id', msg: 'Lucu banget sih kamu hahaha', expected: ['compliment_you', 'laughing', 'flirt_back', 'teasing_you'] },
  { lang: 'id', msg: 'Ayo kapan-kapan nonton bioskop bareng', expected: ['invite_movie_show', 'music_movie', 'transition_to_date'] },
  { lang: 'id', msg: 'Aku lagi pengen sendiri dulu ya', expected: ['space', 'tired', 'sad', 'introvert_recharge'] },
  { lang: 'id', msg: 'Tadi pagi lupa bawa charger HP', expected: ['tiny_daily_share', 'low_battery', 'busy'] },
  { lang: 'id', msg: 'Jam berapa kita ketemu nanti?', expected: ['ask_meet_time', 'confirm_date_detail'] },
  { lang: 'id', msg: 'Di mana enaknya kita ketemuan?', expected: ['ask_meet_place', 'confirm_date_detail'] },
  { lang: 'id', msg: 'Aku nggak marah kok cuma capek aja', expected: ['tired', 'fine', 'space', 'sad'] },
  { lang: 'id', msg: 'Akhirnya gajian juga hari ini', expected: ['payday', 'good_mood', 'proud_win'] },
  { lang: 'id', msg: 'Udah makan belum kamu?', expected: ['ask_you_eat', 'ate'] },
  { lang: 'id', msg: 'Malam ini nggak jadi keluar ya', expected: ['date_reschedule', 'reject_date', 'home'] },
  { lang: 'id', msg: 'Aku udah di depan gang nih', expected: ['otw', 'on_way_to_meet', 'home', 'arrived'] },
  { lang: 'id', msg: 'Bosen banget di rumah sendirian', expected: ['bored', 'did_nothing', 'lazy_mager'] },
  { lang: 'id', msg: 'Kerjaanku numpuk banget minggu ini', expected: ['busy', 'overtime', 'work_vent', 'tired'] },
  { lang: 'id', msg: 'Jangan begadang terus ya', expected: ['goodnight', 'bedtime', 'care_you'] },
  { lang: 'id', msg: 'Aku mau tidur duluan nih, selamat malam', expected: ['goodnight', 'bedtime', 'sleepy'] },
  { lang: 'id', msg: 'Kamu kok lama banget balesnya', expected: ['slow_reply', 'why_no_text_first'] },
  { lang: 'id', msg: 'Hari ini panas banget ya ampun', expected: ['hot_weather', 'weather', 'tired'] },
  { lang: 'id', msg: 'Kangen banget ngobrol langsung sama kamu', expected: ['missyou', 'transition_to_date'] },
  { lang: 'id', msg: 'Aku masih di kantor belum pulang', expected: ['overtime', 'busy', 'offwork'] },
  { lang: 'id', msg: 'Tadi lihat kucing lucu banget di jalan', expected: ['pet', 'tiny_daily_share', 'good_mood'] },
  { lang: 'id', msg: 'Boleh minta tolong bentar nggak?', expected: ['ask_help', 'busy', 'greeting'] },
  { lang: 'id', msg: 'Lagi dengerin lagu galau nih', expected: ['music_movie', 'sad', 'tiny_daily_share'] },
  { lang: 'id', msg: 'Besok harus bangun pagi buat rapat', expected: ['busy', 'bedtime', 'work_vent', 'morning'] },
  { lang: 'id', msg: 'Maaf ya nggak bisa ikut hari ini', expected: ['date_reschedule', 'reject_date', 'apology_received'] },
  { lang: 'id', msg: 'Aku cuma pengen rebahan seharian', expected: ['lazy_mager', 'did_nothing', 'tired', 'home'] },
  { lang: 'id', msg: 'Hari ini rasanya berat banget', expected: ['sad', 'tired', 'work_vent', 'venting'] },
  { lang: 'id', msg: 'Kamu lagi di mana sekarang?', expected: ['ask_location', 'otw', 'home', 'greeting'] },
  { lang: 'id', msg: 'Udah minum air putih belum?', expected: ['care_you', 'health', 'greeting'] },
  { lang: 'id', msg: 'Kayaknya aku bakal telat 15 menit', expected: ['date_running_late', 'otw', 'traffic', 'late_reply_sorry'] },
  { lang: 'id', msg: 'Aku nggak suka diganggu pas lagi kerja', expected: ['busy', 'space', 'boundary'] },
  { lang: 'id', msg: 'Gimana hari kamu hari ini?', expected: ['greeting', 'how_are_you', 'daily_check'] },
  { lang: 'id', msg: 'Selesai olahraga badan jadi seger', expected: ['gym_workout', 'good_mood', 'tired'] },
  { lang: 'id', msg: 'Lagi nggak pengen ngobrol dulu', expected: ['space', 'tired', 'sad', 'stop_contact'] },
];

let fPass = 0;
let fWrong = 0;
let fUnmatched = 0;
const fFailures = [];
for (const tc of FROZEN_100) {
  const { res } = getTopReplies(tc.msg, 2);
  const actual = res.status === 'matched' ? (res.topic?.id || 'unknown') : res.status;
  if (tc.expected.includes(actual)) {
    fPass++;
  } else {
    if (res.status === 'unmatched') fUnmatched++;
    else fWrong++;
    fFailures.push({ lang: tc.lang, msg: tc.msg, expected: tc.expected, actual });
  }
}

// ---------------------------------------------------------------------------
// 3. P95 Latency check on current 2,771-phrase DB
// ---------------------------------------------------------------------------
const latencies = [];
for (const tc of FROZEN_100) {
  const t0 = performance.now();
  matcher.matchReply(tc.msg, { stage: 2, personality: 'auto', goal: 'auto', seed: 42 });
  latencies.push(performance.now() - t0);
}
latencies.sort((a, b) => a - b);
const p50 = latencies[Math.floor(latencies.length * 0.5)];
const p95 = latencies[Math.floor(latencies.length * 0.95)];
const maxMs = latencies[latencies.length - 1];

const report = {
  contentChecks: {
    total: contentTotal,
    passed: contentTotal - contentFailures.length,
    failed: contentFailures.length,
    failures: contentFailures,
  },
  frozen100: {
    total: FROZEN_100.length,
    passed: fPass,
    accuracyPct: Number(((fPass / FROZEN_100.length) * 100).toFixed(2)),
    wrongTopic: fWrong,
    unmatched: fUnmatched,
    zhPassed: FROZEN_100.filter(x => x.lang === 'zh').length - fFailures.filter(x => x.lang === 'zh').length,
    idPassed: FROZEN_100.filter(x => x.lang === 'id').length - fFailures.filter(x => x.lang === 'id').length,
    failures: fFailures,
  },
  perf: {
    samples: latencies.length,
    p50Ms: Number(p50.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
    maxMs: Number(maxMs.toFixed(2)),
    gateP95Ms: 50,
    passed: p95 <= 50,
  },
};

console.log(JSON.stringify(report, null, 2));

if (contentFailures.length > 0 || !report.perf.passed) {
  process.exitCode = 1;
}
