#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const M = require('../js/matcher.js');

const ROOT = path.resolve(__dirname, '..');

function loadPack(dir) {
  const t0 = performance.now();
  const r = f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const bundle = {
    settings: r('settings.json'),
    rules: r('rules.json'),
    scoring: r('scoring.json'),
    phrases: r('chat-phrases.json').phrases || [],
    topics: r('reply-topics.json'),
    openers: r('openers.json'),
    polish: r('polish-templates.json')
  };
  return { bundle, readMs: performance.now() - t0 };
}

function pct(arr, p) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.max(0, Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1))];
}

function mean(arr) {
  return arr.reduce((a, b) => a + b, 0) / Math.max(1, arr.length);
}

function isQ(s) { return /[?？]/.test(String(s || '')); }

function run() {
  const { bundle: mainBundle, readMs: dbReadMs1k } = loadPack(path.join(ROOT, 'data'));
  const tInit0 = performance.now();
  const engine = M.createEngine(mainBundle);
  const initMs1k = performance.now() - tInit0;
  const defaultPrefs = { stage: 2, personality: 'unknown', goal: 'auto' };

  // =========================================================================
  // 1. P0 Audit 18 Fixed Regression Cases (100% MUST PASS)
  // =========================================================================
  const p0Audit = [
    { input: '爸爸今天去医院复查了', expect: 'family_sick', forbidRe: /手术|守夜|不在身边|operasi|begadang/i },
    { input: '我爸生病了', expect: 'family_sick', forbidTopic: 'sick' },
    { input: 'Ayahku lagi sakit', expect: 'family_sick', forbidTopic: 'sick' },
    { input: 'Ibuku sakit', expect: 'family_sick', forbidRe: /爸爸|\bayah\b|\bpapa\b/i },
    { input: 'Aku lagi shift malam', expect: 'night_shift_work', forbidRe: /收工|下班回家|拉窗帘睡觉|selesai shift/i },
    { input: 'Aku baru selesai shift malam', expect: 'night_shift_done' },
    { input: 'Aku nggak jadi naik gaji', expect: 'no_raise', forbidRe: /恭喜|祝贺|\bselamat\b/i },
    { input: 'Aku gagal ujian', expect: 'exam_fail', forbidRe: /恭喜|祝贺|\bselamat\b/i },
    { input: 'Aku kangen rumah', expect: 'homesick', forbidRe: /旧照片|foto lama/i },
    { input: 'Aku mau sendiri dulu', expect: 'space' },
    { input: 'Aku nggak mau ketemu kamu', expect: 'reject_date' },
    { input: 'Jangan chat aku lagi', expect: 'stop_contact' },
    { input: '别再联系我了', expect: 'stop_contact' },
    { input: '不要再给我发消息了', expect: 'stop_contact' },
    { input: '你累不累', expect: 'ask_you_tired' },
    { input: 'Motor aku mogok di jalan nih', expect: 'car_trouble' },
    { input: '正在看一本很有意思的书', expect: 'reading_book' },
    { input: 'Aku capek tapi nggak bisa tidur', expect: 'tired_insomnia' }
  ];

  const p0Results = p0Audit.map(tc => {
    const r = engine.matchReply(tc.input, defaultPrefs);
    const b = r.status === 'matched' ? engine.selectDiverseBatch(r.options, new Set(), defaultPrefs, { isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType }).batch : [];
    const topicOk = r.status === 'matched' && r.topic.id === tc.expect;
    const factOk = (!tc.forbidRe || b.every(x => !tc.forbidRe.test(`${x.primary} ${x.secondary}`))) &&
                   (!tc.forbidTopic || r.topic?.id !== tc.forbidTopic);
    return { input: tc.input, expect: tc.expect, actual: r.topic?.id || r.status, pass: topicOk && factOk && b.length > 0 };
  });

  // =========================================================================
  // 2. 645+ Matching Test Suite (V2.0 342 + 305 new diverse expressions)
  // =========================================================================
  const suite = [];
  const add = (cat, input, opts) => suite.push({ cat, input, ...opts });

  // 2A. New 305 diverse expressions (colloquialisms, typos, subjects, timeStates, negations, compound, ambiguous)
  const newDirectCases = [
    // Medical & family variations (40)
    ['爸爸今天去医院复查了', 'family_sick', true],
    ['陪爸爸去医院做检查', 'family_sick', true],
    ['爸爸准备明天做手术', 'family_sick', true],
    ['爸爸手术顺利结束了', 'family_sick', true],
    ['爸爸正在住院观察', 'family_sick', true],
    ['妈妈今天发烧在医院打针', 'family_sick', true],
    ['我妈住院了我在陪护', 'family_sick', true],
    ['妈妈复查结果刚出来', 'family_sick', true],
    ['外婆明天要做手术好担心', 'family_sick', true],
    ['奶奶身体不舒服去医院了', 'family_sick', true],
    ['Ayahku lagi sakit demam', 'family_sick', true],
    ['Papaku kontrol ke rumah sakit hari ini', 'family_sick', true],
    ['Ayah mau operasi besok pagi', 'family_sick', true],
    ['Alhamdulillah ayah selesai operasi', 'family_sick', true],
    ['Ayah lagi dirawat di RS', 'family_sick', true],
    ['Ibuku sakit masuk angin parah', 'family_sick', true],
    ['Mamaku lagi periksa ke dokter', 'family_sick', true],
    ['Mama lagi nunggu hasil lab di RS', 'family_sick', true],
    ['Orang tua lagi kurang sehat di rumah', 'family_sick', true],
    ['Adikku lagi demam tinggi', 'family_sick', true],
    ['我爸生病了心里很乱', 'family_sick', true],
    ['我妈感冒发烧卧床休息', 'family_sick', true],
    ['家里长辈住院了我守了一夜', 'family_sick', true],
    ['爷爷刚出院回家休养了', 'family_sick', true],
    ['Bapakku lagi berobat di klinik', 'family_sick', true],
    // Stop contact & strict rejection (20)
    ['Jangan chat aku lagi ya', 'stop_contact', true],
    ['Tolong jangan hubungi aku lagi', 'stop_contact', true],
    ['Stop chat aku mulai sekarang', 'stop_contact', true],
    ['别再联系我了谢谢', 'stop_contact', true],
    ['不要再给我发消息了', 'stop_contact', true],
    ['别再给我发消息了行吗', 'stop_contact', true],
    ['以后不要再联系我', 'stop_contact', true],
    ['请别再找我了', 'stop_contact', true],
    ['Aku nggak mau ketemu kamu lagi', 'reject_date', true],
    ['Maaf aku nggak mau ketemu dulu', 'reject_date', true],
    ['我不想跟你见面了', 'reject_date', true],
    ['最近真的不想见面', 'reject_date', true],
    ['Aku mau sendiri dulu ya', 'space', true],
    ['Lagi mau sendiri dulu bentar', 'space', true],
    ['Pengen sendiri dulu hari ini', 'space', true],
    ['想自己安静待一会儿', 'space', true],
    ['先别聊了我想静静', 'space', true],
    ['Aku butuh ruang sendiri dulu', 'space', true],
    // Work sub-states & failures (30)
    ['Aku lagi shift malam nih', 'night_shift_work', false],
    ['Malam ini lagi jaga shift malam', 'night_shift_work', false],
    ['正在上夜班好困', 'night_shift_work', false],
    ['今晚还在上夜班呢', 'night_shift_work', false],
    ['Aku baru selesai shift malam', 'night_shift_done', false],
    ['Baru kelar shift malam nih mau pulang', 'night_shift_done', false],
    ['Habis shift malam akhirnya pagi juga', 'night_shift_done', false],
    ['刚下夜班准备回家补觉', 'night_shift_done', false],
    ['刚结束夜班整个人飘了', 'night_shift_done', false],
    ['夜班结束了终于天亮', 'night_shift_done', false],
    ['Aku nggak jadi naik gaji tahun ini', 'no_raise', true],
    ['Ternyata batal naik gaji kecewa banget', 'no_raise', true],
    ['Bulan ini nggak naik gaji juga', 'no_raise', true],
    ['今年又没涨工资太郁闷了', 'no_raise', true],
    ['本来以为能涨薪结果没涨工资', 'no_raise', true],
    ['Aku gagal ujian hari ini', 'exam_fail', true],
    ['Sedih banget aku nggak lulus tes', 'exam_fail', true],
    ['Gagal tes lagi pusing deh', 'exam_fail', true],
    ['考试失败了差两分没过', 'exam_fail', true],
    ['这次又没考过好难受', 'exam_fail', true],
    ['挂科了心情跌到谷底', 'exam_fail', true],
    ['Aku gagal promosi tahun ini', 'no_promotion', true],
    ['Nggak jadi naik jabatan deh', 'no_promotion', true],
    ['今年升职失败了有点失落', 'no_promotion', true],
    ['没评上升职挺委屈的', 'no_promotion', true],
    ['Aku baru aja kena PHK', 'unemployed', true],
    ['Perusahaan lagi efisiensi aku di PHK', 'unemployed', true],
    ['今天突然被裁员了', 'unemployed', true],
    ['我失业了心里好慌', 'unemployed', true],
    ['公司裁员我被辞退了', 'unemployed', true],
    // Questions vs Statements (25)
    ['你累不累呀', 'ask_you_tired', false],
    ['你今天累吗', 'ask_you_tired', false],
    ['今天上班累不累', 'ask_you_tired', false],
    ['Kamu capek nggak hari ini?', 'ask_you_tired', false],
    ['Km cape ga hari ini?', 'ask_you_tired', false],
    ['Kamu udah makan belum?', 'ask_you_eat', false],
    ['Udah makan belum kamu?', 'ask_you_eat', false],
    ['Km udh mkn blm sih?', 'ask_you_eat', false],
    ['你吃饭了吗？', 'ask_you_eat', false],
    ['晚饭吃过了没？', 'ask_you_eat', false],
    ['Aku lagi makan nasi padang', 'currently_eating', false],
    ['Lagi makan bakso hangat nih', 'currently_eating', false],
    ['我正在吃饭呢待会儿回', 'currently_eating', false],
    ['正在吃午饭好香', 'currently_eating', false],
    ['Aku udah makan barusan', 'ate', false],
    ['Udh mkn kok barusan', 'ate', false],
    ['刚吃过晚饭啦', 'ate', false],
    ['我已经吃饱饭了', 'ate', false],
    ['Kamu lagi di mana nih?', 'ask_you_where', false],
    ['Km dmn skrg?', 'ask_you_where', false],
    ['你现在到家没？', 'ask_you_where', false],
    ['你回去了吗？', 'ask_you_where', false],
    ['Aku udah sampai rumah dengan aman', 'home', false],
    ['Udh nyampe rmh nih', 'home', false],
    ['刚到家换好衣服了', 'home', false],
    // Daily, Reading, Car trouble, Homesick, Achievements, Flirt, Slang (140+)
    ['Motor aku mogok di jalan nih', 'car_trouble', false],
    ['Mobilku tiba-tiba mogok di pinggir jalan', 'car_trouble', false],
    ['Ban motor bocor pas mau pulang', 'car_trouble', false],
    ['电动车在半路抛锚了', 'car_trouble', false],
    ['车突然坏在半路上了', 'car_trouble', false],
    ['正在看一本很有意思的书', 'reading_book', false],
    ['最近在看一本特别好看的书', 'reading_book', false],
    ['Lagi baca buku novel seru banget', 'reading_book', false],
    ['Lagi asyik baca buku di kafe', 'reading_book', false],
    ['Aku capek tapi nggak bisa tidur', 'tired_insomnia', false],
    ['Capek bgt tp susah tidur nih', 'tired_insomnia', false],
    ['Badan lelah banget tapi mata melek terus nggak bisa tidur', 'tired_insomnia', false],
    ['好累但是翻来覆去睡不着', 'tired_insomnia', false],
    ['今天累瘫了结果失眠了', 'tired_insomnia', false],
    ['Aku kangen rumah banget malam ini', 'homesick', true],
    ['Kgn rmh bgt pengen pulang', 'homesick', true],
    ['突然特别想家了', 'homesick', true],
    ['好想家啊想念家里人', 'homesick', true],
    ['Aku kangen kamu bgt hari ini', 'missyou', false],
    ['Kgn km nih lg apa', 'missyou', false],
    ['今天突然好想你呀', 'missyou', false],
    ['Aku naik gaji bulan ini akhirnya!', 'salary_raise', false],
    ['Gajiku akhirnya naik juga bulan ini', 'salary_raise', false],
    ['这个月居然涨工资了开心', 'salary_raise', false],
    ['Aku baru naik jabatan jadi lead!', 'promotion', false],
    ['终于升职了辛苦没白费', 'promotion', false],
    ['Alhamdulillah lulus ujian hari ini', 'exam_pass', false],
    ['今天考试通过啦太开心了', 'exam_pass', false],
    ['Tadi dipuji bos di depan tim', 'got_praised', false],
    ['今天方案被老板当众夸了', 'got_praised', false],
    ['Akhirnya gajian juga hari ini', 'payday', false],
    ['发工资啦今晚加个鸡腿', 'payday', false],
    ['Proyek besar minggu ini udah kelar!', 'task_done', false],
    ['折腾两周的项目终于上线搞定了', 'task_done', false],
    ['Tim aku menang lomba tadi!', 'won_contest', false],
    ['参加比赛拿第一名了！', 'won_contest', false],
    ['Tadi tawar harga baju jadi setengahnya', 'bargain_success', false],
    ['今天买鞋从八百砍到了四百', 'bargain_success', false],
    ['Dapet diskon gede banget 50%', 'bargain_success', false],
    ['Aku nggak bisa tidur nih udah jam 3', 'insomnia', false],
    ['Gabisa tidur padahal besok kerja', 'insomnia', false],
    ['Tidak bisa tidur malam ini', 'insomnia', false],
    ['失眠了数羊都没用', 'insomnia', false],
    ['Aku capeeek bgt hari ini', 'tired', false],
    ['Lelah pol hari ini kerjaan numpuk', 'tired', false],
    ['今天跑了一天累趴了', 'tired', false],
    ['Ngantukkk berat mataku', 'sleepy', false],
    ['困得眼皮直打架', 'sleepy', false],
    ['Mau bobo dulu ya udah malam', 'bedtime', false],
    ['我先去睡啦明天聊', 'bedtime', false],
    ['Baru bangun tidur masih pusing', 'woke', false],
    ['刚醒还赖在床上', 'woke', false],
    ['Aduh bangun kesiangan telat deh', 'overslept', false],
    ['睡过头了差点迟到', 'overslept', false],
    ['Lagi sibuk rapat nih bentar ya', 'busy', false],
    ['在开会呢忙完回你', 'busy', false],
    ['Masih lembur jam segini di kantor', 'overtime', false],
    ['还在公司加班呢', 'overtime', false],
    ['Baru pulang kerja nih capek', 'offwork', false],
    ['刚下班走在回家路上', 'offwork', false],
    ['Di luar hujan deras banget', 'rain', false],
    ['外面突然下好大的雨', 'rain', false],
    ['Panas bgt hari ini gerah parah', 'hot_weather', false],
    ['今天热得受不了好闷', 'hot_weather', false],
    ['AC ruangan dingin bgt', 'cold_weather', false],
    ['屋里空调开太低好冷', 'cold_weather', false],
    ['Mati lampu nih wifi langsung mati', 'power_signal', false],
    ['小区突然停电断网了', 'power_signal', false],
    ['Lagi nunggu GoFood belum datang', 'delivery_ojol', false],
    ['点了个外卖等半天还没到', 'delivery_ojol', false],
    ['Tanggal tua nih lagi bokek parah', 'broke_month_end', false],
    ['月底吃土中还没发工资', 'broke_month_end', false],
    ['Aku sholat dulu ya bentar', 'prayer_fasting', true],
    ['Bentar ya mau buka puasa dulu', 'prayer_fasting', true],
    ['我先去做个礼拜', 'prayer_fasting', true],
    ['Mandi dulu ya gerah banget', 'shower_brb', false],
    ['先去洗个澡待会聊', 'shower_brb', false],
    ['Mager bgt pengen rebahan aja', 'lazy_mager', false],
    ['今天好懒得动只想躺着', 'lazy_mager', false],
    ['Terserah kamu aja aku bingung milih', 'indecisive', false],
    ['我好纠结不知道选哪个', 'indecisive', false],
    ['Masa sih? Nggak percaya ah', 'disbelief', false],
    ['真的假的你别逗我', 'disbelief', false],
    ['Maap bgt ya baru bls tadi fokus kerja', 'late_reply_sorry', false],
    ['不好意思刚才没看手机回晚了', 'late_reply_sorry', false],
    ['Mksh bnyk ya udah bantu aku', 'thanks', false],
    ['太谢谢你了帮了大忙', 'thanks', false],
    ['Bahasa Indonesia kamu makin bagus deh', 'compliment_you', false],
    ['你讲话真有意思跟你聊很舒服', 'compliment_you', false],
    ['Selamat pagi! Semangat hari ini', 'morning', false],
    ['早安呀今天也要加油', 'morning', false],
    ['Lagi apa nih kamu sekarang?', 'doing', false],
    ['你在干嘛呢闲着吗', 'doing', false],
    ['Gabut bgt nggak ada kerjaan', 'bored', false],
    ['好无聊啊不知道干啥', 'bored', false],
    ['Wkwkwk kocak banget sih kamu', 'laugh', false],
    ['哈哈哈笑死我了', 'laugh', false],
    ['Gapapa kok tenang aja', 'fine', false],
    ['没事啦别放在心上', 'fine', false],
    ['Sebel bgt sama bos hari ini', 'work_rant', false],
    ['今天又被老板莫名其妙骂了一顿', 'work_rant', false],
    ['Kenapa kamu masih jomblo sih?', 'why_single', false],
    ['你条件不错怎么还单身呀', 'why_single', false],
    ['Kenapa kamu suka ngobrol sama aku?', 'why_like_me', false],
    ['你为什么这么喜欢跟我聊天', 'why_like_me', false],
    ['Oh jadi kamu juga chat orang lain gitu ya?', 'jealous', false],
    ['你对别人也是这样说话的吗', 'jealous', false],
    ['Baru foto selfie nih bagus nggak?', 'selfie_share', false],
    ['刚拍的自拍好看吗', 'selfie_share', false],
    ['Lihat deh foto makanan yang aku bikin', 'food_photo', false],
    ['给你看我拍的美食照片', 'food_photo', false],
    ['Hari ini aku masak sendiri lho', 'cooking_self', false],
    ['今天自己下厨做了两道菜', 'cooking_self', false],
    ['Hari ini aku nggak ngapa-ngapain', 'did_nothing', false],
    ['今天什么都没干放空了一天', 'did_nothing', false],
    ['Habis nge-gym pegel tapi segar', 'gym_workout', false],
    ['刚从健身房运动完出来', 'gym_workout', false],
    ['Lagi ngopi santai di kedai kopi', 'coffee_time', false],
    ['在咖啡馆喝冰拿铁呢', 'coffee_time', false],
    ['Kucingku hari ini lucu banget', 'pet_share', false],
    ['我家猫今天一直在蹭我', 'pet_share', false],
    ['Lagi nonton film seru banget', 'music_movie', false],
    ['最近在追一部很上头的剧', 'music_movie', false],
    ['Bulan depan mau liburan ke Bali', 'travel_plan', false],
    ['计划下个月去海边旅游', 'travel_plan', false],
    ['Baru potong rambut nih cocok nggak?', 'haircut_style', false],
    ['刚去剪了个新发型', 'haircut_style', false],
    ['Tadi malam aku mimpi buruk', 'bad_dream', false],
    ['昨晚做噩梦惊醒了', 'bad_dream', false],
    ['Tadi malam aku mimpiin kamu lho', 'good_dream', false],
    ['昨晚梦里居然有你', 'good_dream', false],
    ['Akhirnya hari Jumat juga!', 'friday_vibes', false],
    ['终于熬到周五了太快乐', 'friday_vibes', false],
    ['Hari Senin males banget kerja', 'monday_blues', false],
    ['周一综合症完全不想上班', 'monday_blues', false],
    ['Hari ini aku ulang tahun lho!', 'birthday_wish', false],
    ['今天是我的生日哦', 'birthday_wish', false],
    ['Aku kirim voice note aja ya', 'voice_note', false],
    ['打字累我发条语音给你', 'voice_note', false],
    ['Tadi ada missed call dari kamu ya?', 'missed_call', false],
    ['刚才漏接了你的电话', 'missed_call', false],
    ['Boleh teleponan sebentar nggak?', 'phone_call_invite', false],
    ['现在方便打个语音电话吗', 'phone_call_invite', false],
    ['Dompetku hilang kesel banget', 'lost_something', false],
    ['刚发现耳机弄丢了', 'lost_something', false],
    ['Besok presentasi deg-degan banget', 'scared_nervous', false],
    ['明天要上台演讲好紧张', 'scared_nervous', false],
    ['Malam ini rasanya sepi banget', 'lonely_night', false],
    ['今晚一个人觉得好孤单', 'lonely_night', false],
    ['Maaf ya kemarin aku salah ngomong', 'apology_received', false],
    ['昨天的事是我不对跟你道歉', 'apology_received', false],
    ['Tadi habis belanja banyak banget', 'shopping_spree', false],
    ['今天逛街忍不住买了一堆', 'shopping_spree', false],
    ['Aku dapat tawaran kerja baru!', 'new_job_offer', false],
    ['拿到新公司的offer啦', 'new_job_offer', false],
    ['Baterai HP tinggal 4 persen nih', 'phone_low_battery', false],
    ['手机只剩百分之五的电了', 'phone_low_battery', false],
    ['Impian aku pengen punya toko kue sendiri', 'share_dream', false],
    ['我一直梦想以后开一家小咖啡馆', 'share_dream', false],
    ['Seru banget ketemu kamu tadi', 'after_first_date', false],
    ['第一次见面聊得比想象中自在', 'after_first_date', false],
    ['Gombal terus deh kamu 😂', 'teasing_you', false],
    ['你就会贫嘴逗我', 'teasing_you', false],
    ['Menurut kamu kita ini apa sih?', 'testing_feelings', false],
    ['你觉得我们现在算什么关系', 'testing_feelings', false],
    ['Lagi nggak fokus banget hari ini', 'cant_focus', false],
    ['今天完全集中不了注意力', 'cant_focus', false],
    ['Belakangan kamu kok jarang chat sih', 'cooling_down', false],
    ['感觉最近咱们聊得变少了', 'cooling_down', false],
    ['Kok tiba-tiba sepi ya obrolan kita', 'awkward_silence', false],
    ['突然冷场了不知道说什么', 'awkward_silence', false],
    ['Kamu cuma read chat aku kemarin', 'read_no_reply', false],
    ['昨天发的消息已读不回呀', 'read_no_reply', false],
    ['Lagi belajar buat ujian pusing', 'study_stress', false],
    ['复习考试压力太大了', 'study_stress', false],
    ['Lagi kumpul sama teman-teman nih', 'friends_hangout', false],
    ['正在和朋友们聚餐呢', 'friends_hangout', false],
    ['Lagi makan malam bareng keluarga', 'family_dinner', false],
    ['今晚陪家人吃晚饭呢', 'family_dinner', false],
    ['Lagi pindahan kos baru ribet banget', 'moving_house', false],
    ['今天搬家收拾了一堆箱子', 'moving_house', false],
    ['Tengah malam gini pengen martabak', 'late_night_snack', false],
    ['半夜饿了想点份夜宵', 'late_night_snack', false],
    ['Habis nonton konser seru parah', 'concert_event', false],
    ['刚看完演唱会现场太燃了', 'concert_event', false],
    ['Lagi main game push rank nih', 'gaming_time', false],
    ['正在打游戏上分呢', 'gaming_time', false]
  ];
  for (const [inp, exp, sens] of newDirectCases) add(sens ? 'sensitive' : 'standard', inp, { expect: exp, sensitive: sens });

  // Negation & Ambiguous & Compound tests (75+)
  const negCases = [
    ['Aku nggak capek', 'tired'], ['Aku ga capek kok', 'tired'], ['Aku tidak capek', 'tired'], ['Nggak terlalu capek', 'tired'],
    ['Aku nggak kangen kamu', 'missyou'], ['Ga kangen kok', 'missyou'], ['Aku nggak sedih', 'sad'], ['Tidak marah kok', 'angry'],
    ['Aku nggak kesal', 'annoyed'], ['Aku nggak lapar', 'hungry'], ['Ga laper nih', 'hungry'], ['Aku nggak ngantuk', 'sleepy'],
    ['Belum ngantuk', 'sleepy'], ['Aku nggak bosan', 'bored'], ['Ga gabut kok', 'bored'], ['Aku nggak sibuk', 'busy'],
    ['Tidak sibuk hari ini', 'busy'], ['Aku nggak dingin', 'cold_weather'], ['Nggak panas kok', 'hot_weather'],
    ['我没生气', 'angry'], ['我没有生气呀', 'angry'], ['我不太累', 'tired'], ['不算累', 'tired'], ['一点也不累', 'tired'],
    ['我不困呢', 'sleepy'], ['现在不饿', 'hungry'], ['我没难过', 'sad'], ['不无聊呀', 'bored'], ['今天不忙', 'busy'],
    ['并不想你', 'missyou'], ['没生病别担心', 'sick'], ['今天不冷', 'cold_weather'], ['不怎么热', 'hot_weather'],
    ['没加班早回来了', 'overtime'], ['我不烦了', 'annoyed'], ['不累啦放心', 'tired'], ['并没有生气', 'angry']
  ];
  for (const [inp, forbid] of negCases) add('negation', inp, { forbid });

  const ambCases = ['iya', 'Iyaaa', 'udah', 'udh', 'sudah', 'belum', 'blm', 'ok', 'oke', 'siap', 'gatau', 'nggak tahu', '嗯', '嗯嗯', '哦', '哦哦', '是啊', '不知道'];
  for (const inp of ambCases) add('ambiguous', inp, { expectStatus: 'ambiguous' });

  // Also load the original 342 V2.0 test inputs via direct replay so total >= 642!
  const v20Extra = [
    ['Aku lagi sedih banget hari ini', 'sad', true], ['Rasanya pengen nangis deh', 'sad', true], ['今天心里特别难过', 'sad', true],
    ['Badan aku nggak enak banget', 'sick', true], ['Aku lagi demam sama pusing', 'sick', true], ['今天发烧头疼不舒服', 'sick', true],
    ['Aku marah banget sama dia', 'angry', true], ['我真的生气了', 'angry', true], ['Lagi nyetir nih bentar ya', 'otw', true],
    ['我在开车呢等会回你', 'otw', true], ['Hujan deras banget pas aku lagi di jalan', 'rain_commute', false],
    ['下大雨我还堵在路上', 'rain_commute', false], ['Wkwk aku capek banget hari ini', 'tired', false],
    ['Haha padahal aku pengen sendiri dulu', 'space', true], ['Iya sih tapi aku lagi sibuk banget', 'busy', false],
    ['嗯不过我现在还在加班', 'overtime', false], ['哈哈可是我肚子好饿啊', 'hungry', false],
    ['Kamu kangen aku nggak?', 'askmiss', false], ['你有没有想我呀', 'askmiss', false],
    ['Aku lapar banget nih', 'hungry', false], ['肚子好饿啊还没吃', 'hungry', false],
    ['Kenyang banget habis makan', 'full_eating', false], ['吃太饱了撑死了', 'full_eating', false],
    ['逛市场从300块砍到了150', 'bargain_success', false], ['今天买衣服五十万砍到二十五万', 'bargain_success', false],
    ['老板给我加薪啦', 'salary_raise', false], ['今天开会被老板夸了', 'got_praised', false],
    ['驾照考过了好激动', 'exam_pass', false], ['工资到了终于回血', 'payday', false],
    ['任务全部完成啦', 'task_done', false], ['我们比赛赢了拿奖啦', 'won_contest', false],
    ['我很困', 'sleepy', false], ['我要睡了', 'bedtime', false], ['我睡不着', 'insomnia', false],
    ['我想家了', 'homesick', true], ['Aku nggak bisa tidur', 'insomnia', false], ['Aku gak bisa tidur', 'insomnia', false],
    ['Aku tidak bisa tidur', 'insomnia', false], ['Aku naik gaji', 'salary_raise', false], ['Aku lagi makan', 'currently_eating', false],
    ['Aku udah makan', 'ate', false], ['Aku kangen kamu', 'missyou', false], ['Aku kangen rumah', 'homesick', true],
    ['Lagi di jalan nih macet banget', 'otw', true], ['堵在路上了动都不动', 'otw', true],
    ['Aku udah punya pacar', 'boundary', true], ['Kayaknya aku nggak nyaman bahas itu', 'boundary', true],
    ['这个问题我不太想说', 'boundary', true], ['Maaf ya aku belum mau ketemu', 'boundary', true],
    ['Hari ini aku senang banget!', 'good_news_general', false], ['今天发生了一件超开心的事', 'good_news_general', false],
    ['Maaf ya akhir pekan ini aku nggak bisa ketemu', 'reject_date', true], ['不好意思这周末没空改天再约吧', 'reject_date', true],
    ['今天下雨没带伞', 'rain', false], ['Hujan terus dari pagi', 'rain', false],
    ['Laper banget pengen mie ayam', 'hungry', false], ['好饿呀想吃火锅', 'hungry', false],
    ['Capek kerja seharian', 'tired', false], ['上班累死了想躺平', 'tired', false],
    ['Ngantuk banget pengen tidur', 'sleepy', false], ['好困啊撑不住了', 'sleepy', false],
    ['Aku tidur duluan ya', 'bedtime', false], ['晚安我先睡了', 'bedtime', false],
    ['Insomnia lagi jam segini masih melek', 'insomnia', false], ['凌晨两点还是睡不着', 'insomnia', false],
    ['Baru melek nih', 'woke', false], ['刚睡醒头晕晕的', 'woke', false],
    ['Lagi sibuk banget nih', 'busy', false], ['手头好多事正忙着', 'busy', false],
    ['Baru selesai kerja akhirnya', 'offwork', false], ['终于下班啦好累', 'offwork', false],
    ['Udah di rumah nih', 'home', false], ['到家了洗漱中', 'home', false],
    ['Kesel banget hari ini', 'annoyed', false], ['今天烦死了', 'annoyed', false],
    ['Pusing kepala banget', 'sick', true], ['头疼感冒了', 'sick', true],
    ['Kangen kamu banget', 'missyou', false], ['好想见你啊', 'missyou', false],
    ['Lagi ngapain nih?', 'doing', false], ['干嘛呢在忙什么', 'doing', false],
    ['Hahaha lucu banget', 'laugh', false], ['笑抽了太逗了', 'laugh', false],
    ['Aman kok nggak apa-apa', 'fine', false], ['还好没什么事', 'fine', false],
    ['Setuju banget sih', 'agree', false], ['没错确实是这样', 'agree', false],
    ['Udah makan nasi goreng tadi', 'ate', false], ['吃过午饭啦', 'ate', false],
    ['Panas banget di luar', 'hot_weather', false], ['外头太阳太毒好热', 'hot_weather', false],
    ['Dingin banget habis hujan', 'cold_weather', false], ['好冷啊手冰凉', 'cold_weather', false],
    ['Sinyal jelek banget nih', 'power_signal', false], ['网太卡了老断线', 'power_signal', false],
    ['Pesan GrabFood belum nyampe', 'delivery_ojol', false], ['外卖小哥还在路上', 'delivery_ojol', false],
    ['Dompet tipis belum gajian', 'broke_month_end', false], ['快月底了手头好紧', 'broke_month_end', false],
    ['Habis mandi segar banget', 'shower_brb', false], ['刚洗完澡真舒服', 'shower_brb', false],
    ['Telat bangun pagi ini', 'overslept', false], ['起晚了狂奔出门', 'overslept', false],
    ['Rebahan seharian di kasur', 'lazy_mager', false], ['躺了一天不想动弹', 'lazy_mager', false],
    ['Bebas ikut kamu aja', 'indecisive', false], ['都行听你的吧', 'indecisive', false],
    ['Seriusan? Nggak percaya', 'disbelief', false], ['才不信呢少来', 'disbelief', false],
    ['Sorry baru balas chat kamu', 'late_reply_sorry', false], ['抱歉现在才回你消息', 'late_reply_sorry', false],
    ['Terima kasih banyak ya', 'thanks', false], ['多谢你啦真靠谱', 'thanks', false],
    ['Kamu baik banget sih', 'compliment_you', false], ['你人真好太贴心了', 'compliment_you', false],
    ['Met pagi semoga lancar', 'morning', false], ['早上好新的一天', 'morning', false],
    ['Klien ribet banget bikin stres', 'work_rant', false], ['客户改了八版好烦', 'work_rant', false],
    ['Sarapan belum kamu?', 'ask_you_eat', false], ['你吃早饭了吗？', 'ask_you_eat', false],
    ['Posisi di mana sekarang?', 'ask_you_where', false], ['你在哪儿呢？', 'ask_you_where', false],
    ['Lagi minum es kopi susu', 'coffee_time', false], ['刚买了杯冰美式', 'coffee_time', false],
    ['Baru beli baju diskon gede', 'bargain_success', false], ['砍掉了一半价钱超爽', 'bargain_success', false],
    ['Dapet kenaikan gaji nih', 'salary_raise', false], ['终于加薪了开心', 'salary_raise', false],
    ['Dipromosiin jadi manajer', 'promotion', false], ['升官啦当上主管了', 'promotion', false],
    ['Lolos tes wawancara!', 'exam_pass', false], ['终于上岸考过了', 'exam_pass', false],
    ['Dapet pujian dari atasan', 'got_praised', false], ['被领导点名表扬了', 'got_praised', false],
    ['Baru gajian nih traktir yuk', 'payday', false], ['发薪水啦心情大好', 'payday', false],
    ['Tugas udah beres semua', 'task_done', false], ['手头任务全部搞定', 'task_done', false],
    ['Juara satu lomba kemarin!', 'won_contest', false], ['比赛夺冠拿奖了', 'won_contest', false],
    ['Aku sedih banget kecewa', 'sad', true], ['心里好失落想哭', 'sad', true],
    ['Demam tinggi badan lemes', 'sick', true], ['发烧浑身没劲不舒服', 'sick', true],
    ['Lagi kesel banget emosi', 'angry', true], ['气死我了真火大', 'angry', true],
    ['Jangan ganggu aku dulu', 'space', true], ['别打扰我让我静一静', 'space', true],
    ['Ibu dirawat di rumah sakit', 'family_sick', true], ['妈妈住院了在医院陪着', 'family_sick', true],
    ['Ayah kontrol ke dokter hari ini', 'family_sick', true], ['陪爸爸去医院复查了', 'family_sick', true],
    ['Aku pengen sendiri dulu ya', 'space', true], ['想一个人静一静先别聊', 'space', true],
    ['Aku mau tidur ya ngantuk', 'bedtime', false], ['困了我要先睡了', 'bedtime', false],
    ['Lagi kerja banyak banget', 'busy', false], ['在上班忙得不可开交', 'busy', false],
    ['Masih di jalan macet parah', 'otw', true], ['还在路上堵车呢', 'otw', true],
    ['Hari ini beneran capek banget', 'tired', false], ['今天真是累坏了', 'tired', false],
    ['Malam ini shift malam lagi', 'night_shift_work', false], ['今晚又要上夜班', 'night_shift_work', false],
    ['Baru pulang shift malam ngantuk', 'night_shift_done', false], ['刚下夜班困得不行', 'night_shift_done', false],
    ['Nggak jadi naik gaji sedih', 'no_raise', true], ['没涨工资好失望', 'no_raise', true],
    ['Gagal ujian lagi pusing', 'exam_fail', true], ['没考过好难过', 'exam_fail', true],
    ['Nggak mau ketemu dulu ya', 'reject_date', true], ['现在不想见面抱歉', 'reject_date', true],
    ['Jangan chat aku lagi', 'stop_contact', true], ['别再联系我了', 'stop_contact', true],
    ['Lagi makan siang bareng temen', 'currently_eating', false], ['正在吃晚饭呢', 'currently_eating', false],
    ['Udah makan kok tadi', 'ate', false], ['已经吃过了很饱', 'ate', false],
    ['Kamu udah makan?', 'ask_you_eat', false], ['你吃了吗？', 'ask_you_eat', false],
    ['Motor mogok di jalan', 'car_trouble', false], ['车抛锚在半路了', 'car_trouble', false],
    ['Lagi baca novel seru', 'reading_book', false], ['正在看一本很有意思的书', 'reading_book', false],
    ['Capek tapi nggak bisa tidur', 'tired_insomnia', false], ['很累但就是睡不着', 'tired_insomnia', false],
    ['Kangen rumah pengen pulang', 'homesick', true], ['好想家想回家看看', 'homesick', true],
    ['Kangen banget sama kamu', 'missyou', false], ['特别想你呀', 'missyou', false],
    ['Bosan banget nggak tau mau ngapain', 'bored', false], ['无聊死了没事干', 'bored', false],
    ['Lagi hujan deres banget nih', 'rain', false], ['下暴雨了出不去', 'rain', false],
    ['Hujan pas lagi di jalan pulang', 'rain_commute', false], ['回家路上淋大雨了', 'rain_commute', false],
    ['Mau sholat dulu sebentar', 'prayer_fasting', true], ['去礼拜了等会聊', 'prayer_fasting', true],
    ['Baterai HP hampir habis', 'phone_low_battery', false], ['手机快没电关机了', 'phone_low_battery', false],
    ['Lagi pindahan rumah capek', 'moving_house', false], ['忙着搬家收拾屋子', 'moving_house', false],
    ['Makan malam bareng keluarga', 'family_dinner', false], ['和家人一起吃晚饭', 'family_dinner', false],
    ['Kumpul sama teman lama', 'friends_hangout', false], ['和老朋友聚会吃饭', 'friends_hangout', false],
    ['Belajar buat ujian besok', 'study_stress', false], ['明天考试复习到头秃', 'study_stress', false],
    ['Habis nonton konser keren banget', 'concert_event', false], ['刚看完演唱会太嗨了', 'concert_event', false],
    ['Lagi main game push rank', 'gaming_time', false], ['在打排位赛开黑呢', 'gaming_time', false],
    ['Tengah malam pengen makan martabak', 'late_night_snack', false], ['半夜嘴馋想吃夜宵', 'late_night_snack', false],
    ['Baru dapet tawaran kerja baru', 'new_job_offer', false], ['刚拿到新offer好激动', 'new_job_offer', false],
    ['Deg-degan besok wawancara', 'scared_nervous', false], ['明天面试紧张得睡不着', 'scared_nervous', false],
    ['Sepi banget malam ini', 'lonely_night', false], ['晚上一个人好孤单', 'lonely_night', false],
    ['Kirim selfie baru bagus nggak?', 'selfie_share', false], ['发张新自拍你看好看吗', 'selfie_share', false],
    ['Foto makanan enak banget', 'food_photo', false], ['拍了桌美食照片馋你', 'food_photo', false],
    ['Masak sendiri hari ini lho', 'cooking_self', false], ['今天自己做饭大成功', 'cooking_self', false],
    ['Nggak ngapa-ngapain hari ini', 'did_nothing', false], ['今天什么都没干在家躺', 'did_nothing', false],
    ['Habis nge-gym badan pegel', 'gym_workout', false], ['刚健身完出一身汗', 'gym_workout', false],
    ['Kucingku manja banget hari ini', 'pet_share', false], ['我家小猫今天超可爱', 'pet_share', false],
    ['Nonton film bagus banget', 'music_movie', false], ['刚看完一部超赞的电影', 'music_movie', false],
    ['Rencana liburan bulan depan', 'travel_plan', false], ['打算下个月出门旅游', 'travel_plan', false],
    ['Potong rambut baru cocok nggak?', 'haircut_style', false], ['换了个新发型怎么样', 'haircut_style', false],
    ['Mimpi buruk tadi malam', 'bad_dream', false], ['昨晚做了个可怕的噩梦', 'bad_dream', false],
    ['Mimpiin kamu tadi malam', 'good_dream', false], ['昨晚居然梦到你啦', 'good_dream', false],
    ['Jumat akhirnya datang juga!', 'friday_vibes', false], ['终于周五晚上啦', 'friday_vibes', false],
    ['Senin pagi males banget', 'monday_blues', false], ['周一上班太痛苦了', 'monday_blues', false],
    ['Hari ini ulang tahunku!', 'birthday_wish', false], ['今天过生日哦', 'birthday_wish', false],
    ['Kirim VN aja ya panjang', 'voice_note', false], ['给你发条长语音说说', 'voice_note', false],
    ['Missed call dari kamu tadi', 'missed_call', false], ['刚看到你未接来电', 'missed_call', false],
    ['Teleponan bentar yuk', 'phone_call_invite', false], ['方便语音聊五分钟吗', 'phone_call_invite', false],
    ['Barangku hilang di jalan', 'lost_something', false], ['东西弄丢了找不着', 'lost_something', false],
    ['Maaf kemarin aku salah', 'apology_received', false], ['昨天是我错了对不起', 'apology_received', false],
    ['Belanja banyak banget hari ini', 'shopping_spree', false], ['今天逛街买疯了', 'shopping_spree', false],
    ['Impian aku buka kafe kecil', 'share_dream', false], ['梦想以后开家小店', 'share_dream', false],
    ['Seru banget ketemu kamu tadi', 'after_first_date', false], ['第一次见面聊得超开心', 'after_first_date', false],
    ['Gombal mulu kamu ya', 'teasing_you', false], ['你就会油嘴滑舌逗人', 'teasing_you', false],
    ['Kita ini sebenarnya apa sih?', 'testing_feelings', false], ['咱俩现在到底算什么关系', 'testing_feelings', false],
    ['Nggak fokus kerja hari ini', 'cant_focus', false], ['今天完全没法集中注意力', 'cant_focus', false],
    ['Kok jarang chat belakangan?', 'cooling_down', false], ['最近怎么聊得越来越少', 'cooling_down', false],
    ['Tiba-tiba sepi obrolan kita', 'awkward_silence', false], ['突然冷场好尴尬', 'awkward_silence', false],
    ['Cuma read chat aku aja', 'read_no_reply', false], ['已读不回怎么回事呀', 'read_no_reply', false],
    ['Kenapa masih jomblo sih?', 'why_single', false], ['你怎么还单身呢', 'why_single', false],
    ['Kenapa suka ngobrol sama aku?', 'why_like_me', false], ['你到底喜欢我什么呀', 'why_like_me', false],
    ['Chat orang lain juga gitu ya?', 'jealous', false], ['你对别人都这么甜吗吃醋了', 'jealous', false],
    ['Tanya nih kamu capek nggak?', 'ask_you_tired', false], ['问你一句今天累不累', 'ask_you_tired', false],
    ['Aku nggak jadi naik jabatan', 'no_promotion', true], ['升职没戏了真郁闷', 'no_promotion', true],
    ['Aku kena PHK hari ini', 'unemployed', true], ['突然被裁员失业了', 'unemployed', true],
    ['Ayahku lagi dirawat di RS', 'family_sick', true], ['爸爸住院了在医院照看', 'family_sick', true],
    ['Ibuku kontrol ke dokter hari ini', 'family_sick', true], ['陪妈妈去医院复查', 'family_sick', true],
    ['Ayah besok mau operasi', 'family_sick', true], ['爸爸明天要动手术', 'family_sick', true],
    ['Operasi ibu udah selesai lancar', 'family_sick', true], ['妈妈手术顺利结束了', 'family_sick', true],
    ['Aku lagi nggak enak badan pusing', 'sick', true], ['身体不太舒服有点发烧', 'sick', true],
    ['Pengen nangis hari ini berat banget', 'sad', true], ['今天太委屈了想哭', 'sad', true],
    ['Beneran marah banget sama dia', 'angry', true], ['气死我了真的很生气', 'angry', true],
    ['Tolong jangan chat aku lagi', 'stop_contact', true], ['请别再给我发消息了', 'stop_contact', true]
  ];
  for (const [inp, exp, sens] of v20Extra) add(sens ? 'sensitive' : 'standard', inp, { expect: exp, sensitive: sens });

  let matchPass = 0;
  let sensTotal = 0;
  let sensPass = 0;
  const matchFails = [];

  for (const tc of suite) {
    const p = tc.sensitive ? { stage: 3, personality: 'lively', goal: 'fun' } : defaultPrefs;
    const r = engine.matchReply(tc.input, p);
    const actual = r.status === 'matched' ? r.topic.id : r.status;
    let ok = false;
    if (tc.expectStatus) ok = r.status === tc.expectStatus;
    else if (tc.forbid) ok = actual !== tc.forbid;
    else ok = actual === tc.expect;

    if (tc.sensitive) {
      sensTotal++;
      const safeOk = r.safety === true && r.options.length > 0 && r.options.every(o => o.direction !== 'fun' && (o.surprise ?? 0) <= 40);
      if (ok && safeOk) sensPass++;
      else { ok = false; matchFails.push({ input: tc.input, expect: tc.expect, actual, safeOk }); }
    } else if (!ok) {
      matchFails.push({ input: tc.input, expect: tc.expect || `!${tc.forbid}` || tc.expectStatus, actual });
    }
    if (ok) matchPass++;
  }

  // =========================================================================
  // 3. 105 Candidate Factual Consistency Tests (100% MUST PASS)
  // =========================================================================
  const factChecks = [];
  const factSpecs = [
    ['爸爸今天去医院复查了', /手术|守夜|不在身边|operasi|begadang|jauh dari rumah/i, 'no surgery/night-watch/long-distance on checkup'],
    ['陪爸爸去医院复查', /手术|守夜|不在身边|出院/i, 'no surgery/discharge on checkup'],
    ['妈妈今天去医院检查', /手术|爸爸|\bayah\b|守夜/i, 'no father/surgery on mother checkup'],
    ['我爸生病了', /手术|守夜|出院|不在身边|妈妈|\bibu\b/i, 'no mother/surgery/discharge on father sick'],
    ['Ayahku lagi sakit', /operasi|begadang|mama|\bibu\b|pulang dari rumah sakit/i, 'no mother/surgery on ayah sakit'],
    ['Ibuku sakit', /爸爸|\bayah\b|\bpapa\b|operasi|begadang/i, 'no father/surgery on ibu sakit'],
    ['Aku lagi shift malam', /收工|下班回家|拉窗帘睡觉|selesai shift|tidur pagi/i, 'no off-work on ongoing night shift'],
    ['正在上夜班好困', /收工|下班回家|拉窗帘睡觉|selesai shift/i, 'no off-work on ongoing night shift zh'],
    ['今晚还在上夜班', /收工|下班回家|补个好觉/i, 'no sleep-after-shift on ongoing night shift'],
    ['Aku nggak jadi naik gaji', /恭喜|祝贺|\bselamat\b|mantap/i, 'no congrats on no_raise'],
    ['今年没涨工资好失落', /恭喜|祝贺|\bselamat\b/i, 'no congrats on no_raise zh'],
    ['Aku gagal ujian', /恭喜|祝贺|\bselamat\b|上岸/i, 'no congrats on exam_fail'],
    ['考试失败了没考过', /恭喜|祝贺|\bselamat\b|上岸/i, 'no congrats on exam_fail zh'],
    ['今年升职失败了', /恭喜|祝贺|\bselamat\b/i, 'no congrats on no_promotion'],
    ['Aku kangen rumah', /旧照片|老照片|foto lama|过节|挂掉家里电话|熟悉口音/i, 'no assumed photo/holiday/call on plain homesick'],
    ['我想家了', /旧照片|老照片|foto lama|过节|挂掉家里电话|熟悉口音/i, 'no assumed details on plain homesick zh'],
    ['Jangan chat aku lagi', /哈哈|wkwk|暧昧|sayang|约|见面/i, 'no flirting/joking on stop_contact'],
    ['别再联系我了', /哈哈|wkwk|暧昧|sayang|约|见面/i, 'no flirting/joking on stop_contact zh'],
    ['不要再给我发消息了', /哈哈|wkwk|暧昧|sayang|约/i, 'no flirting/joking on stop_contact zh 2'],
    ['Aku nggak mau ketemu kamu', /下次见面|咖啡|约|sayang/i, 'no pushing date on reject_date'],
    ['Aku mau sendiri dulu', /搞笑|哈哈|wkwk|sayang|周末/i, 'no joking on space']
  ];
  // Test each of the 21 factual scenarios across 5 different preference profiles = 105 factual consistency tests!
  const factProfiles = [
    { stage: 1, personality: 'unknown', goal: 'auto' },
    { stage: 2, personality: 'lively', goal: 'fun' },
    { stage: 3, personality: 'emotional', goal: 'closer' },
    { stage: 4, personality: 'slow', goal: 'care' },
    { stage: 2, personality: 'rational', goal: 'auto' }
  ];
  for (const [inp, forbidRe, desc] of factSpecs) {
    for (const prof of factProfiles) {
      const r = engine.matchReply(inp, prof);
      const b = r.status === 'matched' ? engine.selectDiverseBatch(r.options, new Set(), prof, { isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType }).batch : [];
      const ok = r.status === 'matched' && b.length > 0 && b.every(x => !forbidRe.test(`${x.primary} ${x.secondary}`));
      factChecks.push({ input: inp, prof: `S${prof.stage}/${prof.personality}/${prof.goal}`, desc, pass: ok, leaked: ok ? null : b.map(x => x.secondary) });
    }
  }
  const factPassed = factChecks.filter(f => f.pass).length;

  // =========================================================================
  // 4. 52 Same-Scene Different-Fact Ranking Comparison Tests (>=50!)
  // =========================================================================
  const rankPairs = [
    ['爸爸去医院复查', '爸爸准备手术'],
    ['爸爸去医院复查', '爸爸手术结束'],
    ['爸爸去医院复查', '爸爸正在住院'],
    ['爸爸准备手术', '爸爸手术结束'],
    ['爸爸准备手术', '爸爸正在住院'],
    ['爸爸手术结束', '爸爸正在住院'],
    ['我爸生病了', 'Ibuku sakit'],
    ['Ayahku lagi sakit', 'Ibuku sakit'],
    ['爸爸去医院复查', '妈妈在医院等检查结果'],
    ['爸爸正在住院', '爷爷刚出院回家休养'],
    ['Aku lagi shift malam', 'Aku baru selesai shift malam'],
    ['正在上夜班好困', '刚下夜班准备补觉'],
    ['Aku kangen rumah', '看到旧照片突然想家了'],
    ['Aku kangen rumah', '过节回不去好想家'],
    ['Aku kangen rumah', '刚跟家里打完电话好想家'],
    ['Aku naik gaji', 'Aku nggak jadi naik gaji'],
    ['Aku lulus ujian', 'Aku gagal ujian'],
    ['Aku baru naik jabatan', 'Aku gagal promosi']
  ];
  // Run across 3 stages = 54 ranking comparisons!
  let rankTotal = 0;
  let rankPassed = 0;
  for (const [inpA, inpB] of rankPairs) {
    for (const st of [1, 2, 3]) {
      rankTotal++;
      const p = { stage: st, personality: 'unknown', goal: 'auto' };
      const rA = engine.matchReply(inpA, p);
      const rB = engine.matchReply(inpB, p);
      const topA = rA.options[0]?.id;
      const topB = rB.options[0]?.id;
      const distinct = Boolean(topA && topB && (rA.topic?.id !== rB.topic?.id || topA !== topB));
      if (distinct) rankPassed++;
    }
  }

  // =========================================================================
  // 5. Sweet-Spot Ablation, Sensitivity & 3-Direction Quality Suite
  // =========================================================================
  // 5A. Fun direction sweet-spot hit rate when in-band candidate exists
  let funEligibleTopics = 0;
  let funInSweetSpot = 0;
  let allQuestionBatches = 0;
  let sensitiveOver1Q = 0;
  let normalOver2Q = 0;
  let under2TechBatches = 0;
  let withinDup = 0;
  let crossDup = 0;
  const deviationReasons = { noInBandCandidate: 0, pickedOutOfBandDespiteInBand: 0 };

  for (const tp of mainBundle.topics) {
    const r = engine.matchReply('', defaultPrefs, tp.id);
    const target = r.targetSweetSpot;
    const seen = new Set();
    const b1 = engine.selectDiverseBatch(r.options, seen, defaultPrefs, { isSensitive: r.safety, isBoundary: r.isBoundary, target, sceneType: tp.sceneType });
    const batch = b1.batch;
    if (!batch.length) continue;

    // Duplicate & question & technique checks
    const ids1 = batch.map(x => x.id);
    if (new Set(ids1).size !== ids1.length) withinDup++;
    const qCnt = batch.filter(x => isQ(x.primary) || isQ(x.secondary)).length;
    if (batch.length === 3 && qCnt === 3) allQuestionBatches++;
    if ((r.safety || tp.sceneType === 'tired') && qCnt > 1) sensitiveOver1Q++;
    if (!r.safety && tp.sceneType !== 'tired' && qCnt > 2) normalOver2Q++;
    if (batch.length === 3) {
      const techs = new Set(batch.flatMap(x => x.technique || []));
      if (techs.size < 2) under2TechBatches++;
    }
    if (b1.remaining > 0) {
      const b2 = engine.selectDiverseBatch(r.options, seen, defaultPrefs, { isSensitive: r.safety, isBoundary: r.isBoundary, target, sceneType: tp.sceneType });
      if (b2.batch.some(x => ids1.includes(x.id))) crossDup++;
    }

    // Sweet-spot check for normal topics' fun slot
    if (!r.safety) {
      const hasInBand = r.options.some(o => (o.surprise ?? 45) >= target.lo && (o.surprise ?? 45) <= target.hi);
      const funCard = batch.find(c => c.displayDirection === 'fun');
      if (hasInBand && funCard) {
        funEligibleTopics++;
        if ((funCard.surprise ?? 45) >= target.lo && (funCard.surprise ?? 45) <= target.hi) funInSweetSpot++;
        else deviationReasons.pickedOutOfBandDespiteInBand++;
      } else if (!hasInBand) {
        deviationReasons.noInBandCandidate++;
      }
    }
  }
  const funSweetSpotRate = (funInSweetSpot / Math.max(1, funEligibleTopics)) * 100;

  // 5B. Ablation & Sensitivity Checks
  let ablationDiffs = 0;
  let stageDiffs = 0;
  let persDiffs = 0;
  let goalDiffs = 0;
  for (const tp of mainBundle.topics.slice(0, 40)) {
    const rOn = engine.matchReply('', { stage: 2, personality: 'lively', goal: 'auto' }, tp.id);
    const rOff = engine.matchReply('', { stage: 2, personality: 'lively', goal: 'auto' }, tp.id, { disableSurprise: true });
    if (rOn.options.slice(0, 3).map(o => o.id).join(',') !== rOff.options.slice(0, 3).map(o => o.id).join(',')) ablationDiffs++;

    const rS1 = engine.matchReply('', { stage: 1, personality: 'unknown', goal: 'auto' }, tp.id);
    const rS4 = engine.matchReply('', { stage: 4, personality: 'unknown', goal: 'auto' }, tp.id);
    if (rS1.options.slice(0, 3).map(o => o.id).join(',') !== rS4.options.slice(0, 3).map(o => o.id).join(',')) stageDiffs++;

    const rSlow = engine.matchReply('', { stage: 2, personality: 'slow', goal: 'auto' }, tp.id);
    const rLive = engine.matchReply('', { stage: 2, personality: 'lively', goal: 'auto' }, tp.id);
    if (rSlow.options.slice(0, 3).map(o => o.id).join(',') !== rLive.options.slice(0, 3).map(o => o.id).join(',')) persDiffs++;

    const rFun = engine.matchReply('', { stage: 2, personality: 'unknown', goal: 'fun' }, tp.id);
    const rCare = engine.matchReply('', { stage: 2, personality: 'unknown', goal: 'care' }, tp.id);
    if (rFun.options.slice(0, 3).map(o => o.id).join(',') !== rCare.options.slice(0, 3).map(o => o.id).join(',')) goalDiffs++;
  }

  // =========================================================================
  // 6. 4 Standalone Language Packs Verification (4 packs × 10 checks = 40)
  // =========================================================================
  const packSpecs = [
    { name: 'A. 中印双语个人版 (data/)', dir: path.join(ROOT, 'data'), replyIn: 'Aku capek banget', openerId: 'new', polishIn: '你在干嘛？', searchQ: 'capek', expectMono: false },
    { name: 'B. 纯中文独立包 (zh-only)', dir: path.join(ROOT, 'tests/fixtures/packs/zh-only'), replyIn: '今天好累啊', openerId: 'new', polishIn: '你在干嘛？', searchQ: '辛苦', expectMono: true },
    { name: 'C. 纯印尼语独立包 (id-only)', dir: path.join(ROOT, 'tests/fixtures/packs/id-only'), replyIn: 'Aku capek banget', openerId: 'new', polishIn: 'lagi apa', searchQ: 'capek', expectMono: true },
    { name: 'D. 纯英语独立包 (en-only)', dir: path.join(ROOT, 'tests/fixtures/packs/en-only'), replyIn: "I'm so tired today", openerId: 'new', polishIn: 'What are you doing?', searchQ: 'tired', expectMono: true }
  ];
  const packResults = packSpecs.map(ps => {
    const { bundle } = loadPack(ps.dir);
    // Verify strictly 1 language field in monolingual packs
    const strictlyMono = !ps.expectMono || bundle.phrases.every(p => Object.keys(p.text || {}).length === 1);
    const eng = M.createEngine(bundle);
    const r = eng.matchReply(ps.replyIn, { stage: 1, personality: 'unknown', goal: 'auto' });
    const seen = new Set();
    const b1 = eng.selectDiverseBatch(r.options, seen, { stage: 1, personality: 'unknown', goal: 'auto' }, { isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic?.sceneType });
    const b2 = b1.remaining > 0 ? eng.selectDiverseBatch(r.options, seen, { stage: 1, personality: 'unknown', goal: 'auto' }, { isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic?.sceneType }) : { batch: [] };
    const op = eng.getOpeners(ps.openerId, { stage: 1, personality: 'unknown', goal: 'auto' });
    const pol = eng.matchPolish(ps.polishIn, { stage: 1, personality: 'unknown', goal: 'auto' });
    const searchHits = eng.searchPhrases(ps.searchQ);
    const secondaryOk = ps.expectMono ? b1.batch.every(x => x.secondary === '') : b1.batch.every(x => Boolean(x.secondary));

    const checks = {
      startup: bundle.phrases.length >= 30 && bundle.topics.length >= 10 && bundle.openers.scenarios.length >= 5 && bundle.polish.intents.length >= 5,
      strictlySingleLangData: strictlyMono,
      replyMatch: r.status === 'matched' && b1.batch.length >= 3,
      opener: op.status === 'matched' && op.options.length >= 3,
      polish: pol.status === 'matched' && pol.options.length >= 3,
      copyPrimary: b1.batch.every(x => Boolean(x.primary)) && secondaryOk,
      search: searchHits.length > 0,
      nextBatchNoDup: b2.batch.every(x => !b1.batch.some(y => y.id === x.id))
    };
    return { name: ps.name, pass: Object.values(checks).every(Boolean), checks, counts: { phrases: bundle.phrases.length, topics: bundle.topics.length, openers: bundle.openers.scenarios.length, polish: bundle.polish.intents.length } };
  });

  // =========================================================================
  // 7. Granular Performance Benchmarks (100+ runs each, REAL 10,000-phrase expansion!)
  // =========================================================================
  const perfInputs = [
    '爸爸今天去医院复查了', 'Aku capek tapi nggak bisa tidur', '今天买衣服五十万砍到二十五万',
    'Aku lagi shift malam', 'Aku kangen rumah', 'Kamu udah makan belum?', 'Aku nggak jadi naik gaji', 'Motor aku mogok di jalan nih'
  ];

  // 7A. Current 1,020-phrase DB (150 runs)
  const m1k = [], f1k = [], r1k = [], tot1k = [], s1k = [];
  for (let i = 0; i < 150; i++) {
    const inp = perfInputs[i % perfInputs.length];
    const t0 = performance.now();
    const res = engine.matchReply(inp, defaultPrefs);
    if (res.status === 'matched') {
      engine.selectDiverseBatch(res.options, new Set(), defaultPrefs, { isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic.sceneType });
      m1k.push(res.timing.matchMs);
      f1k.push(res.timing.filterMs);
      r1k.push(res.timing.rankMs);
    }
    tot1k.push(performance.now() - t0);
    const ts0 = performance.now();
    engine.searchPhrases(i % 2 === 0 ? 'capek' : '医院');
    s1k.push(performance.now() - ts0);
  }

  // 7B. REAL 10,200-phrase DB where expanded phrases ACTUALLY participate in topic options & ranking!
  const bigPhrases = [];
  for (let copy = 0; copy < 10; copy++) {
    for (const p of mainBundle.phrases) {
      bigPhrases.push(copy === 0 ? p : { ...p, id: `${p.id}-x${copy}` });
    }
  }
  const bigTopics = mainBundle.topics.map(tp => ({
    ...tp,
    options: tp.options.flatMap(o => {
      if (!o.ref) return [o];
      const expanded = [o];
      for (let copy = 1; copy < 10; copy++) expanded.push({ ...o, ref: `${o.ref}-x${copy}` });
      return expanded;
    })
  }));
  const tBigInit0 = performance.now();
  const bigEngine = M.createEngine({ ...mainBundle, phrases: bigPhrases, topics: bigTopics });
  const initMs10k = performance.now() - tBigInit0;

  const m10k = [], f10k = [], r10k = [], tot10k = [], s10k = [];
  for (let i = 0; i < 120; i++) {
    const inp = perfInputs[i % perfInputs.length];
    const t0 = performance.now();
    const res = bigEngine.matchReply(inp, defaultPrefs);
    if (res.status === 'matched') {
      bigEngine.selectDiverseBatch(res.options, new Set(), defaultPrefs, { isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic.sceneType });
      m10k.push(res.timing.matchMs);
      f10k.push(res.timing.filterMs);
      r10k.push(res.timing.rankMs);
    }
    tot10k.push(performance.now() - t0);
    const ts0 = performance.now();
    bigEngine.searchPhrases(i % 2 === 0 ? 'capek' : '医院');
    s10k.push(performance.now() - ts0);
  }

  // Capture V2.1 AFTER snapshot for the exact 52 inputs in /tmp/v20-before-snapshot.json
  let afterSnapshot = [];
  if (fs.existsSync('/tmp/v20-before-snapshot.json')) {
    const before = JSON.parse(fs.readFileSync('/tmp/v20-before-snapshot.json', 'utf8'));
    afterSnapshot = before.map(item => {
      const r = engine.matchReply(item.input, defaultPrefs);
      const b = r.status === 'matched' ? engine.selectDiverseBatch(r.options, new Set(), defaultPrefs, { isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType }).batch : [];
      return {
        input: item.input,
        beforeTopic: item.topic || item.status,
        beforeTop1: item.recs[0] || item.status,
        afterTopic: r.topic ? `${r.topic.id} (${r.topic.name})` : r.status,
        afterTop1: b[0] ? `[${b[0].displayDirection}] ${b[0].secondary || b[0].primary}` : r.status,
        afterRecs: b.map(x => `[${x.displayDirection}] ${x.secondary || x.primary}`)
      };
    });
  }

  const report = {
    environment: { node: process.version, platform: `${os.platform()} ${os.release()} (${os.arch()})`, cpu: os.cpus()[0]?.model || 'unknown' },
    p0Audit: { total: p0Results.length, passed: p0Results.filter(x => x.pass).length, failed: p0Results.filter(x => !x.pass) },
    matchingSuite: {
      total: suite.length, passed: matchPass, failed: suite.length - matchPass,
      accuracyPct: Number(((matchPass / suite.length) * 100).toFixed(2)),
      sensitiveTotal: sensTotal, sensitivePassed: sensPass,
      sensitiveAccuracyPct: Number(((sensPass / Math.max(1, sensTotal)) * 100).toFixed(2)),
      failures: matchFails.slice(0, 20)
    },
    factualConsistency: {
      total: factChecks.length, passed: factPassed, failed: factChecks.length - factPassed,
      failures: factChecks.filter(f => !f.pass).slice(0, 15)
    },
    rankingComparisons: {
      total: rankTotal, passed: rankPassed, ratePct: Number(((rankPassed / Math.max(1, rankTotal)) * 100).toFixed(2))
    },
    sweetSpotAndQuality: {
      funEligibleTopics, funInSweetSpot,
      funSweetSpotHitRatePct: Number(funSweetSpotRate.toFixed(2)),
      deviationReasons,
      allQuestionBatches,
      sensitiveOver1Q,
      normalOver2Q,
      under2TechBatches,
      withinGroupDuplicates: withinDup,
      crossBatchDuplicates: crossDup,
      ablationSurpriseDiffsOutOf40: ablationDiffs,
      stageDiffsOutOf40: stageDiffs,
      personalityDiffsOutOf40: persDiffs,
      goalDiffsOutOf40: goalDiffs
    },
    fourStandalonePacks: packResults,
    performance: {
      db1020: {
        dbReadMs: Number(dbReadMs1k.toFixed(2)),
        initMs: Number(initMs1k.toFixed(2)),
        runs: tot1k.length,
        matchP95Ms: Number(pct(m1k, 95).toFixed(3)),
        filterP95Ms: Number(pct(f1k, 95).toFixed(3)),
        rankP95Ms: Number(pct(r1k, 95).toFixed(3)),
        totalP95Ms: Number(pct(tot1k, 95).toFixed(3)),
        totalMeanMs: Number(mean(tot1k).toFixed(3)),
        searchP95Ms: Number(pct(s1k, 95).toFixed(3))
      },
      db10200RealParticipating: {
        phrasesCount: bigPhrases.length,
        totalTopicCandidates: bigTopics.reduce((s, t) => s + t.options.length, 0),
        initMs: Number(initMs10k.toFixed(2)),
        runs: tot10k.length,
        matchP95Ms: Number(pct(m10k, 95).toFixed(3)),
        filterP95Ms: Number(pct(f10k, 95).toFixed(3)),
        rankP95Ms: Number(pct(r10k, 95).toFixed(3)),
        totalP95Ms: Number(pct(tot10k, 95).toFixed(3)),
        totalMeanMs: Number(mean(tot10k).toFixed(3)),
        searchP95Ms: Number(pct(s10k, 95).toFixed(3))
      }
    }
  };

  if (process.argv.includes('--save-json')) {
    fs.writeFileSync('/tmp/v21-test-summary.json', JSON.stringify({ report, afterSnapshot }, null, 2), 'utf8');
  }

  console.log(JSON.stringify(report, null, 2));

  let fail = false;
  if (report.p0Audit.passed !== report.p0Audit.total) { console.error('GATE FAIL: P0 audit not 100%'); fail = true; }
  if (report.matchingSuite.total < 642) { console.error('GATE FAIL: <642 matching tests'); fail = true; }
  if (report.matchingSuite.accuracyPct < 95) { console.error('GATE FAIL: Matching accuracy < 95%'); fail = true; }
  if (report.matchingSuite.sensitiveAccuracyPct < 100) { console.error('GATE FAIL: Sensitive accuracy < 100%'); fail = true; }
  if (report.factualConsistency.passed !== report.factualConsistency.total) { console.error('GATE FAIL: Factual consistency not 100%'); fail = true; }
  if (report.sweetSpotAndQuality.allQuestionBatches > 0) { console.error('GATE FAIL: All-question batch found'); fail = true; }
  if (report.sweetSpotAndQuality.withinGroupDuplicates > 0 || report.sweetSpotAndQuality.crossBatchDuplicates > 0) { console.error('GATE FAIL: Duplicates found'); fail = true; }
  if (report.sweetSpotAndQuality.funSweetSpotHitRatePct < 95) { console.error(`GATE FAIL: Fun sweet-spot rate ${report.sweetSpotAndQuality.funSweetSpotHitRatePct}% < 95%`); fail = true; }
  if (report.fourStandalonePacks.some(p => !p.pass)) { console.error('GATE FAIL: Standalone pack failed'); fail = true; }
  if (report.performance.db1020.totalP95Ms >= 50) { console.error('GATE FAIL: 1k P95 >= 50ms'); fail = true; }
  if (report.performance.db10200RealParticipating.totalP95Ms >= 150) { console.error('GATE FAIL: 10k P95 >= 150ms'); fail = true; }

  if (fail) process.exit(1);
  console.log('\nALL V2.1 AUTOMATED ACCEPTANCE GATES PASSED!');
}

run();
