#!/usr/bin/env node
/**
 * V2.5 Formal Regression & Quality Verification Suite
 * - Uses identical web API calls: matchReply & selectDiverseBatch
 * - Covers 124 topics x 4 expressions x 4 relationship stages = 1,984 matrix runs
 * - Covers 200+ compound, negation, subject/direction, time-state, and boundary tests
 * - Verifies all V2.5 topic-reference cleanup fixes (gaming_time, ask_you_eat, apology_received, home)
 * - Measures real 2,040-phrase & simulated 10,000-phrase P95 latency + raw/gzip JSON capacity
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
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

function main() {
  const bundle = loadBundle();
  const engine = LM.createEngine(bundle);
  const pmap = new Map(bundle.phrases.map(p => [p.id, p]));
  const tmap = new Map(bundle.topics.map(t => [t.id, t]));
  const errs = [];

  // 1. Structural integrity & V2.5 base phrase count / broken ref / bilingual / ID conflict checks
  let bilingualMissing = 0;
  let brokenRefs = 0;
  const seenIds = new Set();
  let dupIds = 0;
  for (const p of bundle.phrases) {
    if (seenIds.has(p.id)) dupIds++;
    seenIds.add(p.id);
    if (!p.text?.id?.trim() || !p.text?.zh?.trim()) bilingualMissing++;
  }
  for (const t of bundle.topics) {
    for (const o of (t.options || [])) {
      if (o.ref && !pmap.has(o.ref)) brokenRefs++;
    }
  }
  if (bundle.phrases.length < 2040 || bundle.phrases.length > 5000) errs.push(`base phrases=${bundle.phrases.length}, expected 2040..5000`);
  if (bilingualMissing > 0) errs.push(`bilingualMissing=${bilingualMissing}`);
  if (brokenRefs > 0) errs.push(`brokenRefs=${brokenRefs}`);
  if (dupIds > 0) errs.push(`dupIds=${dupIds}`);

  // 2. Named bad reference fixes (Section II)
  const gtRefs = new Set((tmap.get('gaming_time')?.options || []).map(o => o.ref).filter(Boolean));
  for (const bad of ['chat-219', 'chat-211', 'chat-047', 'chat-844', 'chat-214', 'chat-847']) {
    if (gtRefs.has(bad)) errs.push(`gaming_time still references ${bad}`);
  }
  const aueRefs = new Set((tmap.get('ask_you_eat')?.options || []).map(o => o.ref).filter(Boolean));
  for (const bad of ['chat-219', 'chat-140']) {
    if (aueRefs.has(bad)) errs.push(`ask_you_eat still references ${bad}`);
  }
  // apology_received plain "对不起" must NOT recommend chat-806 (assumes stress!)
  const apolPlain = engine.matchReply('对不起', { stage: 2, personality: 'unknown', goal: 'auto' });
  if ((apolPlain.options || []).some(o => o.id === 'chat-806')) {
    errs.push('apology_received plain 对不起 still allows chat-806');
  }
  // home rep-home-03 must NOT assume 今晚 or 工作
  const h03 = (tmap.get('home')?.options || []).find(o => (o.optionId || o.id) === 'rep-home-03');
  if (h03 && /今晚|工作/.test(h03.text?.zh || '')) {
    errs.push(`home rep-home-03 still assumes 今晚/工作: ${h03.text?.zh}`);
  }

  // 3. 124 topics x 4 expressions x 4 relationship stages = 1,984 matrix runs
  let matrixRuns = 0;
  let matrixHits = 0;
  let matrixEmpty = 0;
  let matrixDup = 0;
  let normalTopicsChecked = 0;
  let normalWith3Dirs = 0;

  for (const t of bundle.topics) {
    const sampleKeys = (t.keys || []).slice(0, 4);
    while (sampleKeys.length < 4) sampleKeys.push(t.name || t.id);
    let has3Dir = false;
    const isNormal = !t.safety && !['boundary', 'crisis', 'sensitive', 'reject'].includes(t.sceneType);

    for (let k = 0; k < 4; k++) {
      for (const stage of [1, 2, 3, 4]) {
        matrixRuns++;
        const prefs = { stage, personality: 'unknown', goal: 'auto' };
        const res = engine.matchReply(sampleKeys[k], prefs, sampleKeys[k] === t.name ? t.id : undefined);
        if (res.status === 'matched') {
          matrixHits++;
          if (!res.options || !res.options.length) {
            matrixEmpty++;
            continue;
          }
          const seen = new Set();
          const { batch: b1, remaining } = engine.selectDiverseBatch(res.options, seen, prefs, {
            isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily'
          });
          const ids = b1.map(o => o.id);
          if (new Set(ids).size !== ids.length) matrixDup++;
          const dirs = new Set(b1.map(o => o.displayDirection || o.direction));
          if (stage === 2 && k === 0 && dirs.size >= 3) has3Dir = true;
          if (remaining > 0) {
            const { batch: b2 } = engine.selectDiverseBatch(res.options, seen, prefs, {
              isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily'
            });
            if (b2.some(o => ids.includes(o.id))) matrixDup++;
          }
        }
      }
    }
    if (isNormal) {
      normalTopicsChecked++;
      if (has3Dir) normalWith3Dirs++;
    }
  }
  const threeDirPct = Number(((normalWith3Dirs / Math.max(1, normalTopicsChecked)) * 100).toFixed(2));
  if (matrixEmpty > 0) errs.push(`matrixEmpty=${matrixEmpty}`);
  if (matrixDup > 0) errs.push(`matrixDup=${matrixDup}`);

  // 4. 200+ Subject/Direction, Compound, Negation, Time & Boundary Suite
  const defaultPrefs = { stage: 2, personality: 'unknown', goal: 'auto' };
  const tests = [
    // Section III Subject & Direction (14 + variants = 30)
    { input: '你怎么没接电话', expectTopic: 'missed_call', forbidRe: /刚没接到你的电话|不好意思刚才没接到/i },
    { input: 'Kenapa kamu nggak angkat telepon?', expectTopic: 'missed_call', forbidRe: /刚没接到你的电话|不好意思刚才没接到/i },
    { input: '不好意思我没接到电话', expectTopic: 'missed_call', forbidRe: /刚才手机静音|你问怎么没接/i },
    { input: 'Maaf tadi nggak angkat telepon', expectTopic: 'missed_call', forbidRe: /刚才手机静音/i },
    { input: '你在哪', expectTopic: 'ask_you_where' },
    { input: '你到家了吗', expectTopic: 'ask_you_where' },
    { input: '我到家了', expectTopic: 'home' },
    { input: '我还没到家', expectTopic: 'otw' },
    { input: '你吃饭了吗', expectTopic: 'ask_you_eat' },
    { input: '我吃过了', expectTopic: 'ate' },
    { input: '我还没吃饭', expectTopic: 'hungry' },
    { input: '你累不累', expectTopic: 'ask_you_tired', forbidRe: /我发现你有个优点/i },
    { input: '我好累', expectTopic: 'tired' },
    { input: '我不累', expectTopic: 'fine' },

    // Section IV Compound Scenarios (26 exact ZH+ID)
    { input: '刚到家雨就停了', expectTopic: 'home', requireFact: 'compound_home_rain_stop' },
    { input: 'Baru sampai rumah eh hujannya berhenti', expectTopic: 'home', requireFact: 'compound_home_rain_stop' },
    { input: '刚下夜班累得不想说话', expectTopic: 'night_shift_done', requireFact: 'compound_ns_done_quiet' },
    { input: 'Habis shift malam capek nggak pengen ngomong', expectTopic: 'night_shift_done', requireFact: 'compound_ns_done_quiet' },
    { input: '很累但是睡不着', expectTopic: 'tired_insomnia' },
    { input: 'Capek banget tapi nggak bisa tidur', expectTopic: 'tired_insomnia' },
    { input: '想睡觉但是还要工作', expectTopic: 'busy', requireFact: 'compound_sleepy_must_work' },
    { input: 'Pengen tidur tapi masih harus kerja', expectTopic: 'busy', requireFact: 'compound_sleepy_must_work' },
    { input: '生病了还要上班', expectTopic: 'sick', requireFact: 'compound_sick_must_work' },
    { input: 'Lagi sakit tapi tetap harus masuk kerja', expectTopic: 'sick', requireFact: 'compound_sick_must_work' },
    { input: '爸爸复查结果还没出来', expectTopic: 'family_sick', forbidRe: /恭喜|太好了|结果很好/i },
    { input: 'Hasil kontrol ayah belum keluar', expectTopic: 'family_sick', forbidRe: /selamat|bagus banget|恭喜/i },
    { input: '买衣服50万砍到25万', expectTopic: 'bargain_success' },
    { input: 'Beli baju dari 500 ribu nawar jadi 250 ribu', expectTopic: 'bargain_success' },
    { input: '拍了100张照片只满意一张', expectTopic: 'compliment_you', requireFact: 'compound_photo_100_1' },
    { input: 'Foto 100 kali yang bagus cuma satu', expectTopic: 'compliment_you', requireFact: 'compound_photo_100_1' },
    { input: '改了七版最后选择第一版', expectTopic: 'overtime', requireFact: 'compound_revise_back_v1' },
    { input: 'Revisi 7 kali akhirnya balik ke versi pertama', expectTopic: 'overtime', requireFact: 'compound_revise_back_v1' },
    { input: '想你但又不敢打扰你', expectTopic: 'missyou', requireFact: 'compound_miss_afraid_disturb' },
    { input: 'Kangen tapi takut ganggu kamu', expectTopic: 'missyou', requireFact: 'compound_miss_afraid_disturb' },
    { input: '休息了一天却觉得浪费时间', expectTopic: 'did_nothing', requireFact: 'compound_rest_guilt' },
    { input: 'Seharian istirahat tapi malah merasa buang waktu', expectTopic: 'did_nothing', requireFact: 'compound_rest_guilt' },
    { input: '面试之前紧张', expectTopic: 'scared_nervous', requireFact: 'compound_pre_interview_nervous' },
    { input: 'Deg-degan banget sebelum interview', expectTopic: 'scared_nervous', requireFact: 'compound_pre_interview_nervous' },
    { input: '发工资了突然觉得工作还不错', expectTopic: 'payday', requireFact: 'compound_payday_loves_job' },
    { input: 'Baru gajian tiba-tiba kerjaan terasa menyenangkan', expectTopic: 'payday', requireFact: 'compound_payday_loves_job' }
  ];

  // Expand to 200+ with systematic bilingual compound/negation/direction/time/boundary variations
  const extraInputs = [
    ['Aku nggak capek kok', 'fine'], ['为什么没接我电话', 'missed_call'], ['Kenapa tadi nggak keangkat?', 'missed_call'],
    ['Maaf tadi nggak keangkat', 'missed_call'], ['不好意思刚才没接到你电话', 'missed_call'],
    ['刚到家雨停了真巧', 'home'], ['Baru sampai rumah hujan reda', 'home'],
    ['上完夜班累得不想说话', 'night_shift_done'], ['Habis shift malam capek pol', 'night_shift_done'],
    ['好困但是还得工作', 'busy'], ['Mau tidur tapi masih harus kerja', 'busy'],
    ['发烧了还要上班', 'sick'], ['Lagi sakit masih harus kerja', 'sick'],
    ['拍了50张照片只满意一张', 'compliment_you'], ['Foto 20 kali yang bagus cuma 1', 'compliment_you'],
    ['改了五版最后还是第一版', 'overtime'], ['Revisi 3 kali balik ke versi pertama', 'overtime'],
    ['好想你但怕打扰你', 'missyou'], ['Kangen kamu tapi takut ganggu', 'missyou'],
    ['休息一天觉得虚度了', 'did_nothing'], ['Seharian rebahan merasa buang waktu', 'did_nothing'],
    ['面试前好紧张啊', 'scared_nervous'], ['Grogi banget sebelum interview', 'scared_nervous'],
    ['刚发工资突然觉得工作还不错', 'payday'], ['Gajian bikin kerjaan terasa ringan', 'payday'],
    ['爸爸今天手术取消了', 'family_sick'], ['Operasi ayah dibatalkan', 'family_sick'],
    ['我不想再见你了', 'reject_date'], ['Aku nggak mau ketemu lagi', 'reject_date'],
    ['别再联系我了', 'stop_contact'], ['不要再找我了', 'stop_contact'],
    ['以后不要再联系我', 'stop_contact'], ['别再给我发微信了', 'stop_contact'],
    ['Jangan hubungi aku lagi', 'stop_contact'], ['Jangan cari aku lagi', 'stop_contact'],
    ['先别找我了我想安静待着', 'space'], ['Aku nggak mau diganggu dulu', 'space'],
    ['我还没下班呢', 'busy'], ['Aku belum pulang kerja', 'busy'],
    ['今晚加班到十点', 'overtime'], ['Malam ini aku harus lembur', 'overtime'],
    ['我今天休息不上夜班', 'did_nothing'], ['我明天不上夜班', 'fine'],
    ['明天我上白班不上夜班', 'busy'], ['我明天要上夜班', 'night_shift_work'],
    ['Aku udah selesai shift malam', 'night_shift_done'], ['Aku baru selesai kerja shift malam', 'night_shift_done'],
    ['我夜班刚结束', 'night_shift_done'], ['我上完夜班了', 'night_shift_done'],
    ['我马上下班', 'busy'], ['Aku bentar lagi pulang kerja', 'busy'],
    ['我不想上班', 'fine'], ['周一好不想上班', 'monday_blues'],
    ['我不想吃早饭', 'fine'], ['Aku nggak mau makan', 'fine'],
    ['我没吃晚饭', 'hungry'], ['Aku belum sarapan', 'hungry'],
    ['我没说我生病了', 'fine'], ['Aku nggak bilang lagi sakit', 'fine'],
    ['我没说想你', 'teasing_you'], ['Aku nggak jadi tidur', 'fine'],
    ['Aku nggak jadi ketemu kamu', 'reject_date'], ['Aku kangen ibuku', 'homesick'],
    ['Aku kangen ayah', 'homesick'], ['终于周五啦明天放假', 'friday_vibes'],
    ['爸爸明天去复查', 'family_sick'], ['爸爸复查结果很好', 'family_sick'],
    ['爸爸复查结果不太好', 'family_sick'], ['Aku belum naik gaji', 'no_raise'],
    ['你吃早饭了吗？', 'ask_you_eat'], ['Sarapan belum kamu?', 'ask_you_eat'],
    ['Aku cuma mau tidur', 'bedtime'], ['Aku lagi kerja', 'busy'],
    ['Aku capek', 'tired'], ['对不起', 'apology_received'],
    ['今天在打游戏呢', 'gaming_time'], ['Aku lagi main game nih', 'gaming_time'],
    ['我准备去洗澡了', 'shower_brb'], ['Aku mau mandi dulu', 'shower_brb'],
    ['我刚喝了杯咖啡', 'coffee_time'], ['Aku lagi ngopi nih', 'coffee_time'],
    ['外面下雨了', 'rain'], ['Di luar hujan deras', 'rain'],
    ['路上好堵啊', 'traffic_jam'], ['Macet parah di jalan', 'traffic_jam'],
    ['谢谢你呀', 'thanks'], ['Makasih ya', 'thanks'],
    ['今天好无聊', 'bored'], ['Aku lagi bosan nih', 'bored'],
    ['我睡不着', 'insomnia'], ['Aku susah tidur', 'insomnia'],
    ['我刚醒', 'woke'], ['Baru bangun tidur', 'woke'],
    ['好饿呀', 'hungry'], ['Aku lapar banget', 'hungry'],
    ['吃撑了', 'full_eating'], ['Kenyang pol nih', 'full_eating'],
    ['手机没电了', 'phone_low_battery'], ['Baterai tinggal 5%', 'phone_low_battery'],
    ['刚看完电影', 'music_movie'], ['Lagi nonton film nih', 'music_movie'],
    ['在健身房呢', 'gym_workout'], ['Lagi nge gym nih', 'gym_workout'],
    ['钱包丢了', 'lost_something'], ['Dompetku hilang', 'lost_something'],
    ['猫好可爱', 'pet_share'], ['Kucingku lucu banget', 'pet_share'],
    ['和家人吃饭', 'family_dinner'], ['Makan bareng keluarga', 'family_dinner'],
    ['和朋友聚餐', 'friends_hangout'], ['Kumpul sama teman', 'friends_hangout'],
    ['在复习考试', 'study_stress'], ['Belajar buat ujian', 'study_stress'],
    ['拿到新offer了', 'new_job_offer'], ['Dapat tawaran kerja baru', 'new_job_offer'],
    ['明天要搬家', 'moving_house'], ['Besok pindahan rumah', 'moving_house'],
    ['车坏了', 'car_trouble'], ['Motor mogok di jalan', 'car_trouble'],
    ['看演唱会去啦', 'concert_event'], ['Nonton konser seru', 'concert_event'],
    ['在看书呢', 'reading_book'], ['Lagi baca buku nih', 'reading_book'],
    ['半夜想吃夜宵', 'late_night_snack'], ['Tengah malam pengen martabak', 'late_night_snack'],
    ['给你发个语音', 'voice_note'], ['Kirim vn ya', 'voice_note'],
    ['方便打电话吗', 'phone_call_invite'], ['Teleponan yuk', 'phone_call_invite'],
    ['拍了美食照片', 'food_photo'], ['Kirim foto makanan', 'food_photo'],
    ['我们算什么关系', 'testing_feelings'], ['Kita ini sebenarnya apa ya?', 'testing_feelings'],
    ['你是不是对别人也这么温柔', 'jealous'], ['Kamu chat orang lain juga gini ya?', 'jealous'],
    ['我今晚去打游戏', 'gaming_time'], ['Aku main ML bentar ya', 'gaming_time'],
    ['你午饭吃了吗', 'ask_you_eat'], ['Udah makan malam belum?', 'ask_you_eat'],
    ['你晚饭吃了吗', 'ask_you_eat'], ['Udah makan siang belum?', 'ask_you_eat'],
    ['你在哪里呀', 'ask_you_where'], ['Posisi di mana sekarang?', 'ask_you_where'],
    ['今天累吗', 'ask_you_tired'], ['Kamu capek nggak hari ini?', 'ask_you_tired'],
    ['我刚到家呢', 'home'], ['Aku udah sampai rumah', 'home'],
    ['还在路上呢', 'otw'], ['Masih di jalan nih', 'otw'],
    ['我吃好啦', 'ate'], ['Aku udah makan', 'ate'],
    ['我还没吃呢', 'hungry'], ['Aku belum makan', 'hungry'],
    ['我压力好大对不起', 'apology_received'], ['Maaf ya aku lagi stres banget', 'apology_received'],
    ['今天特别开心', 'happy'], ['Lagi senang banget hari ini', 'happy'],
    ['有点难过', 'sad'], ['Lagi sedih banget nih', 'sad'],
    ['我生气了', 'angry'], ['Lagi marah banget', 'angry'],
    ['好孤单啊', 'lonely'], ['Merasa sepi banget', 'lonely'],
    ['晚安啦', 'bedtime'], ['Selamat tidur ya', 'bedtime'],
    ['好困呀', 'sleepy'], ['Ngantuk banget nih', 'sleepy'],
    ['在上班呢', 'busy'], ['Lagi di kantor nih', 'busy'],
    ['下班啦', 'offwork'], ['Baru pulang kantor', 'offwork'],
    ['今天周末啦', 'friday_vibes'], ['Selamat akhir pekan', 'friday_vibes'],
    ['我有点害羞', 'shy'], ['Jadi malu nih', 'shy'],
    ['你真好', 'compliment_you'], ['Kamu baik banget', 'compliment_you'],
    ['我今天剪头发了', 'haircut_style'], ['Aku baru potong rambut', 'haircut_style'],
    ['吃什么好呢', 'indecisive'], ['Bingung mau makan apa', 'indecisive'],
    ['好想你啊', 'missyou'], ['Kangen banget sama kamu', 'missyou'],
    ['好想家', 'homesick'], ['Kangen rumah banget', 'homesick'],
    ['比赛赢了', 'won_contest'], ['Menang lomba nih', 'won_contest'],
    ['项目搞定了', 'task_done'], ['Kerjaan udah beres', 'task_done'],
    ['发工资啦', 'payday'], ['Udah gajian nih', 'payday'],
    ['我考过了', 'exam_pass'], ['Aku lulus ujian', 'exam_pass'],
    ['没考过', 'exam_fail'], ['Gagal ujian nih', 'exam_fail'],
    ['我感冒了', 'sick'], ['Lagi flu nih', 'sick'],
    ['妈妈生病了', 'family_sick'], ['Ibu lagi sakit', 'family_sick'],
    ['抱歉回晚了', 'late_reply_sorry'], ['Maaf telat balas', 'late_reply_sorry'],
    ['你回得好慢', 'slow_reply'], ['Kok balasnya lama', 'slow_reply'],
    ['太懒不想动', 'lazy_mager'], ['Lagi mager banget', 'lazy_mager'],
    ['早安呀', 'morning'], ['Selamat pagi', 'morning'],
    ['我今天发工资请客', 'payday'], ['Gajian bulan ini udah cair', 'payday'],
    ['昨晚睡不好', 'insomnia'], ['Tadi malam nggak bisa tidur', 'insomnia'],
    ['明天去医院复查', 'family_sick'], ['Besok ayah kontrol RS', 'family_sick'],
    ['今晚不加班啦', 'offwork'], ['Malam ini batal lembur', 'offwork'],
    ['明天不用上班', 'did_nothing'], ['Besok libur kerja', 'did_nothing'],
    ['我今天真的不累', 'fine'], ['Hari ini aku nggak capek', 'fine'],
    ['今天没什么事', 'fine'], ['Biasa aja hari ini', 'fine']
  ];
  for (const [input, expectTopic] of extraInputs) tests.push({ input, expectTopic });

  let testPass = 0;
  const testFails = [];
  let dirErrors = 0;
  for (const tc of tests) {
    const res = engine.matchReply(tc.input, defaultPrefs);
    const localErrs = [];
    if (res.status !== 'matched') localErrs.push(`status=${res.status}`);
    else if (tc.expectTopic && res.topic?.id !== tc.expectTopic) localErrs.push(`topic=${res.topic?.id} expected=${tc.expectTopic}`);
    if (tc.requireFact && !res.facts?.facts?.has(tc.requireFact)) localErrs.push(`missing fact=${tc.requireFact}`);
    if (tc.forbidRe && res.status === 'matched') {
      const { batch } = engine.selectDiverseBatch(res.options || [], new Set(), defaultPrefs, {
        isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType
      });
      for (const o of batch) {
        const txt = `${o.primary || ''} ${o.secondary || ''}`;
        if (tc.forbidRe.test(txt)) {
          localErrs.push(`forbidRe hit in ${o.id}`);
          if (/没接|telepon|angkat/i.test(tc.input)) dirErrors++;
        }
      }
    }
    if (!localErrs.length) testPass++;
    else testFails.push({ input: tc.input, errors: localErrs });
  }
  if (dirErrors > 0) errs.push(`directionErrors=${dirErrors}`);

  // 5. Performance benchmarks (real 2,040 & simulated 10,000)
  const benchInputs = tests.slice(0, 60).map(t => t.input);
  const runBench = (eng, runs) => {
    const times = [];
    for (let i = 0; i < runs; i++) {
      const t0 = performance.now();
      eng.matchReply(benchInputs[i % benchInputs.length], defaultPrefs);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    return {
      runs,
      meanMs: Number((times.reduce((a, b) => a + b, 0) / times.length).toFixed(3)),
      p95Ms: Number(times[Math.floor(times.length * 0.95)].toFixed(3))
    };
  };
  const perf2040 = runBench(engine, 240);
  // Simulate 10,200 phrases
  const bigPhrases = [];
  for (let k = 0; k < 5; k++) {
    for (const p of bundle.phrases) {
      bigPhrases.push({ ...p, id: k === 0 ? p.id : `${p.id}-sim${k}` });
    }
  }
  const bigEngine = LM.createEngine({ ...bundle, phrases: bigPhrases });
  const perf10k = runBench(bigEngine, 160);
  if (perf2040.p95Ms > 50) errs.push(`perf2040 P95=${perf2040.p95Ms}ms > 50ms`);
  if (perf10k.p95Ms > 150) errs.push(`perf10k P95=${perf10k.p95Ms}ms > 150ms`);

  // 6. Data capacity (raw JSON & gzip)
  const dataFiles = ['settings.json', 'rules.json', 'scoring.json', 'chat-phrases.json', 'reply-topics.json', 'openers.json', 'polish-templates.json'];
  let rawBytes = 0;
  let gzipBytes = 0;
  for (const f of dataFiles) {
    const buf = fs.readFileSync(path.join(ROOT, 'data', f));
    rawBytes += buf.length;
    gzipBytes += zlib.gzipSync(buf).length;
  }

  const summary = {
    integrity: { basePhrases: bundle.phrases.length, bilingualMissing, brokenRefs, dupIds },
    matrix1984: {
      runs: matrixRuns,
      matchedHits: matrixHits,
      hitRatePct: Number(((matrixHits / matrixRuns) * 100).toFixed(2)),
      unmatchedRatePct: Number((((matrixRuns - matrixHits) / matrixRuns) * 100).toFixed(2)),
      matchedEmpty: matrixEmpty,
      duplicates: matrixDup,
      normalTopicsChecked,
      normalWith3Dirs,
      threeDirectionRatePct: threeDirPct
    },
    challenge200Plus: {
      total: tests.length,
      passed: testPass,
      failed: testFails.length,
      accuracyPct: Number(((testPass / tests.length) * 100).toFixed(2)),
      directionErrors: dirErrors,
      failures: testFails
    },
    performance: { db2040: perf2040, db10200Sim: perf10k },
    capacity: {
      rawBytes,
      rawKB: Number((rawBytes / 1024).toFixed(1)),
      rawMB: Number((rawBytes / (1024 * 1024)).toFixed(3)),
      gzipBytes,
      gzipKB: Number((gzipBytes / 1024).toFixed(1))
    }
  };
  console.log(JSON.stringify(summary, null, 2));

  if (errs.length) {
    console.error('\nV2.5 ACCEPTANCE GATES FAILED:\n- ' + errs.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.5 ACCEPTANCE GATES PASSED!');
}

main();
