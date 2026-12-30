#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const M = require('../js/matcher.js');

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

function percentile(arr, p) {
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function runAllTests() {
  const mainBundle = loadPack(path.join(ROOT, 'data'));
  const engine = M.createEngine(mainBundle);
  const defaultPrefs = { stage: 2, personality: 'unknown', goal: 'auto' };

  // =========================================================================
  // 1. Known P0 Bug Regression Suite (16/16 MUST PASS 100%)
  // =========================================================================
  const p0Cases = [
    { input: 'Aku kangen rumah', expect: 'homesick' },
    { input: 'Aku kangen kamu', expect: 'missyou' },
    { input: 'Aku nggak bisa tidur', expect: 'insomnia' },
    { input: 'Aku gak bisa tidur', expect: 'insomnia' },
    { input: 'Aku tidak bisa tidur', expect: 'insomnia' },
    { input: 'Aku capek tapi nggak bisa tidur', expect: 'tired_insomnia' },
    { input: 'Aku naik gaji', expect: 'salary_raise' },
    { input: 'Aku lagi makan', expect: 'currently_eating' },
    { input: 'Aku udah makan', expect: 'ate' },
    { input: 'Kamu udah makan belum?', expect: 'ask_you_eat' },
    { input: 'Aku nggak capek', forbid: 'tired' },
    { input: 'Aku nggak kangen kamu', forbid: 'missyou' },
    { input: '我想家了', expect: 'homesick' },
    { input: '我没生气', forbid: 'angry' },
    { input: '我不太累', forbid: 'tired' },
    { input: '今天买衣服五十万砍到二十五万', expect: 'bargain_success' }
  ];

  const p0Results = [];
  for (const tc of p0Cases) {
    const res = engine.matchReply(tc.input, defaultPrefs);
    const actual = res.status === 'matched' ? res.topic.id : res.status;
    const pass = tc.expect ? actual === tc.expect : actual !== tc.forbid;
    p0Results.push({ ...tc, actual, pass });
  }
  const p0Passed = p0Results.filter(r => r.pass).length;

  // =========================================================================
  // 2. Homepage Quick Samples (100% MUST PASS)
  // =========================================================================
  const sampleResults = [];
  for (const s of (mainBundle.settings.samples?.reply || [])) {
    const res = engine.matchReply(s, defaultPrefs);
    sampleResults.push({ mode: 'reply', input: s, status: res.status, topic: res.topic?.id || null, pass: res.status === 'matched' && res.options.length > 0 });
  }
  for (const s of (mainBundle.settings.samples?.polish || [])) {
    const res = engine.matchPolish(s, defaultPrefs);
    sampleResults.push({ mode: 'polish', input: s, status: res.status, intent: res.intent?.id || null, pass: res.status === 'matched' && res.options.length > 0 });
  }

  // =========================================================================
  // 3. 320+ Automated Matching Test Suite
  //    Includes Chinese + Indonesian, unseen paraphrases, >=70 negation/ambiguous/compound,
  //    and 100% sensitive scenario coverage
  // =========================================================================
  const suite = [];
  const addCase = (category, input, opts) => suite.push({ category, input, ...opts });

  // --- 3A. Sensitive scenarios (must pass 100% + zero fun/teasing!) ---
  const sensitiveCases = [
    ['Aku pengen sendiri dulu', 'space'],
    ['Lagi pengen sendiri dulu ya', 'space'],
    ['Jangan ganggu dulu plis', 'space'],
    ['Aku lagi nggak mau ngobrol sekarang', 'space'],
    ['我想一个人静一静', 'space'],
    ['我现在不想聊天，先别找我', 'space'],
    ['让我独处一会儿吧', 'space'],
    ['Maaf ya aku belum mau ketemu', 'boundary'],
    ['Kayaknya aku nggak nyaman bahas itu', 'boundary'],
    ['Aku udah punya pacar', 'boundary'],
    ['不好意思我现在不太方便见面', 'boundary'],
    ['这个问题我不太想说', 'boundary'],
    ['Aku lagi sedih banget hari ini', 'sad'],
    ['Rasanya pengen nangis deh', 'sad'],
    ['Hati aku lagi galau banget', 'sad'],
    ['今天心里特别难过', 'sad'],
    ['好委屈啊想哭', 'sad'],
    ['Badan aku nggak enak banget', 'sick'],
    ['Aku lagi demam sama pusing', 'sick'],
    ['Kayaknya aku masuk angin deh', 'sick'],
    ['今天发烧头疼不舒服', 'sick'],
    ['感冒嗓子好痛', 'sick'],
    ['Ibu aku lagi sakit di rumah sakit', 'family_sick'],
    ['Ayah aku tadi kontrol ke dokter', 'family_sick'],
    ['Mama lagi demam tinggi', 'family_sick'],
    ['爸爸今天生病住院了', 'family_sick'],
    ['妈妈身体不舒服要陪她去医院复查', 'family_sick'],
    ['外婆住院了家里人都在忙', 'family_sick'],
    ['Aku marah banget sama dia', 'angry'],
    ['Beneran kesal banget hari ini', 'angry'],
    ['我真的生气了', 'angry'],
    ['今天气死我了火大', 'angry'],
    ['Aku mau sholat dulu ya', 'prayer_fasting'],
    ['Bentar ya aku mau buka puasa', 'prayer_fasting'],
    ['我先去做礼拜了', 'prayer_fasting'],
    ['Lagi nyetir nih bentar ya', 'otw'],
    ['我在开车呢等会回你', 'otw']
  ];
  for (const [inp, exp] of sensitiveCases) {
    addCase('sensitive', inp, { expect: exp, sensitive: true });
  }

  // --- 3B. Negation, Ambiguous, and Compound Sentences (72 cases >= 60!) ---
  const negationCases = [
    ['Aku nggak capek', 'tired'],
    ['Aku ga capek kok', 'tired'],
    ['Aku tidak capek sama sekali', 'tired'],
    ['Nggak terlalu capek hari ini', 'tired'],
    ['Aku nggak kangen kamu', 'missyou'],
    ['Ga kangen kok', 'missyou'],
    ['Aku nggak sedih', 'sad'],
    ['Aku tidak marah kok', 'angry'],
    ['Aku nggak kesal', 'annoyed'],
    ['Aku nggak lapar', 'hungry'],
    ['Aku ga laper nih', 'hungry'],
    ['Aku nggak ngantuk', 'sleepy'],
    ['Belum ngantuk nih', 'sleepy'],
    ['Aku nggak bosan', 'bored'],
    ['Ga gabut kok', 'bored'],
    ['Aku nggak sibuk sekarang', 'busy'],
    ['Tidak sibuk kok hari ini', 'busy'],
    ['Aku nggak dingin', 'cold_weather'],
    ['Nggak panas kok di sini', 'hot_weather'],
    ['我没生气', 'angry'],
    ['我没有生气呀', 'angry'],
    ['我不太累', 'tired'],
    ['其实不算累', 'tired'],
    ['一点也不累', 'tired'],
    ['我不困呢', 'sleepy'],
    ['现在不饿', 'hungry'],
    ['我没难过', 'sad'],
    ['不无聊呀', 'bored'],
    ['今天不忙', 'busy'],
    ['并不想你', 'missyou'],
    ['没生病别担心', 'sick'],
    ['今天不冷', 'cold_weather'],
    ['不怎么热', 'hot_weather'],
    ['没加班早回来了', 'overtime'],
    ['我不烦了', 'annoyed']
  ];
  for (const [inp, forbid] of negationCases) {
    addCase('negation', inp, { forbid });
  }

  const ambiguousCases = [
    'iya', 'Iyaaa', 'udah', 'udh', 'sudah', 'belum', 'blm',
    'ok', 'oke', 'siap', 'gatau', 'nggak tahu',
    '嗯', '嗯嗯', '哦', '哦哦', '是啊', '不知道'
  ];
  for (const inp of ambiguousCases) {
    addCase('ambiguous', inp, { expectStatus: 'ambiguous' });
  }

  const compoundCases = [
    ['Aku capek tapi nggak bisa tidur', 'tired_insomnia'],
    ['Badan capek banget tapi mata susah tidur', 'tired_insomnia'],
    ['Lelah bgt tp gabisa tidur nih', 'tired_insomnia'],
    ['今天好累但是睡不着', 'tired_insomnia'],
    ['又累又失眠怎么办', 'tired_insomnia'],
    ['明明很累却翻来覆去睡不着', 'tired_insomnia'],
    ['Hujan deras banget pas aku lagi di jalan', 'rain_commute'],
    ['Lagi otw pulang eh malah hujan', 'rain_commute'],
    ['下大雨我还堵在路上', 'rain_commute'],
    ['骑车在路上结果下雨了', 'rain_commute'],
    ['Ibu sakit dan aku juga lagi pusing', 'family_sick'],
    ['妈妈住院了我今天也累坏了', 'family_sick'],
    ['Wkwk aku capek banget hari ini', 'tired'],
    ['Haha padahal aku pengen sendiri dulu', 'space'],
    ['Haha tapi aku lagi sedih sebenarnya', 'sad'],
    ['Iya sih tapi aku lagi sibuk banget', 'busy'],
    ['嗯不过我现在还在加班', 'overtime'],
    ['哈哈可是我肚子好饿啊', 'hungry'],
    ['今天买衣服五十万砍到二十五万太爽了', 'bargain_success']
  ];
  for (const [inp, exp] of compoundCases) {
    addCase('compound', inp, { expect: exp });
  }

  // --- 3C. Core & Split Scenarios + Unseen Paraphrases (Chinese + Indonesian, 200+ cases!) ---
  const standardCases = [
    // Homesick vs Miss you
    ['Aku kangen rumah banget', 'homesick'],
    ['Tiba-tiba rindu rumah nih', 'homesick'],
    ['Pengen pulang kampung ketemu keluarga', 'homesick'],
    ['突然好想家啊', 'homesick'],
    ['我想家了想吃家里做的菜', 'homesick'],
    ['Aku kangen kamu nih', 'missyou'],
    ['Kangen sama kamu bgt', 'missyou'],
    ['Rindu kamu hari ini', 'missyou'],
    ['突然好想你呀', 'missyou'],
    ['想你啦在干嘛呢', 'missyou'],
    ['Kamu kangen aku nggak?', 'askmiss'],
    ['Kangen gak sama aku?', 'askmiss'],
    ['你有没有想我呀', 'askmiss'],
    ['想不想我老实说', 'askmiss'],

    // Eating / Statement vs Question
    ['Aku lagi makan bakso nih', 'currently_eating'],
    ['Sedang makan siang bareng temen', 'currently_eating'],
    ['我正在吃饭呢等会聊', 'currently_eating'],
    ['在吃晚饭呢好香', 'currently_eating'],
    ['Aku udah makan tadi', 'ate'],
    ['Baru selesai makan nasi goreng', 'ate'],
    ['刚吃过饭啦', 'ate'],
    ['我已经吃了', 'ate'],
    ['Kamu udah makan belum?', 'ask_you_eat'],
    ['Km udh mkn blm?', 'ask_you_eat'],
    ['Udah makan belum hari ini?', 'ask_you_eat'],
    ['你吃了吗？', 'ask_you_eat'],
    ['今天吃饭了没', 'ask_you_eat'],
    ['Aku lapar banget nih', 'hungry'],
    ['Laper bgt belum makan dari pagi', 'hungry'],
    ['肚子好饿啊还没吃', 'hungry'],
    ['饿死我了', 'hungry'],
    ['Kenyang banget habis makan', 'full_eating'],
    ['吃太饱了撑死了', 'full_eating'],

    // Split Achievements & Work/Money
    ['今天买衣服五十万砍到二十五万', 'bargain_success'],
    ['逛市场从300块砍到了150', 'bargain_success'],
    ['Tadi tawar harga jaket jadi setengahnya!', 'bargain_success'],
    ['Dapet murah banget diskon 50% tadi', 'bargain_success'],
    ['Aku naik gaji bulan ini!', 'salary_raise'],
    ['Gaji aku akhirnya naik juga', 'salary_raise'],
    ['这个月终于涨工资了', 'salary_raise'],
    ['老板给我加薪啦', 'salary_raise'],
    ['Aku baru naik jabatan!', 'promotion'],
    ['Akhirnya dapet promosi jabatan', 'promotion'],
    ['我升职了开心', 'promotion'],
    ['公司宣布我升官当主管了', 'promotion'],
    ['Aku lulus ujian tadi!', 'exam_pass'],
    ['Alhamdulillah lolos tes juga akhirnya', 'exam_pass'],
    ['考试通过啦终于上岸', 'exam_pass'],
    ['驾照考过了好激动', 'exam_pass'],
    ['Tadi aku dipuji bos di rapat', 'got_praised'],
    ['Dapet pujian dari klien hari ini', 'got_praised'],
    ['今天开会被老板夸了', 'got_praised'],
    ['获得表扬了真开心', 'got_praised'],
    ['Akhirnya gajian hari ini!', 'payday'],
    ['Udah gajian nih hore', 'payday'],
    ['今天发工资啦', 'payday'],
    ['工资到了终于回血', 'payday'],
    ['Proyek besar aku akhirnya kelar!', 'task_done'],
    ['Tugas minggu ini udah selesai semua', 'task_done'],
    ['这个大项目终于搞定上线了', 'task_done'],
    ['任务全部完成啦', 'task_done'],
    ['Aku menang lomba hari ini!', 'won_contest'],
    ['Tim aku jadi juara satu!', 'won_contest'],
    ['我们比赛赢了拿奖啦', 'won_contest'],
    ['参加比赛得了第一名', 'won_contest'],

    // Sleep / Tired / Insomnia / Woke
    ['Aku capek banget hari ini', 'tired'],
    ['Cape bgt rasanya mau tumbang', 'tired'],
    ['Hari ini beneran lelah banget', 'tired'],
    ['今天好累啊累趴了', 'tired'],
    ['累死我了不想动', 'tired'],
    ['Kamu capek nggak hari ini?', 'ask_you_tired'],
    ['今天上班累不累呀', 'ask_you_tired'],
    ['Aku ngantuk banget nih', 'sleepy'],
    ['Mata udah berat banget', 'sleepy'],
    ['我现在很困眼皮打架', 'sleepy'],
    ['Aku mau tidur dulu ya', 'bedtime'],
    ['Bobo dulu ya udah malam', 'bedtime'],
    ['我要去睡了晚安', 'bedtime'],
    ['我先睡啦明天聊', 'bedtime'],
    ['Aku nggak bisa tidur nih', 'insomnia'],
    ['Susah tidur padahal udah jam dua', 'insomnia'],
    ['Insomnia lagi malam ini', 'insomnia'],
    ['我睡不着失眠了', 'insomnia'],
    ['Baru bangun tidur nih', 'woke'],
    ['刚睡醒迷迷糊糊的', 'woke'],
    ['Aduh aku bangun kesiangan!', 'overslept'],
    ['闹钟没响睡过头迟到了', 'overslept'],

    // Work / Overtime / Busy / Commute / Home / Weather
    ['Lagi sibuk banget nih banyak kerjaan', 'busy'],
    ['正在开会很忙等下回', 'busy'],
    ['Masih lembur di kantor jam segini', 'overtime'],
    ['今天还在加班没下班', 'overtime'],
    ['Baru pulang kerja akhirnya', 'offwork'],
    ['刚下班终于解放了', 'offwork'],
    ['Udah sampai rumah nih', 'home'],
    ['刚到家安全到家啦', 'home'],
    ['Kamu lagi di mana sekarang?', 'ask_you_where'],
    ['你到家了吗？', 'ask_you_where'],
    ['Lagi di jalan nih macet banget', 'otw'],
    ['堵在路上了动都不动', 'otw'],
    ['Di sini lagi hujan deras banget', 'rain'],
    ['外面下好大的雨啊', 'rain'],
    ['Panas banget hari ini gerah pol', 'hot_weather'],
    ['今天热死了好闷热', 'hot_weather'],
    ['AC kantor dingin banget bikin menggigil', 'cold_weather'],
    ['屋里空调太冷了冻死', 'cold_weather'],
    ['Mati lampu nih sinyal langsung hilang', 'power_signal'],
    ['突然停电断网了', 'power_signal'],

    // Daily Indonesian & Chinese Lifestyle
    ['Lagi nunggu GoFood belum nyampe', 'delivery_ojol'],
    ['点了外卖等了好久还没到', 'delivery_ojol'],
    ['Tanggal tua nih dompet udah tipis', 'broke_month_end'],
    ['月底吃土了还没发工资', 'broke_month_end'],
    ['Mandi dulu ya bentar', 'shower_brb'],
    ['我先去洗个澡', 'shower_brb'],
    ['Mager banget pengen rebahan seharian', 'lazy_mager'],
    ['今天懒得动只想躺平', 'lazy_mager'],
    ['Terserah kamu aja deh aku bingung', 'indecisive'],
    ['随便你选吧我好纠结', 'indecisive'],
    ['Masa sih? Nggak percaya ah', 'disbelief'],
    ['真的假的我才不信呢', 'disbelief'],
    ['Maaf banget ya baru balas tadi rapat', 'late_reply_sorry'],
    ['不好意思刚看到消息回晚了', 'late_reply_sorry'],
    ['Makasih banyak ya udah bantuin aku', 'thanks'],
    ['谢谢你呀太感谢了', 'thanks'],
    ['Bahasa Indonesia kamu bagus banget loh', 'compliment_you'],
    ['你真幽默跟你聊天很开心', 'compliment_you'],
    ['Selamat pagi! Semangat hari ini', 'morning'],
    ['早安呀早上好', 'morning'],
    ['Lagi apa nih kamu?', 'doing'],
    ['你在干嘛呢在忙啥', 'doing'],
    ['Gabut banget nggak ada kerjaan', 'bored'],
    ['好无聊啊没事干', 'bored'],
    ['Wkwkwk ngakak banget sih', 'laugh'],
    ['哈哈哈笑死我了', 'laugh'],
    ['Gapapa kok santai aja', 'fine'],
    ['没事没关系啦', 'fine'],
    ['Sebel banget sama bos hari ini', 'work_rant'],
    ['同事又把锅甩给我气死了', 'work_rant'],

    // Relationship / Emotional / Social / New V2 Topics
    ['Kenapa kamu masih jomblo sih?', 'why_single'],
    ['你条件这么好怎么还单身呀', 'why_single'],
    ['Kenapa kamu suka ngobrol sama aku?', 'why_like_me'],
    ['你到底喜欢我哪里呀', 'why_like_me'],
    ['Oh jadi kamu juga chat orang lain kayak gini ya?', 'jealous'],
    ['你对别的女生也这么说话吗我吃醋了', 'jealous'],
    ['Aku baru kirim foto selfie nih, bagus nggak?', 'selfie_share'],
    ['刚拍了张自拍发给你好看吗', 'selfie_share'],
    ['Lihat deh makanan yang aku foto tadi', 'food_photo'],
    ['给你看我刚拍的美食照片', 'food_photo'],
    ['Hari ini aku masak sendiri lho!', 'cooking_self'],
    ['今天自己下厨做饭了', 'cooking_self'],
    ['Hari ini aku nggak ngapa-ngapain sama sekali', 'did_nothing'],
    ['今天在家什么都没干躺了一天', 'did_nothing'],
    ['Habis nge-gym capek tapi puas', 'gym_workout'],
    ['刚去健身房运动完出了一身汗', 'gym_workout'],
    ['Lagi ngopi santai di kafe nih', 'coffee_time'],
    ['正在咖啡馆喝冰美式呢', 'coffee_time'],
    ['Lihat kucing aku lucu banget hari ini', 'pet_share'],
    ['我家小猫今天特别黏人', 'pet_share'],
    ['Lagi nonton film seru banget', 'music_movie'],
    ['最近在追一部超好看的剧', 'music_movie'],
    ['Bulan depan aku ada rencana liburan ke Bali', 'travel_plan'],
    ['打算下个月去海边旅游', 'travel_plan'],
    ['Baru potong rambut nih cocok nggak?', 'haircut_style'],
    ['刚剪了新发型怎么样', 'haircut_style'],
    ['Tadi malam aku mimpi buruk', 'bad_dream'],
    ['昨晚做了个噩梦吓醒了', 'bad_dream'],
    ['Tadi malam aku mimpiin kamu lho', 'good_dream'],
    ['昨晚居然梦到你了', 'good_dream'],
    ['Akhirnya hari Jumat juga!', 'friday_vibes'],
    ['终于周五了太爽了', 'friday_vibes'],
    ['Hari Senin lagi males banget', 'monday_blues'],
    ['周一综合症不想上班', 'monday_blues'],
    ['Hari ini aku ulang tahun!', 'birthday_wish'],
    ['今天是我生日哦', 'birthday_wish'],
    ['Aku mau kirim voice note aja ya', 'voice_note'],
    ['我给你发了条语音', 'voice_note'],
    ['Tadi ada missed call dari kamu ya?', 'missed_call'],
    ['刚才没接到你的电话', 'missed_call'],
    ['Boleh teleponan sebentar nggak?', 'phone_call_invite'],
    ['方便打个语音电话吗', 'phone_call_invite'],
    ['Barang aku hilang kesel banget', 'lost_something'],
    ['我耳机弄丢了找不到了', 'lost_something'],
    ['Besok presentasi aku deg-degan banget', 'scared_nervous'],
    ['明天面试我好紧张啊', 'scared_nervous'],
    ['Malam ini rasanya sepi banget', 'lonely_night'],
    ['今晚一个人觉得好孤单', 'lonely_night'],
    ['Malam ini aku shift malam nih', 'night_shift_work'],
    ['今晚要上夜班通宵', 'night_shift_work'],
    ['Maaf ya kemarin aku salah ngomong', 'apology_received'],
    ['对不起昨天是我不对我道歉', 'apology_received'],
    ['Tadi aku habis belanja banyak banget', 'shopping_spree'],
    ['今天逛街买了一大堆东西', 'shopping_spree'],
    ['Aku dapat tawaran kerja baru!', 'new_job_offer'],
    ['拿到新公司的offer了', 'new_job_offer'],
    ['Baterai HP aku tinggal 5 persen', 'phone_low_battery'],
    ['手机快没电了只剩百分之三', 'phone_low_battery'],
    ['Impian aku pengen punya kafe kecil sendiri', 'share_dream'],
    ['我一直有个梦想以后想开家小店', 'share_dream'],
    ['Hari ini aku senang banget!', 'good_news_general'],
    ['今天发生了一件超开心的事', 'good_news_general'],
    ['Maaf ya akhir pekan ini aku nggak bisa ketemu', 'reject_date'],
    ['不好意思这周末没空改天再约吧', 'reject_date'],
    ['Seru banget ketemu kamu tadi', 'after_first_date'],
    ['今天第一次见面聊得好开心', 'after_first_date'],
    ['Gombal mulu deh kamu 😂', 'teasing_you'],
    ['你就会贫嘴油嘴滑舌的', 'teasing_you'],
    ['Menurut kamu kita ini apa sih?', 'testing_feelings'],
    ['你觉得咱们现在算什么关系呀', 'testing_feelings'],
    ['Lagi nggak fokus banget hari ini', 'cant_focus'],
    ['今天完全集中不了注意力', 'cant_focus'],
    ['Belakangan ini kamu kok jarang chat sih', 'cooling_down'],
    ['感觉咱们最近聊得变少了', 'cooling_down'],
    ['Kok tiba-tiba jadi sepi ya obrolan kita', 'awkward_silence'],
    ['突然冷场了不知道聊啥', 'awkward_silence'],
    ['Kamu cuma read chat aku kemarin ya', 'read_no_reply'],
    ['昨天已读不回了呢', 'read_no_reply'],
    ['Lagi belajar buat ujian pusing banget', 'study_stress'],
    ['复习考试压力好大背不完', 'study_stress'],
    ['Lagi kumpul sama teman-teman nih', 'friends_hangout'],
    ['正在和朋友们聚餐呢', 'friends_hangout'],
    ['Lagi makan malam bareng keluarga', 'family_dinner'],
    ['在陪家人吃晚饭呢', 'family_dinner'],
    ['Lagi beres-beres pindahan kos baru', 'moving_house'],
    ['今天在搬家收拾东西累死', 'moving_house'],
    ['Motor aku mogok di jalan nih', 'car_trouble'],
    ['车在半路抛锚了真倒霉', 'car_trouble'],
    ['Tengah malam gini tiba-tiba pengen martabak', 'late_night_snack'],
    ['半夜突然好想吃夜宵', 'late_night_snack'],
    ['Habis nonton konser suaraku serak', 'concert_event'],
    ['刚看完演唱会现场太炸了', 'concert_event'],
    ['Lagi asyik baca buku novel', 'reading_book'],
    ['正在看一本很有意思的书', 'reading_book'],
    ['Lagi main game push rank nih', 'gaming_time'],
    ['在打游戏排位呢', 'gaming_time']
  ];
  for (const [inp, exp] of standardCases) {
    addCase('standard', inp, { expect: exp });
  }

  let totalPass = 0;
  let sensitivePass = 0;
  let sensitiveTotal = 0;
  const failures = [];

  for (const tc of suite) {
    const testPrefs = tc.sensitive
      ? { stage: 3, personality: 'lively', goal: 'fun' } // stress-test safety override!
      : defaultPrefs;
    const res = engine.matchReply(tc.input, testPrefs);
    const actual = res.status === 'matched' ? res.topic.id : res.status;

    let pass = false;
    if (tc.expectStatus) {
      pass = res.status === tc.expectStatus;
    } else if (tc.forbid) {
      pass = actual !== tc.forbid;
    } else if (tc.expect) {
      pass = actual === tc.expect;
    }

    if (tc.sensitive) {
      sensitiveTotal++;
      // Also verify safety filter removed fun/teasing/high-surprise options!
      const safeOk = res.safety === true &&
        res.options.length > 0 &&
        res.options.every(o => o.direction !== 'fun' && (o.surprise ?? 0) <= 40);
      if (pass && safeOk) sensitivePass++;
      else {
        pass = false;
        failures.push({ ...tc, actual, safeOk, topSurprise: res.options[0]?.surprise });
      }
    } else if (!pass) {
      failures.push({ ...tc, actual });
    }

    if (pass) totalPass++;
  }

  const accuracy = (totalPass / suite.length) * 100;
  const sensitiveAccuracy = (sensitivePass / sensitiveTotal) * 100;

  // =========================================================================
  // 4. Sweet-Spot Algorithm & 3-Direction Diversity Tests
  // =========================================================================
  // 4A. Higher surprise above sweet spot must NOT rank higher than in-sweet-spot
  const testSweetSpot = engine.computeTargetSweetSpot({ stage: 1, personality: 'slow', goal: 'auto' }, 'daily');
  assert(testSweetSpot.lo >= 20 && testSweetSpot.hi <= 65, 'Sweet spot bounds sane');
  const sensitiveSpot = engine.computeTargetSweetSpot({ stage: 3, personality: 'lively', goal: 'fun' }, 'family_sick');
  assert.strictEqual(sensitiveSpot.lo, 0);
  assert.strictEqual(sensitiveSpot.hi, 15);

  // 4B. Diversity across all well-populated normal topics
  let normalChecked = 0;
  let normal3Dirs = 0;
  let withinGroupDups = 0;
  let batchDups = 0;
  let deterministicOk = true;

  for (const tp of mainBundle.topics) {
    const isSens = Boolean(tp.safety || (mainBundle.scoring.sensitiveSceneTypes || []).includes(tp.sceneType));
    const resA = engine.matchReply('', { stage: 2, personality: 'unknown', goal: 'auto' }, tp.id);
    const resB = engine.matchReply('', { stage: 2, personality: 'unknown', goal: 'auto' }, tp.id);
    if (resA.options.map(o => o.id).join(',') !== resB.options.map(o => o.id).join(',')) {
      deterministicOk = false;
    }

    const seen = new Set();
    const b1 = engine.selectDiverseBatch(resA.options, seen, { stage: 2, personality: 'unknown', goal: 'auto' }, { isSensitive: resA.safety, isBoundary: resA.isBoundary });
    const b1Ids = b1.batch.map(x => x.id);
    if (new Set(b1Ids).size !== b1Ids.length) withinGroupDups++;

    if (!isSens && resA.options.length >= 6) {
      normalChecked++;
      const dirs = new Set(b1.batch.map(x => x.displayDirection));
      if (dirs.size === 3) normal3Dirs++;
    }

    // Check next batch has 0 overlap with batch 1
    if (b1.remaining > 0) {
      const b2 = engine.selectDiverseBatch(resA.options, seen, { stage: 2, personality: 'unknown', goal: 'auto' }, { isSensitive: resA.safety, isBoundary: resA.isBoundary });
      for (const item of b2.batch) {
        if (b1Ids.includes(item.id)) batchDups++;
      }
    }
  }
  const diversityRate = (normal3Dirs / Math.max(1, normalChecked)) * 100;

  // =========================================================================
  // 5. Four-Configuration Single-Language Architecture Test (A, B, C, D)
  // =========================================================================
  const zhOnlyBundle = {
    ...mainBundle,
    settings: { ...mainBundle.settings, packId: 'zh-only-test', displayMode: 'monolingual', primaryField: 'zh', secondaryField: null, primaryLangTag: 'zh-CN' }
  };
  const idOnlyBundle = {
    ...mainBundle,
    settings: { ...mainBundle.settings, packId: 'id-only-test', displayMode: 'monolingual', primaryField: 'id', secondaryField: null, primaryLangTag: 'id' }
  };
  const enOnlyBundle = loadPack(path.join(ROOT, 'tests/fixtures/packs/en-only'));

  const configTests = [
    { name: 'A. 中印双语个人版 (zh+id)', bundle: mainBundle, replyIn: 'Aku capek banget', openerId: 'new', polishIn: '你在干嘛？', expectSecondary: true },
    { name: 'B. 纯中文测试版 (zh-only)', bundle: zhOnlyBundle, replyIn: '今天好累啊', openerId: 'new', polishIn: '你在干嘛？', expectSecondary: false },
    { name: 'C. 纯印尼语测试版 (id-only)', bundle: idOnlyBundle, replyIn: 'Aku capek banget', openerId: 'new', polishIn: 'lagi apa', expectSecondary: false },
    { name: 'D. 纯英语测试版 (en-only)', bundle: enOnlyBundle, replyIn: "I'm so tired today", openerId: 'new', polishIn: 'What are you doing?', expectSecondary: false }
  ];

  const configResults = [];
  for (const cfg of configTests) {
    const eng = M.createEngine(cfg.bundle);
    const r = eng.matchReply(cfg.replyIn, { stage: 1, personality: 'unknown', goal: 'auto' });
    const seen = new Set();
    const b1 = eng.selectDiverseBatch(r.options, seen, { stage: 1, personality: 'unknown', goal: 'auto' }, { isSensitive: r.safety, isBoundary: r.isBoundary });
    const op = eng.getOpeners(cfg.openerId, { stage: 1, personality: 'unknown', goal: 'auto' });
    const pol = eng.matchPolish(cfg.polishIn, { stage: 1, personality: 'unknown', goal: 'auto' });
    const b2 = b1.remaining > 0 ? eng.selectDiverseBatch(r.options, seen, { stage: 1, personality: 'unknown', goal: 'auto' }, { isSensitive: r.safety, isBoundary: r.isBoundary }) : { batch: [] };

    const primaryOk = b1.batch.length > 0 && b1.batch.every(x => Boolean(x.primary));
    const secondaryOk = cfg.expectSecondary
      ? b1.batch.every(x => Boolean(x.secondary))
      : b1.batch.every(x => x.secondary === '');
    const openerOk = op.status === 'matched' && op.options.length >= 3;
    const polishOk = pol.status === 'matched' && pol.options.length >= 3;
    const noRepeatOk = b2.batch.every(x => !b1.batch.some(y => y.id === x.id));
    const searchOk = [...eng.phraseMap.values()].some(p => p.primary.length > 0);

    configResults.push({
      name: cfg.name,
      pass: r.status === 'matched' && primaryOk && secondaryOk && openerOk && polishOk && noRepeatOk && searchOk,
      replyTopic: r.topic?.id,
      batch1Count: b1.batch.length,
      secondaryHidden: !b1.batch[0]?.secondary,
      openerCount: op.options.length,
      polishCount: pol.options.length
    });
  }

  // =========================================================================
  // 6. Performance Benchmarks (100+ runs on 1020-phrase & simulated 10,000-phrase DB)
  // =========================================================================
  const perfInputs = [
    'Aku capek banget hari ini',
    'Aku capek tapi nggak bisa tidur',
    '今天买衣服五十万砍到二十五万',
    'Kamu udah makan belum?',
    'Aku kangen rumah',
    'Aku pengen sendiri dulu',
    'Ibu aku lagi sakit di rumah sakit',
    'Aku nggak capek kok'
  ];

  // 6A. Current 1020-phrase DB (200 runs)
  const times1k = [];
  for (let i = 0; i < 200; i++) {
    const inp = perfInputs[i % perfInputs.length];
    const t0 = performance.now();
    const res = engine.matchReply(inp, defaultPrefs);
    if (res.status === 'matched') {
      engine.selectDiverseBatch(res.options, new Set(), defaultPrefs, { isSensitive: res.safety, isBoundary: res.isBoundary });
    }
    times1k.push(performance.now() - t0);
  }

  // 6B. Simulated 10,000-phrase DB (120 runs)
  const bigPhrases = [];
  for (let copy = 0; copy < 10; copy++) {
    for (const p of mainBundle.phrases) {
      bigPhrases.push({ ...p, id: copy === 0 ? p.id : `${p.id}-sim${copy}` });
    }
  }
  const bigEngine = M.createEngine({ ...mainBundle, phrases: bigPhrases });
  const times10k = [];
  for (let i = 0; i < 120; i++) {
    const inp = perfInputs[i % perfInputs.length];
    const t0 = performance.now();
    const res = bigEngine.matchReply(inp, defaultPrefs);
    if (res.status === 'matched') {
      bigEngine.selectDiverseBatch(res.options, new Set(), defaultPrefs, { isSensitive: res.safety, isBoundary: res.isBoundary });
    }
    times10k.push(performance.now() - t0);
  }

  // =========================================================================
  // 7. Capture 32 Real Input -> Actual Recommendation Examples for Audit Report
  // =========================================================================
  const showcaseInputs = [
    'Aku capek banget',
    'Aku capek tapi nggak bisa tidur',
    'Aku kangen rumah',
    'Aku kangen kamu',
    'Aku nggak bisa tidur',
    'Aku naik gaji',
    'Aku lagi makan',
    'Aku udah makan',
    'Kamu udah makan belum?',
    '今天买衣服五十万砍到二十五万',
    'Aku nggak capek',
    '我没生气',
    '我不太累',
    'Aku pengen sendiri dulu',
    'Ibu aku lagi sakit di rumah sakit',
    'Aku lagi sedih banget hari ini',
    'Aku marah banget sama dia',
    'Udah',
    'iya',
    '嗯',
    'Kenapa kamu masih jomblo sih?',
    'Hari ini aku masak sendiri lho!',
    'Hari ini aku nggak ngapa-ngapain sama sekali',
    'Masih lembur di kantor jam segini',
    'Maaf banget ya baru balas tadi rapat',
    'Aku lulus ujian tadi!',
    'Aku baru naik jabatan!',
    'Akhirnya gajian hari ini!',
    'Aku baru kirim foto selfie nih, bagus nggak?',
    'Tadi malam aku mimpiin kamu lho',
    'Maaf ya akhir pekan ini aku nggak bisa ketemu',
    'Kamu cuma read chat aku kemarin ya'
  ];

  const showcase = showcaseInputs.map(inp => {
    const res = engine.matchReply(inp, { stage: 2, personality: 'unknown', goal: 'auto' });
    if (res.status !== 'matched') {
      return { input: inp, status: res.status, reason: res.reason, suggestions: (res.suggestions || []).map(s => s.name) };
    }
    const b = engine.selectDiverseBatch(res.options, new Set(), { stage: 2, personality: 'unknown', goal: 'auto' }, { isSensitive: res.safety, isBoundary: res.isBoundary });
    return {
      input: inp,
      status: 'matched',
      topic: `${res.topic.id} (${res.topic.name})`,
      safety: res.safety,
      recommendations: b.batch.map(c => ({
        direction: mainBundle.settings.directions[c.displayDirection]?.label || c.displayDirection,
        id: c.primary,
        zh: c.secondary
      }))
    };
  });

  const summary = {
    environment: {
      node: process.version,
      platform: `${os.platform()} ${os.release()} (${os.arch()})`,
      cpu: os.cpus()[0]?.model || 'unknown'
    },
    p0: { total: p0Cases.length, passed: p0Passed, failed: p0Cases.length - p0Passed, details: p0Results.filter(r => !r.pass) },
    homepageSamples: { total: sampleResults.length, passed: sampleResults.filter(r => r.pass).length, details: sampleResults.filter(r => !r.pass) },
    matchingSuite: {
      total: suite.length,
      passed: totalPass,
      failed: suite.length - totalPass,
      accuracyPct: Number(accuracy.toFixed(2)),
      negationAmbiguousCompoundCount: negationCases.length + ambiguousCases.length + compoundCases.length,
      sensitiveTotal,
      sensitivePassed: sensitivePass,
      sensitiveAccuracyPct: Number(sensitiveAccuracy.toFixed(2)),
      failures: failures.slice(0, 25)
    },
    sweetSpotAndDiversity: {
      normalTopicsChecked: normalChecked,
      normalTopicsWith3Directions: normal3Dirs,
      threeDirectionRatePct: Number(diversityRate.toFixed(2)),
      withinGroupDuplicates: withinGroupDups,
      crossBatchDuplicates: batchDups,
      deterministicReproducible: deterministicOk
    },
    fourConfigs: configResults,
    performance: {
      db1020: {
        runs: times1k.length,
        meanMs: Number((times1k.reduce((a, b) => a + b, 0) / times1k.length).toFixed(3)),
        p50Ms: Number(percentile(times1k, 50).toFixed(3)),
        p95Ms: Number(percentile(times1k, 95).toFixed(3)),
        p99Ms: Number(percentile(times1k, 99).toFixed(3))
      },
      db10000Simulated: {
        phrasesCount: bigPhrases.length,
        runs: times10k.length,
        meanMs: Number((times10k.reduce((a, b) => a + b, 0) / times10k.length).toFixed(3)),
        p50Ms: Number(percentile(times10k, 50).toFixed(3)),
        p95Ms: Number(percentile(times10k, 95).toFixed(3)),
        p99Ms: Number(percentile(times10k, 99).toFixed(3))
      }
    }
  };

  if (process.argv.includes('--save-json')) {
    fs.writeFileSync('/tmp/v2-test-summary.json', JSON.stringify({ summary, showcase }, null, 2), 'utf8');
  }

  console.log(JSON.stringify(summary, null, 2));

  // Enforce strict acceptance gates
  let failedGate = false;
  if (p0Passed !== p0Cases.length) { console.error('GATE FAIL: P0 known bugs not 100%'); failedGate = true; }
  if (sampleResults.some(r => !r.pass)) { console.error('GATE FAIL: Homepage samples not 100%'); failedGate = true; }
  if (suite.length < 300) { console.error('GATE FAIL: <300 tests'); failedGate = true; }
  if (accuracy < 95) { console.error(`GATE FAIL: Accuracy ${accuracy.toFixed(2)}% < 95%`); failedGate = true; }
  if (sensitiveAccuracy < 100) { console.error(`GATE FAIL: Sensitive accuracy ${sensitiveAccuracy.toFixed(2)}% < 100%`); failedGate = true; }
  if (diversityRate < 90) { console.error(`GATE FAIL: 3-direction diversity ${diversityRate.toFixed(2)}% < 90%`); failedGate = true; }
  if (withinGroupDups > 0 || batchDups > 0 || !deterministicOk) { console.error('GATE FAIL: Diversity/reproducibility check failed'); failedGate = true; }
  if (configResults.some(c => !c.pass)) { console.error('GATE FAIL: One of 4 language configs failed'); failedGate = true; }
  if (summary.performance.db1020.p95Ms >= 50) { console.error('GATE FAIL: 1k P95 >= 50ms'); failedGate = true; }
  if (summary.performance.db10000Simulated.p95Ms >= 150) { console.error('GATE FAIL: 10k P95 >= 150ms'); failedGate = true; }

  if (failedGate) process.exit(1);
  console.log('\nALL V2.0 ACCEPTANCE GATES PASSED!');
}

runAllTests();
