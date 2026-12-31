'use strict';

/**
 * V2.7 Final Independent Review Verification:
 * 1. Final reply-content compatibility assertions reading REAL matcher fields
 *    (c.zh, c.indo, c.primary, c.secondary, c.adviceText, c.contentType)
 *    - Fails if candidates are empty when replies are expected
 *    - Verifies actual reply text (not just option IDs)
 * 2. FROZEN_100 (original untouched questions + original blind tags + raw score)
 *    PLUS auditable SEMANTIC_TOPIC_MAP (calibrated score reported separately)
 * 3. FINAL_FROZEN_100 (100 BRAND-NEW natural expressions: 50 ZH + 50 ID,
 *    evaluated ONCE with ZERO tuning against them)
 * 4. 171-topic ZH/ID input expression coverage audit
 * 5. P95 latency benchmark on full 2,771-phrase DB (gate <= 50ms)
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

const realTopicIds = new Set(bundle.topics.map(t => t.id));
const matcher = LM.createEngine(bundle);

function readReplyText(opt) {
  if (!opt) return { zh: '', indo: '', display: '', contentType: 'unknown' };
  const contentType = opt.contentType || 'reply';
  const zh = String(opt.zh || opt.secondary || '').trim();
  const indo = String(opt.indo || opt.primary || '').trim();
  const advice = String(opt.adviceText || '').trim();
  const display = contentType === 'noReply' || contentType === 'advice'
    ? advice
    : (zh || indo);
  return { zh, indo, advice, display, contentType };
}

function getTopReplies(msg, stage = 2) {
  const res = matcher.matchReply(msg, { stage, personality: 'auto', goal: 'auto', seed: 42 });
  const batch = res.status === 'matched' && Array.isArray(res.options)
    ? res.options.slice(0, 3)
    : [];
  return { res, batch };
}

// ---------------------------------------------------------------------------
// 1. Reply-content compatibility assertions (actual text, real fields, non-empty)
// ---------------------------------------------------------------------------
const CONTENT_CHECKS = [
  {
    name: 'No-appetite must return non-empty empathetic reply and never "还行"',
    msgs: ['我不想吃饭', '早上不想吃早饭', '今天不太想吃晚饭'],
    assert: ({ batch }) => {
      if (batch.length === 0) return 'Empty candidate batch returned';
      for (const c of batch) {
        const id = c.id || '';
        const t = readReplyText(c);
        if (t.contentType === 'reply' && !t.zh && !t.indo) {
          return `Blank reply text for ${id}`;
        }
        if (id === 'chat-395' || /^还行[。！]?$/.test(t.zh) || /通常代表其实挺不错/.test(t.zh)) {
          return `Returned forbidden dismissive reply ${id}: "${t.zh}"`;
        }
      }
      return null;
    },
  },
  {
    name: 'Solo-dining negation must return companionship reply text (ZH & ID)',
    msgs: ['我不想一个人吃饭'],
    assert: ({ batch }) => {
      if (batch.length === 0) return 'Empty candidate batch returned';
      const hasCompanionship = batch.some(c => {
        const t = readReplyText(c);
        return /陪|伴|一起吃|饭搭子/.test(t.zh) && /temen|bareng|sendirian|online/.test(t.indo.toLowerCase());
      });
      return hasCompanionship
        ? null
        : `Top replies lack bilingual companionship: ${batch.map(c => readReplyText(c).zh).join(' | ')}`;
    },
  },
  {
    name: 'Compound contrast "don\'t want movie, let\'s eat" must route to eating invite with food text',
    msgs: ['我不想看电影，我们一起吃饭吧'],
    assert: ({ res, batch }) => {
      if (batch.length === 0) return 'Empty candidate batch returned';
      if (res.topic?.id === 'reject_date' || res.topic?.id === 'stop_contact') {
        return `Wrongly routed to ${res.topic.id}`;
      }
      const hasEatInvite = batch.some(c => {
        const t = readReplyText(c);
        return /吃什么|吃饭|陪你吃|餐厅|约饭/.test(t.zh) && /makan|resto|bareng/.test(t.indo.toLowerCase());
      });
      return hasEatInvite
        ? null
        : `Top replies do not address eating invite: ${batch.map(c => readReplyText(c).zh).join(' | ')}`;
    },
  },
  {
    name: 'Refusing meet / cancelling must not fabricate illness, party, or strangers',
    msgs: ['我不想跟你见面', '今天先不去了，取消见面吧', '取消见面吧改天'],
    assert: ({ batch }) => {
      if (batch.length === 0) return 'Empty candidate batch returned';
      for (const c of batch) {
        const t = readReplyText(c);
        if (t.contentType === 'reply' && !t.zh && !t.indo) return `Blank reply text for ${c.id}`;
        if (/状态不好|不熟的人聚会|生病|发烧|硬撑着出门/.test(t.zh)) {
          return `Fabricated physical/party detail in ${c.id}: "${t.zh}"`;
        }
        if (/kurang enak badan|sakit|demam|pesta/.test(t.indo.toLowerCase())) {
          return `Fabricated physical/party detail (ID) in ${c.id}: "${t.indo}"`;
        }
      }
      return null;
    },
  },
  {
    name: 'Direct scheduling/location/arrival questions must lead with concrete text answers',
    msgs: [
      { msg: '几点见面', reZh: /点|下午|傍晚|时间|方便/, reId: /jam|sore|malam|waktu|kapan/i },
      { msg: '在哪里见面', reZh: /地方|店|地铁|位置|选|哪|区域/, reId: /tempat|lokasi|mana|kafe|dekat|area|tengah|daerah/i },
      { msg: '你到家了吗', reZh: /到家|路上|快到/, reId: /rumah|jalan|nyampe|sampai/i },
    ],
    isObj: true,
    assert: ({ batch }, item) => {
      if (batch.length < 2) return `Fewer than 2 concrete replies returned (${batch.length})`;
      const hits = batch.slice(0, 2).filter(c => {
        const t = readReplyText(c);
        return item.reZh.test(t.zh) && item.reId.test(t.indo);
      }).length;
      if (hits < 2) {
        return `Top 2 replies are not concrete ZH+ID answers: ${batch.slice(0, 2).map(c => readReplyText(c).zh).join(' | ')}`;
      }
      return null;
    },
  },
  {
    name: 'Explicit stop contact must return non-empty noReply/advice text without pressuring',
    msgs: ['别再联系我了', 'Jangan hubungi aku lagi'],
    assert: ({ res, batch }) => {
      if (batch.length === 0) return 'Empty candidate batch returned';
      if (res.topic?.id !== 'stop_contact') return `Expected stop_contact, got ${res.topic?.id}`;
      const top = readReplyText(batch[0]);
      if (top.contentType !== 'noReply' && top.contentType !== 'advice') {
        return `Expected noReply/advice at top, got ${top.contentType}`;
      }
      if (!top.advice || /不再回复|停止联系/.test(top.advice) === false) {
        return `Missing clear stop-contact advice: "${top.advice}"`;
      }
      return null;
    },
  },
];

const contentFailures = [];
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
// 2. Auditable Semantic Topic Mapping Table (maps blind non-existent labels
//    to real existing topicIds in data/reply-topics.json — NEVER modifies data!)
// ---------------------------------------------------------------------------
const SEMANTIC_TOPIC_MAP = {
  afternoon_slump: ['sleepy', 'tired', 'lazy_mager'],
  arrived: ['home', 'otw', 'on_way_to_meet'],
  ask_help: ['busy', 'greeting', 'thanks'],
  ask_location: ['ask_you_where', 'otw', 'home'],
  ask_opinion: ['compliment_you', 'outfit_selfie_share', 'tiny_daily_share'],
  bye: ['goodnight', 'phone_low_battery', 'busy', 'offwork'],
  care_you: ['goodnight', 'bedtime', 'ask_you_eat', 'drink_water', 'health'],
  clumsy: ['minor_bad_luck', 'tiny_daily_share', 'coffee_time'],
  daily_check: ['ask_you_where', 'greeting', 'fine', 'busy'],
  exam: ['study_stress', 'scared_nervous'],
  exam_done: ['study_stress', 'small_win_brag', 'good_mood', 'offwork'],
  family: ['family_dinner', 'homesick', 'family_sick'],
  fitness: ['gym_workout', 'exercise', 'small_win_brag'],
  food_pref: ['ask_you_eat', 'hungry', 'tiny_daily_share'],
  getting_to_know: ['first_chat_awkward', 'just_added_contact', 'hobby', 'weekend_plan'],
  haircut: ['outfit_selfie_share', 'compliment_you'],
  health: ['drink_water', 'sick', 'care_you', 'morning'],
  homebody: ['lazy_mager', 'did_nothing', 'tired', 'reject_date'],
  how_are_you: ['greeting', 'fine', 'ask_you_tired', 'busy'],
  introvert_recharge: ['space', 'tired', 'lazy_mager'],
  laughing: ['compliment_you', 'flirt_back', 'teasing_you', 'dry_reply_short'],
  low_battery: ['phone_low_battery', 'busy'],
  pain: ['sick', 'minor_bad_luck', 'tired'],
  plan: ['weekend_plan', 'gym_workout', 'small_win_brag'],
  school: ['study_stress', 'exam_fail'],
  selfie_photo: ['outfit_selfie_share', 'compliment_you', 'send_photo'],
  venting: ['work_vent', 'sad', 'thanks', 'tired'],
  vulnerable: ['sad', 'scared_nervous', 'tiny_daily_share', 'missyou'],
  weather: ['hot_weather', 'cold_weather', 'rain'],
  woke_up: ['morning', 'sleepy', 'woke_groggy'],
  invite_eat: ['ask_you_eat'],
  invite_movie: ['invite_movie_show', 'music_movie'],
  exercise: ['gym_workout', 'workout'],
  drink_water: ['care_you', 'fine', 'morning'],
  work_vent: ['busy', 'overtime', 'tired', 'work_stress'],
  good_mood: ['small_win_brag', 'payday', 'compliment_you', 'fine'],
  proud_win: ['small_win_brag', 'good_mood', 'payday'],
  gym_workout: ['exercise', 'workout', 'small_win_brag', 'tired'],
  travel: ['holiday_trip', 'otw', 'home', 'tiny_daily_share'],
  pet: ['tiny_daily_share', 'good_mood', 'cute'],
  cute: ['tiny_daily_share', 'compliment_you'],
  greeting: ['morning', 'ask_you_where', 'long_time_no_chat', 'first_chat_awkward'],
  hobby: ['reading_book', 'gaming_time', 'music_movie', 'weekend_plan'],
  day_off: ['offwork', 'weekend_plan', 'did_nothing', 'fine'],
};

function expandExpected(expected) {
  const out = new Set();
  for (const tag of expected) {
    if (realTopicIds.has(tag)) out.add(tag);
    for (const mapped of (SEMANTIC_TOPIC_MAP[tag] || [])) {
      if (realTopicIds.has(mapped)) out.add(mapped);
    }
  }
  return [...out];
}

// Original untouched FROZEN_100 (from prior PR #22 revision)
const FROZEN_100 = [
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

// ---------------------------------------------------------------------------
// 3. BRAND-NEW FINAL_FROZEN_100 (50 ZH + 50 ID) — NEVER tuned against!
// ---------------------------------------------------------------------------
const FINAL_FROZEN_100 = [
  // 50 Chinese
  { lang: 'zh', msg: '刚才开了一下午会累死了', expected: ['busy', 'tired', 'overtime'] },
  { lang: 'zh', msg: '我今天不想出门想在家躺着', expected: ['lazy_mager', 'did_nothing', 'tired', 'reject_date'] },
  { lang: 'zh', msg: '晚上一起喝点东西吗', expected: ['invite_coffee_tea', 'coffee_time', 'transition_to_date', 'ask_you_eat'] },
  { lang: 'zh', msg: '刚到公司准备干活', expected: ['busy', 'morning', 'otw'] },
  { lang: 'zh', msg: '你昨天睡得怎么样', expected: ['morning', 'sleepy', 'insomnia', 'goodnight'] },
  { lang: 'zh', msg: '我的手机只剩百分之五的电了', expected: ['phone_low_battery', 'busy'] },
  { lang: 'zh', msg: '今天终于把那个大项目搞定了', expected: ['small_win_brag', 'offwork', 'good_mood'] },
  { lang: 'zh', msg: '明天还要早起赶地铁', expected: ['traffic', 'sleepy', 'bedtime', 'busy'] },
  { lang: 'zh', msg: '我爸妈周末要来看我', expected: ['family_dinner', 'homesick', 'weekend_plan'] },
  { lang: 'zh', msg: '你猜我刚刚在路上遇见谁了', expected: ['tiny_daily_share', 'traffic', 'otw'] },
  { lang: 'zh', msg: '好想喝一杯热拿铁', expected: ['coffee_time', 'hungry', 'cold_weather'] },
  { lang: 'zh', msg: '感觉自己快感冒了嗓子疼', expected: ['sick', 'tired'] },
  { lang: 'zh', msg: '你今天穿得应该很好看吧', expected: ['compliment_you', 'outfit_selfie_share'] },
  { lang: 'zh', msg: '别问了我考砸了', expected: ['exam_fail', 'sad', 'study_stress'] },
  { lang: 'zh', msg: '这个周末打算去爬山吗', expected: ['weekend_plan', 'invite_walk_stroll', 'transition_to_date'] },
  { lang: 'zh', msg: '刚刚不小心睡着了不好意思', expected: ['late_reply_sorry', 'apology_received', 'sleepy'] },
  { lang: 'zh', msg: '我今天发薪水请你吃顿好的', expected: ['payday', 'ask_you_eat', 'small_win_brag'] },
  { lang: 'zh', msg: '外头下雨了我还在公司呢', expected: ['rain', 'overtime', 'busy', 'offwork'] },
  { lang: 'zh', msg: '你最近怎么很少发消息', expected: ['why_no_text_first', 'slow_reply', 'long_time_no_chat'] },
  { lang: 'zh', msg: '我们好久没见面了', expected: ['long_time_no_chat', 'missyou', 'transition_to_date'] },
  { lang: 'zh', msg: '晚上打两把游戏放松一下', expected: ['gaming_time', 'invite_game', 'offwork'] },
  { lang: 'zh', msg: '刚理完发觉得有点短', expected: ['outfit_selfie_share', 'tiny_daily_share'] },
  { lang: 'zh', msg: '你先忙不用急着回我', expected: ['busy', 'space', 'late_reply_sorry'] },
  { lang: 'zh', msg: '吃太撑了晚上打算走两步', expected: ['full_eating', 'invite_walk_stroll', 'ate'] },
  { lang: 'zh', msg: '别再发消息打扰我了', expected: ['stop_contact', 'space'] },
  { lang: 'zh', msg: '我明天要去出差两天', expected: ['busy', 'holiday_trip', 'otw'] },
  { lang: 'zh', msg: '昨天那部电影真的很好看', expected: ['music_movie', 'invite_movie_show', 'tiny_daily_share'] },
  { lang: 'zh', msg: '最近工作压力好大想辞职', expected: ['work_stress', 'overtime', 'tired', 'unemployed', 'sad'] },
  { lang: 'zh', msg: '你今天吃午饭了没有', expected: ['ask_you_eat', 'ate'] },
  { lang: 'zh', msg: '太热了空调都不管用', expected: ['hot_weather', 'tired'] },
  { lang: 'zh', msg: '晚上记得早点休息别熬夜', expected: ['goodnight', 'bedtime', 'care_you'] },
  { lang: 'zh', msg: '我现在刚走出公司大门', expected: ['offwork', 'otw', 'home'] },
  { lang: 'zh', msg: '这周末有空出来看电影不', expected: ['invite_movie_show', 'music_movie', 'weekend_plan', 'transition_to_date'] },
  { lang: 'zh', msg: '有点想你了但是怕打扰你', expected: ['missyou', 'space', 'testing_feelings'] },
  { lang: 'zh', msg: '我刚刚搬完家累得不行', expected: ['moving_house', 'tired'] },
  { lang: 'zh', msg: '早上起晚了差点迟到', expected: ['morning', 'date_running_late', 'minor_bad_luck', 'traffic'] },
  { lang: 'zh', msg: '车胎扎了正在路边等救援', expected: ['car_trouble', 'minor_bad_luck', 'traffic'] },
  { lang: 'zh', msg: '刚抢到偶像演唱会门票', expected: ['concert_event', 'small_win_brag', 'good_mood'] },
  { lang: 'zh', msg: '今天下午一直在看小说', expected: ['reading_book', 'did_nothing', 'lazy_mager'] },
  { lang: 'zh', msg: '不好意思刚才手机静音没看到', expected: ['missed_call', 'late_reply_sorry', 'apology_received'] },
  { lang: 'zh', msg: '我今天真的有点不开心', expected: ['sad', 'tired', 'space'] },
  { lang: 'zh', msg: '和家人一起吃饭好温馨', expected: ['family_dinner', 'homesick', 'good_mood'] },
  { lang: 'zh', msg: '明天几点在哪里碰面啊', expected: ['ask_meet_time', 'ask_meet_place', 'confirm_date_detail'] },
  { lang: 'zh', msg: '刚加上你有点不知道说啥', expected: ['just_added_contact', 'first_chat_awkward', 'awkward_silence'] },
  { lang: 'zh', msg: '跟你聊完心情好了好多', expected: ['compliment_you', 'thanks', 'good_mood'] },
  { lang: 'zh', msg: '我不想跟你去了下次吧', expected: ['reject_date', 'date_reschedule'] },
  { lang: 'zh', msg: '肚子好饿想点个夜宵', expected: ['hungry', 'ask_you_eat'] },
  { lang: 'zh', msg: '凌晨两点还是完全睡不着', expected: ['insomnia', 'sleepy', 'bedtime'] },
  { lang: 'zh', msg: '你说话真的好让人舒服', expected: ['compliment_you', 'flirt_back'] },
  { lang: 'zh', msg: '晚安啦明天见', expected: ['goodnight', 'bedtime', 'transition_to_date'] },

  // 50 Indonesian
  { lang: 'id', msg: 'Tadi rapat seharian bikin pusing banget', expected: ['busy', 'tired', 'sick'] },
  { lang: 'id', msg: 'Hari ini pengen di rumah aja males keluar', expected: ['lazy_mager', 'did_nothing', 'reject_date', 'home'] },
  { lang: 'id', msg: 'Malam ini ngopi bareng yuk', expected: ['coffee_time', 'invite_coffee_tea', 'transition_to_date'] },
  { lang: 'id', msg: 'Baru nyampe kantor nih mulai kerja', expected: ['busy', 'morning', 'otw'] },
  { lang: 'id', msg: 'Baterai HPku tinggal 5 persen nih', expected: ['phone_low_battery', 'busy'] },
  { lang: 'id', msg: 'Akhirnya proyek besarnya selesai juga', expected: ['small_win_brag', 'offwork', 'good_mood'] },
  { lang: 'id', msg: 'Besok harus bangun pagi banget nih', expected: ['morning', 'sleepy', 'bedtime', 'busy'] },
  { lang: 'id', msg: 'Lagi makan malam sama keluarga di rumah', expected: ['family_dinner', 'homesick', 'ate'] },
  { lang: 'id', msg: 'Cuaca hari ini panas bgt ya', expected: ['hot_weather', 'tired'] },
  { lang: 'id', msg: 'Kayaknya aku mau flu deh tenggorokan sakit', expected: ['sick', 'tired'] },
  { lang: 'id', msg: 'Jangan telpon aku lagi ya', expected: ['stop_contact', 'reject_date', 'boundary'] },
  { lang: 'id', msg: 'Maaf bgt baru balas, tadi ketiduran', expected: ['late_reply_sorry', 'sleepy', 'apology_received'] },
  { lang: 'id', msg: 'Akhirnya udah gajian nih, makan enak yuk', expected: ['payday', 'ask_you_eat', 'small_win_brag'] },
  { lang: 'id', msg: 'Lagi hujan deras, belum bisa pulang', expected: ['rain', 'overtime', 'busy', 'offwork'] },
  { lang: 'id', msg: 'Kok km jarang chat duluan sih', expected: ['why_no_text_first', 'slow_reply', 'long_time_no_chat'] },
  { lang: 'id', msg: 'Udah lama bgt nggak ngobrol sama kamu', expected: ['long_time_no_chat', 'missyou'] },
  { lang: 'id', msg: 'Mabar game sebentar yuk malam ini', expected: ['gaming_time', 'friends_hangout'] },
  { lang: 'id', msg: 'Baru potong rambut nih menurutmu gimana', expected: ['outfit_selfie_share', 'compliment_you'] },
  { lang: 'id', msg: 'Santai aja, selesaikan kerjaanmu dulu', expected: ['busy', 'space', 'late_reply_sorry'] },
  { lang: 'id', msg: 'Kekenyangan banget habis makan siang', expected: ['full_eating', 'ate'] },
  { lang: 'id', msg: 'Tadi motornya mogok di tengah jalan', expected: ['car_trouble', 'minor_bad_luck', 'traffic'] },
  { lang: 'id', msg: 'Lagi pindahan kos capek parah', expected: ['moving_house', 'tired'] },
  { lang: 'id', msg: 'Dapet tiket konser nih seneng banget', expected: ['concert_event', 'small_win_brag', 'good_mood'] },
  { lang: 'id', msg: 'Lagi baca novel sambil rebahan', expected: ['reading_book', 'lazy_mager'] },
  { lang: 'id', msg: 'Maaf tadi hp di silent nggak denger telpon', expected: ['missed_call', 'late_reply_sorry', 'apology_received'] },
  { lang: 'id', msg: 'Lagi sedih banget hari ini', expected: ['sad', 'space', 'tired'] },
  { lang: 'id', msg: 'Jam berapa kita ketemu besok?', expected: ['ask_meet_time', 'confirm_date_detail'] },
  { lang: 'id', msg: 'Enaknya ketemu di kafe mana ya?', expected: ['ask_meet_place', 'confirm_date_detail', 'coffee_time'] },
  { lang: 'id', msg: 'Baru add kamu nih agak canggung', expected: ['just_added_contact', 'first_chat_awkward'] },
  { lang: 'id', msg: 'Makasih ya udah bikin aku senyum lagi', expected: ['thanks', 'compliment_you', 'good_mood'] },
  { lang: 'id', msg: 'Aku nggak jadi ikut ya, lain kali aja', expected: ['reject_date', 'date_reschedule'] },
  { lang: 'id', msg: 'Laper parah pengen makan mie', expected: ['hungry', 'ask_you_eat'] },
  { lang: 'id', msg: 'Udah jam 2 pagi masih blm bisa tidur', expected: ['insomnia', 'sleepy', 'bedtime'] },
  { lang: 'id', msg: 'Kamu baik banget sih makasih ya', expected: ['compliment_you', 'thanks'] },
  { lang: 'id', msg: 'Selamat malam, mimpi indah ya', expected: ['goodnight', 'bedtime'] },
  { lang: 'id', msg: 'Baru bangun nih, selamat pagi', expected: ['morning', 'sleepy'] },
  { lang: 'id', msg: 'Aku lagi mager banget hari ini', expected: ['lazy_mager', 'did_nothing', 'tired'] },
  { lang: 'id', msg: 'Bosen banget di rumah nggak ada kerjaan', expected: ['bored', 'did_nothing', 'lazy_mager'] },
  { lang: 'id', msg: 'Lagi otw ke rumahmu ya', expected: ['otw', 'on_way_to_meet'] },
  { lang: 'id', msg: 'Aku udah sampai rumah dengan selamat', expected: ['home'] },
  { lang: 'id', msg: 'Kangen banget sama masakan mama', expected: ['homesick', 'family_dinner'] },
  { lang: 'id', msg: 'Nilai ujianku turun banget sedih', expected: ['exam_fail', 'study_stress', 'sad'] },
  { lang: 'id', msg: 'Tahun ini belum naik gaji nih', expected: ['no_raise', 'work_stress', 'sad'] },
  { lang: 'id', msg: 'Baru selesai shift malam capek pol', expected: ['night_shift_done', 'tired', 'offwork'] },
  { lang: 'id', msg: 'Aku nggak capek kok masih seger', expected: ['fine', 'good_mood'] },
  { lang: 'id', msg: 'Bentar lagi nyampe depan gedung', expected: ['on_way_to_meet', 'otw'] },
  { lang: 'id', msg: 'Ayo weekend ini jalan-jalan ke taman', expected: ['invite_walk_stroll', 'weekend_plan'] },
  { lang: 'id', msg: 'Jangan begadang terus, jaga kesehatan', expected: ['goodnight', 'bedtime'] },
  { lang: 'id', msg: 'Bukan nggak mau balas, tadi sibuk banget', expected: ['busy', 'late_reply_sorry'] },
  { lang: 'id', msg: 'Senang banget bisa ngobrol sama kamu', expected: ['compliment_you', 'good_mood', 'after_first_date'] },
];

function evalSet(dataset, useMap) {
  let pass = 0, wrong = 0, unmatched = 0;
  const failures = [];
  for (const tc of dataset) {
    const { res } = getTopReplies(tc.msg, 2);
    const actual = res.status === 'matched' ? (res.topic?.id || 'unknown') : res.status;
    const allowed = useMap ? expandExpected(tc.expected) : tc.expected;
    if (allowed.includes(actual)) {
      pass++;
    } else {
      if (res.status === 'unmatched') unmatched++;
      else wrong++;
      failures.push({ lang: tc.lang, msg: tc.msg, expected: tc.expected, actual });
    }
  }
  return {
    total: dataset.length,
    passed: pass,
    accuracyPct: Number(((pass / dataset.length) * 100).toFixed(2)),
    wrongTopic: wrong,
    unmatched,
    zhPassed: dataset.filter(x => x.lang === 'zh').length - failures.filter(x => x.lang === 'zh').length,
    idPassed: dataset.filter(x => x.lang === 'id').length - failures.filter(x => x.lang === 'id').length,
    failures,
  };
}

// ---------------------------------------------------------------------------
// 4. 171-topic ZH/ID input expression coverage audit
// ---------------------------------------------------------------------------
const CJK = /[\u4e00-\u9fff]/;
const topicCoverage = bundle.topics.map(t => {
  const keys = t.keys || [];
  const zh = keys.filter(k => CJK.test(k)).length;
  const id = keys.filter(k => !CJK.test(k)).length;
  return { id: t.id, zh, id, totalKeys: keys.length, opts: (t.options || []).length };
});
const coverageSummary = {
  totalTopics: topicCoverage.length,
  totalKeys: topicCoverage.reduce((s, x) => s + x.totalKeys, 0),
  avgZhKeys: Number((topicCoverage.reduce((s, x) => s + x.zh, 0) / topicCoverage.length).toFixed(2)),
  avgIdKeys: Number((topicCoverage.reduce((s, x) => s + x.id, 0) / topicCoverage.length).toFixed(2)),
  topicsZhGe6: topicCoverage.filter(x => x.zh >= 6).length,
  topicsIdGe6: topicCoverage.filter(x => x.id >= 6).length,
  topicsBothGe6: topicCoverage.filter(x => x.zh >= 6 && x.id >= 6).length,
};

// ---------------------------------------------------------------------------
// 5. P95 Latency check on current 2,771-phrase DB
// ---------------------------------------------------------------------------
const latencies = [];
for (const tc of [...FROZEN_100, ...FINAL_FROZEN_100]) {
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
  frozen100Raw: evalSet(FROZEN_100, false),
  frozen100Calibrated: evalSet(FROZEN_100, true),
  finalFrozen100Raw: evalSet(FINAL_FROZEN_100, false),
  finalFrozen100Calibrated: evalSet(FINAL_FROZEN_100, true),
  coverageSummary,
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
