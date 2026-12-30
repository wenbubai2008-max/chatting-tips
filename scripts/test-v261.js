#!/usr/bin/env node
/**
 * V2.6.1 Independent Daily Colloquial Matching & Applicability Suite
 * - 220 independent daily colloquial inputs (110 Chinese + 110 Indonesian)
 * - Not constructed from topic.keys and not hardcoded into rules
 * - Checks BOTH topic/fact matching AND actual batch-1 / batch-2 recommended candidates
 *   (no generic greeting leaks on invites, no subject reversal, no boundary violations)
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

// 220 independent daily colloquial cases: [input, allowedTopicsArray, optionalRuleTag]
// ruleTag: 'invite_eat' | 'invite_coffee' | 'invite_movie' | 'invite_game' | 'invite_call' | 'invite_hangout' | 'ask_home_yet' | 'partner_missed' | 'boundary' | 'neg_tired'
const CASES_220 = [
  // --- Chinese (110) ---
  // Invites (24)
  ['今晚一起吃饭吗', ['ask_you_eat'], 'invite_eat'],
  ['今晚要不要一起吃个饭', ['ask_you_eat'], 'invite_eat'],
  ['明天中午要不要一起吃顿饭', ['ask_you_eat'], 'invite_eat'],
  ['下班一起去吃火锅吧', ['ask_you_eat'], 'invite_eat'],
  ['要不要一起去吃点夜宵', ['ask_you_eat'], 'invite_eat'],
  ['陪我一起吃个晚饭呗', ['ask_you_eat'], 'invite_eat'],
  ['要不要一起喝杯咖啡', ['coffee_time'], 'invite_coffee'],
  ['下午一起喝奶茶吧', ['coffee_time'], 'invite_coffee'],
  ['陪我喝杯咖啡聊会儿天', ['coffee_time'], 'invite_coffee'],
  ['周末要不要一起喝一杯', ['coffee_time'], 'invite_coffee'],
  ['晚上一起看电影吗', ['music_movie'], 'invite_movie'],
  ['要不要一起看场电影', ['music_movie'], 'invite_movie'],
  ['今晚陪我追剧吧', ['music_movie'], 'invite_movie'],
  ['一起玩游戏吧', ['gaming_time'], 'invite_game'],
  ['要不要一起打两局游戏', ['gaming_time'], 'invite_game'],
  ['今晚一起开黑不', ['gaming_time'], 'invite_game'],
  ['晚上打个电话吗', ['phone_call_invite'], 'invite_call'],
  ['一会儿方便打语音吗', ['phone_call_invite'], 'invite_call'],
  ['要不要晚上连麦聊会儿', ['phone_call_invite'], 'invite_call'],
  ['出去散个步吗', ['friends_hangout'], 'invite_hangout'],
  ['要不要一起出门走走', ['friends_hangout'], 'invite_hangout'],
  ['一起去逛街吗', ['shopping_spree'], 'invite_hangout'],
  ['周末要不见一面', ['transition_to_date'], 'invite_hangout'],
  ['哪天要不要一起约会', ['transition_to_date'], 'invite_hangout'],

  // Direct questions (12)
  ['你到家了吗', ['ask_you_where'], 'ask_home_yet'],
  ['你到家里没', ['ask_you_where'], 'ask_home_yet'],
  ['现在到家了吗', ['ask_you_where'], 'ask_home_yet'],
  ['你忙完了吗', ['ask_you_where'], 'ask_busy_done'],
  ['忙完没呀', ['ask_you_where'], 'ask_busy_done'],
  ['你吃早饭了吗', ['ask_you_eat']],
  ['你吃午饭了吗', ['ask_you_eat']],
  ['你吃晚饭了吗', ['ask_you_eat']],
  ['你今天累不累呀', ['ask_you_tired']],
  ['你怎么没接电话', ['missed_call']],
  ['为什么刚才不接我电话', ['missed_call']],
  ['你在哪儿呢', ['ask_you_where']],

  // Apologies & missed calls (10)
  ['不好意思我没接到电话', ['missed_call'], 'partner_missed'],
  ['抱歉刚看到有未接来电', ['missed_call'], 'partner_missed'],
  ['不好意思刚才没听到电话', ['missed_call'], 'partner_missed'],
  ['对不起我睡着了没接到', ['missed_call'], 'partner_missed'],
  ['抱歉今天忙太晚回你', ['late_reply_sorry', 'apology_received']],
  ['不好意思让你久等了', ['apology_received', 'late_reply_sorry']],
  ['刚刚回消息太慢了抱歉', ['late_reply_sorry', 'apology_received']],
  ['对不起今天说话有点冲', ['apology_received']],
  ['是我没说清楚不好意思', ['apology_received']],
  ['刚才忘回你了真抱歉', ['late_reply_sorry', 'apology_received']],

  // Boundary & negation (16)
  ['我不想再见你了', ['boundary', 'reject_date'], 'boundary'],
  ['不要再找我了', ['boundary', 'stop_contact'], 'boundary'],
  ['我想一个人静一静', ['need_space', 'boundary', 'solitude'], 'boundary'],
  ['别一直给我发消息了', ['boundary', 'stop_contact'], 'boundary'],
  ['我们还是保持距离吧', ['boundary'], 'boundary'],
  ['我不累', ['fine'], 'neg_tired'],
  ['我真的不累呀', ['fine'], 'neg_tired'],
  ['我今天不困', ['fine', 'morning', 'insomnia']],
  ['我没生气真的', ['fine', 'not_angry', 'apology_received']],
  ['我今天没上班', ['did_nothing', 'day_off', 'fine']],
  ['我明天不上夜班', ['busy', 'day_off', 'fine']],
  ['明天我要上白班不是夜班', ['busy']],
  ['我今晚不用加班', ['offwork', 'day_off', 'fine']],
  ['我还没下班呢', ['busy', 'overtime', 'night_shift_work']],
  ['我还没到家还在路上', ['otw', 'home']],
  ['我没吃晚饭呢', ['hungry', 'ate']],

  // Work, shift, sleep, meal status (24)
  ['我刚下夜班', ['night_shift_done', 'offwork']],
  ['夜班终于熬结束了', ['night_shift_done']],
  ['上完夜班整个人都空了', ['night_shift_done', 'tired']],
  ['今天又要加班到很晚', ['overtime', 'busy']],
  ['老板临时让我改第七版方案', ['overtime', 'busy', 'work_stress']],
  ['今天终于发工资了', ['payday']],
  ['刚把一个难搞的任务做完了', ['task_done', 'project_done', 'small_win_brag']],
  ['我准备去上班啦', ['morning', 'busy', 'otw']],
  ['终于下班回家了', ['offwork', 'home']],
  ['我刚到家雨就停了', ['home', 'rain']],
  ['我刚进门雨就不下了', ['home', 'rain']],
  ['好困啊眼睛都睁不开', ['sleepy']],
  ['昨晚失眠一宿没睡好', ['insomnia', 'tired']],
  ['我刚起床还有点迷糊', ['woke', 'morning']],
  ['早上好呀今天加油', ['morning']],
  ['晚安啦早点睡', ['bedtime']],
  ['我饿得前胸贴后背了', ['hungry']],
  ['刚才吃饱了撑得不想动', ['ate']],
  ['我正在吃饭呢晚点回', ['currently_eating', 'ate']],
  ['今天啥都不想干就想躺着', ['did_nothing', 'lazy_mager']],
  ['周末终于要来啦', ['friday_vibes', 'weekend_plan']],
  ['今天降温了记得多穿点', ['cold_weather', 'weather']],
  ['外面下大雨没带伞', ['rain', 'rain_commute']],
  ['今天去健身房练完好爽', ['gym_workout']],

  // Emotions, relationship, daily shares (24)
  ['今天心情低落不太开心', ['sad', 'bad_day']],
  ['工作压力好大有点崩溃', ['work_stress', 'tired', 'sad']],
  ['今天有点头疼不太舒服', ['sick']],
  ['爸爸今天复查结果还没出来', ['family_health', 'checkup', 'parent_sick']],
  ['爸爸复查结果挺好的', ['family_health', 'checkup', 'good_news_general']],
  ['爸爸的手术取消了', ['family_health', 'surgery']],
  ['今天好想我妈妈', ['homesick', 'miss_family', 'family_health']],
  ['突然有点想你了', ['missyou']],
  ['想你但是不敢打扰你', ['missyou']],
  ['你今天说话好温柔呀', ['compliment_you', 'got_praised']],
  ['谢谢你一直陪着我', ['thanks', 'sweet_moment']],
  ['你是不是对别人都这么好', ['jealous_test', 'testing_feelings']],
  ['我们现在算什么关系呀', ['testing_feelings', 'define_relationship']],
  ['刚刚加了你微信有点紧张', ['just_added_contact', 'first_meet']],
  ['好久没联系了最近还好吗', ['long_time_no_chat', 'reconnect']],
  ['看我今天穿的新衣服', ['outfit_selfie_share', 'compliment_you', 'haircut_style']],
  ['今天买衣服从50万砍到25万', ['bargain_success']],
  ['拍了一百张照片就满意这一张', ['compliment_you', 'photo_share', 'tiny_daily_share']],
  ['走路踩了一脚水坑袜子湿了', ['minor_bad_luck', 'rain']],
  ['今天终于修好一个折腾好久的bug', ['small_win_brag', 'task_done']],
  ['为什么你从来不先找我', ['why_no_text_first', 'slow_reply']],
  ['今天见面特别开心', ['first_date_after', 'after_first_date']],
  ['我一个人静一下就好', ['need_space', 'solitude']],
  ['正在玩游戏呢等会聊', ['gaming_time']],

  // --- Indonesian (110) ---
  // Invites (24)
  ['Yuk makan bareng', ['ask_you_eat'], 'invite_eat'],
  ['Makan bareng yuk malam ini', ['ask_you_eat'], 'invite_eat'],
  ['Ayo makan bareng nanti siang', ['ask_you_eat'], 'invite_eat'],
  ['Sarapan bareng yuk', ['ask_you_eat'], 'invite_eat'],
  ['Makan bareng ga nanti?', ['ask_you_eat'], 'invite_eat'],
  ['Ngopi yuk', ['coffee_time'], 'invite_coffee'],
  ['Yuk ngopi sore ini', ['coffee_time'], 'invite_coffee'],
  ['Ayo ngopi bareng', ['coffee_time'], 'invite_coffee'],
  ['Kopi yuk bentar', ['coffee_time'], 'invite_coffee'],
  ['Nonton yuk', ['music_movie'], 'invite_movie'],
  ['Yuk nonton film malam ini', ['music_movie'], 'invite_movie'],
  ['Ayo nonton bareng', ['music_movie'], 'invite_movie'],
  ['Main game yuk', ['gaming_time'], 'invite_game'],
  ['Yuk main bareng', ['gaming_time'], 'invite_game'],
  ['Ayo main game satu match', ['gaming_time'], 'invite_game'],
  ['Teleponan yuk', ['phone_call_invite'], 'invite_call'],
  ['Yuk telponan malam ini', ['phone_call_invite'], 'invite_call'],
  ['Call bareng yuk bentar', ['phone_call_invite'], 'invite_call'],
  ['Jalan-jalan yuk', ['friends_hangout'], 'invite_hangout'],
  ['Yuk nongkrong sore ini', ['friends_hangout'], 'invite_hangout'],
  ['Belanja yuk', ['shopping_spree'], 'invite_hangout'],
  ['Yuk belanja bareng weekend', ['shopping_spree'], 'invite_hangout'],
  ['Ketemuan yuk', ['transition_to_date'], 'invite_hangout'],
  ['Ayo ketemuan minggu ini', ['transition_to_date'], 'invite_hangout'],

  // Direct questions (12)
  ['Udah sampe rumah belum?', ['ask_you_where'], 'ask_home_yet'],
  ['Udah nyampe rumah belum?', ['ask_you_where'], 'ask_home_yet'],
  ['Kamu udah di rumah belum?', ['ask_you_where'], 'ask_home_yet'],
  ['Udah kelar kerja belum?', ['ask_you_where'], 'ask_busy_done'],
  ['Udah selesai belum?', ['ask_you_where'], 'ask_busy_done'],
  ['Kamu udah sarapan belum?', ['ask_you_eat']],
  ['Udah makan siang belum?', ['ask_you_eat']],
  ['Kamu udah makan belum?', ['ask_you_eat']],
  ['Kamu capek nggak hari ini?', ['ask_you_tired']],
  ['Kenapa kamu nggak angkat telepon?', ['missed_call']],
  ['Kok teleponnya nggak diangkat?', ['missed_call']],
  ['Kamu lagi di mana sekarang?', ['ask_you_where']],

  // Apologies & missed calls (10)
  ['Maaf tadi nggak angkat telepon', ['missed_call'], 'partner_missed'],
  ['Maaf ya tadi ga keangkat', ['missed_call'], 'partner_missed'],
  ['Maaf baru lihat ada missed call', ['missed_call'], 'partner_missed'],
  ['Sorry ketiduran jadi nggak keangkat', ['missed_call'], 'partner_missed'],
  ['Maaf ya telat balas tadi sibuk', ['late_reply_sorry']],
  ['Sorry banget baru pegang hp', ['late_reply_sorry']],
  ['Maaf baru sempat balas nih', ['late_reply_sorry']],
  ['Maaf ya tadi salah ngomong', ['apology_received']],
  ['Aku minta maaf soal tadi', ['apology_received']],
  ['Maaf bikin kamu nunggu lama', ['apology_received', 'late_reply_sorry']],

  // Boundary & negation (16)
  ['Aku nggak mau ketemu lagi', ['boundary', 'reject_date'], 'boundary'],
  ['Jangan hubungi aku lagi ya', ['boundary', 'stop_contact'], 'boundary'],
  ['Aku lagi pengen sendiri dulu', ['need_space', 'boundary', 'solitude'], 'boundary'],
  ['Aku gak mau diganggu dulu', ['need_space', 'boundary', 'solitude'], 'boundary'],
  ['Kayaknya kita jaga jarak dulu', ['boundary'], 'boundary'],
  ['Aku nggak capek', ['fine'], 'neg_tired'],
  ['Aku beneran gak capek kok', ['fine'], 'neg_tired'],
  ['Aku nggak ngantuk kok', ['fine', 'insomnia']],
  ['Aku nggak marah sama kamu', ['fine', 'not_angry']],
  ['Aku nggak masuk kerja hari ini', ['did_nothing', 'day_off', 'fine']],
  ['Aku nggak masuk shift malam hari ini', ['busy', 'day_off', 'fine']],
  ['Malam ini aku nggak kerja', ['offwork', 'day_off', 'fine']],
  ['Aku nggak jadi lembur', ['offwork', 'day_off', 'fine']],
  ['Aku belum pulang kerja nih', ['busy', 'overtime', 'night_shift_work']],
  ['Aku belum sampai rumah', ['otw', 'home']],
  ['Aku belum sarapan hari ini', ['hungry', 'ate']],

  // Work, shift, sleep, meal status (24)
  ['Aku sudah selesai shift malam', ['night_shift_done', 'offwork']],
  ['Habis shift malam akhirnya pagi juga', ['night_shift_done']],
  ['Baru selesai kerja shift malam', ['night_shift_done', 'offwork']],
  ['Hari ini lembur lagi sampai malam', ['overtime', 'busy']],
  ['Capek banget kerjaan numpuk', ['tired', 'work_stress', 'busy']],
  ['Hari ini gajian akhirnya!', ['payday']],
  ['Akhirnya tugasnya beres semua', ['task_done', 'project_done']],
  ['Aku baru mau berangkat kerja', ['morning', 'busy', 'otw']],
  ['Akhirnya pulang kerja juga', ['offwork', 'home']],
  ['Baru sampai rumah, hujannya berhenti', ['home', 'rain']],
  ['Pas masuk rumah malah reda', ['home', 'rain']],
  ['Udah ngantuk banget nih', ['sleepy']],
  ['Semalam susah tidur banget', ['insomnia', 'tired']],
  ['Baru bangun masih agak ngantuk', ['woke', 'morning']],
  ['Selamat pagi semangat ya', ['morning']],
  ['Selamat malam, tidur yang nyenyak', ['bedtime']],
  ['Laper banget belum makan nih', ['hungry']],
  ['Udah makan kenyang banget', ['ate']],
  ['Aku lagi makan nih', ['currently_eating', 'ate']],
  ['Hari ini mager banget pengen rebahan', ['lazy_mager', 'did_nothing']],
  ['Akhirnya hari Jumat besok libur', ['friday_vibes', 'weekend_plan']],
  ['Hujan deres di jalan nih', ['rain', 'rain_commute']],
  ['Aku lagi main game nih', ['gaming_time']],
  ['Aku cuma mau tidur', ['sleepy', 'bedtime']],

  // Emotions, relationship, daily shares (24)
  ['Lagi sedih aja hari ini', ['sad', 'bad_day']],
  ['Stres banget di kantor hari ini', ['work_stress', 'tired']],
  ['Lagi nggak enak badan nih', ['sick']],
  ['Ayah hari ini kontrol tapi hasilnya belum keluar', ['family_health', 'checkup', 'parent_sick']],
  ['Hasil kontrol ayah bagus banget', ['family_health', 'checkup', 'good_news_general']],
  ['Operasi ayah dibatalin', ['family_health', 'surgery']],
  ['Aku kangen ibuku', ['homesick', 'miss_family', 'family_health']],
  ['Aku rindu banget sama kamu', ['missyou']],
  ['Kangen tapi takut ganggu kamu', ['missyou']],
  ['Kamu baik banget hari ini', ['compliment_you', 'got_praised']],
  ['Makasih ya udah dengerin aku', ['thanks', 'sweet_moment']],
  ['Kamu chat orang lain juga gini ya?', ['jealous_test', 'testing_feelings']],
  ['Kita ini sebenarnya apa ya?', ['testing_feelings', 'define_relationship']],
  ['Baru aja save kontak kamu nih', ['just_added_contact', 'first_meet']],
  ['Udah lama nggak ngobrol nih', ['long_time_no_chat', 'reconnect']],
  ['Lihat outfitku hari ini dong', ['outfit_selfie_share', 'compliment_you', 'haircut_style']],
  ['Tadi nawar baju dari 500rb jadi 250rb', ['bargain_success']],
  ['Foto 100 kali cuma suka satu', ['compliment_you', 'photo_share', 'tiny_daily_share']],
  ['Kaus kaki basah kena genangan air', ['minor_bad_luck', 'rain']],
  ['Kenapa kamu jarang chat duluan?', ['why_no_text_first', 'slow_reply']],
  ['Seru banget ketemu kamu hari ini', ['first_date_after', 'after_first_date']],
  ['Aku lagi sibuk banget hari ini', ['busy']],
  ['Aku lagi kerja nih', ['busy', 'overtime', 'night_shift_work']],
  ['Jangan lupa jaga kesehatan ya', ['care', 'sick', 'daily_care', 'morning', 'bedtime']]
];

const FORBID_BY_TAG = {
  invite_eat: ['chat-1157', 'chat-1158', 'chat-1160', 'chat-1162', 'chat-266', 'rep-askeat-01', 'rep-askeat-02', 'rep-askeat-04'],
  invite_coffee: ['chat-490', 'chat-265', 'chat-617'],
  invite_call: ['chat-230', 'chat-836', 'chat-838', 'chat-096'],
  invite_hangout: ['chat-1258', 'chat-1254', 'rep-friends-01', 'chat-029', 'chat-1421', 'chat-044'],
  ask_home_yet: ['chat-1693', 'chat-1694', 'chat-1695', 'chat-1696', 'chat-1697', 'rep-askwhere-01', 'rep-askwhere-02'],
  partner_missed: ['chat-828', 'chat-829', 'chat-1722', 'chat-1723', 'chat-1724', 'chat-1725', 'chat-1726', 'rep-amc-01'],
  neg_tired: ['chat-395', 'chat-854']
};

const EQUIVALENT_TOPICS = {
  coffee_time: ['invite_coffee_tea'],
  music_movie: ['invite_movie_show'],
  friends_hangout: ['invite_walk_stroll'],
  testing_feelings: ['define_relationship_hint', 'jealous'],
  boundary: ['space'],
  ate: ['full_eating']
};

function main() {
  const bundle = loadBundle();
  const engine = LM.createEngine(bundle);
  const existingTopics = new Set(bundle.topics.map(t => t.id));

  let passedRaw = 0;
  let passedEquiv = 0;
  let matched = 0;
  let applicabilityViolations = 0;
  let boundaryViolations = 0;
  const failures = [];
  const violationDetails = [];

  for (const [msg, allowed, tag] of CASES_220) {
    const prefs = { stage: 2, personality: 'balanced', goal: 'natural' };
    const res = engine.matchReply(msg, prefs);
    const actualTopic = res.status === 'matched' ? res.topic?.id : res.status;
    if (res.status === 'matched') matched++;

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

    const validAllowed = allowed.filter(id => existingTopics.has(id));
    const rawOk = validAllowed.length === 0
      ? res.status === 'matched'
      : (res.status === 'matched' && validAllowed.includes(actualTopic));

    const equivAllowed = new Set(validAllowed);
    for (const a of validAllowed) {
      for (const eq of (EQUIVALENT_TOPICS[a] || [])) equivAllowed.add(eq);
    }
    const equivOk = equivAllowed.size === 0
      ? res.status === 'matched'
      : (res.status === 'matched' && equivAllowed.has(actualTopic));

    if (rawOk) passedRaw++;
    if (equivOk) passedEquiv++;
    if (!rawOk) failures.push({ input: msg, expected: validAllowed, actual: actualTopic, equivOk, tag: tag || null });

    if (tag && FORBID_BY_TAG[tag]) {
      const leaked = allIds.filter(id => FORBID_BY_TAG[tag].includes(id));
      if (leaked.length > 0) {
        applicabilityViolations++;
        violationDetails.push({ input: msg, tag, leaked });
      }
    }
    if (tag === 'boundary' && res.status === 'matched') {
      const badFun = b1.filter(o => o.direction === 'fun' || (o.surprise ?? 0) > 45);
      if (badFun.length > 0) {
        boundaryViolations++;
        violationDetails.push({ input: msg, tag: 'boundary_fun_leak', ids: badFun.map(o => o.id) });
      }
    }
  }

  const report = {
    totalCases: CASES_220.length,
    zhCases: 110,
    idCases: 110,
    matched,
    matchedPct: Number((matched / CASES_220.length * 100).toFixed(2)),
    passedRaw,
    accuracyRawPct: Number((passedRaw / CASES_220.length * 100).toFixed(2)),
    passedEquiv,
    accuracyEquivPct: Number((passedEquiv / CASES_220.length * 100).toFixed(2)),
    applicabilityViolations,
    boundaryViolations,
    violationDetails,
    failureCountRaw: failures.length,
    nonEquivFailureCount: failures.filter(f => !f.equivOk).length,
    failures
  };
  console.log(JSON.stringify(report, null, 2));

  const errs = [];
  if (applicabilityViolations > 0) errs.push(`applicabilityViolations=${applicabilityViolations}`);
  if (boundaryViolations > 0) errs.push(`boundaryViolations=${boundaryViolations}`);
  if (errs.length) {
    console.error('\nV2.6.1 APPLICABILITY GATES FAILED:\n- ' + errs.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.6.1 APPLICABILITY & BOUNDARY GATES PASSED!');
}

main();
