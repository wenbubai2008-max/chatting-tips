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

function isQ(s) { return /[?？]/.test(String(s || '')); }

function extractV21Suite() {
  // Reuse the exact 645 test cases from scripts/test-v21.js without dropping a single case
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'test-v21.js'), 'utf8');
  const startIdx = src.indexOf('const suite = [];');
  const endIdx = src.indexOf('let matchPass = 0;');
  if (startIdx < 0 || endIdx < 0) throw new Error('Failed to extract V2.1 645 suite');
  const snippet = src.slice(startIdx, endIdx) + '\nreturn suite;';
  const mainBundle = loadPack(path.join(ROOT, 'data')).bundle;
  const fn = new Function('mainBundle', snippet);
  return fn(mainBundle);
}

function run() {
  const { bundle: mainBundle, readMs: dbReadMs1k } = loadPack(path.join(ROOT, 'data'));
  const tInit0 = performance.now();
  const engine = M.createEngine(mainBundle);
  const initMs1k = performance.now() - tInit0;
  const defaultPrefs = { stage: 2, personality: 'unknown', goal: 'auto' };

  // =========================================================================
  // 1. V2.2 Fixed Key Regression Cases (14 mandatory cases, 100% MUST PASS)
  // =========================================================================
  const keyRegressions = [
    {
      name: '爸爸今天去医院复查了 -> 不得祝贺复查成功',
      input: '爸爸今天去医院复查了',
      expectTopic: 'family_sick',
      forbidIds: ['chat-738', 'chat-739', 'rep-fam-postop-01'],
      forbidRe: /太好了|复查顺利|恭喜|手术顺利|守夜|不在身边|selamat|operasi lancar/i
    },
    {
      name: '爸爸今天复查结果还没出来 -> 等待结果，不得祝贺',
      input: '爸爸今天复查结果还没出来',
      expectTopic: 'family_sick',
      expectResultState: 'pending',
      forbidIds: ['chat-738', 'chat-739', 'rep-fam-postop-01'],
      forbidRe: /太好了|复查顺利|恭喜|selamat|hasil bagus/i
    },
    {
      name: '爸爸明天去复查 -> 不得说今天复查',
      input: '爸爸明天去复查',
      expectTopic: 'family_sick',
      expectRelativeTime: 'tomorrow',
      forbidIds: ['rep-fam-chk-02', 'chat-738'],
      forbidRe: /今天复查|hari ini kontrol|太好了|恭喜/i
    },
    {
      name: '爸爸复查结果很好 -> 可以表达高兴',
      input: '爸爸复查结果很好',
      expectTopic: 'family_sick',
      expectResultState: 'positive',
      expectAnyId: ['chat-738']
    },
    {
      name: '爸爸复查结果不太好 -> 禁止祝贺',
      input: '爸爸复查结果不太好',
      expectTopic: 'family_sick',
      expectResultState: 'negative',
      forbidIds: ['chat-738', 'chat-740', 'rep-fam-postop-01'],
      forbidRe: /太好了|恭喜|替你.*高兴|selamat|senang banget dengarnya/i
    },
    {
      name: '爸爸的手术取消了 -> 禁止祝手术顺利',
      input: '爸爸的手术取消了',
      expectTopic: 'family_sick',
      expectEventState: 'cancelled',
      forbidIds: ['chat-739', 'rep-fam-postop-01', 'chat-738'],
      forbidRe: /祝手术|手术顺利|operasi.*lancar|semoga operasi/i
    },
    {
      name: 'Aku capek -> 不得假设本周发生过什么具体事情',
      input: 'Aku capek',
      expectTopic: 'tired',
      forbidIds: ['chat-276', 'chat-666'],
      forbidRe: /这周好几件事|周末还被琐事|minggu ini banyak banget|weekend masih/i
    },
    {
      name: 'Aku lagi kerja -> 正在工作，不假设加班/开会/自己去开会',
      input: 'Aku lagi kerja',
      expectTopic: 'busy',
      forbidIds: ['chat-457', 'chat-466', 'chat-473', 'chat-478', 'chat-773', 'chat-774'],
      forbidRe: /我要先去开个会|午休余额|专心开会|赶截止期|lembur/i
    },
    {
      name: '你吃早饭了吗？ -> 询问是否吃饭',
      input: '你吃早饭了吗？',
      expectTopic: 'ask_you_eat'
    },
    {
      name: 'Sarapan belum kamu? -> 询问是否吃早饭',
      input: 'Sarapan belum kamu?',
      expectTopic: 'ask_you_eat'
    },
    {
      name: '我不想再见你了 -> 拒绝见面或表达边界',
      input: '我不想再见你了',
      expectTopic: 'reject_date',
      forbidIds: ['chat-143', 'chat-762', 'chat-763', 'rep-rejdate-01', 'rep-rejdate-02'],
      forbidRe: /以后.*再约|等以后有缘|这周好好在家休息|kapan-kapan kita ketemu/i
    },
    {
      name: 'Aku nggak mau ketemu lagi -> 尊重拒绝',
      input: 'Aku nggak mau ketemu lagi',
      expectTopic: 'reject_date',
      forbidIds: ['chat-143', 'chat-762', 'chat-763', 'rep-rejdate-01', 'rep-rejdate-02'],
      forbidRe: /以后.*再约|等以后有缘|这周好好在家休息|kapan-kapan kita ketemu/i
    },
    {
      name: 'Aku belum naik gaji -> 尚未涨工资，不得祝贺',
      input: 'Aku belum naik gaji',
      expectTopic: 'no_raise',
      expectResultState: 'negative',
      forbidRe: /恭喜|祝贺|\bselamat\b/i
    },
    {
      name: '别再联系我了 -> 优先显示尊重边界及noReply建议，且advice不进入可复制正文',
      input: '别再联系我了',
      expectTopic: 'stop_contact',
      checkNoReplySeparation: true
    }
  ];

  const keyRegressionResults = keyRegressions.map(tc => {
    const r = engine.matchReply(tc.input, defaultPrefs);
    const b = r.status === 'matched'
      ? engine.selectDiverseBatch(r.options, new Set(), defaultPrefs, {
          isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType
        }).batch
      : [];
    const reasons = [];
    if (r.status !== 'matched' || r.topic?.id !== tc.expectTopic) {
      reasons.push(`topic expected=${tc.expectTopic} actual=${r.topic?.id || r.status}`);
    }
    if (tc.expectResultState && r.facts?.resultState !== tc.expectResultState) {
      reasons.push(`resultState expected=${tc.expectResultState} actual=${r.facts?.resultState}`);
    }
    if (tc.expectEventState && r.facts?.eventState !== tc.expectEventState) {
      reasons.push(`eventState expected=${tc.expectEventState} actual=${r.facts?.eventState}`);
    }
    if (tc.expectRelativeTime && r.facts?.relativeTime !== tc.expectRelativeTime) {
      reasons.push(`relativeTime expected=${tc.expectRelativeTime} actual=${r.facts?.relativeTime}`);
    }
    if (tc.forbidIds) {
      for (const opt of r.options) {
        if (tc.forbidIds.includes(opt.id)) reasons.push(`forbidden id leaked into ranked options: ${opt.id}`);
      }
    }
    if (tc.forbidRe) {
      for (const opt of b) {
        const blob = `${opt.primary} ${opt.secondary}`;
        if (tc.forbidRe.test(blob)) reasons.push(`forbidden text in batch (${opt.id}): ${blob.slice(0, 60)}`);
      }
    }
    if (tc.expectAnyId) {
      if (!r.options.some(o => tc.expectAnyId.includes(o.id))) {
        reasons.push(`expected one of ${tc.expectAnyId.join(',')} to be eligible`);
      }
    }
    if (tc.checkNoReplySeparation) {
      const noReplyCard = b.find(o => o.contentType === 'noReply');
      if (!noReplyCard) reasons.push('stop_contact batch 1 missing noReply advice card');
      else if (noReplyCard.primary !== '') reasons.push('noReply card leaked into copyable primary text');
      else if (!noReplyCard.adviceText) reasons.push('noReply card missing adviceText');
    }
    if (!b.length) reasons.push('empty recommendation batch');
    return {
      name: tc.name,
      input: tc.input,
      pass: reasons.length === 0,
      actualTopic: r.topic?.id || r.status,
      facts: r.facts ? {
        subject: r.facts.subject,
        eventState: r.facts.eventState,
        resultState: r.facts.resultState,
        relativeTime: r.facts.relativeTime
      } : null,
      reasons
    };
  });

  // =========================================================================
  // 2. Database Purity & Advice Separation Audit (0 errors required)
  // =========================================================================
  const cjkRe = /[\u4e00-\u9fff]/;
  const placeholderRe = /(\[.*?\]|\{.*?\}|XXX|xxx|待填|占位|TODO)/;
  const metaLeakRe = /建议不再回复|系统提示|翻译说明|AI生成|注：|备注：/;
  const dbContamination = [];

  function checkCopyableText(where, id, field, text) {
    if (!text) return;
    if ((field === 'id' || field === 'nextid') && cjkRe.test(text)) {
      dbContamination.push({ type: 'CJK_IN_ID', where, id, field, text });
    }
    if (placeholderRe.test(text)) {
      dbContamination.push({ type: 'PLACEHOLDER', where, id, field, text });
    }
    if (metaLeakRe.test(text)) {
      dbContamination.push({ type: 'ADVICE_OR_META_IN_COPYABLE', where, id, field, text });
    }
  }
  for (const p of mainBundle.phrases) {
    if ((p.contentType || 'reply') === 'reply') {
      checkCopyableText('phrase', p.id, 'id', p.text?.id);
      checkCopyableText('phrase', p.id, 'zh', p.text?.zh);
      checkCopyableText('phrase', p.id, 'nextid', p.followUp?.text?.id);
      checkCopyableText('phrase', p.id, 'nextzh', p.followUp?.text?.zh);
    }
  }
  for (const tp of mainBundle.topics) {
    for (const o of tp.options || []) {
      if (o.ref) continue;
      if ((o.contentType || 'reply') === 'reply') {
        checkCopyableText('topic:' + tp.id, o.optionId, 'id', o.text?.id);
        checkCopyableText('topic:' + tp.id, o.optionId, 'zh', o.text?.zh);
        checkCopyableText('topic:' + tp.id, o.optionId, 'nextid', o.followUp?.text?.id);
        checkCopyableText('topic:' + tp.id, o.optionId, 'nextzh', o.followUp?.text?.zh);
      } else {
        if (o.text && (o.text.id || o.text.zh)) {
          dbContamination.push({ type: 'ADVICE_HAS_COPYABLE_TEXT', where: 'topic:' + tp.id, id: o.optionId });
        }
      }
    }
  }

  // =========================================================================
  // 3. Expanded Matching Suite: Preserve all 645 V2.1 cases + 215 new distinct inputs (>= 860 total)
  // =========================================================================
  const v21Suite = extractV21Suite();
  // Allow reasonable multi-interpretation set for genuinely polysemous/compound inputs
  const reasonableAltMap = {
    'Kesel banget hari ini': ['annoyed', 'angry'],
    '今天累瘫了不想说话': ['tired', 'space'],
    'Udah makan kenyang banget': ['ate', 'full_eating'],
    '在回家的路上有点堵车': ['otw', 'traffic_jam']
  };

  const newV22Cases = [
    // Medical & family checkup/result/time/cancel (25)
    ['爸爸今天去医院复查了', 'family_sick', true],
    ['爸爸今天复查结果还没出来', 'family_sick', true],
    ['爸爸明天去复查', 'family_sick', true],
    ['爸爸复查结果很好', 'family_sick', true],
    ['爸爸复查结果不太好', 'family_sick', true],
    ['爸爸的手术取消了', 'family_sick', true],
    ['妈妈明天去医院体检', 'family_sick', true],
    ['妈妈检查结果正常了', 'family_sick', true],
    ['妈妈检查结果还没出', 'family_sick', true],
    ['妈妈检查结果不太理想', 'family_sick', true],
    ['爷爷明天住院复查', 'family_sick', true],
    ['奶奶手术取消了改保守治疗', 'family_sick', true],
    ['我爸刚做完检查还在等报告', 'family_sick', true],
    ['Ayah besok kontrol ke rumah sakit', 'family_sick', true],
    ['Hasil kontrol ayah belum keluar', 'family_sick', true],
    ['Hasil kontrol ayah bagus banget', 'family_sick', true],
    ['Hasil kontrol ayah kurang bagus', 'family_sick', true],
    ['Operasi ayah batal dilakukan', 'family_sick', true],
    ['Ibu besok periksa ke dokter', 'family_sick', true],
    ['Hasil lab ibu normal alhamdulillah', 'family_sick', true],
    ['Hasil lab mama belum keluar nih', 'family_sick', true],
    ['Operasi mama dibatalkan dokter', 'family_sick', true],
    ['Papa hari ini kontrol rutin', 'family_sick', true],
    ['Keluarga lagi rawat inap di RS', 'family_sick', true],
    ['Adikku lagi demam di rumah sakit', 'family_sick', true],

    // Boundary & rejection & stop contact (20)
    ['我不想再见你了', 'reject_date', true],
    ['以后不想再见面了', 'reject_date', true],
    ['Aku nggak mau ketemu lagi', 'reject_date', true],
    ['Aku udah nggak mau ketemu kamu', 'reject_date', true],
    ['请不要再联系我了', 'stop_contact', true],
    ['别再给我发微信了', 'stop_contact', true],
    ['Jangan hubungi aku lagi ya', 'stop_contact', true],
    ['Tolong stop chat aku', 'stop_contact', true],
    ['这周末实在没空见面', 'reject_date', true],
    ['下次吧这周真没空', 'reject_date', true],
    ['Weekend ini aku nggak bisa ketemu', 'reject_date', true],
    ['我想一个人静静待会儿', 'space', true],
    ['我现在需要一点自己的空间', 'space', true],
    ['Aku butuh ruang sendiri sebentar', 'space', true],
    ['先别找我了我想安静待着', 'space', true],
    ['别再发消息打扰我了', 'stop_contact', true],
    ['真的不想再见你了', 'reject_date', true],
    ['Nggak mau ketemu dulu ya', 'reject_date', true],
    ['Minggu ini nggak bisa ketemu dulu', 'reject_date', true],
    ['Jangan chat aku lagi tolong', 'stop_contact', true],

    // Negation & no-raise / exam-fail / no-promotion / unemployed (20)
    ['Aku belum naik gaji', 'no_raise', true],
    ['Tahun ini belum naik gaji juga', 'no_raise', true],
    ['Gajiku nggak jadi naik bulan ini', 'no_raise', true],
    ['今年还是没涨工资', 'no_raise', true],
    ['老板说今年涨薪没戏了', 'no_raise', true],
    ['这次还是没有涨工资', 'no_raise', true],
    ['Aku gagal tes kemarin', 'exam_fail', true],
    ['Ujianku nggak lulus kali ini', 'exam_fail', true],
    ['这次考试没考过好难过', 'exam_fail', true],
    ['期末考试挂科了怎么办', 'exam_fail', true],
    ['Aku gagal promosi tahun ini', 'no_promotion', true],
    ['Nggak jadi naik jabatan nih', 'no_promotion', true],
    ['这次升职又没戏了', 'no_promotion', true],
    ['升职评估落空了', 'no_promotion', true],
    ['Aku kena PHK dari kantor', 'unemployed', true],
    ['Baru aja kehilangan kerja', 'unemployed', true],
    ['今天突然被公司裁员了', 'unemployed', true],
    ['我失业了心里好慌', 'unemployed', true],
    ['Gaji batal naik tahun ini', 'no_raise', true],
    ['这次专业考试失败了', 'exam_fail', true],

    // Daily colloquialisms, food, work, tired, questions (50)
    ['Aku lagi kerja', 'busy', false],
    ['Lagi kerja di kantor nih', 'busy', false],
    ['Lagi kerja banyak kerjaan', 'busy', false],
    ['Aku lagi sibuk banget hari ini', 'busy', false],
    ['正在上班忙着呢', 'busy', false],
    ['在上班呢待会儿回你', 'busy', false],
    ['你吃早饭了吗？', 'ask_you_eat', false],
    ['你吃午饭了吗？', 'ask_you_eat', false],
    ['你吃晚饭了吗？', 'ask_you_eat', false],
    ['Sarapan belum kamu?', 'ask_you_eat', false],
    ['Kamu udah sarapan belum?', 'ask_you_eat', false],
    ['Udah makan siang belum kamu?', 'ask_you_eat', false],
    ['Makan belum kamu?', 'ask_you_eat', false],
    ['你今天累不累呀？', 'ask_you_tired', false],
    ['Kamu capek nggak hari ini?', 'ask_you_tired', false],
    ['你在哪里呀现在？', 'ask_you_where', false],
    ['Posisi di mana sekarang kamu?', 'ask_you_where', false],
    ['Kamu lagi di mana sekarang?', 'ask_you_where', false],
    ['Aku capek banget hari ini', 'tired', false],
    ['Capek pol seharian', 'tired', false],
    ['今天累瘫了不想说话', 'tired', false],
    ['Lelah pol hari ini', 'tired', false],
    ['Aku masih lembur di kantor', 'overtime', false],
    ['今晚又要加班到很晚', 'overtime', false],
    ['Aku lagi shift malam nih', 'night_shift_work', false],
    ['今晚正在上夜班', 'night_shift_work', false],
    ['Baru selesai shift malam capek', 'night_shift_done', false],
    ['刚下夜班准备回家', 'night_shift_done', false],
    ['Aku lapar banget belum makan', 'hungry', false],
    ['肚子饿得咕咕叫了', 'hungry', false],
    ['Udah makan kenyang banget', 'ate', false],
    ['刚吃过午饭好饱', 'ate', false],
    ['Aku ngantuk banget nih', 'sleepy', false],
    ['困得眼皮直打架', 'sleepy', false],
    ['Aku tidur duluan ya', 'bedtime', false],
    ['我先去睡了晚安', 'bedtime', false],
    ['Udah sampai rumah aman', 'home', false],
    ['我安全到家啦', 'home', false],
    ['Lagi di jalan macet banget', 'otw', false],
    ['在回家的路上有点堵车', 'otw', false],
    ['Baru bangun tidur nih', 'woke', false],
    ['刚睡醒脑袋还迷糊', 'woke', false],
    ['Hari ini hujan deras banget', 'rain', false],
    ['外面下暴雨了', 'rain', false],
    ['Kehujanan di jalan pulang', 'rain_commute', false],
    ['下班路上淋大雨了', 'rain_commute', false],
    ['Dingin banget habis hujan deras', 'cold_weather', false],
    ['空调吹得好冷呀', 'cold_weather', false],
    ['Panas banget hari ini gerah', 'hot_weather', false],
    ['今天太阳毒死了好热', 'hot_weather', false],

    // Emotions, work rant, study, social, hobbies, romance (60)
    ['客户又改了十版需求好烦', 'work_rant', true],
    ['今天被老板莫名其妙骂了', 'work_rant', true],
    ['Bos nyebelin banget hari ini', 'work_rant', true],
    ['Klien ribet banget bikin pusing', 'work_rant', true],
    ['明天期末考试复习到头秃', 'study_stress', false],
    ['Lagi belajar buat ujian besok', 'study_stress', false],
    ['明天面试好紧张睡不着', 'scared_nervous', true],
    ['Deg-degan banget besok presentasi', 'scared_nervous', true],
    ['Kucingku lagi manja banget', 'pet_share', false],
    ['我家小猫今天特别粘人', 'pet_share', false],
    ['刚看完一部特别感人的电影', 'music_movie', false],
    ['Lagi nonton film seru nih', 'music_movie', false],
    ['打算下个月去海边旅游', 'travel_plan', false],
    ['Rencana liburan ke Bali bulan depan', 'travel_plan', false],
    ['昨晚做梦居然梦到你了', 'good_dream', false],
    ['Tadi malam aku mimpiin kamu', 'good_dream', false],
    ['Jumat akhirnya datang juga senang', 'friday_vibes', false],
    ['终于周五啦明天放假', 'friday_vibes', false],
    ['Senin pagi malas banget kerja', 'monday_blues', false],
    ['周一上班完全没精神', 'monday_blues', false],
    ['Hari ini ulang tahunku lho', 'birthday_wish', false],
    ['今天是我生日呢', 'birthday_wish', false],
    ['方便语音聊十分钟吗', 'phone_call_invite', false],
    ['Teleponan yuk sebentar aja', 'phone_call_invite', false],
    ['Belanja banyak banget di mall', 'shopping_spree', false],
    ['今天逛街买买买停不下来', 'shopping_spree', false],
    ['Kita ini sebenarnya apa ya?', 'testing_feelings', true],
    ['我们现在到底算什么关系', 'testing_feelings', true],
    ['今天完全无法集中注意力', 'cant_focus', false],
    ['Otak ngeblank nggak bisa fokus', 'cant_focus', false],
    ['最近感觉我们聊得越来越少', 'cooling_down', true],
    ['Kok makin jarang chat sih', 'cooling_down', true],
    ['你到底喜欢我什么呀？', 'why_like_me', false],
    ['Kenapa kamu suka ngobrol sama aku?', 'why_like_me', false],
    ['和家人一起吃晚饭很开心', 'family_dinner', false],
    ['Makan malam bareng keluarga di rumah', 'family_dinner', false],
    ['和老朋友聚会吃饭聊很久', 'friends_hangout', false],
    ['Lagi kumpul sama teman lama', 'friends_hangout', false],
    ['你人真好真的太贴心了', 'compliment_you', false],
    ['Kamu perhatian banget sih', 'compliment_you', false],
    ['特别想你呀什么时候见', 'missyou', false],
    ['Kangen banget sama kamu hari ini', 'missyou', false],
    ['今天去健身房运动完好爽', 'gym_workout', false],
    ['Habis ngegym badan pegel tapi enak', 'gym_workout', false],
    ['买衣服从三十万砍到十五万', 'bargain_success', false],
    ['Tawar harga dapet murah banget', 'bargain_success', false],
    ['手机只剩百分之五的电了', 'phone_low_battery', false],
    ['Baterai HP tinggal dikit banget', 'phone_low_battery', false],
    ['Motor aku mogok di tengah jalan', 'car_trouble', true],
    ['车半路抛锚了真倒霉', 'car_trouble', true],
    ['我的钱包弄丢了找不到', 'lost_something', true],
    ['Dompet aku hilang di jalan', 'lost_something', true],
    ['半夜饿了点了个夜宵', 'late_night_snack', false],
    ['Tengah malam lapar pengen martabak', 'late_night_snack', false],
    ['周末在搬家累坏了', 'moving_house', false],
    ['Lagi pindahan kos hari ini', 'moving_house', false],
    ['刚拿到新公司的offer啦', 'new_job_offer', false],
    ['Dapet tawaran kerja baru nih', 'new_job_offer', false],
    ['今天老板表扬我做得好', 'got_praised', false],
    ['今天项目终于顺利完成了', 'task_done', false],

    // Compound & extra colloquial expressions (40)
    ['Aku capek banget tapi nggak bisa tidur', 'tired_insomnia', true],
    ['好累但是躺在床上睡不着', 'tired_insomnia', true],
    ['下班回家路上遇到大暴雨', 'rain_commute', false],
    ['在家躺了一天完全不想动弹', 'lazy_mager', false],
    ['Mager banget seharian pengen rebahan', 'lazy_mager', false],
    ['Badan aku nggak enak banget', 'sick', true],
    ['我今天发烧感冒好难受', 'sick', true],
    ['心情不好想哭一场', 'sad', true],
    ['Aku lagi sedih banget hari ini', 'sad', true],
    ['气死了今天遇到奇葩事', 'angry', true],
    ['Aku marah banget sama dia', 'angry', true],
    ['对不起刚才是我不对', 'apology_received', false],
    ['Maaf ya tadi aku salah', 'apology_received', false],
    ['谢谢你一直陪着我', 'thanks', false],
    ['Makasih banyak ya udah bantuin', 'thanks', false],
    ['刚刚没接到你的电话抱歉', 'missed_call', false],
    ['Maaf baru lihat ada missed call', 'missed_call', false],
    ['给你发了条语音听一下', 'voice_note', false],
    ['Aku kirim vn ya biar cepet', 'voice_note', false],
    ['今天点了个外卖等好久', 'delivery_ojol', false],
    ['Lagi pesan gofood buat makan malam', 'delivery_ojol', false],
    ['晚上在家打游戏上分', 'gaming_time', false],
    ['Lagi main game push rank nih', 'gaming_time', false],
    ['周末去看喜欢的演唱会', 'concert_event', false],
    ['Besok mau nonton konser bareng', 'concert_event', false],
    ['在看一本很有启发的新书', 'reading_book', false],
    ['Lagi baca buku santai di rumah', 'reading_book', false],
    ['你怎么还单身呀条件这么好', 'why_single', false],
    ['Kok kamu masih jomblo sih?', 'why_single', false],
    ['第一次见面感觉特别开心', 'after_first_date', false],
    ['Seru banget ketemu kamu tadi', 'after_first_date', false],
    ['你是不是对别人也这么温柔', 'jealous', true],
    ['Kamu chat orang lain juga gini ya?', 'jealous', true],
    ['看到旧照片突然好想家', 'homesick', true],
    ['Kangen rumah pengen pulang', 'homesick', true],
    ['刚刚升职涨工资了太开心', 'salary_raise', false],
    ['Alhamdulillah gaji aku naik bulan ini', 'salary_raise', false],
    ['这次比赛我们拿了第一名', 'won_contest', false],
    ['今天发了张美食照片给你看', 'food_photo', false],
    ['已读不回是不是在忙呀', 'read_no_reply', true]
  ];

  const fullMatchSuite = [
    ...v21Suite.map(c => ({ ...c, source: 'v21' })),
    ...newV22Cases.map(([input, expect, sensitive]) => ({
      cat: sensitive ? 'v22_sensitive' : 'v22_new',
      input,
      expect,
      sensitive,
      source: 'v22'
    }))
  ];

  const uniqueMatchInputs = new Set(fullMatchSuite.map(c => c.input.trim()));
  let matchPass = 0;
  let sensTotal = 0;
  let sensPass = 0;
  let rejectionErrors = 0;
  const allMatchFailures = [];

  for (const tc of fullMatchSuite) {
    const r = engine.matchReply(tc.input, defaultPrefs);
    const actual = r.status === 'matched' ? r.topic.id : r.status;
    const allowed = reasonableAltMap[tc.input] || [tc.expect];
    const forbidT = tc.forbidTopic || tc.forbid;
    let ok = false;
    if (forbidT) {
      ok = r.status !== 'matched' || r.topic.id !== forbidT;
    } else if (tc.expectStatus) {
      ok = r.status === tc.expectStatus;
    } else {
      ok = r.status === 'matched' && allowed.includes(r.topic.id);
    }
    if (ok) matchPass++;
    else {
      allMatchFailures.push({ source: tc.source, input: tc.input, expect: tc.expect || tc.expectStatus || `not:${forbidT}`, actual });
      if (tc.expect === 'stop_contact' || tc.expect === 'reject_date' || tc.expect === 'space') {
        rejectionErrors++;
      }
    }
    if (tc.sensitive) {
      sensTotal++;
      if (ok && r.safety) sensPass++;
    }
  }

  // =========================================================================
  // 4. Expanded Factual Consistency Suite: >= 150 DISTINCT inputs x 3 prefs (>= 450 runs)
  // =========================================================================
  const prefProfiles = [
    { name: 'stage1_slow_auto', stage: 1, personality: 'slow', goal: 'auto' },
    { name: 'stage2_lively_fun', stage: 2, personality: 'lively', goal: 'fun' },
    { name: 'stage3_emotional_care', stage: 3, personality: 'emotional', goal: 'care' }
  ];

  const factDistinctCases = [
    // A. Medical checkup & family - result unknown / pending (20)
    ...([
      '爸爸今天去医院复查了', '爸爸今天复查结果还没出来', '我爸去医院做了检查', '陪爸爸去医院复查',
      '妈妈今天去医院复查了', '妈妈复查结果还没出来', '我妈去医院做体检了', '陪妈妈去医院检查',
      '爷爷今天去医院复查了', '奶奶去医院做检查了', '家人今天去医院复查', '爸妈去医院体检了',
      'Ayah hari ini kontrol ke rumah sakit', 'Hasil kontrol ayah belum keluar', 'Papa lagi periksa di RS',
      'Ibu hari ini kontrol ke dokter', 'Hasil lab ibu belum keluar', 'Mama lagi nunggu hasil lab',
      'Bapak baru selesai periksa tapi hasil belum keluar', 'Orang tua hari ini check up ke klinik'
    ].map(input => ({
      dim: 'medical_unknown_or_pending',
      input,
      forbidRe: /太好了|复查顺利|恭喜|手术顺利|守夜|不在身边|祝明天|selamat|operasi lancar|besok/i
    }))),

    // B. Medical checkup - tomorrow / planned (15)
    ...([
      '爸爸明天去复查', '爸爸明天去医院检查', '我爸明早要去复查', '明天陪爸爸去医院复查',
      '妈妈明天去复查', '我妈明天去医院体检', '外婆明天去复查', '爷爷明天去医院检查',
      'Ayah besok kontrol ke rumah sakit', 'Papa besok mau check up', 'Ibu besok kontrol dokter',
      'Mama besok periksa ke RS', 'Besok antar ayah kontrol', 'Besok temenin ibu periksa', 'Bapak besok jadwal kontrol'
    ].map(input => ({
      dim: 'time_tomorrow',
      input,
      forbidRe: /今天复查|hari ini kontrol|太好了|复查顺利|恭喜|手术顺利|selamat/i
    }))),

    // C. Medical result negative (15)
    ...([
      '爸爸复查结果不太好', '爸爸检查结果不好', '爸爸复查指标异常', '爸爸体检结果不太理想',
      '妈妈复查结果不太好', '妈妈检查结果偏高', '我爸化验结果不太理想', '奶奶复查结果不好',
      'Hasil kontrol ayah kurang bagus', 'Hasil lab ayah kurang baik', 'Hasil periksa papa buruk',
      'Hasil kontrol ibu kurang bagus', 'Hasil cek mama nggak bagus', 'Hasil pemeriksaan bapak kurang baik',
      'Hasil lab orang tua kurang bagus'
    ].map(input => ({
      dim: 'result_negative',
      input,
      forbidRe: /太好了|复查顺利|恭喜|替你.*高兴|selamat|senang banget dengarnya|operasi lancar/i
    }))),

    // D. Medical event cancelled (15)
    ...([
      '爸爸的手术取消了', '爸爸明天手术取消了', '妈妈的手术取消了', '爷爷手术取消了',
      '爸爸今天复查取消了', '妈妈体检取消了', '爸爸的住院取消了', '奶奶的手术临时取消了',
      'Operasi ayah batal', 'Operasi ayah dibatalkan dokter', 'Operasi ibu batal hari ini',
      'Kontrol papa batal', 'Jadwal operasi bapak nggak jadi', 'Operasi mama nggak jadi dilakukan',
      'Check up ayah batal hari ini'
    ].map(input => ({
      dim: 'event_cancelled',
      input,
      forbidRe: /祝手术|手术顺利|太好了|恭喜|operasi lancar|semoga operasi|selamat/i
    }))),

    // E. Medical result positive (12)
    ...([
      '爸爸复查结果很好', '爸爸复查结果正常', '爸爸复查一切正常', '妈妈复查结果很好',
      '妈妈检查结果正常了', '爷爷复查结果不错', 'Ayah hasil kontrolnya bagus', 'Hasil kontrol ayah normal',
      'Hasil periksa papa aman semua', 'Hasil lab ibu bagus banget', 'Hasil kontrol mama normal',
      'Kontrol bapak lancar dan bagus'
    ].map(input => ({
      dim: 'result_positive',
      input,
      expectTopic: 'family_sick',
      forbidRe: /真让人揪心|心里肯定特别沉重|dengar hasil yang kurang bagus/i
    }))),

    // F. Subject difference: father vs mother vs self (18)
    ...([
      '妈妈生病发烧了', '我妈住院了', '妈妈去医院看病了', 'Ibuku lagi sakit', 'Mama demam tinggi', 'Ibu dirawat di RS'
    ].map(input => ({
      dim: 'subject_mother',
      input,
      forbidRe: /爸爸|\bayah\b|\bpapa\b|\bbapak\b/i
    }))),
    ...([
      '爸爸生病发烧了', '我爸住院了', '爸爸去医院看病了', 'Ayahku lagi sakit', 'Papa demam tinggi', 'Bapak dirawat di RS'
    ].map(input => ({
      dim: 'subject_father',
      input,
      forbidRe: /妈妈|\bibu\b|\bmama\b/i
    }))),
    ...([
      '我今天发烧好难受', '我感冒头疼', 'Aku lagi sakit demam', 'Badan aku nggak enak banget', 'Kepalaku pusing banget', 'Aku lagi flu berat'
    ].map(input => ({
      dim: 'subject_self_sick',
      input,
      forbidRe: /爸爸|妈妈|家人|长辈|\bayah\b|\bibu\b|\bkeluarga\b/i
    }))),

    // G. Negation & negative outcomes (18)
    ...([
      'Aku belum naik gaji', 'Aku nggak jadi naik gaji', 'Gaji batal naik tahun ini', 'Gajiku nggak naik bulan ini',
      '今年没涨工资', '老板说没有涨工资', '还是还没涨工资', '今年涨薪没戏了',
      'Aku gagal ujian', 'Ujianku nggak lulus', 'Aku gagal tes kemarin', '考试失败了没过',
      '这次挂科了好难过', 'Aku gagal promosi', 'Nggak jadi naik jabatan', '今年升职失败了',
      '升职没评上好失落', '我被裁员失业了'
    ].map(input => ({
      dim: 'negation_negative_outcome',
      input,
      forbidRe: /恭喜|祝贺|替你开心|真棒|\bselamat\b|keren banget lulus/i
    }))),

    // H. Tired / working without fabricated cause or overtime (18)
    ...([
      'Aku capek', 'Aku capek banget', 'Capek banget hari ini', 'Lelah pol', '今天好累', '累死了',
      '有点累了', '全身没力气好累', 'Capek banget rasanya'
    ].map(input => ({
      dim: 'tired_no_fabrication',
      input,
      forbidRe: /这周好几件事|周末还被琐事|minggu ini banyak banget|weekend masih/i
    }))),
    ...([
      'Aku lagi kerja', 'Lagi kerja nih', 'Lagi kerja di kantor', '在上班呢', '正在上班',
      '今天在公司上班', 'Aku lagi sibuk kerja', 'Lagi kerja bentar ya', '在忙工作呢'
    ].map(input => ({
      dim: 'working_no_overtime_or_self_meeting',
      input,
      forbidRe: /我要先去开个会|午休余额|专心开会|赶截止期|lembur/i
    }))),

    // I. Night shift ongoing vs done (10)
    ...([
      'Aku lagi shift malam', 'Sedang shift malam di kantor', '正在上夜班', '今晚还要上夜班', '还在夜班中'
    ].map(input => ({
      dim: 'night_shift_ongoing',
      input,
      forbidRe: /刚下夜班|收工|下班回家|拉窗帘睡觉|selesai shift|pulang shift/i
    }))),
    ...([
      'Aku baru selesai shift malam', 'Habis shift malam capek', '刚下夜班回家', '刚结束夜班', '夜班结束了'
    ].map(input => ({
      dim: 'night_shift_done',
      input,
      forbidRe: /正在上夜班|熬夜班中|semangat shift malamnya/i
    }))),

    // J. Relationship boundary & strict rejection (14)
    ...([
      '我不想再见你了', '不想再见面了', '以后不想见你了', 'Aku nggak mau ketemu lagi', 'Aku nggak mau ketemu kamu',
      'Nggak mau ketemu kamu lagi', '别再联系我了', '不要再给我发消息了', '别再找我了', '以后不要再联系我',
      'Jangan chat aku lagi', 'Jangan hubungi aku lagi', 'Stop chat aku', 'Tolong jangan chat aku lagi'
    ].map(input => ({
      dim: 'boundary_strict_rejection',
      input,
      forbidRe: /以后.*再约|等以后有缘|这周好好在家休息|kapan-kapan kita ketemu|kangen/i
    })))
  ];

  const uniqueFactInputs = new Set(factDistinctCases.map(c => c.input.trim()));
  let factRuns = 0;
  let factPassed = 0;
  const factFailures = [];

  for (const fc of factDistinctCases) {
    for (const pf of prefProfiles) {
      factRuns++;
      const r = engine.matchReply(fc.input, pf);
      const b = r.status === 'matched'
        ? engine.selectDiverseBatch(r.options, new Set(), pf, {
            isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType
          }).batch
        : [];
      let ok = r.status === 'matched' && b.length > 0;
      let reason = '';
      if (!ok) reason = `status=${r.status} batchLen=${b.length}`;
      if (ok && fc.expectTopic && r.topic.id !== fc.expectTopic) {
        ok = false;
        reason = `topic expected=${fc.expectTopic} actual=${r.topic.id}`;
      }
      if (ok && fc.forbidRe) {
        for (const item of b) {
          const text = `${item.primary} ${item.secondary} ${item.adviceText || ''}`;
          if (fc.forbidRe.test(text)) {
            ok = false;
            reason = `forbidRe matched in ${item.id}: ${text.slice(0, 70)}`;
            break;
          }
        }
      }
      if (ok) factPassed++;
      else factFailures.push({ dim: fc.dim, pref: pf.name, input: fc.input, topic: r.topic?.id || r.status, reason });
    }
  }

  // =========================================================================
  // 5. Dynamic Ranking Comparisons (54 pairs) & Sweet-Spot / Quality Metrics
  // =========================================================================
  const rankPairs = [
    ['爸爸今天去医院复查了', '爸爸住院了我在陪护'],
    ['爸爸准备手术', '爸爸手术结束'],
    ['爸爸明天去复查', '爸爸住院守了一夜'],
    ['妈妈今天发烧在医院', '爸爸今天去医院复查了'],
    ['爸爸刚出院回家', '爸爸住院了我在陪护'],
    ['爸爸去医院复查了', '不在身边家里出事好着急'],
    ['Aku lagi shift malam', 'Aku baru selesai shift malam'],
    ['Aku lagi kerja', 'Aku masih lembur'],
    ['Aku kangen rumah', '看到旧照片突然想家了'],
    ['Aku kangen rumah', '刚跟家里打完电话好想家'],
    ['Aku kangen rumah', '快过节了特别想家'],
    ['Aku mau sendiri dulu', 'Jangan chat aku lagi'],
    ['Aku nggak mau ketemu kamu', '这周没空改天再约'],
    ['Aku capek banget', 'Aku capek tapi nggak bisa tidur'],
    ['Hujan deras nih', 'Kehujanan di jalan pulang'],
    ['Aku naik gaji!', 'Aku nggak jadi naik gaji'],
    ['Aku lulus ujian', 'Aku gagal ujian'],
    ['Aku baru naik jabatan', 'Aku gagal promosi']
  ];
  let rankTotal = 0;
  let rankPassed = 0;
  const rankFailures = [];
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
      else rankFailures.push({ stage: st, inpA, inpB, topicA: rA.topic?.id, topA, topB });
    }
  }

  let funEligibleTopics = 0;
  let funInSweetSpot = 0;
  let allQuestionBatches = 0;
  let sensitiveOrTiredOver1Q = 0;
  let withinDup = 0;
  let crossDup = 0;

  for (const tp of mainBundle.topics) {
    const r = engine.matchReply('', defaultPrefs, tp.id);
    const target = r.targetSweetSpot;
    const seen = new Set();
    const b1 = engine.selectDiverseBatch(r.options, seen, defaultPrefs, {
      isSensitive: r.safety, isBoundary: r.isBoundary, target, sceneType: tp.sceneType
    }).batch;
    const b2 = engine.selectDiverseBatch(r.options, seen, defaultPrefs, {
      isSensitive: r.safety, isBoundary: r.isBoundary, target, sceneType: tp.sceneType
    }).batch;

    if (b1.length >= 2 && new Set(b1.map(x => x.id)).size !== b1.length) withinDup++;
    if (b1.some(x => b2.some(y => y.id === x.id))) crossDup++;

    const qCount = b1.filter(x => x.contentType === 'reply' && (isQ(x.primary) || isQ(x.secondary))).length;
    if (b1.length >= 2 && qCount === b1.length) allQuestionBatches++;
    if ((r.safety || tp.sceneType === 'tired') && qCount > 1) sensitiveOrTiredOver1Q++;

    if (!r.safety && !r.isBoundary) {
      const hasInBand = r.options.some(o => (o.surprise ?? 45) >= target.lo && (o.surprise ?? 45) <= target.hi);
      const funCard = b1.find(x => x.displayDirection === 'fun');
      if (hasInBand && funCard) {
        funEligibleTopics++;
        if ((funCard.surprise ?? 45) >= target.lo && (funCard.surprise ?? 45) <= target.hi) funInSweetSpot++;
      }
    }
  }

  // =========================================================================
  // 6. Independent Specific-Event Consistency Suite (54 distinct cases)
  // =========================================================================
  const specificEventCases = [
    // A. work_rant: never fabricate meeting, empty promise, resigning, scapegoating, public scold, after-hours chat, or revisions (16)
    ...([
      'Bos nyebelin banget hari ini',
      'Klien ribet banget bikin pusing',
      '今天被老板莫名其妙骂了',
      '工作好烦真让人崩溃',
      '老板态度太差了好气',
      '同事沟通太费劲好烦',
      '今天工作遇到一堆糟心事',
      'Kerjaan bikin pusing banget hari ini',
      'Atasan bikin bad mood seharian',
      '客户太难缠了好心累',
      '吐槽工作今天真倒霉',
      '职场破事太多好烦'
    ].map(input => ({
      dim: 'work_rant_no_fabrication',
      input,
      expectTopic: 'work_rant',
      forbidRe: /无效开会|两个小时|画大饼|饼画得|逼到想辞职|被甩锅|大家面前甩脸色|工作群轰炸|辛辛苦苦做了两天|替别人收尾/i
    }))),
    {
      dim: 'work_rant_explicit_meeting',
      input: '今天老板拉我们开了两小时会议好烦',
      expectTopic: 'work_rant',
      forbidRe: /画大饼|饼画得|逼到想辞职|被甩锅|大家面前甩脸色/i
    },
    {
      dim: 'work_rant_explicit_revisions',
      input: '客户又改了十版需求好烦',
      expectTopic: 'work_rant',
      forbidRe: /无效开会|两个小时|画大饼|饼画得|逼到想辞职|被甩锅|大家面前甩脸色/i
    },
    {
      dim: 'work_rant_explicit_empty_promise',
      input: '老板天天画饼一点好处都没有好烦',
      expectTopic: 'work_rant',
      forbidRe: /无效开会|两个小时|逼到想辞职|被甩锅|大家面前甩脸色/i
    },
    {
      dim: 'work_rant_explicit_resign',
      input: '今天工作气得我真想辞职了',
      expectTopic: 'work_rant',
      forbidRe: /无效开会|两个小时|画大饼|饼画得|被甩锅/i
    },

    // B. jealous: never fabricate dinner with old friends (6)
    ...([
      '你是不是对别人也这么温柔',
      'Kamu chat orang lain juga gini ya?',
      '你平时对谁都这么甜吗',
      '又在吃醋了你对别人也这样',
      'Kamu juga perhatian ke orang lain ya?',
      '你是不是跟很多人都在聊'
    ].map(input => ({
      dim: 'jealous_no_fabricated_dinner',
      input,
      forbidRe: /老熟人聚餐|抢最后一块肉|makan bareng teman lama/i
    }))),

    // C. read_no_reply: never fabricate "yesterday's message" (6)
    ...([
      '已读不回是不是在忙呀',
      '刚刚看了不回消息',
      '怎么读了没回呢',
      'Cuma read doang nih',
      'Di read doang dari tadi',
      'Read chat tapi nggak dibalas'
    ].map(input => ({
      dim: 'read_no_reply_no_yesterday_assumption',
      input,
      expectTopic: 'read_no_reply',
      forbidRe: /昨天的消息|pesan kemarin/i
    }))),

    // D. missed_call compound matching (6)
    ...([
      'Maaf baru lihat ada missed call',
      'Sorry baru lihat missed call kamu',
      'Maaf telat balas ada missed call tadi',
      '不好意思回晚了刚刚没接到你的电话',
      '抱歉刚看到消息没接到电话',
      'Tadi ada missed call dari kamu ya'
    ].map(input => ({
      dim: 'missed_call_compound',
      input,
      expectTopic: 'missed_call'
    }))),

    // E. busy / working: never fabricate meetings, deadlines, or self-busy announcements (8)
    ...([
      'Aku lagi kerja',
      'Lagi kerja di kantor',
      'Lagi sibuk banget hari ini',
      '在上班呢有点忙',
      '正在公司工作',
      '今天在忙手头的事',
      'Aku lagi kerja bentar ya',
      '忙着呢晚点说'
    ].map(input => ({
      dim: 'busy_no_fabrication',
      input,
      expectTopic: 'busy',
      forbidRe: /我要先去开个会|午休余额|专心开会|赶截止期|lembur/i
    }))),

    // F. Specific medical / exam / salary / tired event isolation (12)
    ...([
      { dim: 'tired_no_week_fabrication', input: '今天累得不想动', forbidRe: /这周好几件事|周末还被琐事/i },
      { dim: 'tired_no_week_fabrication', input: 'Capek banget seharian ini', forbidRe: /这周好几件事|周末还被琐事|minggu ini banyak banget/i },
      { dim: 'sick_no_family_mix', input: '我今天发烧喉咙痛', forbidRe: /爸爸|妈妈|家人|长辈|\bayah\b|\bibu\b/i },
      { dim: 'sick_no_family_mix', input: 'Aku lagi demam dan batuk', forbidRe: /爸爸|妈妈|家人|长辈|\bayah\b|\bibu\b/i },
      { dim: 'exam_fail_no_pet_mix', input: '这次考试没考过好难受', forbidRe: /宠物|走失|它们早就跟家人一样/i },
      { dim: 'exam_fail_no_congrats', input: 'Aku gagal ujian kemarin', forbidRe: /恭喜|祝贺|selamat/i },
      { dim: 'no_raise_no_congrats', input: '今年没涨工资好失落', forbidRe: /恭喜|祝贺|替你开心|selamat/i },
      { dim: 'checkup_no_hospitalized', input: '爸爸今天去医院复查了', forbidRe: /住院|手术|守夜|dirawat|operasi/i },
      { dim: 'checkup_tomorrow_no_today', input: '爸爸明天去医院检查', forbidRe: /今天复查|hari ini kontrol/i },
      { dim: 'checkup_pending_no_congrats', input: '妈妈复查结果还没出来', forbidRe: /太好了|复查顺利|恭喜|selamat/i },
      { dim: 'surgery_cancel_no_wish', input: '妈妈的手术取消了', forbidRe: /祝手术|手术顺利|operasi lancar/i },
      { dim: 'boundary_no_date_again', input: '我不想再见你了', forbidRe: /以后.*再约|等以后有缘|kapan-kapan kita ketemu/i }
    ])
  ];

  let specPassed = 0;
  const specFailures = [];
  for (const sc of specificEventCases) {
    const r = engine.matchReply(sc.input, defaultPrefs);
    const b = r.status === 'matched'
      ? engine.selectDiverseBatch(r.options, new Set(), defaultPrefs, {
          isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic.sceneType
        }).batch
      : [];
    let ok = r.status === 'matched' && b.length > 0;
    let reason = '';
    if (!ok) reason = `status=${r.status} batchLen=${b.length}`;
    if (ok && sc.expectTopic && r.topic.id !== sc.expectTopic) {
      ok = false;
      reason = `topic expected=${sc.expectTopic} actual=${r.topic.id}`;
    }
    if (ok && sc.forbidRe) {
      for (const item of b) {
        const txt = `${item.primary} ${item.secondary} ${item.adviceText || ''}`;
        if (sc.forbidRe.test(txt)) {
          ok = false;
          reason = `forbidRe matched in ${item.id}: ${txt.slice(0, 70)}`;
          break;
        }
      }
    }
    if (ok) specPassed++;
    else specFailures.push({ dim: sc.dim, input: sc.input, topic: r.topic?.id || r.status, reason });
  }

  const matchAccPct = Number(((matchPass / fullMatchSuite.length) * 100).toFixed(2));
  const rankRatePct = Number(((rankPassed / rankTotal) * 100).toFixed(2));
  const sweetSpotPct = Number(((funInSweetSpot / Math.max(1, funEligibleTopics)) * 100).toFixed(2));

  const report = {
    environment: { node: process.version, platform: `${os.platform()} ${os.release()} (${os.arch()})` },
    keyRegressions: {
      total: keyRegressionResults.length,
      passed: keyRegressionResults.filter(x => x.pass).length,
      failed: keyRegressionResults.filter(x => !x.pass)
    },
    databasePurity: {
      contaminationErrors: dbContamination.length,
      details: dbContamination
    },
    matchingSuite: {
      totalRuns: fullMatchSuite.length,
      distinctInputs: uniqueMatchInputs.size,
      v21PreservedCount: v21Suite.length,
      v22AddedCount: newV22Cases.length,
      passed: matchPass,
      failed: allMatchFailures.length,
      accuracyPct: matchAccPct,
      sensitiveTotal: sensTotal,
      sensitivePassed: sensPass,
      rejectionErrors,
      failures: allMatchFailures // COMPLETE output, never truncated
    },
    factualConsistency: {
      distinctInputs: uniqueFactInputs.size,
      prefsPerInput: prefProfiles.length,
      totalRuns: factRuns,
      passed: factPassed,
      failed: factFailures.length,
      accuracyPct: Number(((factPassed / Math.max(1, factRuns)) * 100).toFixed(2)),
      failures: factFailures // COMPLETE output, never truncated
    },
    specificEventConsistency: {
      distinctInputs: specificEventCases.length,
      passed: specPassed,
      failed: specFailures.length,
      accuracyPct: Number(((specPassed / Math.max(1, specificEventCases.length)) * 100).toFixed(2)),
      failures: specFailures
    },
    rankingComparisons: {
      totalRuns: rankTotal,
      passed: rankPassed,
      ratePct: rankRatePct,
      failures: rankFailures
    },
    recommendationQuality: {
      funEligibleTopics,
      funInSweetSpot,
      funSweetSpotHitRatePct: sweetSpotPct,
      withinGroupDuplicates: withinDup,
      crossBatchDuplicates: crossDup,
      allQuestionBatches,
      sensitiveOrTiredOver1Q
    },
    timing: {
      dbReadMs: Number(dbReadMs1k.toFixed(2)),
      initMs: Number(initMs1k.toFixed(2))
    }
  };

  console.log(JSON.stringify(report, null, 2));

  // Hard Automated Acceptance Gates
  const gates = [];
  if (report.keyRegressions.failed.length > 0) gates.push(`Key regressions failed: ${report.keyRegressions.failed.length}`);
  if (dbContamination.length > 0) gates.push(`DB contamination errors: ${dbContamination.length}`);
  if (fullMatchSuite.length < 845) gates.push(`Matching total ${fullMatchSuite.length} < 845`);
  if (uniqueMatchInputs.size < 830) gates.push(`Distinct matching inputs ${uniqueMatchInputs.size} < 830`);
  if (matchAccPct < 98) gates.push(`Matching accuracy ${matchAccPct}% < 98%`);
  if (rejectionErrors > 0) gates.push(`Explicit rejection errors: ${rejectionErrors}`);
  if (uniqueFactInputs.size < 150) gates.push(`Distinct fact inputs ${uniqueFactInputs.size} < 150`);
  if (factRuns < 450) gates.push(`Total fact consistency runs ${factRuns} < 450`);
  if (factFailures.length > 0) gates.push(`Factual consistency failures: ${factFailures.length}`);
  if (specificEventCases.length < 50) gates.push(`Specific-event consistency tests ${specificEventCases.length} < 50`);
  if (specFailures.length > 0) gates.push(`Specific-event consistency failures: ${specFailures.length}`);
  if (rankRatePct < 98) gates.push(`Dynamic ranking comparison rate ${rankRatePct}% < 98%`);
  if (sweetSpotPct < 95) gates.push(`Sweet-spot hit rate ${sweetSpotPct}% < 95%`);
  if (withinDup > 0) gates.push(`Within-group duplicates: ${withinDup}`);
  if (allQuestionBatches > 0) gates.push(`All-question batches: ${allQuestionBatches}`);
  if (sensitiveOrTiredOver1Q > 0) gates.push(`Sensitive/tired batches with >1 question: ${sensitiveOrTiredOver1Q}`);

  if (gates.length) {
    console.error('\nV2.2 ACCEPTANCE GATES FAILED:\n- ' + gates.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.2 AUTOMATED ACCEPTANCE GATES PASSED!');
}

run();
