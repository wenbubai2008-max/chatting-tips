#!/usr/bin/env node
/**
 * V2.4 Unified Regression Harness & Independent Challenge Suite
 * - Loads ALL historical unique inputs across test-v21/v22/v23/v231/v232
 * - Sweeps ALL 80 preference combos (4 stages x 5 personalities x 4 goals) across:
 *   all 124 manual topics, all 15 opener scenarios, all 42 polish intents, and all unique auto inputs (>=116,320 runs)
 * - Runs 500+ new bilingual natural challenge cases (300+ dev + 200+ independent validation set)
 * - Runs full feedback store invariants (no negative counts, copyRate<=100%, mutex votes, copy-fail gating, cap<=500KB, v1->v2 migration)
 */
const fs = require('fs');
const path = require('path');
const LM = require('../js/matcher.js');
const LF = require('../js/feedback.js');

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

function collectHistoricalInputs() {
  const set = new Set();
  const files = ['scripts/test-matcher.js', 'scripts/test-v21.js', 'scripts/test-v22.js', 'scripts/test-v23.js', 'scripts/test-v231.js', 'scripts/test-v232.js'];
  const reInputProp = /input:\s*(['"])((?:\\.|(?!\1).)+)\1/g;
  const reArrTuple = /\[\s*(['"])((?:\\.|(?!\1).){3,80})\1\s*,\s*['"][a-z0-9_]+['"]/g;
  for (const f of files) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, 'utf8');
    let m;
    while ((m = reInputProp.exec(src)) !== null) set.add(m[2]);
    while ((m = reArrTuple.exec(src)) !== null) {
      const s = m[2];
      if (/[\u4e00-\u9fff]|[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(s) && !s.includes('test-') && !s.includes('chat-')) {
        set.add(s);
      }
    }
  }
  return [...set];
}

function buildAllPrefs(settings) {
  const stages = settings.stages.map(s => s.id);
  const personalities = settings.personalities.map(p => p.id);
  const goals = settings.goals.map(g => g.id);
  const out = [];
  for (const stage of stages) {
    for (const personality of personalities) {
      for (const goal of goals) {
        out.push({ stage, personality, goal });
      }
    }
  }
  return out;
}

// 16 core known V2.4 regression cases
const KNOWN_16 = [
  { input: 'Habis shift malam akhirnya pagi juga', expectTopic: 'night_shift_done', expectEventState: 'completed' },
  { input: 'Aku sudah selesai shift malam', expectTopic: 'night_shift_done', expectEventState: 'completed' },
  { input: 'Aku udah selesai shift malam', expectTopic: 'night_shift_done', expectEventState: 'completed' },
  { input: 'Aku baru selesai kerja shift malam', expectTopic: 'night_shift_done', expectEventState: 'completed' },
  { input: '我夜班刚结束', expectTopic: 'night_shift_done', expectEventState: 'completed' },
  { input: '我上完夜班了', expectTopic: 'night_shift_done', expectEventState: 'completed' },
  { input: '我马上下班', expectTopic: 'busy', expectEventState: 'planned', forbidRe: /刚下班|终于下班/i },
  { input: '我不想上班', expectTopic: 'fine', forbidRe: /周一|星期一|\bsenin\b/i },
  { input: '我不想吃早饭', expectTopic: 'fine', forbidRe: /早安|selamat pagi|快去吃/i },
  { input: '我没吃晚饭', expectTopic: 'hungry', forbidRe: /早饭|sarapan/i },
  { input: '我没说我生病了', expectTopic: 'fine', forbidRe: /多喝热水|吃药|看医生|快点好起来/i },
  { input: '我没说想你', expectTopic: 'teasing_you', forbidRe: /笑话可以冷|初见限定皮肤/i },
  { input: '不要再找我了', expectTopic: 'stop_contact' },
  { input: 'Aku nggak mau makan', expectTopic: 'fine', forbidRe: /早安|selamat pagi/i },
  { input: 'Aku nggak jadi tidur', expectTopic: 'fine', forbidRe: /晚安|selamat tidur|tidur nyenyak|赶紧睡个好觉/i },
  { input: 'Aku nggak jadi ketemu kamu', expectTopic: 'reject_date', forbidRe: /状态不好|硬撑着出门|这周好好在家休息/i }
];

// Generate 320 structured bilingual development challenge cases across categories
function buildDevChallenges() {
  const cases = [...KNOWN_16];
  const push = (arr, meta) => {
    for (const input of arr) cases.push({ input, ...meta });
  };
  push([
    '我刚下夜班好困', '夜班终于结束了', '我上完夜班准备回家', '刚结束夜班', '夜班刚下班好累',
    '我刚上完夜班想睡觉', '夜班下班啦', '终于上完夜班了', '刚下夜班在等车', '上完夜班头有点晕',
    'Baru selesai shift malam nih', 'Udah selesai shift malam', 'Sudah kelar shift malam',
    'Habis shift malam capek banget', 'Pulang shift malam nih', 'Baru kelar kerja shift malam',
    'Udah kelar kerja shift malam', 'Selesai shift malam akhirnya', 'Habis shift malam mau tidur',
    'Baru pulang shift malam pagi ini', 'Udah selesai jaga shift malam', 'Selesai shift malam capek pol',
    'Baru aja selesai shift malam', 'Habis kelar shift malam nih', 'Sudah selesai kerja shift malam'
  ], { expectTopic: 'night_shift_done', expectEventState: 'completed' });

  push([
    '我快下班了', '快要下班啦', '准备下班收拾东西', '待会儿下班去吃点东西', '马上下班了等我一下',
    '再过十分钟马上下班', '我也快要下班了', '快下班了好开心', '准备下班啦', '马上下班回家',
    'Bentar lagi pulang kerja nih', 'Sebentar lagi pulang kerja', 'Mau pulang kerja bentar lagi',
    'Aku bentar lagi pulang kerja', 'Sebentar lagi pulang nih dari kantor', 'Mau pulang kerja sekarang',
    'Bentar lagi kelar mau pulang kerja', 'Aku mau pulang kerja nih', 'Bentar lagi jam pulang kerja',
    'Sebentar lagi mau pulang kerja'
  ], { expectTopic: 'busy', expectEventState: 'planned', forbidRe: /终于下班|刚下班/i });

  push([
    '今天不想上班', '不想去上班啊', '真的不想干活', '今天好不想工作', '好累不想上班',
    '这周四不想上班', '周三不想去上班', '一点都不想工作', '突然不想上班了', '今天特别不想去上班',
    'Malas kerja hari ini', 'Aku malas kerja nih', 'Nggak mau kerja hari ini', 'Males masuk kerja banget',
    'Hari ini males masuk kerja', 'Aku nggak mau kerja dulu', 'Rasanya malas kerja banget',
    'Aduh malas kerja hari ini', 'Nggak mood malas kerja', 'Hari ini nggak mau kerja'
  ], { expectTopic: 'fine', forbidRe: /周一|星期一|\bsenin\b/i });

  push([
    '周一不想上班', '星期一好不想上班', '礼拜一真的不想去上班', '周一上班好累', '星期一好累呀',
    'Senin males banget kerja', 'Hari Senin nggak mau kerja', 'Senin capek banget kerja',
    'Senin pagi males masuk kerja', 'Aduh hari Senin males kerja'
  ], { expectTopic: 'monday_blues' });

  push([
    '不想吃早饭了', '我不想吃早餐', '不想吃午饭', '不想吃晚餐', '今天不想吃饭',
    '我不想吃东西', '现在没胃口不想吃', '一点都没胃口', '今天不太想吃晚饭', '早上不想吃早饭',
    'Aku nggak mau sarapan', 'Nggak mau makan siang dulu', 'Malam ini nggak mau makan',
    'Malas makan hari ini', 'Aku nggak selera makan', 'Nggak mau makan dulu nih',
    'Aku malas makan siang', 'Pagi ini nggak mau sarapan', 'Nggak selera makan malam',
    'Lagi nggak mau makan apa-apa'
  ], { expectTopic: 'fine', forbidRe: /早安|selamat pagi|晚饭可不能省/i });

  push([
    '我还没吃晚饭呢', '今天没吃晚饭', '今晚还没吃晚餐', '我还没吃午饭', '今天没吃午饭呢',
    '我没吃早饭好饿', '还没吃早餐呢', '还没吃早饭', '晚上还没吃晚饭好饿', '中午没吃午饭',
    'Aku belum makan malam', 'Malam ini belum makan malam', 'Aku belum makan siang nih',
    'Belum makan siang hari ini', 'Pagi ini belum sarapan', 'Aku belum makan pagi',
    'Sampai sekarang belum makan malam', 'Siang ini belum makan siang', 'Belum sarapan nih',
    'Aku belum makan malam capek'
  ], { expectTopic: 'hungry' });

  push([
    '我没说生病了', '我不是生病了', '我没有生病', '我没说我累了', '我不是累了',
    '我没说我生病啦', '别误会我不是生病', '没说累啊', '我没说自己生病了', '其实没说我累',
    'Aku nggak bilang aku sakit', 'Aku bukan sakit kok', 'Nggak bilang sakit ya',
    'Aku nggak bilang capek', 'Aku nggak bilang aku capek', 'Bukan sakit cuma ngantuk',
    'Aku nggak bilang lagi sakit', 'Nggak bilang aku capek kok', 'Bukan capek ya',
    'Aku nggak bilang sakit kok'
  ], { expectTopic: 'fine' });

  push([
    '我不想睡了', '今天先不睡了', '我取消睡觉计划', '突然不睡了', '现在不想睡了',
    'Batal tidur nih', 'Aku nggak jadi tidur dulu', 'Malam ini nggak jadi tidur cepat',
    'Nggak jadi tidur aku masih melek', 'Tiba-tiba batal tidur',
    'Aku nggak jadi tidur sekarang', 'Malam ini batal tidur dulu', '先不睡啦等会再说',
    '今晚先不睡了', '不睡了我再看会儿'
  ], { expectTopic: 'fine', forbidRe: /晚安|selamat tidur|tidur nyenyak/i });

  push([
    '别再找我了', '不要联系我了', '别再给我发消息了', '不要再给我发消息', '不要再找我',
    '别找我了行吗', '不要再发消息了', '请别再联系我', '别再发消息给我', '别再联系我啦',
    'Jangan cari aku lagi', 'Jangan gangguin aku lagi', 'Jangan hubungi aku lagi',
    'Jangan chat aku lagi', 'Stop chat aku sekarang', 'Tolong jangan hubungi aku lagi',
    'Jangan cari aku lagi ya', 'Stop chat aku lagi', 'Tolong jangan chat aku lagi',
    'Jangan gangguin aku lagi ya'
  ], { expectTopic: 'stop_contact' });

  push([
    '今晚取消见面了', '明天没法见面了', '我们临时见不了了', '今天取消见面啦', '周末见不了了',
    'Batal ketemu hari ini', 'Aku nggak jadi ketemu hari ini', 'Nggak jadi datang nih',
    'Maaf nggak jadi ketemu besok', 'Kita batal ketemu dulu ya',
    'Besok nggak jadi ketemu ya', 'Aku nggak jadi datang hari ini', 'Nggak jadi ketemu dulu',
    'Batal ketemu malam ini', '取消见面吧改天'
  ], { expectTopic: 'reject_date' });

  // Double negations, abbreviations, typos, colloquialisms, mixed times, third persons (120+)
  push([
    '我不是不想你', '并不是不想见你', '不是不喜欢你呀', '其实不是不开心', '不是不累只是忍着',
    '我不是没吃晚饭', '我不是不回家', '不是不想去上班', '我并不是讨厌你', '不是不想聊天',
    'Bukan nggak suka kok', 'Bukan nggak kangen ya', 'Bukan nggak mau ketemu',
    'Bukan nggak capek sih', 'Sebenarnya bukan nggak peduli',
    'Aku lg krj', 'Aq blm plg krj', 'Kgn bgt sm ibu', 'Kgn ayah nih', 'Blm srpn pagi ini',
    'Gak mau tdr dulu', 'Udah sls shift mlm', 'Bsk aku shift pagi', 'Mlm ini g lembur',
    'Hri ini lg libur', 'Blm nyampe rmh nih', 'Mkn mlm blm km?', 'Lg mkn siang nih',
    'Bsk libur krj', 'G jdi lbr besok', '爸爸今天复查结果还没出来', '爸爸明天去复查',
    '爸爸复查结果很好', '爸爸复查结果不太好', '爸爸的手术取消了', '妈妈明天去医院检查',
    '妈妈检查结果很正常', '妈妈今天手术取消了', 'Ayah kontrol besok pagi',
    'Hasil kontrol ayah belum keluar', 'Hasil kontrol ayah bagus banget',
    'Hasil kontrol ayah kurang baik', 'Operasi ayah dibatalkan', 'Ibu lagi sakit demam',
    'Ayahku lagi dirawat di RS', 'Aku kangen mama banget', 'Aku kangen bapak',
    'Aku rindu sama kamu', 'Kangen kamu bgt', '今天发工资了', '今天涨工资了',
    '我还没涨工资', 'Aku belum naik gaji', 'Gaji aku udah naik', '我考试通过了',
    '我考试没通过', 'Aku lulus ujian', 'Aku gagal ujian', '我面试通过拿到offer了',
    '面试没通过好难过', 'Aku diterima kerja', 'Aku ditolak interview',
    '今天堵车堵死了', '下雨了没带伞', '手机快没电了', '刚看完一场电影',
    '在健身房运动呢', '今天打游戏连胜', '正在看书充电', '刚搬完家好累',
    '车半路抛锚了', '手机弄丢了好急', '和朋友聚餐呢', '陪家人吃饭',
    '今天好无聊啊', '刚刚笑到肚子疼', '你今天说话好温柔', '刚起来还有点迷糊',
    '周末打算去公园走走', '今天啥都不想干就想躺', 'Aku capek banget hari ini',
    'Aku ngantuk pol', 'Aku lapar banget nih', 'Aku udah sampai rumah',
    'Aku masih di jalan macet', 'Aku lagi nunggu hasil tes', 'Tunggu hasil kontrol ibu',
    'Maaf baru lihat ada missed call', 'Sorry telat balas ketiduran',
    'Kamu lagi makan ya?', 'Kamu udah makan belum?', 'Sarapan belum kamu?',
    '你吃早饭了吗？', '你吃午饭了吗？', '你吃晚饭了吗？', '你现在在哪呢？',
    '你在忙什么呢？', '你累不累呀？', '这周末有空吗？', '明天有安排吗？',
    '我今天休息啦', '今天不用加班', '今天取消加班了', 'Malam ini batal lembur',
    'Aku nggak masuk kantor hari ini', 'Hari ini cuti di rumah', '终于周五啦明天放假',
    'Akhirnya Jumat besok libur!', '明天我上白班不上夜班', '我今晚不用上夜班',
    '我明天不上夜班', '我明天要上夜班', '这周倒班好累', '我骑摩托车回家还没到家',
    'Lagi naik motor pulang', '加班改了五版稿子好崩溃', 'Lembur revisi terus',
    '异地一个人好想家', 'Jauh dari rumah kangen ortu', '现在还没到家在路上'
  ], { allowAnyNonCrash: true });

  return cases;
}

// 210 Independent Validation Cases (never used for sentence-specific patching!)
function buildIndependentValidation210() {
  const cases = [
    // Chinese daily & edge expressions (105)
    ['今天早上的天气真舒服', 'any'], ['晚上要不要散散步', 'any'], ['刚喝了一杯冰美式', 'coffee_time'],
    ['下午犯困喝杯咖啡提神', 'coffee_time'], ['刚洗完澡好清爽', 'shower_brb'], ['我准备去洗个澡啦', 'shower_brb'],
    ['刚醒还有点不想起床', 'woke'], ['睡不着数羊都没用', 'insomnia'], ['半夜醒来睡不着', 'insomnia'],
    ['今天加班到十点半', 'overtime'], ['忙了一整天终于下班', 'offwork'], ['刚走出公司大门', 'offwork'],
    ['路上好堵动都动不了', 'traffic_jam'], ['外面突然下大雨了', 'rain'], ['淋成落汤鸡了', 'rain'],
    ['好饿想吃点热乎的', 'hungry'], ['吃太饱了走不动道', 'full_eating'], ['不知道中午吃啥好', 'indecisive'],
    ['今天心情超级好', 'happy'], ['有点小郁闷说不出来', 'sad'], ['被气到了真的无语', 'angry'],
    ['突然好想吃火锅', 'hungry'], ['周末只想在家躺着', 'did_nothing'], ['今天什么都没干', 'did_nothing'],
    ['我今天特别想你', 'missyou'], ['突然觉得有点孤单', 'lonely'], ['谢谢你今天陪我聊天', 'thanks'],
    ['你人真的好好呀', 'compliment_you'], ['你夸得我都脸红了', 'shy'], ['今天穿了新衣服', 'compliment_you'],
    ['刚回到家里好安静', 'home'], ['在地铁上挤得不行', 'otw'], ['刚买完菜往回走', 'otw'],
    ['明天要早起开会', 'busy'], ['今天会议开了一下午', 'busy'], ['项目终于上线成功了', 'project_done'],
    ['我们比赛赢了第一名', 'won_contest'], ['今天砍价砍掉一半', 'bargain_success'], ['钱包差点弄丢了', 'lost_something'],
    ['家里猫咪太可爱了', 'pet_share'], ['周末跟老朋友聚餐', 'friends_hangout'], ['和家人一起吃晚饭', 'family_dinner'],
    ['发个语音给你听', 'voice_note'], ['方便打个电话吗', 'phone_call_invite'], ['刚才没接到电话', 'missed_call'],
    ['看演唱会太嗨了', 'concert'], ['周末在家追剧呢', 'music_movie'], ['睡前看了会儿书', 'reading_book'],
    ['刚跑完步出了一身汗', 'gym_workout'], ['打游戏一直连败好烦', 'gaming_time'], ['半夜想吃烧烤夜宵', 'late_night_snack'],
    ['明天要搬家好累', 'moving_house'], ['电瓶车爆胎推回家', 'car_trouble'], ['手机只剩百分之五的电', 'phone_low_battery'],
    ['复习考试复习到头秃', 'study_stress'], ['收到新公司offer啦', 'new_job_offer'], ['拍了张美食照片给你', 'food_photo'],
    ['你是不是不喜欢我了', 'testing_feelings'], ['我们现在算什么关系', 'testing_feelings'], ['你对别人也这么好吗', 'jealous'],
    ['别再发消息给我了', 'stop_contact'], ['我们不合适算了吧', 'reject_date'], ['这周末没时间见面', 'reject_date'],
    ['我不想再联系了', 'stop_contact'], ['刚刚吵架好难过', 'sad'], ['你为什么回得这么慢', 'late_reply_sorry'],
    ['对不起刚才在忙忘了回', 'late_reply_sorry'], ['不好意思睡着了没看到', 'late_reply_sorry'], ['抱歉刚看到有未接来电', 'missed_call'],
    ['头疼得厉害想躺一会儿', 'sick'], ['有点感冒嗓子疼', 'sick'], ['发烧三十八度五', 'sick'],
    ['妈妈明天要做体检', 'family_sick'], ['爸爸复查一切正常', 'family_sick'], ['爸妈身体不太舒服', 'family_sick'],
    ['好久没回家想家人了', 'homesick'], ['特别想妈妈做的菜', 'homesick'], ['突然很想念爸爸', 'homesick'],
    ['我明天不上班啦', 'did_nothing'], ['今天休假不用去公司', 'did_nothing'], ['今晚取消加班啦', 'offwork'],
    ['今天不用上夜班', 'fine'], ['明天上白班不用熬夜', 'busy'], ['夜班终于熬完下班了', 'night_shift_done'],
    ['马上就到下班点了', 'busy'], ['现在真的不想去上班', 'fine'], ['早上没胃口不想吃早饭', 'fine'],
    ['忙到现在还没吃晚饭', 'hungry'], ['我根本没说我生病', 'fine'], ['我都说了没想你', 'teasing_you'],
    ['不想睡了再刷会儿手机', 'fine'], ['今晚的约会先取消吧', 'reject_date'], ['刚吃完晚饭去溜达', 'ate'],
    ['我正在吃午饭呢', 'currently_eating'], ['准备吃点早餐去上班', 'hungry'], ['你今天吃早饭了吗', 'ask_you_eat'],
    ['你现在到家了吗', 'ask_you_where'], ['你今天工作累不累', 'ask_you_tired'], ['好久不见最近怎么样', 'any'],
    ['祝你今天一切顺利', 'any'], ['晚安啦明天见', 'bedtime'], ['困到睁不开眼先睡了', 'bedtime'],
    ['终于到周五晚上啦', 'friday_vibes'], ['周末快乐好好休息', 'friday_vibes'], ['明天放假好开心', 'friday_vibes'],

    // Indonesian daily & edge expressions (105)
    ['Pagi ini udaranya sejuk banget', 'any'], ['Nanti malam jalan santai yuk', 'any'], ['Habis minum es kopi susu', 'coffee_time'],
    ['Sore ini ngopi dulu biar melek', 'coffee_time'], ['Habis mandi seger banget', 'shower_brb'], ['Aku mau mandi dulu ya', 'shower_brb'],
    ['Baru bangun masih males gerak', 'woke'], ['Susah tidur banget malam ini', 'insomnia'], ['Bangun tengah malam nggak bisa tidur', 'insomnia'],
    ['Hari ini lembur sampai malam', 'overtime'], ['Akhirnya kelar kerja juga hari ini', 'offwork'], ['Baru keluar dari kantor nih', 'offwork'],
    ['Macet parah di jalan nggak gerak', 'traffic_jam'], ['Di luar hujan deras banget', 'rain'], ['Kehujanan di jalan basah kuyup', 'rain'],
    ['Lapar banget pengen makan anget', 'hungry'], ['Kenyang pol nggak bisa gerak', 'full_eating'], ['Bingung mau makan siang apa', 'indecisive'],
    ['Hari ini mood lagi bagus banget', 'happy'], ['Lagi sedih tapi bingung cerita', 'sad'], ['Kesel banget sama hari ini', 'any'],
    ['Pengen makan bakso sekarang', 'hungry'], ['Weekend cuma pengen rebahan', 'did_nothing'], ['Hari ini nggak ngapa-ngapain', 'did_nothing'],
    ['Kangen banget sama kamu hari ini', 'missyou'], ['Lagi ngerasa sepi aja nih', 'lonely'], ['Makasih ya udah temenin ngobrol', 'thanks'],
    ['Kamu baik banget sih orangnya', 'compliment_you'], ['Jangan muji gitu jadi malu', 'shy'], ['Lagi pakai baju baru nih', 'compliment_you'],
    ['Udah nyampe rumah sepi banget', 'home'], ['Masih di jalan pulang kantor', 'otw'], ['Habis belanja mau pulang', 'otw'],
    ['Besok pagi ada rapat penting', 'busy'], ['Hari ini meeting terus dari pagi', 'busy'], ['Project akhirnya selesai juga', 'project_done'],
    ['Tim kita menang lomba juara satu', 'won_contest'], ['Berhasil nawar harga setengahnya', 'bargain_success'], ['Dompetku hampir hilang tadi', 'lost_something'],
    ['Kucing aku lucu banget tidurnya', 'pet_share'], ['Weekend kumpul sama teman lama', 'friends_hangout'], ['Lagi makan malam bareng keluarga', 'family_dinner'],
    ['Aku kirim voice note ya', 'voice_note'], ['Boleh teleponan sebentar nggak', 'phone_call_invite'], ['Tadi nggak keangkat teleponmu', 'missed_call'],
    ['Nonton konser seru banget tadi', 'concert'], ['Lagi marathon nonton film nih', 'music_movie'], ['Sebelum tidur baca buku dulu', 'reading_book'],
    ['Habis nge gym capek tapi puas', 'gym_workout'], ['Main game kalah terus bikin kesel', 'gaming_time'], ['Tengah malam pengen martabak', 'late_night_snack'],
    ['Besok pindahan rumah ribet banget', 'moving_house'], ['Motor mogok di pinggir jalan', 'car_trouble'], ['Baterai HP tinggal lima persen', 'phone_low_battery'],
    ['Lagi belajar buat ujian besok', 'study_stress'], ['Dapat tawaran kerja baru nih', 'new_job_offer'], ['Nih aku kirim foto makanan', 'food_photo'],
    ['Kita ini sebenarnya apa sih', 'testing_feelings'], ['Menurutmu aku ini siapa buatmu', 'testing_feelings'], ['Kamu chat orang lain juga gini?', 'jealous'],
    ['Jangan hubungi aku lagi ya', 'stop_contact'], ['Kayaknya kita nggak cocok deh', 'reject_date'], ['Minggu ini nggak bisa ketemu', 'reject_date'],
    ['Tolong jangan chat aku lagi', 'stop_contact'], ['Habis berantem rasanya sedih', 'sad'], ['Kenapa balasnya lama banget', 'late_reply_sorry'],
    ['Maaf baru balas ketiduran tadi', 'late_reply_sorry'], ['Sorry banget tadi hp di tas', 'late_reply_sorry'], ['Maaf baru liat ada missed call', 'missed_call'],
    ['Kepala pusing pengen istirahat', 'sick'], ['Lagi flu batuk nggak enak badan', 'sick'], ['Badan demam panas dingin nih', 'sick'],
    ['Ibu besok jadwal kontrol dokter', 'family_sick'], ['Hasil kontrol ayah aman normal', 'family_sick'], ['Orang tua lagi kurang sehat', 'family_sick'],
    ['Kangen banget suasana rumah', 'homesick'], ['Lagi kangen masakan ibu', 'homesick'], ['Tiba-tiba kangen sama ayah', 'homesick'],
    ['Besok aku libur kerja nih', 'did_nothing'], ['Hari ini cuti di rumah aja', 'did_nothing'], ['Malam ini nggak jadi lembur', 'offwork'],
    ['Hari ini bebas shift malam', 'fine'], ['Besok shift pagi bukan malam', 'busy'], ['Sudah kelar shift malam akhirnya', 'night_shift_done'],
    ['Bentar lagi jam pulang kantor', 'busy'], ['Males banget kerja hari ini', 'fine'], ['Pagi ini nggak mau sarapan', 'fine'],
    ['Sampai malam belum makan malam', 'hungry'], ['Aku nggak bilang lagi sakit', 'fine'], ['Nggak bilang kangen kok tadi', 'teasing_you'],
    ['Nggak jadi tidur masih seger', 'fine'], ['Malam ini batal ketemu ya', 'reject_date'], ['Udah makan malam tadi', 'ate'],
    ['Aku lagi makan siang nih', 'currently_eating'], ['Mau sarapan dulu sebelum kerja', 'hungry'], ['Kamu udah sarapan belum?', 'ask_you_eat'],
    ['Posisi kamu sekarang di mana?', 'ask_you_where'], ['Hari ini kamu capek nggak?', 'ask_you_tired'], ['Apa kabar udah lama nggak ngobrol', 'any'],
    ['Semoga harimu lancar ya', 'any'], ['Selamat tidur semoga mimpi indah', 'bedtime'], ['Ngantuk banget aku tidur duluan', 'bedtime'],
    ['Akhirnya hari Jumat juga', 'friday_vibes'], ['Selamat berakhir pekan ya', 'friday_vibes'], ['Seneng besok udah libur', 'friday_vibes']
  ];
  return cases;
}

function testFeedbackInvariants() {
  const mem = {};
  const ls = {
    getItem: k => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: k => { delete mem[k]; }
  };
  const errs = [];
  const store = LF.createStore('v24-test', ls);
  const batch = [
    { id: 'p1', direction: 'natural', surprise: 35, technique: ['validate'] },
    { id: 'p2', direction: 'fun', surprise: 55, technique: ['light_tease'] },
    { id: 'p3', direction: 'heartfelt', surprise: 40, technique: ['care'] }
  ];

  // Shown + refresh + repeated copy + failed copy
  store.recordShown(batch, 'busy', 'reply');
  store.recordRefresh('busy');
  store.recordShown(batch, 'new', 'opener');
  store.recordRefresh('new');
  store.recordShown(batch, 'doing', 'polish');
  store.recordRefresh('doing');

  const failCopy = store.recordCopy(batch[0], 'busy', 1, 'reply', false);
  if (failCopy.recorded) errs.push('failed copy was recorded');

  store.recordCopy(batch[0], 'busy', 1, 'reply', true);
  store.recordCopy(batch[0], 'busy', 1, 'reply', true); // repeat same impression
  store.recordCopy(batch[0], 'busy', 1, 'reply', true);

  // Like / cancel like / switch to dislike / cancel dislike
  store.recordVote(batch[0], 'like', 'busy', 'reply');
  store.recordVote(batch[0], 'like', 'busy', 'reply'); // cancel
  store.recordVote(batch[0], 'like', 'busy', 'reply'); // re-like
  store.recordVote(batch[0], 'dislike', 'busy', 'reply'); // mutex switch
  if (store.getState().currentVotes.p1 !== 'dislike') errs.push('vote mutex switch failed');
  store.recordVote(batch[0], 'dislike', 'busy', 'reply'); // cancel dislike
  if (store.getState().currentVotes.p1) errs.push('cancel dislike failed');

  const report = store.buildReport();
  const bytes = store.getStorageBytes();
  // Check no negative counts anywhere
  const checkNonNeg = (obj, label) => {
    for (const [k, v] of Object.entries(obj || {})) {
      if (typeof v === 'number' && v < 0) errs.push(`negative count ${label}.${k}=${v}`);
      if (v && typeof v === 'object' && !Array.isArray(v)) checkNonNeg(v, `${label}.${k}`);
    }
  };
  checkNonNeg(report, 'report');

  // Check copyRate <= 100%
  for (const [k, v] of Object.entries(report.bySource || {})) {
    if (v.copyRatePct !== null && v.copyRatePct > 100) errs.push(`bySource.${k} copyRatePct=${v.copyRatePct} > 100`);
  }
  for (const [k, v] of Object.entries(report.byTopic || {})) {
    if (v.copyRatePct !== null && v.copyRatePct > 100) errs.push(`byTopic.${k} copyRatePct=${v.copyRatePct} > 100`);
  }

  // Size cap <= 500KB
  if (bytes > 500 * 1024) errs.push(`storage bytes ${bytes} > 500KB`);

  // No PII keys in raw JSON
  const rawJson = JSON.stringify(report);
  if (/rawInput|clipboard|phone|contact|messageText/i.test(rawJson)) errs.push('potential PII field in feedback report');

  // Disable blocks recording
  store.setEnabled(false);
  const disRes = store.recordShown(batch, 'tired', 'reply');
  if (disRes.recorded) errs.push('disabled store still recorded shown');
  store.setEnabled(true);

  // Clear resets counts without throwing
  store.clearStats();
  if (Object.keys(store.getState().byPhrase || {}).length !== 0) errs.push('clearStats did not reset byPhrase');

  // v1 -> v2 migration
  const migMem = { 'v24-mig-feedback-v1': JSON.stringify({ schemaVersion: 1, enabled: true, byPhrase: { x1: { shown: 2, copied: 1, liked: 0, disliked: 0 } }, byTopic: { fine: { shown: 2, copied: 1, liked: 0, disliked: 0, refreshes: 0 } } }) };
  const migStore = LF.createStore('v24-mig', {
    getItem: k => migMem[k] || null,
    setItem: (k, v) => { migMem[k] = String(v); },
    removeItem: k => { delete migMem[k]; }
  });
  if (migStore.getState().schemaVersion !== 2) errs.push('v1 migration failed');

  return { passed: errs.length === 0, errors: errs, sampleBytes: bytes };
}

function main() {
  const t0 = performance.now();
  const bundle = loadBundle();
  const engine = LM.createEngine(bundle);
  const allPrefs = buildAllPrefs(bundle.settings);
  const historicalInputs = collectHistoricalInputs();

  // 1. Known 16 critical cases
  const knownRes = KNOWN_16.map(tc => {
    const res = engine.matchReply(tc.input, { stage: 2, personality: 'unknown', goal: 'auto' });
    const errs = [];
    if (res.status !== 'matched') errs.push(`status=${res.status}`);
    if (tc.expectTopic && res.topic?.id !== tc.expectTopic) errs.push(`topic=${res.topic?.id} expected=${tc.expectTopic}`);
    if (tc.expectEventState && res.facts?.eventState !== tc.expectEventState) errs.push(`eventState=${res.facts?.eventState} expected=${tc.expectEventState}`);
    if (tc.forbidRe) {
      const { batch } = engine.selectDiverseBatch(res.options || [], new Set(), { stage: 2, personality: 'unknown', goal: 'auto' }, {
        isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType
      });
      for (const o of batch) {
        const txt = `${o.primary || ''} ${o.secondary || ''}`;
        if (tc.forbidRe.test(txt)) errs.push(`forbidRe hit in ${o.id}: ${txt.slice(0, 40)}`);
      }
    }
    return { input: tc.input, pass: errs.length === 0, errors: errs, topic: res.topic?.id };
  });
  const knownFails = knownRes.filter(x => !x.pass);

  // 2. Development challenge cases (300+)
  const devCases = buildDevChallenges();
  let devPassed = 0;
  const devFails = [];
  for (const tc of devCases) {
    const res = engine.matchReply(tc.input, { stage: 2, personality: 'unknown', goal: 'auto' });
    const errs = [];
    if (res.status === 'matched' && (!res.options || res.options.length === 0)) errs.push('matched with 0 options');
    if (!tc.allowAnyNonCrash) {
      if (res.status !== 'matched') errs.push(`status=${res.status}`);
      if (tc.expectTopic && res.topic?.id !== tc.expectTopic) errs.push(`topic=${res.topic?.id} expected=${tc.expectTopic}`);
      if (tc.expectEventState && res.facts?.eventState !== tc.expectEventState) errs.push(`ev=${res.facts?.eventState} expected=${tc.expectEventState}`);
      if (tc.forbidRe) {
        const { batch } = engine.selectDiverseBatch(res.options || [], new Set(), { stage: 2, personality: 'unknown', goal: 'auto' }, {
          isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType
        });
        for (const o of batch) {
          const txt = `${o.primary || ''} ${o.secondary || ''}`;
          if (tc.forbidRe.test(txt)) errs.push(`forbidRe hit in ${o.id}`);
        }
      }
    }
    if (errs.length === 0) devPassed++;
    else devFails.push({ input: tc.input, topic: res.topic?.id, errors: errs });
  }

  // 3. Independent Validation Set (210 cases, never tuned sentence-by-sentence)
  const indCases = buildIndependentValidation210();
  let indPassed = 0;
  const indFails = [];
  for (const [input, expectTopic] of indCases) {
    const res = engine.matchReply(input, { stage: 2, personality: 'unknown', goal: 'auto' });
    const ok = expectTopic === 'any'
      ? (res.status !== 'matched' || (res.options && res.options.length > 0))
      : (res.status === 'matched' && res.topic?.id === expectTopic);
    if (ok) indPassed++;
    else indFails.push({ input, expected: expectTopic, actual: res.status === 'matched' ? res.topic?.id : res.status });
  }
  const indAccPct = Number(((indPassed / indCases.length) * 100).toFixed(2));

  // 4. Full 80-Preference-Combo Matrix (>= 116,320 runs!)
  let comboRuns = 0;
  let exceptions = 0;
  let matchedEmpty = 0;
  let withinGroupDupes = 0;
  let earlyRefreshDupes = 0;

  const checkBatches = (res, prefs) => {
    const seen = new Set();
    const { batch: b1, remaining: r1 } = engine.selectDiverseBatch(res.options || [], seen, prefs, {
      isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily', seed: 42
    });
    const b1Ids = b1.map(x => x.id);
    if (new Set(b1Ids).size !== b1Ids.length) withinGroupDupes++;
    if (r1 > 0) {
      const { batch: b2 } = engine.selectDiverseBatch(res.options || [], seen, prefs, {
        isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily', seed: 42
      });
      for (const o of b2) {
        if (b1Ids.includes(o.id)) earlyRefreshDupes++;
      }
    }
  };

  // Manual 124 topics x 80 prefs = 9,920
  for (const t of bundle.topics) {
    for (const prefs of allPrefs) {
      comboRuns++;
      try {
        const res = engine.matchReply('', prefs, t.id);
        if (res.status === 'matched' && (!res.options || !res.options.length)) matchedEmpty++;
        else if (res.status === 'matched') checkBatches(res, prefs);
      } catch { exceptions++; }
    }
  }
  // Openers 15 x 80 = 1,200
  for (const s of bundle.openers.scenarios) {
    for (const prefs of allPrefs) {
      comboRuns++;
      try {
        const res = engine.getOpeners(s.id, prefs);
        if (res.status === 'matched' && (!res.options || !res.options.length)) matchedEmpty++;
        else if (res.status === 'matched') checkBatches(res, prefs);
      } catch { exceptions++; }
    }
  }
  // Polish 42 x 80 = 3,360
  for (const it of bundle.polish.intents) {
    for (const prefs of allPrefs) {
      comboRuns++;
      try {
        const res = engine.matchPolish('', prefs, it.id);
        if (res.status === 'matched' && (!res.options || !res.options.length)) matchedEmpty++;
        else if (res.status === 'matched') checkBatches(res, prefs);
      } catch { exceptions++; }
    }
  }
  // Historical unique auto inputs x 80 prefs
  for (const input of historicalInputs) {
    for (const prefs of allPrefs) {
      comboRuns++;
      try {
        const res = engine.matchReply(input, prefs);
        if (res.status === 'matched' && (!res.options || !res.options.length)) matchedEmpty++;
        else if (res.status === 'matched') checkBatches(res, prefs);
      } catch { exceptions++; }
    }
  }

  // 5. Feedback invariants
  const fbRes = testFeedbackInvariants();

  const elapsedMs = Number((performance.now() - t0).toFixed(1));
  const summary = {
    elapsedMs,
    known16: { total: KNOWN_16.length, passed: KNOWN_16.length - knownFails.length, failed: knownFails.length, failures: knownFails },
    devChallenges: { total: devCases.length, passed: devPassed, failed: devFails.length, failures: devFails },
    independentValidation: { total: indCases.length, passed: indPassed, failed: indFails.length, accuracyPct: indAccPct, failures: indFails },
    matrix80Combos: {
      prefCombos: allPrefs.length,
      historicalUniqueInputs: historicalInputs.length,
      manualTopics: bundle.topics.length,
      openers: bundle.openers.scenarios.length,
      polishIntents: bundle.polish.intents.length,
      totalRuns: comboRuns,
      exceptions,
      matchedEmpty,
      withinGroupDupes,
      earlyRefreshDupes
    },
    feedbackInvariants: fbRes
  };

  console.log(JSON.stringify(summary, null, 2));

  const gateErrors = [];
  if (knownFails.length > 0) gateErrors.push(`known16 failures: ${knownFails.length}`);
  if (devFails.length > 0) gateErrors.push(`devChallenges failures: ${devFails.length}`);
  if (comboRuns < 116320) gateErrors.push(`comboRuns=${comboRuns} < 116320`);
  if (exceptions > 0) gateErrors.push(`exceptions=${exceptions}`);
  if (matchedEmpty > 0) gateErrors.push(`matchedEmpty=${matchedEmpty}`);
  if (withinGroupDupes > 0) gateErrors.push(`withinGroupDupes=${withinGroupDupes}`);
  if (earlyRefreshDupes > 0) gateErrors.push(`earlyRefreshDupes=${earlyRefreshDupes}`);
  if (!fbRes.passed) gateErrors.push(`feedbackInvariants failed: ${fbRes.errors.join('; ')}`);

  if (gateErrors.length) {
    console.error('\nV2.4 ACCEPTANCE GATES FAILED:\n- ' + gateErrors.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.4 ACCEPTANCE GATES PASSED!');
}

main();
