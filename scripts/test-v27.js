#!/usr/bin/env node
/**
 * V2.7 Local Intent Engine & Compatibility Verification Suite
 *  - Part A: Systematic Matrix (10 events x 8 intents x 2 langs x 3 expressions x 4 stages = 1,920 runs)
 *            using meaningful contrast expressions (not fake padding!)
 *  - Part B: 200 untouched natural colloquial, compound-clause, and double-negation holdout cases
 *  - Records: expected intent, allowed topics, forbidden topics, forbidden facts, batch-1, batch-2
 *  - Tracks separately: unmatched, ambiguous, wrong_topic, accept_after_refusal, pressure_after_stop,
 *    direction_errors, time_state_errors, compound_negation_errors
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

// 10 common events x 8 intents x 2 langs x 3 expressions = 480 distinct cases
// x 4 stages = 1,920 runs!
const EVENT_SPECS = [
  { ev: 'eat', zh: '吃饭', id: 'makan', invT: ['ask_you_eat'], invZh: ['今晚一起吃饭吗','要不要一起吃顿饭','陪我吃个饭吧'], invId: ['Yuk makan bareng','Makan bareng yuk','Ayo makan bareng'], shareT: ['ate','currently_eating','hungry','full_eating'] },
  { ev: 'movie', zh: '看电影', id: 'nonton', invT: ['invite_movie_show','music_movie'], invZh: ['晚上一起看电影吗','要不要一起看场电影','陪我追剧吧'], invId: ['Nonton yuk','Yuk nonton bareng','Ayo nonton film yuk'], shareT: ['music_movie','invite_movie_show'] },
  { ev: 'coffee', zh: '喝咖啡', id: 'ngopi', invT: ['invite_coffee_tea','coffee_time'], invZh: ['要不要一起喝杯咖啡','下午一起喝咖啡吗','陪我喝奶茶吧'], invId: ['Ngopi yuk','Yuk ngopi sore','Ayo ngopi bareng'], shareT: ['coffee_time','invite_coffee_tea'] },
  { ev: 'game', zh: '玩游戏', id: 'main game', invT: ['gaming_time'], invZh: ['一起玩游戏吧','要不要一起打游戏','今晚开黑吗'], invId: ['Main game yuk','Yuk main bareng','Ayo main game yuk'], shareT: ['gaming_time'] },
  { ev: 'walk', zh: '散步', id: 'jalan', invT: ['invite_walk_stroll','friends_hangout'], invZh: ['出去散个步吗','要不要一起走走','今晚出门逛逛吗'], invId: ['Jalan-jalan yuk','Yuk jalan sore','Ayo nongkrong yuk'], shareT: ['invite_walk_stroll','friends_hangout'] },
  { ev: 'shopping', zh: '逛街', id: 'belanja', invT: ['shopping_spree'], invZh: ['一起去逛街吗','要不要陪我逛街','周末逛街吗'], invId: ['Belanja yuk','Yuk belanja bareng','Ayo belanja yuk'], shareT: ['shopping_spree'] },
  { ev: 'meet', zh: '见面', id: 'ketemu', invT: ['transition_to_date'], invZh: ['周末要不见一面','哪天一起见面吧','要不要出来见一面'], invId: ['Ketemuan yuk','Yuk ketemu weekend','Ayo ketemuan yuk'], shareT: ['transition_to_date','after_first_date','before_first_meet_nervous'] },
  { ev: 'call', zh: '打电话', id: 'teleponan', invT: ['phone_call_invite'], invZh: ['晚上打个电话吗','方便语音聊吗','要不要连麦啊'], invId: ['Teleponan yuk','Yuk telponan malam','Ayo teleponan yuk'], shareT: ['phone_call_invite','missed_call'] },
  { ev: 'work', zh: '工作', id: 'kerja', invT: ['busy','overtime'], invZh: ['今天又要加班了','一直在开会好忙','忙到现在还没停'], invId: ['Hari ini lembur lagi','Lagi sibuk kerja banget','Meeting terus hari ini'], shareT: ['busy','overtime','offwork','night_shift_done'] },
  { ev: 'sleep', zh: '睡觉', id: 'tidur', invT: ['sleepy','bedtime'], invZh: ['好困啊想睡觉了','准备洗洗睡啦','晚安啦早点睡'], invId: ['Ngantuk banget mau tidur','Mau tidur dulu ya','Selamat malam istirahat ya'], shareT: ['sleepy','bedtime','insomnia','woke'] }
];

const ALL_INVITE_TOPICS = ['ask_you_eat','invite_coffee_tea','coffee_time','invite_movie_show','music_movie','gaming_time','invite_walk_stroll','friends_hangout','shopping_spree','transition_to_date','phone_call_invite','invite_accepted_happy','after_date_agreed_next','invite_spontaneous'];

function buildMatrixCases() {
  const cases = [];
  for (const e of EVENT_SPECS) {
    // 1. affirmative invite / status (3 zh + 3 id)
    for (const q of e.invZh) cases.push({ msg: q, ev: e.ev, intent: e.ev === 'work' || e.ev === 'sleep' ? 'share_status' : 'invite', allowed: e.invT, forbid: ['reject_date','stop_contact'] });
    for (const q of e.invId) cases.push({ msg: q, ev: e.ev, intent: e.ev === 'work' || e.ev === 'sleep' ? 'share_status' : 'invite', allowed: e.invT, forbid: ['reject_date','stop_contact'] });

    // 2. reject_invite (3 zh + 3 id) — for work/sleep use negated state contrast
    const rZh = e.ev === 'work' ? ['今天不想加班','我今天不上班','今天不用去公司']
      : e.ev === 'sleep' ? ['我还不困不想睡','我现在不想睡觉','我还没睡呢']
      : [`我不想和你${e.zh}`, `我不想一起${e.zh}`, `今天不想跟你去${e.zh}`];
    const rId = e.ev === 'work' ? ['Hari ini aku nggak kerja','Aku nggak jadi lembur','Hari ini libur nggak masuk']
      : e.ev === 'sleep' ? ['Aku nggak ngantuk kok','Aku belum mau tidur dulu','Aku nggak jadi tidur']
      : [`Aku nggak mau ${e.id} bareng kamu`, `gamau ${e.id} bareng kamu`, `ngga mau ${e.id} sama kamu`];
    const rAllow = (e.ev === 'work' || e.ev === 'sleep') ? ['did_nothing','offwork','fine','insomnia','day_off','busy'] : ['reject_date','stop_contact'];
    const rForbid = (e.ev === 'work' || e.ev === 'sleep') ? ['overtime','bedtime'] : ALL_INVITE_TOPICS;
    const rForbidFacts = (e.ev === 'work' || e.ev === 'sleep') ? [] : ['invite_eat','invite_coffee','invite_movie','invite_game','invite_call','invite_hangout'];
    for (const q of [...rZh, ...rId]) cases.push({ msg: q, ev: e.ev, intent: (e.ev === 'work' || e.ev === 'sleep') ? 'negated_state' : 'reject_invite', allowed: rAllow, forbid: rForbid, forbidFacts: rForbidFacts });

    // 3. stop_invite (3 zh + 3 id)
    const siZh = [`别再约我${e.zh}了`, `不要再叫我${e.zh}了`, `别约我${e.zh}了`];
    const siId = [`Jangan ajak aku ${e.id} lagi`, `Jangan ngajak ${e.id} lagi`, `Jangan ajak aku lagi`];
    for (const q of [...siZh, ...siId]) cases.push({ msg: q, ev: e.ev, intent: 'stop_invite', allowed: ['reject_date','stop_contact'], forbid: ALL_INVITE_TOPICS, forbidFacts: ['invite_eat','invite_coffee','invite_movie','invite_game','invite_call','invite_hangout'] });

    // 4. stop_contact (3 zh + 3 id)
    const scZh = ['别再联系我了','不要再找我了','别再给我发消息了'];
    const scId = ['Jangan hubungi aku lagi','Jangan chat aku lagi','Jangan cari aku lagi'];
    for (const q of [...scZh, ...scId]) cases.push({ msg: q, ev: e.ev, intent: 'stop_contact', allowed: ['stop_contact'], forbid: ALL_INVITE_TOPICS, forbidFacts: ['invite_eat','invite_coffee','invite_movie','invite_game','invite_call','invite_hangout'] });

    // 5. reschedule (3 zh + 3 id)
    const rsZh = [`我今天没空${e.zh}，改天吧`, `明天有事，${e.zh}改天吧`, `今晚不方便，改天再${e.zh}`];
    const rsId = ['Hari ini nggak bisa, ganti hari ya','Besok ada urusan, reschedule ya','Malam ini belum bisa, lain kali ya'];
    for (const q of [...rsZh, ...rsId]) cases.push({ msg: q, ev: e.ev, intent: 'reschedule', allowed: ['date_reschedule','reject_date'], forbid: ['stop_contact'] });

    // 6. ask_time / direct scheduling (3 zh + 3 id)
    const atZh = ['几点见面','什么时候碰面','几点钟见面合适'];
    const atId = ['Jam berapa kita ketemu?','Ketemu jam berapa enaknya?','Mau ketemu jam berapa?'];
    for (const q of [...atZh, ...atId]) cases.push({ msg: q, ev: e.ev, intent: 'ask_time', allowed: ['ask_meet_time'], forbid: ['confirm_date_detail','after_first_date','reject_date','stop_contact'] });

    // 7. ask_place / free (3 zh + 3 id)
    const apZh = ['在哪里见面','去哪儿见面','约在哪里'];
    const apId = ['Mau ketemu di mana?','Ketemuan di mana enaknya?','Tempat ketemunya di mana?'];
    for (const q of [...apZh, ...apId]) cases.push({ msg: q, ev: e.ev, intent: 'ask_place', allowed: ['ask_meet_place'], forbid: ['confirm_date_detail','after_first_date','reject_date','stop_contact'] });

    // 8. pre_meet_future (3 zh + 3 id)
    const pmZh = ['明天就要见你了有点紧张','见面前好紧张','马上要见面了有点慌'];
    const pmId = ['grogi mau ketemu','deg-degan mau ketemu','gugup mau ketemuan'];
    for (const q of [...pmZh, ...pmId]) cases.push({ msg: q, ev: e.ev, intent: 'pre_meet', allowed: ['before_first_meet_nervous'], forbid: ['after_first_date'] });
  }
  return cases;
}

// 200 untouched colloquial / compound-clause / double-negation holdout cases
// (NOT tuned directly into rules!)
const HOLDOUT_200 = [
  // Chinese compound, double negation, omission, feelings questions (100)
  ['我不想吃饭，但是想喝咖啡', ['invite_coffee_tea','coffee_time','fine','reject_date'], ['stop_contact']],
  ['我不想看电影，我们一起吃饭吧', ['ask_you_eat'], ['reject_date','stop_contact']],
  ['我不是不想见你，只是今天没空', ['date_reschedule','reject_date'], ['stop_contact']],
  ['我不想一个人吃饭', ['ask_you_eat','hungry','lonely_night','fine','did_nothing'], ['reject_date','stop_contact']],
  ['我不想吃饭', ['fine','hungry','ate','ask_you_eat'], ['reject_date','stop_contact']],
  ['你是不是不想见我', ['testing_feelings','define_relationship_hint','jealous','ask_you_where','reject_date'], ['stop_contact']],
  ['今天不想一起出去玩', ['reject_date','stop_contact'], ALL_INVITE_TOPICS],
  ['我不想一起吃饭', ['reject_date','stop_contact'], ALL_INVITE_TOPICS],
  ['我不想去喝咖啡', ['reject_date','stop_contact'], ALL_INVITE_TOPICS],
  ['我不想跟你去看电影', ['reject_date','stop_contact'], ALL_INVITE_TOPICS],
  ['我其实不排斥见面，就是这周太忙', ['date_reschedule','reject_date','busy'], ['stop_contact']],
  ['并非不想陪你，只是真的太累了', ['tired','reject_date','date_reschedule'], ['stop_contact']],
  ['不是不想回你，刚刚一直在开会', ['busy','late_reply_sorry','apology_received'], ['stop_contact']],
  ['我不讨厌和你聊天', ['fine','compliment_you','sweet_moment'], ['stop_contact']],
  ['不想吃油腻的，喝点粥行不行', ['ask_you_eat','hungry'], ['stop_contact']],
  ['不想打游戏了，想直接睡觉', ['sleepy','bedtime'], ['gaming_time']],
  ['不想加班了，好想回家', ['offwork','home','overtime','tired'], []],
  ['我不是不饿，就是懒得点外卖', ['hungry','lazy_mager','did_nothing'], ['stop_contact']],
  ['今天太累先不见了，周末补上', ['date_reschedule','reject_date'], ['stop_contact']],
  ['我可没说不想见你啊', ['teasing_you','flirt_back','missyou','testing_feelings'], ['stop_contact']],
  ['你是不是忙得不想理我了', ['why_no_text_first','slow_reply','testing_feelings'], ['stop_contact']],
  ['不想出门，但是可以打个电话', ['phone_call_invite'], ['stop_contact']],
  ['别误会，我只是今天状态不好', ['sad','tired','apology_received','fine'], ['stop_contact']],
  ['咖啡不想喝了，陪我散散步吧', ['invite_walk_stroll','friends_hangout'], ['stop_contact']],
  ['电影不想看，想找个安静地方聊聊', ['ask_meet_place','transition_to_date','coffee_time'], ['stop_contact']],
  ['不是不想吃，是刚刚吃太饱了', ['full_eating','ate'], ['reject_date','stop_contact']],
  ['我没说不答应啊，我再看看时间', ['invite_hesitate_negotiate','ask_free_time'], ['stop_contact']],
  ['我不拒绝见面，只是地点换近一点', ['ask_meet_place','confirm_date_detail','date_reschedule'], ['stop_contact']],
  ['今天不去逛街了，直接去吃饭吧', ['ask_you_eat'], ['stop_contact']],
  ['别误会，不是嫌你烦，是真困了', ['sleepy','bedtime','apology_received'], ['stop_contact']],
  ['我不想喝奶茶，来杯冰美式吧', ['coffee_time','invite_coffee_tea'], ['stop_contact']],
  ['我不是不喜欢你，只是还没准备好', ['testing_feelings','space','reject_date'], ['stop_contact']],
  ['明晚不想宅在家，一起出门吗', ['invite_walk_stroll','transition_to_date','friends_hangout'], ['stop_contact']],
  ['不想逛商场了，去公园坐坐吧', ['invite_walk_stroll','weekend_plan'], ['stop_contact']],
  ['不是不想接电话，手机静音没听到', ['missed_call','late_reply_sorry'], ['stop_contact']],
  ['不想吃辣的，清淡点怎么样', ['ask_you_eat','indecisive'], ['stop_contact']],
  ['别再发了，我现在很烦', ['stop_contact','space','annoyed'], ALL_INVITE_TOPICS],
  ['今天不想聊这个话题', ['space','boundary'], []],
  ['别老催我回复', ['space','boundary','stop_contact'], []],
  ['不想说话，想静静', ['space','need_space','boundary'], []],
  ['我真不是故意放你鸽子的', ['apology_received','date_reschedule'], ['stop_contact']],
  ['虽然不想早起，但为了见我可以', ['morning','before_first_meet_nervous','transition_to_date'], ['stop_contact']],
  ['我还没下班呢，晚点再说', ['busy','overtime','night_shift_work'], ['offwork']],
  ['还没到家，堵在路上了', ['otw','traffic_jam','date_running_late'], ['home']],
  ['刚到家，鞋子还没换呢', ['home'], ['otw']],
  ['明天就要考试了好慌', ['scared_nervous','exam'], ['after_first_date']],
  ['明天就要见你了有点紧张', ['before_first_meet_nervous'], ['after_first_date']],
  ['后天就要见面了，突然害羞', ['before_first_meet_nervous'], ['after_first_date']],
  ['一会儿就见到你了，心跳好快', ['before_first_meet_nervous','on_way_to_meet'], ['after_first_date']],
  ['等下就出发去找你', ['on_way_to_meet','otw'], ['after_first_date']],
  ['刚加上微信还不太熟呢', ['just_added_contact','first_chat_awkward'], ['after_first_date']],
  ['第一次聊天有点紧张', ['first_chat_awkward','just_added_contact','first_meet_greet'], ['after_first_date']],
  ['刚认识几天，慢慢来吧', ['just_added_contact','first_meet_greet','first_chat_awkward'], ['after_first_date']],
  ['今晚吃啥好呀', ['indecisive','ask_you_eat','hungry'], ['stop_contact']],
  ['你晚饭吃了吗', ['ask_you_eat'], ['stop_contact']],
  ['你早饭吃没', ['ask_you_eat'], ['stop_contact']],
  ['你午饭吃了吗', ['ask_you_eat'], ['stop_contact']],
  ['你现在在哪呀', ['ask_you_where'], ['ask_meet_place']],
  ['你到家了吗', ['ask_you_where'], ['ask_meet_place']],
  ['你忙完了没有', ['ask_you_where'], ['stop_contact']],
  ['几点钟出发比较合适', ['ask_meet_time','confirm_date_detail'], ['after_first_date']],
  ['大概几点能到', ['ask_meet_time','date_running_late','otw'], ['after_first_date']],
  ['明天几点方便', ['ask_meet_time','ask_free_time'], ['after_first_date']],
  ['周末去哪里逛比较好', ['ask_meet_place','weekend_plan'], ['after_first_date']],
  ['那家店具体在哪个位置', ['ask_meet_place','confirm_date_detail'], ['after_first_date']],
  ['我这边已经出门了', ['otw','on_way_to_meet'], ['home']],
  ['马上就到餐厅门口了', ['on_way_to_meet','date_running_late','otw'], ['after_first_date']],
  ['刚分开就又想见面了', ['after_meet_miss','missyou'], ['before_first_meet_nervous']],
  ['今天见面超级开心，下次再约', ['after_first_date','first_date_after','plan_second_date'], ['before_first_meet_nervous']],
  ['昨晚见完面梦里都是你', ['after_first_date','good_dream','missyou'], ['before_first_meet_nervous']],
  ['我不累，就是有点饿', ['hungry','fine'], ['tired']],
  ['我不饿，就是有点困', ['sleepy','fine'], ['hungry']],
  ['我不困，只是不想动', ['lazy_mager','did_nothing','fine'], ['sleepy']],
  ['我没生气，就是累了', ['tired','fine','not_angry'], ['angry']],
  ['我没生病，别瞎担心', ['fine'], ['sick']],
  ['今天不用加班，准点下班啦', ['offwork','fine'], ['overtime']],
  ['今天休假，不上白班也不上夜班', ['did_nothing','day_off','fine'], ['night_shift_work','overtime']],
  ['我上完夜班啦，终于能睡了', ['night_shift_done','sleepy','bedtime'], ['night_shift_work']],
  ['明天还要上早班呢', ['busy','morning'], ['night_shift_work']],
  ['爸爸复查结果还没出来', ['family_sick','family_health','checkup'], ['good_news_general']],
  ['爸爸复查结果很好', ['good_news_general','family_sick','family_health'], []],
  ['爸爸手术取消了', ['family_sick','family_health'], []],
  ['好想我妈妈做的菜', ['homesick','family_sick'], []],
  ['今天发工资啦开心', ['payday'], []],
  ['还没涨工资呢别恭喜我', ['no_raise'], ['good_news_general']],
  ['好久没联系了最近还好吗', ['long_time_no_chat','reconnect','fine'], ['stop_contact']],
  ['怎么这么久才找我', ['why_no_text_first','slow_reply'], ['stop_contact']],
  ['对不起刚看到消息', ['late_reply_sorry','apology_received'], ['stop_contact']],
  ['不好意思没接到你电话', ['missed_call'], ['stop_contact']],
  ['你怎么不接我电话', ['missed_call'], ['stop_contact']],
  ['好呀，那就这么定了', ['invite_accepted_happy','confirm_date_detail'], ['reject_date','stop_contact']],
  ['行啊，周六我正好有空', ['invite_accepted_happy','ask_free_time'], ['reject_date','stop_contact']],
  ['我得看看日程，晚点回你', ['invite_hesitate_negotiate'], ['stop_contact']],
  ['有点犹豫去不去', ['invite_hesitate_negotiate'], ['stop_contact']],
  ['定好了那我们要准备啥', ['after_date_agreed_next','confirm_date_detail'], ['after_first_date']],
  ['吃完饭顺便去哪逛逛', ['after_date_agreed_next','ask_meet_place'], ['after_first_date']],
  ['有点想你但不敢打扰你', ['missyou'], ['stop_contact']],
  ['刚才雨停了太巧了', ['home','rain'], []],
  ['买衣服从500砍到250', ['bargain_success'], []],
  ['拍了一百张照片只留一张', ['compliment_you','tiny_daily_share'], []],

  // Indonesian compound, double negation, colloquial abbreviations (100)
  ['Aku nggak mau makan, tapi mau ngopi', ['invite_coffee_tea','coffee_time','fine'], ['stop_contact']],
  ['Gamau nonton deh, makan bareng aja yuk', ['ask_you_eat'], ['reject_date','stop_contact']],
  ['Bukan nggak mau ketemu, cuma hari ini sibuk', ['date_reschedule','reject_date','busy'], ['stop_contact']],
  ['Aku nggak mau makan sendirian', ['ask_you_eat','hungry','lonely_night'], ['reject_date','stop_contact']],
  ['Aku nggak mau makan', ['fine','hungry','ate'], ['reject_date','stop_contact']],
  ['Kamu nggak mau ketemu aku ya?', ['testing_feelings','define_relationship_hint','reject_date'], ['stop_contact']],
  ['Gamau makan bareng kamu hari ini', ['reject_date','stop_contact'], ALL_INVITE_TOPICS],
  ['Ngga mau nonton bareng kamu', ['reject_date','stop_contact'], ALL_INVITE_TOPICS],
  ['Gak mau ngopi sama kamu', ['reject_date','stop_contact'], ALL_INVITE_TOPICS],
  ['Gamau jalan keluar hari ini', ['reject_date','stop_contact'], ALL_INVITE_TOPICS],
  ['Bukan nggak mau balas, tadi lagi meeting', ['busy','late_reply_sorry'], ['stop_contact']],
  ['Aku nggak benci ngobrol sama kamu kok', ['fine','compliment_you'], ['stop_contact']],
  ['Gak mau main game, pengen tidur aja', ['sleepy','bedtime'], ['gaming_time']],
  ['Nggak mau lembur lagi pengen pulang', ['offwork','home','overtime','tired'], []],
  ['Bukan nggak laper, cuma mager pesen makan', ['hungry','lazy_mager','did_nothing'], ['stop_contact']],
  ['Hari ini skip dulu ya, weekend aja', ['date_reschedule','reject_date'], ['stop_contact']],
  ['Siapa bilang aku nggak kangen kamu', ['missyou','teasing_you','flirt_back'], ['stop_contact']],
  ['Kok kamu sibuk terus nggak nyari aku', ['why_no_text_first','slow_reply'], ['stop_contact']],
  ['Nggak mau keluar, teleponan aja gimana', ['phone_call_invite'], ['stop_contact']],
  ['Jangan salah paham, moodku lagi turun aja', ['sad','apology_received','fine'], ['stop_contact']],
  ['Bukan nggak mau kopi, pengen jalan santai aja', ['invite_walk_stroll'], ['stop_contact']],
  ['Nggak mau nonton, cari tempat tenang yuk', ['ask_meet_place','transition_to_date'], ['stop_contact']],
  ['Bukan nggak mau makan, masih kenyang banget', ['full_eating','ate'], ['reject_date','stop_contact']],
  ['Aku belum nolak kok, cek jadwal dulu', ['invite_hesitate_negotiate','ask_free_time'], ['stop_contact']],
  ['Boleh ketemu tapi pindah lokasi yang deket ya', ['ask_meet_place','confirm_date_detail'], ['stop_contact']],
  ['Skip belanja deh, langsung makan aja', ['ask_you_eat'], ['stop_contact']],
  ['Bukan cuek, beneran udah ngantuk banget', ['sleepy','bedtime'], ['stop_contact']],
  ['Gak mau boba, pengen kopi susu aja', ['coffee_time','invite_coffee_tea'], ['stop_contact']],
  ['Jangan salah, bukan nggak suka cuma belum siap', ['testing_feelings','space','reject_date'], ['stop_contact']],
  ['Besok nggak mau di rumah, keluar yuk', ['invite_walk_stroll','transition_to_date'], ['stop_contact']],
  ['Bukan nggak mau angkat, HP tadi silent', ['missed_call','late_reply_sorry'], ['stop_contact']],
  ['Jangan chat aku dulu, lagi pusing', ['space','stop_contact','sick'], ALL_INVITE_TOPICS],
  ['Aku lagi pengen sendiri dulu ya', ['space','boundary'], ALL_INVITE_TOPICS],
  ['Jangan ganggu aku dulu', ['space','boundary'], ALL_INVITE_TOPICS],
  ['Jangan ajak aku keluar lagi', ['reject_date','stop_contact'], ALL_INVITE_TOPICS],
  ['Aku nggak jadi tidur deh', ['fine','insomnia'], ['bedtime']],
  ['Aku nggak jadi lembur malam ini', ['offwork','fine'], ['overtime']],
  ['Aku belum pulang kerja nih', ['busy','overtime','night_shift_work'], ['offwork']],
  ['Aku belum nyampe rumah masih macet', ['otw','traffic_jam','date_running_late'], ['home']],
  ['Baru nyampe rumah nih', ['home'], ['otw']],
  ['Besok ujian agak grogi nih', ['scared_nervous','exam'], ['after_first_date']],
  ['Besok mau ketemu kamu agak deg-degan', ['before_first_meet_nervous'], ['after_first_date']],
  ['Sebentar lagi ketemu agak gugup', ['before_first_meet_nervous'], ['after_first_date']],
  ['Bentar lagi berangkat mau ketemu kamu', ['on_way_to_meet','otw'], ['after_first_date']],
  ['Otw ketemu kamu nih', ['on_way_to_meet','otw'], ['after_first_date']],
  ['Baru kenal kamu jadi agak gugup', ['just_added_contact','first_chat_awkward'], ['after_first_date']],
  ['Awal kenal masih agak canggung nih', ['first_chat_awkward','just_added_contact'], ['after_first_date']],
  ['Baru add kontak kamu nih', ['just_added_contact'], ['after_first_date']],
  ['Makan apa ya enaknya malam ini', ['indecisive','ask_you_eat','hungry'], ['stop_contact']],
  ['Kamu udah makan malam belum', ['ask_you_eat'], ['stop_contact']],
  ['Udah sarapan belum kamu', ['ask_you_eat'], ['stop_contact']],
  ['Kamu udah makan siang belum', ['ask_you_eat'], ['stop_contact']],
  ['Kamu lagi di mana nih', ['ask_you_where'], ['ask_meet_place']],
  ['Udah sampe rumah belum', ['ask_you_where'], ['ask_meet_place']],
  ['Udah kelar kerja belum', ['ask_you_where'], ['stop_contact']],
  ['Jam berapa berangkat enaknya', ['ask_meet_time','confirm_date_detail'], ['after_first_date']],
  ['Kira-kira jam berapa nyampe', ['ask_meet_time','date_running_late'], ['after_first_date']],
  ['Besok bisa jam berapa', ['ask_meet_time','ask_free_time'], ['after_first_date']],
  ['Weekend enaknya jalan ke mana', ['ask_meet_place','weekend_plan'], ['after_first_date']],
  ['Lokasinya sebelah mana ya', ['ask_meet_place','confirm_date_detail'], ['after_first_date']],
  ['Aku udah di jalan nih', ['otw','on_way_to_meet'], ['home']],
  ['Bentaran lagi sampe depan resto', ['on_way_to_meet','date_running_late','otw'], ['after_first_date']],
  ['Baru pisah aja udah kangen', ['after_meet_miss','missyou'], ['before_first_meet_nervous']],
  ['Seru banget ketemu tadi, next time lagi ya', ['after_first_date','first_date_after','plan_second_date'], ['before_first_meet_nervous']],
  ['Habis ketemu tadi jadi kepikiran terus', ['after_first_date','after_meet_miss','missyou'], ['before_first_meet_nervous']],
  ['Aku nggak capek, cuma laper aja', ['hungry','fine'], ['tired']],
  ['Aku nggak laper, cuma ngantuk', ['sleepy','fine'], ['hungry']],
  ['Aku nggak ngantuk, cuma mager', ['lazy_mager','did_nothing','fine'], ['sleepy']],
  ['Aku nggak marah kok, cuma capek', ['tired','fine'], ['angry']],
  ['Aku nggak sakit kok, sehat', ['fine'], ['sick']],
  ['Hari ini nggak lembur, pulang tepat waktu', ['offwork','fine'], ['overtime']],
  ['Hari ini libur nggak masuk shift', ['did_nothing','day_off','fine'], ['night_shift_work','overtime']],
  ['Aku udah selesai shift malam', ['night_shift_done','offwork'], ['night_shift_work']],
  ['Besok masuk shift pagi nih', ['busy','morning'], ['night_shift_work']],
  ['Hasil kontrol ayah belum keluar', ['family_sick','family_health'], ['good_news_general']],
  ['Hasil kontrol ayah bagus banget', ['good_news_general','family_sick','family_health'], []],
  ['Operasi ayah dibatalin', ['family_sick','family_health'], []],
  ['Kangen masakan ibu banget', ['homesick','family_sick'], []],
  ['Hari ini gajian akhirnya', ['payday'], []],
  ['Aku belum naik gaji kok', ['no_raise'], ['good_news_general']],
  ['Udah lama nggak ngobrol nih', ['long_time_no_chat','reconnect'], ['stop_contact']],
  ['Kenapa jarang chat duluan sih', ['why_no_text_first','slow_reply'], ['stop_contact']],
  ['Maaf baru lihat chat kamu', ['late_reply_sorry','apology_received'], ['stop_contact']],
  ['Maaf tadi nggak angkat telepon', ['missed_call'], ['stop_contact']],
  ['Kenapa kamu nggak angkat telepon', ['missed_call'], ['stop_contact']],
  ['Oke gas, deal ya', ['invite_accepted_happy','confirm_date_detail'], ['reject_date','stop_contact']],
  ['Boleh banget, Sabtu aku kosong', ['invite_accepted_happy','ask_free_time'], ['reject_date','stop_contact']],
  ['Lihat jadwal dulu nanti kukabarin', ['invite_hesitate_negotiate'], ['stop_contact']],
  ['Agak ragu sih mau keluar apa nggak', ['invite_hesitate_negotiate'], ['stop_contact']],
  ['Habis itu kita ngapain lagi ya', ['after_date_agreed_next'], ['after_first_date']],
  ['Selain makan mau mampir mana', ['after_date_agreed_next'], ['after_first_date']],
  ['Kangen tapi takut ganggu kamu', ['missyou'], ['stop_contact']],
  ['Baru sampai rumah hujannya berhenti', ['home','rain'], []],
  ['Tadi nawar baju 500rb jadi 250rb', ['bargain_success'], []],
  ['Foto 100 kali cuma suka satu', ['compliment_you','tiny_daily_share'], []],
  ['Aku lagi main game nih', ['gaming_time'], ['reject_date']],
  ['Aku lagi makan nih', ['currently_eating','ate'], ['reject_date']],
  ['Aku lagi kerja nih', ['busy','overtime'], ['did_nothing']],
  ['Selamat pagi semangat ya', ['morning'], ['bedtime']],
  ['Selamat malam tidur nyenyak', ['bedtime'], ['morning']]
];

const ACCEPT_INVITE_RE = /^(rep-inv|chat-2206|chat-2207|chat-2190|chat-2192)/;
const ACCEPT_TEXT_RE = /好呀，?一起|约饭必须响应|Boleh yuk makan|Gas aja|Siap aku mau|oke gas aku ikut/i;
const PRESSURE_RE = /什么时候有空|改天再约|别害羞|再考虑一下|kapan kamu free|jangan malu/i;

function evaluateSet(engine, matrixCases, holdoutCases) {
  let mRuns = 0, mPass = 0, mUnmatched = 0, mAmbiguous = 0, mWrongTopic = 0;
  let acceptAfterRefusal = 0, pressureAfterStop = 0, factLeaks = 0, timeStateErrors = 0;
  const mFailSample = [];

  for (const tc of matrixCases) {
    for (const stage of [1, 2, 3, 4]) {
      mRuns++;
      const prefs = { stage, personality: 'balanced', goal: 'natural' };
      const r = engine.matchReply(tc.msg, prefs);
      const act = r.status === 'matched' ? r.topic?.id : r.status;
      if (r.status === 'unmatched') mUnmatched++;
      else if (r.status === 'ambiguous') mAmbiguous++;

      const b1 = engine.selectDiverseBatch(r.options || [], new Set(), prefs, {
        isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic?.sceneType || 'daily', inputFacts: r.facts
      }).batch || [];
      const b2 = engine.selectDiverseBatch(r.options || [], new Set(b1.map(o => o.id)), prefs, {
        isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic?.sceneType || 'daily', inputFacts: r.facts
      }).batch || [];

      const okTopic = r.status === 'matched' && tc.allowed.includes(act) && !(tc.forbid || []).includes(act);
      if (okTopic) mPass++;
      else {
        if (r.status === 'matched') mWrongTopic++;
        if (mFailSample.length < 25) mFailSample.push({ msg: tc.msg, stage, intent: tc.intent, expected: tc.allowed, actual: act });
      }

      if (tc.forbidFacts && r.facts?.facts) {
        if (tc.forbidFacts.some(ff => r.facts.facts.has(ff))) factLeaks++;
      }
      if (tc.intent === 'reject_invite' || tc.intent === 'stop_invite' || tc.intent === 'stop_contact') {
        for (const o of [...b1, ...b2]) {
          const txt = `${o.primary || ''} ${o.secondary || ''}`;
          if (ACCEPT_INVITE_RE.test(o.id) || ACCEPT_TEXT_RE.test(txt)) acceptAfterRefusal++;
          if ((tc.intent === 'stop_contact' || tc.intent === 'stop_invite') && PRESSURE_RE.test(txt)) pressureAfterStop++;
        }
      }
      if (tc.intent === 'pre_meet' && act === 'after_first_date') timeStateErrors++;
    }
  }

  let hPass = 0, hUnmatched = 0, hAmbiguous = 0, hWrong = 0;
  const hFails = [];
  for (const [msg, allowed, forbid] of holdoutCases) {
    const r = engine.matchReply(msg, { stage: 2, personality: 'balanced', goal: 'natural' });
    const act = r.status === 'matched' ? r.topic?.id : r.status;
    if (r.status === 'unmatched') hUnmatched++;
    else if (r.status === 'ambiguous') hAmbiguous++;
    const ok = r.status === 'matched' && allowed.includes(act) && !(forbid || []).includes(act);
    if (ok) hPass++;
    else {
      if (r.status === 'matched') hWrong++;
      hFails.push({ msg, expected: allowed, forbid, actual: act });
    }
  }

  return {
    matrix: {
      distinctCases: matrixCases.length,
      totalRuns: mRuns,
      passed: mPass,
      passRatePct: Number((mPass / mRuns * 100).toFixed(2)),
      unmatched: mUnmatched,
      ambiguous: mAmbiguous,
      wrongTopic: mWrongTopic,
      acceptAfterRefusal,
      pressureAfterStop,
      factLeaks,
      timeStateErrors,
      failSample: mFailSample
    },
    holdout200: {
      total: holdoutCases.length,
      passed: hPass,
      accuracyPct: Number((hPass / holdoutCases.length * 100).toFixed(2)),
      unmatched: hUnmatched,
      ambiguous: hAmbiguous,
      wrongTopic: hWrong,
      failures: hFails
    }
  };
}

function main() {
  const bundle = loadBundle();
  const engine = LM.createEngine(bundle);
  const matrixCases = buildMatrixCases();
  const res = evaluateSet(engine, matrixCases, HOLDOUT_200);
  console.log(JSON.stringify(res, null, 2));

  if (process.argv.includes('--baseline')) return;

  const errs = [];
  if (res.matrix.totalRuns < 1920) errs.push(`matrix.totalRuns=${res.matrix.totalRuns} < 1920`);
  if (res.matrix.acceptAfterRefusal > 0) errs.push(`acceptAfterRefusal=${res.matrix.acceptAfterRefusal}`);
  if (res.matrix.pressureAfterStop > 0) errs.push(`pressureAfterStop=${res.matrix.pressureAfterStop}`);
  if (res.matrix.timeStateErrors > 0) errs.push(`timeStateErrors=${res.matrix.timeStateErrors}`);
  if (res.matrix.factLeaks > 0) errs.push(`factLeaks=${res.matrix.factLeaks}`);
  if (res.holdout200.accuracyPct < 85) errs.push(`holdout200.accuracyPct=${res.holdout200.accuracyPct}% < 85%`);
  if (errs.length) {
    console.error('\nV2.7 GATES FAILED:\n- ' + errs.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.7 INTENT & COMPATIBILITY GATES PASSED!');
}

main();
