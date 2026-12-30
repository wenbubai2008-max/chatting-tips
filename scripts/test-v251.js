#!/usr/bin/env node
/**
 * V2.5.1 Strict Honest Regression & Generalization Verification Suite
 * - Fixes 1,984 matrix statistics: separates manual calls from auto recognition; reports
 *   hitRatePct, exactTopicAccuracyPct, unmatchedRatePct, wrongTopicRatePct
 * - Measures 3-direction coverage across ALL normal test expressions x ALL 4 stages
 * - Checks candidate applicability facts & direction consistency (not just banned strings)
 * - Tests all 21 compound scenarios (incl. all 6 home+rain synonym variants)
 * - Tests invitation vs status-sharing separation, strict negations, and direct questions
 * - Runs 300+ bilingual independent generalization tests (never copied from topic.keys)
 * - Verifies first batch + refresh batch across personalities & goals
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

function buildGen300(allKeysSet) {
  const raw = [
    // Direction & Missed Call (20)
    ['刚才没来得及接你电话，抱歉啦', 'missed_call'], ['不好意思呀刚刚电话没听到', 'missed_call'],
    ['你怎么一直没接我电话呀？', 'missed_call'], ['喂为啥刚刚不接电话呢', 'missed_call'],
    ['Sorry banget tadi teleponmu nggak keangkat', 'missed_call'], ['Maaf ya tadi nggak angkat telponmu', 'missed_call'],
    ['Kenapa sih kamu nggak angkat telepon tadi?', 'missed_call'], ['Kok teleponku nggak diangkat tadi?', 'missed_call'],
    ['你现在人在哪里呀？', 'ask_you_where'], ['你这会儿到家里了吗？', 'ask_you_where'],
    ['你今天吃饭了没呀？', 'ask_you_eat'], ['你那边的活儿忙完了吗？', 'ask_you_where'],
    ['Udah nyampe di rumah belum sih?', 'ask_you_where'], ['Kerjaanmu udah kelar belum nih?', 'ask_you_where'],
    ['Kamu posisinya sekarang di mana?', 'ask_you_where'], ['Kamu hari ini udah makan belum?', 'ask_you_eat'],
    ['刚刚我到家啦！', 'home'], ['还没到家里，在路上了', 'otw'],
    ['我刚吃完饭呢', 'ate'], ['我现在还没吃上饭', 'hungry'],

    // Home + Rain Stop Synonyms (14)
    ['一推开门外面雨就停了', 'home'], ['刚回到家里，大雨突然停了', 'home'],
    ['刚进家门雨就不下了，真巧', 'home'], ['到家那一刻雨居然停了', 'home'],
    ['刚刚进屋雨就歇了', 'home'], ['回家后雨立刻转晴了', 'home'],
    ['一进屋外面小雨停啦', 'home'], ['Baru aja masuk rumah eh hujannya reda', 'home'],
    ['Pas nyampe rumah, hujan langsung berhenti', 'home'], ['Udah sampai rumah malah terang udaranya', 'home'],
    ['Baru nyampe rumah hujan berhenti deh', 'home'], ['Pas masuk rumah hujan deras reda', 'home'],
    ['Udah masuk rumah eh hujan berhenti', 'home'], ['Sampai rumah hujan udah reda nih', 'home'],

    // Invitation vs Status Sharing (24)
    ['今晚要不要一起开黑呀？', 'gaming_time'], ['陪我打一局游戏吧', 'gaming_time'],
    ['晚上一起打排位不？', 'gaming_time'], ['Ayok main bareng malam ini', 'gaming_time'],
    ['Main bareng yuk bentar', 'gaming_time'], ['Yuk main game sekarang!', 'gaming_time'],
    ['我正在电脑前玩游戏呢', 'gaming_time'], ['我刚在打排位', 'gaming_time'],
    ['Aku lagi asyik main game nih', 'gaming_time'], ['Sedang main game bareng teman', 'gaming_time'],
    ['下午要不要一起喝杯咖啡？', 'coffee_time'], ['一起去喝奶茶吧', 'coffee_time'],
    ['Ngopi bareng yuk sore ini', 'coffee_time'], ['Yuk ngopi santai sebentar', 'coffee_time'],
    ['晚上要不要一起看个电影？', 'music_movie'], ['周末一起追剧吧', 'music_movie'],
    ['Nonton bareng yuk malam minggu', 'music_movie'], ['Yuk nonton film seru', 'music_movie'],
    ['中午要不要一起吃顿饭？', 'ask_you_eat'], ['Makan bareng yuk siang ini', 'ask_you_eat'],
    ['晚点一起出门散散步吧', 'friends_hangout'], ['Jalan bareng yuk weekend', 'friends_hangout'],
    ['Nongkrong yuk bentar lagi', 'friends_hangout'], ['Yuk keluar jalan-jalan', 'friends_hangout'],

    // Strict Negations (24)
    ['说真的，我一点都不累', 'fine'], ['今天真的不累呀！', 'fine'],
    ['我没跟你生气啊', 'fine'], ['真没生气，别多想', 'fine'],
    ['现在不饿，过会儿再吃', 'fine'], ['真的一点也不饿', 'fine'],
    ['我还不困呢', 'fine'], ['现在完全不困呀', 'fine'],
    ['其实我不难过，真的', 'fine'], ['没难过啦，放心吧', 'fine'],
    ['Aku beneran nggak capek kok!', 'fine'], ['Nggak capek sama sekali nih', 'fine'],
    ['Aku nggak marah sama kamu', 'fine'], ['Bukan marah kok tenang aja', 'fine'],
    ['Belum lapar nih masih kenyang', 'fine'], ['Aku nggak lapar sekarang', 'fine'],
    ['Masih seger, belum ngantuk', 'fine'], ['Aku nggak ngantuk dulu nih', 'fine'],
    ['Aku nggak sedih kok hari ini', 'fine'], ['Nggak ada yang perlu disedihin', 'fine'],
    ['今天不用上夜班了', 'fine'], ['明天不上夜班，轻松点', 'fine'],
    ['Malam ini aku nggak masuk shift malam', 'fine'], ['Shift malam besok batal nih', 'fine'],

    // 21 Compound Scenarios Generalization (42)
    ['刚下夜班真的累到一句话都不想说', 'night_shift_done'], ['Habis shift malam capek banget nggak mau ngomong', 'night_shift_done'],
    ['身体好累可是脑子睡不着', 'tired_insomnia'], ['Badan capek tapi mata nggak bisa tidur', 'tired_insomnia'],
    ['困得不行但手头还得干活', 'busy'], ['Pengen banget tidur tapi masih harus kerja', 'busy'],
    ['感冒了还得坚持上班', 'sick'], ['Lagi sakit demam tetap harus masuk kerja', 'sick'],
    ['爸爸复查完了结果还没出', 'family_sick'], ['Kontrol ayah selesai tapi hasilnya belum keluar', 'family_sick'],
    ['砍价从五百砍到两百五', 'bargain_success'], ['Nawar harga baju jadi setengahnya', 'bargain_success'],
    ['拍了五十张照片就满意一张', 'compliment_you'], ['Foto 30 kali yang bagus cuma satu aja', 'compliment_you'],
    ['方案改了六版最后还是选第一版', 'overtime'], ['Revisi 5 kali ujungnya balik ke versi pertama', 'overtime'],
    ['好想联系你又怕打扰到你', 'missyou'], ['Kangen kamu banget tapi takut ganggu kerjaanmu', 'missyou'],
    ['躺了一天休息却感觉浪费时间', 'did_nothing'], ['Seharian istirahat malah ngerasa buang waktu', 'did_nothing'],
    ['明天面试前好焦虑紧张', 'scared_nervous'], ['Grogi banget nih mau interview besok', 'scared_nervous'],
    ['工资刚到账突然觉得工作真香', 'payday'], ['Gajian masuk tiba-tiba kerjaan terasa ringan', 'payday'],
    ['好饿呀可是懒得出门买饭', 'hungry'], ['Lapar banget tapi mager keluar cari makan', 'hungry'],
    ['突然下大雨还忘带伞了', 'rain'], ['Kehujanan banget gara-gara lupa bawa payung', 'rain'],
    ['忙到飞起到现在还没空吃饭', 'hungry'], ['Sibuk banget hari ini belum sempat makan', 'hungry'],
    ['睡不着啊明天还要早起上班', 'tired_insomnia'], ['Susah tidur padahal besok pagi harus bangun kerja', 'tired_insomnia'],
    ['不好意思睡着了没听到你打来', 'late_reply_sorry'], ['Maaf ketiduran jadi nggak keangkat teleponmu', 'late_reply_sorry'],
    ['正在路上结果前面堵死了', 'traffic_jam'], ['Masih di jalan pulang nih macet parah', 'traffic_jam'],
    ['刚走出办公室真的累瘫了', 'offwork'], ['Baru pulang kerja hari ini capek pol', 'offwork'],
    ['考完了心里悬着等成绩呢', 'exam_prep'], ['Udah selesai ujian sekarang nunggu hasil', 'exam_prep'],
    ['早上没胃口不想吃早餐', 'fine'], ['Pagi ini nggak pengen sarapan dulu', 'fine'],

    // Boundaries & Rejections (16)
    ['请别再给我发消息了！', 'stop_contact'], ['以后别再联系我，谢谢', 'stop_contact'],
    ['我真的不想再找你聊了', 'stop_contact'], ['别再找我了，就这样吧', 'stop_contact'],
    ['Tolong jangan chat aku lagi ya', 'stop_contact'], ['Jangan hubungi aku lagi mulai hari ini', 'stop_contact'],
    ['Stop cari aku lagi deh', 'stop_contact'], ['Jangan gangguin aku lagi ya', 'stop_contact'],
    ['先别找我了，我想静一会儿', 'space'], ['先别打扰我一下好吗', 'space'],
    ['Aku nggak mau diganggu dulu ya', 'space'], ['Beri aku waktu sendiri sebentar', 'space'],
    ['这周真的没法见面了', 'reject_date'], ['以后不想再见面啦', 'reject_date'],
    ['Batal ketemu dulu ya minggu ini', 'reject_date'], ['Maaf nggak jadi ketemu hari ini', 'reject_date'],

    // Diverse Daily Chinese (85)
    ['刚冲了杯热拿铁', 'coffee_time'], ['下午买杯咖啡续命', 'coffee_time'],
    ['去冲个热水澡啦', 'shower_brb'], ['洗完澡浑身轻松', 'shower_brb'],
    ['刚才睡醒还有点迷糊', 'woke'], ['睁开眼不想离开被窝', 'woke'],
    ['凌晨两点还瞪着眼失眠', 'insomnia'], ['半夜老是醒来睡不着', 'insomnia'],
    ['昨晚通宵加班好崩溃', 'overtime'], ['今天公司还要加班呢', 'overtime'],
    ['快到点下班了开心', 'busy'], ['再过二十分钟就下班', 'busy'],
    ['终于完成夜班啦', 'night_shift_done'], ['今早下夜班赶紧回家睡', 'night_shift_done'],
    ['明天我要上白班不是夜班', 'busy'], ['这周得上白班夜班倒班', 'night_shift_work'],
    ['今晚我要守夜班', 'night_shift_work'], ['明晚轮到我上夜班', 'night_shift_work'],
    ['肚子饿得咕咕叫', 'hungry'], ['晚饭还没吃呢好饿', 'hungry'],
    ['刚吃过午饭好撑', 'full_eating'], ['晚饭吃太饱了走不动', 'full_eating'],
    ['纠结今晚该吃什么', 'indecisive'], ['完全想不到吃啥好', 'indecisive'],
    ['今天状态开心到起飞', 'happy'], ['心情不好有点闷闷的', 'sad'],
    ['刚才被气得不行', 'angry'], ['一个人待着有点寂寞', 'lonely'],
    ['太谢谢你安慰我啦', 'thanks'], ['你真的特别温柔', 'compliment_you'],
    ['被你说得都不好意思了', 'shy'], ['刚剪了个新发型', 'haircut_style'],
    ['准备去上班啦', 'busy'], ['现在还没下班呢', 'busy'],
    ['今晚取消加班太爽了', 'offwork'], ['今天调休不用去上班', 'did_nothing'],
    ['终于周五了明天休息', 'friday_vibes'], ['我好想念我妈妈', 'homesick'],
    ['突然特别想爸爸', 'homesick'], ['异地好久没回家想家人了', 'homesick'],
    ['特别想你啊今天', 'missyou'], ['发了段语音给你', 'voice_note'],
    ['现在方便打语音吗', 'phone_call_invite'], ['拍了张超好吃的饭', 'food_photo'],
    ['你是不是对别人都这么好', 'jealous'], ['咱俩到底算什么关系', 'testing_feelings'],
    ['刚看完一场超级棒的电影', 'music_movie'], ['周末在家刷剧放松', 'music_movie'],
    ['睡前翻了几页书', 'reading_book'], ['刚在健身房练完', 'gym_workout'],
    ['明天搬家东西多死了', 'moving_house'], ['电动车半路没气坏了', 'car_trouble'],
    ['手机电量只剩3%', 'phone_low_battery'], ['今天去听演唱会啦', 'concert_event'],
    ['复习到头昏脑涨', 'study_stress'], ['收到心仪的offer了', 'new_job_offer'],
    ['半夜饿了想吃夜宵', 'late_night_snack'], ['跟老同学聚餐呢', 'friends_hangout'],
    ['陪爸妈吃晚饭', 'family_dinner'], ['我家小猫睡姿好搞笑', 'pet_share'],
    ['钥匙差点搞丢了', 'lost_something'], ['我们团队拿了冠军', 'won_contest'],
    ['大项目终于上线啦', 'task_done'], ['今天发工资超开心', 'payday'],
    ['我没涨工资好郁闷', 'no_raise'], ['这次考试没过', 'exam_fail'],
    ['顺利考过资格证了', 'exam_pass'], ['发烧头疼躺着呢', 'sick'],
    ['我妈今天去医院检查', 'family_sick'], ['爸爸手术取消了', 'family_sick'],
    ['爸爸复查结果挺好的', 'family_sick'], ['爸爸复查指标不太好', 'family_sick'],
    ['刚才在忙没来得及回', 'late_reply_sorry'], ['你今天怎么回这么慢', 'slow_reply'],
    ['懒癌发作完全不想动', 'lazy_mager'], ['早上好呀新的一天', 'morning'],
    ['晚安啦早点睡', 'bedtime'], ['困到眼皮打架', 'sleepy'],
    ['没啥特别的，就平常一天', 'fine'], ['对不起刚才太忙了', 'apology_received'],
    ['我压力好大刚才态度不好，对不起', 'apology_received'], ['今天真的好无聊呀', 'bored'],
    ['外面暴雨下个不停', 'rain'], ['路上堵车堵到崩溃', 'traffic_jam'],
    ['我骑车回家还没到', 'otw'], ['刚买完菜在回家的路上', 'otw'],
    ['周一好不想去上班', 'monday_blues'],

    // Diverse Daily Indonesian (85)
    ['Baru seduh kopi susu nih', 'coffee_time'], ['Sore ini butuh kopi biar fokus', 'coffee_time'],
    ['Mau mandi air hangat dulu', 'shower_brb'], ['Habis mandi badan langsung seger', 'shower_brb'],
    ['Baru bangun masih setengah sadar', 'woke'], ['Melek tapi males turun kasur', 'woke'],
    ['Jam dua pagi masih susah tidur', 'insomnia'], ['Bangun tengah malam nggak ngantuk', 'insomnia'],
    ['Lembur parah sampai malem banget', 'overtime'], ['Malam ini wajib lembur lagi', 'overtime'],
    ['Bentar lagi jam pulang nih', 'busy'], ['Sebentar lagi selesai kerja', 'busy'],
    ['Udah kelar jaga shift malam', 'night_shift_done'], ['Pulang shift malam langsung tepar', 'night_shift_done'],
    ['Besok aku masuk shift pagi bukan malam', 'busy'], ['Minggu ini ganti shift pagi ke malam', 'night_shift_work'],
    ['Malam ini jadwal jaga shift malam', 'night_shift_work'], ['Besok malam giliran shift malam', 'night_shift_work'],
    ['Perut bunyi laper banget', 'hungry'], ['Belum makan malam sampai sekarang', 'hungry'],
    ['Kenyang banget habis makan siang', 'full_eating'], ['Makan malam kebanyakan jadi begah', 'full_eating'],
    ['Bingung malam ini makan apa', 'indecisive'], ['Susah banget milih menu makan', 'indecisive'],
    ['Hari ini suasana hati happy banget', 'happy'], ['Lagi sedih aja nggak tau kenapa', 'sad'],
    ['Beneran kesel marah banget tadi', 'angry'], ['Lagi ngerasa kesepian banget', 'lonely'],
    ['Makasih banyak udah nemenin cerita', 'thanks'], ['Kamu baik dan sabar banget sih', 'compliment_you'],
    ['Dipuji gitu jadi malu sendiri', 'shy'], ['Baru aja potong rambut nih', 'haircut_style'],
    ['Baru mau berangkat ke kantor', 'busy'], ['Sekarang belum pulang kerja', 'busy'],
    ['Malam ini batal lembur hore', 'offwork'], ['Hari ini aku lagi cuti libur', 'did_nothing'],
    ['Akhirnya Jumat besok libur!', 'friday_vibes'], ['Kangen banget sama mama di rumah', 'homesick'],
    ['Tiba-tiba keinget ayah nih', 'homesick'], ['Jauh dari rumah jadi kangen ortu', 'homesick'],
    ['Rindu banget sama kamu', 'missyou'], ['Aku kirim voice note bentar', 'voice_note'],
    ['Bisa call sebentar nggak?', 'phone_call_invite'], ['Ini foto makan siangku', 'food_photo'],
    ['Kamu chat orang lain semanis ini juga?', 'jealous'], ['Kita ini sebenernya apa ya?', 'testing_feelings'],
    ['Habis nonton film seru banget', 'music_movie'], ['Lagi santai nonton series', 'music_movie'],
    ['Baca buku dulu sebelum tidur', 'reading_book'], ['Baru beres nge gym capek puas', 'gym_workout'],
    ['Besok pindahan ribet banget', 'moving_house'], ['Ban motor bocor di jalan', 'car_trouble'],
    ['Baterai hp tinggal 4 persen', 'phone_low_battery'], ['Seru banget habis nonton konser', 'concert_event'],
    ['Lagi stres belajar buat ujian', 'study_stress'], ['Dapat tawaran kerja baru nih!', 'new_job_offer'],
    ['Pengen martabak tengah malam', 'late_night_snack'], ['Lagi kumpul sama teman lama', 'friends_hangout'],
    ['Makan malam bareng keluarga', 'family_dinner'], ['Kucing aku gemes banget tidurnya', 'pet_share'],
    ['Dompet hampir ilang tadi', 'lost_something'], ['Akhirnya menang lomba juara 1', 'won_contest'],
    ['Kerjaan besar akhirnya kelar', 'task_done'], ['Baru gajian hari ini lega', 'payday'],
    ['Aku belum naik gaji bulan ini', 'no_raise'], ['Gagal ujian sedih banget', 'exam_fail'],
    ['Akhirnya lulus ujian juga', 'exam_pass'], ['Lagi demam flu nggak enak badan', 'sick'],
    ['Ibu besok jadwal kontrol dokter', 'family_sick'], ['Operasi ayah dibatalkan dokter', 'family_sick'],
    ['Hasil kontrol ayah bagus normal', 'family_sick'], ['Hasil kontrol ayah kurang baik', 'family_sick'],
    ['Maaf telat balas tadi sibuk', 'late_reply_sorry'], ['Kok balas chatku lama sih', 'slow_reply'],
    ['Mager banget nggak mau gerak', 'lazy_mager'], ['Selamat pagi, semoga lancar', 'morning'],
    ['Selamat tidur, mimpi indah', 'bedtime'], ['Ngantuk banget pengen merem', 'sleepy'],
    ['Biasa aja sih hari ini', 'fine'], ['Maaf ya aku salah tadi', 'apology_received'],
    ['Maaf tadi aku lagi stres banget', 'apology_received'], ['Bosen banget di rumah aja', 'bored'],
    ['Di luar hujan deras banget', 'rain'], ['Jalanan macet nggak gerak', 'traffic_jam'],
    ['Lagi naik motor pulang belum sampai', 'otw'], ['Masih di jalan nih bentar lagi', 'otw'],
    ['Senin males banget kerja', 'monday_blues']
  ];

  // Ensure none directly duplicate an exact key
  return raw.filter(([text]) => !allKeysSet.has(text.trim().toLowerCase()));
}

function main() {
  const bundle = loadBundle();
  const engine = LM.createEngine(bundle);
  const errs = [];
  const allKeys = new Set();
  for (const t of bundle.topics) for (const k of (t.keys || [])) allKeys.add(String(k).trim().toLowerCase());

  // 1. Strict Direction Applicability Checks (candidate IDs + requires/excludes facts!)
  const dirCases = [
    { input: 'Maaf tadi nggak angkat telepon', expectFact: 'partner_missed_call', forbidIds: ['chat-223', 'chat-826', 'chat-827', 'chat-830', 'chat-1722', 'chat-1723', 'chat-1724', 'chat-1725', 'chat-1726', 'rep-missed-01', 'rep-missed-02', 'rep-amc-01', 'rep-amc-02', 'rep-amc-03'] },
    { input: '不好意思我没接到电话', expectFact: 'partner_missed_call', forbidIds: ['chat-223', 'chat-826', 'chat-827', 'chat-830', 'chat-1722', 'chat-1723', 'chat-1724', 'chat-1725', 'chat-1726', 'rep-missed-01', 'rep-missed-02', 'rep-amc-01', 'rep-amc-02', 'rep-amc-03'] },
    { input: 'Kenapa kamu nggak angkat telepon?', expectFact: 'asked_missed_call', forbidIds: ['chat-828', 'chat-829', 'rep-pmc-01', 'rep-pmc-02', 'rep-pmc-03', 'rep-missed-p01', 'rep-missed-p02', 'rep-missed-p03'] },
    { input: '你怎么没接电话', expectFact: 'asked_missed_call', forbidIds: ['chat-828', 'chat-829', 'rep-pmc-01', 'rep-pmc-02', 'rep-pmc-03', 'rep-missed-p01', 'rep-missed-p02', 'rep-missed-p03'] }
  ];
  let dirErrs = 0;
  for (const dc of dirCases) {
    const res = engine.matchReply(dc.input, { stage: 2, personality: 'unknown', goal: 'auto' });
    if (!res.facts?.facts?.has(dc.expectFact)) {
      errs.push(`dirCase "${dc.input}" missing fact=${dc.expectFact}`);
      dirErrs++;
    }
    for (const o of (res.options || [])) {
      if (dc.forbidIds.includes(o.id)) {
        errs.push(`DIRECTION CONFLICT: "${dc.input}" allowed forbidden candidate ${o.id}`);
        dirErrs++;
      }
    }
  }

  // 2. Strict Negation Applicability Checks (chat-395, chat-854, chat-1678 MUST be filtered out BEFORE ranking!)
  const negInputs = ['Aku nggak capek', '我不累', '我真的不累', '我没生气', '我不饿', '我不困', '我不难过'];
  let negErrs = 0;
  for (const msg of negInputs) {
    const res = engine.matchReply(msg, { stage: 2, personality: 'unknown', goal: 'auto' });
    if (res.status !== 'matched' || res.topic?.id !== 'fine') {
      errs.push(`negCase "${msg}" => ${res.status}:${res.topic?.id} (expected matched:fine)`);
      negErrs++;
    }
    for (const o of (res.options || [])) {
      if (['chat-395', 'chat-854', 'chat-1678'].includes(o.id)) {
        errs.push(`NEGATION CONFLICT: "${msg}" allowed ${o.id}`);
        negErrs++;
      }
    }
  }

  // 3. Home + Rain synonym consistency + Invite vs Status
  const rainSyns = ['我刚到家雨就停了', '我一进家门，雨就停了', '到家了，结果雨停了', '刚进屋雨就不下了', 'Baru sampai rumah, hujannya berhenti', 'Pas masuk rumah malah reda'];
  for (const s of rainSyns) {
    const res = engine.matchReply(s, { stage: 2, personality: 'unknown', goal: 'auto' });
    if (!res.facts?.facts?.has('compound_home_rain_stop')) errs.push(`rainSyn "${s}" missing compound_home_rain_stop`);
  }
  for (const inv of ['Main game yuk', 'Yuk main bareng', '一起玩游戏吧', '要不要一起玩游戏']) {
    const res = engine.matchReply(inv, { stage: 2, personality: 'unknown', goal: 'auto' });
    if (res.topic?.id !== 'gaming_time' || !res.facts?.facts?.has('invite_game')) errs.push(`invite "${inv}" failed invite_game separation`);
  }
  for (const st of ['Aku lagi main game', '我正在玩游戏']) {
    const res = engine.matchReply(st, { stage: 2, personality: 'unknown', goal: 'auto' });
    if (res.topic?.id !== 'gaming_time' || res.facts?.facts?.has('invite_game')) errs.push(`status "${st}" misclassified as invite`);
  }

  // 4. Corrected 1,984 Matrix (STRICTLY separated auto vs manual! ALL normal expressions x ALL 4 stages!)
  let autoTotal = 0;
  let autoHit = 0;
  let autoExact = 0;
  let autoUnmatched = 0;
  let autoWrongTopic = 0;
  let manualSeparateCount = 0;
  let normalRunsChecked = 0;
  let normalRunsWith3Dirs = 0;
  let matrixEmpty = 0;
  let matrixDup = 0;

  for (const t of bundle.topics) {
    const keys = (t.keys || []).slice(0, 4);
    const isNormal = !t.safety && !['boundary', 'crisis', 'sensitive', 'reject'].includes(t.sceneType);

    for (let k = 0; k < 4; k++) {
      const expr = keys[k];
      for (const stage of [1, 2, 3, 4]) {
        const prefs = { stage, personality: 'unknown', goal: 'auto' };
        if (!expr) {
          // Track manual fallback strictly SEPARATELY from automatic recognition stats!
          manualSeparateCount++;
          const mRes = engine.matchReply('', prefs, t.id);
          if (mRes.status === 'matched' && (!mRes.options || !mRes.options.length)) matrixEmpty++;
          continue;
        }
        autoTotal++;
        const res = engine.matchReply(expr, prefs);
        if (res.status === 'matched') {
          autoHit++;
          if (res.topic?.id === t.id) autoExact++;
          else autoWrongTopic++;
          if (!res.options || !res.options.length) { matrixEmpty++; continue; }
          const seen = new Set();
          const { batch: b1, remaining } = engine.selectDiverseBatch(res.options, seen, prefs, {
            isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily'
          });
          const ids = b1.map(o => o.id);
          if (new Set(ids).size !== ids.length) matrixDup++;
          if (isNormal) {
            normalRunsChecked++;
            const dirs = new Set(b1.map(o => o.displayDirection || o.direction));
            if (dirs.size >= 3) normalRunsWith3Dirs++;
          }
          if (remaining > 0) {
            const { batch: b2 } = engine.selectDiverseBatch(res.options, seen, prefs, {
              isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily'
            });
            if (b2.some(o => ids.includes(o.id))) matrixDup++;
          }
        } else {
          autoUnmatched++;
        }
      }
    }
  }
  const threeDirCoverageAllStagesPct = Number(((normalRunsWith3Dirs / Math.max(1, normalRunsChecked)) * 100).toFixed(2));

  // 5. Personality x Goal batch1 + refresh sweep (5 x 4 = 20 combos across 5 core topics = 100 runs)
  let pgRuns = 0, pgDup = 0;
  for (const pers of bundle.settings.personalities.map(p => p.id)) {
    for (const goal of bundle.settings.goals.map(g => g.id)) {
      for (const msg of ['Aku capek', '我到家了', 'Main game yuk', '刚下夜班累得不想说话', '你到家了吗？']) {
        pgRuns++;
        const prefs = { stage: 2, personality: pers, goal };
        const res = engine.matchReply(msg, prefs);
        const seen = new Set();
        const { batch: b1, remaining } = engine.selectDiverseBatch(res.options || [], seen, prefs, {
          isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily'
        });
        const ids = b1.map(o => o.id);
        if (new Set(ids).size !== ids.length) pgDup++;
        if (remaining > 0) {
          const { batch: b2 } = engine.selectDiverseBatch(res.options || [], seen, prefs, {
            isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily'
          });
          if (b2.some(o => ids.includes(o.id))) pgDup++;
        }
      }
    }
  }
  if (pgDup > 0) errs.push(`pgDup=${pgDup}`);

  // 6. 300+ Independent Generalization Tests (strictly NOT copied from topic.keys)
  const genCases = buildGen300(allKeys);
  let genPass = 0;
  const genFails = [];
  for (const [input, expectTopic] of genCases) {
    const res = engine.matchReply(input, { stage: 2, personality: 'unknown', goal: 'auto' });
    if (res.status === 'matched' && res.topic?.id === expectTopic) genPass++;
    else genFails.push({ input, expected: expectTopic, actual: res.status === 'matched' ? res.topic?.id : res.status });
  }
  const genAccPct = Number(((genPass / genCases.length) * 100).toFixed(2));

  const summary = {
    directionErrors: dirErrs,
    negationConflicts: negErrs,
    matrixAutoStats: {
      autoTotal,
      manualSeparateCount,
      hitRatePct: Number(((autoHit / Math.max(1, autoTotal)) * 100).toFixed(2)),
      exactTopicAccuracyPct: Number(((autoExact / Math.max(1, autoTotal)) * 100).toFixed(2)),
      unmatchedRatePct: Number(((autoUnmatched / Math.max(1, autoTotal)) * 100).toFixed(2)),
      wrongTopicRatePct: Number(((autoWrongTopic / Math.max(1, autoTotal)) * 100).toFixed(2)),
      matchedEmpty: matrixEmpty,
      duplicates: matrixDup,
      normalRunsChecked,
      normalRunsWith3Dirs,
      threeDirCoverageAllStagesPct
    },
    personalityGoalSweep: { runs: pgRuns, duplicates: pgDup },
    independentGeneralization: {
      total: genCases.length,
      passed: genPass,
      failed: genFails.length,
      accuracyPct: genAccPct,
      failuresSample: genFails.slice(0, 30)
    }
  };
  console.log(JSON.stringify(summary, null, 2));

  if (matrixEmpty > 0) errs.push(`matrixEmpty=${matrixEmpty}`);
  if (matrixDup > 0) errs.push(`matrixDup=${matrixDup}`);
  if (threeDirCoverageAllStagesPct < 95) errs.push(`threeDirCoverageAllStagesPct=${threeDirCoverageAllStagesPct}% < 95%`);
  if (errs.length) {
    console.error('\nV2.5.1 ACCEPTANCE GATES FAILED:\n- ' + errs.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.5.1 HARD ACCEPTANCE GATES PASSED!');
}

main();
